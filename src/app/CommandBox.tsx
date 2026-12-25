import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { toast } from 'sonner';
import { newRequestId, useAct, useClient, useRead } from '~/client/client';
import { describeMovement } from '~/client/format';
import { Drawing } from '~/components/Drawing';
import { parseCommand, planCommand, type FoundItem, type KnownBin, type Plan } from '~/core/command';
import { messageOf } from '~/core/errors';
import { formatAmount, formatQty, unitName } from '~/core/qty';
import type { MovementRow } from '~/core/services/stock';
import { cn } from '~/lib/utils';
import { Arrow, Kbd, Signal, StockTag } from './ui';

export function useAppNavigate() {
  const navigate = useNavigate();
  const client = useClient();
  return (to: string, search: Record<string, string> = {}, options: { replace?: boolean } = {}) =>
    client.mode === 'try'
      ? navigate({ to: '/try/$', params: { _splat: to }, search, ...options })
      : navigate({ to: '/dashboard/$workspaceId/$', params: { workspaceId: client.workspaceId, _splat: to }, search, ...options });
}

function useDelayed<T>(value: T, ms: number): T {
  const [delayed, setDelayed] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDelayed(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return delayed;
}

/** Records the undo of a movement that was just made. */
export function useUndo() {
  const { act } = useAct();
  return async (movement: MovementRow) => {
    if (await act('stock.reverse', { requestId: newRequestId(), movementId: movement.id, note: 'Undone right away' })) toast('Undone with an opposite movement.');
  };
}

export type CommandDone = (movement: MovementRow, item: FoundItem) => void;

/**
 * The one box for everyday work. It previews what Enter would do, and never
 * guesses: when several items fit, the person picks one first.
 */
export function CommandBox({ variant = 'bar', onItem, onDone, text: controlled, onText }: {
  variant?: 'bar' | 'hero';
  /** Told which item the words point at, for lighting up a map. */
  onItem?: (item: FoundItem | null) => void;
  onDone?: CommandDone;
  text?: string;
  onText?: (text: string) => void;
}) {
  const client = useClient();
  const go = useAppNavigate();
  const { act } = useAct();
  const undo = useUndo();
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [ownText, setOwnText] = useState('');
  const text = controlled ?? ownText;
  const [isOpen, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [isSending, setSending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [last, setLast] = useState<{ movement: MovementRow; item: FoundItem } | null>(null);
  const [previous, setPrevious] = useState('');
  const request = useRef(newRequestId());
  const isHero = variant === 'hero';

  const parsed = parseCommand(text);
  const query = parsed.kind === 'search' ? parsed.query : parsed.kind === 'action' ? parsed.item : '';
  const delayed = useDelayed(query, 90);
  const plan = useRead('places.plan', {});
  const found = useRead('items.find', { q: delayed }, { enabled: delayed.length > 0, keep: true });
  const isSettled = delayed === query && !found.isPlaceholderData && found.data !== undefined;
  const items = query ? found.data ?? [] : [];
  const bins: KnownBin[] = plan.data?.bins ?? [];
  const binMatch = parsed.kind === 'search' ? plan.data?.bins.find((bin) => bin.code === parsed.query.toUpperCase()) : undefined;
  const outcome: Plan | null =
    parsed.kind === 'action' && plan.data && (isSettled || parsed.problem || (found.data && query))
      ? planCommand(parsed, items, bins, chosenId) : null;
  const highlighted = outcome?.status === 'ready' || outcome?.status === 'problem' ? outcome.item : items[active] ?? null;

  const change = (next: string) => {
    (onText ?? setOwnText)(next);
    setChosenId(null);
    setActive(0);
    setFailure(null);
    setLast(null);
    request.current = newRequestId();
    setOpen(true);
  };

  // A command typed for the person (an example) starts fresh too.
  const seen = useRef(controlled);
  useEffect(() => {
    if (controlled === undefined || controlled === seen.current) return;
    seen.current = controlled;
    setChosenId(null);
    setActive(0);
    setFailure(null);
    request.current = newRequestId();
  }, [controlled]);

  const itemKey = highlighted?.id ?? null;
  useEffect(() => { onItem?.(highlighted); }, [itemKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const clear = () => {
    seen.current = '';
    (onText ?? setOwnText)('');
    setChosenId(null);
    request.current = newRequestId();
  };

  const submit = async () => {
    if (parsed.kind === 'empty' || isSending) return;
    setSending(true);
    setFailure(null);
    try {
      // Fast typists press Enter before the preview arrives: look it up now.
      const matches = isSettled ? items : query ? await client.call('items.find', { q: query }) : [];
      if (parsed.kind === 'search') {
        if (binMatch) await go('shelves', { bin: binMatch.id });
        else if (matches[active]) await go(`items/${matches[active].id}`);
        else await go('items', { q: parsed.query });
        clear();
        setOpen(false);
        input.current?.blur();
        return;
      }
      const known = plan.data?.bins ?? (await client.call('places.plan', {})).bins;
      const next = planCommand(parsed, matches, known, chosenId);
      if (next.status === 'choose') {
        if (matches[active]) setChosenId(matches[active].id);
        return;
      }
      if (next.status === 'problem') {
        if (next.suggestion) change(next.suggestion);
        return;
      }
      const result = await act('stock.record', { ...next.input, requestId: request.current }, { quiet: true });
      if (!result) return;
      const movement = result.movements[0];
      setPrevious(text);
      clear();
      setLast({ movement, item: next.item });
      onDone?.(movement, next.item);
      if (!isHero) {
        setOpen(false);
        toast(`${describeMovement(movement)}.`, {
          description: `${next.item.sku}: ${formatQty(movement.before)} \u2192 ${formatQty(movement.after)} in ${movement.bin}`,
          action: { label: 'Undo', onClick: () => void undo(movement) }
        });
      }
    } catch (error) {
      setFailure(messageOf(error));
    } finally {
      setSending(false);
    }
  };

  const options = parsed.kind === 'search' || outcome?.status === 'choose' ? items : [];
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      void submit();
    } else if (event.key === 'ArrowDown' && options.length > 0) {
      event.preventDefault();
      setActive((active + 1) % options.length);
    } else if (event.key === 'ArrowUp') {
      if (options.length > 0) {
        event.preventDefault();
        setActive((active - 1 + options.length) % options.length);
      } else if (!text && previous) {
        event.preventDefault();
        change(previous);
      }
    } else if (event.key === 'Tab' && !event.shiftKey && outcome?.status === 'problem' && outcome.suggestion) {
      event.preventDefault();
      change(outcome.suggestion);
    } else if (event.key === 'Escape') {
      if (text) change('');
      setOpen(false);
      if (!text) input.current?.blur();
    }
  };

  const showPanel = isHero || (isOpen && parsed.kind !== 'empty');
  return (
    <div className='relative w-full' onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <div className={cn('flex items-center border border-rule-strong bg-background focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-ring', isHero ? 'h-14 md:h-16' : 'h-10')}>
        <svg viewBox='0 0 12 12' aria-hidden className={cn('ml-3 size-3 shrink-0', isHero && 'md:ml-5 md:size-3.5')} fill='none' stroke='currentColor' strokeWidth='1.8'><path d='M3 1l5 5-5 5' /></svg>
        <input
          ref={input} data-command-box={isHero ? undefined : ''} role='combobox' aria-expanded={showPanel} aria-controls={listId} aria-autocomplete='list'
          aria-activedescendant={options[active] ? `${listId}-${active}` : undefined}
          aria-label='Command: take, receive, move or set stock, or find an item'
          placeholder={isHero ? 'take 4 chain-11' : 'take 4 chain-11, or find an item'}
          autoComplete='off' autoCapitalize='none' autoCorrect='off' spellCheck={false} enterKeyHint='go'
          className={cn('h-full w-full min-w-0 bg-transparent px-2.5 font-mono outline-none placeholder:text-muted-foreground focus-visible:outline-none', isHero ? 'text-lg md:px-4 md:text-2xl' : 'text-base md:text-sm')}
          value={text} onChange={(event) => change(event.target.value)} onFocus={() => setOpen(true)} onKeyDown={onKeyDown}
        />
        {text && isHero ? (
          <button type='button' disabled={isSending} onClick={() => void submit()} className='mr-2 h-10 shrink-0 bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-60 md:mr-3 md:px-5'>
            {parsed.kind === 'search' ? 'Open' : 'Apply'}
          </button>
        ) : !text && !isHero ? <span className='mr-2 hidden text-muted-foreground md:block'><Kbd>/</Kbd></span> : null}
      </div>

      {showPanel ? (
        <div
          id={listId} role={options.length > 0 ? 'listbox' : undefined} aria-label={options.length > 0 ? 'Matching items' : undefined} aria-live='polite'
          onMouseDown={(event) => event.preventDefault()}
          className={cn('bg-background', isHero ? 'min-h-[7.25rem] border-x border-b border-rule-strong' : 'absolute inset-x-0 top-full z-40 -mt-px max-h-[70dvh] overflow-y-auto border border-rule-strong shadow-md')}
        >
          {failure ? <Message><span className='font-medium text-destructive'>{failure}</span></Message>
            : options.length > 0 ? (
              <>
                {parsed.kind === 'action' ? <p className='border-b px-4 py-1.5 text-sm text-muted-foreground'>Which one?</p> : null}
                {options.map((item, index) => (
                  <Option key={item.id} id={`${listId}-${index}`} item={item} bins={bins} isActive={index === active} onHover={() => setActive(index)}
                    onPick={() => { if (parsed.kind === 'search') void go(`items/${item.id}`).then(() => { clear(); setOpen(false); }); else { setChosenId(item.id); input.current?.focus(); } }} />
                ))}
              </>
            )
            : outcome?.status === 'ready' ? <Ready plan={outcome} isHero={isHero} isSending={isSending} onApply={() => void submit()} />
            : outcome?.status === 'problem' && (parsed.kind !== 'action' || parsed.problem || isSettled) ? (
              <Message>
                <span>{outcome.message}</span>
                {outcome.suggestion ? <button type='button' className='ml-3 inline-flex items-center gap-2 font-mono underline underline-offset-3' onClick={() => { change(outcome.suggestion!); input.current?.focus(); }}>{outcome.suggestion} <Kbd>tab</Kbd></button> : null}
              </Message>
            )
            : binMatch ? <Message>Enter opens bin <span className='font-mono font-bold'>{binMatch.code}</span>, {binMatch.name || 'no name'}.</Message>
            : parsed.kind === 'search' && isSettled ? <Message>Nothing matches “{parsed.query}”. To record stock, start with take, receive, move or set.</Message>
            : last ? <Done last={last} onUndo={() => { void undo(last.movement); setLast(null); }} />
            : isHero && parsed.kind === 'empty' ? <Message className='text-muted-foreground'>Type a command or pick one below. You’ll see the count before and after, then Enter applies it.</Message>
            : <Message className='text-muted-foreground'>Looking it up…</Message>}
        </div>
      ) : null}
    </div>
  );
}

function Message({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('px-4 py-3 text-sm md:px-5', className)}>{children}</div>;
}

function Option({ item, bins, isActive, onPick, onHover, id }: { item: FoundItem; bins: KnownBin[]; isActive: boolean; onPick: () => void; onHover: () => void; id: string }) {
  const places = item.levels.map((level) => bins.find((bin) => bin.id === level.binId)?.code).filter(Boolean).join(' ');
  return (
    <div id={id} role='option' aria-selected={isActive} onClick={onPick} onMouseMove={onHover} className='flex cursor-pointer items-center gap-3 border-b px-3 py-2 text-sm last:border-b-0 aria-selected:bg-accent md:px-4'>
      <Drawing name={item.drawing} className='h-6 w-8 shrink-0 [--fine-line:0.4] [--main-line:1]' />
      <span className='w-28 shrink-0 truncate font-mono md:w-32'>{item.sku}</span>
      <span className='min-w-0 flex-1 truncate text-muted-foreground'>{item.name}</span>
      <StockTag onHand={item.onHand} minQty={item.minQty} />
      <span className='hidden font-mono text-muted-foreground sm:block'>{places}</span>
      <span className='w-14 shrink-0 text-right font-mono font-bold'>{formatQty(item.onHand)}</span>
    </div>
  );
}

function BeforeAfter({ code, before, after, isHero }: { code: string; before: number; after: number; isHero: boolean }) {
  return (
    <span className='flex items-baseline gap-2 font-mono whitespace-nowrap'>
      <span className='border border-current px-1 text-sm leading-5'>{code}</span>
      <span className={cn('flex items-baseline gap-2 tabular-nums', isHero ? 'text-2xl md:text-3xl' : 'text-xl')}>
        <span className='text-muted-foreground'>{formatQty(before)}</span>
        <Arrow className='self-center text-muted-foreground' />
        <span className='font-bold'>{formatQty(after)}</span>
      </span>
    </span>
  );
}

function Ready({ plan, isHero, isSending, onApply }: { plan: Extract<Plan, { status: 'ready' }>; isHero: boolean; isSending: boolean; onApply: () => void }) {
  const { item, bin, before, after, other, totalAfter } = plan;
  const isLow = totalAfter < item.minQty;
  return (
    <div className={cn('flex items-center gap-4 px-4', isHero ? 'min-h-[7.25rem] py-3 md:gap-6 md:px-5' : 'py-3')}>
      <Drawing name={item.drawing} className={cn('shrink-0', isHero ? 'hidden h-20 w-27 sm:block' : 'h-10 w-13')} />
      <div className='min-w-0 flex-1'>
        <p className='truncate text-sm'><span className='font-mono font-bold'>{item.sku}</span> <span className='text-muted-foreground'>{item.name}</span></p>
        <div className='mt-1.5 flex flex-wrap items-baseline gap-x-6 gap-y-1'>
          <BeforeAfter code={bin.code} before={before} after={after} isHero={isHero} />
          {other ? <BeforeAfter code={other.bin.code} before={other.before} after={other.after} isHero={isHero} /> : null}
        </div>
        <p className='mt-1.5 flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground'>
          <span>{formatAmount(totalAfter, item.unit)} in all bins</span>
          {isLow ? <Signal>{totalAfter === 0 ? 'OUT' : `BELOW ${formatQty(item.minQty)}`}</Signal> : null}
        </p>
      </div>
      {!isHero ? (
        <button type='button' disabled={isSending} onClick={onApply} className='flex h-9 shrink-0 items-center gap-2 bg-primary px-3 text-sm font-medium text-primary-foreground disabled:opacity-60'>
          Apply <span className='hidden md:inline'><Kbd>↵</Kbd></span>
        </button>
      ) : null}
    </div>
  );
}

function Done({ last, onUndo }: { last: { movement: MovementRow; item: FoundItem }; onUndo: () => void }) {
  const { movement, item } = last;
  return (
    <div className='flex min-h-[7.25rem] items-center gap-4 px-4 py-3 md:gap-6 md:px-5'>
      <Drawing name={item.drawing} className='hidden h-20 w-27 shrink-0 sm:block' />
      <div className='min-w-0 flex-1'>
        <p className='text-sm font-medium'>{describeMovement(movement)}. <span className='font-normal text-muted-foreground'>Recorded in the history.</span></p>
        <p className='mt-1.5 flex items-baseline gap-2 font-mono text-2xl tabular-nums md:text-3xl'>
          <span className='self-center border border-current px-1 text-sm leading-5'>{movement.bin}</span>
          <span key={movement.id} className='count-changed px-1 font-bold'>{formatQty(movement.after)}</span>
          <span className='text-sm text-muted-foreground'>{unitName(movement.after, item.unit)}</span>
        </p>
      </div>
      <button type='button' onClick={onUndo} className='h-9 shrink-0 border border-input px-3 text-sm font-medium hover:bg-muted'>Undo</button>
    </div>
  );
}
