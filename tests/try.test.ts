import initSqlJs from 'sql.js';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { openTry, tryWorkspaceId } from '~/client/try';
import type { Input, MethodName, Output } from '~/core/api';
import { methods } from '~/core/api';
import { req } from './db';

const network = vi.fn(() => { throw new Error('Try mode must not use the network.'); });

beforeAll(() => {
  vi.stubGlobal('fetch', network);
  vi.stubGlobal('XMLHttpRequest', network);
  vi.stubGlobal('WebSocket', network);
  vi.stubGlobal('navigator', { sendBeacon: network });
});
afterAll(() => vi.unstubAllGlobals());

async function start(file: { bytes: Uint8Array | null } = { bytes: null }) {
  const database = await openTry(await initSqlJs(), {
    load: async () => file.bytes,
    save: async (bytes) => { file.bytes = bytes; }
  });
  const call = <Name extends MethodName>(name: Name, input: Input<Name>) => database.call(name, input) as Promise<Output<Name>>;
  return { file, database, call };
}

test('try mode runs the whole day without touching the network, and keeps it in the browser', async () => {
  const { file, database, call } = await start();
  const [chain] = await call('items.find', { q: 'chain-11' });
  const binId = chain.homeBinId!;
  const taken = await call('stock.record', { type: 'take', requestId: req(), itemId: chain.id, binId, qty: 4000 });
  expect((await call('items.get', { id: chain.id })).onHand).toBe(14_000);
  await call('stock.reverse', { requestId: req(), movementId: taken.movements[0].id });
  await call('stock.record', { type: 'take', requestId: req(), itemId: chain.id, binId, qty: 1000 });
  await call('items.create', { sku: 'NEW-1', name: 'New part' });
  const plan = await call('places.plan', {});
  expect(plan.bins).toHaveLength(38);
  const count = await call('counts.create', { binIds: [plan.bins[0].id] });
  const { lines } = await call('counts.get', { id: count.id });
  await call('counts.enter', { id: count.id, lineId: lines[0].id, counted: 1000 });
  await call('counts.finish', { id: count.id });
  await call('counts.post', { id: count.id });
  const [order] = (await call('orders.list', { status: 'open' }));
  const detail = await call('orders.get', { id: order.id });
  const line = detail.lines.find((l) => l.received < l.qty)!;
  await call('orders.receive', { id: order.id, requestId: req(), lines: [{ lineId: line.id, qty: 1000, binId: line.homeBinId! }] });
  await database.setPhoto(chain.id, 'data:image/webp;base64,AAAA');
  for (const name of ['workspace.overview', 'workspace.settings', 'orders.reorder', 'items.list'] as const) await call(name, {});

  await database.flush();
  const again = await start(file);
  expect(await again.call('items.get', { id: chain.id })).toMatchObject({ onHand: 17_000, photoUrl: 'data:image/webp;base64,AAAA' });
  await again.database.reset();
  expect((await again.call('items.find', { q: 'chain-11' }))[0].onHand).toBe(18_000);
  expect((await again.call('workspace.settings', {})).workspace.id).toBe(tryWorkspaceId);
  expect(network).not.toHaveBeenCalled();
});

test('account actions explain that they need an account', async () => {
  const { database } = await start();
  for (const [name, method] of methods) {
    if (method.accountOnly) await expect(database.call(name, {}), name).rejects.toMatchObject({ code: 'try_mode' });
  }
  expect(network).not.toHaveBeenCalled();
});
