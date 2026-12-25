import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useAct, useCan, useClient, useRead } from '~/client/client';
import { saveCsv } from '~/client/exports';
import { plural } from '~/client/format';
import { Drawing } from '~/components/Drawing';
import { Button } from '~/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '~/components/ui/dialog';
import { messageOf } from '~/core/errors';
import { freeSpot } from '~/core/plan';
import { formatAmount, unitName } from '~/core/qty';
import type { BinRow, LocationRow } from '~/core/services/places';
import type { ScreenProps } from '../App';
import { useAppNavigate } from '../CommandBox';
import { MapLegend, ShelfMap, type Spot } from '../ShelfMap';
import { AppLink, Await, Count, Empty, Field, linkClass, Loading, Page, SectionTitle, Signal, StockTag, Tabs } from '../ui';

export default function Shelves({ search }: ScreenProps) {
  const client = useClient();
  const go = useAppNavigate();
  const isManager = useCan('manager');
  const { act, isBusy } = useAct();
  const plan = useRead('places.plan', {});
  const [text, setText] = useState(search.q ?? '');
  const [query, setQuery] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 120);
    return () => clearTimeout(timer);
  }, [text]);
  const located = useRead('places.locate', { q: query }, { enabled: query.length > 0, keep: true });
  const [moved, setMoved] = useState<Map<string, Spot> | null>(null);
  const [dialog, setDialog] = useState<{ kind: 'location'; location?: LocationRow } | { kind: 'bin'; bin?: BinRow } | null>(null);

  const locations = plan.data?.locations ?? [];
  const bins = useMemo(() => (plan.data?.bins ?? []).map((bin) => ({ ...bin, ...moved?.get(bin.id) })), [plan.data, moved]);
  const selected = bins.find((bin) => bin.id === search.bin) ?? null;
  const lit = useMemo(() => {
    if (!query) return undefined;
    const found = new Map<string, string>();
    const byBin = Map.groupBy(located.data ?? [], (spot) => spot.binId);
    for (const [binId, spots] of byBin) found.set(binId, spots.length === 1 ? formatAmount(spots[0].qty, spots[0].unit) : plural(spots.length, 'item'));
    // A bin's own code lights it up too.
    for (const bin of bins) if (bin.code === query.toUpperCase()) found.set(bin.id, bin.code);
    return found;
  }, [query, located.data, bins]);
  const hits = bins.filter((bin) => lit?.has(bin.id));
  const wanted = search.location ?? selected?.locationId;
  const location = locations.find((entry) => entry.id === wanted) ?? locations[0];
  // Follow the search to the other building when nothing is lit in this one.
  const shown = !search.location && hits.length > 0 && !hits.some((bin) => bin.locationId === location?.id) ? locations.find((entry) => entry.id === hits[0].locationId)! : location;
  const here = bins.filter((bin) => bin.locationId === shown?.id);
  const update = (next: Record<string, string | undefined>) =>
    void go('shelves', Object.fromEntries(Object.entries({ ...search, ...next }).filter((entry): entry is [string, string] => Boolean(entry[1]))), { replace: true });
  const move = (spot: Spot) => setMoved((current) => new Map(current ?? []).set(spot.id, spot));

  return (
    <Page
      title='Shelves'
      note={plan.data ? `${plural(bins.length, 'bin')} in ${plural(locations.length, 'location')}` : ' '}
      actions={plan.data ? (moved ? <>
        <Button variant='ghost' onClick={() => setMoved(null)}>Cancel</Button>
        <Button disabled={isBusy} onClick={async () => {
          if (moved.size > 0 && !(await act('places.arrange', { bins: [...moved.values()] }))) return;
          setMoved(null);
          toast('The map is saved.');
        }}>Save the map</Button>
      </> : <>
        {bins.length > 0 ? <Button variant='outline' onClick={() => saveCsv(client, 'bins', ['Code', 'Name', 'Location', 'Items', 'Below minimum'], bins.map((bin) => [bin.code, bin.name, locations.find((l) => l.id === bin.locationId)?.name, bin.items, bin.low]))}>Export CSV</Button> : null}
        {isManager ? <>
          {here.length > 0 ? <Button variant='outline' onClick={() => setMoved(new Map())}>Arrange</Button> : null}
          <Button variant='outline' onClick={() => setDialog({ kind: 'location' })}>New location</Button>
          {locations.length > 0 ? <Button onClick={() => setDialog({ kind: 'bin' })}>New bin</Button> : null}
        </> : null}
      </>) : null}
    >
      <Await query={plan} rows={12}>{() => !shown ? (
        <Empty title='No shelves yet.' action={isManager ? <Button onClick={() => setDialog({ kind: 'location' })}>Add a location</Button> : undefined}>A location is a room or a building, like “Shop” or “Storage”. Its shelves and bins go on a plan you can arrange.</Empty>
      ) : (
        <div className='grid gap-x-10 gap-y-6 xl:grid-cols-[minmax(0,1fr)_24rem]'>
          <div className='min-w-0'>
            <div className='mb-3 flex flex-wrap items-center gap-x-6 gap-y-2'>
              <input type='search' className='field md:w-72' placeholder='Light up an item or a bin' aria-label='Find an item on the map' value={text} onChange={(event) => { setText(event.target.value); if (search.location) update({ location: undefined }); }} />
              <Tabs label='Location' value={shown.id} onChange={(id) => update({ location: id, bin: undefined })}
                options={locations.map((entry) => { const n = hits.filter((bin) => bin.locationId === entry.id).length; return { value: entry.id, label: n ? `${entry.name} (${n})` : entry.name }; })} />
              {isManager && !moved ? <button type='button' className={`text-sm ${linkClass}`} onClick={() => setDialog({ kind: 'location', location: shown })}>Edit {shown.name}</button> : null}
            </div>
            <ShelfMap location={shown} bins={here} lit={moved ? undefined : lit} selectedId={selected?.id} editing={moved !== null} onMove={move} onSelect={(id) => update({ bin: id })} />
            <div className='mt-2 min-h-5'>
              {moved ? <p className='text-xs text-muted-foreground'>Drag a shelf to move it, or its corner to resize it. With the keyboard: arrows move, Shift and arrows resize.</p>
                : query && located.data && hits.length === 0 ? <p className='text-sm'>Nothing on the shelves matches “{query}”.</p> : <MapLegend />}
            </div>
          </div>
          <div className='min-w-0'>
            {moved ? (selected ? <SpotFields bin={selected} onMove={move} /> : <p className='text-sm text-muted-foreground'>Pick a shelf to see its numbers.</p>)
              : selected ? <BinPanel bin={selected} canEdit={isManager} onEdit={() => setDialog({ kind: 'bin', bin: selected })} onClose={() => update({ bin: undefined })} />
              : <BinList bins={here} lit={lit} onSelect={(id) => update({ bin: id })} />}
          </div>
        </div>
      )}</Await>
      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        <DialogContent>
          {dialog?.kind === 'location' ? <LocationForm location={dialog.location} onDone={(id) => { setDialog(null); update({ location: id, bin: undefined }); }} />
            : dialog?.kind === 'bin' && shown ? <BinForm bin={dialog.bin} locationId={shown.id} locations={locations} bins={here} onDone={(id) => { setDialog(null); update({ bin: id, location: undefined }); }} /> : null}
        </DialogContent>
      </Dialog>
    </Page>
  );
}

