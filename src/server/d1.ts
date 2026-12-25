import { env } from 'cloudflare:workers';
import type { Db, Row, SqlValue } from '~/core/db';

const prepare = (sql: string, params: SqlValue[] = []) => env.DB.prepare(sql).bind(...params);

export const d1: Db = {
  async all<T = Row>(sql: string, params?: SqlValue[]) {
    return (await prepare(sql, params).all<T>()).results;
  },
  async batch(statements) {
    const results = await env.DB.batch<Row>(statements.map(({ sql, params }) => prepare(sql, params)));
    return results.map((result) => result.results);
  }
};
