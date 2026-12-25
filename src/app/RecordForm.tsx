import { useState } from 'react';
import { toast } from 'sonner';
import { newRequestId, useAct, useRead } from '~/client/client';
import { describeMovement } from '~/client/format';
import { Button } from '~/components/ui/button';
import type { StockInput } from '~/core/command';
import { formatQty, parseQty } from '~/core/qty';
import { useUndo } from './CommandBox';
import { Arrow, Field, Tabs } from './ui';

type Kind = StockInput['type'];
const kinds: { value: Kind; label: string }[] = [
  { value: 'take', label: 'Take' }, { value: 'receive', label: 'Receive' }, { value: 'transfer', label: 'Move' }, { value: 'adjust', label: 'Set' }
];

/** Buttons and fields for the same four actions the command box knows. */
export function RecordForm({ item }: { item: { id: string; sku: string; unit: string; homeBinId: string | null; levels: { binId: string; code: string; qty: number }[] } }) {
  const plan = useRead('places.plan', {});
  const { act, isBusy } = useAct();
  const undo = useUndo();
  const [kind, setKind] = useState<Kind>('take');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [from, setFrom] = useState(item.levels.find((level) => level.qty > 0)?.binId ?? item.homeBinId ?? '');
  const [to, setTo] = useState('');
  const [requestId, setRequestId] = useState(newRequestId);
  const bins = plan.data?.bins ?? [];
  const at = (binId: string) => item.levels.find((level) => level.binId === binId)?.qty ?? 0;
  const qty = parseQty(amount);
  const binId = from || bins[0]?.id || '';
  const before = at(binId);
  const after = qty === null ? null : kind === 'take' || kind === 'transfer' ? before - qty : kind === 'receive' ? before + qty : qty;
  const isShort = after !== null && after < 0;
  const isReady = qty !== null && (kind === 'adjust' ? qty !== before && note.trim() !== '' : qty > 0) && !isShort && binId && (kind !== 'transfer' || (to && to !== binId));

  if (plan.data && bins.length === 0) return <p className='text-sm text-muted-foreground'>Add a shelf first, so stock has a place.</p>;
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        if (!isReady || qty === null) return;
        const text = note.trim() || undefined;
        const input: StockInput = kind === 'transfer' ? { type: kind, itemId: item.id, binId, toBinId: to, qty, note: text }
          : kind === 'adjust' ? { type: kind, itemId: item.id, binId, qty, reason: note.trim() }
          : { type: kind, itemId: item.id, binId, qty, note: text };
        const result = await act('stock.record', { ...input, requestId });
        if (!result) return;
        const movement = result.movements[0];
        toast(`${describeMovement(movement)}.`, { action: { label: 'Undo', onClick: () => void undo(movement) } });
        setAmount('');
        setNote('');
        setRequestId(newRequestId());
      }}
    >
      <Tabs label='What happened' value={kind} options={kinds} onChange={setKind} />
      <div className='mt-3 grid grid-cols-2 gap-3'>
        <Field label={kind === 'adjust' ? `New count, ${item.unit}` : `Quantity, ${item.unit}`} error={isShort ? `Only ${formatQty(before)} there.` : amount && qty === null ? 'Use a number with up to 3 decimals.' : null}>
          {(id, hint) => <input id={id} aria-describedby={hint} aria-invalid={isShort || undefined} className='field font-mono' inputMode='decimal' autoComplete='off' value={amount} onChange={(event) => setAmount(event.target.value)} />}
        </Field>
        <Field label={kind === 'receive' ? 'Into' : kind === 'adjust' ? 'In' : 'From'}>
          {(id) => <select id={id} className='field font-mono' value={binId} onChange={(event) => setFrom(event.target.value)}>{bins.map((bin) => <option key={bin.id} value={bin.id}>{bin.code}{at(bin.id) ? ` (${formatQty(at(bin.id))})` : ''}</option>)}</select>}
        </Field>
        {kind === 'transfer' ? (
          <Field label='To' className='col-span-2'>
            {(id) => <select id={id} className='field font-mono' value={to} onChange={(event) => setTo(event.target.value)}><option value=''>Choose a bin</option>{bins.filter((bin) => bin.id !== binId).map((bin) => <option key={bin.id} value={bin.id}>{bin.code} {bin.name}</option>)}</select>}
          </Field>
        ) : null}
        <Field label={kind === 'adjust' ? 'Reason' : 'Note (optional)'} className='col-span-2'>
          {(id) => <input id={id} className='field' maxLength={200} required={kind === 'adjust'} placeholder={kind === 'adjust' ? 'Miscounted, damaged, found…' : ''} value={note} onChange={(event) => setNote(event.target.value)} />}
        </Field>
      </div>
      <div className='mt-4 flex items-center justify-between gap-4'>
        <p className='flex items-baseline gap-2 font-mono text-lg tabular-nums' aria-live='polite'>
          <span className='text-muted-foreground'>{formatQty(before)}</span>
          {after !== null && !isShort ? <><Arrow className='self-center text-muted-foreground' /><b>{formatQty(after)}</b></> : null}
        </p>
        <Button type='submit' disabled={!isReady || isBusy}>{kinds.find((entry) => entry.value === kind)!.label}</Button>
      </div>
    </form>
  );
}
