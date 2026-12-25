import { dayOf, daysBetween } from '~/core/day';
import { formatAmount } from '~/core/qty';
import type { MovementRow } from '~/core/services/stock';

// Calendar days are written from their UTC midnight, so they never shift.
const monthDay = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const dayYear = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });

export type Dates = {
  /** "Dec 25", from a moment or from a calendar day. */
  day: (at: number | string) => string;
  /** "Yesterday, 6:13 PM" */
  when: (at: number) => string;
  /** Everything, for a tooltip. */
  full: (at: number) => string;
};

const made = new Map<string, Dates>();

export function datesIn(timeZone: string): Dates {
  const known = made.get(timeZone);
  if (known) return known;
  const time = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' });
  const long = new Intl.DateTimeFormat('en-US', { timeZone, dateStyle: 'medium', timeStyle: 'long' });
  const day = (at: number | string) => {
    const date = typeof at === 'string' ? at : dayOf(at, timeZone);
    return (Math.abs(daysBetween(date, dayOf(Date.now(), timeZone))) > 300 ? dayYear : monthDay).format(Date.parse(date));
  };
  const when = (at: number) => {
    const minutes = Math.round((Date.now() - at) / 60_000);
    if (minutes < 1) return 'Just now';
    if (minutes < 60) return `${minutes} min ago`;
    const ago = daysBetween(dayOf(at, timeZone), dayOf(Date.now(), timeZone));
    return ago === 0 ? time.format(at) : `${ago === 1 ? 'Yesterday' : day(at)}, ${time.format(at)}`;
  };
  const dates = { day, when, full: (at: number) => long.format(at) };
  made.set(timeZone, dates);
  return dates;
}

export const plural = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;

/** "Took 4 pcs from A2", in the words people use. */
export function describeMovement(movement: Pick<MovementRow, 'type' | 'delta' | 'unit' | 'bin' | 'otherBin' | 'reversesId' | 'after'>): string {
  const qty = formatAmount(Math.abs(movement.delta), movement.unit);
  if (movement.reversesId) {
    return movement.type === 'transfer'
      ? `Put ${qty} back in ${movement.delta > 0 ? movement.bin : movement.otherBin}`
      : `Corrected ${movement.delta > 0 ? '+' : '\u2212'}${qty} in ${movement.bin}`;
  }
  switch (movement.type) {
    case 'take': return `Took ${qty} from ${movement.bin}`;
    case 'receive': return `Received ${qty} into ${movement.bin}`;
    case 'transfer': return movement.delta < 0 ? `Moved ${qty} from ${movement.bin} to ${movement.otherBin}` : `Moved ${qty} into ${movement.bin} from ${movement.otherBin}`;
    case 'adjust': return `Set ${movement.bin} to ${formatAmount(movement.after, movement.unit)}`;
    case 'count': return `Counted ${formatAmount(movement.after, movement.unit)} in ${movement.bin}`;
  }
}

export function download(name: string, content: string): void {
  const url = URL.createObjectURL(new Blob(['\uFEFF', content], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export type Step = { movement: MovementRow; delta: number };

/**
 * A move between bins is two movements that cancel out for the whole item, so
 * lists about all bins show it once, with no change to the total.
 */
export function mergeMoves(movements: MovementRow[]): Step[] {
  const steps: Step[] = [];
  const open = new Map<string, Step>();
  for (const movement of movements) {
    const half = movement.type === 'transfer' ? open.get(movement.requestId) : undefined;
    if (half) {
      if (movement.delta < 0) half.movement = movement;
      half.delta += movement.delta;
      open.delete(movement.requestId);
      continue;
    }
    const step = { movement, delta: movement.delta };
    steps.push(step);
    if (movement.type === 'transfer') open.set(movement.requestId, step);
  }
  return steps;
}
