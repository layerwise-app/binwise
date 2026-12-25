import { reorder } from '~/config';
import { addDays, dayOf, startOfDay } from '~/core/day';
import { inStoreBarcode } from '~/core/barcode';
import type { Row, Statement } from '~/core/db';
import { insertRows } from '~/core/db';
import { decimalsOf, ONE } from '~/core/qty';
import { searchText } from '~/core/services/items';
import type { MovementType } from '~/core/services/stock';
import { endsAt, endsLow, families, locations, photos, shop, suppliers } from './pedal-and-post';

const MINUTE = 60_000;

/** A small seeded generator, so the sample is the same for everyone. */
function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Item = {
  id: string; sku: string; unit: string; home: string; reserve: string | null; supplier: string; lead: number;
  min: number; perDay: number; pack: number; cost: number; onHand: number; incoming: number; lowNotifiedAt: number | null;
};

export type Sample = Record<string, Row[]>;

/** Builds every table's rows, on the workspace's calendar. `prefix` keeps IDs unique between workspaces. */
export function buildSample(workspaceId: string, prefix: string, now: number, timeZone: string): Sample {
  const random = randomFrom(20260412);
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
  /** The calendar day some days ago, and the moment it started. */
  const today = dayOf(now, timeZone);
  const dayAgo = (ago: number) => addDays(today, -ago);
  const startOf = (date: string) => startOfDay(date, timeZone);
  const ws = { workspace_id: workspaceId };

  const supplierIds = Object.fromEntries(Object.keys(suppliers).map((key) => [key, `${prefix}s-${key}`]));
  const supplierRows = Object.entries(suppliers).map(([key, s]) => ({
    id: supplierIds[key], ...ws, name: s.name, email: s.email, phone: s.phone, lead_days: s.leadDays, note: s.note
  }));
  const binIds: Record<string, string> = {};
  const locationRows: Row[] = [];
  const binRows: Row[] = [];
  locations.forEach((location, index) => {
    const id = `${prefix}l${index + 1}`;
    locationRows.push({ id, ...ws, name: location.name, plan_width: location.planWidth, plan_height: location.planHeight, fixtures: JSON.stringify(location.fixtures), position: index });
    for (const [code, name, x, y, width, height] of location.bins) {
      binIds[code] = `${prefix}b-${code.toLowerCase()}`;
      binRows.push({ id: binIds[code], ...ws, location_id: id, code, name, x, y, width, height });
    }
  });

  const reserves: Record<string, string> = { Tubes: 'M1', Tires: 'M2', Chains: 'M3', Drivetrain: 'M3', Brakes: 'M4', Cables: 'M4', Tools: 'M4', Pedals: 'M3' };
  const items: Item[] = [];
  const itemRows: Row[] = [];
  const start = startOf(dayAgo(reorder.historyDays));
  let number = 0;
  for (const family of families) {
    for (const [sku, name, bin, cost, min, perWeek, pack = 1, unit = 'pcs', drawing = family.drawing] of family.items) {
      number++;
      const item: Item = {
        id: `${prefix}i${number}`, sku, unit, home: binIds[bin], supplier: family.supplier, lead: suppliers[family.supplier].leadDays,
        reserve: perWeek >= 3 && reserves[family.category] ? binIds[reserves[family.category]] : null,
        min: min * ONE, perDay: (perWeek * ONE) / 6, pack: pack * ONE, cost: Math.round(cost * 100), onHand: 0, incoming: 0, lowNotifiedAt: null
      };
      items.push(item);
      const barcode = inStoreBarcode(4100 + number * 7);
      itemRows.push({
        id: item.id, ...ws, sku, name, category: family.category, drawing, unit, barcode, cost: item.cost, min_qty: item.min, pack_qty: item.pack,
        supplier_id: supplierIds[family.supplier], home_bin_id: item.home, photo_key: photos[sku] ? `sample:${photos[sku]}` : null, on_hand: 0, low_notified_at: null,
        search: searchText({ sku, name, barcode, category: family.category }), created_at: start
      });
    }
  }
  const bySku = Object.fromEntries(items.map((item) => [item.sku, item]));

  const levels = new Map<string, number>();
  const at = (item: Item, bin: string) => levels.get(`${item.id} ${bin}`) ?? 0;
  const movements: Row[] = [];
  const lastMove = new Map<string, number>();
  let request = 0;
  type Extra = { who?: string; note?: string; reason?: string; reverses?: string; orderLine?: string; count?: string; other?: string; sameRequest?: boolean };
  const move = (type: MovementType, item: Item, bin: string, delta: number, time: number, extra: Extra = {}): string => {
    if (!extra.sameRequest) request++;
    // An item's clock never runs backwards, so its history still adds up in time order.
    const when = Math.max(Math.round(time), lastMove.get(item.id) ?? 0);
    lastMove.set(item.id, when);
    const before = at(item, bin);
    if (before + delta < 0) throw new Error(`Sample data takes too many ${item.sku}.`);
    levels.set(`${item.id} ${bin}`, before + delta);
    item.onHand += delta;
    const id = `${prefix}m${movements.length + 1}`;
    movements.push({
      id, ...ws, request_id: `${prefix}r${request}`, line: extra.sameRequest ? 1 : 0, type, item_id: item.id, bin_id: bin, other_bin_id: extra.other ?? null,
      delta, before, after: before + delta, reason: extra.reason ?? null, note: extra.note ?? null, user_id: null, user_name: extra.who ?? pick(shop.people),
      created_at: when, reverses_id: extra.reverses ?? null, order_line_id: extra.orderLine ?? null, count_id: extra.count ?? null
    });
    return id;
  };
  const transfer = (item: Item, from: string, to: string, qty: number, time: number, extra: Extra = {}) => {
    const who = extra.who ?? pick(shop.people);
    const out = move('transfer', item, from, -qty, time, { ...extra, who, other: to });
    const into = move('transfer', item, to, qty, time, { ...extra, who, other: from, sameRequest: true });
    return [out, into];
  };
  /** Takes from the home bin, topping it up from the reserve first when needed. */
  const take = (item: Item, qty: number, time: number, extra: Extra = {}) => {
    const short = qty - at(item, item.home);
    if (short > 0 && item.reserve && at(item, item.reserve) >= short) {
      transfer(item, item.reserve, item.home, Math.min(at(item, item.reserve), Math.max(short, item.pack)), time - 4 * MINUTE);
    }
    return at(item, item.home) >= qty ? move('take', item, item.home, -qty, time, extra) : null;
  };
  /** Rounds to whole units, or to quarter units for lengths and volumes. */
  const round = (qty: number, item: Item) => {
    const step = decimalsOf(item.unit) ? 250 : ONE;
    return Math.max(step, Math.round(qty / step) * step);
  };

  const orderRows: Row[] = [];
  const lineRows: Row[] = [];
  type Open = { row: Row; arrives: string; lines: { row: Row; item: Item }[] };
  let open: Open[] = [];
  const order = (supplier: string, wanted: { item: Item; qty: number }[], date: string, status: string): Open => {
    const id = `${prefix}o${orderRows.length + 1}`;
    const lead = suppliers[supplier as keyof typeof suppliers].leadDays;
    const sentAt = startOf(date) + (9 * 60 + 40) * MINUTE;
    const row: Row = {
      id, ...ws, number: orderRows.length + 1, supplier_id: supplierIds[supplier], status, note: '', created_by: shop.people[0], created_at: sentAt - 25 * MINUTE,
      sent_at: status === 'draft' ? null : sentAt, expected_on: status === 'draft' ? null : addDays(date, lead), received_at: null
    };
    orderRows.push(row);
    const lines = wanted.map(({ item, qty }) => {
      const line: Row = { id: `${prefix}ol${lineRows.length + 1}`, ...ws, order_id: id, item_id: item.id, qty, received: 0, cost: item.cost };
      lineRows.push(line);
      if (status !== 'draft') item.incoming += qty;
      return { row: line, item };
    });
    return { row, arrives: addDays(date, lead + Math.floor(random() * 3) - 1), lines };
  };
  const arrive = (entry: Open['lines'][number], time: number) => {
    const { item, row } = entry;
    move('receive', item, item.reserve ?? item.home, row.qty as number, time, { orderLine: row.id as string, who: pick(shop.people.slice(1)) });
    row.received = row.qty;
    item.incoming -= row.qty as number;
  };

  // Opening stock, then one trading day after another.
  items.forEach((item, index) => {
    const qty = Math.ceil((item.min * 1.5 + item.perDay * (item.lead + 6)) / ONE) * ONE;
    move('adjust', item, item.reserve ?? item.home, qty, start + (8 * 60 + index / 4) * MINUTE, { reason: 'Opening stock', who: shop.people[0] });
  });

  const countRows: Row[] = [];
  const countLines: Row[] = [];
  const count = (codes: string[], day: number, status: 'posted' | 'review', wrong: Record<string, number>) => {
    const id = `${prefix}c${countRows.length + 1}`;
    const posted = day + (17 * 60 + 35) * MINUTE;
    countRows.push({ id, ...ws, number: countRows.length + 1, name: codes.join(', '), status, created_by: shop.people[0], created_at: day + 16 * 60 * MINUTE, posted_at: status === 'posted' ? posted : null });
    const bins = codes.map((code) => binIds[code]);
    items.forEach((item, i) => {
      for (const bin of bins) {
        if (item.home !== bin && at(item, bin) === 0) continue;
        const expected = at(item, bin);
        const counted = Math.max(0, expected + (wrong[item.sku] ?? 0) * ONE);
        countLines.push({ id: `${prefix}cl${countLines.length + 1}`, ...ws, count_id: id, item_id: item.id, bin_id: bin, expected, counted, counted_by: shop.people[2], counted_at: day + (16 * 60 + 10 + (i % 60)) * MINUTE });
        if (status === 'posted' && counted !== expected) {
          move('count', item, bin, counted - expected, posted, { reason: `Count ${countRows.length}`, count: id, who: shop.people[0] });
        }
      }
    });
  };

  const quiet = new Set([...Object.keys(endsLow)]);
  for (let ago = reorder.historyDays - 1; ago >= 1; ago--) {
    const date = dayAgo(ago);
    const day = startOf(date);
    const weekday = new Date(date).getUTCDay();
    if (weekday === 0) continue;

    for (const entry of open.filter((entry) => entry.arrives <= date)) {
      const time = day + (10 * 60 + random() * 80) * MINUTE;
      entry.lines.forEach((line, i) => arrive(line, time + i * 1.5 * MINUTE));
      Object.assign(entry.row, { status: 'received', received_at: Math.round(time + entry.lines.length * 1.5 * MINUTE) });
    }
    open = open.filter((entry) => entry.arrives > date);

    const sales: { item: Item; qty: number; time: number }[] = [];
    for (const item of items) {
      const typical = Math.max(ONE, item.perDay >= 1500 ? item.perDay * 0.8 : ONE);
      if (random() < Math.min(0.92, item.perDay / typical)) {
        sales.push({ item, qty: round(typical * (0.6 + random() * 0.8), item), time: day + (9 * 60 + random() * 530) * MINUTE });
      }
    }
    sales.sort((a, b) => a.time - b.time);
    for (const sale of sales) take(sale.item, Math.min(sale.qty, sale.item.onHand), sale.time);

    // A few honest mistakes, each corrected by a reversing movement.
    const mistake = (sku: string, wrong: number, right: number, note: string) => {
      const item = bySku[sku];
      const time = day + (11 * 60 + 12) * MINUTE + 8 * 60 * MINUTE;
      const who = shop.people[3];
      const id = take(item, Math.min(wrong * ONE, item.onHand), time, { who });
      if (!id) return;
      const made = movements.at(-1)!;
      move('take', item, item.home, -(made.delta as number), time + 6 * MINUTE, { who, reverses: id, reason: 'Correction', note });
      move('take', item, item.home, -right * ONE, time + 7 * MINUTE, { who });
    };
    if (ago === 71) mistake('TUBE-700', 30, 3, 'Typed 30 instead of 3');
    if (ago === 44) mistake('CABLE-BR', 20, 2, 'Typed 20 instead of 2');
    if (ago === 12) mistake('CHAIN-11', 14, 4, 'Typed 14 instead of 4');
    if (ago === 27) {
      const item = bySku['TIRE-700-35'];
      const qty = Math.min(3 * ONE, at(item, item.reserve!));
      if (qty > 0) {
        const time = day + 15 * 60 * MINUTE;
        const [out, into] = transfer(item, item.reserve!, binIds.B3, qty, time, { who: shop.people[1] });
        const back = { who: shop.people[1], reason: 'Correction', note: 'Wrong shelf' };
        move('transfer', item, binIds.B3, -qty, time + 9 * MINUTE, { ...back, reverses: into, other: item.reserve! });
        move('transfer', item, item.reserve!, qty, time + 9 * MINUTE, { ...back, reverses: out, other: binIds.B3, sameRequest: true });
      }
    }
    if (ago === 58) count(['A1', 'A2'], day, 'posted', { 'TUBE-700-S': -1, 'CHAIN-9': -1, 'LINK-8': 2 });
    if (ago === 23) count(['W1'], day, 'posted', { 'BOLT-M5-10': -6, 'BOLT-M6-20': 3, 'WASHER-M5': -12 });
    if (ago === 36) {
      const item = bySku['BOTTLE-600'];
      if (item.onHand >= ONE) move('adjust', item, item.home, -ONE, day + 14 * 60 * MINUTE, { reason: 'Cracked in the box', who: shop.people[2] });
    }

    // Mondays and Thursdays: reorder what won't last until the next delivery.
    if (weekday === 1 || weekday === 4) {
      for (const supplier of Object.keys(suppliers)) {
        const wanted = items
          .filter((item) => item.supplier === supplier && !(quiet.has(item.sku) && ago < 34))
          .filter((item) => item.onHand + item.incoming < item.min + item.perDay * (item.lead + 5))
          .map((item) => ({ item, qty: Math.ceil((item.min * 0.7 + item.perDay * 16) / item.pack) * item.pack }));
        if (wanted.length >= 3 || wanted.some(({ item }) => item.onHand < item.min)) open.push(order(supplier, wanted, date, 'sent'));
      }
    }
  }

  // Yesterday evening: land on the closing stock the data file asks for.
  const yesterday = startOf(dayAgo(1));
  const evening = yesterday + 18 * 60 * MINUTE;
  items.forEach((item, index) => {
    const time = evening + (index % 70) * 0.4 * MINUTE;
    const fixed = endsLow[item.sku] ?? endsAt[item.sku];
    const target = fixed === undefined ? Math.max(item.onHand, item.min + ONE) : fixed * ONE;
    if (item.onHand > target) {
      if (item.reserve && at(item, item.reserve) > 0) transfer(item, item.reserve, item.home, at(item, item.reserve), time - 5 * MINUTE);
      move('take', item, item.home, target - item.onHand, time, { note: 'Mail-order batch' });
    } else if (item.onHand < target) {
      move('receive', item, item.home, Math.ceil((target - item.onHand) / ONE) * ONE, time, { note: 'Collected from the supplier' });
    }
    // Keep some of the pinned items in reserve, so moves between shelves make sense.
    if (endsAt[item.sku] && item.reserve) transfer(item, item.home, item.reserve, Math.floor((target / ONE) * 0.3) * ONE, time + MINUTE);
  });

  // Orders waiting for something: one late, one late and half here, one on its way, one draft.
  const wantedFor = (skus: string[]) => skus.map((sku) => {
    const item = bySku[sku];
    return { item, qty: Math.ceil((item.min + item.perDay * 20) / item.pack) * item.pack };
  });
  order('fennel', wantedFor(['LEVER-TIRE', 'CO2-16', 'LUBE-DRY']), dayAgo(16), 'sent');
  const partly = order('halden', wantedFor(['CHAIN-12', 'CASS-11-32', 'LINK-12']), dayAgo(10), 'partly');
  arrive(partly.lines[2], yesterday + (18 * 60 + 50) * MINUTE);
  order('marlowe', wantedFor(['BIKE-CITY-M', 'SPOKE-292']), dayAgo(6), 'sent');
  order('copperline', wantedFor(['MAILER-M']), dayAgo(1), 'draft');

  count(['C1', 'C2'], yesterday, 'review', { 'PAD-V': -2, 'ROTOR-180': 1, 'PAD-CANTI': -1 });

  // This morning, however early it is where you are.
  const morning: [minutes: number, sku: string, qty: number, note?: string][] = [
    [184, 'BOX-M', 6], [171, 'MAILER-S', 9], [148, 'BELL-MINI', 1], [122, 'HOUSING-B', 1.75, 'Repair 2214'], [96, 'CABLE-BR', 2, 'Repair 2214'],
    [71, 'BOTTLE-750', 2], [53, 'TUBE-275', 2], [38, 'MULTI-12', 1], [21, 'TAPE-BLK', 1, 'Repair 2217'], [9, 'BATT-2032', 3]
  ];
  for (const [minutes, sku, qty, note] of morning) {
    const item = bySku[sku];
    if (item.onHand - qty * ONE >= item.min) take(item, qty * ONE, now - minutes * MINUTE, { note });
  }

  // The history reads newest first, so rows go in by time. The sort keeps each item's order.
  movements.sort((a, b) => (a.created_at as number) - (b.created_at as number));

  items.forEach((item, index) => {
    itemRows[index].on_hand = item.onHand;
    if (item.onHand < item.min) itemRows[index].low_notified_at = now;
  });
  const levelRows = [...levels].map(([key, qty]) => {
    const [item_id, bin_id] = key.split(' ');
    return { item_id, bin_id, ...ws, qty };
  });

  return {
    location: locationRows, bin: binRows, supplier: supplierRows, item: itemRows, level: levelRows, purchase_order: orderRows, order_line: lineRows,
    stock_count: countRows, count_line: countLines, movement: movements,
    saved_filter: [
      { id: `${prefix}f1`, ...ws, name: 'Needs action', query: JSON.stringify({ status: 'action', sort: 'onHand' }), created_at: now },
      { id: `${prefix}f2`, ...ws, name: 'Most valuable', query: JSON.stringify({ sort: 'value', dir: 'desc' }), created_at: now }
    ]
  };
}

export function sampleStatements(sample: Sample): Statement[] {
  return Object.entries(sample).flatMap(([table, rows]) => insertRows(table, rows));
}
