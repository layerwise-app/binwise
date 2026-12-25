import { expect, test } from 'vitest';
import { limits } from '~/config';
import { insertRows } from '~/core/db';
import { suggestOrder } from '~/core/reorder';
import { addUser, setup } from './db';

test('10,000 items stay quick to search and page through, and are the limit', async () => {
  const { db, workspace } = setup();
  const { id, call } = await workspace(addUser(db, 'maren'));
  const total = limits.itemsPerWorkspace;
  await db.batch(insertRows('item', Array.from({ length: total }, (_, i) => ({
    id: `i${i}`, workspace_id: id, sku: `PART-${i}`, name: `Part ${i} ${['steel', 'alloy', 'nylon'][i % 3]}`, search: `part-${i} part ${i} ${['steel', 'alloy', 'nylon'][i % 3]}`, on_hand: (i % 50) * 1000, created_at: 0
  }))));
  const timed = async (work: () => Promise<unknown>) => {
    const samples = [];
    for (let i = 0; i < 5; i++) {
      const start = performance.now();
      await work();
      samples.push(performance.now() - start);
    }
    return samples.sort((a, b) => a - b)[2];
  };
  expect(await timed(() => call('items.list', { page: 200 }))).toBeLessThan(150);
  expect(await timed(() => call('items.list', { q: 'steel 99', sort: 'onHand', dir: 'desc' }))).toBeLessThan(150);
  expect(await timed(() => call('items.find', { q: 'part-9999' }))).toBeLessThan(150);
  expect((await call('items.list', { q: 'part-9999' })).rows[0].sku).toBe('PART-9999');
  await expect(call('items.create', { sku: 'ONE-MORE', name: 'One more' })).rejects.toThrow('10,000 items');
});

test('the reorder suggestion covers the lead time plus two weeks, in whole packs', () => {
  const suggestion = suggestOrder({ used: 90_000, ageDays: 200, leadDays: 6, minQty: 10_000, onHand: 4000, onOrder: 5000, packQty: 10_000 });
  // 1 a day for 20 days, plus a minimum of 10, less 9 = 21, so 3 packs of 10.
  expect(suggestion).toMatchObject({ days: 90, perDay: 1000, target: 30_000, qty: 30_000 });
  expect(suggestOrder({ used: 0, ageDays: 1, leadDays: 6, minQty: 5000, onHand: 5000, onOrder: 0, packQty: 1000 }).qty).toBe(0);
});
