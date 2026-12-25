import { createFileRoute, Link } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { Code128, QrCode } from '~/app/Barcode';
import { CommandBox } from '~/app/CommandBox';
import { ExplainProvider, useExplain } from '~/app/explain';
import { MapLegend, ShelfMap } from '~/app/ShelfMap';
import { Arrow, Count, linkClass, Loading, Tabs, useChanged } from '~/app/ui';
import { ClientProvider, useDates, useRead } from '~/client/client';
import { describeMovement, mergeMoves, plural } from '~/client/format';
import { tryClient } from '~/client/try-client';
import { Drawing } from '~/components/Drawing';
import { SiteFooter, SiteHeader } from '~/components/Site';
import { Button } from '~/components/ui/button';
import { limits, reorder } from '~/config';
import type { FoundItem } from '~/core/command';
import { formatDelta, formatQty } from '~/core/qty';
import type { BinRow, LocationRow } from '~/core/services/places';
import { cn } from '~/lib/utils';
import { site, siteUrl } from '~/lib/site';
import { families, locations } from '~/sample/pedal-and-post';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/')({
  head: () => {
    const head = seo({
      title: 'Binwise, stock tracking down to the shelf',
      description: site.description,
      path: '/',
      jsonLd: { '@context': 'https://schema.org', '@type': 'WebApplication', name: site.name, url: siteUrl('/'), description: site.description, applicationCategory: 'BusinessApplication', operatingSystem: 'Any' }
    });
    return head;
  },
  component: Landing
});

const client = tryClient();

/** The plan before the sample data arrives: same shelves, still empty. */
const emptyPlan: { locations: LocationRow[]; bins: BinRow[] } = {
  locations: locations.map((location, i) => ({ id: `l${i + 1}`, name: location.name, planWidth: location.planWidth, planHeight: location.planHeight, fixtures: location.fixtures })),
  bins: locations.flatMap((location, i) => location.bins.map(([code, name, x, y, width, height]) => ({ id: `b-${code.toLowerCase()}`, code, name, locationId: `l${i + 1}`, x, y, width, height, items: 0, fill: 0, low: 0, out: 0 })))
};
const itemCount = families.reduce((sum, family) => sum + family.items.length, 0);
const examples = ['take 4 chain-11', 'receive 25 tube-700', 'move 2 pump to B3', 'brake pads'];

function Landing() {
  return (
    <ClientProvider value={client}>
      <ExplainProvider>
        <SiteHeader />
        <main>
          <Bench />
          <Photo />
          <Scanning />
          <Sum />
          <Specification />
        </main>
        <SiteFooter />
      </ExplainProvider>
    </ClientProvider>
  );
}

