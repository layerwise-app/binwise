import { useEffect, useId, useState } from 'react';
import { useRead } from '~/client/client';
import { Drawing } from '~/components/Drawing';
import type { FoundItem } from '~/core/command';
import { formatQty } from '~/core/qty';

/** A search field that adds an item to a list. */
export function ItemPicker({ onPick, label = 'Add an item', exclude = [] }: { onPick: (item: FoundItem) => void; label?: string; exclude?: string[] }) {
  const listId = useId();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  useEffect(() => { const timer = setTimeout(() => setQ(text.trim()), 100); return () => clearTimeout(timer); }, [text]);
  const found = useRead('items.find', { q, limit: 8 }, { enabled: q.length > 0, keep: true });
  const options = q && text ? (found.data ?? []).filter((item) => !exclude.includes(item.id)) : [];
  const pick = (item: FoundItem) => { onPick(item); setText(''); setQ(''); setActive(0); };
  return (
    <div className='relative' onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setText(''); }}>
      <input
        role='combobox' aria-expanded={options.length > 0} aria-controls={listId} aria-activedescendant={options[active] ? `${listId}-${active}` : undefined} aria-label={label} placeholder={`${label}: name or SKU`} className='field' autoComplete='off'
        value={text} onChange={(event) => { setText(event.target.value); setActive(0); }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') { event.preventDefault(); setActive(Math.min(options.length - 1, active + 1)); }
          else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(Math.max(0, active - 1)); }
          else if (event.key === 'Enter') { event.preventDefault(); if (options[active]) pick(options[active]); }
          else if (event.key === 'Escape' && text) { event.stopPropagation(); setText(''); }
        }}
      />
      {options.length > 0 ? (
        <ul id={listId} role='listbox' className='absolute inset-x-0 top-full z-20 -mt-px max-h-72 overflow-y-auto border border-rule-strong bg-background shadow-md'>
          {options.map((item, index) => (
            <li key={item.id} id={`${listId}-${index}`} role='option' aria-selected={index === active} onMouseDown={(event) => event.preventDefault()} onMouseMove={() => setActive(index)} onClick={() => pick(item)} className='flex cursor-pointer items-center gap-3 border-b px-3 py-1.5 text-sm last:border-b-0 aria-selected:bg-accent'>
              <Drawing name={item.drawing} className='h-6 w-8 shrink-0 [--fine-line:0.4] [--main-line:1]' /><span className='w-28 shrink-0 truncate font-mono'>{item.sku}</span><span className='min-w-0 flex-1 truncate text-muted-foreground'>{item.name}</span><span className='font-mono'>{formatQty(item.onHand)}</span>
            </li>
          ))}
        </ul>
      ) : text && q === text.trim() && found.data && !found.isPlaceholderData ? <p className='absolute top-full z-20 border border-rule-strong bg-background px-3 py-1.5 text-sm shadow-md'>Nothing matches.</p> : null}
    </div>
  );
}
