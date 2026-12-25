import { useState } from 'react';
import { toast } from 'sonner';
import { newRequestId, useAct, useCan, useClient, useRead } from '~/client/client';
import { money, qty as csvQty, saveCsv } from '~/client/exports';
import { daysFromNow, formatDay, plural } from '~/client/format';
import { Drawing } from '~/components/Drawing';
import { Button } from '~/components/ui/button';
import type { Output } from '~/core/api';
import { fitsUnit, formatMoney, formatQty, parseMoney, parseQty, plainQty, unitName } from '~/core/qty';
import type { ScreenProps } from '../App';
import { useAppNavigate } from '../CommandBox';
import { ItemPicker } from '../ItemPicker';
import { AppLink, Await, Field, linkClass, Page, Signal } from '../ui';
import { statusNames } from './Orders';

type OrderData = Output<'orders.get'>;

export default function Order({ id }: ScreenProps) {
  const query = useRead('orders.get', { id });
  return query.data ? <Detail order={query.data} key={`${query.data.status}`} /> : <Page title='Order'><Await query={query}>{() => null}</Await></Page>;
}

function Detail({ order }: { order: OrderData }) {
  const isManager = useCan('manager');
  const isDraft = order.status === 'draft';
  const isOpen = order.status === 'sent' || order.status === 'partly';
  const late = order.late && order.expectedAt ? -daysFromNow(order.expectedAt) : 0;
  return (
    <Page
      title={<><AppLink to='orders' className='no-print mb-1 block text-sm font-normal text-muted-foreground hover:underline'>Orders</AppLink>Order {order.number}<span className='ml-3 text-base font-normal text-muted-foreground'>{statusNames[order.status]}</span>{order.late ? <Signal className='ml-2 align-middle'>LATE</Signal> : null}</>}
      actions={<>
        <Button variant='outline' onClick={() => saveCsv(`order-${order.number}`, ['SKU', 'Name', 'Ordered', 'Received', 'Unit', 'Unit cost'], order.lines.map((line) => [line.sku, line.name, csvQty(line.qty), csvQty(line.received), line.unit, money(line.cost)]))}>Export CSV</Button>
        <Button variant='outline' disabled={order.lines.length === 0} onClick={() => window.print()}>Print or save as PDF</Button>
      </>}
    >
      <dl className='mb-6 grid gap-x-8 gap-y-3 border-t border-rule-strong pt-3 text-sm sm:grid-cols-3 print:grid-cols-3'>
        <div><dt className='text-xs text-muted-foreground'>Supplier</dt><dd className='font-medium'>{order.supplier}</dd><dd className='text-muted-foreground'>{order.supplierEmail ? <a className={linkClass} href={`mailto:${order.supplierEmail}?subject=${encodeURIComponent(`Order ${order.number} from ${order.workspace}`)}`}>{order.supplierEmail}</a> : null}{order.supplierPhone ? <span className='block'>{order.supplierPhone}</span> : null}</dd></div>
        <div><dt className='text-xs text-muted-foreground'>Ordered by</dt><dd className='font-medium'>{order.workspace}</dd><dd className='text-muted-foreground'>{order.createdBy}, {formatDay(order.sentAt ?? order.createdAt)}</dd></div>
        <div><dt className='text-xs text-muted-foreground'>{order.receivedAt ? 'Received' : 'Expected'}</dt><dd className='font-medium'>{order.receivedAt ? formatDay(order.receivedAt) : order.expectedAt ? formatDay(order.expectedAt) : `${plural(order.leadDays, 'day')} after sending`}</dd>{late > 0 ? <dd className='text-muted-foreground'>{plural(late, 'day')} late</dd> : null}</div>
      </dl>
      {isDraft && isManager ? <Draft order={order} /> : <Lines order={order} canReceive={isOpen} />}
    </Page>
  );
}

type DraftLine = { itemId: string; sku: string; name: string; unit: string; drawing: string; qty: string; cost: string };

