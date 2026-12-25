import { z } from 'zod';
import { method, type Context } from '../context';
import { brokenConstraint, first, type SqlValue, type Statement } from '../db';
import { AppError } from '../errors';
import * as f from '../fields';
import { newId } from '../ids';
import { fitsUnit, formatAmount, unitName } from '../qty';
import { sendLowNotices } from './notices';

export const movementTypes = ['receive', 'take', 'transfer', 'adjust', 'count'] as const;
export type MovementType = (typeof movementTypes)[number];

/** One change to one item in one bin. */
export type Change = {
  type: MovementType;
  itemId: string;
  binId: string;
  /** What to add (or remove, when negative). */
  delta?: number;
  /** Or the exact level to end at. */
  setTo?: number;
  otherBinId?: string;
  reason?: string;
  note?: string;
  reversesId?: string;
  orderLineId?: string;
  countId?: string;
};

const movementColumns = `
  mv.seq, mv.id, mv.request_id AS requestId, mv.type, mv.item_id AS itemId, i.sku, i.name, i.unit, i.drawing,
  mv.bin_id AS binId, b.code AS bin, mv.other_bin_id AS otherBinId, o.code AS otherBin,
  mv.delta, mv.before, mv.after, mv.reason, mv.note, mv.user_id AS userId, mv.user_name AS userName, mv.created_at AS createdAt,
  mv.reverses_id AS reversesId, r.id AS reversedById, mv.order_line_id AS orderLineId, mv.count_id AS countId`;
const movementJoins = `
  JOIN item i ON i.id = mv.item_id
  JOIN bin b ON b.id = mv.bin_id
  LEFT JOIN bin o ON o.id = mv.other_bin_id
  LEFT JOIN movement r ON r.reverses_id = mv.id`;

export type MovementRow = {
  seq: number; id: string; requestId: string; type: MovementType;
  itemId: string; sku: string; name: string; unit: string; drawing: string;
  binId: string; bin: string; otherBinId: string | null; otherBin: string | null;
  delta: number; before: number; after: number;
  reason: string | null; note: string | null;
  userId: string | null; userName: string; createdAt: number;
  reversesId: string | null; reversedById: string | null;
  orderLineId: string | null; countId: string | null;
};

function movementsOf(ctx: Context, requestId: string): Promise<MovementRow[]> {
  return ctx.db.all<MovementRow>(
    `SELECT ${movementColumns} FROM movement mv ${movementJoins}
     WHERE mv.workspace_id = ? AND mv.request_id = ? ORDER BY mv.line`,
    [ctx.workspaceId, requestId]
  );
}

/**
 * Records changes: the only code that writes movements and levels. Everything
 * runs in one transaction. The database refuses a level below zero and a
 * request ID it has already seen, so two people can't take the same last item
 * and a repeated request counts once.
 */
