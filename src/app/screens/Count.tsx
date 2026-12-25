import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useAct, useCan, useClient, useDates, useRead } from '~/client/client';
import { qty as csvQty, saveCsv } from '~/client/exports';
import { plural } from '~/client/format';
import { Drawing } from '~/components/Drawing';
import { Button } from '~/components/ui/button';
import type { Output } from '~/core/api';
import { messageOf } from '~/core/errors';
import { formatDelta, formatMoney, formatQty, parseQty, plainQty } from '~/core/qty';
import type { ScreenProps } from '../App';
import { useAppNavigate } from '../CommandBox';
import { ItemPicker } from '../ItemPicker';
import { AppLink, Await, Page, Signal } from '../ui';

type CountData = Output<'counts.get'>;
type Line = CountData['lines'][number];

export default function Count({ id }: ScreenProps) {
  const query = useRead('counts.get', { id });
  if (!query.data) return <Page title='Count'><Await query={query}>{() => null}</Await></Page>;
  return query.data.status === 'counting' ? <Counting count={query.data} /> : <Review count={query.data} />;
}

const Back = () => <AppLink to='counts' className='mb-1 block text-sm font-normal text-muted-foreground hover:underline'>Counts</AppLink>;

function Counting({ count }: { count: CountData }) {
  const go = useAppNavigate();
  const isManager = useCan('manager');
  const { act, isBusy } = useAct();
  const done = count.lines.filter((line) => line.counted !== null).length;
  const bins = [...Map.groupBy(count.lines, (line) => line.binId).entries()];
  return (
    <Page wide={false} title={<><Back />Count {count.number}<span className='ml-3 text-base font-normal text-muted-foreground'>{count.name}</span></>} note={`${done} of ${plural(count.lines.length, 'line')} counted. The expected numbers show after you finish.`}
      actions={<>
        {isManager ? <Button variant='ghost' disabled={isBusy} onClick={async () => { if (await act('counts.remove', { id: count.id })) await go('counts'); }}>Delete</Button> : null}
        <Button disabled={isBusy || done === 0} onClick={() => void act('counts.finish', { id: count.id })}>Finish counting</Button>
      </>}>
      <div className='h-1.5 border border-foreground' role='progressbar' aria-label='Counted' aria-valuenow={done} aria-valuemax={count.lines.length}><div className='h-full bg-foreground transition-[width] duration-300' style={{ width: `${(done / Math.max(1, count.lines.length)) * 100}%` }} /></div>
      <div className='mt-6 space-y-8'>
        {bins.map(([binId, lines]) => (
          <section key={binId}>
            <h2 className='border-b border-rule-strong pb-1 text-lg'><span className='font-mono'>{lines[0].bin}</span> <span className='font-normal text-muted-foreground'>{lines[0].binName}</span></h2>
            <ul>{lines.map((line) => <CountLine key={line.id} countId={count.id} line={line} />)}</ul>
            <div className='mt-2 max-w-sm'><ItemPicker label='Something else here' exclude={lines.map((line) => line.itemId)} onPick={(item) => void act('counts.addLine', { id: count.id, itemId: item.id, binId })} /></div>
          </section>
        ))}
      </div>
    </Page>
  );
}

function CountLine({ countId, line }: { countId: string; line: Line }) {
  const { act } = useAct();
  const saved = line.counted === null ? '' : plainQty(line.counted);
  const [text, setText] = useState(saved);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setText(saved), [saved]);
  const save = async (value: string) => {
    if (value.trim() === saved) return;
    const counted = value.trim() ? parseQty(value) : null;
    if (value.trim() && counted === null) return setError('Use a number with up to 3 decimals.');
    try { setError(null); await act('counts.enter', { id: countId, lineId: line.id, counted }, { quiet: true }); } catch (problem) { setError(messageOf(problem)); }
  };
  return (
    <li className='border-b py-2'>
      <div className='flex items-center gap-3'>
        <Drawing name={line.drawing} className='h-8 w-10 shrink-0 [--main-line:1.1] max-sm:hidden' />
        <label htmlFor={line.id} className='min-w-0 flex-1'><span className='block truncate font-mono text-sm'>{line.sku}</span><span className='block truncate text-xs text-muted-foreground'>{line.name}</span></label>
        <button type='button' className='h-11 w-14 shrink-0 text-sm text-muted-foreground hover:bg-muted' aria-label={`None of ${line.sku}`} onClick={() => { setText('0'); void save('0'); }}>None</button>
        <input id={line.id} className='field h-11 w-24 text-right font-mono text-lg! aria-[label]:font-bold' inputMode='decimal' autoComplete='off' placeholder='–' aria-invalid={error ? true : undefined} value={text} onChange={(event) => setText(event.target.value)} onBlur={() => void save(text)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            const inputs = [...document.querySelectorAll<HTMLInputElement>('main li input.field')];
            const next = inputs[inputs.indexOf(event.currentTarget) + 1];
            if (next) next.focus(); else event.currentTarget.blur();
          }} />
        <span className='w-8 shrink-0 text-xs text-muted-foreground'>{line.unit}</span>
      </div>
      {error ? <p role='alert' className='mt-1 text-right text-xs text-destructive'>{error}</p> : null}
    </li>
  );
}

