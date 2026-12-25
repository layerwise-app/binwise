import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { limits } from '~/config';
import { useAct, useCan, useClient, useRead } from '~/client/client';
import { exportItems } from '~/client/exports';
import { plural } from '~/client/format';
import { Drawing } from '~/components/Drawing';
import { Button } from '~/components/ui/button';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from '~/components/ui/dropdown-menu';
import type { Input } from '~/core/api';
import { formatMoney, formatQty, parseQty } from '~/core/qty';
import { itemSorts, itemStatuses, type ItemFilter, type ItemRow } from '~/core/services/items';
import { cn } from '~/lib/utils';
import type { ScreenProps } from '../App';
import { useAppNavigate } from '../CommandBox';
import { ItemDialog } from '../ItemForm';
import { AppLink, Count, Empty, Failed, linkClass, Loading, Page, StockTag, Tabs } from '../ui';

type ColumnKey = 'drawing' | 'category' | 'bins' | 'supplier' | 'barcode' | 'cost' | 'value' | 'min';
const columnNames: Record<ColumnKey, string> = { drawing: 'Drawing', category: 'Category', bins: 'Shelves', supplier: 'Supplier', barcode: 'Barcode', cost: 'Unit cost', value: 'Value', min: 'Minimum' };
const defaultColumns: ColumnKey[] = ['drawing', 'category', 'bins', 'supplier', 'cost', 'value', 'min'];
const PAGE = 50;

function readFilter(search: Record<string, string>): ItemFilter {
  return {
    q: search.q ?? '',
    status: itemStatuses.find((status) => status === search.status) ?? 'all',
    category: search.category || undefined, supplierId: search.supplier || undefined, locationId: search.location || undefined, binId: search.bin || undefined,
    sort: itemSorts.find((sort) => sort === search.sort) ?? 'name', dir: search.dir === 'desc' ? 'desc' : 'asc'
  };
}