export async function recordChanges(
  ctx: Context,
  requestId: string,
  changes: Change[],
  extra: Statement[] = [],
  /** Rows the changes depend on, such as items an import just made. */
  setup: Statement[] = []
): Promise<{ movements: MovementRow[]; repeated: boolean }> {
  const earlier = await movementsOf(ctx, requestId);
  if (earlier.length > 0) return { movements: earlier, repeated: true };
  if (setup.length === 0) await checkChanges(ctx, changes);

  const ws = ctx.workspaceId;
  const payload = JSON.stringify(changes.map((change) => ({ id: newId(), ...change })));
  const request: SqlValue[] = [ws, requestId];
  try {
    await ctx.db.batch([
      ...setup,
      {
        sql: `INSERT INTO movement (id, workspace_id, request_id, line, type, item_id, bin_id, other_bin_id,
            delta, before, after, reason, note, user_id, user_name, created_at, reverses_id, order_line_id, count_id)
          SELECT value ->> 'id', ?, ?, key, value ->> 'type', value ->> 'itemId', value ->> 'binId', value ->> 'otherBinId',
            coalesce((value ->> 'setTo') - coalesce(l.qty, 0), value ->> 'delta'),
            coalesce(l.qty, 0),
            coalesce(value ->> 'setTo', coalesce(l.qty, 0) + (value ->> 'delta')),
            value ->> 'reason', value ->> 'note', ?, ?, ?, value ->> 'reversesId', value ->> 'orderLineId', value ->> 'countId'
          FROM json_each(?) LEFT JOIN level l ON l.item_id = value ->> 'itemId' AND l.bin_id = value ->> 'binId'
          ORDER BY key`,
        params: [ws, requestId, ctx.user.id, ctx.user.name, ctx.now(), payload]
      },
      {
        sql: `INSERT OR IGNORE INTO level (item_id, bin_id, workspace_id, qty)
          SELECT item_id, bin_id, workspace_id, 0 FROM movement WHERE workspace_id = ? AND request_id = ?`,
        params: request
      },
      {
        sql: `UPDATE level SET qty = qty + mv.delta FROM movement mv
          WHERE mv.workspace_id = ? AND mv.request_id = ? AND mv.item_id = level.item_id AND mv.bin_id = level.bin_id`,
        params: request
      },
      {
        sql: `UPDATE item SET on_hand = on_hand + s.delta
          FROM (SELECT item_id, sum(delta) AS delta FROM movement WHERE workspace_id = ? AND request_id = ? GROUP BY item_id) s
          WHERE item.id = s.item_id`,
        params: request
      },
      {
        // Recovered items may send a notice again next time.
        sql: `UPDATE item SET low_notified_at = NULL WHERE low_notified_at IS NOT NULL AND on_hand >= min_qty
          AND id IN (SELECT item_id FROM movement WHERE workspace_id = ? AND request_id = ?)`,
        params: request
      },
      ...extra
    ]);
  } catch (error) {
    const broken = brokenConstraint(error);
    if (broken?.includes('request_id')) {
      return { movements: await movementsOf(ctx, requestId), repeated: true };
    }
    if (broken?.includes('reverses_id')) {
      throw new AppError('conflict', 'This movement was already corrected.');
    }
    if (broken?.includes('level_not_negative')) throw await shortage(ctx, changes);
    if (broken?.includes('order_line_received')) {
      throw new AppError('conflict', 'That is more than is still open on this order. Reload to see what others received.');
    }
    throw error;
  }
  const movements = await movementsOf(ctx, requestId);
  ctx.defer(sendLowNotices(ctx, [...new Set(movements.map((movement) => movement.itemId))]));
  return { movements, repeated: false };
}

async function checkChanges(ctx: Context, changes: Change[]): Promise<void> {
  if (changes.length === 0) throw new AppError('invalid', 'There is nothing to record.');
  if (new Set(changes.map((c) => `${c.itemId} ${c.binId}`)).size !== changes.length) {
    throw new AppError('invalid', 'The same item and bin appear twice. Combine them into one line.');
  }
  const ids = (list: string[]) => JSON.stringify([...new Set(list)]);
  const items = await ctx.db.all<{ id: string; unit: string; sku: string; archivedAt: number | null }>(
    `SELECT id, unit, sku, archived_at AS archivedAt FROM item WHERE workspace_id = ? AND id IN (SELECT value FROM json_each(?))`,
    [ctx.workspaceId, ids(changes.map((c) => c.itemId))]
  );
  const bins = await ctx.db.all<{ id: string; code: string; archivedAt: number | null }>(
    `SELECT id, code, archived_at AS archivedAt FROM bin WHERE workspace_id = ? AND id IN (SELECT value FROM json_each(?))`,
    [ctx.workspaceId, ids(changes.map((c) => c.binId))]
  );
  for (const change of changes) {
    const item = items.find((row) => row.id === change.itemId);
    const bin = bins.find((row) => row.id === change.binId);
    if (!item) throw new AppError('not_found', 'This item isn\u2019t in this workspace.');
    if (!bin) throw new AppError('not_found', 'This bin isn\u2019t in this workspace.');
    if (change.reversesId) continue;
    if (item.archivedAt) throw new AppError('conflict', `${item.sku} is archived. Restore it first.`);
    if (bin.archivedAt) throw new AppError('conflict', `Bin ${bin.code} was removed.`);
    if (!fitsUnit(change.setTo ?? change.delta ?? 0, item.unit)) {
      throw new AppError('invalid', `${item.sku} is counted in whole ${unitName(0, item.unit)}.`);
    }
  }
}