function Review({ count }: { count: CountData }) {
  const client = useClient();
  const dates = useDates();
  const isManager = useCan('manager');
  const { act, isBusy } = useAct();
  const [showAll, setShowAll] = useState(false);
  const different = count.lines.filter((line) => line.counted !== null && line.counted !== line.expected);
  const skipped = count.lines.filter((line) => line.counted === null).length;
  const value = different.reduce((sum, line) => sum + ((line.counted! - line.expected!) * line.cost) / 1000, 0);
  const lines = showAll ? count.lines : different;
  const isPosted = count.status === 'posted';
  return (
    <Page title={<><Back />Count {count.number}<span className='ml-3 text-base font-normal text-muted-foreground'>{count.name}</span></>}
      note={isPosted ? `Posted ${dates.when(count.postedAt!)}. ${plural(different.length, 'difference')}.` : `${plural(different.length, 'difference')} in ${plural(count.lines.length - skipped, 'counted line')}${skipped ? `. ${plural(skipped, 'line')} not counted, so they stay as they are.` : ''}`}
      actions={<>
        <Button variant='outline' onClick={() => saveCsv(client, `count-${count.number}`, ['Bin', 'SKU', 'Name', 'Expected', 'Counted', 'Difference', 'Unit', 'Counted by'], count.lines.map((l) => [l.bin, l.sku, l.name, l.expected === null ? null : csvQty(l.expected), l.counted === null ? null : csvQty(l.counted), l.counted === null ? null : csvQty(l.counted - l.expected!), l.unit, l.countedBy]))}>Export CSV</Button>
        {isManager && !isPosted ? <>
          <Button variant='outline' disabled={isBusy} onClick={() => void act('counts.reopen', { id: count.id })}>Count again</Button>
          <Button disabled={isBusy} onClick={async () => { const result = await act('counts.post', { id: count.id }); if (result) toast(result.changed ? `Posted ${plural(result.changed, 'difference')} as movements.` : 'Posted. Everything matched.'); }}>{different.length ? `Post ${plural(different.length, 'difference')}` : 'Close the count'}</Button>
        </> : null}
      </>}>
      <label className='mb-2 inline-flex items-center gap-2 text-sm'><input type='checkbox' className='size-4 accent-foreground' checked={showAll} onChange={(event) => setShowAll(event.target.checked)} />Show lines that match</label>
      {lines.length === 0 ? <p className='border-y border-rule-strong py-8 font-semibold'>Everything matches.</p> : (
        <table className='grid-table'>
          <thead><tr><th>Bin</th><th>Item</th><th className='num hidden sm:table-cell'>Expected</th><th className='num'>Counted</th><th className='num'>Difference</th><th className='num hidden md:table-cell'>Value</th><th className='hidden lg:table-cell'>Counted by</th></tr></thead>
          <tbody>{lines.map((line) => {
            const difference = line.counted === null ? null : line.counted - line.expected!;
            return (
              <tr key={line.id}>
                <td className='w-12 font-mono font-bold'>{line.bin}</td>
                <td className='max-w-0 w-[45%]'><AppLink to={`items/${line.itemId}`} className='block hover:underline'><span className='block truncate font-mono'>{line.sku}</span><span className='block truncate text-xs leading-4 text-muted-foreground'>{line.name}</span></AppLink></td>
                <td className='num hidden text-muted-foreground sm:table-cell'>{line.expected === null ? '' : formatQty(line.expected)}</td>
                <td className='num font-bold'>{line.counted === null ? <span className='font-normal text-muted-foreground'>not counted</span> : formatQty(line.counted)}</td>
                <td className='num'>{difference === null ? '' : difference === 0 ? '0' : isPosted ? formatDelta(difference) : <Signal>{formatDelta(difference)}</Signal>}</td>
                <td className='num hidden md:table-cell'>{difference ? formatMoney(Math.round((difference * line.cost) / 1000), client.currency) : ''}</td>
                <td className='hidden text-muted-foreground lg:table-cell'>{line.countedBy}</td>
              </tr>
            );
          })}</tbody>
          {different.length ? <tfoot><tr><td colSpan={5} className='hidden border-0! text-right text-muted-foreground md:table-cell'>Change in stock value</td><td className='num hidden border-0! font-bold md:table-cell'>{formatMoney(Math.round(value), client.currency)}</td><td className='hidden border-0! lg:table-cell' /></tr></tfoot> : null}
        </table>
      )}
    </Page>
  );
}
