import { useState } from 'react';
import { toast } from 'sonner';
import { useAct, useCan, useClient, useRead } from '~/client/client';
import { daysFromNow, mergeMoves, plural } from '~/client/format';
import { exportMovements } from '~/client/exports';
import { Drawing } from '~/components/Drawing';
import { Button } from '~/components/ui/button';
import type { Output } from '~/core/api';
import { formatMoney, formatQty } from '~/core/qty';
import type { ScreenProps } from '../App';
import { MovementText } from '../explain';
import { AppLink, Await, Count, Empty, linkClass, Page, SectionTitle, Signal, StockTag } from '../ui';

export default function Overview(_: ScreenProps) {
  const query = useRead('workspace.overview', {});
  return (
    <Page title='Overview'>
      <Await query={query} rows={12}>{(data) => (data.setup.items ? <Today data={data} /> : <FirstSteps setup={data.setup} />)}</Await>
    </Page>
  );
}

function Today({ data }: { data: Output<'workspace.overview'> }) {
  const client = useClient();
  const { totals } = data;
  const action = totals.low + totals.out;
  return (
    <div className='grid gap-x-12 gap-y-10 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]'>
      <div className='min-w-0 space-y-8'>
        <dl className='grid grid-cols-2 border-y border-rule-strong sm:grid-cols-4'>
          <Figure label='Out of stock' value={totals.out} to='items' search={{ status: 'out' }} signal={totals.out > 0} />
          <Figure label='Below minimum' value={totals.low} to='items' search={{ status: 'low' }} signal={totals.low > 0} />
          <Figure label='Items' value={totals.items} to='items' />
          <Figure label='Stock value' value={formatMoney(totals.value, client.currency)} to='items' search={{ sort: 'value', dir: 'desc' }} />
        </dl>

        {data.late.length > 0 || data.review.length > 0 ? (
          <section aria-labelledby='waiting'>
            <SectionTitle id='waiting'>Waiting for someone</SectionTitle>
            <ul className='border-t border-rule-strong text-sm'>
              {data.late.map((order) => {
                const days = -daysFromNow(order.expectedAt);
                return (
                  <li key={order.id} className='flex flex-wrap items-center gap-x-3 gap-y-1 border-b py-2'>
                    <Signal>LATE</Signal>
                    <span className='min-w-0 flex-1'><AppLink to={`orders/${order.id}`} className={`font-medium ${linkClass}`}>Order {order.number}</AppLink> from {order.supplier}, {plural(order.lines, 'line')} open</span>
                    <span className='text-muted-foreground'>{days < 1 ? 'due today' : `${plural(days, 'day')} late`}</span>
                  </li>
                );
              })}
              {data.review.map((count) => (
                <li key={count.id} className='flex flex-wrap items-center gap-x-3 gap-y-1 border-b py-2'>
                  <Signal>REVIEW</Signal>
                  <span className='min-w-0 flex-1'><AppLink to={`counts/${count.id}`} className={`font-medium ${linkClass}`}>Count {count.number}</AppLink> of {count.name}</span>
                  <span className='text-muted-foreground'>{plural(count.differences, 'difference')}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section aria-labelledby='low'>
          <SectionTitle id='low' aside={action > 0 ? <AppLink to='reorder' className={linkClass}>Reorder</AppLink> : null}>Running out</SectionTitle>
          {data.low.length === 0 ? <Empty title='Nothing is below its minimum.' /> : (
            <>
              <table className='grid-table'>
                <thead><tr><th className='hidden sm:table-cell'><span className='sr-only'>Drawing</span></th><th className='max-sm:pl-0'>Item</th><th className='hidden md:table-cell'>Shelf</th><th className='hidden lg:table-cell'>Supplier</th><th className='num hidden sm:table-cell'>On order</th><th className='num'>Minimum</th><th className='num'>On hand</th><th><span className='sr-only'>State</span></th></tr></thead>
                <tbody>
                  {data.low.map((item) => (
                    <tr key={item.id}>
                      <td className='hidden w-12 sm:table-cell'><Drawing name={item.drawing} className='h-6 w-8 [--fine-line:0.4] [--main-line:1]' /></td>
                      <td className='max-w-0 min-w-36 max-sm:pl-0'><AppLink to={`items/${item.id}`} className='block'><span className='block truncate font-mono'>{item.sku}</span><span className='block truncate text-xs leading-4 text-muted-foreground'>{item.name}</span></AppLink></td>
                      <td className='hidden font-mono md:table-cell'>{item.bin}</td>
                      <td className='hidden max-w-40 truncate text-muted-foreground lg:table-cell'>{item.supplier}</td>
                      <td className='num hidden text-muted-foreground sm:table-cell'>{item.onOrder ? formatQty(item.onOrder) : ''}</td>
                      <td className='num text-muted-foreground'>{formatQty(item.minQty)}</td>
                      <td className='num font-bold'><Count value={item.onHand} itemId={item.id} sku={item.sku} /></td>
                      <td className='w-12 text-right'><StockTag onHand={item.onHand} minQty={item.minQty} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {action > data.low.length ? <AppLink to='items' search={{ status: 'action', sort: 'onHand' }} className={`mt-3 inline-block text-sm ${linkClass}`}>All {action} items</AppLink> : null}
            </>
          )}
        </section>
      </div>
      <Recent />
    </div>
  );
}

function Figure({ label, value, to, search, signal }: { label: string; value: number | string; to: string; search?: Record<string, string>; signal?: boolean }) {
  return (
    <div className='border-b py-2.5 pr-3 not-first:pl-0 even:border-l even:pl-4 max-sm:nth-[n+3]:border-b-0 sm:border-b-0 sm:not-first:border-l sm:not-first:pl-4'>
      <dt className='text-xs text-muted-foreground'>{label}</dt>
      <dd className='mt-0.5'>
        <AppLink to={to} search={search} className='font-mono text-2xl leading-8 tabular-nums hover:underline'>
          {signal ? <span className='bg-signal px-1.5 font-bold text-signal-foreground'>{value}</span> : typeof value === 'number' ? value.toLocaleString('en-US') : value}
        </AppLink>
      </dd>
    </div>
  );
}

function Recent() {
  const client = useClient();
  const [limit, setLimit] = useState(16);
  const [isExporting, setExporting] = useState(false);
  const query = useRead('stock.recent', { limit }, { keep: true });
  return (
    <section aria-labelledby='recent' className='min-w-0'>
      <SectionTitle id='recent' aside={
        <button type='button' disabled={isExporting} className={linkClass} onClick={async () => {
          setExporting(true);
          try { await exportMovements(client); } catch { toast.error('The export didn\u2019t finish. Try again.'); } finally { setExporting(false); }
        }}>{isExporting ? 'Exporting…' : 'Export CSV'}</button>
      }>Recent movements</SectionTitle>
      <Await query={query} rows={12}>{(data) => data.movements.length === 0 ? <Empty title='No movements yet.'>Receive some stock and it shows up here.</Empty> : (
        <>
          <ul className='border-t border-rule-strong text-sm'>
            {mergeMoves(data.movements).map(({ movement }) => (
              <li key={movement.id} className='grid grid-cols-[minmax(0,1fr)_auto] gap-4 border-b py-2'>
                <MovementText movement={movement} userId={client.user.id} showItem />
                <span className='font-mono whitespace-nowrap text-muted-foreground tabular-nums'>{formatQty(movement.before)} <span aria-label='to'>›</span> <b className='text-foreground'>{formatQty(movement.after)}</b></span>
              </li>
            ))}
          </ul>
          {data.more ? <Button variant='outline' size='sm' className='mt-3' disabled={query.isFetching} onClick={() => setLimit(limit + 30)}>Show more</Button> : null}
        </>
      )}</Await>
    </section>
  );
}

function FirstSteps({ setup }: { setup: Output<'workspace.overview'>['setup'] }) {
  const { act, isBusy } = useAct();
  const isOwner = useCan('owner');
  const isManager = useCan('manager');
  const steps = [
    { done: setup.bins, title: 'Draw your shelves', text: 'Add a location, then its shelves and bins. Each bin gets a short code such as A1.', to: 'shelves', label: 'Add shelves', drawing: 'box' },
    { done: setup.items, title: 'Add your items', text: 'Import a spreadsheet, or add the first few by hand.', to: 'import', label: 'Import a CSV', drawing: 'chain' },
    { done: setup.movements, title: 'Record a movement', text: 'Type \u201creceive 20\u201d and an item in the box at the top, or scan a label with your phone.', to: 'items', label: 'See items', drawing: 'cassette' }
  ];
  if (!isManager) return <Empty title='This workspace is still empty.'>A manager needs to add shelves and items first.</Empty>;
  return (
    <div className='max-w-3xl'>
      <p className='text-sm text-muted-foreground'>Three steps and your counts are live.</p>
      <ol className='mt-4 border-t border-rule-strong'>
        {steps.map((step, i) => (
          <li key={step.title} className='grid grid-cols-[1.5rem_minmax(0,1fr)] items-center gap-x-4 gap-y-3 border-b py-4 sm:grid-cols-[1.5rem_5rem_minmax(0,1fr)_auto]'>
            <span className='font-mono text-lg'>{i + 1}</span>
            <Drawing name={step.drawing} className='hidden h-14 w-20 sm:block' />
            <div>
              <h2 className='text-base'>{step.title}{step.done ? <span className='ml-2 text-sm font-normal text-muted-foreground'>Done</span> : null}</h2>
              <p className='text-sm text-muted-foreground'>{step.text}</p>
            </div>
            <Button asChild variant={!step.done && steps.findIndex((s) => !s.done) === i ? 'default' : 'outline'} className='max-sm:col-start-2 max-sm:justify-self-start'><AppLink to={step.to}>{step.label}</AppLink></Button>
          </li>
        ))}
      </ol>
      {isOwner && !setup.bins ? (
        <div className='mt-8 flex flex-wrap items-center justify-between gap-4 bg-muted p-4'>
          <p className='max-w-md text-sm'>Rather look around first? Load Pedal &amp; Post, a made-up bicycle shop with 38 shelves and 90 days of history. You can delete the workspace later.</p>
          <Button variant='outline' disabled={isBusy} onClick={async () => { if (await act('workspace.loadSample', {})) toast('The sample data is loaded.'); }}>{isBusy ? 'Loading…' : 'Load the sample data'}</Button>
        </div>
      ) : null}
    </div>
  );
}
