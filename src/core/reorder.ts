import { reorder } from '~/config';
import { ONE } from './qty';

export type Suggestion = {
  /** Net taken in the days looked at. */
  used: number;
  days: number;
  perDay: number;
  leadDays: number;
  /** Stock wanted once the order arrives. */
  target: number;
  onHand: number;
  onOrder: number;
  pack: number;
  /** What to order, in whole packs. */
  qty: number;
};

/**
 * Enough to last the supplier's lead time plus two weeks at the recent pace,
 * and never dip under the minimum, less what is here or already on the way.
 */
export function suggestOrder(input: {
  used: number;
  /** Days since the item was added; young items use their own age. */
  ageDays: number;
  leadDays: number;
  minQty: number;
  onHand: number;
  onOrder: number;
  packQty: number;
}): Suggestion {
  const days = Math.min(reorder.historyDays, Math.max(14, Math.ceil(input.ageDays)));
  const used = Math.max(0, input.used);
  const perDay = used / days;
  const cover = Math.ceil((perDay * (input.leadDays + reorder.coverDays)) / ONE) * ONE;
  const target = input.minQty + cover;
  const pack = Math.max(1, input.packQty);
  const missing = target - input.onHand - input.onOrder;
  return {
    used, days, perDay, leadDays: input.leadDays, target,
    onHand: input.onHand, onOrder: input.onOrder, pack,
    qty: missing > 0 ? Math.ceil(missing / pack) * pack : 0
  };
}
