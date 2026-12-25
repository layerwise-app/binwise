import { units } from '~/config';
import { fitsUnit, parseMoney, parseQty } from './qty';

export const importFields = [
  { key: 'sku', label: 'SKU', required: true, names: ['sku', 'code', 'item code', 'item number', 'part number', 'part no', 'id'] },
  { key: 'name', label: 'Name', required: true, names: ['name', 'item', 'item name', 'title', 'description', 'product'] },
  { key: 'category', label: 'Category', required: false, names: ['category', 'group', 'type'] },
  { key: 'unit', label: 'Unit', required: false, names: ['unit', 'uom', 'units'] },
  { key: 'barcode', label: 'Barcode', required: false, names: ['barcode', 'ean', 'upc', 'gtin'] },
  { key: 'cost', label: 'Unit cost', required: false, names: ['cost', 'unit cost', 'price', 'purchase price'] },
  { key: 'min', label: 'Minimum', required: false, names: ['minimum', 'min', 'min level', 'minimum level', 'reorder point'] },
  { key: 'supplier', label: 'Supplier', required: false, names: ['supplier', 'vendor'] },
  { key: 'bin', label: 'Bin', required: false, names: ['bin', 'shelf', 'location', 'bin code'] },
  { key: 'qty', label: 'Quantity', required: false, names: ['quantity', 'qty', 'stock', 'on hand', 'count'] }
] as const;

export type ImportField = (typeof importFields)[number]['key'];
/** Which CSV column feeds each field. */
export type ImportMapping = Partial<Record<ImportField, number>>;

export type ImportRow = {
  /** Line number in the file, counting the header as 1. */
  line: number;
  sku: string;
  name: string;
  category: string;
  unit: string;
  barcode: string | null;
  cost: number;
  min: number;
  supplier: string;
  bin: string;
  qty: number;
};

export type ImportError = { line: number; field: ImportField | 'file'; message: string };

export const binCodePattern = /^[A-Z0-9][A-Z0-9._-]{0,11}$/;

export function guessMapping(header: string[]): ImportMapping {
  const mapping: ImportMapping = {};
  const cleaned = header.map((cell) => cell.trim().toLowerCase().replace(/[_-]+/g, ' '));
  for (const field of importFields) {
    for (const name of field.names) {
      const column = cleaned.indexOf(name);
      if (column >= 0 && !Object.values(mapping).includes(column)) {
        mapping[field.key] = column;
        break;
      }
    }
  }
  return mapping;
}

/** Turns CSV cells into items, or into one message per thing to fix. */
export function readImport(
  rows: string[][],
  mapping: ImportMapping,
  existing: { skus: Set<string>; barcodes: Set<string> }
): { rows: ImportRow[]; errors: ImportError[] } {
  const good: ImportRow[] = [];
  const errors: ImportError[] = [];
  const skus = new Map<string, number>();
  const barcodes = new Map<string, number>();

  rows.forEach((cells, index) => {
    const line = index + 2;
    const before = errors.length;
    const fail = (field: ImportField, message: string) => errors.push({ line, field, message });
    const get = (field: ImportField) => {
      const column = mapping[field];
      return column === undefined ? '' : (cells[column] ?? '').trim();
    };

    const sku = get('sku');
    if (!sku) fail('sku', 'SKU is empty.');
    else if (sku.length > 40) fail('sku', 'SKU is longer than 40 characters.');
    else {
      const key = sku.toUpperCase();
      if (skus.has(key)) fail('sku', `SKU ${sku} is also on line ${skus.get(key)}.`);
      else skus.set(key, line);
      if (existing.skus.has(key)) fail('sku', `SKU ${sku} is already in this workspace.`);
    }
    const name = get('name');
    if (!name) fail('name', 'Name is empty.');
    else if (name.length > 120) fail('name', 'Name is longer than 120 characters.');

    const unitText = get('unit') || 'pcs';
    const unit = Object.keys(units).find((key) => key.toLowerCase() === unitText.toLowerCase() || units[key as keyof typeof units].label === unitText.toLowerCase());
    if (!unit) fail('unit', `Unit \u201c${unitText}\u201d isn\u2019t one of ${Object.keys(units).join(', ')}.`);

    const barcode = get('barcode') || null;
    if (barcode) {
      if (!/^[\x20-\x7e]{1,48}$/.test(barcode)) fail('barcode', 'Barcode has characters a label can\u2019t hold.');
      else if (barcodes.has(barcode)) fail('barcode', `Barcode ${barcode} is also on line ${barcodes.get(barcode)}.`);
      else if (existing.barcodes.has(barcode)) fail('barcode', `Barcode ${barcode} belongs to another item.`);
      barcodes.set(barcode, line);
    }

    const cost = get('cost') ? parseMoney(get('cost')) : 0;
    if (cost === null) fail('cost', `Unit cost \u201c${get('cost')}\u201d isn\u2019t an amount like 12.50.`);

    const amount = (field: 'min' | 'qty', label: string) => {
      const text = get(field);
      if (!text) return 0;
      const value = parseQty(text);
      if (value === null) {
        fail(field, `${label} \u201c${text}\u201d isn\u2019t a number of zero or more with up to 3 decimals.`);
        return 0;
      }
      if (unit && !fitsUnit(value, unit)) fail(field, `${label} ${text} has decimals, but ${unit} is counted whole.`);
      return value;
    };
    const min = amount('min', 'Minimum');
    const qty = amount('qty', 'Quantity');

    const bin = get('bin').toUpperCase();
    if (bin && !binCodePattern.test(bin)) fail('bin', `Bin \u201c${bin}\u201d must be 1 to 12 letters, digits, dots or dashes.`);
    if (qty > 0 && !bin) fail('bin', 'A quantity needs a bin to be in.');
    const category = get('category');
    if (category.length > 40) fail('category', 'Category is longer than 40 characters.');
    const supplier = get('supplier');
    if (supplier.length > 80) fail('supplier', 'Supplier is longer than 80 characters.');

    if (errors.length === before) {
      good.push({ line, sku, name, category, unit: unit!, barcode, cost: cost!, min, supplier, bin, qty });
    }
  });
  return { rows: good, errors };
}
