import { z } from 'zod';
import { limits, units, type Unit } from '~/config';
import { canEncode } from '../barcode';
import type { FoundItem } from '../command';
import { method, type Context } from '../context';
import { brokenConstraint, first, insertRows, type SqlValue } from '../db';
import { placeBox } from '../plan';
import { AppError } from '../errors';
import * as f from '../fields';
import { newId } from '../ids';
import { importFields, readImport, type ImportMapping } from '../import';
import { fitsUnit } from '../qty';
import { recordChanges, type Change } from './stock';

export function searchText(item: { sku: string; name: string; barcode: string | null; category: string }): string {
  return `${item.sku} ${item.name} ${item.barcode ?? ''} ${item.category}`.toLowerCase();
}

export const itemStatuses = ['all', 'action', 'low', 'out', 'archived'] as const;
export const itemSorts = ['name', 'sku', 'onHand', 'minQty', 'cost', 'value', 'category'] as const;

export const itemFilter = z.object({
  q: z.string().max(120).default(''),
  status: z.enum(itemStatuses).default('all'),
  category: z.string().max(40).optional(),
  supplierId: f.id.optional(),
  locationId: f.id.optional(),
  binId: f.id.optional(),
  sort: z.enum(itemSorts).default('name'),
  dir: z.enum(['asc', 'desc']).default('asc')
});
export type ItemFilter = z.output<typeof itemFilter>;

const sortSql: Record<ItemFilter['sort'], string> = {
  name: 'i.name COLLATE NOCASE', sku: 'i.sku COLLATE NOCASE', onHand: 'i.on_hand', minQty: 'i.min_qty',
  cost: 'i.cost', value: 'i.on_hand * i.cost', category: 'i.category COLLATE NOCASE'
};

function filterSql(ctx: Context, filter: ItemFilter): { where: string; params: SqlValue[] } {
  const parts = ['i.workspace_id = ?', filter.status === 'archived' ? 'i.archived_at IS NOT NULL' : 'i.archived_at IS NULL'];
  const params: SqlValue[] = [ctx.workspaceId];
  // instr instead of LIKE: no wildcards to escape and no pattern length limit on D1.
  for (const word of filter.q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8)) {
    parts.push('instr(i.search, ?) > 0');
    params.push(word);
  }
  if (filter.status === 'low') parts.push('i.on_hand < i.min_qty AND i.on_hand > 0');
  if (filter.status === 'out') parts.push('i.on_hand = 0');
  if (filter.status === 'action') parts.push('(i.on_hand < i.min_qty OR i.on_hand = 0)');
  const equal: [string, string | undefined][] = [['i.category = ?', filter.category], ['i.supplier_id = ?', filter.supplierId]];
  for (const [sql, value] of equal) {
    if (value === undefined) continue;
    parts.push(sql);
    params.push(value);
  }
  if (filter.binId) {
    parts.push('EXISTS (SELECT 1 FROM level l WHERE l.item_id = i.id AND l.bin_id = ? AND l.qty > 0)');
    params.push(filter.binId);
  }
  if (filter.locationId) {
    parts.push('EXISTS (SELECT 1 FROM level l JOIN bin b ON b.id = l.bin_id WHERE l.item_id = i.id AND b.location_id = ? AND l.qty > 0)');
    params.push(filter.locationId);
  }
  return { where: parts.join(' AND '), params };
}

const itemColumns = `i.id, i.sku, i.name, i.category, i.drawing, i.unit, i.barcode, i.cost, i.min_qty AS minQty, i.pack_qty AS packQty,
  i.on_hand AS onHand, i.supplier_id AS supplierId, s.name AS supplier, i.home_bin_id AS homeBinId, i.archived_at AS archivedAt,
  (SELECT group_concat(b.code, ' ') FROM level l JOIN bin b ON b.id = l.bin_id WHERE l.item_id = i.id AND l.qty > 0) AS bins`;

export type ItemRow = {
  id: string; sku: string; name: string; category: string; drawing: string; unit: string; barcode: string | null;
  cost: number; minQty: number; packQty: number; onHand: number; supplierId: string | null; supplier: string | null;
  homeBinId: string | null; archivedAt: number | null; bins: string | null;
};