/** The working product: the real command box, shelf map and history. */
function Bench() {
  const [text, setText] = useState(examples[0]);
  const [item, setItem] = useState<FoundItem | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const live = useRead('places.plan', {});
  const plan = live.data ?? emptyPlan;
  const history = useRead('stock.explain', { itemId: item?.id ?? '' }, { enabled: item !== null, keep: true });
  const detail = useRead('items.get', { id: item?.id ?? '' }, { enabled: item !== null, keep: true });
  const levels = useMemo(() => (item && detail.data?.id === item.id ? detail.data.levels : item?.levels.map((level) => ({ ...level, locationId: plan.bins.find((bin) => bin.id === level.binId)?.locationId ?? '' })) ?? []).filter((level) => level.qty > 0), [item, detail.data, plan]);
  const lit = useMemo(() => (item ? new Map(levels.map((level) => [level.binId, formatQty(level.qty)])) : undefined), [item, levels]);
  const main = [...levels].sort((a, b) => b.qty - a.qty)[0];
  const home = levels.find((level) => level.binId === item?.homeBinId) ?? main;
  const location = plan.locations.find((entry) => entry.id === (chosen ?? home?.locationId)) ?? plan.locations[0];
  return (
    <section className='mx-auto max-w-[1440px] px-4 pt-9 pb-14 md:px-6 md:pt-12 md:pb-20'>
      <h1 className='display text-[2.6rem] leading-[0.98] sm:text-6xl xl:text-[5.25rem]'>Know what’s on every shelf</h1>
      <p className='mt-4 max-w-2xl text-base text-muted-foreground md:text-lg'>
        Binwise tracks stock for shops, workshops and small warehouses. This is the real thing, running on a made-up bicycle shop. Press Apply, or type your own.
      </p>
      <div className='mt-7'>
        <CommandBox variant='hero' text={text} onText={setText} onItem={(next) => { if (next) { setItem(next); setChosen(null); } }} />
        <div className='mt-3 flex flex-wrap gap-2' role='group' aria-label='Examples'>
          {examples.map((example) => <button key={example} type='button' onClick={() => setText(example)} aria-pressed={text === example} className='h-9 border border-input px-3 font-mono text-sm hover:bg-muted aria-pressed:border-foreground'>{example}</button>)}
        </div>
      </div>
      <div className='mt-8 grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]'>
        <div className='min-w-0'>
          <div className='mb-2'><Tabs label='Location' value={location.id} onChange={setChosen} options={plan.locations.map((entry) => ({ value: entry.id, label: entry.name }))} /></div>
          <ShelfMap location={location} bins={plan.bins.filter((bin) => bin.locationId === location.id)} lit={lit}
            onSelect={(id) => setText(plan.bins.find((bin) => bin.id === id)?.code.toLowerCase() ?? '')} />
          <div className='mt-2'><MapLegend /></div>
        </div>
        <History item={item} onHand={detail.data?.id === item?.id ? detail.data?.onHand : undefined} data={history.data?.item && item && history.data.item.sku === item.sku ? history.data : undefined} />
      </div>
    </section>
  );
}

function History({ item, onHand, data }: { item: FoundItem | null; onHand?: number; data?: { qty: number; movements: import('~/core/services/stock').MovementRow[]; earlier: { count: number; total: number } } }) {
  const explain = useExplain();
  const dates = useDates();
  const steps = data ? mergeMoves(data.movements) : [];
  const rows = steps.slice(0, 6);
  const shown = rows.reduce((sum, step) => sum + step.delta, 0);
  const older = data ? { count: data.earlier.count + steps.length - rows.length, total: data.qty - shown } : null;
  const changed = useChanged(data?.movements[0]?.id);
  return (
    <aside aria-label='History' className='min-w-0'>
      <div className='flex h-10 items-center justify-between gap-4'>
        <h2 className='truncate text-base'>{item ? <>Why <span className='font-mono'>{item.sku}</span> is <Count value={onHand ?? item.onHand} itemId={item.id} sku={item.sku} /></> : 'Why the count is what it is'}</h2>
      </div>
      {!item || !data || !older ? <Loading rows={7} /> : (
        <table className='grid-table'>
          <thead><tr><th>What happened</th><th className='num'>Change</th></tr></thead>
          <tbody>
            {rows.map(({ movement, delta }, index) => (
              <tr key={movement.id} className={cn(changed && index === 0 && '[&>td]:bg-accent')}>
                <td>{describeMovement(movement)}<span className='block text-xs leading-4 text-muted-foreground'>{dates.when(movement.createdAt)}, {movement.userName}</span></td>
                <td className='num align-top!'>{formatDelta(delta)}</td>
              </tr>
            ))}
            {older.count > 0 ? <tr><td><button type='button' className={`text-left ${linkClass}`} onClick={() => explain({ itemId: item.id })}>{plural(older.count, 'earlier movement')}</button></td><td className='num'>{formatDelta(older.total)}</td></tr> : null}
          </tbody>
          <tfoot><tr><td className='border-0! font-semibold'>On hand</td><td className='num border-0! text-lg font-bold'>{formatQty(data.qty)}</td></tr></tfoot>
        </table>
      )}
    </aside>
  );
}

