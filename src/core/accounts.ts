import { limits } from '~/config';
import type { Role } from './context';
import { dayOf, isTimeZone } from './day';
import { first, type Db } from './db';
import { AppError } from './errors';
import { hashToken, newId } from './ids';

type Person = { id: string; name: string; email: string };

export type WorkspaceLink = { id: string; name: string; currency: string; timeZone: string; role: Role };

export function listWorkspaces(db: Db, userId: string): Promise<WorkspaceLink[]> {
  return db.all<WorkspaceLink>(
    `SELECT w.id, w.name, w.currency, w.time_zone AS timeZone, m.role FROM membership m JOIN workspace w ON w.id = m.workspace_id WHERE m.user_id = ? ORDER BY m.created_at, w.name`, [userId]);
}

/** The role comes from the database on every request, never from the browser. */
export async function findMembership(db: Db, userId: string, workspaceId: string): Promise<WorkspaceLink> {
  const link = await first<WorkspaceLink>(db,
    `SELECT w.id, w.name, w.currency, w.time_zone AS timeZone, m.role FROM membership m JOIN workspace w ON w.id = m.workspace_id WHERE m.user_id = ? AND m.workspace_id = ?`, [userId, workspaceId]);
  // The same answer for "doesn't exist" and "not yours", so IDs can't be probed.
  if (!link) throw new AppError('not_found', 'This workspace doesn\u2019t exist, or you\u2019re not a member.');
  return link;
}

/** `timeZone` comes from the creator's browser. Anything unknown becomes UTC. */
export async function createWorkspace(db: Db, user: Person, name: string, now: number, timeZone: string | null | undefined): Promise<string> {
  const title = name.trim().slice(0, 60);
  if (!title) throw new AppError('invalid', 'Name is empty.');
  const owned = await first<{ count: number }>(db, `SELECT count(*) AS count FROM membership WHERE user_id = ? AND role = 'owner'`, [user.id]);
  if (owned!.count >= limits.workspacesPerOwner) throw new AppError('limit', `You can own up to ${limits.workspacesPerOwner} workspaces.`);
  const id = newId();
  await db.batch([
    { sql: `INSERT INTO workspace (id, name, time_zone, created_by, created_at) VALUES (?, ?, ?, ?, ?)`, params: [id, title, timeZone && isTimeZone(timeZone) ? timeZone : 'UTC', user.id, now] },
    { sql: `INSERT INTO membership (workspace_id, user_id, role, notify_low, created_at) VALUES (?, ?, 'owner', 0, ?)`, params: [id, user.id, now] }
  ]);
  return id;
}

/** Every new account starts with a workspace of its own. */
export function firstWorkspaceName(user: { name: string }): string {
  const name = user.name.trim().split(/\s+/)[0]?.slice(0, 40);
  return name ? `${name}\u2019s stock` : 'My stock';
}

export type InvitationView =
  | { state: 'open'; workspace: string; invitedBy: string; role: Role; email: string; lastDay: string }
  | { state: 'used' | 'expired' | 'missing' };

type InvitationRow = { id: string; workspaceId: string; workspace: string; timeZone: string; invitedBy: string | null; role: Role; email: string; expiresAt: number; acceptedAt: number | null; revokedAt: number | null };

async function findInvitation(db: Db, token: string): Promise<InvitationRow | undefined> {
  if (token.length < 20 || token.length > 80) return undefined;
  return first<InvitationRow>(db,
    `SELECT i.id, i.workspace_id AS workspaceId, w.name AS workspace, w.time_zone AS timeZone, u.name AS invitedBy, i.role, i.email, i.expires_at AS expiresAt, i.accepted_at AS acceptedAt, i.revoked_at AS revokedAt
     FROM invitation i JOIN workspace w ON w.id = i.workspace_id LEFT JOIN "user" u ON u.id = i.invited_by WHERE i.token_hash = ?`, [await hashToken(token)]);
}

export async function viewInvitation(db: Db, token: string, now: number): Promise<InvitationView> {
  const row = await findInvitation(db, token);
  if (!row || row.revokedAt) return { state: 'missing' };
  if (row.acceptedAt) return { state: 'used' };
  if (row.expiresAt <= now) return { state: 'expired' };
  return { state: 'open', workspace: row.workspace, invitedBy: row.invitedBy ?? 'Someone', role: row.role, email: row.email, lastDay: dayOf(row.expiresAt - 1, row.timeZone) };
}

export async function acceptInvitation(db: Db, user: Person, token: string, now: number): Promise<{ workspaceId: string }> {
  const row = await findInvitation(db, token);
  if (!row || row.revokedAt) throw new AppError('not_found', 'This invitation isn\u2019t valid. Ask for a new one.');
  if (row.email !== user.email.trim().toLowerCase()) {
    throw new AppError('forbidden', `This invitation is for ${row.email}. Sign in with that address to accept it.`);
  }
  if (row.acceptedAt) throw new AppError('conflict', 'This invitation was already used.');
  if (row.expiresAt <= now) throw new AppError('conflict', 'This invitation has expired. Ask for a new one.');
  // Claiming and joining happen together, so a link opened twice works once.
  const [claimed] = await db.batch([
    {
      sql: `UPDATE invitation SET accepted_at = ?, accepted_by = ? WHERE id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?
        AND (SELECT count(*) FROM membership WHERE workspace_id = invitation.workspace_id) < ${limits.membersPerWorkspace} RETURNING id`,
      params: [now, user.id, row.id, now]
    },
    {
      sql: `INSERT INTO membership (workspace_id, user_id, role, notify_low, created_at)
        SELECT workspace_id, ?, role, 0, ? FROM invitation WHERE id = ? AND accepted_by = ? AND accepted_at = ? ON CONFLICT DO NOTHING`,
      params: [user.id, now, row.id, user.id, now]
    }
  ]);
  if (claimed.length === 0) throw new AppError('conflict', 'This invitation was already used, or the workspace is full.');
  return { workspaceId: row.workspaceId };
}
