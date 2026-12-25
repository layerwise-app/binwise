import { Dialog as Primitive } from 'radix-ui';
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { newRequestId, useAct, useCan, useClient, useDates, useRead } from '~/client/client';
import { describeMovement, mergeMoves, plural } from '~/client/format';
import { Button } from '~/components/ui/button';
import type { Output } from '~/core/api';
import { formatAmount, formatDelta, formatQty } from '~/core/qty';
import type { MovementRow } from '~/core/services/stock';
import { AppLink, Failed, linkClass, Loading, StockTag } from './ui';

type Subject = { itemId: string; binId?: string };
const ExplainContext = createContext<(subject: Subject) => void>(() => undefined);
export const useExplain = () => useContext(ExplainContext);

/** One panel for the whole app that answers "why is this number what it is?" */
export function ExplainProvider({ children }: { children: ReactNode }) {
  const [subject, setSubject] = useState<Subject | null>(null);
  const open = useCallback((next: Subject) => setSubject(next), []);
  return (
    <ExplainContext value={open}>
      {children}
      <Primitive.Root open={subject !== null} onOpenChange={(isOpen) => !isOpen && setSubject(null)}>
        <Primitive.Portal>
          <Primitive.Overlay className='fixed inset-0 z-50 bg-black/30' />
          <Primitive.Content
            aria-describedby={undefined}
            className='slide-in fixed inset-x-0 bottom-0 z-50 flex max-h-[88dvh] flex-col border-t border-rule-strong bg-background outline-none md:inset-y-0 md:right-0 md:left-auto md:max-h-none md:w-[34rem] md:border-t-0 md:border-l'
          >
            {subject ? <Explanation key={`${subject.itemId} ${subject.binId}`} subject={subject} onSubject={setSubject} /> : null}
          </Primitive.Content>
        </Primitive.Portal>
      </Primitive.Root>
    </ExplainContext>
  );
}

function Explanation({ subject, onSubject }: { subject: Subject; onSubject: (subject: Subject | null) => void }) {
  const client = useClient();
  const [before, setBefore] = useState<number[]>([]);
  const query = useRead('stock.explain', { ...subject, before: before.at(-1) }, { keep: true });
  const newest = useRead('stock.explain', subject);
  const { data } = query;
  const total = newest.data ?? data;
  return (
    <>
      <div className='flex items-start justify-between gap-4 border-b border-rule-strong px-5 py-4'>
        <div className='min-w-0'>
          <Primitive.Title className='text-base leading-6 font-semibold'>
            {total ? (
              <>
                Why <span className='font-mono'>{total.item.sku}</span>{subject.binId ? <> in <span className='font-mono'>{total.item.bin}</span></> : null} is{' '}
                <span className='font-mono'>{formatAmount(total.qty, total.item.unit)}</span>
              </>
            ) : 'Why this count'}
          </Primitive.Title>
          {total ? (
            <p className='mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground'>
              <AppLink to={`items/${subject.itemId}`} className={linkClass} onClick={() => onSubject(null)}>{total.item.name}</AppLink>
              {subject.binId ? (
                <button type='button' className={linkClass} onClick={() => onSubject({ itemId: subject.itemId })}>All bins: {formatQty(total.item.onHand)}</button>
              ) : <StockTag onHand={total.item.onHand} minQty={total.item.minQty} />}
            </p>
          ) : null}
        </div>
        <Primitive.Close asChild><Button variant='outline' size='sm'>Close</Button></Primitive.Close>
      </div>
      <div className='min-h-0 flex-1 overflow-y-auto px-5 pt-3 pb-6'>
        {data ? <Ledger data={data} userId={client.user.id} /> : query.error ? <Failed error={query.error} retry={() => void query.refetch()} /> : <Loading rows={10} />}
        {data && (data.earlier.count > 0 || before.length > 0) ? (
          <div className='mt-4 flex gap-2'>
            {before.length > 0 ? <Button variant='outline' size='sm' onClick={() => setBefore(before.slice(0, -1))}>Newer</Button> : null}
            {data.earlier.count > 0 ? <Button variant='outline' size='sm' onClick={() => setBefore([...before, data.movements.at(-1)!.seq])}>Older</Button> : null}
          </div>
        ) : null}
      </div>
    </>
  );
}