async function shortage(ctx: Context, changes: Change[]): Promise<AppError> {
  for (const change of changes) {
    if (change.delta === undefined || change.delta >= 0) continue;
    const row = await first<{ sku: string; unit: string; code: string; qty: number; onHand: number }>(
      ctx.db,
      `SELECT i.sku, i.unit, b.code, coalesce(l.qty, 0) AS qty, i.on_hand AS onHand
       FROM item i JOIN bin b ON b.id = ? LEFT JOIN level l ON l.item_id = i.id AND l.bin_id = b.id
       WHERE i.id = ? AND i.workspace_id = ?`,
      [change.binId, change.itemId, ctx.workspaceId]
    );
    if (row && row.qty + change.delta < 0) {
      const there = row.qty === 0 ? `There are no ${row.sku} in ${row.code}` : `Only ${formatAmount(row.qty, row.unit)} of ${row.sku} in ${row.code}`;
      const elsewhere = row.onHand > row.qty ? `, ${formatAmount(row.onHand, row.unit)} in all bins` : '';
      return new AppError('short', `${there}${elsewhere}.`);
    }
  }
  return new AppError('short', 'There isn\u2019t enough stock for this. Reload to see the current count.');
}

const note = f.optionalLine('The note', 200).optional();

const recordInput = z.discriminatedUnion('type', [
  z.object({ type: z.literal('take'), requestId: f.requestId, itemId: f.id, binId: f.id, qty: f.positiveQty, note }),
  z.object({ type: z.literal('receive'), requestId: f.requestId, itemId: f.id, binId: f.id, qty: f.positiveQty, note }),
  z.object({ type: z.literal('transfer'), requestId: f.requestId, itemId: f.id, binId: f.id, toBinId: f.id, qty: f.positiveQty, note }),
  z.object({ type: z.literal('adjust'), requestId: f.requestId, itemId: f.id, binId: f.id, qty: f.qty, reason: f.line('The reason', 200), note })
]);

const PAGE = 50;

