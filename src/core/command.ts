import { units } from '~/config';
import { fitsUnit, formatAmount, parseQty, plainQty } from './qty';

/**
 * The command box's grammar. `parseCommand` only reads the words; `planCommand`
 * matches them with real items and bins and says what Enter would do.
 *
 *   take 4 chain-11 [from A2] [note bent links]
 *   receive 20 tube-700 [to B1]
 *   move 2 pump [from A1] to B3
 *   set chain-11 to 7 [in B3] because miscounted
 */
export type Verb = 'take' | 'receive' | 'move' | 'set';

const words: Record<string, Verb> = {
  take: 'take', use: 'take', pick: 'take', sell: 'take', out: 'take', '-': 'take',
  receive: 'receive', add: 'receive', got: 'receive', in: 'receive', '+': 'receive',
  move: 'move', transfer: 'move', mv: 'move',
  set: 'set', adjust: 'set', fix: 'set'
};

export type ParsedCommand =
  | { kind: 'empty' }
  | { kind: 'search'; query: string }
  | {
      kind: 'action';
      verb: Verb;
      qty: number | null;
      item: string;
      from: string | null;
      to: string | null;
      note: string | null;
      /** What is missing or unclear, in words. Null when it reads fine. */
      problem: string | null;
      /** A corrected command to offer, when there is an obvious one. */
      suggestion: string | null;
    };

const quantity = /^x?(\d+(?:[.,]\d+)?|[.,]\d+)x?$/i;
const signed = /^[-\u2212]\d/;

function closestVerb(word: string): Verb | null {
  if (word.length < 3) return null;
  for (const verb of ['take', 'receive', 'move', 'set'] as const) {
    if (distance(word, verb) <= (verb.length > 5 ? 2 : 1)) return verb;
  }
  return null;
}

/** Edits between two short words, counting a swapped pair as one. */
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