function Draft({ order }: { order: OrderData }) {
  const client = useClient();
  const go = useAppNavigate();
  const { act, isBusy } = useAct();
  const [lines, setLines] = useState<DraftLine[]>(() => order.lines.map((line) => ({ ...line, qty: plainQty(line.qty), cost: (line.cost / 100).toFixed(2) })));
  const [note, setNote] = useState(order.note);
  const [isDirty, setDirty] = useState(false);
  const change = (index: number, next: Partial<DraftLine>) => { setLines(lines.map((line, i) => (i === index ? { ...line, ...next } : line))); setDirty(true); };
  const read = lines.map((line) => { const qty = parseQty(line.qty); return { itemId: line.itemId, qty: qty && fitsUnit(qty, line.unit) ? qty : null, cost: parseMoney(line.cost || '0') }; });
  const isValid = read.every((line) => line.qty !== null && line.cost !== null);
  const total = read.reduce((sum, line) => sum + ((line.qty ?? 0) * (line.cost ?? 0)) / 1000, 0);
  const save = () => act('orders.update', { id: order.id, note, lines: read as { itemId: string; qty: number; cost: number }[] });
  return (
    <>
      <table className='grid-table'>
        <thead><tr><th className='w-11 max-sm:hidden'><span className='sr-only'>Drawing</span></th><th className='max-sm:pl-0'>Item</th><th className='num'>Quantity</th><th className='num'>Unit cost</th><th className='num hidden sm:table-cell'>Total</th><th className='no-print'><span className='sr-only'>Remove</span></th></tr></thead>
        <tbody>{lines.map((line, index) => (
          <tr key={line.itemId}>
            <td className='w-11 py-1! max-sm:hidden'><Drawing name={line.drawing} className='h-7 w-9 [--main-line:1]' /></td>
            <td className='max-w-0 w-full max-sm:pl-0'><span className='block truncate font-mono'>{line.sku}</span><span className='block truncate text-xs leading-4 text-muted-foreground'>{line.name}</span></td>
            <td className='num'><span className='inline-flex items-center gap-1.5'><input className='field h-8 w-16 text-right font-mono' inputMode='decimal' aria-label={`Quantity of ${line.sku}`} aria-invalid={read[index].qty === null || undefined} value={line.qty} onChange={(event) => change(index, { qty: event.target.value })} /><span className='w-6 text-left font-sans text-xs text-muted-foreground'>{line.unit}</span></span></td>
            <td className='num'><input className='field h-8 w-20 text-right font-mono' inputMode='decimal' aria-label={`Unit cost of ${line.sku}`} aria-invalid={read[index].cost === null || undefined} value={line.cost} onChange={(event) => change(index, { cost: event.target.value })} /></td>
            <td className='num hidden sm:table-cell'>{formatMoney(Math.round(((read[index].qty ?? 0) * (read[index].cost ?? 0)) / 1000), client.currency)}</td>
            <td className='no-print'><button type='button' className='grid size-8 place-items-center text-lg text-muted-foreground hover:bg-muted hover:text-foreground' aria-label={`Remove ${line.sku}`} onClick={() => { setLines(lines.filter((_, i) => i !== index)); setDirty(true); }}>×</button></td>
          </tr>
        ))}
        {lines.length === 0 ? <tr><td colSpan={6} className='py-6! text-muted-foreground'>No lines yet. Add the first item below.</td></tr> : null}</tbody>
      </table>
      <p className='flex justify-end gap-4 py-3 text-sm'><span className='text-muted-foreground'>Total</span><b className='font-mono'>{formatMoney(Math.round(total), client.currency)}</b></p>
      <div className='no-print mt-1 grid max-w-3xl gap-4 md:grid-cols-2'>
        <ItemPicker exclude={lines.map((line) => line.itemId)} onPick={async (item) => {
          const detail = await client.call('items.get', { id: item.id });
          setLines((current) => [...current, { itemId: item.id, sku: item.sku, name: item.name, unit: item.unit, drawing: item.drawing, qty: plainQty(detail.packQty), cost: (detail.cost / 100).toFixed(2) }]);
          setDirty(true);
        }} />
        <Field label={<span className='sr-only'>Note for the supplier</span>}>{(id) => <textarea id={id} rows={2} maxLength={500} className='field' placeholder='Note for the supplier' value={note} onChange={(event) => { setNote(event.target.value); setDirty(true); }} />}</Field>
      </div>
      <div className='no-print mt-6 flex flex-wrap gap-2 border-t pt-4'>
        <Button disabled={isBusy || !isValid || lines.length === 0} onClick={async () => { if (isDirty && !(await save())) return; if (await act('orders.markSent', { id: order.id })) toast(`Order ${order.number} is marked as sent.`); }}>Mark as sent</Button>
        <Button variant='outline' disabled={isBusy || !isDirty || !isValid} onClick={async () => { if (await save()) { setDirty(false); toast('Saved.'); } }}>Save draft</Button>
        <Button variant='ghost' disabled={isBusy} onClick={async () => { if (await act('orders.removeDraft', { id: order.id })) await go('orders'); }}>Delete draft</Button>
        <p className='basis-full text-sm text-muted-foreground'>Binwise doesn’t email suppliers. Print the order or save it as a PDF, send it your way, then mark it as sent.</p>
      </div>
    </>
  );
}

