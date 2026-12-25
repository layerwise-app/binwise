import { expect, test } from 'vitest';
import { buildSample } from '~/sample/simulate';

test('the sample history is in time order and every shelf adds up step by step', () => {
  const { movement } = buildSample('w', '', new Date(2026, 5, 17, 14, 30).getTime());
  const last = new Map<string, number>();
  let time = 0;
  for (const row of movement) {
    expect(row.created_at as number).toBeGreaterThanOrEqual(time);
    time = row.created_at as number;
    const key = `${row.item_id} ${row.bin_id}`;
    expect(row.before).toBe(last.get(key) ?? 0);
    last.set(key, row.after as number);
  }
});
