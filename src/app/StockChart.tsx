import { useId, useState } from 'react';
import { useClient, useDates } from '~/client/client';
import { addDays, dayOf } from '~/core/day';
import { formatDelta, formatQty } from '~/core/qty';
import { useWidth } from './ui';

/** Stock over 90 days as a stepped line, because counts jump rather than slope. */
export function StockChart({ onHand, minQty, unit, since, history }: { onHand: number; minQty: number; unit: string; since: number; history: { at: number; delta: number }[] }) {
  const titleId = useId();
  const { timeZone } = useClient();
  const dates = useDates();
  const [hover, setHover] = useState<number | null>(null);
  const [now] = useState(() => Date.now());
  const { ref, width } = useWidth(960);
  const height = width < 560 ? 180 : 240;
  const box = { left: 44, right: 10, top: 12, bottom: 24 };
  const opening = onHand - history.reduce((sum, step) => sum + step.delta, 0);
  let running = opening;
  const points = [{ at: since, qty: opening, delta: 0 }, ...history.map((step) => ({ at: step.at, qty: (running += step.delta), delta: step.delta }))];
  const highest = Math.max(1000, minQty, ...points.map((point) => point.qty));
  const step = niceStep(highest / 1000 / 4) * 1000;
  const top = Math.ceil((highest * 1.02) / step) * step;
  const x = (at: number) => box.left + ((at - since) / (now - since)) * (width - box.left - box.right);
  const y = (qty: number) => height - box.bottom - (qty / top) * (height - box.top - box.bottom);
  const path = points.map((point, i) => (i === 0 ? `M${x(point.at).toFixed(1)} ${y(point.qty).toFixed(1)}` : `H${x(point.at).toFixed(1)}V${y(point.qty).toFixed(1)}`)).join('') + `H${x(now).toFixed(1)}`;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const active = hover === null ? null : points[hover];

  return (
    <figure>
      <div ref={ref}>
      <svg
        viewBox={`0 0 ${width} ${height}`} className='block w-full' role='img' aria-labelledby={titleId}
        onPointerLeave={() => setHover(null)}
        onPointerMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          const at = since + (((event.clientX - rect.left) / rect.width) * width - box.left) / (width - box.left - box.right) * (now - since);
          let index = 0;
          while (index < points.length - 1 && points[index + 1].at <= at) index++;
          setHover(index);
        }}
      >
        <title id={titleId}>{`Stock over 90 days, from ${formatQty(opening)} to ${formatQty(onHand)} ${unit}, with a minimum of ${formatQty(minQty)}`}</title>
        {ticks.map((tick) => (
          <g key={tick}>
            <path d={`M${box.left} ${y(tick)}H${width - box.right}`} stroke={tick === 0 ? 'var(--foreground)' : 'var(--border)'} />
            <text x={box.left - 8} y={y(tick) + 4} textAnchor='end' fontSize='11.5' fontFamily='var(--font-code)' fill='var(--muted-foreground)'>{formatQty(tick)}</text>
          </g>
        ))}
        {[90, 60, 30, 0].map((ago) => (
          <text key={ago} x={x(now - ago * 86_400_000)} y={height - 6} textAnchor={ago === 90 ? 'start' : ago === 0 ? 'end' : 'middle'} fontSize='11.5' fill='var(--muted-foreground)'>{ago === 0 ? 'Today' : dates.day(addDays(dayOf(now, timeZone), -ago))}</text>
        ))}
        {minQty > 0 ? (
          <g>
            <path d={`M${box.left} ${y(minQty)}H${width - box.right}`} stroke='var(--signal-text)' strokeWidth='1.25' strokeDasharray='5 4' />
            <text x={box.left + 4} y={y(minQty) - 5} fontSize='11.5' fill='var(--signal-text)' stroke='var(--background)' strokeWidth='4' paintOrder='stroke'>minimum {formatQty(minQty)}</text>
          </g>
        ) : null}
        <path d={path} fill='none' stroke='var(--foreground)' strokeWidth='1.75' strokeLinejoin='miter' />
        {active ? <g><path d={`M${x(active.at)} ${box.top}V${height - box.bottom}`} stroke='var(--foreground)' strokeWidth='1' /><rect x={x(active.at) - 3} y={y(active.qty) - 3} width='6' height='6' fill='var(--background)' stroke='var(--foreground)' strokeWidth='1.5' /></g> : null}
      </svg>
      </div>
      <figcaption className='min-h-5 text-xs text-muted-foreground'>
        {active ? <>{hover === 0 ? dates.day(active.at) : dates.when(active.at)}: <span className='font-mono text-foreground'>{formatQty(active.qty)} {unit}</span>{active.delta ? ` (${formatDelta(active.delta)})` : ''}</> : 'Point at the line to read a day.'}
      </figcaption>
    </figure>
  );
}

function niceStep(rough: number): number {
  const power = 10 ** Math.floor(Math.log10(Math.max(rough, 0.001)));
  const lead = rough / power;
  return (lead <= 1 ? 1 : lead <= 2 ? 2 : lead <= 5 ? 5 : 10) * power;
}
