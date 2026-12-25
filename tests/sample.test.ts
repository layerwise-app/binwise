import { expect, test } from 'vitest';
import { limits } from '~/config';
import { sampleStatements, buildSample } from '~/sample/simulate';
import { addUser, levelMismatches, setup } from './db';

test('the sample shop is complete and its levels equal its movements', async () => {
  const { db, workspace, time } = setup();
  const { id, call } = await workspace(addUser(db, 'maren'));
  const sample = buildSample(id, 'x-', time.now, 'UTC');
  await db.batch(sampleStatements(sample));
  expect(levelMismatches(db)).toEqual([]);
  expect(sample.location).toHaveLength(2);
  expect(sample.bin).toHaveLength(38);
  expect(sample.supplier).toHaveLength(6);
  expect(sample.item.length).toBeGreaterThan(230);
  expect(sample.item.length).toBeLessThan(limits.itemsPerWorkspace);
  expect(sample.movement.filter((row) => row.reverses_id).length).toBeGreaterThanOrEqual(4);
  const overview = await call('workspace.overview', {});
  expect(overview.totals.low).toBe(14);
  expect(overview.totals.out).toBe(3);
  expect(overview.late.length).toBeGreaterThan(0);
  expect(overview.review).toHaveLength(1);
  const [chain] = await call('items.find', { q: 'chain-11' });
  expect(chain).toMatchObject({ sku: 'CHAIN-11', onHand: 18_000, exact: true });
});
