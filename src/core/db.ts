export type SqlValue = string | number | null;
export type Row = Record<string, unknown>;
export type Statement = { sql: string; params?: SqlValue[] };

/**
 * The few operations the app needs from SQLite. The published app runs on D1,
 * try mode on SQLite in the browser, and the tests on Node's SQLite, all with
 * the same queries.
 */
export interface Db {
  all<T = Row>(sql: string, params?: SqlValue[]): Promise<T[]>;
  /** Runs every statement in one transaction: all of them apply, or none. */
  batch(statements: Statement[]): Promise<Row[][]>;
}

export async function first<T = Row>(
  db: Db,
  sql: string,
  params: SqlValue[] = []
): Promise<T | undefined> {
  return (await db.all<T>(sql, params))[0];
}

const ROWS_PER_INSERT = 1000;

/**
 * Inserts many rows with few statements. The rows travel as one JSON value,
 * because D1 allows 100 bound values per statement. Column names come from
 * code, never from input.
 */
export function insertRows(table: string, rows: Row[]): Statement[] {
  if (rows.length === 0) return [];
  const columns = Object.keys(rows[0]);
  const statements: Statement[] = [];
  for (let start = 0; start < rows.length; start += ROWS_PER_INSERT) {
    const chunk = rows
      .slice(start, start + ROWS_PER_INSERT)
      .map((row) => columns.map((column) => row[column] ?? null));
    statements.push({
      sql: `INSERT INTO "${table}" (${columns.map((c) => `"${c}"`).join(', ')})
        SELECT ${columns.map((_, i) => `value ->> ${i}`).join(', ')}
        FROM json_each(?) ORDER BY key`,
      params: [JSON.stringify(chunk)]
    });
  }
  return statements;
}

/** SQLite reports broken constraints in the message on every engine. */
export function brokenConstraint(error: unknown): string | null {
  const text = error instanceof Error ? error.message : String(error);
  return /(?:UNIQUE|CHECK|FOREIGN KEY) constraint failed[^\n]*/.exec(text)?.[0] ?? null;
}
