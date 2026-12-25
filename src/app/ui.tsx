import { Link } from '@tanstack/react-router';
import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { useClient } from '~/client/client';
import { Button } from '~/components/ui/button';
import { formatQty } from '~/core/qty';
import { messageOf } from '~/core/errors';
import { cn } from '~/lib/utils';
import { useExplain } from './explain';

/** Links mark themselves current only on their own page, not on pages below it. */
const exact = { exact: true };

/** A link inside the app that works in a workspace and in try mode. */
export function AppLink({ to, search, ...props }: { to: string; search?: Record<string, string> } & Omit<ComponentProps<'a'>, 'href'>) {
  const client = useClient();
  return client.mode === 'try'
    ? <Link to='/try/$' params={{ _splat: to }} search={search ?? {}} activeOptions={exact} {...props} />
    : <Link to='/dashboard/$workspaceId/$' params={{ workspaceId: client.workspaceId, _splat: to }} search={search ?? {}} activeOptions={exact} {...props} />;
}

// The server has no layout to measure.
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export const linkClass = 'underline decoration-border decoration-1 underline-offset-3 hover:decoration-foreground';

/** Black on orange, like a shelf tag. Only for things that need action. */
export function Signal({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn('inline-block bg-signal px-1.5 font-mono text-xs leading-5 font-bold whitespace-nowrap text-signal-foreground', className)}>{children}</span>;
}

export function StockTag({ onHand, minQty }: { onHand: number; minQty: number }) {
  if (onHand === 0) return <Signal>OUT</Signal>;
  if (onHand < minQty) return <Signal>LOW</Signal>;
  return null;
}

/** Adds a short highlight when a number on screen changes. */
export function useChanged(value: unknown): boolean {
  const last = useRef(value);
  const [changed, setChanged] = useState(false);
  useEffect(() => {
    if (last.current === value) return;
    const isFirst = last.current === undefined;
    last.current = value;
    if (isFirst) return;
    setChanged(true);
    const timer = setTimeout(() => setChanged(false), 950);
    return () => clearTimeout(timer);
  }, [value]);
  return changed;
}

/** A count that explains itself: click it to see the movements behind it. */
export function Count({ value, itemId, binId, sku, unit, className }: { value: number; itemId: string; binId?: string; sku: string; unit?: string; className?: string }) {
  const explain = useExplain();
  const changed = useChanged(value);
  return (
    <button
      type='button'
      title='See the movements behind this count'
      aria-label={`${formatQty(value)}${unit ? ` ${unit}` : ''} of ${sku}. See the movements behind this count.`}
      onClick={(event) => {
        event.stopPropagation();
        explain({ itemId, binId });
      }}
      className={cn('-mx-1 px-1 font-mono tabular-nums underline decoration-muted-foreground/60 decoration-dotted underline-offset-3 hover:bg-foreground hover:text-background hover:no-underline', changed && 'count-changed', className)}
    >
      {formatQty(value)}
      {unit ? <span className='text-[0.86em] opacity-70'> {unit}</span> : null}
    </button>
  );
}

/** The width of an element in pixels, so drawings keep their text at one size. */
export function useWidth(initial: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(initial);
  useBrowserLayoutEffect(() => {
    const element = ref.current!;
    const measure = () => setWidth(element.clientWidth || initial);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [initial]);
  return { ref, width };
}

export function Arrow({ className }: { className?: string }) {
  return (
    <svg viewBox='0 0 24 12' className={cn('inline-block h-[0.5em] w-[1em] shrink-0', className)} fill='none' stroke='currentColor' strokeWidth='1.6' aria-label='to' role='img'>
      <path d='M0 6h22M17 1l5 5-5 5' />
    </svg>
  );
}

export function Page({ title, note, actions, children, wide = true }: { title: ReactNode; note?: ReactNode; actions?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <div className='mx-auto w-full max-w-[1440px] px-4 pt-5 pb-28 md:px-6 md:pt-7 md:pb-16'>
      <div className={wide ? undefined : 'max-w-[812px]'}>
      <header className='mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3'>
        <div className='min-w-0'>
          <h1 className='text-2xl leading-8 tracking-tight text-balance'>{title}</h1>
          {note ? <p className='mt-0.5 text-sm text-muted-foreground'>{note}</p> : null}
        </div>
        {actions ? <div className='no-print flex flex-wrap items-center gap-2'>{actions}</div> : null}
      </header>
      {children}
      </div>
    </div>
  );
}

export function SectionTitle({ children, aside, id }: { children: ReactNode; aside?: ReactNode; id?: string }) {
  return (
    <div className='mb-1 flex items-baseline justify-between gap-4'>
      <h2 id={id} className='text-base leading-6'>{children}</h2>
      {aside ? <div className='text-sm text-muted-foreground'>{aside}</div> : null}
    </div>
  );
}

/** Ruled lines that stand in for table rows while they load. */
export function Loading({ rows = 8, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div role='status' aria-label={label} className='animate-pulse border-t border-rule-strong'>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className='flex h-9 items-center gap-6 border-b'>
          <span className='h-2.5 w-20 bg-secondary' />
          <span className='h-2.5 bg-secondary' style={{ width: `${28 + ((i * 37) % 30)}%` }} />
          <span className='ml-auto h-2.5 w-10 bg-secondary' />
        </div>
      ))}
    </div>
  );
}

export function Failed({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <div role='alert' className='border-y border-rule-strong py-8'>
      <p className='font-semibold'>This didn’t load.</p>
      <p className='mt-1 text-sm text-muted-foreground'>{messageOf(error)}</p>
      {retry ? <Button variant='outline' className='mt-4' onClick={retry}>Try again</Button> : null}
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className='border-y border-rule-strong py-10'>
      <p className='font-semibold'>{title}</p>
      {children ? <div className='mt-1 max-w-prose text-sm text-muted-foreground'>{children}</div> : null}
      {action ? <div className='mt-4 flex flex-wrap gap-2'>{action}</div> : null}
    </div>
  );
}

/** Shows loading and error states, then the data. */
export function Await<T>({ query, rows, children }: { query: UseQueryResult<T>; rows?: number; children: (data: T) => ReactNode }) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.error) return <Failed error={query.error} retry={() => void query.refetch()} />;
  return <Loading rows={rows} />;
}

export function Field({ label, hint, error, children, className }: { label: ReactNode; hint?: ReactNode; error?: string | null; children: (id: string, describedBy: string | undefined) => ReactNode; className?: string }) {
  const id = useId();
  const described = error || hint ? `${id}-hint` : undefined;
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <label htmlFor={id} className='text-sm font-medium'>{label}</label>
      {children(id, described)}
      {error ? <p id={described} className='text-sm text-destructive'>{error}</p> : hint ? <p id={described} className='text-xs leading-4 text-muted-foreground'>{hint}</p> : null}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className='inline-flex h-5 min-w-5 items-center justify-center border border-current/35 px-1 font-mono text-xs leading-none'>{children}</kbd>;
}

/** Underlined tabs for switching a list's view. */
export function Tabs<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (value: T) => void; label: string }) {
  return (
    <div role='group' aria-label={label} className='-mx-1 flex max-w-full overflow-x-auto px-1 py-1'>
      {options.map((option) => (
        <button
          key={option.value} type='button' aria-pressed={option.value === value} onClick={() => onChange(option.value)}
          className='h-8 shrink-0 border-b-2 border-transparent px-2.5 text-sm text-muted-foreground first:pl-0 hover:text-foreground aria-pressed:border-foreground aria-pressed:font-medium aria-pressed:text-foreground'
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