export function parseCommand(input: string): ParsedCommand {
  let text = input.trim().replace(/\s+/g, ' ');
  if (!text) return { kind: 'empty' };

  // "+20 tube-700" and "-4 chain-11" are quick forms of receive and take.
  text = text.replace(/^([+-])\s*(?=\d)/, '$1 ');
  const space = text.indexOf(' ');
  const head = (space < 0 ? text : text.slice(0, space)).toLowerCase();
  let rest = space < 0 ? '' : text.slice(space + 1);
  const verb = Object.hasOwn(words, head) ? words[head] : undefined;

  if (!verb) {
    const near = closestVerb(head);
    const next = rest.split(' ')[0];
    if (near && (quantity.test(next) || (near !== 'set' && signed.test(next)))) {
      return {
        kind: 'action', verb: near, qty: null, item: '', from: null, to: null, note: null,
        problem: `\u201c${head}\u201d isn\u2019t an action. Did you mean \u201c${near}\u201d?`,
        suggestion: `${near} ${rest}`
      };
    }
    return { kind: 'search', query: text };
  }

  let note: string | null = null;
  const noted = /(?:^|\s)(?:because|note|reason):?(?:\s+(.*))?$/i.exec(rest);
  if (noted) {
    note = noted[1]?.trim() || null;
    rest = rest.slice(0, noted.index).trim();
  }

  let from: string | null = null;
  let to: string | null = null;
  let setTo: string | null = null;
  let dangling: string | null = null;
  const open = /(?:^|\s)(from|to|into|in|at)$/i.exec(rest);
  if (open) {
    dangling = open[1].toLowerCase();
    rest = rest.slice(0, open.index).trim();
  }
  for (;;) {
    const place = /\s(from|to|into|in|at)\s([\w.-]+(?:,\d+)?)$/i.exec(rest);
    if (!place) break;
    const word = place[1].toLowerCase();
    const value = place[2];
    if (verb === 'set' && word === 'to') {
      if (setTo !== null) break;
      setTo = value;
    } else {
      const goesFrom = word === 'from' || (word !== 'to' && word !== 'into' && verb !== 'receive' && verb !== 'move');
      if (goesFrom) {
        if (from) break;
        from = value.toUpperCase();
      } else {
        if (to) break;
        to = value.toUpperCase();
      }
    }
    rest = rest.slice(0, place.index).trim();
  }

  const action = (
    qty: number | null,
    item: string,
    problem: string | null,
    suggestion: string | null = null
  ): ParsedCommand => ({ kind: 'action', verb, qty, item, from, to, note, problem, suggestion });

  if (verb === 'set') {
    if (setTo === null) {
      const last = /\s=?\s?(\d+(?:[.,]\d+)?)$/.exec(rest);
      if (last && dangling !== 'to') {
        setTo = last[1];
        rest = rest.slice(0, last.index).trim();
      }
    }
    if (!rest) return action(null, '', 'Which item? Try \u201cset chain-11 to 7 because miscounted\u201d.');
    if (setTo === null) return action(null, rest, 'Set it to what? Add \u201cto 7\u201d.');
    const value = parseQty(setTo);
    if (value === null) return action(null, rest, `\u201c${setTo}\u201d isn\u2019t a quantity. Use up to 3 decimals.`);
    if (!note) return action(value, rest, 'Say why: add \u201cbecause \u2026\u201d and the reason.');
    return action(value, rest, null);
  }

  const parts = rest ? rest.split(' ') : [];
  const amount = parts[0] ?? '';
  const example = { take: 'take 4 chain-11', receive: 'receive 20 tube-700', move: 'move 2 pump to B3' }[verb];
  if (!amount) return action(null, '', `How many, and of what? Try \u201c${example}\u201d.`);
  if (signed.test(amount)) return action(null, parts.slice(1).join(' '), 'Use a number above zero.');

  // "4m" and "2.5kg" are a quantity with its unit attached.
  const attached = /^(\d+(?:[.,]\d+)?)([a-z]+)$/i.exec(amount);
  if (attached && attached[2].toLowerCase() !== 'x' && isUnit(attached[2])) {
    parts.splice(0, 1, attached[1], attached[2]);
  }
  const number = quantity.exec(parts[0]);
  if (!number) {
    return action(null, rest, `How many ${rest}? Put a number after \u201c${verb}\u201d.`, null);
  }
  const qty = parseQty(number[1]);
  if (qty === null) return action(null, parts.slice(1).join(' '), 'Use up to 3 decimals and 7 digits.');
  if (qty === 0) return action(null, parts.slice(1).join(' '), 'Use a number above zero.');
  if (parts.length > 2 && isUnit(parts[1])) parts.splice(1, 1);
  const item = parts.slice(1).join(' ');
  if (!item) return action(qty, '', 'Which item? Type part of its name or SKU.');

  if (verb === 'take' && (to || dangling === 'to' || dangling === 'into')) {
    return action(qty, item, 'Taking removes stock. To put it on another shelf, use \u201cmove\u201d.',
      to ? `move ${plainQty(qty)} ${item} to ${to}` : null);
  }
  if (verb === 'receive' && from) {
    return action(qty, item, 'Receiving adds stock. To move it between shelves, use \u201cmove\u201d.');
  }
  if (verb === 'move' && !to) return action(qty, item, 'Move it where? Add \u201cto B3\u201d.');
  if (dangling) return action(qty, item, 'Which bin? Type its code.');
  if (from && from === to) return action(qty, item, 'It\u2019s already there. Pick another bin.');
  return action(qty, item, null);
}

function isUnit(word: string): boolean {
  const known = word.toLowerCase();
  return known === 'pc' || known === 'pairs' || known === 'sets' ||
    Object.keys(units).some((unit) => unit.toLowerCase() === known);
}

export type FoundItem = {
  id: string;
  sku: string;
  name: string;
  unit: string;
  drawing: string;
  onHand: number;
  minQty: number;
  homeBinId: string | null;
  /** The query is this item's whole SKU or barcode. */
  exact: boolean;
  levels: { binId: string; qty: number }[];
};

export type KnownBin = { id: string; code: string };

/** What the server is asked to record. */
export type StockInput =
  | { type: 'take'; itemId: string; binId: string; qty: number; note?: string }
  | { type: 'receive'; itemId: string; binId: string; qty: number; note?: string }
  | { type: 'transfer'; itemId: string; binId: string; toBinId: string; qty: number; note?: string }
  | { type: 'adjust'; itemId: string; binId: string; qty: number; reason: string };

export type Plan =
  | { status: 'problem'; message: string; item: FoundItem | null; suggestion: string | null }
  /** More than one item fits; the person picks one. */
  | { status: 'choose' }
  | {
      status: 'ready';
      item: FoundItem;
      input: StockInput;
      bin: KnownBin;
      before: number;
      after: number;
      /** The receiving bin of a move. */
      other: { bin: KnownBin; before: number; after: number } | null;
      totalAfter: number;
    };

