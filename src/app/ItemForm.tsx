import { useState } from 'react';
import { units } from '~/config';
import { useAct, useRead } from '~/client/client';
import { Drawing, drawingNames } from '~/components/Drawing';
import { Button } from '~/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '~/components/ui/dialog';
import type { Input } from '~/core/api';
import { messageOf } from '~/core/errors';
import { parseMoney, parseQty, plainQty } from '~/core/qty';
import type { ItemRow } from '~/core/services/items';
import { cn } from '~/lib/utils';
import { Field } from './ui';

type Values = { sku: string; name: string; category: string; drawing: string; unit: string; barcode: string; cost: string; min: string; pack: string; supplierId: string; homeBinId: string };

const start = (item?: ItemRow): Values => item
  ? { sku: item.sku, name: item.name, category: item.category, drawing: item.drawing, unit: item.unit, barcode: item.barcode ?? '', cost: (item.cost / 100).toFixed(2), min: plainQty(item.minQty), pack: plainQty(item.packQty), supplierId: item.supplierId ?? '', homeBinId: item.homeBinId ?? '' }
  : { sku: '', name: '', category: '', drawing: 'box', unit: 'pcs', barcode: '', cost: '', min: '', pack: '1', supplierId: '', homeBinId: '' };

export function ItemDialog({ item, open, onOpenChange, onSaved }: { item?: ItemRow; open: boolean; onOpenChange: (open: boolean) => void; onSaved?: (id: string) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className='sm:max-w-2xl'>
        <DialogHeader>
          <DialogTitle>{item ? `Edit ${item.sku}` : 'New item'}</DialogTitle>
          <DialogDescription className={item ? 'sr-only' : undefined}>{item ? 'Change the item\u2019s details.' : 'Add the details now. Stock comes in with the first movement.'}</DialogDescription>
        </DialogHeader>
        <ItemForm item={item} onDone={(id) => { onOpenChange(false); onSaved?.(id); }} />
      </DialogContent>
    </Dialog>
  );
}

function ItemForm({ item, onDone }: { item?: ItemRow; onDone: (id: string) => void }) {
  const { act, isBusy } = useAct();
  const suppliers = useRead('suppliers.list', {});
  const plan = useRead('places.plan', {});
  const [values, setValues] = useState(() => start(item));
  const [error, setError] = useState<string | null>(null);
  const set = (key: keyof Values) => (event: { target: { value: string } }) => { setValues({ ...values, [key]: event.target.value }); setError(null); };
  const cost = values.cost ? parseMoney(values.cost) : 0;
  const min = values.min ? parseQty(values.min) : 0;
  const pack = parseQty(values.pack || '1');

  return (
    <form
      className='grid grid-cols-2 gap-4 sm:grid-cols-6'
      onSubmit={async (event) => {
        event.preventDefault();
        if (cost === null || min === null || !pack) return setError('Check the numbers marked below.');
        const input: Input<'items.create'> = { sku: values.sku, name: values.name, category: values.category, drawing: values.drawing, unit: values.unit as keyof typeof units, barcode: values.barcode || null, cost, minQty: min, packQty: pack, supplierId: values.supplierId || null, homeBinId: values.homeBinId || null };
        try {
          const saved = item ? await act('items.update', { ...input, id: item.id }, { quiet: true }) : await act('items.create', input, { quiet: true });
          if (saved) onDone(saved.id);
        } catch (problem) {
          setError(messageOf(problem));
        }
      }}
    >
      <Field label='SKU' className='sm:col-span-2'>{(id) => <input id={id} className='field font-mono' required maxLength={40} autoFocus value={values.sku} onChange={set('sku')} />}</Field>
      <Field label='Name' className='max-sm:col-span-2 max-sm:row-start-1 sm:col-span-4'>{(id) => <input id={id} className='field' required maxLength={120} value={values.name} onChange={set('name')} />}</Field>
      <Field label='Category' className='sm:col-span-2'>{(id) => <input id={id} className='field' maxLength={40} value={values.category} onChange={set('category')} />}</Field>
      <Field label='Unit' className='sm:col-span-2'>{(id) => <select id={id} className='field' value={values.unit} onChange={set('unit')}>{Object.entries(units).map(([key, unit]) => <option key={key} value={key}>{key}, {unit.label}</option>)}</select>}</Field>
      <Field label='Barcode' className='sm:col-span-2' hint='Empty uses the SKU on labels.'>{(id, hint) => <input id={id} aria-describedby={hint} className='field font-mono' maxLength={48} value={values.barcode} onChange={set('barcode')} />}</Field>
      <Field label='Unit cost' className='sm:col-span-2' error={cost === null ? 'Use an amount like 12.50.' : null}>{(id, hint) => <input id={id} aria-describedby={hint} aria-invalid={cost === null || undefined} className='field font-mono' inputMode='decimal' value={values.cost} onChange={set('cost')} />}</Field>
      <Field label='Minimum' className='sm:col-span-2' error={min === null ? 'Use a number with up to 3 decimals.' : null}>{(id, hint) => <input id={id} aria-describedby={hint} aria-invalid={min === null || undefined} className='field font-mono' inputMode='decimal' value={values.min} onChange={set('min')} />}</Field>
      <Field label='Pack size' className='sm:col-span-2' error={!pack ? 'Use a number above zero.' : null}>{(id, hint) => <input id={id} aria-describedby={hint} aria-invalid={!pack || undefined} className='field font-mono' inputMode='decimal' aria-label='Pack size, orders use multiples of it' value={values.pack} onChange={set('pack')} />}</Field>
      <Field label='Supplier' className='max-sm:col-span-2 sm:col-span-3'>{(id) => <select id={id} className='field' value={values.supplierId} onChange={set('supplierId')}><option value=''>None</option>{suppliers.data?.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select>}</Field>
      <Field label='Home shelf' className='max-sm:col-span-2 sm:col-span-3'>{(id) => <select id={id} className='field' value={values.homeBinId} onChange={set('homeBinId')}><option value=''>None</option>{plan.data?.bins.map((bin) => <option key={bin.id} value={bin.id}>{bin.code} {bin.name}</option>)}</select>}</Field>
      <fieldset className='col-span-2 sm:col-span-6'>
        <legend className='mb-1.5 text-sm font-medium'>Drawing</legend>
        <div className='grid max-h-36 grid-cols-6 gap-px overflow-y-auto border border-input bg-border p-px sm:grid-cols-10'>
          {drawingNames.map((name) => (
            <label key={name} title={name} className={cn('cursor-pointer bg-background p-1.5 hover:bg-muted has-focus-visible:outline-2 has-focus-visible:-outline-offset-2', values.drawing === name && 'bg-primary text-primary-foreground hover:bg-primary')}>
              <input type='radio' name='drawing' value={name} checked={values.drawing === name} onChange={set('drawing')} className='sr-only' aria-label={name} />
              <Drawing name={name} className='mx-auto h-8 w-11 [--main-line:1]' />
            </label>
          ))}
        </div>
      </fieldset>
      {error ? <p role='alert' className='col-span-2 text-sm text-destructive sm:col-span-6'>{error}</p> : null}
      <div className='col-span-2 flex justify-end sm:col-span-6'><Button type='submit' disabled={isBusy}>{isBusy ? 'Saving…' : item ? 'Save changes' : 'Add item'}</Button></div>
    </form>
  );
}
