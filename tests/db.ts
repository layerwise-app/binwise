import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { Context, Role } from '~/core/context';
import type { Db, Row, SqlValue, Statement } from '~/core/db';
import { callMethod, type Input, type MethodName, type Output } from '~/core/api';
import { createWorkspace } from '~/core/accounts';
import type { Mail } from '~/core/context';

/** A fresh in-memory database with the project's real migrations. */
export function testDb(): Db & { raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON');
  for (const folder of readdirSync('drizzle').sort()) {
    raw.exec(readFileSync(`drizzle/${folder}/migration.sql`, 'utf8').replaceAll('--> statement-breakpoint', ''));
  }
  const run = ({ sql, params = [] }: Statement) => raw.prepare(sql).all(...params).map((row) => ({ ...row }));
  return {
    raw,
    // Awaiting first lets concurrent calls interleave between statements, as on D1.
    async all<T = Row>(sql: string, params: SqlValue[] = []) {
      await Promise.resolve();
      return run({ sql, params }) as T[];
    },
    async batch(statements) {
      await Promise.resolve();
      raw.exec('BEGIN');
      try {
        const results = statements.map(run);
        raw.exec('COMMIT');
        return results;
      } catch (error) {
        raw.exec('ROLLBACK');
        throw error;
      }
    }
  };
}

export type TestUser = { id: string; name: string; email: string };

export function addUser(db: ReturnType<typeof testDb>, id: string): TestUser {
  const user = { id, name: `${id[0].toUpperCase()}${id.slice(1)} Test`, email: `${id}@example.com` };
  db.raw.prepare('INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at) VALUES (?, ?, ?, 1, 0, 0)').run(user.id, user.name, user.email);
  return user;
}

export function setup(timeZone = 'UTC') {
  const db = testDb();
  const mails: Mail[] = [];
  const removed: string[] = [];
  const pending: Promise<unknown>[] = [];
  const time = { now: Date.UTC(2026, 5, 1, 12) };
  const context = (user: TestUser, workspaceId: string, role: Role): Context => ({
    db, workspaceId, user, role, now: () => time.now, timeZone, origin: 'https://binwise.test',
    sendMail: async (mail) => { mails.push(mail); return { sent: true }; },
    defer: (work) => { pending.push(work); },
    files: {
      url: async (key) => `signed:${key}`,
      remove: async (keys) => { removed.push(...keys); },
      removeAll: async (prefix) => { removed.push(prefix); }
    },
    isTryMode: false
  });
  const as = (user: TestUser, workspaceId: string, role: Role) => {
    const ctx = context(user, workspaceId, role);
    return Object.assign(
      async <Name extends MethodName>(name: Name, input: Input<Name>): Promise<Output<Name>> => {
        const result = await callMethod(ctx, name, input);
        await Promise.all(pending.splice(0));
        return result as Output<Name>;
      }, { ctx });
  };
  const workspace = async (owner: TestUser, name = 'Test stock') => {
    const id = await createWorkspace(db, owner, name, time.now, timeZone);
    return { id, call: as(owner, id, 'owner') };
  };
  return { db, mails, removed, time, as, workspace };
}

let counter = 0;
export const req = () => `request-${++counter}`;

/** Two bins and a few items to work with. */
export async function stocked(call: ReturnType<ReturnType<typeof setup>['as']>) {
  const location = await call('places.saveLocation', { name: 'Shop' });
  const bin = (code: string) => call('places.saveBin', { locationId: location.id, code, x: 0, y: 0, width: 2, height: 1 }).then((row) => row.id);
  const a1 = await bin('A1');
  const b3 = await bin('B3');
  const chain = (await call('items.create', { sku: 'CHAIN-11', name: 'Chain, 11-speed', homeBinId: a1, minQty: 5000, cost: 1950 })).id;
  const cable = (await call('items.create', { sku: 'HOUSING', name: 'Housing', unit: 'm', homeBinId: b3 })).id;
  return { locationId: location.id, a1, b3, chain, cable };
}

/** The rebuild check: levels and totals must equal the sum of their movements. */
export function levelMismatches(db: ReturnType<typeof testDb>): unknown[] {
  return db.raw.prepare(`
    SELECT 'level' AS kind, l.item_id, l.bin_id, l.qty AS kept, coalesce(sum(m.delta), 0) AS rebuilt
      FROM level l LEFT JOIN movement m ON m.item_id = l.item_id AND m.bin_id = l.bin_id GROUP BY l.item_id, l.bin_id HAVING kept <> rebuilt
    UNION ALL SELECT 'missing', m.item_id, m.bin_id, NULL, sum(m.delta) FROM movement m
      WHERE NOT EXISTS (SELECT 1 FROM level l WHERE l.item_id = m.item_id AND l.bin_id = m.bin_id) GROUP BY m.item_id, m.bin_id
    UNION ALL SELECT 'item', i.id, NULL, i.on_hand, coalesce(sum(m.delta), 0) FROM item i LEFT JOIN movement m ON m.item_id = i.id GROUP BY i.id HAVING i.on_hand <> coalesce(sum(m.delta), 0)
    UNION ALL SELECT 'step', m.item_id, m.bin_id, m.after, m.before + m.delta FROM movement m WHERE m.after <> m.before + m.delta`).all();
}
