import { expect, test } from 'vitest';
import { mergeMoves } from '~/client/format';
import type { MovementRow } from '~/core/services/stock';

const row = (id: string, requestId: string, type: MovementRow['type'], delta: number) => ({ id, requestId, type, delta }) as MovementRow;

test('a move between bins reads as one step that changes nothing in total', () => {
  const steps = mergeMoves([row('4', 'c', 'take', -2000), row('3', 'b', 'transfer', 5000), row('2', 'b', 'transfer', -5000), row('1', 'a', 'receive', 9000)]);
  expect(steps.map((step) => [step.movement.id, step.delta])).toEqual([['4', -2000], ['2', 0], ['1', 9000]]);
  // Half a move at the edge of a page still counts, so running totals stay right.
  expect(mergeMoves([row('3', 'b', 'transfer', 5000)])[0].delta).toBe(5000);
});