const fields = {
  sku: f.line('SKU', 40),
  name: f.line('Name', 120),
  category: f.optionalLine('Category', 40).default(''),
  drawing: z.string().max(20).default('box'),
  unit: z.enum(Object.keys(units) as [Unit, ...Unit[]]).default('pcs'),
  barcode: f.optionalLine('Barcode', 48).refine((value) => !value || canEncode(value), 'A barcode holds plain letters, digits and punctuation.').nullable().default(null),
  cost: f.cost.default(0),
  minQty: f.qty.default(0),
  packQty: f.positiveQty.default(1000),
  supplierId: f.id.nullable().default(null),
  homeBinId: f.id.nullable().default(null)
};
const itemInput = z.object(fields);

async function checkItem(ctx: Context, input: z.output<typeof itemInput>): Promise<void> {
  if (!fitsUnit(input.minQty, input.unit) || !fitsUnit(input.packQty, input.unit)) {
    throw new AppError('invalid', `${units[input.unit].label[0].toUpperCase()}${units[input.unit].label.slice(1)} are counted whole.`);
  }
  await checkLinks(ctx, input);
}

async function checkLinks(ctx: Context, input: { supplierId?: string | null; homeBinId?: string | null }): Promise<void> {
  if (input.supplierId && !(await first(ctx.db, 'SELECT id FROM supplier WHERE id = ? AND workspace_id = ?', [input.supplierId, ctx.workspaceId]))) {
    throw new AppError('not_found', 'This supplier isn\u2019t in this workspace.');
  }
  if (input.homeBinId && !(await first(ctx.db, 'SELECT id FROM bin WHERE id = ? AND workspace_id = ? AND archived_at IS NULL', [input.homeBinId, ctx.workspaceId]))) {
    throw new AppError('not_found', 'This bin isn\u2019t in this workspace.');
  }
}

function duplicate(error: unknown): AppError | null {
  const broken = brokenConstraint(error);
  if (broken?.includes('item.sku')) return new AppError('conflict', 'Another item already has this SKU.');
  if (broken?.includes('item.barcode')) return new AppError('conflict', 'Another item already has this barcode.');
  return null;
}

/** SQL that is true while the workspace has room for more items. */
const roomSql = `(SELECT count(*) FROM item WHERE workspace_id = ?) + ? <= ${limits.itemsPerWorkspace}`;