export const stock = {
  record: method('staff', recordInput, async (ctx, input) => {
    const { type, itemId, binId, note } = input;
    if (type === 'transfer') {
      if (input.toBinId === binId) throw new AppError('invalid', 'Pick a different bin to move to.');
      return recordChanges(ctx, input.requestId, [
        { type, itemId, binId, otherBinId: input.toBinId, delta: -input.qty, note },
        { type, itemId, binId: input.toBinId, otherBinId: binId, delta: input.qty, note }
      ]);
    }
    if (type === 'adjust') {
      return recordChanges(ctx, input.requestId, [{ type, itemId, binId, setTo: input.qty, reason: input.reason, note }]);
    }
    return recordChanges(ctx, input.requestId, [
      { type, itemId, binId, delta: type === 'take' ? -input.qty : input.qty, note }
    ]);
  }, { repeatable: true }),

  /** Corrects a mistake with an opposite movement that points to the original. */
  reverse: method('staff', z.object({ requestId: f.requestId, movementId: f.id, note }), async (ctx, input) => {
    const earlier = await movementsOf(ctx, input.requestId);
    if (earlier.length > 0) return { movements: earlier, repeated: true };
    const original = await first<{
      id: string; requestId: string; type: MovementType; itemId: string; otherBinId: string | null;
      reversesId: string | null; userId: string | null;
    }>(ctx.db,
      `SELECT id, request_id AS requestId, type, item_id AS itemId, other_bin_id AS otherBinId, reverses_id AS reversesId, user_id AS userId
       FROM movement WHERE id = ? AND workspace_id = ?`,
      [input.movementId, ctx.workspaceId]);
    if (!original) throw new AppError('not_found', 'This movement isn\u2019t in this workspace.');
    if (original.reversesId) throw new AppError('conflict', 'This is already a correction. Record a new movement instead.');
    if (ctx.role === 'staff' && original.userId !== ctx.user.id) {
      throw new AppError('forbidden', 'You can correct your own movements. Ask a manager to correct this one.');
    }
    // Both halves of a transfer go back together.
    const legs = await ctx.db.all<{ id: string; binId: string; otherBinId: string | null; delta: number; orderLineId: string | null; orderId: string | null }>(
      `SELECT mv.id, mv.bin_id AS binId, mv.other_bin_id AS otherBinId, mv.delta, mv.order_line_id AS orderLineId, ol.order_id AS orderId
       FROM movement mv LEFT JOIN order_line ol ON ol.id = mv.order_line_id
       WHERE mv.workspace_id = ? AND ${original.otherBinId ? 'mv.request_id = ? AND mv.item_id = ?' : 'mv.id = ?'} ORDER BY mv.line DESC`,
      original.otherBinId ? [ctx.workspaceId, original.requestId, original.itemId] : [ctx.workspaceId, original.id]
    );
    const orderId = legs[0]?.orderId;
    return recordChanges(
      ctx, input.requestId,
      legs.map((leg) => ({
        type: original.type, itemId: original.itemId, binId: leg.binId, otherBinId: leg.otherBinId ?? undefined,
        delta: -leg.delta, reversesId: leg.id, orderLineId: leg.orderLineId ?? undefined,
        reason: 'Correction', note: input.note
      })),
      orderId ? receivedStatements(ctx, input.requestId, orderId) : []
    );
  }, { repeatable: true }),

  /** The movements behind a count, newest first, for one bin or all of them. */
  explain: method('staff', z.object({ itemId: f.id, binId: f.id.optional(), before: z.number().int().optional() }), async (ctx, input) => {
    const where = `mv.workspace_id = ? AND mv.item_id = ?${input.binId ? ' AND mv.bin_id = ?' : ''}`;
    const params: SqlValue[] = [ctx.workspaceId, input.itemId, ...(input.binId ? [input.binId] : [])];
    const item = await first<{ id: string; sku: string; name: string; unit: string; onHand: number; minQty: number; bin: string | null; level: number }>(ctx.db,
      `SELECT i.id, i.sku, i.name, i.unit, i.on_hand AS onHand, i.min_qty AS minQty, b.code AS bin, coalesce(l.qty, 0) AS level
       FROM item i LEFT JOIN bin b ON b.id = ? AND b.workspace_id = i.workspace_id LEFT JOIN level l ON l.item_id = i.id AND l.bin_id = b.id
       WHERE i.id = ? AND i.workspace_id = ?`,
      [input.binId ?? null, input.itemId, ctx.workspaceId]);
    if (!item) throw new AppError('not_found', 'This item isn\u2019t in this workspace.');
    const movements = await ctx.db.all<MovementRow>(
      `SELECT ${movementColumns} FROM movement mv ${movementJoins}
       WHERE ${where}${input.before ? ' AND mv.seq < ?' : ''} ORDER BY mv.seq DESC LIMIT ${PAGE}`,
      input.before ? [...params, input.before] : params
    );
    const last = movements.at(-1)?.seq ?? 0;
    const earlier = await first<{ total: number; count: number }>(ctx.db,
      `SELECT coalesce(sum(mv.delta), 0) AS total, count(*) AS count FROM movement mv WHERE ${where} AND mv.seq < ?`,
      [...params, last]);
    return { item, qty: input.binId ? item.level : item.onHand, movements, earlier: earlier! };
  }, { repeatable: true }),

  recent: method('staff', z.object({ before: z.number().int().optional(), type: z.enum(movementTypes).optional(), limit: z.number().int().min(1).max(1000).default(20) }), async (ctx, input) => {
    // A transfer shows once, from the side the stock left.
    const rows = await ctx.db.all<MovementRow>(
      `SELECT ${movementColumns} FROM movement mv ${movementJoins}
       WHERE mv.workspace_id = ? AND (mv.other_bin_id IS NULL OR mv.delta < 0)
         ${input.before ? 'AND mv.seq < ?' : ''} ${input.type ? 'AND mv.type = ?' : ''}
       ORDER BY mv.seq DESC LIMIT ?`,
      [ctx.workspaceId, ...(input.before ? [input.before] : []), ...(input.type ? [input.type] : []), input.limit + 1]
    );
    return { movements: rows.slice(0, input.limit), more: rows.length > input.limit };
  }, { repeatable: true })
};

/** Brings an order's received amounts and status in line with a request's movements. */
export function receivedStatements(ctx: Context, requestId: string, orderId: string): Statement[] {
  return [
    {
      sql: `UPDATE order_line SET received = received + s.delta
        FROM (SELECT order_line_id, sum(delta) AS delta FROM movement WHERE workspace_id = ? AND request_id = ? GROUP BY order_line_id) s
        WHERE order_line.id = s.order_line_id AND order_line.workspace_id = ?`,
      params: [ctx.workspaceId, requestId, ctx.workspaceId]
    },
    {
      sql: `UPDATE purchase_order SET
          status = CASE
            WHEN NOT EXISTS (SELECT 1 FROM order_line WHERE order_id = purchase_order.id AND received < qty) THEN 'received'
            WHEN EXISTS (SELECT 1 FROM order_line WHERE order_id = purchase_order.id AND received > 0) THEN 'partly'
            ELSE 'sent' END,
          received_at = CASE
            WHEN NOT EXISTS (SELECT 1 FROM order_line WHERE order_id = purchase_order.id AND received < qty) THEN ?
            ELSE NULL END
        WHERE id = ? AND workspace_id = ?`,
      params: [ctx.now(), orderId, ctx.workspaceId]
    }
  ];
}
