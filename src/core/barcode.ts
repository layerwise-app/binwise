import { encode } from 'uqr';

// Bar and space widths for Code 128 symbols 0 to 105, then the stop symbol.
const patterns =
  '212222222122222221121223121322131222122213122312132212221213221312231212112232122132122231113222123122123221223211221132221231213212223112312131311222321122321221312212322112322211212123212321232121111323131123131321112313132113132311211313231113231311112133112331132131113123113321133121313121211331231131213113213311213131311123311321331121312113312311332111314111221411431111111224111422121124121421141122141221112214112412122114122411142112142211241211221114413111241112134111111242121142121241114212124112124211411212421112421211212141214121412121111143111341131141114113114311411113411311113141114131311141411131211412211214211232'
    .match(/.{6}/g)!
    .concat('2331112');
const START_B = 104;
const START_C = 105;
const CODE_B = 100;
const CODE_C = 99;
const STOP = 106;

export function canEncode(value: string): boolean {
  return /^[\x20-\x7e]{1,48}$/.test(value);
}

/** Symbol numbers for printable ASCII, using the short form for long digit runs. */
export function code128Symbols(value: string): number[] {
  if (!canEncode(value)) throw new Error('Code 128 labels hold 1 to 48 plain characters.');
  const digitsAt = (index: number) => /^\d*/.exec(value.slice(index))![0].length;
  const symbols: number[] = [];
  let index = 0;
  let inC = digitsAt(0) >= 4 || (digitsAt(0) === value.length && value.length % 2 === 0);
  symbols.push(inC ? START_C : START_B);
  while (index < value.length) {
    if (inC) {
      if (digitsAt(index) >= 2) {
        symbols.push(Number(value.slice(index, index + 2)));
        index += 2;
      } else {
        symbols.push(CODE_B);
        inC = false;
      }
    } else {
      const run = digitsAt(index);
      if (run >= 6 || (run >= 4 && index + run === value.length)) {
        if (run % 2) symbols.push(value.charCodeAt(index++) - 32);
        symbols.push(CODE_C);
        inC = true;
      } else symbols.push(value.charCodeAt(index++) - 32);
    }
  }
  const check = symbols.reduce((sum, symbol, i) => sum + symbol * Math.max(1, i), 0) % 103;
  return [...symbols, check, STOP];
}

/** An SVG path of the bars, one unit per module, with the 10-module quiet zones. */
export function code128Path(value: string, height: number): { path: string; width: number } {
  let x = 10;
  let path = '';
  for (const symbol of code128Symbols(value)) {
    [...patterns[symbol]].forEach((digit, i) => {
      const width = Number(digit);
      if (i % 2 === 0) path += `M${x} 0h${width}v${height}h-${width}z`;
      x += width;
    });
  }
  return { path, width: x + 10 };
}

export function qrPath(value: string): { path: string; size: number } {
  const { data, size } = encode(value, { ecc: 'M', border: 2 });
  let path = '';
  data.forEach((row, y) => {
    for (let x = 0; x < size; x++) {
      if (!row[x]) continue;
      let width = 1;
      while (row[x + width]) width++;
      path += `M${x} ${y}h${width}v1h-${width}z`;
      x += width;
    }
  });
  return { path, size };
}

const BIN_PREFIX = 'BIN:';

export function binPayload(code: string): string {
  return BIN_PREFIX + code;
}

/** What a scanned label stands for. */
export function readScan(text: string): { kind: 'bin'; code: string } | { kind: 'item'; code: string } {
  const value = text.trim();
  return value.toUpperCase().startsWith(BIN_PREFIX)
    ? { kind: 'bin', code: value.slice(BIN_PREFIX.length).toUpperCase() }
    : { kind: 'item', code: value };
}

/** An in-store EAN-13 (the 20 to 29 range is reserved for internal use). */
export function inStoreBarcode(number: number): string {
  const body = `20${String(number).padStart(10, '0')}`;
  const sum = [...body].reduce((total, digit, i) => total + Number(digit) * (i % 2 ? 3 : 1), 0);
  return body + String((10 - (sum % 10)) % 10);
}