function Photo() {
  return (
    <section className='border-y border-rule-strong'>
      <picture>
        <source media='(max-width: 640px)' srcSet='/photos/truing-stand-tall.webp' width={900} height={985} />
        <img src='/photos/truing-stand-1400.webp' srcSet='/photos/truing-stand-800.webp 800w, /photos/truing-stand-1400.webp 1400w, /photos/truing-stand-2000.webp 2000w' sizes='100vw' width={2000} height={1000} loading='lazy' alt='A bicycle wheel clamped in a truing stand on a workshop bench' className='block h-[26rem] w-full object-cover md:h-[38rem]' />
      </picture>
    </section>
  );
}

function Scanning() {
  return (
    <section className='mx-auto grid max-w-[1440px] items-center gap-x-16 gap-y-10 px-4 py-16 md:px-6 md:py-28 lg:grid-cols-2'>
      <div className='bg-muted px-5 py-10 sm:px-12 sm:py-16'>
        <div className='mx-auto flex max-w-lg gap-5 border border-black/20 bg-white p-5 text-black sm:p-7'>
          <div className='min-w-0 flex-1'>
            <p className='flex items-baseline justify-between font-mono font-bold'><span className='text-2xl sm:text-3xl'>CHAIN-11</span><span className='text-lg font-normal'>A2</span></p>
            <p className='text-sm'>Chain, 11-speed, 118 links</p>
            <Code128 value='CHAIN-11' className='mt-4 h-16 w-full' />
            <p className='mt-1 text-center font-mono text-sm'>CHAIN-11</p>
          </div>
          <QrCode value='CHAIN-11' className='w-20 shrink-0 self-center sm:w-28' />
        </div>
      </div>
      <div className='max-w-xl'>
        <h2 className='display text-4xl leading-[1.02] md:text-5xl'>Scan with the phone in your pocket</h2>
        <p className='mt-4 text-muted-foreground md:text-lg'>Point the camera at a label. The item slides up, two big buttons change the count, and the camera keeps looking for the next one. Pictures never leave the phone.</p>
        <p className='mt-4 text-muted-foreground max-md:hidden md:text-lg'>Try it now: open <span className='font-mono text-foreground'>{siteUrl('/try/scan').replace(/^https?:\/\//, '')}</span> on your phone and scan this label from the screen.</p>
        <Button asChild size='lg' className='mt-7'><Link to='/try/$' params={{ _splat: 'scan' }}>Open the scanner</Link></Button>
      </div>
    </section>
  );
}

/** One real suggestion from the sample shop, with every step of it shown. */
function Sum() {
  const query = useRead('orders.reorder', {});
  const line = query.data?.find((entry) => entry.suggestion.pack > 1000 && entry.onOrder === 0 && entry.suggestion.qty > 0 && entry.onHand > 0) ?? query.data?.[0];
  const s = line?.suggestion;
  const steps = s && line ? [
    { value: formatQty(s.target - line.minQty), label: `for ${s.leadDays} days of delivery and ${reorder.coverDays} of cover, at the pace of the last ${s.days}` },
    { sign: '+', value: formatQty(line.minQty), label: 'the minimum you set' },
    { sign: '\u2212', value: formatQty(s.onHand + s.onOrder), label: 'already here or on order' },
    { sign: '=', value: formatQty(s.qty), label: s.pack > 1000 ? `to order, in packs of ${formatQty(s.pack)}` : 'to order', isResult: true }
  ] : null;
  return (
    <section className='border-t border-rule-strong'>
      <div className='mx-auto max-w-[1440px] px-4 py-16 md:px-6 md:py-28'>
        <div className='flex flex-wrap items-end justify-between gap-x-10 gap-y-4'>
          <h2 className='display max-w-3xl text-4xl leading-[1.02] md:text-5xl'>Reorder amounts you can check by hand</h2>
          <Link to='/try/$' params={{ _splat: 'reorder' }} className={linkClass}>See the reorder list</Link>
        </div>
        <div className='mt-10 flex items-center gap-4 border-t border-rule-strong pt-4'>
          {line ? <><Drawing name={line.drawing} className='h-12 w-16' /><p><span className='font-mono font-bold'>{line.sku}</span> <span className='text-muted-foreground'>{line.name}</span></p></> : <span className='h-12' />}
        </div>
        <ol className='mt-6 grid min-h-40 gap-y-7 sm:grid-cols-2 lg:grid-cols-4'>
          {steps?.map((step) => (
            <li key={step.label} className='flex gap-4 pr-6'>
              {step.sign ? <span className='w-7 shrink-0 font-mono text-5xl leading-none text-muted-foreground md:text-6xl'>{step.sign}</span> : null}
              <span className='min-w-0'>
                <span className={cn('inline-block font-mono text-5xl leading-none font-bold tracking-tight md:text-6xl', step.isResult && 'bg-signal px-2 text-signal-foreground')}>{step.value}</span>
                <span className='mt-3 block max-w-52 text-sm text-muted-foreground'>{step.label}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

const number = (value: number) => value.toLocaleString('en-US');

function Specification() {
  const rows: [string, string][] = [
    ['History', 'Movements are never edited or deleted. A mistake gets an opposite movement that points back to it.'],
    ['Quantities', 'Pieces, pairs, sets, boxes, meters, kilograms and liters, with up to 3 decimals. Never below zero.'],
    ['Counting', 'Pick shelves on the map and count them blind. Review the differences before they post.'],
    ['Orders', 'Drafts from the reorder list, printed or saved as a PDF, received line by line into the right shelf.'],
    ['Labels', 'Barcode and QR code on three common sheets: 30 on Letter, 24 or 14 on A4.'],
    ['Scanning', 'Phone cameras and USB scanners. Code 128, QR, EAN, UPC and Code 39.'],
    ['Import and export', `Up to ${number(limits.importRowsPerWorkspace)} rows of CSV at a time, checked line by line before anything is saved. Every list exports.`],
    ['People', 'Staff record and count. Managers also edit items, shelves and orders. Owners also manage people.'],
    ['Room for', `${number(limits.itemsPerWorkspace)} items, ${limits.locationsPerWorkspace} locations and ${limits.membersPerWorkspace} people in each workspace.`]
  ];
  return (
    <section className='border-t border-rule-strong bg-muted'>
      <div className='mx-auto grid max-w-[1440px] gap-x-16 gap-y-12 px-4 py-16 md:px-6 md:py-28 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]'>
        <div className='flex flex-col items-start'>
          <h2 className='display text-4xl leading-[1.02] md:text-5xl'>Specification</h2>
          <Drawing name='derailleur' className='mt-10 w-full max-w-md [--fine-line:0.35] [--main-line:0.8] max-lg:hidden' />
          <div className='mt-8 lg:mt-auto lg:pt-10'>
            <p className='max-w-sm'>Open the sample shop, with {itemCount} items on 38 shelves. No account, and nothing you do there leaves your browser.</p>
            <div className='mt-5 flex flex-wrap gap-2'>
              <Button asChild size='lg'><Link to='/try/$' params={{ _splat: '' }}>Try it <Arrow className='w-5' /></Link></Button>
              <Button asChild size='lg' variant='outline'><Link to='/sign-up'>Create an account</Link></Button>
            </div>
          </div>
        </div>
        <dl className='border-t border-rule-strong'>
          {rows.map(([name, text]) => <div key={name} className='grid gap-x-6 gap-y-0.5 border-b border-input/60 py-3.5 sm:grid-cols-[10rem_minmax(0,1fr)]'><dt className='font-semibold'>{name}</dt><dd className='text-muted-foreground'>{text}</dd></div>)}
        </dl>
      </div>
    </section>
  );
}