export default function Items({ search }: ScreenProps) {
  const client = useClient();
  const go = useAppNavigate();
  const isManager = useCan('manager');
  const { act, isBusy } = useAct();
  const filter = readFilter(search);
  const page = Math.max(1, Number(search.page) || 1);
  const list = useRead('items.list', { ...filter, page, pageSize: PAGE }, { keep: true });
  const suppliers = useRead('suppliers.list', {});
  const plan = useRead('places.plan', {});
  const saved = useRead('workspace.filters', {});
  const [text, setText] = useState(filter.q);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [cursor, setCursor] = useState(-1);
  const [isAdding, setAdding] = useState(false);
  const [filterName, setFilterName] = useState<string | null>(null);
  const [columns, setColumns] = useState<ColumnKey[]>(() => {
    try { return JSON.parse(localStorage.getItem('binwise-columns') ?? '') as ColumnKey[]; } catch { return defaultColumns; }
  });
  const rows = list.data?.rows ?? [];
  const count = list.data?.count ?? 0;
  const pages = Math.max(1, Math.ceil(count / PAGE));
  const show = (key: ColumnKey) => columns.includes(key);

  const update = (next: Record<string, string | undefined>) => {
    const changed: Record<string, string | undefined> = { ...search, page: undefined, ...next };
    const merged = Object.fromEntries(Object.entries(changed).filter((entry): entry is [string, string] => Boolean(entry[1])));
    setCursor(-1);
    void go('items', merged, { replace: true });
  };

  // Typing searches after a short pause; the address keeps the search for sharing.
  const applied = useRef(filter.q);
  /** While a scanned code is looked up, the search doesn't move the page. */
  const isOpening = useRef(false);
  useEffect(() => {
    if (text === applied.current) return;
    const timer = setTimeout(() => {
      if (isOpening.current) return;
      applied.current = text;
      update({ q: text });
    }, 160);
    return () => clearTimeout(timer);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (filter.q !== applied.current) { applied.current = filter.q; setText(filter.q); }
  }, [filter.q]);

  const openCode = async (code: string): Promise<boolean> => {
    isOpening.current = true;
    const [match] = await client.call('items.find', { q: code, limit: 1 }).catch(() => []);
    if (!match?.exact) {
      isOpening.current = false;
      if (document.activeElement?.matches('input[type=search]')) { applied.current = code; update({ q: code }); }
      return false;
    }
    await go(`items/${match.id}`);
    return true;
  };

  const state = useRef({ rows, cursor, picked, openCode, isManager, go });
  state.current = { rows, cursor, picked, openCode, isManager, go };
  useEffect(() => {
    // A USB scanner types a whole code in a few milliseconds and ends with Enter.
    // The search field handles its own Enter, with everything that was typed there.
    let typed = '';
    let lastAt = 0;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const now = event.timeStamp;
      const isFast = now - lastAt < 60;
      lastAt = now;
      const target = event.target as HTMLElement;
      const inField = /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
      if (document.querySelector('[role=dialog]')) return;
      if (event.key === 'Enter') {
        const code = typed;
        typed = '';
        if (code.length >= 4 && isFast && !inField) {
          event.preventDefault();
          event.stopPropagation();
          void state.current.openCode(code).then((isKnown) => { if (!isKnown) toast.error(`No item has the code ${code}.`); });
          return;
        }
        if (!inField && state.current.rows[state.current.cursor] && target.tagName !== 'BUTTON' && target.tagName !== 'A') void state.current.go(`items/${state.current.rows[state.current.cursor].id}`);
        return;
      }
      if (event.key.length !== 1) return;
      typed = isFast ? typed + event.key : event.key;
      if (inField || typed.length > 1) return;
      const { rows, cursor } = state.current;
      if (event.key === 'j' || event.key === 'k') {
        const next = Math.max(0, Math.min(rows.length - 1, cursor + (event.key === 'j' ? 1 : -1)));
        setCursor(next);
        document.getElementById(`row-${next}`)?.scrollIntoView({ block: 'nearest' });
      } else if (event.key === 'x' && rows[cursor]) toggle(rows[cursor].id);
      else if (event.key === 'n' && state.current.isManager) setAdding(true);
    };
    addEventListener('keydown', onKeyDown, true);
    return () => removeEventListener('keydown', onKeyDown, true);
  }, []);

  const toggle = (id: string) => setPicked((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const allOnPage = rows.length > 0 && rows.every((row) => picked.has(row.id));
  const chips = [
    filter.category && { label: filter.category, clear: { category: undefined } },
    filter.supplierId && { label: suppliers.data?.find((s) => s.id === filter.supplierId)?.name ?? 'Supplier', clear: { supplier: undefined } },
    filter.locationId && { label: plan.data?.locations.find((l) => l.id === filter.locationId)?.name ?? 'Location', clear: { location: undefined } },
    filter.binId && { label: `In ${plan.data?.bins.find((b) => b.id === filter.binId)?.code ?? 'bin'}`, clear: { bin: undefined } }
  ].filter((chip) => Boolean(chip)) as { label: string; clear: Record<string, undefined> }[];
  const isFiltered = Boolean(filter.q || filter.status !== 'all' || chips.length);
  const header = (key: ItemFilter['sort'], label: string, className?: string) => (
    <th className={className} aria-sort={filter.sort === key ? (filter.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
      <button type='button' className={cn('hover:text-foreground', filter.sort === key && 'font-semibold text-foreground')} onClick={() => update({ sort: key, dir: filter.sort === key && filter.dir === 'asc' ? 'desc' : 'asc' })}>
        {label}{filter.sort === key ? (filter.dir === 'asc' ? ' \u2191' : ' \u2193') : ''}
      </button>
    </th>
  );

  return (
    <Page
      title='Items'
      note={list.data ? `${plural(count, 'item')} worth ${formatMoney(list.data.value, client.currency)}` : ' '}
      actions={<>
        <Button variant='outline' onClick={() => void exportItems(client, filter).catch(() => toast.error('The export didn\u2019t finish. Try again.'))}>Export CSV</Button>
        {isManager ? <><Button variant='outline' asChild><AppLink to='import'>Import CSV</AppLink></Button><Button onClick={() => setAdding(true)}>New item</Button></> : null}
      </>}
    >
      <div className='flex flex-wrap items-center gap-x-3 gap-y-2'>
        <input type='search' className='field md:w-72' placeholder='Search name, SKU, barcode' aria-label='Search items' value={text} onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => { const code = event.currentTarget.value.trim(); if (event.key === 'Enter' && code) void openCode(code); }} />
        <Tabs label='Stock level' value={filter.status} onChange={(status) => update({ status: status === 'all' ? undefined : status })}
          options={[{ value: 'all', label: 'All' }, { value: 'action', label: 'Needs action' }, { value: 'out', label: 'Out' }, { value: 'low', label: 'Low' }, { value: 'archived', label: 'Archived' }]} />
        <div className='ml-auto flex w-full gap-2 md:w-auto'>
          <select className='field md:w-40' aria-label='Supplier' value={filter.supplierId ?? ''} onChange={(event) => update({ supplier: event.target.value || undefined })}><option value=''>Any supplier</option>{suppliers.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          <select className='field md:w-36' aria-label='Location' value={filter.locationId ?? ''} onChange={(event) => update({ location: event.target.value || undefined })}><option value=''>Anywhere</option>{plan.data?.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant='outline' className='hidden md:inline-flex'>Columns</Button></DropdownMenuTrigger>
            <DropdownMenuContent align='end' className='w-44'>
              {(Object.keys(columnNames) as ColumnKey[]).map((key) => (
                <DropdownMenuCheckboxItem key={key} checked={show(key)} onSelect={(event) => event.preventDefault()} onCheckedChange={(checked) => {
                  const next = checked ? [...columns, key] : columns.filter((column) => column !== key);
                  setColumns(next);
                  localStorage.setItem('binwise-columns', JSON.stringify(next));
                }}>{columnNames[key]}</DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className='mt-3 mb-2 flex min-h-7 flex-wrap items-center gap-x-4 gap-y-1 text-sm'>
        {saved.data?.length ? <span className='text-muted-foreground'>Saved:</span> : null}
        {saved.data?.map((entry) => {
          const isOn = JSON.stringify(Object.entries(entry.query).sort()) === JSON.stringify(Object.entries(search).filter(([key]) => key !== 'page').sort());
          return (
            <span key={entry.id} className='inline-flex items-center gap-1'>
              <button type='button' className={cn(linkClass, isOn && 'font-semibold')} aria-pressed={isOn} onClick={() => { setText(entry.query.q ?? ''); applied.current = entry.query.q ?? ''; void go('items', isOn ? {} : entry.query, { replace: true }); }}>{entry.name}</button>
              {isOn && isManager ? <button type='button' aria-label={`Delete the saved filter ${entry.name}`} className='px-1 text-muted-foreground hover:text-foreground' onClick={() => void act('workspace.removeFilter', { id: entry.id })}>×</button> : null}
            </span>
          );
        })}
        {chips.map((chip) => <button key={chip.label} type='button' className='border border-input px-1.5 leading-6 hover:bg-muted' aria-label={`Remove the filter ${chip.label}`} onClick={() => update(chip.clear)}>{chip.label} ×</button>)}
        {isFiltered && isManager && filterName === null ? <button type='button' className={linkClass} onClick={() => setFilterName('')}>Save this filter</button> : null}
        {filterName !== null ? (
          <form className='flex gap-2' onSubmit={async (event) => {
            event.preventDefault();
            const query = Object.fromEntries(Object.entries(search).filter(([key]) => key !== 'page'));
            if (await act('workspace.saveFilter', { name: filterName, query })) setFilterName(null);
          }}>
            <input autoFocus required maxLength={40} className='field h-7 w-44' placeholder='Name' aria-label='Name of the filter' value={filterName} onChange={(event) => setFilterName(event.target.value)} />
            <Button size='xs' className='h-7' type='submit'>Save</Button><Button size='xs' className='h-7' type='button' variant='ghost' onClick={() => setFilterName(null)}>Cancel</Button>
          </form>
        ) : null}
      </div>

      {picked.size > 0 ? <BulkBar picked={picked} clear={() => setPicked(new Set())} filter={filter} total={count} pickAll={async () => setPicked(new Set(await client.call('items.ids', filter)))} /> : null}

      {list.error && !list.data ? <Failed error={list.error} retry={() => void list.refetch()} /> : !list.data ? <Loading rows={14} /> : rows.length === 0 ? (
        isFiltered
          ? <Empty title='No items match.' action={<Button variant='outline' onClick={() => { setText(''); applied.current = ''; void go('items', {}, { replace: true }); }}>Clear search and filters</Button>}>Try fewer words, or part of the SKU.</Empty>
          : <Empty title='No items yet.' action={isManager ? <><Button onClick={() => setAdding(true)}>New item</Button><Button variant='outline' asChild><AppLink to='import'>Import a CSV</AppLink></Button></> : undefined}>Add what you keep on your shelves, one by one or from a spreadsheet.</Empty>
      ) : (
        <table className={cn('grid-table', list.isPlaceholderData && 'opacity-60')}>
          <thead>
            <tr>
              {isManager ? <th className='hidden w-7 md:table-cell'><Check label='Select this page' checked={allOnPage} onChange={() => setPicked(allOnPage ? new Set([...picked].filter((id) => !rows.some((row) => row.id === id))) : new Set([...picked, ...rows.map((row) => row.id)]))} /></th> : null}
              {show('drawing') ? <th className='hidden w-11 md:table-cell'><span className='sr-only'>Drawing</span></th> : null}
              {header('sku', 'SKU', 'max-md:hidden')}
              {header('name', 'Name', 'max-md:pl-0')}
              {show('category') ? header('category', 'Category', 'hidden xl:table-cell') : null}
              {show('bins') ? <th className='hidden sm:table-cell'>Shelves</th> : null}
              {show('supplier') ? <th className='hidden lg:table-cell'>Supplier</th> : null}
              {show('barcode') ? <th className='hidden lg:table-cell'>Barcode</th> : null}
              {show('cost') ? header('cost', 'Unit cost', 'num hidden lg:table-cell') : null}
              {show('value') ? header('value', 'Value', 'num hidden xl:table-cell') : null}
              {show('min') ? header('minQty', 'Minimum', 'num hidden md:table-cell') : null}
              {header('onHand', 'On hand', 'num')}
              <th className='hidden md:table-cell'>Unit</th>
              <th className='w-12'><span className='sr-only'>State</span></th>
            </tr>
          </thead>
          <tbody>{rows.map((item, index) => <ItemLine key={item.id} item={item} index={index} isCursor={index === cursor} isPicked={picked.has(item.id)} toggle={isManager ? toggle : undefined} show={show} currency={client.currency} />)}</tbody>
        </table>
      )}

      {count > PAGE ? (
        <nav aria-label='Pages' className='mt-4 flex items-center justify-between text-sm'>
          <span className='text-muted-foreground tabular-nums'>{((page - 1) * PAGE + 1).toLocaleString('en-US')} to {Math.min(count, page * PAGE).toLocaleString('en-US')} of {count.toLocaleString('en-US')}</span>
          <span className='flex items-center gap-2'>
            <Button variant='outline' size='sm' disabled={page <= 1} onClick={() => { update({ page: page > 2 ? String(page - 1) : undefined }); scrollTo(0, 0); }}>Previous</Button>
            <span className='tabular-nums'>{page} / {pages}</span>
            <Button variant='outline' size='sm' disabled={page >= pages} onClick={() => { update({ page: String(page + 1) }); scrollTo(0, 0); }}>Next</Button>
          </span>
        </nav>
      ) : null}
      <ItemDialog open={isAdding} onOpenChange={setAdding} onSaved={(id) => void go(`items/${id}`)} />
      <span className='sr-only' aria-live='polite'>{isBusy ? 'Saving' : ''}</span>
    </Page>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }) {
  return <input type='checkbox' aria-label={label} checked={checked} onChange={onChange} className='block size-4 cursor-pointer accent-foreground' />;
}

function ItemLine({ item, index, isCursor, isPicked, toggle, show, currency }: { item: ItemRow; index: number; isCursor: boolean; isPicked: boolean; toggle?: (id: string) => void; show: (key: ColumnKey) => boolean; currency: string }) {
  const bins = item.bins?.split(' ') ?? [];
  return (
    <tr id={`row-${index}`} className={cn(isPicked && '[&>td]:bg-accent', isCursor && 'outline-2 -outline-offset-1 outline-ring')}>
      {toggle ? <td className='hidden md:table-cell'><Check label={`Select ${item.sku}`} checked={isPicked} onChange={() => toggle(item.id)} /></td> : null}
      {show('drawing') ? <td className='hidden py-1! md:table-cell'><Drawing name={item.drawing} className='h-6 w-8 [--fine-line:0.4] [--main-line:1]' /></td> : null}
      <td className='font-mono whitespace-nowrap max-md:hidden'><AppLink to={`items/${item.id}`} className='hover:underline'>{item.sku}</AppLink></td>
      <td className='max-w-0 min-w-40 max-md:pl-0 md:w-[34%]'>
        <AppLink to={`items/${item.id}`} className='block hover:underline'>
          <span className='block truncate font-mono md:hidden'>{item.sku}</span>
          <span className='block truncate max-md:text-xs max-md:leading-4 max-md:text-muted-foreground'>{item.name}</span>
        </AppLink>
      </td>
      {show('category') ? <td className='hidden whitespace-nowrap text-muted-foreground xl:table-cell'>{item.category}</td> : null}
      {show('bins') ? <td className='hidden font-mono whitespace-nowrap sm:table-cell'>{bins.slice(0, 3).join(' ')}{bins.length > 3 ? ` +${bins.length - 3}` : ''}</td> : null}
      {show('supplier') ? <td className='hidden max-w-44 truncate text-muted-foreground lg:table-cell'>{item.supplier}</td> : null}
      {show('barcode') ? <td className='hidden font-mono text-muted-foreground lg:table-cell'>{item.barcode}</td> : null}
      {show('cost') ? <td className='num hidden lg:table-cell'>{formatMoney(item.cost, currency)}</td> : null}
      {show('value') ? <td className='num hidden xl:table-cell'>{formatMoney(Math.round((item.onHand * item.cost) / 1000), currency)}</td> : null}
      {show('min') ? <td className='num hidden text-muted-foreground md:table-cell'>{formatQty(item.minQty)}</td> : null}
      <td className='num font-bold'><Count value={item.onHand} itemId={item.id} sku={item.sku} /></td>
      <td className='hidden text-muted-foreground md:table-cell'>{item.unit}</td>
      <td className='text-right'><StockTag onHand={item.onHand} minQty={item.minQty} /></td>
    </tr>
  );
}

type Change = Input<'items.bulkUpdate'>['set'];

function BulkBar({ picked, clear, filter, total, pickAll }: { picked: Set<string>; clear: () => void; filter: ItemFilter; total: number; pickAll: () => Promise<void> }) {
  const { act, isBusy } = useAct();
  const go = useAppNavigate();
  const suppliers = useRead('suppliers.list', {});
  const plan = useRead('places.plan', {});
  const [field, setField] = useState<keyof Change>('minQty');
  const [value, setValue] = useState('');
  const ids = [...picked];
  const qty = parseQty(value);
  const set: Change | null = field === 'minQty' ? (qty === null ? null : { minQty: qty }) : field === 'category' ? { category: value } : field === 'supplierId' ? { supplierId: value || null } : { homeBinId: value || null };
  const isArchived = filter.status === 'archived';
  const tooMany = ids.length > limits.bulkEditItems;
  return (
    <div role='region' aria-label='Edit selected items' className='sticky top-24 z-20 mb-2 flex flex-wrap items-center gap-2 bg-foreground px-3 py-2 text-sm text-background [&_.field]:text-foreground'>
      <span className='mr-1 font-medium'>{plural(ids.length, 'item')} selected</span>
      {total > ids.length ? <button type='button' className='mr-2 underline underline-offset-3' onClick={() => void pickAll()}>Select {total > limits.bulkEditItems ? `the first ${limits.bulkEditItems}` : `all ${total}`}</button> : null}
      <form className='flex flex-wrap items-center gap-2' onSubmit={async (event) => {
        event.preventDefault();
        if (!set) return;
        const result = await act('items.bulkUpdate', { ids, set });
        if (result) { toast(`Changed ${plural(result.changed, 'item')}.`); setValue(''); clear(); }
      }}>
        <select className='field h-8 w-36' aria-label='What to change' value={field} onChange={(event) => { setField(event.target.value as keyof Change); setValue(''); }}>
          <option value='minQty'>Minimum</option><option value='category'>Category</option><option value='supplierId'>Supplier</option><option value='homeBinId'>Home shelf</option>
        </select>
        {field === 'supplierId' || field === 'homeBinId' ? (
          <select className='field h-8 w-44' aria-label='New value' value={value} onChange={(event) => setValue(event.target.value)}><option value=''>None</option>
            {field === 'supplierId' ? suppliers.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>) : plan.data?.bins.map((b) => <option key={b.id} value={b.id}>{b.code} {b.name}</option>)}
          </select>
        ) : <input className='field h-8 w-28' aria-label='New value' required={field === 'minQty'} inputMode={field === 'minQty' ? 'decimal' : undefined} maxLength={40} value={value} onChange={(event) => setValue(event.target.value)} />}
        <button type='submit' disabled={!set || isBusy || tooMany} className='h-8 bg-background px-3 font-medium text-foreground disabled:opacity-50'>Apply</button>
      </form>
      <button type='button' className='h-8 px-2 underline underline-offset-3' onClick={() => void go('labels', { items: ids.slice(0, 200).join(',') })}>Print labels</button>
      <button type='button' disabled={isBusy || tooMany} className='h-8 px-2 underline underline-offset-3 disabled:opacity-50' onClick={async () => {
        const result = await act('items.archive', { ids, archived: !isArchived });
        if (result) { toast(`${isArchived ? 'Restored' : 'Archived'} ${plural(result.changed, 'item')}.${result.skipped ? ` ${result.skipped} still have stock, so they stay.` : ''}`); clear(); }
      }}>{isArchived ? 'Restore' : 'Archive'}</button>
      <button type='button' className='ml-auto h-8 px-2 underline underline-offset-3' onClick={clear}>Clear</button>
    </div>
  );
}
