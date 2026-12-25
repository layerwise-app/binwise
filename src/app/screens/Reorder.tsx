import { useState } from 'react';
import { toast } from 'sonner';
import { reorder } from '~/config';
import { useAct, useCan, useClient, useRead } from '~/client/client';
import { money, qty as csvQty, saveCsv } from '~/client/exports';
import { plural } from '~/client/format';
import { Drawing } from '~/components/Drawing';
import { Button } from '~/components/ui/button';
import type { Output } from '~/core/api';
import { formatMoney, formatQty, fitsUnit, parseQty, plainQty } from '~/core/qty';
import type { ScreenProps } from '../App';
import { useAppNavigate } from '../CommandBox';
import { AppLink, Await, Count, Empty, Page, StockTag } from '../ui';

type Line = Output<'orders.reorder'>[number];

export default function Reorder(_: ScreenProps) {
  const client = useClient();
  const query = useRead('orders.reorder', {});
  const groups = query.data ? [...Map.groupBy(query.data, (line) => line.supplierId).entries()] : [];
  return (
    <Page
      title='Reorder' note='Items below their minimum, by supplier.'
      actions={query.data?.length ? <Button variant='outline' onClick={() => saveCsv(client, 'reorder', ['Supplier', 'SKU', 'Name', 'On hand', 'Minimum', 'On order', 'Suggested', 'Unit', 'Unit cost'], query.data!.map((line) => [line.supplier, line.sku, line.name, csvQty(line.onHand), csvQty(line.minQty), csvQty(line.onOrder), csvQty(line.suggestion.qty), line.unit, money(line.cost)]))}>Export CSV</Button> : null}
    >
      <Await query={query}>{(lines) => lines.length === 0
        ? <Empty title='Nothing to reorder.' action={<Button variant='outline' asChild><AppLink to='items'>See all items</AppLink></Button>}>Every item is at or above its minimum.</Empty>
        : <div className='space-y-10'>{groups.map(([supplierId, group]) => <Supplier key={supplierId ?? 'none'} supplierId={supplierId} lines={group} />)}</div>}</Await>
    </Page>
  );
}

function Supplier({ supplierId, lines }: { supplierId: string | null; lines: Line[] }) {
  const client = useClient();
  const go = useAppNavigate();
  const isManager = useCan('manager');
  const { act, isBusy } = useAct();
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const read = (line: Line) => (amounts[line.id] === undefined ? line.suggestion.qty : parseQty(amounts[line.id] || '0'));
  const total = lines.reduce((sum, line) => sum + ((read(line) ?? 0) * line.cost) / 1000, 0);
  const wanted = lines.filter((line) => (read(line) ?? 0) > 0);
  const isWrong = lines.some((line) => { const value = read(line); return value === null || !fitsUnit(value, line.unit); });
  return (
    <section>
      <div className='flex flex-wrap items-end justify-between gap-x-6 gap-y-2 pb-1.5'>
        <div>
          <h2 className='text-lg leading-6'>{lines[0].supplier ?? 'No supplier'}</h2>
          <p className='text-sm text-muted-foreground'>{supplierId ? `Delivers in ${plural(lines[0].leadDays ?? 0, 'day')}` : 'Set a supplier on these items to order them.'}</p>
        </div>
        {isManager && supplierId ? (
          <Button disabled={isBusy || wanted.length === 0 || isWrong} onClick={async () => {
            const order = await act('orders.create', { supplierId, lines: wanted.map((line) => ({ itemId: line.id, qty: read(line)!, cost: line.cost })) });
            if (!order) return;
            toast(`Draft order ${order.number} is ready.`);
            await go(`orders/${order.id}`);
          }}>Make a draft order <span className='font-mono'>{formatMoney(Math.round(total), client.currency)}</span></Button>
        ) : null}
      </div>
      <table className='grid-table'>
        <thead><tr><th className='hidden w-11 md:table-cell'><span className='sr-only'>Drawing</span></th><th className='max-md:pl-0'>Item</th><th className='hidden lg:table-cell'>How the amount adds up</th><th className='num hidden sm:table-cell'>Minimum</th><th className='num'>On hand</th><th className='hidden w-12 sm:table-cell'><span className='sr-only'>State</span></th><th className='num'>Order</th></tr></thead>
        <tbody>{lines.map((line) => (
          <tr key={line.id}>
            <td className='hidden py-1! md:table-cell'><Drawing name={line.drawing} className='h-7 w-9 [--fine-line:0.4] [--main-line:1]' /></td>
            <td className='max-w-0 w-[34%] max-md:pl-0 lg:w-[26%]'>
              <AppLink to={`items/${line.id}`} className='block hover:underline'><span className='block truncate font-mono'>{line.sku}</span><span className='block truncate text-xs leading-4 text-muted-foreground'>{line.name}</span></AppLink>
              <details className='text-xs text-muted-foreground lg:hidden'><summary className='cursor-pointer py-1'>Why {formatQty(line.suggestion.qty)}?</summary><Sum line={line} /></details>
            </td>
            <td className='hidden text-xs leading-4 text-muted-foreground lg:table-cell'><Sum line={line} /></td>
            <td className='num hidden text-muted-foreground sm:table-cell'>{formatQty(line.minQty)}</td>
            <td className='num font-bold'><Count value={line.onHand} itemId={line.id} sku={line.sku} /></td>
            <td className='hidden sm:table-cell'><StockTag onHand={line.onHand} minQty={line.minQty} /></td>
            <td className='num w-28'>
              <span className='inline-flex items-center gap-1.5'>
                <input inputMode='decimal' aria-label={`Order quantity for ${line.sku}`} className='field h-8 w-16 text-right font-mono' disabled={!isManager} aria-invalid={read(line) === null || !fitsUnit(read(line)!, line.unit) || undefined} value={amounts[line.id] ?? plainQty(line.suggestion.qty)} onChange={(event) => setAmounts({ ...amounts, [line.id]: event.target.value })} />
                <span className='w-7 text-left font-sans text-xs text-muted-foreground'>{line.unit}</span>
              </span>
            </td>
          </tr>
        ))}</tbody>
      </table>
    </section>
  );
}

/** The suggestion as plain arithmetic, so nobody has to trust a black box. */
function Sum({ line }: { line: Line }) {
  const s = line.suggestion;
  const perWeek = Math.round((s.perDay * 7) / 100) * 100;
  const number = (value: number) => <span className='font-mono text-foreground'>{formatQty(value)}</span>;
  return (
    <>
      {number(s.used)} used in {s.days} days, about {number(perWeek)} a week. For {s.leadDays} + {reorder.coverDays} days that’s {number(s.target - line.minQty)}, plus the minimum {number(line.minQty)}, less {number(s.onHand)} here
      {s.onOrder > 0 ? <> and {number(s.onOrder)} on order</> : null}
      {s.pack > 1000 ? <>, in packs of {number(s.pack)}</> : null}
      {s.qty === 0 ? <>. What’s on order covers it</> : null}.
    </>
  );
}
