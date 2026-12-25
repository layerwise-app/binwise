import { describe, expect, test } from 'vitest';
import { formatQty, parseQty } from '~/core/qty';
import { addUser, levelMismatches, req, setup, stocked } from './db';

async function shop() {
  const kit = setup();
  const owner = addUser(kit.db, 'maren');
  const ws = await kit.workspace(owner);
  return { ...kit, owner, ...ws, ...(await stocked(ws.call)) };
}

describe('levels and movements', () => {
  test('levels equal the sum of movements after random sequences', async () => {
    for (const seed of [1, 2, 3, 4]) {
      const { db, call, a1, b3, chain, cable } = await shop();
      let state = seed * 7919;
      const random = (max: number) => { state = (state * 48271) % 2147483647; return state % max; };
      let refused = 0;
      for (let i = 0; i < 250; i++) {
        const itemId = random(2) ? chain : cable;
        const [binId, toBinId] = random(2) ? [a1, b3] : [b3, a1];
        const qty = itemId === cable ? 1 + random(9000) : 1000 * (1 + random(9));
        const actions = [
          () => call('stock.record', { type: 'receive', requestId: req(), itemId, binId, qty }),
          () => call('stock.record', { type: 'take', requestId: req(), itemId, binId, qty }),
          () => call('stock.record', { type: 'transfer', requestId: req(), itemId, binId, toBinId, qty }),
          () => call('stock.record', { type: 'adjust', requestId: req(), itemId, binId, qty, reason: 'Recount' }),
          async () => {
            const { movements } = await call('stock.recent', { limit: 50 });
            if (movements.length > 0) await call('stock.reverse', { requestId: req(), movementId: movements[random(movements.length)].id });
          }
        ];
        try { await actions[random(actions.length)](); } catch { refused++; }
      }
      expect(refused).toBeGreaterThan(0);
      expect(levelMismatches(db)).toEqual([]);
      expect(db.raw.prepare('SELECT min(qty) AS lowest FROM level').get()!.lowest).toBeGreaterThanOrEqual(0);
    }
  });

  test('two people taking the last item: one succeeds, the other hears how many are left', async () => {
    const { db, id, owner, call, as, a1, chain } = await shop();
    const second = as(addUser(db, 'idris'), id, 'staff');
    await call('stock.record', { type: 'receive', requestId: req(), itemId: chain, binId: a1, qty: 1000 });
    const take = (who: typeof call) => who('stock.record', { type: 'take', requestId: req(), itemId: chain, binId: a1, qty: 1000 });
    const results = await Promise.allSettled([take(as(owner, id, 'owner')), take(second)]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    const failed = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(failed.reason).toMatchObject({ code: 'short', message: 'There are no CHAIN-11 in A1.' });
    expect(levelMismatches(db)).toEqual([]);
  });

  test('stock cannot go below zero and the message says how many are there', async () => {
    const { call, a1, b3, chain } = await shop();
    await call('stock.record', { type: 'receive', requestId: req(), itemId: chain, binId: a1, qty: 3000 });
    await call('stock.record', { type: 'receive', requestId: req(), itemId: chain, binId: b3, qty: 2000 });
    await expect(call('stock.record', { type: 'take', requestId: req(), itemId: chain, binId: a1, qty: 4000 }))
      .rejects.toThrow('Only 3 pcs of CHAIN-11 in A1, 5 pcs in all bins.');
  });

  test('a repeated request counts once, one after the other or at the same time', async () => {
    const { db, call, a1, chain } = await shop();
    const input = { type: 'receive', requestId: req(), itemId: chain, binId: a1, qty: 5000 } as const;
    const first = await call('stock.record', input);
    const again = await call('stock.record', input);
    expect(again.repeated).toBe(true);
    expect(again.movements).toEqual(first.movements);
    const both = { ...input, requestId: req() };
    await Promise.all([call('stock.record', both), call('stock.record', both), call('stock.record', both)]);
    expect((await call('items.get', { id: chain })).onHand).toBe(10_000);
    expect(levelMismatches(db)).toEqual([]);
  });

  test('decimals stay exact and follow the unit', async () => {
    const { call, b3, a1, chain, cable } = await shop();
    for (let i = 0; i < 10; i++) await call('stock.record', { type: 'receive', requestId: req(), itemId: cable, binId: b3, qty: parseQty('0.1')! });
    expect((await call('items.get', { id: cable })).onHand).toBe(1000);
    await call('stock.record', { type: 'take', requestId: req(), itemId: cable, binId: b3, qty: parseQty('0.333')! });
    expect(formatQty((await call('items.get', { id: cable })).onHand)).toBe('0.667');
    await expect(call('stock.record', { type: 'receive', requestId: req(), itemId: chain, binId: a1, qty: 500 })).rejects.toThrow('CHAIN-11 is counted in whole pcs.');
    expect(parseQty('1.2345')).toBeNull();
    expect(parseQty('2,5')).toBe(2500);
  });

  test('a correction points to the original, happens once, and undoes both ends of a move', async () => {
    const { db, call, a1, b3, chain } = await shop();
    await call('stock.record', { type: 'receive', requestId: req(), itemId: chain, binId: a1, qty: 9000 });
    const moved = await call('stock.record', { type: 'transfer', requestId: req(), itemId: chain, binId: a1, toBinId: b3, qty: 4000 });
    const fixed = await call('stock.reverse', { requestId: req(), movementId: moved.movements[0].id, note: 'Wrong shelf' });
    expect(fixed.movements.map((m) => m.reversesId).sort()).toEqual(moved.movements.map((m) => m.id).sort());
    const item = await call('items.get', { id: chain });
    expect(item.levels).toMatchObject([{ code: 'A1', qty: 9000 }]);
    await expect(call('stock.reverse', { requestId: req(), movementId: moved.movements[1].id })).rejects.toThrow('already corrected');
    await expect(call('stock.reverse', { requestId: req(), movementId: fixed.movements[0].id })).rejects.toThrow('already a correction');
    expect(levelMismatches(db)).toEqual([]);
  });

  test('an adjustment needs a reason, and history explains every count', async () => {
    const { call, a1, chain } = await shop();
    await expect(call('stock.record', { type: 'adjust', requestId: req(), itemId: chain, binId: a1, qty: 7000, reason: ' ' })).rejects.toThrow('The reason is empty.');
    await call('stock.record', { type: 'adjust', requestId: req(), itemId: chain, binId: a1, qty: 7000, reason: 'Found a box' });
    await call('stock.record', { type: 'take', requestId: req(), itemId: chain, binId: a1, qty: 2000 });
    const story = await call('stock.explain', { itemId: chain, binId: a1 });
    expect(story.qty).toBe(5000);
    expect(story.earlier.total + story.movements.reduce((sum, m) => sum + m.delta, 0)).toBe(5000);
  });
});

describe('orders and counts', () => {
  test('receiving fills an order, refuses too much, and a correction reopens it', async () => {
    const { db, call, a1, chain, cable, b3 } = await shop();
    const supplier = await call('suppliers.save', { name: 'Halden' });
    const order = await call('orders.create', { supplierId: supplier.id, lines: [{ itemId: chain, qty: 10_000, cost: 1900 }, { itemId: cable, qty: 25_500, cost: 115 }] });
    await expect(call('orders.receive', { id: order.id, requestId: req(), lines: [] })).rejects.toThrow();
    await call('orders.markSent', { id: order.id });
    const { lines } = await call('orders.get', { id: order.id });
    const [chainLine, cableLine] = [lines.find((l) => l.itemId === chain)!, lines.find((l) => l.itemId === cable)!];
    await call('orders.receive', { id: order.id, requestId: req(), lines: [{ lineId: chainLine.id, qty: 6000, binId: a1 }] });
    expect((await call('orders.get', { id: order.id })).status).toBe('partly');
    await expect(call('orders.receive', { id: order.id, requestId: req(), lines: [{ lineId: chainLine.id, qty: 5000, binId: a1 }] })).rejects.toThrow('still open');
    const last = { id: order.id, requestId: req(), lines: [{ lineId: chainLine.id, qty: 4000, binId: a1 }, { lineId: cableLine.id, qty: 25_500, binId: b3 }] };
    const received = await call('orders.receive', last);
    await call('orders.receive', last);
    expect((await call('orders.get', { id: order.id })).status).toBe('received');
    await call('stock.reverse', { requestId: req(), movementId: received.movements[0].id });
    expect((await call('orders.get', { id: order.id }))).toMatchObject({ status: 'partly' });
    expect((await call('items.get', { id: chain })).onHand).toBe(6000);
    expect(levelMismatches(db)).toEqual([]);
  });

  test('counting is blind, and posts differences once even when stock moved meanwhile', async () => {
    const { db, call, a1, chain } = await shop();
    await call('stock.record', { type: 'receive', requestId: req(), itemId: chain, binId: a1, qty: 10_000 });
    const { id } = await call('counts.create', { binIds: [a1] });
    const open = await call('counts.get', { id });
    await call('counts.enter', { id, lineId: open.lines[0].id, counted: 8000 });
    expect((await call('counts.get', { id })).lines[0]).toMatchObject({ counted: 8000, expected: null });
    await call('stock.record', { type: 'take', requestId: req(), itemId: chain, binId: a1, qty: 3000 });
    await call('counts.finish', { id });
    expect((await call('counts.get', { id })).lines[0]).toMatchObject({ counted: 8000, expected: 10_000 });
    await call('counts.post', { id });
    await call('counts.post', { id });
    expect((await call('items.get', { id: chain })).onHand).toBe(5000);
    const { movements } = await call('stock.recent', { type: 'count' });
    expect(movements).toHaveLength(1);
    expect(levelMismatches(db)).toEqual([]);
  });
});

describe('low-stock notices', () => {
  test('one email per item until it recovers, only to people who chose it', async () => {
    const { mails, call, a1, chain } = await shop();
    await call('workspace.notifyMe', { on: true });
    const move = (type: 'take' | 'receive', qty: number) => call('stock.record', { type, requestId: req(), itemId: chain, binId: a1, qty });
    await move('receive', 8000);
    await move('take', 4000);
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({ to: 'maren@example.com', subject: 'Low stock: CHAIN-11, 4 pcs left' });
    await move('take', 1000);
    expect(mails).toHaveLength(1);
    await move('receive', 5000);
    await move('take', 8000);
    expect(mails).toHaveLength(2);
    expect(mails[1].subject).toBe('Out of stock: CHAIN-11');
  });

  test('at most 50 a day per workspace', async () => {
    const { mails, time, call, a1, chain } = await shop();
    await call('workspace.notifyMe', { on: true });
    const cycle = async () => {
      await call('stock.record', { type: 'receive', requestId: req(), itemId: chain, binId: a1, qty: 5000 });
      await call('stock.record', { type: 'take', requestId: req(), itemId: chain, binId: a1, qty: 5000 });
    };
    for (let i = 0; i < 53; i++) await cycle();
    expect(mails).toHaveLength(50);
    time.now += 86_400_000;
    await cycle();
    expect(mails).toHaveLength(51);
  });
});
