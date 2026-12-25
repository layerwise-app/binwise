import { limits } from '~/config';
import type { Context } from '../context';
import { first } from '../db';
import { lowStockMail } from '../emails';

/** Counts one email toward today's cap. Returns false when the cap is reached. */
export async function reserveEmail(ctx: Context, kind: 'low' | 'invite', cap: number): Promise<boolean> {
  const day = new Date(ctx.now()).toISOString().slice(0, 10);
  const rows = await ctx.db.all(
    `INSERT INTO email_day (workspace_id, day, kind, sent) VALUES (?, ?, ?, 1)
     ON CONFLICT (workspace_id, day, kind) DO UPDATE SET sent = sent + 1 WHERE sent < ? RETURNING sent`,
    [ctx.workspaceId, day, kind, cap]
  );
  return rows.length > 0;
}

/** One email per item and person, until the item is back at its minimum. */
export async function sendLowNotices(ctx: Context, itemIds: string[]): Promise<void> {
  // Claiming in one statement keeps two movements at once from sending twice.
  const items = await ctx.db.all<{ id: string; sku: string; name: string; unit: string; onHand: number; minQty: number; supplierId: string | null }>(
    `UPDATE item SET low_notified_at = ? WHERE workspace_id = ? AND low_notified_at IS NULL AND archived_at IS NULL AND on_hand < min_qty
       AND id IN (SELECT value FROM json_each(?))
     RETURNING id, sku, name, unit, on_hand AS onHand, min_qty AS minQty, supplier_id AS supplierId`,
    [ctx.now(), ctx.workspaceId, JSON.stringify(itemIds)]
  );
  if (items.length === 0 || ctx.isTryMode) return;
  const people = await ctx.db.all<{ email: string }>(
    `SELECT u.email FROM membership m JOIN "user" u ON u.id = m.user_id WHERE m.workspace_id = ? AND m.notify_low = 1`,
    [ctx.workspaceId]
  );
  if (people.length === 0) return;
  const workspace = await first<{ name: string }>(ctx.db, `SELECT name FROM workspace WHERE id = ?`, [ctx.workspaceId]);
  const base = `${ctx.origin}/dashboard/${ctx.workspaceId}`;
  for (const item of items) {
    const supplier = item.supplierId
      ? await first<{ name: string; leadDays: number }>(ctx.db, `SELECT name, lead_days AS leadDays FROM supplier WHERE id = ?`, [item.supplierId])
      : undefined;
    for (const person of people) {
      if (!(await reserveEmail(ctx, 'low', limits.lowStockEmailsPerDay))) return;
      await ctx.sendMail(lowStockMail({
        ...item, to: person.email, workspace: workspace?.name ?? 'Binwise',
        supplier: supplier?.name ?? null, leadDays: supplier?.leadDays ?? null,
        url: `${base}/items/${item.id}`, settingsUrl: `${base}/settings`
      }));
    }
  }
}
