import { describe, expect, test } from 'vitest';
import { limits } from '~/config';
import { parseCsv, toCsv } from '~/core/csv';
import { guessMapping, readImport } from '~/core/import';
import { addUser, levelMismatches, req, setup, stocked } from './db';

const none = { skus: new Set<string>(), barcodes: new Set<string>() };

describe('reading CSV', () => {
  test('quotes, line endings, separators and a byte order mark', () => {
    expect(parseCsv('\uFEFFSKU,Name\r\nA,"Tube, ""long"""\r\n\r\nB,"two\nlines"')).toEqual([['SKU', 'Name'], ['A', 'Tube, "long"'], ['B', 'two\nlines']]);
    expect(parseCsv('SKU;Cost\nA;1,50\n')).toEqual([['SKU', 'Cost'], ['A', '1,50']]);
    expect(parseCsv('SKU\tName\nA\tTube')).toEqual([['SKU', 'Name'], ['A', 'Tube']]);
  });

  test('matches common column names', () => {
    expect(guessMapping(['Item Code', 'Description', 'On hand', 'min_level', 'Shelf'])).toEqual({ sku: 0, name: 1, qty: 2, min: 3, bin: 4 });
  });

  test('reports every problem with its row, and what to do', () => {
    const header = ['sku', 'name', 'unit', 'cost', 'min', 'bin', 'qty', 'barcode'];
    const { rows, errors } = readImport([
      ['A-1', 'Fine', 'm', '1.50', '2.5', 'a1', '10.125', '123'],
      ['', 'No SKU', '', '', '', '', '', ''],
      ['a-1', 'Same SKU', '', '', '', '', '', ''],
      ['A-2', '', 'crate', 'cheap', '-1', '', '3', '123'],
      ['A-3', 'Half a piece', 'pcs', '', '', 'A1', '0.5', ''],
      ['OLD', 'Exists', '', '', '', '', '', '']
    ], guessMapping(header), { skus: new Set(['OLD']), barcodes: new Set() });
    expect(rows).toEqual([{ line: 2, sku: 'A-1', name: 'Fine', category: '', unit: 'm', barcode: '123', cost: 150, min: 2500, supplier: '', bin: 'A1', qty: 10_125 }]);
    expect(errors.map((e) => `${e.line} ${e.field}`)).toEqual(['3 sku', '4 sku', '5 name', '5 unit', '5 barcode', '5 cost', '5 min', '5 bin', '6 qty', '7 sku']);
    expect(errors.find((e) => e.line === 4)!.message).toBe('SKU a-1 is also on line 2.');
  });
});

describe('importing', () => {
  const mapping = { sku: 0, name: 1, bin: 2, qty: 3, supplier: 4 };

  test('saves nothing while there are errors, unless they are left out', async () => {
    const { db, workspace } = setup();
    const { call } = await workspace(addUser(db, 'maren'));
    await stocked(call);
    const rows = [['NEW-1', 'One', 'A1', '4', 'Halden'], ['CHAIN-11', 'Taken', '', '', ''], ['NEW-2', 'Two', 'Z9', '6', 'halden']];
    await expect(call('items.import', { requestId: req(), rows, mapping })).rejects.toThrow('Nothing was imported');
    expect((await call('items.list', {})).count).toBe(2);
    expect(await call('items.import', { requestId: req(), rows, mapping, skipErrors: true })).toEqual({ imported: 2, skipped: 1, bins: 1, suppliers: 1 });
    expect((await call('items.list', { q: 'new' })).rows.map((r) => [r.sku, r.onHand, r.bins, r.supplier])).toEqual([['NEW-1', 4000, 'A1', 'Halden'], ['NEW-2', 6000, 'Z9', 'Halden']]);
    expect(levelMismatches(db)).toEqual([]);
  });

  test('gives every new bin its own place, on a bigger plan when needed', async () => {
    const { db, workspace } = setup();
    const { call } = await workspace(addUser(db, 'maren'));
    await stocked(call);
    const rows = Array.from({ length: 60 }, (_, i) => [`N-${i}`, `Item ${i}`, `S${i + 1}`, '1', '']);
    await call('items.import', { requestId: req(), rows, mapping });
    const { bins, locations } = await call('places.plan', {});
    const here = bins.filter((bin) => bin.locationId === bins.find((b) => b.code === 'S1')!.locationId);
    const plan = locations.find((location) => location.id === here[0].locationId)!;
    for (const a of here) {
      expect(a.x + a.width <= plan.planWidth && a.y + a.height <= plan.planHeight).toBe(true);
      for (const b of here) {
        const overlaps = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
        if (a.code.startsWith('S') && b !== a) expect(overlaps, `${a.code} ${b.code}`).toBe(false);
      }
    }
    const codes = bins.map((bin) => bin.code).filter((code) => code.startsWith('S'));
    expect(codes.slice(0, 3)).toEqual(['S1', 'S2', 'S3']);
  });

  test('takes 5,000 rows and refuses more', async () => {
    const { db, workspace } = setup();
    const { call } = await workspace(addUser(db, 'maren'));
    await stocked(call);
    const rows = Array.from({ length: limits.importRowsPerWorkspace }, (_, i) => [`BULK-${i}`, `Item ${i}`, 'A1', '1', '']);
    expect((await call('items.import', { requestId: req(), rows, mapping })).imported).toBe(5000);
    await expect(call('items.import', { requestId: req(), rows: [...rows, ['X', 'X', '', '', '']], mapping })).rejects.toThrow('5,000 rows');
    expect(levelMismatches(db)).toEqual([]);
  });
});

test('exports neutralize formulas and survive a round trip', () => {
  const text = toCsv([['=1+1', '+49 30', '-cmd', '@SUM(A1)', '\t=x', ' =y', 'plain, "quoted"', -4.5, null]]);
  const [cells] = parseCsv(text);
  expect(cells).toEqual(["'=1+1", "'+49 30", "'-cmd", "'@SUM(A1)", "'\t=x", "' =y", 'plain, "quoted"', '-4.5', '']);
  const { rows } = readImport([['A', cells[0]]], { sku: 0, name: 1 }, none);
  expect(rows[0].name).toBe("'=1+1");
});
