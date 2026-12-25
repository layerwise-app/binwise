import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { useAct, useCan, useClient, useDates, useRead } from '~/client/client';
import { mergeMoves, plural } from '~/client/format';
import { preparePhoto } from '~/client/photo';
import { Drawing } from '~/components/Drawing';
import { Button } from '~/components/ui/button';
import type { Output } from '~/core/api';
import { AppError, messageOf } from '~/core/errors';
import { canEncode } from '~/core/barcode';
import { formatAmount, formatDelta, formatMoney, formatQty, unitName } from '~/core/qty';
import type { ScreenProps } from '../App';
import { Code128 } from '../Barcode';
import { MovementText, useExplain } from '../explain';
import { ItemDialog } from '../ItemForm';
import { RecordForm } from '../RecordForm';
import { ShelfMap } from '../ShelfMap';
import { StockChart } from '../StockChart';
import { AppLink, Await, Count, linkClass, Loading, Page, SectionTitle, StockTag } from '../ui';

export default function Item({ id }: ScreenProps) {
  const query = useRead('items.get', { id });
  if (query.error instanceof AppError && query.error.code === 'not_found' && !query.data) {
    return <Page title='This item isn’t here' note='It may belong to another workspace, or the link is old.'><Button asChild><AppLink to='items'>See all items</AppLink></Button></Page>;
  }
  return query.data ? <Detail item={query.data} /> : <Page title={<span className='text-muted-foreground'>Item</span>}><Await query={query}>{() => null}</Await></Page>;
}

function Detail({ item }: { item: Output<'items.get'> }) {
  const client = useClient();
  const dates = useDates();
  const isManager = useCan('manager');
  const { act } = useAct();
  const [isEditing, setEditing] = useState(false);
  const code = item.barcode ?? item.sku;
  const isLow = item.onHand < item.minQty || item.onHand === 0;
  const specs: [string, React.ReactNode][] = [
    ['Category', item.category || 'None'],
    ['Unit cost', <span className='font-mono'>{formatMoney(item.cost, client.currency)}</span>],
    ['Stock value', <span className='font-mono'>{formatMoney(Math.round((item.onHand * item.cost) / 1000), client.currency)}</span>],
    ['Minimum', <span className='font-mono'>{formatAmount(item.minQty, item.unit)}</span>],
    ['Order in', <span className='font-mono'>{formatAmount(item.packQty, item.unit)}</span>],
    ['Supplier', item.supplier ? <>{item.supplier}<span className='block text-xs text-muted-foreground'>{plural(item.leadDays ?? 0, 'day')} to deliver{item.supplierEmail ? <> · <a className={linkClass} href={`mailto:${item.supplierEmail}`}>{item.supplierEmail}</a></> : null}</span></> : 'None'],
    ...item.onOrder.map((order): [string, React.ReactNode] => ['On order', <><span className='font-mono'>{formatAmount(order.open, item.unit)}</span> on <AppLink to={`orders/${order.orderId}`} className={linkClass}>order {order.number}</AppLink>{order.expectedOn ? `, due ${dates.day(order.expectedOn)}` : ''}</>])
  ];
  return (
    <Page
      title={<><AppLink to='items' className='mb-1 block text-sm font-normal text-muted-foreground hover:underline'>Items</AppLink>{item.name}</>}
      note={<span className='font-mono text-base text-foreground'>{item.sku}{item.archivedAt ? <span className='ml-3 font-sans text-sm text-muted-foreground'>Archived</span> : null}</span>}
      actions={<>
        <Button variant='outline' asChild><AppLink to='labels' search={{ items: item.id }}>Print label</AppLink></Button>
        {isManager && (item.archivedAt || item.onHand === 0) ? <Button variant='ghost' onClick={async () => { if (await act('items.archive', { ids: [item.id], archived: !item.archivedAt })) toast(item.archivedAt ? 'The item is back.' : 'Archived. Its history stays.'); }}>{item.archivedAt ? 'Restore' : 'Archive'}</Button> : null}
        {isManager ? <Button variant='outline' onClick={() => setEditing(true)}>Edit</Button> : null}
      </>}
    >
      <div className='grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:grid-rows-[auto_1fr]'>
          <div className='grid min-w-0 grid-cols-[6.5rem_minmax(0,1fr)] gap-x-5 gap-y-6 border-t border-rule-strong pt-4 sm:grid-cols-[15rem_minmax(0,1fr)] sm:gap-x-8'>
            <Photo item={item} canEdit={isManager} />
            <div className='min-w-0'>
              <div className='flex items-end gap-3'>
                <p className='font-mono text-5xl leading-none tracking-tight'><Count value={item.onHand} itemId={item.id} sku={item.sku} className='font-bold decoration-2' /></p>
                <p className='pb-1 text-sm text-muted-foreground'>{unitName(item.onHand, item.unit)} on hand</p>
                {isLow ? <span className='pb-1'><StockTag onHand={item.onHand} minQty={item.minQty} /></span> : null}
              </div>
              <table className='grid-table mt-5'>
                <thead><tr><th>Shelf</th><th className='hidden sm:table-cell'>Location</th><th className='num'>Count</th></tr></thead>
                <tbody>
                  {item.levels.map((level) => (
                    <tr key={level.binId}>
                      <td><AppLink to='shelves' search={{ bin: level.binId }} className='hover:underline'><span className='mr-2 font-mono font-bold'>{level.code}</span><span className='text-muted-foreground'>{level.name}</span></AppLink></td>
                      <td className='hidden text-muted-foreground sm:table-cell'>{level.location}{level.binId === item.homeBinId ? ', home' : ''}</td>
                      <td className='num font-bold'><Count value={level.qty} itemId={item.id} binId={level.binId} sku={`${item.sku} in ${level.code}`} /></td>
                    </tr>
                  ))}
                  {item.levels.length === 0 ? <tr><td colSpan={3} className='text-muted-foreground'>Not on any shelf yet.</td></tr> : null}
                </tbody>
              </table>
            </div>
          </div>
        <aside className='space-y-8 lg:col-start-2 lg:row-span-2 lg:row-start-1'>
          {!item.archivedAt ? <section className='border-t border-rule-strong bg-muted p-4'><RecordForm item={item} /></section> : null}
          <div className='space-y-8 max-lg:hidden'><Specs specs={specs} code={code} /><Where item={item} /></div>
        </aside>
        <div className='min-w-0 space-y-9 lg:col-start-1'>
          <section><SectionTitle>Last 90 days</SectionTitle><StockChart onHand={item.onHand} minQty={item.minQty} unit={item.unit} since={item.since} history={item.history} /></section>
          <Movements itemId={item.id} />
        </div>
        <div className='space-y-8 lg:hidden'><Specs specs={specs} code={code} /><Where item={item} /></div>
      </div>
      <ItemDialog key={String(isEditing)} item={item} open={isEditing} onOpenChange={setEditing} />
    </Page>
  );
}

