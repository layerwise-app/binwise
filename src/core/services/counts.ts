import { z } from 'zod';
import { limits } from '~/config';
import { method, type Context } from '../context';
import { first, type SqlValue } from '../db';
import { AppError } from '../errors';
import * as f from '../fields';
import { newId } from '../ids';
import { fitsUnit, unitName } from '../qty';
import { requireBin } from './places';
import { recordChanges } from './stock';

export type CountStatus = 'counting' | 'review' | 'posted';
type CountRow = { id: string; number: number; name: string; status: CountStatus; createdBy: string; createdAt: number; postedAt: number | null };

async function requireCount(ctx: Context, id: string, status?: CountStatus): Promise<CountRow> {
  const count = await first<CountRow>(ctx.db,
    `SELECT id, number, name, status, created_by AS createdBy, created_at AS createdAt, posted_at AS postedAt FROM stock_count WHERE id = ? AND workspace_id = ?`, [id, ctx.workspaceId]);
  if (!count) throw new AppError('not_found', 'This count isn\u2019t in this workspace.');
  if (status && count.status !== status) {
    throw new AppError('conflict', count.status === 'posted' ? 'This count was already posted.' : count.status === 'review' ? 'This count is being reviewed.' : 'This count is still open.');
  }
  return count;
}

export const counts = {
  list: method('staff', z.object({}), (ctx) => ctx.db.all<CountRow & { bins: number; lines: number; counted: number; differences: number | null }>(
    `SELECT c.id, c.number, c.name, c.status, c.created_by AS createdBy, c.created_at AS createdAt, c.posted_at AS postedAt,
       count(DISTINCT cl.bin_id) AS bins, count(cl.id) AS lines, count(cl.counted) AS counted,
       CASE WHEN c.status = 'counting' THEN NULL ELSE count(CASE WHEN cl.counted <> cl.expected THEN 1 END) END AS differences
     FROM stock_count c LEFT JOIN count_line cl ON cl.count_id = c.id WHERE c.workspace_id = ? GROUP BY c.id ORDER BY c.number DESC LIMIT 200`, [ctx.workspaceId]), { repeatable: true }),

  get: method('staff', z.object({ id: f.id }), async (ctx, { id }) => {
    const count = await requireCount(ctx, id);
    const lines = await ctx.db.all<{
      id: string; itemId: string; sku: string; name: string; unit: string; drawing: string; barcode: string | null; cost: number; binId: string; bin: string; binName: string;
      counted: number | null; expected: number | null; countedBy: string | null; countedAt: number | null;
    }>(
      `SELECT cl.id, cl.item_id AS itemId, i.sku, i.name, i.unit, i.drawing, i.barcode, i.cost, cl.bin_id AS binId, b.code AS bin, b.name AS binName,
         cl.counted, cl.expected, cl.counted_by AS countedBy, cl.counted_at AS countedAt
       FROM count_line cl JOIN item i ON i.id = cl.item_id JOIN bin b ON b.id = cl.bin_id
       WHERE cl.count_id = ? AND cl.workspace_id = ? ORDER BY b.code, i.name COLLATE NOCASE`, [id, ctx.workspaceId]);
    // Counting is blind: the expected number stays on the server until review.
    return { ...count, lines: count.status === 'counting' ? lines.map((line) => ({ ...line, expected: null })) : lines };
  }, { repeatable: true }),

  create: method('manager', z.object({ name: f.optionalLine('Name', 60).default(''), binIds: z.array(f.id).min(1, 'Choose at least one bin.').max(limits.binsPerWorkspace) }), async (ctx, input) => {
    const id = newId();
    const bins = JSON.stringify(input.binIds);
    const known = await first<{ count: number; codes: string }>(ctx.db,
      `SELECT count(*) AS count, group_concat(code, ', ') AS codes FROM (SELECT code FROM bin WHERE workspace_id = ? AND archived_at IS NULL AND id IN (SELECT value FROM json_each(?)) ORDER BY code)`, [ctx.workspaceId, bins]);
    if (known!.count !== new Set(input.binIds).size) throw new AppError('not_found', 'A bin isn\u2019t in this workspace.');
    const name = input.name || (known!.codes.length > 40 ? `${known!.count} bins` : known!.codes);
    await ctx.db.batch([
      { sql: `INSERT INTO stock_count (id, workspace_id, number, name, status, created_by, created_at)
          SELECT ?, ?, coalesce(max(number), 0) + 1, ?, 'counting', ?, ? FROM stock_count WHERE workspace_id = ?`,
        params: [id, ctx.workspaceId, name, ctx.user.name, ctx.now(), ctx.workspaceId] },
      // Everything in the bins, plus what belongs there but should be gone.
      { sql: `INSERT INTO count_line (id, workspace_id, count_id, item_id, bin_id)
          SELECT lower(hex(randomblob(9))), ?1, ?2, item_id, bin_id FROM (
            SELECT l.item_id, l.bin_id FROM level l JOIN item i ON i.id = l.item_id
              WHERE l.workspace_id = ?1 AND l.qty > 0 AND i.archived_at IS NULL AND l.bin_id IN (SELECT value FROM json_each(?3))
            UNION SELECT i.id, i.home_bin_id FROM item i
              WHERE i.workspace_id = ?1 AND i.archived_at IS NULL AND i.home_bin_id IN (SELECT value FROM json_each(?3)))`,
        params: [ctx.workspaceId, id, bins] }
    ]);
    return { id };
  }),

  /** Saves one counted line, and the level at that moment to compare with later. */
  enter: method('staff', z.object({ id: f.id, lineId: f.id, counted: f.qty.nullable() }), async (ctx, input) => {
    const line = await first<{ unit: string; sku: string }>(ctx.db,
      `SELECT i.unit, i.sku FROM count_line cl JOIN item i ON i.id = cl.item_id WHERE cl.id = ? AND cl.count_id = ? AND cl.workspace_id = ?`, [input.lineId, input.id, ctx.workspaceId]);
    if (!line) throw new AppError('not_found', 'This line isn\u2019t on the count.');
    if (input.counted !== null && !fitsUnit(input.counted, line.unit)) throw new AppError('invalid', `${line.sku} is counted in whole ${unitName(0, line.unit)}.`);
    const values: SqlValue[] = input.counted === null ? [null, null, null] : [input.counted, ctx.user.name, ctx.now()];
    const rows = await ctx.db.all(
      `UPDATE count_line SET counted = ?, counted_by = ?, counted_at = ?,
         expected = ${input.counted === null ? 'NULL' : 'coalesce((SELECT qty FROM level WHERE item_id = count_line.item_id AND bin_id = count_line.bin_id), 0)'}
       WHERE id = ? AND workspace_id = ? AND EXISTS (SELECT 1 FROM stock_count c WHERE c.id = count_line.count_id AND c.status = 'counting') RETURNING id`,
      [...values, input.lineId, ctx.workspaceId]);
    if (rows.length === 0) await requireCount(ctx, input.id, 'counting');
    return { id: input.lineId };
  }, { repeatable: true }),

  /** Something turned up in a bin where it wasn't expected. */
  addLine: method('staff', z.object({ id: f.id, itemId: f.id, binId: f.id }), async (ctx, input) => {
    await requireCount(ctx, input.id, 'counting');
    await requireBin(ctx, input.binId);
    if (!(await first(ctx.db, `SELECT id FROM item WHERE id = ? AND workspace_id = ? AND archived_at IS NULL`, [input.itemId, ctx.workspaceId]))) throw new AppError('not_found', 'This item isn\u2019t in this workspace.');
    await ctx.db.all(`INSERT OR IGNORE INTO count_line (id, workspace_id, count_id, item_id, bin_id) VALUES (?, ?, ?, ?, ?)`, [newId(), ctx.workspaceId, input.id, input.itemId, input.binId]);
    return { id: input.id };
  }, { repeatable: true }),

  finish: method('staff', z.object({ id: f.id }), async (ctx, { id }) => {
    await requireCount(ctx, id, 'counting');
    const rows = await ctx.db.all(`UPDATE stock_count SET status = 'review' WHERE id = ? AND workspace_id = ? AND status = 'counting' AND EXISTS (SELECT 1 FROM count_line WHERE count_id = stock_count.id AND counted IS NOT NULL) RETURNING id`, [id, ctx.workspaceId]);
    if (rows.length === 0) throw new AppError('invalid', 'Count at least one line first.');
    return { id };
  }),

  reopen: method('manager', z.object({ id: f.id }), async (ctx, { id }) => {
    await requireCount(ctx, id, 'review');
    await ctx.db.all(`UPDATE stock_count SET status = 'counting' WHERE id = ? AND workspace_id = ? AND status = 'review'`, [id, ctx.workspaceId]);
    return { id };
  }),

  /** Posts the differences. Lines nobody counted stay as they are. */
  post: method('manager', z.object({ id: f.id }), async (ctx, { id }) => {
    const count = await requireCount(ctx, id);
    if (count.status === 'counting') await requireCount(ctx, id, 'review');
    const posted = { sql: `UPDATE stock_count SET status = 'posted', posted_at = ? WHERE id = ? AND workspace_id = ? AND status = 'review'`, params: [ctx.now(), id, ctx.workspaceId] };
    const lines = await ctx.db.all<{ itemId: string; binId: string; delta: number }>(
      `SELECT item_id AS itemId, bin_id AS binId, counted - expected AS delta FROM count_line WHERE count_id = ? AND workspace_id = ? AND counted IS NOT NULL AND counted <> expected`, [id, ctx.workspaceId]);
    if (lines.length === 0) {
      await ctx.db.batch([posted]);
      return { changed: 0 };
    }
    // One fixed request ID per count, so it can only be posted once.
    await recordChanges(ctx, `count:${id}`, lines.map((line) => ({ type: 'count' as const, ...line, countId: id, reason: `Count ${count.number}` })), [posted]);
    return { changed: lines.length };
  }, { repeatable: true }),

  remove: method('manager', z.object({ id: f.id }), async (ctx, { id }) => {
    const rows = await ctx.db.all(`DELETE FROM stock_count WHERE id = ? AND workspace_id = ? AND status <> 'posted' RETURNING id`, [id, ctx.workspaceId]);
    if (rows.length === 0) throw new AppError('conflict', 'A posted count stays in the history.');
    return { id };
  })
};