function BinList({ bins, lit, onSelect }: { bins: BinRow[]; lit?: Map<string, string>; onSelect: (id: string) => void }) {
  if (bins.length === 0) return <p className='text-sm text-muted-foreground'>No bins here yet. Add the first one, then place it on the plan.</p>;
  const shown = lit?.size ? bins.filter((bin) => lit.has(bin.id)) : bins;
  return (
    <section>
      <SectionTitle>{lit?.size ? 'Found in' : 'Bins'}</SectionTitle>
      <table className='grid-table'>
        <thead><tr><th>Bin</th><th className='num'>{lit?.size ? 'Found' : 'Items'}</th><th className='num'>Stock</th><th className='w-10'><span className='sr-only'>Below minimum</span></th></tr></thead>
        <tbody>{shown.map((bin) => (
          <tr key={bin.id}>
            <td><button type='button' className='text-left hover:underline' onClick={() => onSelect(bin.id)}><span className='mr-2 font-mono font-bold'>{bin.code}</span><span className='text-muted-foreground'>{bin.name}</span></button></td>
            <td className='num'>{lit?.get(bin.id) ?? bin.items}</td>
            <td className='num text-muted-foreground'>{Math.round(bin.fill * 100)}%</td>
            <td className='text-right'>{bin.low ? <Signal>{bin.low}</Signal> : null}</td>
          </tr>
        ))}</tbody>
      </table>
    </section>
  );
}

