import { toCsv, type Cell } from '~/core/csv';
import { dayOf, isoIn } from '~/core/day';
import { plainQty } from '~/core/qty';
import type { MovementRow } from '~/core/services/stock';
import type { ItemFilter } from '~/core/services/items';
import type { Client } from './client';
import { download } from './format';

const qty = (value: number) => Number(plainQty(value));
const money = (cents: number) => cents / 100;

/** What an export needs to know: whose calendar its dates follow. */
type Zone = Pick<Client, 'timeZone'>;
const date = ({ timeZone }: Zone, at: number | null) => (at ? isoIn(at, timeZone) : null);

export function saveCsv(zone: Zone, name: string, header: string[], rows: Cell[][]): void {
  download(`${name}-${dayOf(Date.now(), zone.timeZone)}.csv`, toCsv([header, ...rows]));
}

/** Everything the current filter matches, page by page. The columns match the import. */
export async function exportItems(client: Client, filter: Partial<ItemFilter>): Promise<void> {
  const rows: Cell[][] = [];
  for (let page = 1; ; page++) {
    const result = await client.call('items.list', { ...filter, page, pageSize: 200 });
    for (const item of result.rows) {
      rows.push([item.sku, item.name, item.category, item.unit, item.barcode, money(item.cost), qty(item.minQty), item.supplier, item.bins, qty(item.onHand), money(Math.round((item.onHand * item.cost) / 1000))]);
    }
    if (result.rows.length === 0 || rows.length >= result.count) break;
  }
  saveCsv(client, 'items', ['SKU', 'Name', 'Category', 'Unit', 'Barcode', 'Unit cost', 'Minimum', 'Supplier', 'Bins', 'On hand', 'Value'], rows);
}

export async function exportMovements(client: Client): Promise<void> {
  const rows: Cell[][] = [];
  let before: number | undefined;
  for (;;) {
    const { movements, more } = await client.call('stock.recent', { limit: 1000, before });
    rows.push(...movements.map((m: MovementRow) => [date(client, m.createdAt), m.type, m.sku, m.name, m.bin, m.otherBin, qty(m.delta), qty(m.before), qty(m.after), m.unit, m.userName, m.reason, m.note, m.reversesId ? 'yes' : null]));
    if (!more) break;
    before = movements.at(-1)!.seq;
  }
  saveCsv(client, 'movements', ['Time', 'Type', 'SKU', 'Name', 'Bin', 'Other bin', 'Change', 'Before', 'After', 'Unit', 'Person', 'Reason', 'Note', 'Correction'], rows);
}

export { date, money, qty };