export const items = {
  list: method('staff', itemFilter.extend({ page: z.number().int().min(1).max(1000).default(1), pageSize: z.number().int().min(10).max(200).default(50) }), async (ctx, input) => {
    const { where, params } = filterSql(ctx, input);
    const q = input.q.trim().toLowerCase();
    const rank = q ? 'CASE WHEN lower(i.sku) = ? OR i.barcode = ? THEN 0 WHEN instr(i.search, ?) = 1 THEN 1 ELSE 2 END, ' : '';
    const [rows, totals] = await Promise.all([
      ctx.db.all<ItemRow>(
        `SELECT ${itemColumns} FROM item i LEFT JOIN supplier s ON s.id = i.supplier_id WHERE ${where}
         ORDER BY ${rank}${sortSql[input.sort]} ${input.dir === 'desc' ? 'DESC' : 'ASC'}, i.id LIMIT ? OFFSET ?`,
        [...params, ...(q ? [q, q, q] : []), input.pageSize, (input.page - 1) * input.pageSize]),
      first<{ count: number; value: number }>(ctx.db,
        `SELECT count(*) AS count, coalesce(sum(i.on_hand * i.cost), 0) / 1000 AS value FROM item i WHERE ${where}`, params)
    ]);
    return { rows, count: totals!.count, value: totals!.value };
  }, { repeatable: true }),

  /** Every ID a filter matches, for "select all". */
  ids: method('staff', itemFilter, async (ctx, input) => {
    const { where, params } = filterSql(ctx, input);
    const rows = await ctx.db.all<{ id: string }>(`SELECT i.id FROM item i WHERE ${where} LIMIT ${limits.bulkEditItems}`, params);
    return rows.map((row) => row.id);
  }, { repeatable: true }),

  /** Fast lookup for the command box and the scanner, with levels per bin. */
  find: method('staff', z.object({ q: z.string().trim().max(120), limit: z.number().int().min(1).max(12).default(6) }), async (ctx, input): Promise<FoundItem[]> => {
    const q = input.q.toLowerCase();
    if (!q) return [];
    const { where, params } = filterSql(ctx, itemFilter.parse({ q }));
    type Raw = Omit<FoundItem, 'levels' | 'exact'> & { exact: number; levels: string };
    const rows = await ctx.db.all<Raw>(
      `SELECT i.id, i.sku, i.name, i.unit, i.drawing, i.on_hand AS onHand, i.min_qty AS minQty, i.home_bin_id AS homeBinId,
         (lower(i.sku) = ? OR lower(coalesce(i.barcode, '')) = ?) AS exact,
         (SELECT json_group_array(json_object('binId', l.bin_id, 'qty', l.qty)) FROM level l WHERE l.item_id = i.id AND l.qty > 0) AS levels
       FROM item i WHERE ${where}
       ORDER BY exact DESC, instr(i.search, ?) = 1 DESC, instr(i.search, ' ' || ?) > 0 DESC, i.name COLLATE NOCASE LIMIT ?`,
      [q, q, ...params, q, q, input.limit]);
    return rows.map((row) => ({ ...row, exact: Boolean(row.exact), levels: JSON.parse(row.levels) }));
  }, { repeatable: true }),

  get: method('staff', z.object({ id: f.id }), async (ctx, { id }) => {
    const item = await first<ItemRow & { photoKey: string | null; createdAt: number; leadDays: number | null; supplierEmail: string | null }>(ctx.db,
      `SELECT ${itemColumns}, i.photo_key AS photoKey, i.created_at AS createdAt, s.lead_days AS leadDays, s.email AS supplierEmail
       FROM item i LEFT JOIN supplier s ON s.id = i.supplier_id WHERE i.id = ? AND i.workspace_id = ?`, [id, ctx.workspaceId]);
    if (!item) throw new AppError('not_found', 'This item isn\u2019t in this workspace.');
    const since = ctx.now() - 90 * 86_400_000;
    const [levels, history, onOrder] = await Promise.all([
      ctx.db.all<{ binId: string; code: string; name: string; locationId: string; location: string; qty: number }>(
        `SELECT b.id AS binId, b.code, b.name, b.location_id AS locationId, lo.name AS location, l.qty
         FROM level l JOIN bin b ON b.id = l.bin_id JOIN location lo ON lo.id = b.location_id
         WHERE l.item_id = ? AND l.workspace_id = ? AND (l.qty > 0 OR b.id = ?) ORDER BY l.qty DESC, b.code`, [id, ctx.workspaceId, item.homeBinId]),
      ctx.db.all<{ at: number; delta: number }>(
        `SELECT created_at AS at, sum(delta) AS delta FROM movement WHERE item_id = ? AND workspace_id = ? AND created_at >= ?
         GROUP BY request_id, created_at HAVING sum(delta) <> 0 ORDER BY min(seq)`, [id, ctx.workspaceId, since]),
      ctx.db.all<{ orderId: string; number: number; open: number; expectedAt: number | null }>(
        `SELECT o.id AS orderId, o.number, ol.qty - ol.received AS open, o.expected_at AS expectedAt
         FROM order_line ol JOIN purchase_order o ON o.id = ol.order_id
         WHERE ol.item_id = ? AND ol.workspace_id = ? AND o.status IN ('sent', 'partly') AND ol.received < ol.qty ORDER BY o.number`, [id, ctx.workspaceId])
    ]);
    const { photoKey, ...rest } = item;
    return { ...rest, photoUrl: photoKey ? await ctx.files.url(photoKey) : null, levels, history, since, onOrder };
  }, { repeatable: true }),

  create: method('manager', itemInput, async (ctx, input) => {
    await checkItem(ctx, input);
    const id = newId();
    try {
      const rows = await ctx.db.all(
        `INSERT INTO item (id, workspace_id, sku, name, category, drawing, unit, barcode, cost, min_qty, pack_qty, supplier_id, home_bin_id, search, created_at, low_notified_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${roomSql} RETURNING id`,
        [id, ctx.workspaceId, input.sku, input.name, input.category, input.drawing, input.unit, input.barcode || null, input.cost, input.minQty, input.packQty,
          input.supplierId, input.homeBinId, searchText(input), ctx.now(), input.minQty > 0 ? ctx.now() : null, ctx.workspaceId, 1]);
      if (rows.length === 0) throw new AppError('limit', `A workspace holds up to ${limits.itemsPerWorkspace.toLocaleString('en-US')} items.`);
    } catch (error) {
      throw duplicate(error) ?? error;
    }
    return { id };
  }),

  update: method('manager', itemInput.extend({ id: f.id }), async (ctx, input) => {
    await checkItem(ctx, input);
    const current = await first<{ unit: string; used: number }>(ctx.db,
      `SELECT unit, EXISTS (SELECT 1 FROM movement WHERE item_id = item.id) AS used FROM item WHERE id = ? AND workspace_id = ?`, [input.id, ctx.workspaceId]);
    if (!current) throw new AppError('not_found', 'This item isn\u2019t in this workspace.');
    if (current.used && current.unit !== input.unit) throw new AppError('conflict', 'The unit can\u2019t change once the item has movements.');
    try {
      // Raising the minimum past the current stock isn't a movement, so it sends no notice.
      await ctx.db.all(
        `UPDATE item SET sku = ?, name = ?, category = ?, drawing = ?, unit = ?, barcode = ?, cost = ?, min_qty = ?, pack_qty = ?, supplier_id = ?, home_bin_id = ?, search = ?,
           low_notified_at = CASE WHEN on_hand < ? THEN coalesce(low_notified_at, ?) ELSE NULL END
         WHERE id = ? AND workspace_id = ?`,
        [input.sku, input.name, input.category, input.drawing, input.unit, input.barcode || null, input.cost, input.minQty, input.packQty, input.supplierId, input.homeBinId,
          searchText(input), input.minQty, ctx.now(), input.id, ctx.workspaceId]);
    } catch (error) {
      throw duplicate(error) ?? error;
    }
    return { id: input.id };
  }),

  bulkUpdate: method('manager', z.object({
    ids: z.array(f.id).min(1).max(limits.bulkEditItems, `Edit up to ${limits.bulkEditItems} items at once.`),
    set: z.object({ category: f.optionalLine('Category', 40), minQty: f.qty, supplierId: f.id.nullable(), homeBinId: f.id.nullable() }).partial()
      .refine((set) => Object.keys(set).length > 0, 'Choose what to change.')
  }), async (ctx, { ids, set }) => {
    await checkLinks(ctx, set);
    const list = JSON.stringify(ids);
    if (set.minQty !== undefined) {
      const units = await ctx.db.all<{ unit: string; sku: string }>(`SELECT DISTINCT unit, min(sku) AS sku FROM item WHERE workspace_id = ? AND id IN (SELECT value FROM json_each(?)) GROUP BY unit`, [ctx.workspaceId, list]);
      const bad = units.find((row) => !fitsUnit(set.minQty!, row.unit));
      if (bad) throw new AppError('invalid', `${bad.sku} is counted whole, so its minimum can\u2019t have decimals.`);
    }
    const columns = { category: 'category', minQty: 'min_qty', supplierId: 'supplier_id', homeBinId: 'home_bin_id' } as const;
    const keys = (Object.keys(columns) as (keyof typeof columns)[]).filter((key) => set[key] !== undefined);
    const [changed] = await ctx.db.batch([
      { sql: `UPDATE item SET ${keys.map((key) => `${columns[key]} = ?`).join(', ')} WHERE workspace_id = ? AND id IN (SELECT value FROM json_each(?)) RETURNING id`,
        params: [...keys.map((key) => set[key] as SqlValue), ctx.workspaceId, list] },
      { sql: `UPDATE item SET search = lower(sku || ' ' || name || ' ' || coalesce(barcode, '') || ' ' || category),
          low_notified_at = CASE WHEN on_hand < min_qty THEN coalesce(low_notified_at, ?) ELSE NULL END
        WHERE workspace_id = ? AND id IN (SELECT value FROM json_each(?))`, params: [ctx.now(), ctx.workspaceId, list] }
    ]);
    return { changed: changed.length };
  }),

  /** Items with history are archived, never deleted. */
  archive: method('manager', z.object({ ids: z.array(f.id).min(1).max(limits.bulkEditItems), archived: z.boolean() }), async (ctx, { ids, archived }) => {
    const rows = await ctx.db.all(
      `UPDATE item SET archived_at = ? WHERE workspace_id = ? AND id IN (SELECT value FROM json_each(?)) ${archived ? 'AND on_hand = 0' : ''} RETURNING id`,
      [archived ? ctx.now() : null, ctx.workspaceId, JSON.stringify(ids)]);
    if (rows.length === 0) throw new AppError('conflict', 'Only items with no stock can be archived. Take or adjust the stock to zero first.');
    return { changed: rows.length, skipped: ids.length - rows.length };
  }),

  /** Saves the key of a photo the server just stored, and removes the old file. */
  removePhoto: method('manager', z.object({ id: f.id }), async (ctx, { id }) => {
    await setPhoto(ctx, id, null);
    return { id };
  }),

  importCheck: method('manager', z.object({ skus: z.array(z.string().max(200)).max(limits.importRowsPerWorkspace), barcodes: z.array(z.string().max(200)).max(limits.importRowsPerWorkspace) }), async (ctx, input) => ({
    ...(await existingCodes(ctx, input.skus, input.barcodes)),
    bins: (await ctx.db.all<{ code: string }>(`SELECT code FROM bin WHERE workspace_id = ? AND archived_at IS NULL`, [ctx.workspaceId])).map((row) => row.code),
    suppliers: (await ctx.db.all<{ name: string }>(`SELECT name FROM supplier WHERE workspace_id = ?`, [ctx.workspaceId])).map((row) => row.name)
  })),

  import: method('manager', z.object({
    requestId: f.requestId,
    rows: z.array(z.array(z.string().max(500)).max(60)).min(1, 'The file has no rows.').max(limits.importRowsPerWorkspace, `Import up to ${limits.importRowsPerWorkspace.toLocaleString('en-US')} rows at a time.`),
    mapping: z.partialRecord(z.enum(importFields.map((field) => field.key)), z.number().int().min(0).max(59)),
    skipErrors: z.boolean().default(false),
    /** New bins go here. */
    locationId: f.id.nullable().default(null)
  }), async (ctx, input) => {
    const mapping = input.mapping as ImportMapping;
    const column = (key: 'sku' | 'barcode') => input.rows.map((cells) => (mapping[key] === undefined ? '' : (cells[mapping[key]] ?? '').trim())).filter(Boolean);
    const existing = await existingCodes(ctx, column('sku'), column('barcode'));
    const { rows, errors } = readImport(input.rows, mapping, { skus: new Set(existing.skus), barcodes: new Set(existing.barcodes) });
    if (errors.length > 0 && !input.skipErrors) throw new AppError('invalid', `${errors.length} things need fixing first. Nothing was imported.`);
    if (rows.length === 0) throw new AppError('invalid', 'No row can be imported.');

    const bins = new Map((await ctx.db.all<{ id: string; code: string }>(`SELECT id, code FROM bin WHERE workspace_id = ? AND archived_at IS NULL`, [ctx.workspaceId])).map((row) => [row.code, row.id]));
    const suppliers = new Map((await ctx.db.all<{ id: string; name: string }>(`SELECT id, name FROM supplier WHERE workspace_id = ?`, [ctx.workspaceId])).map((row) => [row.name.toLowerCase(), row.id]));
    const now = ctx.now();
    const newBins: Record<string, SqlValue>[] = [];
    const newSuppliers: Record<string, SqlValue>[] = [];
    let locationId = input.locationId;
    let plan = { planWidth: 0, planHeight: 0 };
    const taken: { x: number; y: number; width: number; height: number }[] = [];
    if (rows.some((row) => row.bin && !bins.has(row.bin))) {
      const location = await first<{ id: string; planWidth: number; planHeight: number }>(ctx.db, `SELECT id, plan_width AS planWidth, plan_height AS planHeight FROM location WHERE workspace_id = ? ${locationId ? 'AND id = ?' : ''} ORDER BY position LIMIT 1`, [ctx.workspaceId, ...(locationId ? [locationId] : [])]);
      if (!location) throw new AppError('invalid', 'Add a location first, so the new bins have a place.');
      locationId = location.id;
      plan = location;
      taken.push(...await ctx.db.all<(typeof taken)[number]>(`SELECT x, y, width, height FROM bin WHERE location_id = ? AND archived_at IS NULL`, [location.id]));
      if (bins.size + new Set(rows.map((row) => row.bin)).size > limits.binsPerWorkspace) throw new AppError('limit', `A workspace holds up to ${limits.binsPerWorkspace} bins.`);
    }
    for (const row of rows) {
      if (row.bin && !bins.has(row.bin)) {
        const id = newId();
        const spot = { ...placeBox(plan, taken, 3, 2), width: 3, height: 2 };
        taken.push(spot);
        bins.set(row.bin, id);
        newBins.push({ id, workspace_id: ctx.workspaceId, location_id: locationId, code: row.bin, name: '', ...spot });
      }
      const key = row.supplier.toLowerCase();
      if (key && !suppliers.has(key)) {
        const id = newId();
        suppliers.set(key, id);
        newSuppliers.push({ id, workspace_id: ctx.workspaceId, name: row.supplier });
      }
    }
    const created = rows.map((row) => ({
      id: newId(), workspace_id: ctx.workspaceId, sku: row.sku, name: row.name, category: row.category, unit: row.unit, barcode: row.barcode,
      cost: row.cost, min_qty: row.min, supplier_id: suppliers.get(row.supplier.toLowerCase()) ?? null, home_bin_id: bins.get(row.bin) ?? null,
      search: searchText(row), created_at: now, low_notified_at: row.qty < row.min ? now : null
    }));
    const grown = newBins.length > 0 ? [{ sql: `UPDATE location SET plan_width = ?, plan_height = ? WHERE id = ? AND workspace_id = ?`, params: [plan.planWidth, plan.planHeight, locationId, ctx.workspaceId] }] : [];
    const statements = [...grown, ...insertRows('bin', newBins), ...insertRows('supplier', newSuppliers), ...insertRows('item', created)];
    const { count } = (await first<{ count: number }>(ctx.db, `SELECT count(*) AS count FROM item WHERE workspace_id = ?`, [ctx.workspaceId]))!;
    if (count + created.length > limits.itemsPerWorkspace) throw new AppError('limit', `A workspace holds up to ${limits.itemsPerWorkspace.toLocaleString('en-US')} items. It has ${count.toLocaleString('en-US')} now.`);
    const opening: Change[] = rows.flatMap((row, i) => row.qty > 0
      ? [{ type: 'adjust' as const, itemId: created[i].id, binId: bins.get(row.bin)!, delta: row.qty, reason: 'Opening stock from import' }] : []);
    try {
      if (opening.length > 0) await recordChanges(ctx, input.requestId, opening, [], statements);
      else await ctx.db.batch(statements);
    } catch (error) {
      throw duplicate(error) ?? error;
    }
    return { imported: created.length, skipped: input.rows.length - created.length, bins: newBins.length, suppliers: newSuppliers.length };
  })
};

