import { useEffect, useMemo, useState } from 'react';
import { useClient, useRead } from '~/client/client';
import { plural } from '~/client/format';
import { Button } from '~/components/ui/button';
import { binPayload, canEncode } from '~/core/barcode';
import type { ItemRow } from '~/core/services/items';
import type { ScreenProps } from '../App';
import { Code128, QrCode } from '../Barcode';
import { useAppNavigate } from '../CommandBox';
import { ItemPicker } from '../ItemPicker';
import { Empty, Field, Page, Tabs } from '../ui';

/** Label sheets in millimeters: page, grid, label, margins and gaps. */
const sheets = {
  'letter-30': { name: 'Letter, 30 labels, 2⅝ × 1 in', page: 'letter', width: 215.9, height: 279.4, columns: 3, rows: 10, w: 66.68, h: 25.4, left: 4.76, top: 12.7, gapX: 3.18, gapY: 0 },
  'a4-24': { name: 'A4, 24 labels, 63.5 × 33.9 mm', page: 'A4', width: 210, height: 297, columns: 3, rows: 8, w: 63.5, h: 33.9, left: 7.25, top: 12.9, gapX: 2.5, gapY: 0 },
  'a4-14': { name: 'A4, 14 labels, 99.1 × 38.1 mm', page: 'A4', width: 210, height: 297, columns: 2, rows: 7, w: 99.1, h: 38.1, left: 4.65, top: 15.15, gapX: 2.5, gapY: 0 }
} as const;
type SheetKey = keyof typeof sheets;
type Codes = 'both' | 'bars' | 'qr';
type Label = { key: string; title: string; name: string; code: string; note: string };

export default function Labels({ search }: ScreenProps) {
  const client = useClient();
  const go = useAppNavigate();
  const plan = useRead('places.plan', {});
  const kind = search.bins !== undefined ? 'bins' : 'items';
  const ids = useMemo(() => (search[kind] ?? '').split(',').filter(Boolean), [search, kind]);
  const [sheetKey, setSheetKey] = useState<SheetKey>('letter-30');
  const [codes, setCodes] = useState<Codes>('both');
  const [copies, setCopies] = useState(1);
  const [skip, setSkip] = useState(0);
  const [items, setItems] = useState<Map<string, ItemRow>>(new Map());
  const sheet = sheets[sheetKey];
  const setIds = (next: string[]) => void go('labels', { [kind]: next.join(',') }, { replace: true });

  useEffect(() => {
    let isCurrent = true;
    const missing = kind === 'items' ? ids.filter((id) => !items.has(id)) : [];
    void Promise.all(missing.map((id) => client.call('items.get', { id }).catch(() => null))).then((loaded) => {
      if (isCurrent && loaded.length > 0) setItems((current) => new Map([...current, ...loaded.flatMap((item) => (item ? [[item.id, item] as const] : []))]));
    });
    return () => { isCurrent = false; };
  }, [ids, kind]); // eslint-disable-line react-hooks/exhaustive-deps

  const bins = plan.data?.bins ?? [];
  const labels: Label[] = kind === 'bins'
    ? ids.flatMap((id) => { const bin = bins.find((entry) => entry.id === id); return bin ? [{ key: id, title: bin.code, name: bin.name, code: binPayload(bin.code), note: plan.data!.locations.find((entry) => entry.id === bin.locationId)?.name ?? '' }] : []; })
    : ids.flatMap((id) => { const item = items.get(id); const code = item?.barcode ?? item?.sku; return item && code && canEncode(code) ? [{ key: id, title: item.sku, name: item.name, code, note: bins.find((bin) => bin.id === item.homeBinId)?.code ?? '' }] : []; });
  const cells: (Label | null)[] = [...Array<null>(skip).fill(null), ...labels.flatMap((label) => Array<Label>(copies).fill(label))];
  const perPage = sheet.columns * sheet.rows;
  const pages = labels.length === 0 ? [] : Array.from({ length: Math.ceil(cells.length / perPage) }, (_, i) => cells.slice(i * perPage, (i + 1) * perPage));

  return (
    <Page title='Labels' note={labels.length > 0 ? `${plural(labels.length * copies, 'label')} on ${plural(pages.length, 'sheet')}` : 'Print barcodes for items and bins, ready to scan.'}
      actions={<Button disabled={labels.length === 0} onClick={() => window.print()}>Print labels</Button>}>
      <style>{`@media print { @page { size: ${sheet.page}; margin: 0; } main > div { max-width: none !important; padding: 0 !important; } main header { display: none; } }`}</style>
      <div className='grid gap-x-10 gap-y-8 lg:grid-cols-[20rem_minmax(0,1fr)] print:block'>
        <div className='no-print space-y-5'>
          <Tabs label='What to label' value={kind} onChange={(next) => void go('labels', { [next]: '' }, { replace: true })} options={[{ value: 'items', label: 'Items' }, { value: 'bins', label: 'Bins' }]} />
          {kind === 'items' ? <ItemPicker exclude={ids} onPick={(item) => setIds([...ids, item.id])} /> : (
            <fieldset>
              <legend className='mb-1.5 flex w-full justify-between text-sm font-medium'>Bins <button type='button' className='font-normal underline underline-offset-3' onClick={() => setIds(ids.length === bins.length ? [] : bins.map((bin) => bin.id))}>{ids.length === bins.length && bins.length ? 'None' : 'All'}</button></legend>
              <div className='flex flex-wrap gap-1'>{bins.map((bin) => <button key={bin.id} type='button' aria-pressed={ids.includes(bin.id)} title={bin.name} onClick={() => setIds(ids.includes(bin.id) ? ids.filter((id) => id !== bin.id) : [...ids, bin.id])} className='h-8 min-w-10 border border-input px-1.5 font-mono text-sm hover:bg-muted aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground'>{bin.code}</button>)}</div>
            </fieldset>
          )}
          {kind === 'items' && labels.length > 0 ? (
            <ul className='max-h-52 overflow-y-auto border-t border-rule-strong text-sm'>{labels.map((label) => <li key={label.key} className='flex items-center justify-between gap-2 border-b py-1'><span className='truncate'><span className='font-mono'>{label.title}</span> <span className='text-muted-foreground'>{label.name}</span></span><button type='button' className='grid size-7 shrink-0 place-items-center text-lg leading-none text-muted-foreground hover:bg-muted' aria-label={`Remove ${label.title}`} onClick={() => setIds(ids.filter((id) => id !== label.key))}>×</button></li>)}</ul>
          ) : null}
          <Field label='Sheet'>{(id) => <select id={id} className='field' value={sheetKey} onChange={(event) => { setSheetKey(event.target.value as SheetKey); setSkip(0); }}>{Object.entries(sheets).map(([key, entry]) => <option key={key} value={key}>{entry.name}</option>)}</select>}</Field>
          <Field label='Code'>{(id) => <select id={id} className='field' value={codes} onChange={(event) => setCodes(event.target.value as Codes)}><option value='both'>Barcode and QR code</option><option value='bars'>Barcode only</option><option value='qr'>QR code only</option></select>}</Field>
          <div className='grid grid-cols-2 gap-3'>
            <Field label='Copies of each'>{(id) => <input id={id} type='number' min={1} max={100} className='field font-mono' value={copies} onChange={(event) => setCopies(Math.max(1, Math.min(100, Math.round(Number(event.target.value)) || 1)))} />}</Field>
            <Field label='Skip first'>{(id) => <input id={id} type='number' min={0} max={perPage - 1} className='field font-mono' value={skip} onChange={(event) => setSkip(Math.max(0, Math.min(perPage - 1, Math.round(Number(event.target.value)) || 0)))} />}</Field>
          </div>
          <p className='text-xs text-muted-foreground'>Print at 100%, without “fit to page”. Skip the labels already used on a sheet.</p>
        </div>
        <div className='min-w-0'>
          {pages.length === 0 ? <div className='no-print'><Empty title={kind === 'items' ? 'Choose items to label.' : 'Choose bins to label.'}>{kind === 'items' ? 'Search here, or select rows on the Items page and pick “Print labels”.' : 'Each label holds the bin’s code, so scanning it sets where stock goes.'}</Empty></div>
            : pages.map((page, index) => <Sheet key={index} sheet={sheet} cells={page} codes={codes} isLast={index === pages.length - 1} />)}
        </div>
      </div>
    </Page>
  );
}

