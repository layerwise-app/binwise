import { z } from 'zod';
import { limits } from '~/config';
import { method, type Context } from '../context';
import { brokenConstraint, first, type SqlValue } from '../db';
import { AppError } from '../errors';
import * as f from '../fields';
import { newId } from '../ids';

/** Things drawn on the plan for orientation. They hold no stock. */
const fixture = z.object({
  kind: z.enum(['wall', 'bench', 'door']),
  label: z.string().max(24).default(''),
  x: z.number().min(0).max(80), y: z.number().min(0).max(60), width: z.number().min(0).max(80), height: z.number().min(0).max(60)
});
export type Fixture = z.output<typeof fixture>;

export type BinRow = {
  id: string; code: string; name: string; locationId: string;
  x: number; y: number; width: number; height: number;
  /** Different items in the bin. */
  items: number;
  /** 0 to 1: how full the bin's items are compared with twice their minimum. */
  fill: number;
  /** Items in or at home in this bin that are below their minimum. */
  low: number;
  /** Items at home here that ran out completely. */
  out: number;
};

export type LocationRow = { id: string; name: string; planWidth: number; planHeight: number; fixtures: Fixture[] };

/**
 * Fill compares each item's stock in the bin with twice its minimum (its share
 * of it, when the item is spread over bins) and averages the items.
 */
const binStats = `
  SELECT bin_id, count(CASE WHEN qty > 0 THEN 1 END) AS items, avg(fill) AS fill,
    sum(low) AS low, sum(gone) AS gone
  FROM (
    SELECT l.bin_id, l.qty,
      CASE WHEN l.qty = 0 THEN 0.0 WHEN i.min_qty = 0 THEN 1.0 ELSE min(1.0, i.on_hand / (2.0 * i.min_qty)) END AS fill,
      (i.on_hand < i.min_qty AND (l.qty > 0 OR i.home_bin_id = l.bin_id)) AS low,
      (i.on_hand = 0 AND i.home_bin_id = l.bin_id) AS gone
    FROM level l JOIN item i ON i.id = l.item_id
    WHERE l.workspace_id = ? AND i.archived_at IS NULL AND (l.qty > 0 OR i.home_bin_id = l.bin_id)
  ) GROUP BY bin_id`;

const plan = { x: z.number().int().min(0).max(79), y: z.number().int().min(0).max(59), width: z.number().int().min(1).max(40), height: z.number().int().min(1).max(40) };

/** S2 comes before S10. */
const byCode = new Intl.Collator('en', { numeric: true });