function BinPanel({ bin, canEdit, onEdit, onClose }: { bin: BinRow; canEdit: boolean; onEdit: () => void; onClose: () => void }) {
  const query = useRead('places.bin', { id: bin.id }, { keep: true });
  return (
    <section aria-label={`Bin ${bin.code}`}>
      <div className='flex items-start justify-between gap-4'>
        <h2 className='text-xl leading-7'><span className='font-mono'>{bin.code}</span> <span className='font-normal text-muted-foreground'>{bin.name}</span></h2>
        <Button size='sm' variant='outline' onClick={onClose}>All bins</Button>
      </div>
      <p className='mt-1 mb-3 flex gap-4 text-sm'>
        <AppLink to='labels' search={{ bins: bin.id }} className={linkClass}>Print label</AppLink>
        <AppLink to='counts' search={{ bin: bin.id }} className={linkClass}>Count it</AppLink>
        {canEdit ? <button type='button' className={linkClass} onClick={onEdit}>Edit</button> : null}
      </p>
      {!query.data || query.isPlaceholderData ? <Loading rows={6} /> : query.data.contents.length === 0 ? <Empty title='This bin is empty.'>Try “receive 10 … to {bin.code}” in the box at the top.</Empty> : (
        <table className='grid-table'>
          <thead><tr><th colSpan={2}>Item</th><th className='num'>Here</th><th className='w-10'><span className='sr-only'>Unit</span></th><th className='w-12'><span className='sr-only'>State</span></th></tr></thead>
          <tbody>{query.data.contents.map((item) => (
            <tr key={item.itemId}>
              <td className='w-10 py-1!'><Drawing name={item.drawing} className='h-6 w-8 [--fine-line:0.4] [--main-line:1]' /></td>
              <td className='max-w-0 w-full'><AppLink to={`items/${item.itemId}`} className='block hover:underline'><span className='block truncate font-mono'>{item.sku}</span><span className='block truncate text-xs leading-4 text-muted-foreground'>{item.name}</span></AppLink></td>
              <td className='num font-bold'><Count value={item.qty} itemId={item.itemId} binId={bin.id} sku={`${item.sku} in ${bin.code}`} /></td>
              <td className='w-10 text-xs text-muted-foreground'>{unitName(item.qty, item.unit)}</td>
              <td className='text-right'><StockTag onHand={item.onHand} minQty={item.minQty} /></td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </section>
  );
}

function SpotFields({ bin, onMove }: { bin: BinRow; onMove: (spot: Spot) => void }) {
  const field = (key: 'x' | 'y' | 'width' | 'height', label: string, min: number) => (
    <Field label={label}>{(id) => <input id={id} type='number' min={min / 2} max={40} step={0.5} className='field font-mono' value={bin[key] / 2} onChange={(event) => { const value = Math.round(Number(event.target.value) * 2); if (value >= min) onMove({ id: bin.id, x: bin.x, y: bin.y, width: bin.width, height: bin.height, [key]: value }); }} />}</Field>
  );
  return (
    <section>
      <SectionTitle>Place <span className='font-mono'>{bin.code}</span></SectionTitle>
      <p className='mb-3 text-sm text-muted-foreground'>In meters, from the top left corner.</p>
      <div className='grid grid-cols-2 gap-3'>{field('x', 'From the left', 0)}{field('y', 'From the top', 0)}{field('width', 'Width', 1)}{field('height', 'Depth', 1)}</div>
    </section>
  );
}

function LocationForm({ location, onDone }: { location?: LocationRow; onDone: (id: string | undefined) => void }) {
  const { act, isBusy } = useAct();
  const [name, setName] = useState(location?.name ?? '');
  const [width, setWidth] = useState(String((location?.planWidth ?? 24) / 2));
  const [height, setHeight] = useState(String((location?.planHeight ?? 14) / 2));
  const [error, setError] = useState<string | null>(null);
  return (
    <form className='space-y-4' onSubmit={async (event) => {
      event.preventDefault();
      try {
        const saved = await act('places.saveLocation', { id: location?.id, name, planWidth: Math.round(Number(width) * 2), planHeight: Math.round(Number(height) * 2) }, { quiet: true });
        if (saved) onDone(saved.id);
      } catch (problem) { setError(messageOf(problem)); }
    }}>
      <DialogHeader><DialogTitle>{location ? `Edit ${location.name}` : 'New location'}</DialogTitle><DialogDescription>A room, a building or a van. The size sets how its plan is drawn.</DialogDescription></DialogHeader>
      <Field label='Name'>{(id) => <input id={id} autoFocus required maxLength={60} className='field' placeholder='Shop' value={name} onChange={(event) => setName(event.target.value)} />}</Field>
      <div className='grid grid-cols-2 gap-3'>
        <Field label='Width in meters'>{(id) => <input id={id} type='number' required min={3} max={40} step={0.5} className='field font-mono' value={width} onChange={(event) => setWidth(event.target.value)} />}</Field>
        <Field label='Depth in meters'>{(id) => <input id={id} type='number' required min={2} max={30} step={0.5} className='field font-mono' value={height} onChange={(event) => setHeight(event.target.value)} />}</Field>
      </div>
      {error ? <p role='alert' className='text-sm text-destructive'>{error}</p> : null}
      <div className='flex justify-between gap-2'>
        {location ? <Button type='button' variant='destructive' disabled={isBusy} onClick={async () => { try { await act('places.removeLocation', { id: location.id }, { quiet: true }); onDone(undefined); } catch (problem) { setError(messageOf(problem)); } }}>Delete</Button> : <span />}
        <Button type='submit' disabled={isBusy}>{location ? 'Save changes' : 'Add location'}</Button>
      </div>
    </form>
  );
}

function BinForm({ bin, locationId, locations, bins, onDone }: { bin?: BinRow; locationId: string; locations: LocationRow[]; bins: BinRow[]; onDone: (id: string | undefined) => void }) {
  const { act, isBusy } = useAct();
  const [code, setCode] = useState(bin?.code ?? '');
  const [name, setName] = useState(bin?.name ?? '');
  const [place, setPlace] = useState(bin?.locationId ?? locationId);
  const [error, setError] = useState<string | null>(null);
  return (
    <form className='space-y-4' onSubmit={async (event) => {
      event.preventDefault();
      const size = { width: bin?.width ?? 4, height: bin?.height ?? 2 };
      const spot = bin && bin.locationId === place ? { x: bin.x, y: bin.y } : freeSpot(locations.find((entry) => entry.id === place)!, place === locationId ? bins : [], size.width, size.height) ?? { x: 0, y: 0 };
      try {
        const saved = await act('places.saveBin', { id: bin?.id, locationId: place, code, name, ...spot, ...size }, { quiet: true });
        if (saved) onDone(saved.id);
      } catch (problem) { setError(messageOf(problem)); }
    }}>
      <DialogHeader><DialogTitle>{bin ? `Edit ${bin.code}` : 'New bin'}</DialogTitle><DialogDescription>A shelf, drawer, hook or box. The code goes on its label and into commands.</DialogDescription></DialogHeader>
      <div className='grid grid-cols-[8rem_minmax(0,1fr)] gap-3'>
        <Field label='Code'>{(id) => <input id={id} autoFocus required maxLength={12} className='field font-mono uppercase' placeholder='A1' value={code} onChange={(event) => setCode(event.target.value)} />}</Field>
        <Field label='Name (optional)'>{(id) => <input id={id} maxLength={60} className='field' placeholder='Tubes, road' value={name} onChange={(event) => setName(event.target.value)} />}</Field>
      </div>
      <Field label='Location'>{(id) => <select id={id} className='field' value={place} onChange={(event) => setPlace(event.target.value)}>{locations.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select>}</Field>
      {error ? <p role='alert' className='text-sm text-destructive'>{error}</p> : null}
      <div className='flex justify-between gap-2'>
        {bin ? <Button type='button' variant='destructive' disabled={isBusy} onClick={async () => { try { await act('places.removeBin', { id: bin.id }, { quiet: true }); onDone(undefined); } catch (problem) { setError(messageOf(problem)); } }}>Remove</Button> : <span />}
        <Button type='submit' disabled={isBusy}>{bin ? 'Save changes' : 'Add bin'}</Button>
      </div>
    </form>
  );
}
