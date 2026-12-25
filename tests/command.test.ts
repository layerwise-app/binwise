import { describe, expect, test } from 'vitest';
import { parseCommand, planCommand, type FoundItem } from '~/core/command';

const read = (text: string) => {
  const parsed = parseCommand(text);
  if (parsed.kind !== 'action') return parsed;
  const { verb, qty, item, from, to, note } = parsed;
  return Object.fromEntries(Object.entries({ verb, qty, item, from, to, note }).filter(([, value]) => value !== null));
};
const problem = (text: string) => {
  const parsed = parseCommand(text);
  return parsed.kind === 'action' ? parsed.problem : null;
};

describe('reading commands', () => {
  test.each([
    ['take 4 chain-11', { verb: 'take', qty: 4000, item: 'chain-11' }],
    ['receive 20 tube-700', { verb: 'receive', qty: 20_000, item: 'tube-700' }],
    ['move 2 pump to B3', { verb: 'move', qty: 2000, item: 'pump', to: 'B3' }],
    ['  TAKE   4x  Chain-11 from a2 ', { verb: 'take', qty: 4000, item: 'Chain-11', from: 'A2' }],
    ['move 2 floor pump from D3 to b3 note for the counter', { verb: 'move', qty: 2000, item: 'floor pump', from: 'D3', to: 'B3', note: 'for the counter' }],
    ['move 2 pump to B3 from D3', { verb: 'move', qty: 2000, item: 'pump', from: 'D3', to: 'B3' }],
    ['take 1.75 m housing-b', { verb: 'take', qty: 1750, item: 'housing-b' }],
    ['take 2,5m housing-b', { verb: 'take', qty: 2500, item: 'housing-b' }],
    ['+20 tube-700', { verb: 'receive', qty: 20_000, item: 'tube-700' }],
    ['-4 chain-11', { verb: 'take', qty: 4000, item: 'chain-11' }],
    ['receive 20 tube-700 in M1', { verb: 'receive', qty: 20_000, item: 'tube-700', to: 'M1' }],
    ['take 1 hex key 5 mm', { verb: 'take', qty: 1000, item: 'hex key 5 mm' }],
    ['set chain-11 to 7 because miscounted', { verb: 'set', qty: 7000, item: 'chain-11', note: 'miscounted' }],
    ['adjust chain-11 to 7 in A2 because bent', { verb: 'set', qty: 7000, item: 'chain-11', from: 'A2', note: 'bent' }],
    ['set housing-b 12.5 because offcut', { verb: 'set', qty: 12_500, item: 'housing-b', note: 'offcut' }]
  ])('%s', (text, expected) => {
    expect(read(text)).toEqual(expected);
    expect(problem(text)).toBeNull();
  });

  test('anything without an action is a search', () => {
    expect(parseCommand('chain-11')).toEqual({ kind: 'search', query: 'chain-11' });
    expect(parseCommand('4006381333931')).toEqual({ kind: 'search', query: '4006381333931' });
    expect(parseCommand('constructor 2')).toEqual({ kind: 'search', query: 'constructor 2' });
    expect(parseCommand('   ')).toEqual({ kind: 'empty' });
  });

  test.each([
    ['take', 'How many, and of what?'],
    ['take 4', 'Which item?'],
    ['take chain-11', 'How many chain-11?'],
    ['take 0 chain-11', 'above zero'],
    ['take -4 chain-11', 'above zero'],
    ['take 1.2345 housing-b', '3 decimals'],
    ['move 2 pump', 'Move it where?'],
    ['move 2 pump to', 'Move it where?'],
    ['move 2 pump from B3 to B3', 'already there'],
    ['take 4 chain-11 to B3', 'use \u201cmove\u201d'],
    ['receive 4 chain-11 from B3', 'use \u201cmove\u201d'],
    ['set chain-11', 'Set it to what?'],
    ['set chain-11 to 7', 'Say why'],
    ['set chain-11 to 7 because', 'Say why'],
    ['tkae 4 chain-11', 'Did you mean \u201ctake\u201d?'],
    ['recieve 4 chain-11', 'Did you mean \u201creceive\u201d?']
  ])('unclear: %s', (text, message) => {
    expect(problem(text)).toContain(message);
  });

  test('offers the corrected command', () => {
    expect(parseCommand('tkae 4 chain-11')).toMatchObject({ suggestion: 'take 4 chain-11' });
    expect(parseCommand('take 4 chain-11 to B3')).toMatchObject({ suggestion: 'move 4 chain-11 to B3' });
  });
});

describe('planning commands', () => {
  const bins = [{ id: 'a2', code: 'A2' }, { id: 'b3', code: 'B3' }, { id: 'm3', code: 'M3' }];
  const item = (over: Partial<FoundItem> = {}): FoundItem => ({
    id: 'chain', sku: 'CHAIN-11', name: 'Chain', unit: 'pcs', drawing: 'chain', onHand: 18_000, minQty: 15_000, homeBinId: 'a2', exact: true,
    levels: [{ binId: 'a2', qty: 12_000 }, { binId: 'm3', qty: 6000 }], ...over
  });
  const plan = (text: string, found = [item()], chosen?: string) => {
    const parsed = parseCommand(text);
    if (parsed.kind !== 'action') throw new Error('not an action');
    return planCommand(parsed, found, bins, chosen);
  };

  test('shows the count before and after', () => {
    expect(plan('take 4 chain-11')).toMatchObject({ status: 'ready', bin: { code: 'A2' }, before: 12_000, after: 8000, totalAfter: 14_000 });
    expect(plan('receive 5 chain-11 to m3')).toMatchObject({ status: 'ready', bin: { code: 'M3' }, before: 6000, after: 11_000 });
    expect(plan('move 2 chain-11 to B3')).toMatchObject({ status: 'ready', before: 12_000, after: 10_000, other: { bin: { code: 'B3' }, before: 0, after: 2000 }, totalAfter: 18_000 });
    expect(plan('set chain-11 to 10 in A2 because recount')).toMatchObject({ status: 'ready', before: 12_000, after: 10_000, input: { type: 'adjust', reason: 'recount' } });
  });

  test('explains what stops it', () => {
    const message = (text: string, found?: FoundItem[]) => (plan(text, found) as { message: string }).message;
    expect(message('take 40 chain-11')).toBe('Only 12 pcs in A2. 18 pcs in all bins.');
    expect(message('take 4 chain-11 from Z9')).toBe('There\u2019s no bin Z9.');
    expect(message('take 0.5 chain-11')).toBe('CHAIN-11 is counted in whole pieces.');
    expect(message('take 4 nothing', [])).toBe('Nothing matches \u201cnothing\u201d.');
    expect(message('take 1 chain-11', [item({ onHand: 0, levels: [] })])).toBe('CHAIN-11 is out of stock.');
    expect(message('receive 1 chain-11', [item({ homeBinId: null, levels: [] })])).toContain('Where does CHAIN-11 go?');
    expect(message('set chain-11 to 4 because x')).toContain('is in 2 bins');
  });

  test('never guesses between several items', () => {
    const two = [item({ id: 'one', exact: false }), item({ id: 'two', sku: 'CHAIN-12', exact: false })];
    expect(plan('take 4 chain', two)).toEqual({ status: 'choose' });
    expect(plan('take 4 chain', two, 'two')).toMatchObject({ status: 'ready', item: { sku: 'CHAIN-12' } });
  });
});