function Ledger({ data, userId }: { data: Output<'stock.explain'>; userId: string }) {
  // Work forward from what came before this page, so every row has its running total.
  let running = data.earlier.total;
  const steps = data.item.bin ? data.movements.map((movement) => ({ movement, delta: movement.delta })) : mergeMoves(data.movements);
  const rows = steps.reverse().map((step) => ({ ...step, total: (running += step.delta) })).reverse();
  if (rows.length === 0) return <p className='py-6 text-sm text-muted-foreground'>Nothing has moved yet, so the count is zero.</p>;
  return (
    <table className='grid-table'>
      <thead><tr><th>What happened</th><th className='num'>Change</th><th className='num'>Total</th></tr></thead>
      <tbody>
        {rows.map(({ movement, delta, total }) => (
          <tr key={movement.id} className='align-top'>
            <td className='align-top!'>
              <MovementText movement={movement} userId={userId} />
            </td>
            <td className='num align-top!'>{formatDelta(delta)}</td>
            <td className='num align-top! font-bold'>{formatQty(total)}</td>
          </tr>
        ))}
        {data.earlier.count > 0 ? (
          <tr>
            <td className='text-muted-foreground'>{plural(data.earlier.count, 'earlier movement')}</td>
            <td className='num text-muted-foreground'>{formatDelta(data.earlier.total)}</td>
            <td className='num text-muted-foreground'>{formatQty(data.earlier.total)}</td>
          </tr>
        ) : null}
      </tbody>
    </table>
  );
}

/** A movement in words, with who, when, why, and the way to correct it. */
export function MovementText({ movement, userId, showItem = false }: { movement: MovementRow; userId: string; showItem?: boolean }) {
  const isManager = useCan('manager');
  const dates = useDates();
  const [isCorrecting, setCorrecting] = useState(false);
  const canCorrect = !movement.reversesId && !movement.reversedById && (isManager || movement.userId === userId);
  return (
    <div className='min-w-0'>
      <span className={movement.reversedById ? 'text-muted-foreground line-through' : undefined}>
        {describeMovement(movement)}
      </span>
      {showItem ? <> · <AppLink to={`items/${movement.itemId}`} className={`font-mono ${linkClass}`}>{movement.sku}</AppLink></> : null}
      <div className='text-xs leading-4 text-muted-foreground'>
        <span title={dates.full(movement.createdAt)}>{dates.when(movement.createdAt)}</span> · {movement.userName}
        {movement.reason && movement.reason !== 'Correction' ? <> · {movement.reason}</> : null}
        {movement.note ? <> · {movement.note}</> : null}
        {movement.reversedById ? <> · Corrected</> : null}
        {canCorrect && !isCorrecting ? <> · <button type='button' className={linkClass} onClick={() => setCorrecting(true)}>Correct</button></> : null}
      </div>
      {isCorrecting ? <CorrectForm movement={movement} onDone={() => setCorrecting(false)} /> : null}
    </div>
  );
}

function CorrectForm({ movement, onDone }: { movement: MovementRow; onDone: () => void }) {
  const { act, isBusy } = useAct();
  const [note, setNote] = useState('');
  const [requestId] = useState(newRequestId);
  return (
    <form
      className='mt-2 mb-1 flex flex-wrap gap-2'
      onSubmit={async (event) => {
        event.preventDefault();
        if (!(await act('stock.reverse', { requestId, movementId: movement.id, note: note.trim() || undefined }))) return;
        toast('Corrected with an opposite movement.');
        onDone();
      }}
    >
      <input autoFocus className='field h-8 w-44 flex-1' placeholder='What went wrong (optional)' aria-label='What went wrong' maxLength={200} value={note} onChange={(event) => setNote(event.target.value)} />
      <Button type='submit' size='sm' disabled={isBusy}>Undo it</Button>
      <Button type='button' size='sm' variant='ghost' onClick={onDone}>Cancel</Button>
    </form>
  );
}
