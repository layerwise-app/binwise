import initSqlJs from 'sql.js';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { datesIn } from '~/client/format';
import { openTry } from '~/client/try';
import { acceptInvitation, createWorkspace, findMembership, viewInvitation } from '~/core/accounts';
import type { Output } from '~/core/api';
import { addDays, dayOf, daysLate, isoIn, isTimeZone, startOfDay } from '~/core/day';
import { sampleStatements, buildSample } from '~/sample/simulate';
import { addUser, setup, stocked } from './db';

const HOUR = 3_600_000;
const hoursIn = (day: string, zone: string) => (startOfDay(addDays(day, 1), zone) - startOfDay(day, zone)) / HOUR;

afterEach(() => void vi.useRealTimers());

describe('calendar days', () => {
  test('days are 23 and 25 hours long when clocks change', () => {
    expect(hoursIn('2026-03-08', 'America/New_York')).toBe(23);
    expect(hoursIn('2026-11-01', 'America/New_York')).toBe(25);
    expect(hoursIn('2026-03-29', 'Europe/Berlin')).toBe(23);
    expect(hoursIn('2026-10-25', 'Europe/Berlin')).toBe(25);
    expect(hoursIn('2026-12-25', 'Asia/Shanghai')).toBe(24);
  });

  test('every day of a year starts in its own day, right after the one before', () => {
    // Santiago and Cairo change clocks at midnight, so one day a year has no 00:00.
    for (const zone of ['UTC', 'Asia/Shanghai', 'Asia/Kolkata', 'America/New_York', 'America/Santiago', 'Africa/Cairo', 'Australia/Lord_Howe', 'Pacific/Kiritimati']) {
      for (let day = '2026-01-01'; day < '2027-01-01'; day = addDays(day, 1)) {
        const start = startOfDay(day, zone);
        expect(dayOf(start, zone), `${zone} ${day}`).toBe(day);
        expect(dayOf(start - 1, zone), `${zone} ${day}`).toBe(addDays(day, -1));
      }
    }
  });

  test('exported times carry the workspace\u2019s offset', () => {
    const at = Date.UTC(2026, 11, 24, 16, 30);
    expect(isoIn(at, 'Asia/Shanghai')).toBe('2026-12-25T00:30:00+08:00');
    expect(isoIn(at, 'America/St_Johns')).toBe('2026-12-24T13:00:00-03:30');
    expect(Date.parse(isoIn(at, 'America/St_Johns'))).toBe(at);
  });

  test('"Yesterday" is the day before, also when that day was 25 hours long', () => {
    const zone = 'America/New_York';
    const { when: write, day } = datesIn(zone);
    // Some versions put a narrow space before AM.
    const when = (at: number) => write(at).replace('\u202f', ' ');
    vi.useFakeTimers({ now: startOfDay('2026-11-02', zone) + 9 * HOUR });
    expect(when(startOfDay('2026-11-02', zone))).toBe('12:00 AM');
    expect(when(startOfDay('2026-11-01', zone))).toBe('Yesterday, 12:00 AM');
    expect(when(startOfDay('2026-11-01', zone) - 1)).toBe('Oct 31, 11:59 PM');
    expect(day('2026-10-31')).toBe('Oct 31');
    // After the short day, the evening before it is two days ago.
    vi.setSystemTime(startOfDay('2026-03-09', zone) + 9 * HOUR);
    expect(when(startOfDay('2026-03-08', zone) - 1)).toBe('Mar 7, 11:59 PM');
    // The same moment is another day elsewhere.
    expect(datesIn('Asia/Shanghai').day(startOfDay('2026-03-08', zone) + 20 * HOUR)).toBe('Mar 9');
  });
});

/** An open order for each expected day, read the way each screen reads it. */
async function lateShop(zone: string, now: number, expected: string[]) {
  const { db, time, workspace } = setup(zone);
  time.now = now;
  const { id, call } = await workspace(addUser(db, 'maren'));
  const { chain } = await stocked(call);
  const supplier = await call('suppliers.save', { name: 'Halden' });
  const ids: string[] = [];
  for (const expectedOn of expected) {
    const order = await call('orders.create', { supplierId: supplier.id, lines: [{ itemId: chain, qty: 1000, cost: 100 }] });
    await call('orders.markSent', { id: order.id, expectedOn });
    ids.push(order.id);
  }
  const read = async () => {
    const { late } = await call('workspace.overview', {});
    const all = await call('orders.list', {});
    const open = await call('orders.list', { status: 'open' });
    return Promise.all(ids.map(async (order) => ({
      overview: late.find((row) => row.id === order)?.daysLate ?? 0,
      list: all.find((row) => row.id === order)!.daysLate,
      open: open.find((row) => row.id === order)?.daysLate,
      page: (await call('orders.get', { id: order })).daysLate
    })));
  };
  return { db, id, time, call, ids, supplier, chain, read };
}
const everywhere = (days: number) => ({ overview: days, list: days, open: days, page: days });