function Specs({ specs, code }: { specs: [string, React.ReactNode][]; code: string }) {
  return (
    <section>
      <dl className='border-t border-rule-strong text-sm'>
        {specs.map(([label, value], i) => <div key={i} className='grid grid-cols-[6.5rem_minmax(0,1fr)] gap-3 border-b py-1.5'><dt className='text-muted-foreground'>{label}</dt><dd className='min-w-0'>{value}</dd></div>)}
      </dl>
      {canEncode(code) ? <div className='mt-4 inline-block max-w-full bg-white p-3 text-center text-black'><Code128 value={code} className='h-12 w-56 max-w-full' /><p className='mt-1 font-mono text-sm'>{code}</p></div> : null}
    </section>
  );
}

/** A small plan with only this item's shelves lit. */
function Where({ item }: { item: Output<'items.get'> }) {
  const plan = useRead('places.plan', {});
  const main = item.levels.find((level) => level.qty > 0);
  const location = plan.data?.locations.find((entry) => entry.id === main?.locationId);
  if (!main || !location || !plan.data) return null;
  const lit = new Map(item.levels.filter((level) => level.qty > 0).map((level) => [level.binId, formatQty(level.qty)]));
  return (
    <section>
      <SectionTitle aside={location.name}>Where it is</SectionTitle>
      <ShelfMap location={location} bins={plan.data.bins.filter((bin) => bin.locationId === location.id)} lit={lit} />
    </section>
  );
}

function Movements({ itemId }: { itemId: string }) {
  const client = useClient();
  const explain = useExplain();
  const query = useRead('stock.explain', { itemId });
  return (
    <section>
      <SectionTitle aside={<button type='button' className={linkClass} onClick={() => explain({ itemId })}>Full history</button>}>Movements</SectionTitle>
      {query.data ? (
        <table className='grid-table'>
          <thead><tr><th>What happened</th><th className='num'>Change</th></tr></thead>
          <tbody>
            {mergeMoves(query.data.movements).slice(0, 12).map(({ movement, delta }) => (
              <tr key={movement.id}><td><MovementText movement={movement} userId={client.user.id} /></td><td className='num align-top! font-bold'>{formatDelta(delta)}</td></tr>
            ))}
            {query.data.movements.length === 0 ? <tr><td colSpan={2} className='text-muted-foreground'>Nothing yet. Receive some stock to start its history.</td></tr> : null}
          </tbody>
        </table>
      ) : <Loading rows={5} />}
    </section>
  );
}

function Photo({ item, canEdit }: { item: Output<'items.get'>; canEdit: boolean }) {
  const client = useClient();
  const { act, refresh } = useAct();
  const input = useRef<HTMLInputElement>(null);
  const [isBusy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isBroken, setBroken] = useState(false);
  const photo = item.photoUrl && !isBroken ? item.photoUrl : null;
  const upload = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      await client.uploadPhoto(item.id, await preparePhoto(file));
      setBroken(false);
      await refresh();
    } catch (problem) {
      setError(messageOf(problem));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <div className='relative grid aspect-4/3 place-items-center overflow-hidden border bg-background'>
        {photo ? <img src={photo} alt={item.name} className='size-full object-cover' onError={() => setBroken(true)} /> : <Drawing name={item.drawing} label={`Drawing of ${item.name}`} className='w-[78%]' />}
      </div>
      {canEdit ? (
        <div className='mt-1.5 flex gap-4 text-xs'>
          <input ref={input} type='file' accept='image/jpeg,image/png,image/webp' className='sr-only' tabIndex={-1} aria-label='Photo file' onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void upload(file); }} />
          <button type='button' disabled={isBusy} className={linkClass} onClick={() => input.current?.click()}>{isBusy ? 'Uploading…' : photo ? 'Replace photo' : 'Add a photo'}</button>
          {photo ? <button type='button' className={linkClass} onClick={() => void act('items.removePhoto', { id: item.id })}>Remove</button> : null}
        </div>
      ) : null}
      {error ? <p role='alert' className='mt-1 text-xs text-destructive'>{error}</p> : null}
    </div>
  );
}
