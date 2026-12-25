import { useState } from 'react';
import { useAct, useCan, useClient, useDates, useRead } from '~/client/client';
import { date, money, saveCsv } from '~/client/exports';
import { plural } from '~/client/format';
import { Button } from '~/components/ui/button';
import { formatMoney } from '~/core/qty';
import { orderStatuses, type OrderStatus } from '~/core/services/orders';
import type { ScreenProps } from '../App';
import { useAppNavigate } from '../CommandBox';
import { AppLink, Await, Empty, Page, Signal, Tabs } from '../ui';

export const statusNames: Record<OrderStatus, string> = { draft: 'Draft', sent: 'Sent', partly: 'Partly received', received: 'Received' };

export default function Orders({ search }: ScreenProps) {
  const client = useClient();
  const dates = useDates();
  const go = useAppNavigate();
  const isManager = useCan('manager');
  const { act, isBusy } = useAct();
  const status = (['all', 'open', ...orderStatuses] as const).find((entry) => entry === search.status) ?? 'all';
  const query = useRead('orders.list', { status }, { keep: true });
  const suppliers = useRead('suppliers.list', {});
  const [supplierId, setSupplierId] = useState('');
  return (
    <Page title='Orders' note='What you’ve asked suppliers for, and what has arrived.' actions={<>
      {query.data?.length ? <Button variant='outline' onClick={() => saveCsv(client, 'orders', ['Number', 'Status', 'Supplier', 'Lines', 'Value', 'Created', 'Sent', 'Expected', 'Days late', 'Received', 'Created by'], query.data!.map((o) => [o.number, statusNames[o.status], o.supplier, o.lines, money(o.value), date(client, o.createdAt), date(client, o.sentAt), o.expectedOn, o.daysLate, date(client, o.receivedAt), o.createdBy]))}>Export CSV</Button> : null}
      {isManager && suppliers.data?.length ? (
        <form className='flex gap-2' onSubmit={async (event) => { event.preventDefault(); const order = await act('orders.create', { supplierId }); if (order) await go(`orders/${order.id}`); }}>
          <select className='field w-48' required aria-label='Supplier for a new order' value={supplierId} onChange={(event) => setSupplierId(event.target.value)}><option value=''>Choose a supplier</option>{suppliers.data.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          <Button type='submit' disabled={isBusy || !supplierId}>New order</Button>
        </form>
      ) : null}
    </>}>
      <div className='mb-2'><Tabs label='Status' value={status} onChange={(next) => void go('orders', next === 'all' ? {} : { status: next }, { replace: true })} options={[{ value: 'all', label: 'All' }, { value: 'draft', label: 'Draft' }, { value: 'open', label: 'On the way' }, { value: 'received', label: 'Received' }]} /></div>
      <Await query={query}>{(orders) => orders.length === 0 ? (
        <Empty title={status === 'all' ? 'No orders yet.' : 'No orders here.'} action={<Button variant='outline' asChild><AppLink to='reorder'>See what to reorder</AppLink></Button>}>{suppliers.data?.length === 0 ? 'Add a supplier under Settings first.' : 'The Reorder page turns low items into a draft order.'}</Empty>
      ) : (
        <table className='grid-table'>
          <thead><tr><th>Order</th><th>Supplier</th><th className='hidden md:table-cell'>Status</th><th className='num hidden sm:table-cell'>Lines</th><th className='hidden lg:table-cell'>Received</th><th className='hidden sm:table-cell'>Expected</th><th className='num'>Value</th></tr></thead>
          <tbody>{orders.map((order) => (
            <tr key={order.id}>
              <td className='font-mono whitespace-nowrap'><AppLink to={`orders/${order.id}`} className='font-bold hover:underline'>{order.number}</AppLink></td>
              <td><AppLink to={`orders/${order.id}`} className='hover:underline'>{order.supplier}</AppLink><span className='block text-xs text-muted-foreground md:hidden'>{statusNames[order.status]}{order.daysLate > 0 ? <> <Signal>LATE</Signal></> : null}</span></td>
              <td className='hidden whitespace-nowrap md:table-cell'>{statusNames[order.status]}{order.daysLate > 0 ? <Signal className='ml-2'>LATE</Signal> : null}</td>
              <td className='num hidden sm:table-cell'>{order.lines}</td>
              <td className='hidden lg:table-cell'><span className='block h-2 w-28 border border-foreground' role='img' aria-label={`${Math.round(order.receivedShare * 100)}% received`}><span className='block h-full bg-stock' style={{ width: `${order.receivedShare * 100}%` }} /></span></td>
              <td className='hidden whitespace-nowrap sm:table-cell'>{order.receivedAt ? <span className='text-muted-foreground'>Came {dates.day(order.receivedAt)}</span> : order.expectedOn ? dates.day(order.expectedOn) : ''}</td>
              <td className='num'>{formatMoney(order.value, client.currency)}</td>
            </tr>
          ))}</tbody>
        </table>
      )}</Await>
      {query.data?.length ? <p className='mt-3 text-sm text-muted-foreground'>{plural(query.data.length, 'order')}</p> : null}
    </Page>
  );
}
