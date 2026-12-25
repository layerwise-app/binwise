import { z } from 'zod';
import { invitationDays, limits } from '~/config';
import { buildSample, sampleStatements } from '~/sample/simulate';
import { method, roles, todayIn, type Context, type Role } from '../context';
import { addDays, daysLate, isTimeZone, startOfDay } from '../day';
import { brokenConstraint, first } from '../db';
import { invitationMail } from '../emails';
import { AppError } from '../errors';
import * as f from '../fields';
import { hashToken, newId, newToken } from '../ids';
import { reserveEmail } from './notices';

const role = z.enum(roles);
const timeZone = z.string().max(60).refine(isTimeZone, 'Choose a time zone from the list.');
const currency = z.string().regex(/^[A-Z]{3}$/, 'Use a three-letter currency code.');

/** True in SQL when the workspace would still have an owner without this row's. */
const keepsOwner = `(role <> 'owner' OR (SELECT count(*) FROM membership o WHERE o.workspace_id = membership.workspace_id AND o.role = 'owner') > 1)`;

/** Child tables first, so no row ever points at a missing one. */
const tables = ['email_day', 'saved_filter', 'count_line', 'stock_count', 'movement', 'order_line', 'purchase_order', 'level', 'item', 'supplier', 'bin', 'location', 'invitation', 'membership'];

