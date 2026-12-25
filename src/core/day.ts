/**
 * Calendar days. A day is text like "2026-12-25", never a moment, so it can't
 * slide when clocks change or when someone looks from another time zone. The
 * workspace's time zone decides which day a moment belongs to.
 */
const DAY = 86_400_000;
const MINUTE = 60_000;

const clocks = new Map<string, Intl.DateTimeFormat>();

/** The wall clock in a time zone, written as if it were UTC. */
function wallClock(at: number, timeZone: string): number {
  let clock = clocks.get(timeZone);
  if (!clock) {
    clock = new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric'
    });
    clocks.set(timeZone, clock);
  }
  const part = Object.fromEntries(clock.formatToParts(at).map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute, part.second);
}

const offsetAt = (at: number, timeZone: string) => wallClock(at, timeZone) - Math.floor(at / 1000) * 1000;
const toText = (utc: number) => new Date(utc).toISOString().slice(0, 10);

export function isTimeZone(value: string): boolean {
  try {
    return Boolean(value && new Intl.DateTimeFormat('en-US', { timeZone: value }));
  } catch {
    return false;
  }
}

/** Sent when signing up, so the first workspace starts in the right time zone. */
export const timeZoneHeader = 'x-time-zone';

/** The time zone this browser is set to. */
export const localTimeZone = () => new Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

export const isDay = (value: string) => /^\d{4}-\d\d-\d\d$/.test(value) && !Number.isNaN(Date.parse(value)) && toText(Date.parse(value)) === value;

export const dayOf = (at: number, timeZone: string) => toText(wallClock(at, timeZone));

export const addDays = (day: string, count: number) => toText(Date.parse(day) + count * DAY);

export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

/** The first moment of a day. Some places skip midnight when clocks change; there it's the first minute that exists. */
export function startOfDay(day: string, timeZone: string): number {
  const wall = Date.parse(day);
  const before = wall - offsetAt(wall - DAY, timeZone);
  const after = wall - offsetAt(wall + DAY, timeZone);
  return [before, after].find((at) => wallClock(at, timeZone) === wall) ?? before;
}

/** A moment as ISO 8601 with the time zone's own offset, for exports. */
export function isoIn(at: number, timeZone: string): string {
  const offset = Math.round(offsetAt(at, timeZone) / MINUTE);
  const two = (value: number) => String(Math.floor(value)).padStart(2, '0');
  const wall = new Date(wallClock(at, timeZone)).toISOString().slice(0, 19);
  return `${wall}${offset < 0 ? '-' : '+'}${two(Math.abs(offset) / 60)}:${two(Math.abs(offset) % 60)}`;
}

/** The one rule for late orders: late from the day after the expected day, counted in calendar days. 0 is on time. */
export function daysLate(order: { status: string; expectedOn: string | null }, today: string): number {
  if (!order.expectedOn || (order.status !== 'sent' && order.status !== 'partly')) return 0;
  return Math.max(0, daysBetween(order.expectedOn, today));
}
