import { useCallback, useEffect, useRef, useState } from 'react';
import { newRequestId, useAct, useClient, useRead } from '~/client/client';
import { loadDecoder } from '~/client/decoder';
import { Drawing } from '~/components/Drawing';
import { readScan } from '~/core/barcode';
import type { FoundItem } from '~/core/command';
import { AppError, messageOf } from '~/core/errors';
import { decimalsOf, formatAmount, formatDelta, formatQty, unitName } from '~/core/qty';
import type { MovementRow } from '~/core/services/stock';
import { cn } from '~/lib/utils';
import type { ScreenProps } from '../App';
import { AppLink, Signal, useChanged } from '../ui';

type Camera = 'starting' | 'on' | 'denied' | 'missing';
/** Taps are gathered for a moment, so five taps make one movement. */
const SETTLE = 900;

export default function Scan(_: ScreenProps) {
  const client = useClient();
  const plan = useRead('places.plan', {});
  const video = useRef<HTMLVideoElement>(null);
  const [camera, setCamera] = useState<Camera>('starting');
  const [attempt, setAttempt] = useState(0);
  const [item, setItem] = useState<FoundItem | null>(null);
  const [atBin, setAtBin] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [isFlashing, setFlashing] = useState(false);
  const flush = useRef<() => Promise<void>>(async () => undefined);
  const bins = plan.data?.bins ?? [];

  const onCode = useCallback(async (text: string) => {
    const scan = readScan(text);
    navigator.vibrate?.(35);
    setFlashing(true);
    setTimeout(() => setFlashing(false), 220);
    await flush.current();
    try {
      if (scan.kind === 'bin') {
        const bin = (await client.call('places.plan', {})).bins.find((entry) => entry.code === scan.code);
        setMessage(bin ? `At ${bin.code}. Scan the items here.` : `There\u2019s no bin ${scan.code}.`);
        if (bin) { setAtBin(bin.id); setItem(null); }
        return;
      }
      const found = await client.call('items.find', { q: scan.code, limit: 6 });
      const match = found.find((entry) => entry.exact) ?? (found.length === 1 ? found[0] : null);
      setItem(match);
      setMessage(match ? null : found.length > 1 ? `${found.length} items match \u201c${scan.code}\u201d. Type more of the SKU.` : `No item has the code ${scan.code}.`);
    } catch (error) {
      setMessage(messageOf(error));
    }
  }, [client]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let isStopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    let last = { text: '', at: 0 };
    void (async () => {
      setCamera('starting');
      if (!navigator.mediaDevices?.getUserMedia) return setCamera('missing');
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      } catch (error) {
        return setCamera((error as DOMException).name === 'NotFoundError' || (error as DOMException).name === 'NotReadableError' ? 'missing' : 'denied');
      }
      if (isStopped) return stream.getTracks().forEach((track) => track.stop());
      const element = video.current!;
      element.srcObject = stream;
      await element.play().catch(() => undefined);
      setCamera('on');
      const { kind, decode } = await loadDecoder();
      element.dataset.decoder = kind;
      const look = async () => {
        if (isStopped) return;
        if (element.videoWidth > 0 && !document.hidden) {
          const scale = Math.min(1, 1280 / Math.max(element.videoWidth, element.videoHeight));
          canvas.width = Math.round(element.videoWidth * scale);
          canvas.height = Math.round(element.videoHeight * scale);
          context.drawImage(element, 0, 0, canvas.width, canvas.height);
          const text = await decode(canvas).catch(() => null);
          const now = performance.now();
          if (text && !isStopped) {
            // The same label stays in view for a while: count it as one scan.
            if (text !== last.text || now - last.at > 1800) void onCode(text);
            last = { text, at: now };
          }
        }
        timer = setTimeout(look, 90);
      };
      void look();
    })().catch(() => setCamera('missing'));
    return () => {
      isStopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [onCode, attempt]);

  const bin = bins.find((entry) => entry.id === atBin);
  return (
    <main className='dark fixed inset-0 flex flex-col overflow-hidden bg-black text-white'>
      <h1 className='sr-only'>Scan</h1>
      <div className='relative min-h-0 flex-1'>
        <video ref={video} playsInline muted className={cn('absolute inset-0 size-full object-cover', camera !== 'on' && 'invisible')} />
        <div className='absolute inset-x-0 top-0 flex items-center justify-between gap-3 bg-black/55 px-4 py-2'>
          <AppLink to='' className='grid h-10 place-items-center text-sm font-medium underline-offset-3 hover:underline'>Done</AppLink>
          <p className='truncate text-sm'>{bin ? <>At <span className='font-mono font-bold'>{bin.code}</span> <button type='button' className='ml-1 h-10 px-2 underline underline-offset-3' onClick={() => setAtBin(null)}>Clear</button></> : client.name}</p>
        </div>
        {camera === 'on' ? (
          <svg viewBox='0 0 100 60' className={cn('pointer-events-none absolute top-1/2 left-1/2 w-[min(78%,24rem)] -translate-x-1/2 -translate-y-1/2 transition-opacity', isFlashing ? 'opacity-100' : 'opacity-80')} fill={isFlashing ? 'rgb(255 255 255 / .35)' : 'none'} stroke='#fff' strokeWidth='1.2' aria-hidden>
            <path d='M1 12V1h13M86 1h13v11M99 48v11H86M14 59H1V48' fill='none' />{isFlashing ? <rect x='1' y='1' width='98' height='58' stroke='none' /> : null}
          </svg>
        ) : (
          <div className='absolute inset-0 grid place-items-center px-8'>
            {camera === 'starting' ? <p role='status'>Starting the camera…</p> : (
              <div className='max-w-xs'>
                <p className='text-lg font-semibold'>{camera === 'denied' ? 'The camera is blocked' : 'No camera found'}</p>
                <p className='mt-1 text-sm text-white/75'>{camera === 'denied' ? 'Allow the camera for this site in your browser\u2019s settings, or type the code below. Pictures never leave this device.' : 'Type the code below, or use a USB scanner.'}</p>
                <button type='button' className='mt-4 h-10 border border-white px-4 text-sm font-medium' onClick={() => setAttempt(attempt + 1)}>Try the camera again</button>
              </div>
            )}
          </div>
        )}
      </div>
      <div className='relative z-10 border-t border-rule-strong bg-background pb-[env(safe-area-inset-bottom)] text-foreground' aria-live='polite'>
        <div className='mx-auto max-w-lg'>
        {item ? <Changer key={item.id} item={item} bins={bins} atBin={atBin} flush={flush} onClose={() => setItem(null)} />
          : <p className='px-5 pt-4 text-sm'>{message ?? 'Point the camera at an item or bin label.'}</p>}
        <TypeCode onCode={onCode} />
        </div>
      </div>
    </main>
  );
}

