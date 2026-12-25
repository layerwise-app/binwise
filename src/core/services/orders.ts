import { z } from 'zod';
import { limits, reorder } from '~/config';
import { method, todayIn, type Context } from '../context';
import { addDays, daysLate, isDay } from '../day';
import { brokenConstraint, first, insertRows } from '../db';
import { AppError } from '../errors';
import * as f from '../fields';
import { newId } from '../ids';
import { fitsUnit, unitName } from '../qty';
import { suggestOrder } from '../reorder';
import { receivedStatements, recordChanges } from './stock';

export const orderStatuses = ['draft', 'sent', 'partly', 'received'] as const;
export type OrderStatus = (typeof orderStatuses)[number];

const supplierInput = z.object({
  id: f.id.optional(), name: f.line('Name', 80), email: z.union([z.literal(''), f.email]).default(''),
  phone: f.optionalLine('Phone', 40).default(''), leadDays: z.number().int().min(0, 'Lead time is zero days or more.').max(365).default(7), note: f.optionalLine('Note', 300).default('')
});

export const suppliers = {
  list: method('staff', z.object({}), (ctx) => ctx.db.all<{ id: string; name: string; email: string; phone: string; leadDays: number; note: string; items: number }>(
    `SELECT s.id, s.name, s.email, s.phone, s.lead_days AS leadDays, s.note, (SELECT count(*) FROM item i WHERE i.supplier_id = s.id AND i.archived_at IS NULL) AS items
     FROM supplier s WHERE s.workspace_id = ? ORDER BY s.name COLLATE NOCASE`, [ctx.workspaceId]), { repeatable: true }),
  save: method('manager', supplierInput, async (ctx, input) => {
    const id = input.id ?? newId();
    try {
      const rows = input.id
        ? await ctx.db.all(`UPDATE supplier SET name = ?, email = ?, phone = ?, lead_days = ?, note = ? WHERE id = ? AND workspace_id = ? RETURNING id`,
            [input.name, input.email, input.phone, input.leadDays, input.note, id, ctx.workspaceId])
        : await ctx.db.all(`INSERT INTO supplier (name, email, phone, lead_days, note, id, workspace_id) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
            [input.name, input.email, input.phone, input.leadDays, input.note, id, ctx.workspaceId]);
      if (rows.length === 0) throw new AppError('not_found', 'This supplier isn\u2019t in this workspace.');
    } catch (error) {
      if (brokenConstraint(error)) throw new AppError('conflict', 'Another supplier already has this name.');
      throw error;
    }
    return { id };
  }),
  remove: method('manager', z.object({ id: f.id }), async (ctx, { id }) => {
    try {
      const rows = await ctx.db.all(`DELETE FROM supplier WHERE id = ? AND workspace_id = ? RETURNING id`, [id, ctx.workspaceId]);
      if (rows.length === 0) throw new AppError('not_found', 'This supplier isn\u2019t in this workspace.');
    } catch (error) {
      if (brokenConstraint(error)) throw new AppError('conflict', 'This supplier has orders, so it stays.');
      throw error;
    }
    return { id };
  })
};

const lineInput = z.array(z.object({ itemId: f.id, qty: f.positiveQty, cost: f.cost }))
  .max(limits.orderLines, `An order holds up to ${limits.orderLines} lines.`)
  .refine((lines) => new Set(lines.map((line) => line.itemId)).size === lines.length, 'An item is on the order twice. Combine the lines.');

async function checkLines(ctx: Context, lines: z.output<typeof lineInput>): Promise<void> {
  const rows = await ctx.db.all<{ id: string; unit: string; sku: string }>(`SELECT id, unit, sku FROM item WHERE workspace_id = ? AND id IN (SELECT value FROM json_each(?))`,
    [ctx.workspaceId, JSON.stringify(lines.map((line) => line.itemId))]);
  for (const line of lines) {
    const item = rows.find((row) => row.id === line.itemId);
    if (!item) throw new AppError('not_found', 'An item on this order isn\u2019t in this workspace.');
    if (!fitsUnit(line.qty, item.unit)) throw new AppError('invalid', `${item.sku} is counted in whole ${unitName(0, item.unit)}.`);
  }
}

const lineRows = (ctx: Context, orderId: string, lines: z.output<typeof lineInput>) =>
  insertRows('order_line', lines.map((line) => ({ id: newId(), workspace_id: ctx.workspaceId, order_id: orderId, item_id: line.itemId, qty: line.qty, received: 0, cost: line.cost })));

async function requireOrder(ctx: Context, id: string): Promise<{ id: string; status: OrderStatus; supplierId: string; leadDays: number }> {
  const order = await first<{ id: string; status: OrderStatus; supplierId: string; leadDays: number }>(ctx.db,
    `SELECT o.id, o.status, o.supplier_id AS supplierId, s.lead_days AS leadDays FROM purchase_order o JOIN supplier s ON s.id = o.supplier_id WHERE o.id = ? AND o.workspace_id = ?`, [id, ctx.workspaceId]);
  if (!order) throw new AppError('not_found', 'This order isn\u2019t in this workspace.');
  return order;
}

export const orders = {
  /** Items below their minimum, grouped by supplier, with a suggested amount. */
  reorder: method('staff', z.object({}), async (ctx) => {
    const now = ctx.now();
    const rows = await ctx.db.all<{
      id: string; sku: string; name: string; unit: string; drawing: string; onHand: number; minQty: number; packQty: number; cost: number;
      supplierId: string | null; supplier: string | null; leadDays: number | null; firstAt: number; used: number; onOrder: number; draft: number;
    }>(
      `SELECT i.id, i.sku, i.name, i.unit, i.drawing, i.on_hand AS onHand, i.min_qty AS minQty, i.pack_qty AS packQty, i.cost,
         i.supplier_id AS supplierId, s.name AS supplier, s.lead_days AS leadDays,
         coalesce((SELECT min(created_at) FROM movement WHERE item_id = i.id), i.created_at) AS firstAt,
         coalesce((SELECT -sum(delta) FROM movement WHERE item_id = i.id AND type = 'take' AND created_at >= ?), 0) AS used,
         coalesce((SELECT sum(ol.qty - ol.received) FROM order_line ol JOIN purchase_order o ON o.id = ol.order_id WHERE ol.item_id = i.id AND o.status IN ('sent', 'partly')), 0) AS onOrder,
         coalesce((SELECT sum(ol.qty) FROM order_line ol JOIN purchase_order o ON o.id = ol.order_id WHERE ol.item_id = i.id AND o.status = 'draft'), 0) AS draft
       FROM item i LEFT JOIN supplier s ON s.id = i.supplier_id
       WHERE i.workspace_id = ? AND i.archived_at IS NULL AND i.on_hand < i.min_qty
       ORDER BY s.name IS NULL, s.name COLLATE NOCASE, i.name COLLATE NOCASE LIMIT 1000`,
      [now - reorder.historyDays * 86_400_000, ctx.workspaceId]);
    return rows.map(({ firstAt, used, ...row }) => ({
      ...row,
      suggestion: suggestOrder({
        used, ageDays: (now - firstAt) / 86_400_000, leadDays: row.leadDays ?? 7, minQty: row.minQty, onHand: row.onHand,
        onOrder: row.onOrder + row.draft, packQty: row.packQty
      })
    }));
  }, { repeatable: true }),

  list: method('staff', z.object({ status: z.enum(['all', 'open', ...orderStatuses]).default('all') }), async (ctx, { status }) => {
    const rows = await ctx.db.all<{
    id: string; number: number; status: OrderStatus; supplier: string; createdAt: number; sentAt: number | null; expectedOn: string | null; receivedAt: number | null;
    createdBy: string; lines: number; value: number; receivedShare: number;
  }>(
    `SELECT o.id, o.number, o.status, s.name AS supplier, o.created_at AS createdAt, o.sent_at AS sentAt, o.expected_on AS expectedOn, o.received_at AS receivedAt, o.created_by AS createdBy,
       count(ol.id) AS lines, coalesce(sum(ol.qty * ol.cost), 0) / 1000 AS value,
       coalesce(sum(1.0 * ol.received / ol.qty) / count(ol.id), 0) AS receivedShare
     FROM purchase_order o JOIN supplier s ON s.id = o.supplier_id LEFT JOIN order_line ol ON ol.order_id = o.id
     WHERE o.workspace_id = ? ${status === 'all' ? '' : status === 'open' ? `AND o.status IN ('sent', 'partly')` : 'AND o.status = ?'}
     GROUP BY o.id ORDER BY o.number DESC LIMIT 500`,
    [ctx.workspaceId, ...(status === 'all' || status === 'open' ? [] : [status])]);
    const today = todayIn(ctx);
    return rows.map((order) => ({ ...order, daysLate: daysLate(order, today) }));
  }, { repeatable: true }),

  get: method('staff', z.object({ id: f.id }), async (ctx, { id }) => {
    const order = await first<{
      id: string; number: number; status: OrderStatus; note: string; createdBy: string; createdAt: number; sentAt: number | null; expectedOn: string | null; receivedAt: number | null;
      supplierId: string; supplier: string; supplierEmail: string; supplierPhone: string; leadDays: number; workspace: string;
    }>(ctx.db,
      `SELECT o.id, o.number, o.status, o.note, o.created_by AS createdBy, o.created_at AS createdAt, o.sent_at AS sentAt, o.expected_on AS expectedOn, o.received_at AS receivedAt,
         s.id AS supplierId, s.name AS supplier, s.email AS supplierEmail, s.phone AS supplierPhone, s.lead_days AS leadDays, w.name AS workspace
       FROM purchase_order o JOIN supplier s ON s.id = o.supplier_id JOIN workspace w ON w.id = o.workspace_id WHERE o.id = ? AND o.workspace_id = ?`, [id, ctx.workspaceId]);
    if (!order) throw new AppError('not_found', 'This order isn\u2019t in this workspace.');
    const lines = await ctx.db.all<{ id: string; itemId: string; sku: string; name: string; unit: string; drawing: string; qty: number; received: number; cost: number; homeBinId: string | null; onHand: number }>(
      `SELECT ol.id, ol.item_id AS itemId, i.sku, i.name, i.unit, i.drawing, ol.qty, ol.received, ol.cost, i.home_bin_id AS homeBinId, i.on_hand AS onHand
       FROM order_line ol JOIN item i ON i.id = ol.item_id WHERE ol.order_id = ? AND ol.workspace_id = ? ORDER BY i.name COLLATE NOCASE`, [id, ctx.workspaceId]);
    return { ...order, daysLate: daysLate(order, todayIn(ctx)), lines };
  }, { repeatable: true }),

  create: method('manager', z.object({ supplierId: f.id, lines: lineInput.default([]) }), async (ctx, input) => {
    if (!(await first(ctx.db, `SELECT id FROM supplier WHERE id = ? AND workspace_id = ?`, [input.supplierId, ctx.workspaceId]))) {
      throw new AppError('not_found', 'This supplier isn\u2019t in this workspace.');
    }
    await checkLines(ctx, input.lines);
    const id = newId();
    const [rows] = await ctx.db.batch([
      { sql: `INSERT INTO purchase_order (id, workspace_id, number, supplier_id, status, created_by, created_at)
          SELECT ?, ?, coalesce(max(number), 0) + 1, ?, 'draft', ?, ? FROM purchase_order WHERE workspace_id = ? RETURNING number`,
        params: [id, ctx.workspaceId, input.supplierId, ctx.user.name, ctx.now(), ctx.workspaceId] },
      ...lineRows(ctx, id, input.lines)
    ]);
    return { id, number: rows[0].number as number };
  }),

  /** Only drafts can change. A sent order is what the supplier has in hand. */
  update: method('manager', z.object({ id: f.id, note: f.optionalLine('Note', 500).default(''), lines: lineInput }), async (ctx, input) => {
    const order = await requireOrder(ctx, input.id);
    if (order.status !== 'draft') throw new AppError('conflict', 'This order was already sent, so its lines can\u2019t change.');
    await checkLines(ctx, input.lines);
    await ctx.db.batch([
      { sql: `UPDATE purchase_order SET note = ? WHERE id = ? AND workspace_id = ?`, params: [input.note, input.id, ctx.workspaceId] },
      { sql: `DELETE FROM order_line WHERE order_id = ? AND workspace_id = ?`, params: [input.id, ctx.workspaceId] },
      ...lineRows(ctx, input.id, input.lines)
    ]);
    return { id: input.id };
  }),

  markSent: method('manager', z.object({ id: f.id, expectedOn: z.string().refine(isDay, 'Choose a day.').optional() }), async (ctx, input) => {
    const order = await requireOrder(ctx, input.id);
    const now = ctx.now();
    const rows = await ctx.db.all(
      `UPDATE purchase_order SET status = 'sent', sent_at = ?, expected_on = ? WHERE id = ? AND workspace_id = ? AND status = 'draft'
         AND EXISTS (SELECT 1 FROM order_line WHERE order_id = purchase_order.id) RETURNING id`,
      [now, input.expectedOn ?? addDays(todayIn(ctx), order.leadDays), input.id, ctx.workspaceId]);
    if (rows.length === 0) throw new AppError('conflict', order.status === 'draft' ? 'Add at least one line first.' : 'This order was already sent.');
    return { id: input.id };
  }),

  removeDraft: method('manager', z.object({ id: f.id }), async (ctx, { id }) => {
    const rows = await ctx.db.all(`DELETE FROM purchase_order WHERE id = ? AND workspace_id = ? AND status = 'draft' RETURNING id`, [id, ctx.workspaceId]);
    if (rows.length === 0) throw new AppError('conflict', 'Only a draft can be deleted.');
    return { id };
  }),

  receive: method('staff', z.object({
    id: f.id, requestId: f.requestId, lines: z.array(z.object({ lineId: f.id, qty: f.positiveQty, binId: f.id })).min(1, 'Enter what arrived on at least one line.').max(limits.orderLines)
  }), async (ctx, input) => {
    const order = await requireOrder(ctx, input.id);
    const lines = await ctx.db.all<{ id: string; itemId: string }>(`SELECT id, item_id AS itemId FROM order_line WHERE order_id = ? AND workspace_id = ?`, [input.id, ctx.workspaceId]);
    if (order.status === 'draft') throw new AppError('conflict', 'Mark the order as sent before receiving it.');
    return recordChanges(ctx, input.requestId, input.lines.map((entry) => {
      const line = lines.find((row) => row.id === entry.lineId);
      if (!line) throw new AppError('not_found', 'This line isn\u2019t on the order.');
      return { type: 'receive' as const, itemId: line.itemId, binId: entry.binId, delta: entry.qty, orderLineId: line.id };
    }), receivedStatements(ctx, input.requestId, input.id));
  }, { repeatable: true })
};
