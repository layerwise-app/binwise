import { memo } from 'react';

/**
 * Line drawings of parts, in the manner of a technical manual. Each one is a
 * main outline and a finer second line for hidden edges and center marks, on a
 * 96 by 72 sheet. An item stores the drawing's key.
 */
type Art = [main: string, fine?: string];

const n = (value: number) => Math.round(value * 100) / 100;
const circle = (x: number, y: number, r: number) => `M${n(x - r)} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
const oval = (x: number, y: number, rx: number, ry: number) => `M${n(x - rx)} ${y}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0z`;
const rect = (x: number, y: number, w: number, h: number, r = 0) =>
  r ? `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}z` : `M${x} ${y}h${w}v${h}h${-w}z`;
const at = (x: number, y: number, r: number, degrees: number) => {
  const angle = (degrees * Math.PI) / 180;
  return `${n(x + r * Math.cos(angle))} ${n(y + r * Math.sin(angle))}`;
};
const around = (count: number, draw: (degrees: number, index: number) => string) =>
  Array.from({ length: count }, (_, i) => draw((360 / count) * i - 90, i)).join('');
const gear = (x: number, y: number, r: number, teeth: number, depth: number) => {
  const step = 360 / teeth;
  return around(teeth, (a, i) => `${i ? 'L' : 'M'}${at(x, y, r - depth, a - step * 0.32)}L${at(x, y, r, a - step * 0.1)}L${at(x, y, r, a + step * 0.1)}L${at(x, y, r - depth, a + step * 0.32)}`) + 'z';
};
const spokes = (x: number, y: number, hub: number, rim: number, count: number) =>
  around(count, (a, i) => `M${at(x, y, hub, a + (i % 2 ? 62 : -62))}L${at(x, y, rim, a)}`);
const holes = (x: number, y: number, r: number, size: number, count: number) =>
  around(count, (a) => { const [hx, hy] = at(x, y, r, a).split(' ').map(Number); return circle(hx, hy, size); });
const cross = (x: number, y: number, size: number) => `M${x - size} ${y}h${2 * size}M${x} ${y - size}v${2 * size}`;
const chainLinks = (count: number, x: number, y: number, pitch: number) =>
  Array.from({ length: count }, (_, i) => {
    const left = x + i * pitch;
    const r = i % 2 ? 5 : 6.5;
    return `M${left} ${y - r}C${left + pitch * 0.35} ${y - r * 0.55} ${left + pitch * 0.65} ${y - r * 0.55} ${left + pitch} ${y - r}A${r} ${r} 0 0 1 ${left + pitch} ${y + r}C${left + pitch * 0.65} ${y + r * 0.55} ${left + pitch * 0.35} ${y + r * 0.55} ${left} ${y + r}A${r} ${r} 0 0 1 ${left} ${y - r}z`;
  }).join('');
const wheel = (x: number, y: number, r: number): Art => [circle(x, y, r) + circle(x, y, r - 3) + circle(x, y, 3), spokes(x, y, 3, r - 3, 16)];

const bikeFrame = 'M22 46L38 24H62L47 46H22L40 28M38 24L36 20M62 24L47 46M31 20H42M62 24L60.5 19H67C71 19 71 25 67 25M62 24L74 46';

const art = {
  tube: [`${circle(48, 34, 26)}${circle(48, 34, 20)}M46.5 60v8h3v-8M46 68h4`, `${circle(48, 34, 23)}${cross(48, 34, 3)}`],
  tire: [`${circle(48, 36, 31)}${circle(48, 36, 23)}${circle(48, 36, 21)}`, around(44, (a) => `M${at(48, 36, 31, a)}L${at(48, 36, 27, a + 5)}`) + cross(48, 36, 3)],
  chain: [chainLinks(5, 12, 36, 14.4), Array.from({ length: 6 }, (_, i) => circle(n(12 + i * 14.4), 36, 2.4)).join('')],
  link: [`M26 22h44a10 10 0 0 1 0 20h-44a10 10 0 0 1 0-20z${circle(26, 32, 4)}M66 29h5a3.5 3.5 0 0 1 0 7h-5l-4-3.5zM26 50v12M70 50v12`, 'M26 56h44M26 56l4-2M26 56l4 2M70 56l-4-2M70 56l-4 2'],
  cassette: [gear(48, 36, 32, 32, 2.6) + circle(48, 36, 9), `${gear(48, 36, 26.5, 26, 2.2)}${gear(48, 36, 21.5, 21, 2)}${gear(48, 36, 16.5, 16, 2)}${around(9, (a) => `M${at(48, 36, 9, a)}L${at(48, 36, 7, a)}`)}`],
  chainring: [gear(48, 36, 32, 40, 2.4) + circle(48, 36, 19) + holes(48, 36, 23, 2, 5), around(5, (a) => `M${at(48, 36, 27, a + 22)}A27 27 0 0 1 ${at(48, 36, 27, a + 50)}`) + cross(48, 36, 4)],
  washer: [circle(48, 36, 24) + circle(48, 36, 11), `M18 36h60M48 6v60${circle(48, 36, 17)}`],
  crank: [`${gear(36, 32, 25, 34, 2)}${circle(36, 32, 6)}M39 26.5L82 54a5.5 5.5 0 0 1-6 9L33 37${circle(78.5, 58.5, 2.4)}`, `${circle(36, 32, 19)}${around(5, (a) => `M${at(36, 32, 6, a)}L${at(36, 32, 19, a)}`)}`],
  derailleur: [`M22 10l16 2 12 14-9 9-16-13zM41 35l-3 12M50 26l4 18${gear(45, 47, 8, 11, 1.6)}${gear(56, 64, 7, 10, 1.6)}M38 49l10 17M53 44l10 17`, `${circle(45, 47, 2)}${circle(56, 64, 2)}${circle(26, 14, 2.5)}M31 20l12 10M38 12l-6 9`],
  hanger: [`M36 8h16l6 12-6 12 4 22a7 7 0 0 1-14 2l-6-24-8-10z${circle(45, 20, 5)}${circle(49, 55, 3.5)}`, 'M45 10v20M35 20h20M43 55h12'],
  brakepad: [`M20 24c0-6 5-9 11-9h12c6 0 11 3 11 9v14c0 8-7 13-17 13s-17-5-17-13zM31 15v-7h12v7${circle(37, 11.5, 1.6)}M66 14h4v38h-4zM70 18h6v30h-6z`, 'M25 26c0-4 3-6 7-6h10c4 0 7 2 7 6v11c0 5-5 9-12 9s-12-4-12-9zM54 33h12M37 20v26'],
  rotor: [circle(48, 36, 32) + circle(48, 36, 24) + circle(48, 36, 7) + around(6, (a) => `M${at(48, 36, 11, a)}L${at(48, 36, 24, a + 26)}M${at(48, 36, 11, a + 24)}L${at(48, 36, 24, a + 38)}`) + circle(48, 36, 11), holes(48, 36, 28, 1.5, 24) + holes(48, 36, 9, 0.8, 6)],
  caliper: [`M48 12c-14 0-22 9-24 24l-3 18h9l4-16c2-8 7-13 14-13s12 5 14 13l4 16h9l-3-18C70 21 62 12 48 12z${circle(48, 18, 4)}M22 54h9v5h-9zM65 54h9v5h-9z`, 'M48 6v24M70 30l10-8M74 25l6 5M48 34v24'],
  lever: ['M14 18h30v12H14zM44 16h10v16H44zM54 20h12c10 0 14 8 10 18L62 62c-2 4-7 2-6-2l10-26c1-3-1-5-4-5h-8M54 28v-8', `${circle(49, 24, 2.5)}M18 18v12M22 18v12M62 16l10-6`],
  cable: [`M20 62C14 40 24 14 48 14s34 22 26 38-32 18-38 4 4-30 14-30 20 10 14 20-18 6-16-2`, 'M17 62h6v6h-6z'],
  housing: ['M10 40C10 20 30 12 46 18s18 26 34 24M10 48C10 28 28 20 43 26s18 26 37 24M80 42v8', `${oval(80, 46, 1.6, 4)}M80 46h9M10 40v8M18 27l5 7M30 19l3 8M42 17l-1 8M53 24l-5 6M60 34l-6 5M68 41l-4 7`],
  pedal: [`${rect(24, 20, 44, 32, 3)}M68 31h6v10h-6M74 33h14v6H74zM30 26h32v5H30zM30 41h32v5H30z`, 'M24 36h44M78 33v6M82 33v6M34 20v-3M58 20v-3M34 52v3M58 52v3'],
  strap: ['M12 30h52c12 0 20 3 20 8s-8 8-20 8H12zM64 24h10v26H64z', 'M18 38h4M26 38h4M34 38h4M42 38h4M50 38h4M69 30v14'],
  bearing: [circle(48, 36, 28) + circle(48, 36, 22) + circle(48, 36, 13) + circle(48, 36, 8), holes(48, 36, 17.5, 3.6, 9)],
  hexkey: ['M22 10h8v40c0 4 2 6 6 6h42v8H34c-8 0-12-4-12-12z', 'M26 10v42c0 5 3 8 8 8h44M20 6h12M78 54v12'],
  multitool: ['M18 28h50a8 8 0 0 1 0 16H18a8 8 0 0 1 0-16zM66 30l16-18 4 4-13 18M60 28l6-20h5l-4 21M26 44l-8 18h6l8-18', `${circle(20, 36, 3)}${circle(66, 36, 3)}M28 32h30M28 40h30`],
  tirelever: ['M10 20h62c8 0 12-4 14-10M10 28h64c9 0 14-6 15-16M10 20v8M10 40h62c8 0 12-4 14-10M10 48h64c9 0 14-6 15-16M10 40v8', 'M16 24h50M16 44h50M10 60h64M10 57v6M74 57v6'],
  spanner: ['M20 14l8 8-2 6-6 2-8-8c-3 10 6 19 16 16l34 26c6 5 13-3 8-8L42 24C45 13 34 5 20 14z', `${circle(70, 58, 2.6)}M34 32l30 22`],
  chaintool: ['M34 26h22v26H34zM40 20h10v6H40zM56 34h20v8H56zM76 28h5v20h-5zM42 52v14h8V52M14 38h20M14 34v8', 'M34 38h42M38 30h14v6H38z'],
  gauge: [`${circle(48, 30, 21)}${circle(48, 30, 17)}M44 51h8v15h-8M48 30l9-9`, around(12, (a) => `M${at(48, 30, 17, a)}L${at(48, 30, 14, a)}`) + circle(48, 30, 2)],
  cutter: [`M44 8l6 20-4 6M54 8l-6 20 4 6${circle(49, 31, 3)}M46 34C34 44 26 54 22 66l7 2c3-12 10-20 20-28M52 34c12 10 20 20 24 32l-7 2c-3-12-10-20-20-28`, 'M47 12l2 10M51 12l-2 10'],
  stand: ['M46 8h6v40h-6zM52 14h18v7H52zM70 11h7v13h-7zM49 48L24 66M49 48L74 66M49 48v18M46 30h-6v6h6', 'M49 8v40M32 60h34'],
  pump: [`M32 6h32v6H32zM46 12h4v12h-4zM41 24h14v34H41zM28 62h40v5H28zM36 58h24v4H36z${circle(48, 50, 6)}M55 54c14 2 20-4 20-14s-3-14-3-20h6`, 'M48 24v20M48 50l3-3M41 30h14M78 17v6M36 6v6M60 6v6'],
  minipump: ['M14 32h40v10H14zM54 34h22v6H54zM76 31h8v12h-8zM8 30h6v14H8z', 'M20 32v10M26 32v10M14 37h70M40 48c4 6 14 6 18 0M34 42v6h8v-6'],
  cartridge: ['M40 26c0-5 4-6 4-10v-4h8v4c0 4 4 5 4 10v32c0 5-3 8-8 8s-8-3-8-8z', 'M40 32h16M40 54h16M44 16h8M48 6v62'],
  bottle: ['M36 28h24c3 0 4 2 4 4v30c0 3-1 4-4 4H36c-3 0-4-1-4-4V32c0-2 1-4 4-4zM42 28l2-8h8l2 8M45 20l2-14h2l2 14', 'M32 38h32M32 54h32M38 43h20M38 48h14'],
  tub: ['M26 26h44l-4 34c0 3-2 4-5 4H35c-3 0-5-1-5-4zM23 18h50v8H23z', 'M28 36h40M31 56h34M27 18v8M33 18v8M39 18v8M45 18v8M51 18v8M57 18v8M63 18v8M69 18v8'],
  brush: ['M10 32h40v8H10zM50 28h34v14H50zM52 42l-2 14M58 42l-1 14M64 42v14M70 42v14M76 42l1 14M82 42l2 14', `${circle(15, 36, 1.6)}M54 35h26M50 56h34`],
  saddle: ['M12 26c10-6 22-4 34 0 14 4 28 2 38 2 4 0 4 5 0 6-14 3-24 4-34 8-10 5-20 6-30 2-10-3-14-14-8-18zM30 45l10 13h18l12-22M40 58v6h18v-6', 'M16 32c12-2 22 0 32 2s22-1 34-3M49 58v6'],
  seatpost: ['M40 18h16v46H40zM36 10h24v8H36z', `${circle(48, 14, 2)}M48 4v66M40 46h16M40 50h6M40 54h6M40 58h6M30 14h36`],
  grip: ['M16 28h58v16H16zM10 26h6v20h-6zM74 25h8v22h-8z', 'M22 28l6 16M30 28l6 16M38 28l6 16M46 28l6 16M54 28l6 16M62 28l6 16M6 36h82M78 25v22'],
  bell: ['M18 48c0-20 12-32 30-32s30 12 30 32zM16 48h64v5H16zM42 53h12v8H42zM78 44l10-8', `${circle(48, 13, 3)}M26 46c1-13 8-22 18-25M36 61h24`],
  stem: [`${circle(26, 30, 15)}${circle(26, 30, 10)}M40 24l24 8M38 40l24 10${rect(62, 26, 18, 32, 2)}`, 'M71 20v44M62 36h18M62 48h18M26 10v40M6 30h40'],
  dropbar: ['M14 20h44c14 0 22 6 22 17s-8 17-18 17H46v-6h16c7 0 12-4 12-11s-6-11-16-11H14z', 'M14 23h44c12 0 19 5 19 14M54 48v6M24 20v6M14 14v18'],
  flatbar: ['M8 42c14 0 18-12 30-12h20c12 0 16 12 30 12v5c-16 0-20-12-32-12H40c-12 0-16 12-32 12z', 'M48 24v18M20 40v5M76 40v5M43 30v5M53 30v5'],
  rim: [circle(48, 36, 32) + circle(48, 36, 28) + circle(48, 36, 25), holes(48, 36, 26.5, 0.7, 28) + cross(48, 36, 4)],
  wheel: wheel(48, 36, 32),
  spoke: ['M12 22c0-5 6-5 6 0v2h62M12 42c0-5 6-5 6 0v2h62M70 22h12v4H70zM70 42h12v4H70z', 'M18 58h62M18 55v6M80 55v6M73 24h7M73 44h7'],
  hub: ['M34 24h28v24H34zM24 14h10v44H24zM62 14h10v44H62zM8 33h16v6H8zM72 33h16v6H72z', `M4 36h88${[18, 26, 34, 46, 54].map((y) => circle(29, y, 1.3) + circle(67, y, 1.3)).join('')}`],
  light: ['M20 22h34l10-4v36l-10-4H20c-3 0-5-2-5-5V27c0-3 2-5 5-5zM30 50h16v8H30zM28 58h20v5H28z', 'M54 22v28M69 24l12-6M71 36h14M69 48l12 6M22 30h12M22 36h12'],
  bag: ['M18 26h60v36c0 3-2 5-5 5H23c-3 0-5-2-5-5zM18 26l6-12h48l6 12', 'M18 34h60M34 14v32h8V14M54 14v32h8V14M34 40h8M54 40h8'],
  basket: ['M14 20h68l-8 42H22zM10 16h76v4H10z', 'M26 20l4 42M38 20l3 42M48 20v42M58 20l-3 42M70 20l-4 42M16 31h64M18 42h60M20 52h56'],
  rack: ['M12 18h72v6H12zM24 24l20 38M72 24L48 62M42 62h12v5H42zM48 24v38', 'M12 21h72M22 18v6M38 18v6M58 18v6M74 18v6'],
  lock: ['M24 44V26C24 12 34 6 48 6s24 6 24 20v18h-7V27c0-9-7-14-17-14s-17 5-17 14v17zM18 44h60v18H18z', `${circle(48, 52, 3)}M48 55v4M24 44v18M72 44v18`],
  fender: ['M10 56C10 30 26 12 50 12s36 18 36 34h-6c0-14-12-28-30-28S16 34 16 56zM50 50L20 34M50 50l28-18', `M13 56C13 32 28 15 50 15s33 16 33 31${circle(50, 50, 3)}`],
  bidon: ['M34 30c0-4 4-5 4-8h20c0 3 4 4 4 8v8c0 3-3 3-3 6s3 3 3 6v12c0 3-2 5-5 5H39c-3 0-5-2-5-5V50c0-3 3-3 3-6s-3-3-3-6zM38 14h20v8H38zM44 6h8v8h-8z', 'M34 34h28M34 54h28M42 14v8M48 14v8M54 14v8'],
  mailer: ['M12 16h72v42H12z', 'M12 16l36 26 36-26M12 22h72M56 48h20M56 52h14'],
  box: ['M48 8l34 14v30L48 66 14 52V22zM14 22l34 14 34-14M48 36v30', 'M31 15l34 14v10l6-3V26M22 48l8 3M22 44l8 3'],
  tape: [`${circle(38, 36, 25)}${circle(38, 36, 13)}M38 61h46v-6H54`, `${circle(38, 36, 21)}${circle(38, 36, 17)}M84 55l-3 2 3 2-3 2`],
  bolt: ['M18 24h14v24H18zM32 30h46l4 3v6l-4 3H32zM18 24c-6 4-6 20 0 24', 'M44 30l-3 12M50 30l-3 12M56 30l-3 12M62 30l-3 12M68 30l-3 12M74 30l-3 12M8 36h82M32 54h50M32 51v6M82 51v6'],
  bike: [`${circle(22, 46, 18)}${circle(74, 46, 18)}${bikeFrame}`, `${circle(22, 46, 15.5)}${circle(74, 46, 15.5)}${circle(47, 46, 5)}M47 51l4 5M22 44.5l25-3.4M22 47.5l25 3.4`]
} satisfies Record<string, Art>;

export type DrawingName = keyof typeof art;
export const drawingNames = Object.keys(art) as DrawingName[];

export const Drawing = memo(function Drawing({ name, className, label }: { name: string; className?: string; label?: string }) {
  const [main, fine]: Art = art[name as DrawingName] ?? art.box;
  return (
    <svg viewBox='0 0 96 72' fill='none' stroke='currentColor' strokeLinejoin='round' strokeLinecap='round' className={className} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <path d={main} strokeWidth='var(--main-line, 1.4)' vectorEffect='non-scaling-stroke' />
      {fine ? <path d={fine} strokeWidth='var(--fine-line, 0.7)' opacity='0.7' vectorEffect='non-scaling-stroke' /> : null}
    </svg>
  );
});