function TypeCode({ onCode }: { onCode: (code: string) => Promise<void> }) {
  const [text, setText] = useState('');
  return (
    <form className='flex gap-2 p-4' onSubmit={(event) => { event.preventDefault(); if (text.trim()) void onCode(text); setText(''); }}>
      <input className='field h-11 font-mono text-base!' aria-label='Type a barcode or SKU' placeholder='Or type a barcode or SKU' autoComplete='off' autoCapitalize='characters' spellCheck={false} enterKeyHint='search' value={text} onChange={(event) => setText(event.target.value)} />
      <button type='submit' className='h-11 shrink-0 border border-input px-4 text-sm font-medium'>Find</button>
    </form>
  );
}

function Changer({ item, bins, atBin, flush, onClose }: { item: FoundItem; bins: { id: string; code: string; name: string }[]; atBin: string | null; flush: React.RefObject<() => Promise<void>>; onClose: () => void }) {
  const { act } = useAct();
  const stocked = [...item.levels].sort((a, b) => b.qty - a.qty);
  const at = (binId: string) => item.levels.find((level) => level.binId === binId)?.qty ?? 0;
  const [binId, setBinId] = useState(atBin ?? (item.homeBinId && at(item.homeBinId) > 0 ? item.homeBinId : stocked[0]?.binId ?? item.homeBinId ?? bins[0]?.id ?? ''));
  const [levels, setLevels] = useState(() => new Map(item.levels.map((level) => [level.binId, level.qty])));
  const [total, setTotal] = useState(item.onHand);
  const [pending, setPending] = useState(0);
  const steps = decimalsOf(item.unit) ? [250, 1000, 5000] : [1000, 5000, 10_000];
  const [step, setStep] = useState(decimalsOf(item.unit) ? steps[1] : steps[0]);
  const [status, setStatus] = useState<{ text: string; movement?: MovementRow; isError?: boolean } | null>(null);
  const work = useRef({ pending: 0, binId, timer: undefined as ReturnType<typeof setTimeout> | undefined });
  const saved = levels.get(binId) ?? 0;
  const shown = saved + pending;
  const changed = useChanged(shown);
  const bin = bins.find((entry) => entry.id === binId);

  const commit = useCallback(async () => {
    clearTimeout(work.current.timer);
    const { pending: delta, binId: target } = work.current;
    if (delta === 0) return;
    work.current.pending = 0;
    try {
      const result = await act('stock.record', { type: delta < 0 ? 'take' : 'receive', requestId: newRequestId(), itemId: item.id, binId: target, qty: Math.abs(delta) }, { quiet: true });
      const movement = result!.movements[0];
      setLevels((current) => new Map(current).set(target, movement.after));
      setTotal((current) => current + movement.delta);
      setStatus({ text: `Saved ${formatDelta(movement.delta)}`, movement });
    } catch (error) {
      setStatus({ text: error instanceof AppError ? error.message : messageOf(error), isError: true });
    }
    setPending((current) => current - delta);
  }, [act, item.id]);

  // The next scan, and leaving the screen, save what is still open.
  useEffect(() => {
    flush.current = commit;
    return () => { void commit(); };
  }, [commit, flush]);

  const tap = (delta: number) => {
    if (shown + delta < 0) {
      setStatus({ text: `Only ${formatAmount(shown, item.unit)} in ${bin?.code}.`, isError: true });
      return;
    }
    navigator.vibrate?.(12);
    work.current.pending += delta;
    work.current.binId = binId;
    setPending((current) => current + delta);
    setStatus(null);
    clearTimeout(work.current.timer);
    work.current.timer = setTimeout(() => void commit(), SETTLE);
  };
  const totalNow = total + pending;
  const big = 'grid h-24 place-items-center border border-foreground active:bg-foreground active:text-background';
  return (
    <div className='overflow-hidden'><div className='slide-up px-4 pt-4'>
      <div className='flex items-start gap-3'>
        <Drawing name={item.drawing} className='h-12 w-16 shrink-0' />
        <div className='min-w-0 flex-1'><p className='truncate font-mono font-bold'>{item.sku}</p><p className='truncate text-sm text-muted-foreground'>{item.name}</p></div>
        <button type='button' className='-mt-1 h-10 px-2 text-sm underline underline-offset-3' onClick={onClose}>Close</button>
      </div>
      <div className='mt-3 grid grid-cols-[1fr_1.1fr_1fr] items-center gap-3'>
        <button type='button' className={big} aria-label={`Take ${formatAmount(step, item.unit)}`} onClick={() => tap(-step)}><svg viewBox='0 0 24 24' className='size-10' stroke='currentColor' strokeWidth='2.5' aria-hidden><path d='M3 12h18' /></svg></button>
        <div className='text-center'>
          <p className={cn('mx-auto w-fit px-2 font-mono text-5xl leading-none font-bold tabular-nums', changed && 'count-changed')}>{formatQty(shown)}</p>
          <p className='mt-1.5 text-xs text-muted-foreground'>{unitName(shown, item.unit)} in {bin?.code ?? 'no bin'}{pending ? <b className='ml-1 text-foreground'>{formatDelta(pending)}</b> : null}</p>
        </div>
        <button type='button' className={big} aria-label={`Add ${formatAmount(step, item.unit)}`} onClick={() => tap(step)}><svg viewBox='0 0 24 24' className='size-10' stroke='currentColor' strokeWidth='2.5' aria-hidden><path d='M3 12h18M12 3v18' /></svg></button>
      </div>
      <div className='mt-3 flex items-center justify-between gap-3'>
        <div role='group' aria-label='Step' className='flex'>{steps.map((size) => <button key={size} type='button' aria-pressed={size === step} onClick={() => setStep(size)} className='h-10 min-w-11 border border-l-0 border-input px-2 font-mono text-sm first:border-l aria-pressed:bg-primary aria-pressed:text-primary-foreground'>{formatQty(size)}</button>)}</div>
        <select className='field h-10 w-28 font-mono' aria-label='Bin' value={binId} onChange={async (event) => { const next = event.target.value; await commit(); setBinId(next); }}>{bins.map((entry) => <option key={entry.id} value={entry.id}>{entry.code}{levels.get(entry.id) ? ` (${formatQty(levels.get(entry.id)!)})` : ''}</option>)}</select>
      </div>
      <div className='mt-2 flex min-h-8 items-center justify-between gap-3 text-sm'>
        <span className={status?.isError ? 'text-destructive' : undefined}>{status?.text ?? (pending ? 'Saving…' : 'Tap to change. Scan the next item any time.')}
          {status?.movement ? <button type='button' className='ml-3 h-8 underline underline-offset-3' onClick={async () => {
            const movement = status.movement!;
            if (!(await act('stock.reverse', { requestId: newRequestId(), movementId: movement.id, note: 'Undone right away' }))) return;
            setLevels((current) => new Map(current).set(movement.binId, (current.get(movement.binId) ?? 0) - movement.delta));
            setTotal((current) => current - movement.delta);
            setStatus({ text: 'Undone.' });
          }}>Undo</button> : null}</span>
        {totalNow < item.minQty ? <Signal>{totalNow === 0 ? 'OUT' : `BELOW ${formatQty(item.minQty)}`}</Signal> : null}
      </div>
    </div></div>
  );
}
