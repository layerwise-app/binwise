import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { plural } from '~/client/format';
import type { BinRow, LocationRow } from '~/core/services/places';
import { cn } from '~/lib/utils';
import { useWidth } from './ui';

export type Spot = Pick<BinRow, 'id' | 'x' | 'y' | 'width' | 'height'>;
export type Lit = Map<string, string>;

/**
 * A drawn floor plan. Each shelf fills from the bottom by its stock level, and
 * an orange tag counts items below their minimum. `lit` shelves stand out and
 * show what a search found there. Drawn in real pixels, so text stays sharp.
 */
export function ShelfMap({ location, bins, lit, selectedId, onSelect, editing, onMove, className }: {
  location: LocationRow;
  bins: BinRow[];
  /** Bin IDs a search found, with a short label such as "12 pcs". */
  lit?: Lit;
  selectedId?: string | null;
  onSelect?: (binId: string) => void;
  /** Lets managers drag shelves and nudge them with the arrow keys. */
  editing?: boolean;
  onMove?: (spot: Spot) => void;
  className?: string;
}) {
  const { ref: frame, width } = useWidth(960);
  const margin = width < 560 ? 6 : 22;
  const unit = (width - margin * 2) / location.planWidth;
  const height = location.planHeight * unit + margin * 2;
  const px = (value: number) => Math.round(value * unit * 10) / 10;
  const isSearching = lit !== undefined;
  const drag = useRef<{ id: string; mode: 'move' | 'size'; x: number; y: number; from: Spot } | null>(null);

  const clamp = (spot: Spot): Spot => {
    const w = Math.max(1, Math.min(spot.width, location.planWidth));
    const h = Math.max(1, Math.min(spot.height, location.planHeight));
    return { id: spot.id, width: w, height: h, x: Math.max(0, Math.min(spot.x, location.planWidth - w)), y: Math.max(0, Math.min(spot.y, location.planHeight - h)) };
  };
  const onPointerDown = (event: PointerEvent<SVGGElement>, bin: BinRow, mode: 'move' | 'size') => {
    if (!editing) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: bin.id, mode, x: event.clientX, y: event.clientY, from: bin };
    onSelect?.(bin.id);
  };
  const onPointerMove = (event: PointerEvent<SVGGElement>) => {
    const move = drag.current;
    if (!move) return;
    const dx = Math.round((event.clientX - move.x) / unit);
    const dy = Math.round((event.clientY - move.y) / unit);
    onMove?.(clamp(move.mode === 'move'
      ? { ...move.from, x: move.from.x + dx, y: move.from.y + dy }
      : { ...move.from, width: Math.min(move.from.width + dx, location.planWidth - move.from.x), height: Math.min(move.from.height + dy, location.planHeight - move.from.y) }));
  };
  const onKeyDown = (event: KeyboardEvent, bin: BinRow) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect?.(bin.id);
      return;
    }
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!editing || !step) return;
    event.preventDefault();
    onMove?.(clamp(event.shiftKey ? { ...bin, width: bin.width + step[0], height: bin.height + step[1] } : { ...bin, x: bin.x + step[0], y: bin.y + step[1] }));
  };

  return (
    <div ref={frame} className={cn('w-full', className)}>
      <svg viewBox={`0 0 ${width} ${height}`} className='block w-full touch-manipulation select-none' role='group' aria-label={`Plan of ${location.name}`} style={{ touchAction: editing ? 'none' : undefined }}>
        <g transform={`translate(${margin} ${margin})`}>
          {margin > 10 ? <Scale width={location.planWidth} height={location.planHeight} unit={unit} /> : null}
          {editing ? <path d={gridPath(location.planWidth, location.planHeight, unit)} stroke='var(--border)' strokeWidth='1' /> : null}
          <rect width={px(location.planWidth)} height={px(location.planHeight)} fill='none' stroke='var(--foreground)' strokeWidth={width < 560 ? 1.5 : 2.5} />
          {location.fixtures.map((fixture, i) => fixture.kind === 'door'
            ? <Door key={i} x={px(fixture.x)} y={px(fixture.y)} size={px(Math.max(fixture.width, fixture.height))} vertical={fixture.width === 0} />
            : (
              <g key={i}>
                <rect x={px(fixture.x)} y={px(fixture.y)} width={px(fixture.width)} height={px(fixture.height)} fill='none' stroke='var(--stock-line)' strokeWidth='1' strokeDasharray='4 3' />
                {px(fixture.width) > 70 ? <text x={px(fixture.x) + 7} y={px(fixture.y) + 16} fontSize='11.5' fill='var(--muted-foreground)'>{fixture.label}</text> : null}
              </g>
            ))}
          {bins.map((bin) => {
            const [x, y, w, h] = [px(bin.x), px(bin.y), px(bin.width), px(bin.height)];
            const label = lit?.get(bin.id);
            const isLit = label !== undefined;
            const isSelected = bin.id === selectedId;
            const roomy = w > 92 && h > 42;
            const size = Math.max(10, Math.min(16, w / 3.2, h / 1.9));
            const inset = 1.5;
            const full = Math.max(0, h - inset * 2) * Math.min(1, bin.fill);
            const problem = bin.low;
            return (
              <g
                key={bin.id} role='button' tabIndex={0} aria-pressed={onSelect ? isSelected : undefined}
                aria-label={`Bin ${bin.code}${bin.name ? `, ${bin.name}` : ''}. ${plural(bin.items, 'item')}, ${Math.round(bin.fill * 100)}% stocked${problem ? `, ${problem} below minimum` : ''}${isLit ? `. Found here: ${label}` : ''}`}
                transform={`translate(${x} ${y})`}
                className={cn('group cursor-pointer outline-none transition-opacity duration-200', editing && 'cursor-grab active:cursor-grabbing', isSearching && !isLit && 'opacity-35')}
                onClick={() => !editing && onSelect?.(bin.id)} onKeyDown={(event) => onKeyDown(event, bin)}
                onPointerDown={(event) => onPointerDown(event, bin, 'move')} onPointerMove={onPointerMove} onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)}
              >
                <rect width={w} height={h} fill={isLit ? 'var(--foreground)' : 'var(--background)'} />
                {!isLit ? <rect x={inset} width={Math.max(0, w - inset * 2)} y={h - inset - full} height={full} fill='var(--stock)' className='transition-[y,height] duration-500 ease-out group-hover:opacity-75' /> : null}
                {!isLit && full > 1 && bin.fill < 0.995 ? <path d={`M${inset} ${h - inset - full}h${w - inset * 2}`} stroke='var(--stock-line)' strokeWidth='1' className='transition-[d] duration-500 ease-out' /> : null}
                <rect width={w} height={h} fill='none' stroke='var(--foreground)' strokeWidth={isSelected || isLit ? 2.5 : 1} />
                <rect x='-4' y='-4' width={w + 8} height={h + 8} fill='none' stroke='var(--ring)' strokeWidth='2' className='opacity-0 group-focus-visible:opacity-100' />
                <text x={roomy ? 8 : w / 2} y={roomy ? 8 + size * 0.8 : h / 2 + size * 0.35} textAnchor={roomy ? 'start' : 'middle'} fontSize={size} fontWeight='700' fontFamily='var(--font-code)' fill={isLit ? 'var(--background)' : 'var(--foreground)'}>
                  {isLit && !roomy && w > 40 ? label : bin.code}
                </text>
                {roomy ? (
                  <text x='8' y={h - 9} fontSize={isLit ? 14 : 11.5} fontFamily={isLit ? 'var(--font-code)' : undefined} fontWeight={isLit ? 700 : 400} fill={isLit ? 'var(--background)' : 'var(--foreground)'}>
                    {isLit ? label : fit(bin.name, w - 14)}
                  </text>
                ) : null}
                {problem > 0 && !isLit ? (
                  roomy ? (
                    <g transform={`translate(${w - 21} 0)`}>
                      <rect width='21' height='18' fill='var(--signal)' />
                      <text x='10.5' y='13.5' textAnchor='middle' fontSize='12.5' fontWeight='700' fontFamily='var(--font-code)' fill='var(--signal-foreground)'>{problem}</text>
                    </g>
                  ) : <path d={`M${w} 0h-${Math.min(9, w / 3)}l${Math.min(9, w / 3)} ${Math.min(9, w / 3)}z`} fill='var(--signal)' />
                ) : null}
                {editing && isSelected ? (
                  <g className='cursor-nwse-resize' onPointerDown={(event) => onPointerDown(event, bin, 'size')} onPointerMove={onPointerMove} onPointerUp={() => (drag.current = null)}>
                    <rect x={w - 14} y={h - 14} width='22' height='22' fill='transparent' />
                    <rect x={w - 5} y={h - 5} width='10' height='10' fill='var(--background)' stroke='var(--foreground)' strokeWidth='2' />
                  </g>
                ) : null}
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}

/** Shortens a name to the width it has, at about 5.9 px a letter. */
function fit(name: string, width: number): string {
  const letters = Math.floor(width / 5.9);
  return name.length <= letters ? name : `${name.slice(0, Math.max(0, letters - 1)).trimEnd()}…`;
}

const gridPath = (width: number, height: number, unit: number) =>
  Array.from({ length: width - 1 }, (_, i) => `M${(i + 1) * unit} 0v${height * unit}`).join('') +
  Array.from({ length: height - 1 }, (_, i) => `M0 ${(i + 1) * unit}h${width * unit}`).join('');

/** Meter marks along the top and left edges. */
function Scale({ width, height, unit }: { width: number; height: number; unit: number }) {
  const ticks = (length: number, draw: (at: number, isLong: boolean) => string) =>
    Array.from({ length: Math.floor(length / 2) + 1 }, (_, i) => draw(i * 2 * unit, i % 2 === 0)).join('');
  return (
    <g stroke='var(--stock-line)' strokeWidth='1' aria-hidden>
      <path d={ticks(width, (at, isLong) => `M${at} -6v-${isLong ? 8 : 4}`) + ticks(height, (at, isLong) => `M-6 ${at}h-${isLong ? 8 : 4}`)} />
      <text x={width * unit} y='-9' textAnchor='end' fontSize='11' stroke='none' fill='var(--muted-foreground)' fontFamily='var(--font-code)'>
        <tspan dx='-10'>{width / 2} × {height / 2} m</tspan>
      </text>
    </g>
  );
}

function Door({ x, y, size, vertical }: { x: number; y: number; size: number; vertical: boolean }) {
  return vertical ? (
    <g fill='none'>
      <path d={`M${x} ${y}v${size}`} stroke='var(--background)' strokeWidth='6' />
      <path d={`M${x} ${y}h${size}A${size} ${size} 0 0 1 ${x} ${y + size}`} stroke='var(--stock-line)' strokeWidth='1' />
    </g>
  ) : (
    <g fill='none'>
      <path d={`M${x} ${y}h${size}`} stroke='var(--background)' strokeWidth='6' />
      <path d={`M${x} ${y}v-${size}A${size} ${size} 0 0 1 ${x + size} ${y}`} stroke='var(--stock-line)' strokeWidth='1' />
    </g>
  );
}

export function MapLegend() {
  const box = 'inline-block h-3 w-4 mr-1 border border-foreground align-[-1px]';
  return (
    <p className='flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground'>
      <span><span className={box} /> empty</span>
      <span><span className={box} style={{ background: 'linear-gradient(to top, var(--stock) 50%, transparent 50%)' }} /> at its minimum</span>
      <span><span className={box} style={{ background: 'var(--stock)' }} /> twice the minimum or more</span>
      <span><span className='mr-1 inline-block bg-signal px-1 font-mono font-bold text-signal-foreground'>2</span> items below minimum</span>
    </p>
  );
}