function Sheet({ sheet, cells, codes, isLast }: { sheet: (typeof sheets)[SheetKey]; cells: (Label | null)[]; codes: Codes; isLast: boolean }) {
  return (
    // On screen the sheet shrinks to the column with container units; on paper it is life size.
    <div className='@container mb-6 print:mb-0' style={{ breakAfter: isLast ? 'auto' : 'page' }}>
      <div data-sheet className='relative w-full border border-rule-strong bg-white text-black [--mm:calc(100cqw/var(--sheet))] print:border-0 print:[--mm:1mm]' style={{ '--sheet': sheet.width, aspectRatio: `${sheet.width} / ${sheet.height}` } as React.CSSProperties}>
        <div className='hidden print:block' style={{ width: `${sheet.width}mm`, height: `${sheet.height - 0.5}mm` }} />
        {cells.map((label, index) => {
          const column = index % sheet.columns;
          const row = Math.floor(index / sheet.columns);
          const mm = (value: number) => `calc(${value} * var(--mm))`;
          return (
            <div key={index} className='absolute overflow-hidden outline-1 outline-dashed outline-neutral-300 print:outline-0' style={{ left: mm(sheet.left + column * (sheet.w + sheet.gapX)), top: mm(sheet.top + row * (sheet.h + sheet.gapY)), width: mm(sheet.w), height: mm(sheet.h), padding: mm(2.2) }}>
              {label ? (
                <div className='flex h-full' style={{ gap: mm(1.6) }}>
                  <div className='flex min-w-0 flex-1 flex-col'>
                    <div className='flex items-baseline justify-between font-mono font-bold' style={{ fontSize: mm(sheet.h > 30 ? 5 : 4), lineHeight: 1.1, gap: mm(1) }}><span className='truncate'>{label.title}</span>{label.note ? <span className='shrink-0 font-normal' style={{ fontSize: mm(2.8) }}>{label.note}</span> : null}</div>
                    <p className='truncate' style={{ fontSize: mm(2.6), lineHeight: 1.35 }}>{label.name}</p>
                    {codes !== 'qr' ? <div className='mt-auto'><Code128 value={label.code} className='block w-full' height={sheet.h > 30 ? 34 : 26} /><p className='text-center font-mono' style={{ fontSize: mm(2.4), lineHeight: 1.2 }}>{label.code}</p></div> : null}
                  </div>
                  {codes !== 'bars' ? <QrCode value={label.code} className={codes === 'qr' ? 'h-full w-auto shrink-0' : 'w-[27%] shrink-0 self-center'} /> : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