async function existingCodes(ctx: Context, skus: string[], barcodes: string[]) {
  const [skuRows, barcodeRows] = await Promise.all([
    ctx.db.all<{ v: string }>(`SELECT upper(sku) AS v FROM item WHERE workspace_id = ? AND upper(sku) IN (SELECT upper(value) FROM json_each(?))`, [ctx.workspaceId, JSON.stringify(skus)]),
    ctx.db.all<{ v: string }>(`SELECT barcode AS v FROM item WHERE workspace_id = ? AND barcode IN (SELECT value FROM json_each(?))`, [ctx.workspaceId, JSON.stringify(barcodes)])
  ]);
  return { skus: skuRows.map((row) => row.v), barcodes: barcodeRows.map((row) => row.v) };
}

export async function setPhoto(ctx: Context, itemId: string, key: string | null): Promise<void> {
  const old = await first<{ photoKey: string | null }>(ctx.db, `SELECT photo_key AS photoKey FROM item WHERE id = ? AND workspace_id = ?`, [itemId, ctx.workspaceId]);
  if (!old) throw new AppError('not_found', 'This item isn\u2019t in this workspace.');
  await ctx.db.all(`UPDATE item SET photo_key = ? WHERE id = ? AND workspace_id = ?`, [key, itemId, ctx.workspaceId]);
  if (old.photoKey && old.photoKey !== key) await ctx.files.remove([old.photoKey]);
}
