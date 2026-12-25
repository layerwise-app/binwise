import { describe, expect, test } from 'vitest';
import { isRepeatable } from '~/client/repeatable';
import { acceptInvitation, findMembership, viewInvitation } from '~/core/accounts';
import { methods } from '~/core/api';
import { runMethod } from '~/core/context';
import { setPhoto } from '~/core/services/items';
import { addUser, req, setup, stocked } from './db';

const tokenOf = (text: string) => /\/invite\/(\w+)/.exec(text)![1];

describe('roles', () => {
  test('staff are blocked from every manager and owner action', async () => {
    const { db, workspace, as } = setup();
    const ws = await workspace(addUser(db, 'maren'));
    const staff = as(addUser(db, 'sam'), ws.id, 'staff').ctx;
    const guarded = [...methods].filter(([, method]) => method.role !== 'staff');
    expect(guarded.length).toBeGreaterThan(25);
    for (const [name, method] of guarded) {
      await expect(runMethod(staff, method, {}), name).rejects.toMatchObject({ code: 'forbidden' });
    }
    expect([...methods].filter(([, m]) => m.role === 'staff').map(([name]) => name).sort()).toEqual([
      'counts.addLine', 'counts.enter', 'counts.finish', 'counts.get', 'counts.list', 'items.find', 'items.get', 'items.ids', 'items.list',
      'orders.get', 'orders.list', 'orders.receive', 'orders.reorder', 'places.bin', 'places.locate', 'places.plan', 'stock.explain', 'stock.recent', 'stock.record', 'stock.reverse',
      'suppliers.list', 'workspace.filters', 'workspace.leave', 'workspace.notifyMe', 'workspace.overview', 'workspace.settings'
    ]);
  });

  test('managers are blocked from owner actions', async () => {
    const { db, workspace, as } = setup();
    const ws = await workspace(addUser(db, 'maren'));
    const manager = as(addUser(db, 'idris'), ws.id, 'manager').ctx;
    for (const [name, method] of [...methods].filter(([, m]) => m.role === 'owner')) {
      await expect(runMethod(manager, method, {}), name).rejects.toMatchObject({ code: 'forbidden' });
    }
  });

  test('staff correct their own movements, not someone else\u2019s', async () => {
    const { db, workspace, as } = setup();
    const ws = await workspace(addUser(db, 'maren'));
    const { a1, chain } = await stocked(ws.call);
    const staff = as(addUser(db, 'sam'), ws.id, 'staff');
    const theirs = await ws.call('stock.record', { type: 'receive', requestId: req(), itemId: chain, binId: a1, qty: 5000 });
    const own = await staff('stock.record', { type: 'take', requestId: req(), itemId: chain, binId: a1, qty: 1000 });
    await expect(staff('stock.reverse', { requestId: req(), movementId: theirs.movements[0].id })).rejects.toMatchObject({ code: 'forbidden' });
    await staff('stock.reverse', { requestId: req(), movementId: own.movements[0].id });
  });

  test('a workspace keeps an owner', async () => {
    const { db, workspace, as } = setup();
    const maren = addUser(db, 'maren');
    const idris = addUser(db, 'idris');
    const ws = await workspace(maren);
    db.raw.prepare(`INSERT INTO membership VALUES (?, ?, 'manager', 0, 0)`).run(ws.id, idris.id);
    await expect(ws.call('workspace.leave', {})).rejects.toThrow('needs an owner');
    await expect(ws.call('workspace.setRole', { userId: maren.id, role: 'staff' })).rejects.toThrow('needs an owner');
    await expect(ws.call('workspace.removeMember', { userId: maren.id })).rejects.toThrow('needs an owner');
    await ws.call('workspace.setRole', { userId: idris.id, role: 'owner' });
    const both = await Promise.allSettled([ws.call('workspace.leave', {}), as(idris, ws.id, 'owner')('workspace.leave', {})]);
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  });
});

test('the browser only repeats requests that are safe to repeat', () => {
  for (const [name, method] of methods) expect(isRepeatable(name), name).toBe(method.repeatable);
});