export const workspaceMethods = {
  overview: method('staff', z.object({}), async (ctx) => {
    const today = todayIn(ctx);
    const [totals, low, overdue, review, setup] = await Promise.all([
      first<{ items: number; low: number; out: number; value: number }>(ctx.db,
        `SELECT count(*) AS items, count(CASE WHEN on_hand < min_qty AND on_hand > 0 THEN 1 END) AS low, count(CASE WHEN on_hand = 0 THEN 1 END) AS out,
           coalesce(sum(on_hand * cost), 0) / 1000 AS value FROM item WHERE workspace_id = ? AND archived_at IS NULL`, [ctx.workspaceId]),
      ctx.db.all<{ id: string; sku: string; name: string; unit: string; drawing: string; onHand: number; minQty: number; bin: string | null; supplier: string | null; onOrder: number }>(
        `SELECT i.id, i.sku, i.name, i.unit, i.drawing, i.on_hand AS onHand, i.min_qty AS minQty, b.code AS bin, s.name AS supplier,
           coalesce((SELECT sum(ol.qty - ol.received) FROM order_line ol JOIN purchase_order o ON o.id = ol.order_id WHERE ol.item_id = i.id AND o.status IN ('sent', 'partly')), 0) AS onOrder
         FROM item i LEFT JOIN bin b ON b.id = i.home_bin_id LEFT JOIN supplier s ON s.id = i.supplier_id
         WHERE i.workspace_id = ? AND i.archived_at IS NULL AND (i.on_hand < i.min_qty OR i.on_hand = 0)
         ORDER BY i.on_hand > 0, 1.0 * i.on_hand / max(i.min_qty, 1), i.name LIMIT 12`, [ctx.workspaceId]),
      ctx.db.all<{ id: string; number: number; supplier: string; status: string; expectedOn: string; lines: number }>(
        `SELECT o.id, o.number, s.name AS supplier, o.status, o.expected_on AS expectedOn, (SELECT count(*) FROM order_line WHERE order_id = o.id AND received < qty) AS lines
         FROM purchase_order o JOIN supplier s ON s.id = o.supplier_id WHERE o.workspace_id = ? AND o.status IN ('sent', 'partly') AND o.expected_on < ? ORDER BY o.expected_on, o.number LIMIT 20`, [ctx.workspaceId, today]),
      ctx.db.all<{ id: string; number: number; name: string; differences: number }>(
        `SELECT c.id, c.number, c.name, count(CASE WHEN cl.counted <> cl.expected THEN 1 END) AS differences
         FROM stock_count c JOIN count_line cl ON cl.count_id = c.id WHERE c.workspace_id = ? AND c.status = 'review' GROUP BY c.id HAVING differences > 0 LIMIT 20`, [ctx.workspaceId]),
      first<{ bins: number; items: number; movements: number }>(ctx.db,
        `SELECT EXISTS (SELECT 1 FROM bin WHERE workspace_id = ?1) AS bins, EXISTS (SELECT 1 FROM item WHERE workspace_id = ?1) AS items, EXISTS (SELECT 1 FROM movement WHERE workspace_id = ?1) AS movements`, [ctx.workspaceId])
    ]);
    return { totals: totals!, low, late: overdue.map((order) => ({ ...order, daysLate: daysLate(order, today) })), review, setup: setup! };
  }, { repeatable: true }),

  settings: method('staff', z.object({}), async (ctx) => {
    const [workspace, members, invitations] = await Promise.all([
      first<{ id: string; name: string; currency: string; timeZone: string; createdAt: number; items: number }>(ctx.db, `SELECT id, name, currency, time_zone AS timeZone, created_at AS createdAt, (SELECT count(*) FROM item WHERE workspace_id = workspace.id) AS items FROM workspace WHERE id = ?`, [ctx.workspaceId]),
      ctx.db.all<{ userId: string; name: string; email: string; role: Role; notifyLow: number; createdAt: number }>(
        `SELECT m.user_id AS userId, u.name, u.email, m.role, m.notify_low AS notifyLow, m.created_at AS createdAt FROM membership m JOIN "user" u ON u.id = m.user_id
         WHERE m.workspace_id = ? ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END, u.name`, [ctx.workspaceId]),
      ctx.role === 'owner'
        ? ctx.db.all<{ id: string; email: string; role: Role; createdAt: number; expiresAt: number }>(
            `SELECT id, email, role, created_at AS createdAt, expires_at AS expiresAt FROM invitation WHERE workspace_id = ? AND accepted_at IS NULL AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 100`, [ctx.workspaceId])
        : []
    ]);
    // Staff see who they work with, not everyone's address.
    return { workspace: workspace!, members: ctx.role === 'staff' ? members.map((m) => ({ ...m, email: m.userId === ctx.user.id ? m.email : '' })) : members, invitations };
  }, { repeatable: true }),

  rename: method('manager', z.object({ name: f.line('Name', 60), currency, timeZone }), async (ctx, input) => {
    await ctx.db.all(`UPDATE workspace SET name = ?, currency = ?, time_zone = ? WHERE id = ?`, [input.name, input.currency, input.timeZone, ctx.workspaceId]);
    return { id: ctx.workspaceId };
  }),

  /** Everyone chooses their own low-stock emails. */
  notifyMe: method('staff', z.object({ on: z.boolean() }), async (ctx, { on }) => {
    await ctx.db.all(`UPDATE membership SET notify_low = ? WHERE workspace_id = ? AND user_id = ?`, [on ? 1 : 0, ctx.workspaceId, ctx.user.id]);
    return { on };
  }),

  loadSample: method('owner', z.object({}), async (ctx) => {
    const used = await first<{ used: number }>(ctx.db, `SELECT EXISTS (SELECT 1 FROM item WHERE workspace_id = ?1) OR EXISTS (SELECT 1 FROM bin WHERE workspace_id = ?1) OR EXISTS (SELECT 1 FROM supplier WHERE workspace_id = ?1) AS used`, [ctx.workspaceId]);
    if (used!.used) throw new AppError('conflict', 'The sample data loads only into an empty workspace.');
    const sample = buildSample(ctx.workspaceId, `${newId().slice(0, 12)}-`, ctx.now(), ctx.timeZone);
    await ctx.db.batch([{ sql: `DELETE FROM location WHERE workspace_id = ?`, params: [ctx.workspaceId] }, ...sampleStatements(sample)]);
    return { items: sample.item.length };
  }),

  invite: method('owner', z.object({ email: f.email, role }), async (ctx, input) => {
    const usage = await first<{ members: number; already: number; name: string }>(ctx.db,
      `SELECT (SELECT count(*) FROM membership WHERE workspace_id = w.id) AS members,
         EXISTS (SELECT 1 FROM membership m JOIN "user" u ON u.id = m.user_id WHERE m.workspace_id = w.id AND lower(u.email) = ?) AS already, w.name FROM workspace w WHERE w.id = ?`, [input.email, ctx.workspaceId]);
    if (usage!.already) throw new AppError('conflict', 'This person is already a member.');
    if (usage!.members >= limits.membersPerWorkspace) throw new AppError('limit', `A workspace holds up to ${limits.membersPerWorkspace} members.`);
    if (!(await reserveEmail(ctx, 'invite', limits.invitationsPerDay))) throw new AppError('limit', `You can send ${limits.invitationsPerDay} invitations a day. Try again tomorrow.`);
    const token = newToken();
    const id = newId();
    const now = ctx.now();
    // Good through the whole last day, so "until January 1" is true all day.
    const expiresAt = startOfDay(addDays(todayIn(ctx), invitationDays + 1), ctx.timeZone);
    await ctx.db.batch([
      // A new invitation replaces an open one to the same address.
      { sql: `UPDATE invitation SET revoked_at = ? WHERE workspace_id = ? AND email = ? AND accepted_at IS NULL AND revoked_at IS NULL`, params: [now, ctx.workspaceId, input.email] },
      { sql: `INSERT INTO invitation (id, workspace_id, email, role, token_hash, invited_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [id, ctx.workspaceId, input.email, input.role, await hashToken(token), ctx.user.id, now, expiresAt] }
    ]);
    const mail = await ctx.sendMail(invitationMail({ to: input.email, workspace: usage!.name, invitedBy: ctx.user.name, role: input.role, url: `${ctx.origin}/invite/${token}`, days: invitationDays }));
    return { id, sent: mail.sent, message: mail.message ?? null };
  }, { accountOnly: true }),

  revokeInvitation: method('owner', z.object({ id: f.id }), async (ctx, { id }) => {
    const rows = await ctx.db.all(`UPDATE invitation SET revoked_at = ? WHERE id = ? AND workspace_id = ? AND accepted_at IS NULL AND revoked_at IS NULL RETURNING id`, [ctx.now(), id, ctx.workspaceId]);
    if (rows.length === 0) throw new AppError('not_found', 'This invitation is no longer open.');
    return { id };
  }, { accountOnly: true }),

  setRole: method('owner', z.object({ userId: f.id, role }), async (ctx, input) => {
    const rows = await ctx.db.all(`UPDATE membership SET role = ? WHERE workspace_id = ? AND user_id = ? AND (? = 'owner' OR ${keepsOwner}) RETURNING user_id`, [input.role, ctx.workspaceId, input.userId, input.role]);
    if (rows.length === 0) throw await lastOwner(ctx, input.userId);
    return { userId: input.userId };
  }, { accountOnly: true }),

  removeMember: method('owner', z.object({ userId: f.id }), async (ctx, { userId }) => {
    const rows = await ctx.db.all(`DELETE FROM membership WHERE workspace_id = ? AND user_id = ? AND ${keepsOwner} RETURNING user_id`, [ctx.workspaceId, userId]);
    if (rows.length === 0) throw await lastOwner(ctx, userId);
    return { userId };
  }, { accountOnly: true }),

  leave: method('staff', z.object({}), async (ctx) => {
    const rows = await ctx.db.all(`DELETE FROM membership WHERE workspace_id = ? AND user_id = ? AND ${keepsOwner} RETURNING user_id`, [ctx.workspaceId, ctx.user.id]);
    if (rows.length === 0) throw await lastOwner(ctx, ctx.user.id);
    return { userId: ctx.user.id };
  }, { accountOnly: true }),

  /** Files go first: if Storage fails, nothing is lost and it can be tried again. */
  remove: method('owner', z.object({ name: z.string() }), async (ctx, input) => {
    const workspace = await first<{ name: string }>(ctx.db, `SELECT name FROM workspace WHERE id = ?`, [ctx.workspaceId]);
    if (input.name.trim() !== workspace?.name) throw new AppError('invalid', 'That isn\u2019t the workspace\u2019s name. Nothing was deleted.');
    await ctx.files.removeAll(filePrefix(ctx.workspaceId));
    await ctx.db.batch([
      ...tables.map((table) => ({ sql: `DELETE FROM "${table}" WHERE workspace_id = ?`, params: [ctx.workspaceId] })),
      { sql: `DELETE FROM workspace WHERE id = ?`, params: [ctx.workspaceId] }
    ]);
    return { id: ctx.workspaceId };
  }, { accountOnly: true }),

  filters: method('staff', z.object({}), async (ctx) => {
    const rows = await ctx.db.all<{ id: string; name: string; query: string }>(`SELECT id, name, query FROM saved_filter WHERE workspace_id = ? ORDER BY created_at LIMIT 50`, [ctx.workspaceId]);
    return rows.map((row) => ({ ...row, query: JSON.parse(row.query) as Record<string, string> }));
  }, { repeatable: true }),
  saveFilter: method('manager', z.object({ name: f.line('Name', 40), query: z.record(z.string().max(20), z.string().max(120)) }), async (ctx, input) => {
    const id = newId();
    try {
      await ctx.db.all(`INSERT INTO saved_filter (id, workspace_id, name, query, created_at) VALUES (?, ?, ?, ?, ?)`, [id, ctx.workspaceId, input.name, JSON.stringify(input.query), ctx.now()]);
    } catch (error) {
      if (brokenConstraint(error)) throw new AppError('conflict', 'A saved filter already has this name.');
      throw error;
    }
    return { id };
  }),
  removeFilter: method('manager', z.object({ id: f.id }), async (ctx, { id }) => {
    await ctx.db.all(`DELETE FROM saved_filter WHERE id = ? AND workspace_id = ?`, [id, ctx.workspaceId]);
    return { id };
  })
};

export function filePrefix(workspaceId: string): string {
  return `workspaces/${workspaceId}/`;
}

async function lastOwner(ctx: Context, userId: string): Promise<AppError> {
  const member = await first(ctx.db, `SELECT user_id FROM membership WHERE workspace_id = ? AND user_id = ?`, [ctx.workspaceId, userId]);
  return member
    ? new AppError('conflict', 'A workspace needs an owner. Make someone else an owner first.')
    : new AppError('not_found', 'This person isn\u2019t a member.');
}