export function planCommand(
  command: Extract<ParsedCommand, { kind: 'action' }>,
  found: FoundItem[],
  bins: KnownBin[],
  chosenId?: string | null
): Plan {
  const chosen = found.find((item) => item.id === chosenId);
  const item = chosen ?? found.find((candidate) => candidate.exact) ?? (found.length === 1 ? found[0] : null);
  const problem = (message: string, suggestion: string | null = null): Plan => ({
    status: 'problem', message, item: item ?? null, suggestion
  });

  if (command.problem) return problem(command.problem, command.suggestion);
  if (command.qty === null) return problem('How many?');
  if (found.length === 0) return problem(`Nothing matches \u201c${command.item}\u201d.`);
  if (!item) return { status: 'choose' };

  const { verb, qty } = command;
  if (!fitsUnit(qty, item.unit)) {
    return problem(`${item.sku} is counted in whole ${units[item.unit as keyof typeof units]?.label ?? item.unit}.`);
  }
  const find = (code: string) => bins.find((bin) => bin.code.toUpperCase() === code);
  const at = (binId: string) => item.levels.find((level) => level.binId === binId)?.qty ?? 0;
  const byId = (id: string | null) => bins.find((bin) => bin.id === id);
  const stocked = [...item.levels].filter((level) => level.qty > 0).sort((a, b) => b.qty - a.qty);
  const say = (value: number) => formatAmount(value, item.unit);

  if (command.from && !find(command.from)) return problem(`There\u2019s no bin ${command.from}.`);
  if (command.to && !find(command.to)) return problem(`There\u2019s no bin ${command.to}.`);
  const target = command.to ? find(command.to)! : null;

  // Without "from", use the home bin when it has enough, else the fullest one.
  const source =
    (command.from && find(command.from)) ||
    (item.homeBinId && item.homeBinId !== target?.id && at(item.homeBinId) >= (verb === 'set' ? 0 : qty) && byId(item.homeBinId)) ||
    byId(stocked.find((level) => level.binId !== target?.id)?.binId ?? null) ||
    null;
  const note = command.note ?? undefined;

  if (verb === 'receive') {
    const bin = target ?? byId(item.homeBinId) ?? byId(stocked[0]?.binId ?? null);
    if (!bin) return problem(`Where does ${item.sku} go? Add \u201cto\u201d and a bin code.`);
    const before = at(bin.id);
    return {
      status: 'ready', item, bin, before, after: before + qty, other: null,
      totalAfter: item.onHand + qty,
      input: { type: 'receive', itemId: item.id, binId: bin.id, qty, note }
    };
  }

  if (verb === 'set') {
    if (!source) return problem(`Which bin? Add \u201cin\u201d and a bin code.`);
    if (!command.from && stocked.length > 1) {
      return problem(`${item.sku} is in ${stocked.length} bins. Add \u201cin\u201d and a bin code.`);
    }
    const before = at(source.id);
    if (before === qty) return problem(`${source.code} already has ${say(qty)}.`);
    return {
      status: 'ready', item, bin: source, before, after: qty, other: null,
      totalAfter: item.onHand - before + qty,
      input: { type: 'adjust', itemId: item.id, binId: source.id, qty, reason: command.note! }
    };
  }

  if (!source) {
    return problem(
      target && at(target.id) > 0
        ? `All ${item.sku} are already in ${target.code}.`
        : `${item.sku} is out of stock.`
    );
  }
  const before = at(source.id);
  if (before < qty) {
    const elsewhere = item.onHand > before ? ` ${say(item.onHand)} in all bins.` : '';
    return problem(`Only ${say(before)} in ${source.code}.${elsewhere}`);
  }
  if (verb === 'move') {
    const there = at(target!.id);
    return {
      status: 'ready', item, bin: source, before, after: before - qty,
      other: { bin: target!, before: there, after: there + qty },
      totalAfter: item.onHand,
      input: { type: 'transfer', itemId: item.id, binId: source.id, toBinId: target!.id, qty, note }
    };
  }
  return {
    status: 'ready', item, bin: source, before, after: before - qty, other: null,
    totalAfter: item.onHand - qty,
    input: { type: 'take', itemId: item.id, binId: source.id, qty, note }
  };
}