describe('separate workspaces', () => {
  test('membership is looked up per workspace', async () => {
    const { db, workspace } = setup();
    const maren = addUser(db, 'maren');
    const other = addUser(db, 'other');
    const ws = await workspace(maren);
    await workspace(other);
    expect(await findMembership(db, maren.id, ws.id)).toMatchObject({ role: 'owner' });
    await expect(findMembership(db, other.id, ws.id)).rejects.toMatchObject({ code: 'not_found' });
  });

  test('another workspace\u2019s items, bins, orders, counts, files and invitations are out of reach', async () => {
    const { db, removed, workspace } = setup();
    const mine = await workspace(addUser(db, 'maren'));
    const intruder = await workspace(addUser(db, 'other'));
    const ours = await stocked(mine.call);
    const theirs = await stocked(intruder.call);
    await mine.call('stock.record', { type: 'receive', requestId: req(), itemId: ours.chain, binId: ours.a1, qty: 5000 });
    const { movements } = await mine.call('stock.recent', {});
    const supplier = await mine.call('suppliers.save', { name: 'Halden' });
    const order = await mine.call('orders.create', { supplierId: supplier.id, lines: [{ itemId: ours.chain, qty: 1000, cost: 1 }] });
    const count = await mine.call('counts.create', { binIds: [ours.a1] });
    await setPhoto(mine.call.ctx, ours.chain, 'workspaces/mine/photo.webp');
    await mine.call('workspace.invite', { email: 'new@example.com', role: 'staff' });
    const { invitations } = await mine.call('workspace.settings', {});

    const call = intruder.call;
    const blocked = [
      () => call('items.get', { id: ours.chain }),
      () => call('items.update', { id: ours.chain, sku: 'X', name: 'X' }),
      () => call('items.removePhoto', { id: ours.chain }),
      () => setPhoto(call.ctx, ours.chain, 'workspaces/theirs/x.webp'),
      () => call('items.create', { sku: 'NEW', name: 'New', homeBinId: ours.a1 }),
      () => call('items.create', { sku: 'NEW', name: 'New', supplierId: supplier.id }),
      () => call('items.archive', { ids: [ours.chain], archived: true }),
      () => call('stock.explain', { itemId: ours.chain }),
      () => call('stock.record', { type: 'take', requestId: req(), itemId: ours.chain, binId: ours.a1, qty: 1000 }),
      () => call('stock.record', { type: 'receive', requestId: req(), itemId: theirs.chain, binId: ours.a1, qty: 1000 }),
      () => call('stock.reverse', { requestId: req(), movementId: movements[0].id }),
      () => call('places.bin', { id: ours.a1 }),
      () => call('places.saveBin', { id: ours.a1, locationId: theirs.locationId, code: 'Z1', x: 0, y: 0, width: 1, height: 1 }),
      () => call('places.saveBin', { locationId: ours.locationId, code: 'Z1', x: 0, y: 0, width: 1, height: 1 }),
      () => call('places.removeBin', { id: ours.b3 }),
      () => call('places.removeLocation', { id: ours.locationId }),
      () => call('orders.get', { id: order.id }),
      () => call('orders.markSent', { id: order.id }),
      () => call('orders.removeDraft', { id: order.id }),
      () => call('orders.create', { supplierId: supplier.id, lines: [] }),
      () => call('suppliers.save', { id: supplier.id, name: 'Mine now' }),
      () => call('suppliers.remove', { id: supplier.id }),
      () => call('counts.get', { id: count.id }),
      () => call('counts.create', { binIds: [ours.a1] }),
      () => call('counts.remove', { id: count.id }),
      () => call('workspace.revokeInvitation', { id: invitations[0].id })
    ];
    for (const attempt of blocked) await expect(attempt(), attempt.toString()).rejects.toThrow();
    expect(removed).toEqual([]);

    await call('items.bulkUpdate', { ids: [ours.chain], set: { category: 'Taken' } });
    await call('places.arrange', { bins: [{ id: ours.a1, x: 9, y: 9, width: 1, height: 1 }] });
    expect(await mine.call('items.get', { id: ours.chain })).toMatchObject({ category: '', onHand: 5000, photoUrl: 'signed:workspaces/mine/photo.webp' });
    expect((await mine.call('places.plan', {})).bins.find((b) => b.id === ours.a1)).toMatchObject({ x: 0 });
    expect((await call('items.list', {})).rows.map((row) => row.id)).not.toContain(ours.chain);
    expect((await call('items.find', { q: 'chain-11' })).map((row) => row.id)).toEqual([theirs.chain]);
    expect((await call('workspace.settings', {})).invitations).toEqual([]);
  });

  test('deleting a workspace asks for its name and removes its records and files only', async () => {
    const { db, removed, workspace } = setup();
    const mine = await workspace(addUser(db, 'maren'), 'Pedal & Post');
    const other = await workspace(addUser(db, 'other'));
    await mine.call('workspace.loadSample', {});
    await stocked(other.call);
    await expect(mine.call('workspace.remove', { name: 'pedal' })).rejects.toThrow('Nothing was deleted');
    await mine.call('workspace.remove', { name: 'Pedal & Post' });
    expect(removed).toEqual([`workspaces/${mine.id}/`]);
    for (const table of ['item', 'movement', 'level', 'bin', 'location', 'purchase_order', 'order_line', 'stock_count', 'count_line', 'supplier', 'membership', 'invitation', 'saved_filter', 'email_day']) {
      expect(db.raw.prepare(`SELECT count(*) AS n FROM "${table}" WHERE workspace_id = ?`).get(mine.id)!.n, table).toBe(0);
    }
    expect((await other.call('items.list', {})).count).toBe(2);
  });
});

