import { useState } from 'react';
import { useAct, useCan, useClient, useDates, useRead } from '~/client/client';
import { date, saveCsv } from '~/client/exports';
import { plural } from '~/client/format';
import { Button } from '~/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '~/components/ui/dialog';
import type { ScreenProps } from '../App';
import { useAppNavigate } from '../CommandBox';
import { ShelfMap } from '../ShelfMap';
import { AppLink, Await, Empty, Field, Loading, Page, Signal, Tabs } from '../ui';

const statusNames = { counting: 'Counting', review: 'Ready for review', posted: 'Posted' };

export default function Counts({ search }: ScreenProps) {
  const client = useClient();
  const dates = useDates();
  const isManager = useCan('manager');
  const go = useAppNavigate();
  const query = useRead('counts.list', {});
  const isStarting = isManager && (search.new === 'yes' || Boolean(search.bin));
  return (
    <Page title='Counts' note='Count what’s really there, then post the differences.' actions={<>
      {query.data?.length ? <Button variant='outline' onClick={() => saveCsv(client, 'counts', ['Number', 'Name', 'Status', 'Bins', 'Lines', 'Counted', 'Differences', 'Started', 'Posted', 'Started by'], query.data!.map((c) => [c.number, c.name, statusNames[c.status], c.bins, c.lines, c.counted, c.differences, date(client, c.createdAt), date(client, c.postedAt), c.createdBy]))}>Export CSV</Button> : null}
      {isManager ? <Button onClick={() => void go('counts', { new: 'yes' })}>New count</Button> : null}
    </>}>
      <Await query={query}>{(counts) => counts.length === 0 ? (
        <Empty title='No counts yet.' action={isManager ? <Button onClick={() => void go('counts', { new: 'yes' })}>New count</Button> : undefined}>Pick a few bins, walk past them with your phone, and enter what you see. The expected number stays hidden, so nobody copies it.</Empty>
      ) : (
        <table className='grid-table'>
          <thead><tr><th>Count</th><th>Bins</th><th className='hidden sm:table-cell'>Status</th><th className='num'>Counted</th><th className='num'>Differences</th><th className='hidden pl-10! md:table-cell'>Started</th></tr></thead>
          <tbody>{counts.map((count) => (
            <tr key={count.id}>
              <td className='font-mono'><AppLink to={`counts/${count.id}`} className='font-bold hover:underline'>{count.number}</AppLink></td>
              <td><AppLink to={`counts/${count.id}`} className='hover:underline'>{count.name}</AppLink><span className='block text-xs text-muted-foreground sm:hidden'>{statusNames[count.status]}</span></td>
              <td className='hidden sm:table-cell'>{statusNames[count.status]}</td>
              <td className='num'>{count.counted} / {count.lines}</td>
              <td className='num'>{count.differences === null ? <span className='text-muted-foreground'>hidden</span> : count.status === 'review' && count.differences > 0 ? <Signal>{count.differences}</Signal> : count.differences}</td>
              <td className='hidden pl-10! text-muted-foreground md:table-cell'>{dates.day(count.createdAt)}, {count.createdBy}</td>
            </tr>
          ))}</tbody>
        </table>
      )}</Await>
      <Dialog open={isStarting} onOpenChange={(open) => !open && void go('counts', {}, { replace: true })}>
        <DialogContent className='sm:max-w-3xl'>{isStarting ? <NewCount first={search.bin} /> : null}</DialogContent>
      </Dialog>
    </Page>
  );
}

function NewCount({ first }: { first?: string }) {
  const go = useAppNavigate();
  const { act, isBusy } = useAct();
  const plan = useRead('places.plan', {});
  const [picked, setPicked] = useState<string[]>(first ? [first] : []);
  const [name, setName] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const locations = plan.data?.locations ?? [];
  const locationId = chosen ?? plan.data?.bins.find((bin) => bin.id === first)?.locationId ?? locations[0]?.id;
  const location = locations.find((entry) => entry.id === locationId);
  const here = plan.data?.bins.filter((bin) => bin.locationId === locationId) ?? [];
  const toggle = (id: string) => setPicked(picked.includes(id) ? picked.filter((other) => other !== id) : [...picked, id]);
  const allHere = here.length > 0 && here.every((bin) => picked.includes(bin.id));
  return (
    <form className='space-y-4' onSubmit={async (event) => { event.preventDefault(); const count = await act('counts.create', { name, binIds: picked }); if (count) await go(`counts/${count.id}`); }}>
      <DialogHeader><DialogTitle>Which bins?</DialogTitle><DialogDescription>Pick them on the plan.</DialogDescription></DialogHeader>
      {!plan.data ? <Loading rows={5} /> : !location ? <p className='text-sm'>There are no bins yet. Add shelves first.</p> : <>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <Tabs label='Location' value={location.id} onChange={setChosen} options={locations.map((entry) => ({ value: entry.id, label: entry.name }))} />
          <Button type='button' size='sm' variant='outline' onClick={() => setPicked(allHere ? picked.filter((id) => !here.some((bin) => bin.id === id)) : [...new Set([...picked, ...here.map((bin) => bin.id)])])}>{allHere ? 'Clear' : `All in ${location.name}`}</Button>
        </div>
        <ShelfMap location={location} bins={here} lit={picked.length ? new Map(picked.map((id) => [id, 'Count'])) : undefined} onSelect={toggle} />
      </>}
      <Field label='Name (optional)'>{(id) => <input id={id} className='field' maxLength={60} placeholder='Friday round' value={name} onChange={(event) => setName(event.target.value)} />}</Field>
      <div className='flex items-center justify-end gap-3'><span className='text-sm text-muted-foreground'>{plural(picked.length, 'bin')}</span><Button type='submit' disabled={isBusy || picked.length === 0}>Start counting</Button></div>
    </form>
  );
}