export const places = {
  plan: method('staff', z.object({}), async (ctx) => {
    const [locations, bins] = await Promise.all([
      ctx.db.all<Omit<LocationRow, 'fixtures'> & { fixtures: string }>(
        `SELECT id, name, plan_width AS planWidth, plan_height AS planHeight, fixtures FROM location WHERE workspace_id = ? ORDER BY position, name`, [ctx.workspaceId]),
      ctx.db.all<BinRow>(
        `SELECT b.id, b.code, b.name, b.location_id AS locationId, b.x, b.y, b.width, b.height,
           coalesce(s.items, 0) AS items, coalesce(s.fill, 0) AS fill, coalesce(s.low, 0) AS low, coalesce(s.gone, 0) AS out
         FROM bin b LEFT JOIN (${binStats}) s ON s.bin_id = b.id
         WHERE b.workspace_id = ? AND b.archived_at IS NULL ORDER BY b.code`, [ctx.workspaceId, ctx.workspaceId])
    ]);
    return { locations: locations.map((row): LocationRow => ({ ...row, fixtures: JSON.parse(row.fixtures) })), bins: bins.sort((a, b) => byCode.compare(a.code, b.code)) };
  }, { repeatable: true }),

  bin: method('staff', z.object({ id: f.id }), async (ctx, { id }) => {
    const bin = await first<{ id: string; code: string; name: string; location: string }>(ctx.db,
      `SELECT b.id, b.code, b.name, lo.name AS location FROM bin b JOIN location lo ON lo.id = b.location_id WHERE b.id = ? AND b.workspace_id = ?`, [id, ctx.workspaceId]);
    if (!bin) throw new AppError('not_found', 'This bin isn\u2019t in this workspace.');
    const contents = await ctx.db.all<{ itemId: string; sku: string; name: string; unit: string; drawing: string; qty: number; onHand: number; minQty: number; home: number }>(
      `SELECT i.id AS itemId, i.sku, i.name, i.unit, i.drawing, l.qty, i.on_hand AS onHand, i.min_qty AS minQty, i.home_bin_id = l.bin_id AS home
       FROM level l JOIN item i ON i.id = l.item_id
       WHERE l.bin_id = ? AND l.workspace_id = ? AND i.archived_at IS NULL AND (l.qty > 0 OR i.home_bin_id = l.bin_id) ORDER BY i.name COLLATE NOCASE LIMIT 500`, [id, ctx.workspaceId]);
    return { bin, contents };
  }, { repeatable: true }),

  /** Bins that hold items matching a search, for lighting up the map. */
  locate: method('staff', z.object({ q: z.string().trim().max(120) }), async (ctx, { q }) => {
    const wordsFound = q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
    if (wordsFound.length === 0) return [];
    // An exact SKU or barcode lights up only that item.
    const exact = await first(ctx.db, `SELECT id FROM item WHERE workspace_id = ? AND lower(sku) = ?`, [ctx.workspaceId, q.toLowerCase()]);
    const where = exact ? 'lower(i.sku) = ?' : wordsFound.map(() => 'instr(i.search, ?) > 0').join(' AND ');
    return ctx.db.all<{ binId: string; itemId: string; sku: string; name: string; unit: string; qty: number }>(
      `SELECT l.bin_id AS binId, i.id AS itemId, i.sku, i.name, i.unit, l.qty FROM item i JOIN level l ON l.item_id = i.id
       WHERE i.workspace_id = ? AND i.archived_at IS NULL AND l.qty > 0 AND ${where} ORDER BY l.qty DESC LIMIT 200`,
      [ctx.workspaceId, ...(exact ? [q.toLowerCase()] : wordsFound)]);
  }, { repeatable: true }),

  saveLocation: method('manager', z.object({ id: f.id.optional(), name: f.line('Name', 60), planWidth: z.number().int().min(6).max(80).default(24), planHeight: z.number().int().min(4).max(60).default(14) }), async (ctx, input) => {
    if (input.id) {
      const rows = await ctx.db.all(`UPDATE location SET name = ?, plan_width = ?, plan_height = ? WHERE id = ? AND workspace_id = ? RETURNING id`,
        [input.name, input.planWidth, input.planHeight, input.id, ctx.workspaceId]);
      if (rows.length === 0) throw new AppError('not_found', 'This location isn\u2019t in this workspace.');
      return { id: input.id };
    }
    const id = newId();
    const rows = await ctx.db.all(
      `INSERT INTO location (id, workspace_id, name, plan_width, plan_height, position)
       SELECT ?, ?, ?, ?, ?, (SELECT count(*) FROM location WHERE workspace_id = ?)
       WHERE (SELECT count(*) FROM location WHERE workspace_id = ?) < ${limits.locationsPerWorkspace} RETURNING id`,
      [id, ctx.workspaceId, input.name, input.planWidth, input.planHeight, ctx.workspaceId, ctx.workspaceId]);
    if (rows.length === 0) throw new AppError('limit', `A workspace holds up to ${limits.locationsPerWorkspace} locations.`);
    return { id };
  }),

  removeLocation: method('manager', z.object({ id: f.id }), async (ctx, { id }) => {
    try {
      const rows = await ctx.db.all(`DELETE FROM location WHERE id = ? AND workspace_id = ? RETURNING id`, [id, ctx.workspaceId]);
      if (rows.length === 0) throw new AppError('not_found', 'This location isn\u2019t in this workspace.');
    } catch (error) {
      if (brokenConstraint(error)) throw new AppError('conflict', 'This location has bins with history, so it stays. Rename it instead.');
      throw error;
    }
    return { id };
  }),

  saveBin: method('manager', z.object({ id: f.id.optional(), locationId: f.id, code: f.binCode, name: f.optionalLine('Name', 60).default(''), ...plan }), async (ctx, input) => {
    if (!(await first(ctx.db, `SELECT id FROM location WHERE id = ? AND workspace_id = ?`, [input.locationId, ctx.workspaceId]))) {
      throw new AppError('not_found', 'This location isn\u2019t in this workspace.');
    }
    const values: SqlValue[] = [input.locationId, input.code, input.name, input.x, input.y, input.width, input.height];
    try {
      if (input.id) {
        const rows = await ctx.db.all(`UPDATE bin SET location_id = ?, code = ?, name = ?, x = ?, y = ?, width = ?, height = ? WHERE id = ? AND workspace_id = ? RETURNING id`,
          [...values, input.id, ctx.workspaceId]);
        if (rows.length === 0) throw new AppError('not_found', 'This bin isn\u2019t in this workspace.');
        return { id: input.id };
      }
      const id = newId();
      const rows = await ctx.db.all(
        `INSERT INTO bin (location_id, code, name, x, y, width, height, id, workspace_id) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
         WHERE (SELECT count(*) FROM bin WHERE workspace_id = ?) < ${limits.binsPerWorkspace} RETURNING id`, [...values, id, ctx.workspaceId, ctx.workspaceId]);
      if (rows.length === 0) throw new AppError('limit', `A workspace holds up to ${limits.binsPerWorkspace} bins.`);
      return { id };
    } catch (error) {
      if (brokenConstraint(error)?.includes('bin.code')) throw new AppError('conflict', `Bin ${input.code} already exists. Codes are unique across locations.`);
      throw error;
    }
  }),

  /** Saves the positions after bins were dragged on the map. */
  arrange: method('manager', z.object({ bins: z.array(z.object({ id: f.id, ...plan })).min(1).max(500) }), async (ctx, { bins }) => {
    await ctx.db.all(
      `UPDATE bin SET x = p.value ->> 'x', y = p.value ->> 'y', width = p.value ->> 'width', height = p.value ->> 'height'
       FROM json_each(?) p WHERE bin.id = p.value ->> 'id' AND bin.workspace_id = ?`, [JSON.stringify(bins), ctx.workspaceId]);
    return { saved: bins.length };
  }),

  /** A bin with history is hidden instead of deleted, so old movements still read well. */
  removeBin: method('manager', z.object({ id: f.id }), async (ctx, { id }) => {
    const rows = await ctx.db.all(
      `UPDATE bin SET archived_at = ?, code = code || '~' || substr(id, 1, 4) WHERE id = ? AND workspace_id = ? AND archived_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM level WHERE bin_id = bin.id AND qty > 0) RETURNING id`, [ctx.now(), id, ctx.workspaceId]);
    if (rows.length === 0) throw new AppError('conflict', 'Move the stock out of this bin first.');
    await ctx.db.all(`UPDATE item SET home_bin_id = NULL WHERE home_bin_id = ? AND workspace_id = ?`, [id, ctx.workspaceId]);
    return { id };
  })
};

export async function requireBin(ctx: Context, id: string): Promise<{ id: string; code: string }> {
  const bin = await first<{ id: string; code: string }>(ctx.db, `SELECT id, code FROM bin WHERE id = ? AND workspace_id = ? AND archived_at IS NULL`, [id, ctx.workspaceId]);
  if (!bin) throw new AppError('not_found', 'This bin isn\u2019t in this workspace.');
  return bin;
}