describe('invitations', () => {
  test('work once, for the invited address, for 7 days', async () => {
    const { db, mails, time, workspace } = setup();
    const ws = await workspace(addUser(db, 'maren'));
    const tove = addUser(db, 'tove');
    const sam = addUser(db, 'sam');
    await ws.call('workspace.invite', { email: ' Tove@Example.com ', role: 'staff' });
    expect(mails).toHaveLength(1);
    const token = tokenOf(mails[0].text);
    expect(await viewInvitation(db, token, time.now)).toMatchObject({ state: 'open', role: 'staff' });
    await expect(acceptInvitation(db, sam, token, time.now)).rejects.toMatchObject({ code: 'forbidden' });
    const results = await Promise.allSettled([acceptInvitation(db, tove, token, time.now), acceptInvitation(db, tove, token, time.now)]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await findMembership(db, tove.id, ws.id)).toMatchObject({ role: 'staff' });
    expect(await viewInvitation(db, token, time.now)).toEqual({ state: 'used' });
    await expect(ws.call('workspace.invite', { email: 'tove@example.com', role: 'manager' })).rejects.toThrow('already a member');

    await ws.call('workspace.invite', { email: 'sam@example.com', role: 'manager' });
    const late = tokenOf(mails[1].text);
    // Sent on June 1, so June 8 is the last day.
    time.now = Date.UTC(2026, 5, 9);
    expect(await viewInvitation(db, late, time.now)).toEqual({ state: 'expired' });
    await expect(acceptInvitation(db, sam, late, time.now)).rejects.toThrow('expired');
  });

  test('can be withdrawn, and a new one replaces the old', async () => {
    const { db, mails, time, workspace } = setup();
    const ws = await workspace(addUser(db, 'maren'));
    const sam = addUser(db, 'sam');
    await ws.call('workspace.invite', { email: sam.email, role: 'staff' });
    await ws.call('workspace.invite', { email: sam.email, role: 'manager' });
    await expect(acceptInvitation(db, sam, tokenOf(mails[0].text), time.now)).rejects.toMatchObject({ code: 'not_found' });
    const { invitations } = await ws.call('workspace.settings', {});
    await ws.call('workspace.revokeInvitation', { id: invitations[0].id });
    expect(await viewInvitation(db, tokenOf(mails[1].text), time.now)).toEqual({ state: 'missing' });
  });
});
