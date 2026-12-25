import { units, type Unit } from '~/config';

/**
 * Quantities are whole thousandths everywhere: 2.5 m is 2500 and 4 pcs is
 * 4000. Sums stay exact, and only these helpers turn them into text.
 */
export const ONE = 1000;
export const MAX_QTY = 1_000_000 * ONE;

export function decimalsOf(unit: string): number {
  return units[unit as Unit]?.decimals ?? 0;
}

/** Reads "4", "2.5" or "2,5". Returns null when it isn't a quantity. */
export function parseQty(text: string): number | null {
  const match = /^(\d{1,7})?(?:[.,](\d{1,3}))?$/.exec(text.trim());
  if (!match || (match[1] === undefined && match[2] === undefined)) return null;
  const value =
    Number(match[1] ?? 0) * ONE + Number((match[2] ?? '').padEnd(3, '0'));
  return value <= MAX_QTY ? value : null;
}

const grouping = new Intl.NumberFormat('en-US');

export function formatQty(value: number): string {
  const sign = value < 0 ? '\u2212' : '';
  const whole = Math.trunc(Math.abs(value) / ONE);
  const rest = Math.abs(value) % ONE;
  const decimals = rest
    ? `.${String(rest).padStart(3, '0').replace(/0+$/, '')}`
    : '';
  return `${sign}${grouping.format(whole)}${decimals}`;
}

/** The unit's name beside a number: "1 pc", "4 pcs". */
export function unitName(value: number, unit: string): string {
  const names = units[unit as Unit];
  return names ? (Math.abs(value) === ONE ? names.one : names.many) : unit;
}

/** "4 pcs" or "2.5 m". */
export function formatAmount(value: number, unit: string): string {
  return `${formatQty(value)} ${unitName(value, unit)}`;
}

export function formatDelta(value: number): string {
  return value > 0 ? `+${formatQty(value)}` : formatQty(value);
}

/** Plain digits for inputs, commands and CSV files. */
export function plainQty(value: number): string {
  return formatQty(value).replaceAll(',', '').replace('\u2212', '-');
}

/** Whether the unit allows this quantity: 0.5 m is fine, 0.5 pcs is not. */
export function fitsUnit(value: number, unit: string): boolean {
  return value % 10 ** (3 - decimalsOf(unit)) === 0;
}

export function formatMoney(cents: number, currency: string): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: Math.abs(cents) >= 1_000_000 ? 0 : 2
  }).format(cents / 100);
}

/** Reads "12", "12.5" or "12,50" as cents. */
export function parseMoney(text: string): number | null {
  const match = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(
    text.trim().replace(/^[$€£]\s*/, '')
  );
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}
