import type { Database, SqlJsStatic } from 'sql.js';
import { createWorkspace } from '~/core/accounts';
import { callMethod, methods } from '~/core/api';
import type { Context } from '~/core/context';
import { localTimeZone } from '~/core/day';
import type { Db, Row, SqlValue, Statement } from '~/core/db';
import { setPhoto } from '~/core/services/items';
import * as sample from '~/sample/pedal-and-post';
import { buildSample, sampleStatements } from '~/sample/simulate';

/**
 * Try mode: the same services as the server, on SQLite inside the browser.
 * Nothing in this file can reach the network.
 */
const migrations = import.meta.glob<string>('/drizzle/*/migration.sql', { query: '?raw', import: 'default', eager: true });

const { shop } = sample;

export const tryWorkspaceId = 'pedal-and-post';
export const tryUser = { id: 'you', name: 'You', email: 'you@pedalandpost.example' };

/** Where the database file is kept between visits. */
export type Shelf = { load(): Promise<Uint8Array | null>; save(bytes: Uint8Array): Promise<void> };

function wrap(raw: Database): Db {
  const run = ({ sql, params = [] }: Statement): Row[] => {
    const statement = raw.prepare(sql);
    try {
      statement.bind(params);
      const rows: Row[] = [];
      while (statement.step()) rows.push(statement.getAsObject());
      return rows;
    } finally {
      statement.free();
    }
  };
  return {
    all: async <T,>(sql: string, params?: SqlValue[]) => run({ sql, params }) as T[],
    async batch(statements) {
      raw.run('BEGIN');
      try {
        const results = statements.map(run);
        raw.run('COMMIT');
        return results;
      } catch (error) {
        raw.run('ROLLBACK');
        throw error;
      }
    }
  };
}

/** Changes with the tables and the sample data, so an old copy is replaced. */
function fingerprint(text: string): number {
  let hash = 7;
  for (let i = 0; i < text.length; i++) hash = (Math.imul(hash, 31) + text.charCodeAt(i)) | 0;
  return hash;
}

async function seed(db: Db, now: number, timeZone: string): Promise<void> {
  await db.batch([{ sql: 'DELETE FROM workspace' }, { sql: 'DELETE FROM "user"' }]);
  const people = [tryUser, ...shop.people.map((name) => ({ id: name.toLowerCase().replace(/\W+/g, '-'), name, email: `${name.split(' ')[0].toLowerCase()}@pedalandpost.example` }))];
  await db.batch(people.map((person) => ({
    sql: 'INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at) VALUES (?, ?, ?, 1, 0, 0)', params: [person.id, person.name, person.email]
  })));
  const id = await createWorkspace(db, tryUser, shop.name, now, timeZone);
  await db.batch([
    { sql: 'PRAGMA defer_foreign_keys = ON' },
    { sql: 'UPDATE membership SET workspace_id = ?', params: [tryWorkspaceId] },
    { sql: 'UPDATE workspace SET id = ?, currency = ? WHERE id = ?', params: [tryWorkspaceId, shop.currency, id] },
    ...people.slice(1).map((person, i) => ({
      sql: 'INSERT INTO membership (workspace_id, user_id, role, notify_low, created_at) VALUES (?, ?, ?, 0, ?)', params: [tryWorkspaceId, person.id, ['owner', 'manager', 'staff', 'staff'][i], now - (640 - i * 130) * 86_400_000]
    })),
    ...sampleStatements(buildSample(tryWorkspaceId, '', now, timeZone))
  ]);
}

/** Try mode has one visitor, so its calendar follows their browser. */
export async function openTry(sql: SqlJsStatic, shelf: Shelf, timeZone = localTimeZone()) {
  const saved = await shelf.load().catch(() => null);
  let raw = new sql.Database(saved ?? undefined);
  const version = fingerprint(JSON.stringify([Object.keys(migrations), sample]));
  const isCurrent = () => {
    try {
      return raw.exec('PRAGMA user_version')[0].values[0][0] === version && raw.exec('SELECT count(*) FROM item')[0].values[0][0] !== 0;
    } catch {
      return false;
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const saveNow = async () => {
    clearTimeout(timer);
    timer = undefined;
    const bytes = raw.export();
    // Exporting reopens the database, which forgets this setting.
    raw.run('PRAGMA foreign_keys = ON');
    await shelf.save(bytes).catch(() => undefined);
  };
  const reset = async () => {
    raw.close();
    raw = new sql.Database();
    for (const key of Object.keys(migrations).sort()) raw.exec(migrations[key]);
    raw.run(`PRAGMA user_version = ${version}`);
    raw.run('PRAGMA foreign_keys = ON');
    await seed(wrap(raw), Date.now(), timeZone);
    await saveNow();
  };
  if (saved && isCurrent()) {
    raw.run('PRAGMA foreign_keys = ON');
    raw.run('UPDATE workspace SET time_zone = ?', [timeZone]);
  } else await reset();

  const context = (): Context => ({
    db: wrap(raw), workspaceId: tryWorkspaceId, user: tryUser, role: 'owner', isTryMode: true,
    now: () => Date.now(), timeZone, origin: '',
    sendMail: async () => ({ sent: false }),
    defer: (work) => void work.catch(() => undefined),
    files: {
      url: async (key) => (key.startsWith('sample:') ? `/photos/items/${key.slice(7)}` : key),
      remove: async () => undefined,
      removeAll: async () => undefined
    }
  });

  return {
    async call(name: string, input: unknown): Promise<unknown> {
      const result = await callMethod(context(), name, input);
      if (!methods.get(name)?.repeatable || name.startsWith('stock.') || name.startsWith('counts.') || name === 'orders.receive') {
        clearTimeout(timer);
        timer = setTimeout(saveNow, 250);
      }
      return result;
    },
    /** Photos stay in the browser too, as data URLs. */
    async setPhoto(itemId: string, dataUrl: string): Promise<void> {
      await setPhoto(context(), itemId, dataUrl);
      await saveNow();
    },
    reset,
    async flush() {
      if (timer) await saveNow();
    }
  };
}

export type TryDatabase = Awaited<ReturnType<typeof openTry>>;