function Lines({ order, canReceive }: { order: OrderData; canReceive: boolean }) {
  const client = useClient();
  const plan = useRead('places.plan', {});
  const { act, isBusy } = useAct();
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [bins, setBins] = useState<Record<string, string>>({});
  const [requestId, setRequestId] = useState(newRequestId);
  const total = order.lines.reduce((sum, line) => sum + (line.qty * line.cost) / 1000, 0);
  const binOf = (line: OrderData['lines'][number]) => bins[line.id] ?? line.homeBinId ?? plan.data?.bins[0]?.id ?? '';
  const entries = order.lines.map((line) => { const text = amounts[line.id]?.trim() ?? ''; const qty = text ? parseQty(text) : 0; return { line, qty, isWrong: qty === null || qty > line.qty - line.received || !fitsUnit(qty, line.unit) }; });
  const ready = entries.filter((entry) => entry.qty && !entry.isWrong);
  const openLines = order.lines.filter((line) => line.received < line.qty);
  return (
    <form onSubmit={async (event) => {
      event.preventDefault();
      const result = await act('orders.receive', { id: order.id, requestId, lines: ready.map(({ line, qty }) => ({ lineId: line.id, qty: qty!, binId: binOf(line) })) });
      if (!result) return;
      toast(`Received ${plural(ready.length, 'line')}. Stock is up to date.`);
      setAmounts({});
      setRequestId(newRequestId());
    }}>
      <table className='grid-table'>
        <thead><tr><th className='w-11 max-sm:hidden'><span className='sr-only'>Drawing</span></th><th className='max-sm:pl-0'>Item</th><th className='num'>Ordered</th><th className='num hidden sm:table-cell'>Received</th><th className='num hidden md:table-cell print:table-cell'>Unit cost</th><th className='num hidden md:table-cell print:table-cell'>Total</th>{canReceive ? <><th className='num no-print'>Arrived now</th><th className='no-print hidden sm:table-cell'>Into</th></> : null}</tr></thead>
        <tbody>{entries.map(({ line, isWrong }) => {
          const open = line.qty - line.received;
          return (
            <tr key={line.id}>
              <td className='w-11 py-1! max-sm:hidden'><Drawing name={line.drawing} className='h-7 w-9 [--main-line:1]' /></td>
              <td className='max-w-0 w-full max-sm:pl-0'><AppLink to={`items/${line.itemId}`} className='block hover:underline'><span className='block truncate font-mono'>{line.sku}</span><span className='block truncate text-xs leading-4 text-muted-foreground'>{line.name}</span></AppLink></td>
              <td className='num'>{formatQty(line.qty)} <span className='font-sans text-xs text-muted-foreground'>{unitName(line.qty, line.unit)}</span></td>
              <td className='num hidden sm:table-cell'>{formatQty(line.received)}</td>
              <td className='num hidden md:table-cell print:table-cell'>{formatMoney(line.cost, client.currency)}</td>
              <td className='num hidden md:table-cell print:table-cell'>{formatMoney(Math.round((line.qty * line.cost) / 1000), client.currency)}</td>
              {canReceive ? open > 0 ? <>
                <td className='num no-print'><input className='field h-8 w-20 text-right font-mono' inputMode='decimal' placeholder={plainQty(open)} aria-label={`Arrived now: ${line.sku}, ${formatQty(open)} open`} aria-invalid={isWrong || undefined} value={amounts[line.id] ?? ''} onChange={(event) => setAmounts({ ...amounts, [line.id]: event.target.value })} /></td>
                <td className='no-print hidden sm:table-cell'><select className='field h-8 w-24 font-mono' aria-label={`Bin for ${line.sku}`} value={binOf(line)} onChange={(event) => setBins({ ...bins, [line.id]: event.target.value })}>{plan.data?.bins.map((bin) => <option key={bin.id} value={bin.id}>{bin.code}</option>)}</select></td>
              </> : <><td className='no-print text-right text-xs text-muted-foreground'>Complete</td><td className='no-print hidden sm:table-cell' /></> : null}
            </tr>
          );
        })}</tbody>
      </table>
      <p className='flex flex-wrap justify-end gap-x-4 gap-y-1 py-3 text-sm'>{order.note ? <span className='mr-auto text-muted-foreground'>Note: {order.note}</span> : null}<span className='text-muted-foreground'>Total</span><b className='font-mono'>{formatMoney(Math.round(total), client.currency)}</b></p>
      {canReceive ? (
        <div className='no-print mt-2 flex flex-wrap items-center gap-2 border-t pt-4'>
          <Button type='submit' disabled={isBusy || ready.length === 0 || entries.some((entry) => entry.isWrong)}>{ready.length > 0 ? `Receive ${plural(ready.length, 'line')}` : 'Receive'}</Button>
          <Button type='button' variant='outline' onClick={() => setAmounts(Object.fromEntries(openLines.map((line) => [line.id, plainQty(line.qty - line.received)])))}>Everything arrived</Button>
          {entries.some((entry) => entry.isWrong) ? <p role='alert' className='text-sm text-destructive'>An amount is more than what’s still open.</p> : <p className='text-sm text-muted-foreground'>Each line becomes a movement in the history.</p>}
        </div>
      ) : null}
    </form>
  );
}
