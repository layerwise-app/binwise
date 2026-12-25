import { formatAmount } from '~/core/qty';
import type { MovementRow } from '~/core/services/stock';

const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const dayYear = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export function formatDay(at: number): string {
  return (Math.abs(Date.now() - at) > 300 * 86_400_000 ? dayYear : day).format(at);
}

export function formatWhen(at: number): string {
  const minutes = Math.round((Date.now() - at) / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const midnight = new Date().setHours(0, 0, 0, 0);
  if (at >= midnight) return time.format(at);
  if (at >= midnight - 86_400_000) return `Yesterday, ${time.format(at)}`;
  return `${formatDay(at)}, ${time.format(at)}`;
}

export function daysFromNow(at: number): number {
  return Math.round((at - Date.now()) / 86_400_000);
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
