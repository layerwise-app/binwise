import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { limits } from '~/config';
import { newRequestId, useAct, useCan, useClient, useRead } from '~/client/client';
import { saveCsv } from '~/client/exports';
import { plural } from '~/client/format';
import { Button } from '~/components/ui/button';
import type { Output } from '~/core/api';
import { parseCsv } from '~/core/csv';
import { messageOf } from '~/core/errors';
import { guessMapping, importFields, readImport, type ImportField, type ImportMapping } from '~/core/import';
import { formatMoney, formatQty } from '~/core/qty';
import type { ScreenProps } from '../App';
import { useAppNavigate } from '../CommandBox';
import { AppLink, Empty, Field, Page, SectionTitle } from '../ui';

export default function Import(_: ScreenProps) {
  const client = useClient();
  const go = useAppNavigate();
  const isManager = useCan('manager');
  const { act, isBusy } = useAct();
  const plan = useRead('places.plan', {});
  const [file, setFile] = useState<{ name: string; header: string[]; rows: string[][] } | null>(null);
  const [mapping, setMapping] = useState<ImportMapping>({});
  const [known, setKnown] = useState<Output<'items.importCheck'> | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [skipErrors, setSkipErrors] = useState(false);
  const [locationId, setLocationId] = useState('');
  const [isOver, setOver] = useState(false);
  const [requestId] = useState(newRequestId);
  const checked = useMemo(() => file && known ? readImport(file.rows, mapping, { skus: new Set(known.skus), barcodes: new Set(known.barcodes) }) : null, [file, mapping, known]);

  const check = async (rows: string[][], next: ImportMapping) => {
    setMapping(next);
    const column = (field: ImportField) => rows.map((cells) => (next[field] === undefined ? '' : (cells[next[field]!] ?? '').trim().slice(0, 200))).filter(Boolean);
    try { setKnown(await client.call('items.importCheck', { skus: column('sku'), barcodes: column('barcode') })); } catch (error) { setProblem(messageOf(error)); }
  };
  const open = async (picked: File) => {
    setProblem(null);
    if (picked.size > 5 * 1024 * 1024) return setProblem('This file is over 5 MB. Split it into smaller ones.');
    const [header, ...rows] = parseCsv(await picked.text());
    if (!header || rows.length === 0) return setProblem('This file has no rows under its header.');
    if (rows.length > limits.importRowsPerWorkspace) return setProblem(`This file has ${rows.length.toLocaleString('en-US')} rows. Import up to ${limits.importRowsPerWorkspace.toLocaleString('en-US')} at a time.`);
    if (header.length > 60) return setProblem('This file has over 60 columns. Remove the ones you don\u2019t need.');
    setFile({ name: picked.name, header, rows });
    await check(rows, guessMapping(header));
  };

  if (!isManager) return <Page title='Import items'><Empty title='Only managers can import.'>Ask a manager or an owner of this workspace.</Empty></Page>;
  const newBins = checked && known ? new Set(checked.rows.map((row) => row.bin).filter((code) => code && !known.bins.includes(code))) : new Set<string>();
  const newSuppliers = checked && known ? new Set(checked.rows.map((row) => row.supplier.toLowerCase()).filter((name) => name && !known.suppliers.some((s) => s.toLowerCase() === name))) : new Set<string>();
  const badLines = new Set(checked?.errors.map((error) => error.line)).size;
  const needsLocation = newBins.size > 0 && plan.data?.locations.length === 0;
  const ready = checked ? checked.rows.length : 0;

  return (
    <Page title={<><AppLink to='items' className='mb-1 block text-sm font-normal text-muted-foreground hover:underline'>Items</AppLink>Import items</>} note='Nothing is saved until you’ve seen the preview.'
      actions={!file ? <Button variant='outline' onClick={() => saveCsv(client, 'import-template', importFields.map((field) => field.label), [['CHAIN-11', 'Chain, 11-speed', 'Chains', 'pcs', '', 19.5, 15, 'Halden Drivetrain', 'A2', 18]])}>Download a template</Button> : <Button variant='outline' onClick={() => { setFile(null); setKnown(null); setProblem(null); }}>Choose another file</Button>}>
      {!file ? (
        <label onDragOver={(event) => { event.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(event) => { event.preventDefault(); setOver(false); const dropped = event.dataTransfer.files[0]; if (dropped) void open(dropped); }}
          className={`flex cursor-pointer flex-col items-start gap-1 border border-dashed border-rule-strong p-8 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 md:p-12 ${isOver ? 'bg-accent' : 'hover:bg-muted'}`}>
          <span className='text-lg font-semibold'>Choose a CSV file, or drop it here</span>
          <span className='max-w-prose text-sm text-muted-foreground'>The first row holds the column names. A SKU and a name are enough. Commas, semicolons and tabs all work, up to {limits.importRowsPerWorkspace.toLocaleString('en-US')} rows.</span>
          <input type='file' accept='.csv,text/csv,text/plain,.tsv' className='sr-only' onChange={(event) => { const picked = event.target.files?.[0]; if (picked) void open(picked); }} />
        </label>
      ) : (
        <div className='space-y-9'>
          <section>
            <SectionTitle aside={file.name}>Match the columns</SectionTitle>
            <div className='grid grid-cols-2 gap-x-4 gap-y-3 border-t border-rule-strong pt-3 sm:grid-cols-3 lg:grid-cols-5'>
              {importFields.map((field) => (
                <Field key={field.key} label={<>{field.label}{field.required ? '' : <span className='font-normal text-muted-foreground'> (optional)</span>}</>}>
                  {(id) => <select id={id} className='field' aria-invalid={(field.required && mapping[field.key] === undefined) || undefined} value={mapping[field.key] ?? ''} onChange={(event) => { const next = { ...mapping }; if (event.target.value === '') delete next[field.key]; else next[field.key] = Number(event.target.value); void check(file.rows, next); }}>
                    <option value=''>Not in the file</option>{file.header.map((name, i) => <option key={i} value={i}>{name || `Column ${i + 1}`}</option>)}
                  </select>}
                </Field>
              ))}
            </div>
          </section>
          {checked ? <>
            {checked.errors.length > 0 ? (
              <section>
                <SectionTitle aside={<button type='button' className='underline underline-offset-3' onClick={() => saveCsv(client, 'import-errors', ['Line', 'Column', 'Problem'], checked.errors.map((error) => [error.line, error.field, error.message]))}>Export CSV</button>}>{plural(checked.errors.length, 'problem')} on {plural(badLines, 'line')}</SectionTitle>
                <div className='max-h-72 overflow-y-auto border-t border-rule-strong'><table className='grid-table'><tbody>{checked.errors.slice(0, 200).map((error, i) => <tr key={i}><td className='w-20 font-mono whitespace-nowrap text-muted-foreground'>line {error.line}</td><td>{error.message}</td></tr>)}</tbody></table></div>
                {checked.errors.length > 200 ? <p className='mt-2 text-sm text-muted-foreground'>The first 200 are shown. Export them to see all.</p> : null}
              </section>
            ) : null}
            <section>
              <SectionTitle aside={ready > 8 ? `The first 8 of ${ready.toLocaleString('en-US')}` : undefined}>Preview</SectionTitle>
              {ready === 0 ? <p className='border-y border-rule-strong py-6 text-sm'>No line is ready yet. Fix the problems above, or match other columns.</p> : (
                <div className='overflow-x-auto'><table className='grid-table'>
                  <thead><tr><th>SKU</th><th>Name</th><th>Category</th><th>Supplier</th><th>Bin</th><th className='num'>Unit cost</th><th className='num'>Minimum</th><th className='num'>Quantity</th><th>Unit</th></tr></thead>
                  <tbody>{checked.rows.slice(0, 8).map((row) => <tr key={row.line}><td className='font-mono whitespace-nowrap'>{row.sku}</td><td className='min-w-40'>{row.name}</td><td className='text-muted-foreground'>{row.category}</td><td className='text-muted-foreground'>{row.supplier}</td><td className='font-mono'>{row.bin}</td><td className='num'>{formatMoney(row.cost, client.currency)}</td><td className='num'>{formatQty(row.min)}</td><td className='num font-bold'>{formatQty(row.qty)}</td><td>{row.unit}</td></tr>)}</tbody>
                </table></div>
              )}
              {newBins.size || newSuppliers.size ? <p className='mt-3 text-sm'>This also adds {[newBins.size ? plural(newBins.size, 'bin') : '', newSuppliers.size ? plural(newSuppliers.size, 'supplier') : ''].filter(Boolean).join(' and ')}.</p> : null}
              {newBins.size && (plan.data?.locations.length ?? 0) > 1 ? <Field label='Put the new bins in' className='mt-3 max-w-60'>{(id) => <select id={id} className='field' value={locationId} onChange={(event) => setLocationId(event.target.value)}>{plan.data!.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>}</Field> : null}
            </section>
            <div className='flex flex-wrap items-center gap-4 border-t pt-4'>
              <Button disabled={isBusy || ready === 0 || needsLocation || (badLines > 0 && !skipErrors)} onClick={async () => {
                const result = await act('items.import', { requestId, rows: file.rows, mapping, skipErrors, locationId: locationId || null });
                if (!result) return;
                toast(`Imported ${plural(result.imported, 'item')}.`);
                await go('items');
              }}>{isBusy ? 'Importing…' : `Import ${plural(ready, 'item')}`}</Button>
              {badLines > 0 ? <label className='inline-flex items-center gap-2 text-sm'><input type='checkbox' className='size-4 accent-foreground' checked={skipErrors} onChange={(event) => setSkipErrors(event.target.checked)} />Leave out the {plural(badLines, 'line')} with problems</label> : null}
              {needsLocation ? <p className='text-sm text-destructive'>The file names bins, but there’s no location to put them in. <AppLink to='shelves' className='underline'>Add a location</AppLink></p> : null}
            </div>
          </> : null}
        </div>
      )}
      {problem ? <p role='alert' className='mt-4 text-sm text-destructive'>{problem}</p> : null}
    </Page>
  );
}