describe('late orders', () => {
  const days: [name: string, zone: string, today: string][] = [
    ['an ordinary day', 'Asia/Shanghai', '2026-12-25'],
    ['west of UTC', 'America/Los_Angeles', '2026-12-25'],
    ['the day clocks go forward', 'America/New_York', '2026-03-08'],
    ['the day after clocks go forward', 'America/New_York', '2026-03-09'],
    ['the day clocks go back', 'America/New_York', '2026-11-01'],
    ['the day after clocks go back', 'America/New_York', '2026-11-02'],
    ['a day without a midnight', 'America/Santiago', '2026-09-06']
  ];
  for (const [name, zone, today] of days) {
    test(`due yesterday, today and tomorrow, on ${name}`, async () => {
      const first = startOfDay(today, zone);
      const last = startOfDay(addDays(today, 1), zone) - 1;
      const shop = await lateShop(zone, first, [addDays(today, -4), addDays(today, -1), today, addDays(today, 1)]);
      for (const now of [first, first + 60_000, last - 60_000, last]) {
        shop.time.now = now;
        expect(await shop.read(), new Date(now).toISOString()).toEqual([4, 1, 0, 0].map(everywhere));
      }
      shop.time.now = last + 1;
      expect(await shop.read()).toEqual([5, 2, 1, 0].map(everywhere));
    });
  }

  test('drafts and received orders are never late', () => {
    for (const status of ['draft', 'received']) expect(daysLate({ status, expectedOn: '2026-01-01' }, '2026-12-25')).toBe(0);
    expect(daysLate({ status: 'sent', expectedOn: null }, '2026-12-25')).toBe(0);
    expect(daysLate({ status: 'partly', expectedOn: '2026-12-24' }, '2026-12-25')).toBe(1);
  });

  test('a new order is expected on a calendar day, across a clock change', async () => {
    const zone = 'America/New_York';
    // 23:30 on March 1, the week before clocks go forward: 7 × 24 hours later is already March 9.
    const { call, supplier, chain } = await lateShop(zone, startOfDay('2026-03-02', zone) - HOUR / 2, []);
    const order = await call('orders.create', { supplierId: supplier.id, lines: [{ itemId: chain, qty: 1000, cost: 100 }] });
    await call('orders.markSent', { id: order.id });
    expect((await call('orders.get', { id: order.id })).expectedOn).toBe('2026-03-08');
    await expect(call('orders.markSent', { id: order.id, expectedOn: '2026-02-30' })).rejects.toThrow('Choose a day');
  });

  test('changing the time zone moves today, never the expected day', async () => {
    const { db, id, call, ids } = await lateShop('UTC', Date.UTC(2026, 11, 25, 18), ['2026-12-25']);
    await call('workspace.rename', { name: 'Shop', currency: 'USD', timeZone: 'Asia/Shanghai' });
    expect(await findMembership(db, 'maren', id)).toMatchObject({ timeZone: 'Asia/Shanghai' });
    expect((await call('orders.get', { id: ids[0] })).expectedOn).toBe('2026-12-25');
    await expect(call('workspace.rename', { name: 'Shop', currency: 'USD', timeZone: 'Mars/Base' })).rejects.toThrow('time zone');
  });
});

describe('the sample shop', () => {
  test('on December 25, order 90 is 4 days late and order 91 is 1, at any hour and in any time zone', async () => {
    for (const zone of ['Asia/Shanghai', 'America/New_York', 'UTC']) {
      const { db, time, workspace } = setup(zone);
      time.now = startOfDay('2026-12-25', zone);
      const { id, call } = await workspace(addUser(db, 'maren'));
      await db.batch(sampleStatements(buildSample(id, '', time.now, zone)));
      for (const now of [time.now, time.now + 22.5 * HOUR, time.now + 24 * HOUR - 1]) {
        time.now = now;
        const { late } = await call('workspace.overview', {});
        expect(late.map((o) => [o.number, o.expectedOn, o.daysLate]), zone).toEqual([[90, '2026-12-21', 4], [91, '2026-12-24', 1]]);
      }
    }
  });

  test('try mode follows the browser\u2019s time zone', async () => {
    vi.useFakeTimers({ now: startOfDay('2026-12-25', 'Asia/Shanghai') + 60_000, toFake: ['Date'] });
    let file: Uint8Array | null = null;
    const start = async (zone: string) => openTry(await initSqlJs(), { load: async () => file, save: async (bytes) => { file = bytes; } }, zone);
    const late = async (zone: string) => ((await (await start(zone)).call('workspace.overview', {})) as Output<'workspace.overview'>).late.map((o) => o.daysLate);
    expect(await late('Asia/Shanghai')).toEqual([4, 1]);
    // Opened again from New York, where it's still December 24.
    expect(await late('America/New_York')).toEqual([3]);
  });
});

test('an invitation works through its whole last day', async () => {
  const zone = 'America/New_York';
  const { db, mails, time, workspace } = setup(zone);
  time.now = startOfDay('2026-10-28', zone) + 15 * HOUR;
  const ws = await workspace(addUser(db, 'maren'));
  const sam = addUser(db, 'sam');
  await ws.call('workspace.invite', { email: sam.email, role: 'staff' });
  const token = /\/invite\/(\w+)/.exec(mails[0].text)![1];
  const end = startOfDay('2026-11-05', zone);
  expect(await viewInvitation(db, token, end - 1)).toMatchObject({ state: 'open', lastDay: '2026-11-04' });
  expect(await viewInvitation(db, token, end)).toEqual({ state: 'expired' });
  await expect(acceptInvitation(db, sam, token, end)).rejects.toThrow('expired');
  await acceptInvitation(db, sam, token, end - 1);
});

test('a workspace keeps its creator\u2019s time zone, and falls back to UTC', async () => {
  const { db, time } = setup();
  const maren = addUser(db, 'maren');
  for (const [given, kept] of [['Europe/Berlin', 'Europe/Berlin'], ['nonsense', 'UTC'], [null, 'UTC']] as const) {
    expect(await findMembership(db, maren.id, await createWorkspace(db, maren, 'Shop', time.now, given))).toMatchObject({ timeZone: kept });
  }
  expect(isTimeZone('')).toBe(false);
});
