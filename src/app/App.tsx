import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ClientProvider, useClient, useRead, type Client } from '~/client/client';
import { LogoMark } from '~/components/Logo';
import { ThemeToggle } from '~/components/ThemeToggle';
import { Button } from '~/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '~/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '~/components/ui/dropdown-menu';
import type { WorkspaceLink } from '~/core/accounts';
import { signOut } from '~/lib/auth-client';
import { cn } from '~/lib/utils';
import { CommandBox, useAppNavigate } from './CommandBox';
import { ExplainProvider } from './explain';
import { AppLink, Kbd, Loading } from './ui';

export type Search = Record<string, string>;
export type ScreenProps = { id: string; search: Search };

const load = {
  '': () => import('./screens/Overview'),
  items: () => import('./screens/Items'),
  item: () => import('./screens/Item'),
  shelves: () => import('./screens/Shelves'),
  reorder: () => import('./screens/Reorder'),
  orders: () => import('./screens/Orders'),
  order: () => import('./screens/Order'),
  counts: () => import('./screens/Counts'),
  count: () => import('./screens/Count'),
  labels: () => import('./screens/Labels'),
  import: () => import('./screens/Import'),
  settings: () => import('./screens/Settings'),
  scan: () => import('./screens/Scan')
};

const screens = {
  '': lazy(load['']),
  items: lazy(load.items),
  item: lazy(load.item),
  shelves: lazy(load.shelves),
  reorder: lazy(load.reorder),
  orders: lazy(load.orders),
  order: lazy(load.order),
  counts: lazy(load.counts),
  count: lazy(load.count),
  labels: lazy(load.labels),
  import: lazy(load.import),
  settings: lazy(load.settings),
  scan: lazy(load.scan)
};

const nav = [
  { path: '', label: 'Overview', key: 'o' },
  { path: 'items', label: 'Items', key: 'i' },
  { path: 'shelves', label: 'Shelves', key: 's' },
  { path: 'reorder', label: 'Reorder', key: 'r' },
  { path: 'orders', label: 'Orders', key: 'p' },
  { path: 'counts', label: 'Counts', key: 'c' },
  { path: 'labels', label: 'Labels', key: 'l' },
  { path: 'settings', label: 'Settings', key: 't' }
];

const detail: Record<string, keyof typeof screens> = { items: 'item', orders: 'order', counts: 'count' };

/** The whole app. A workspace and try mode render the same screens. */
export function App({ client, path, search, workspaces = [] }: { client: Client; path: string; search: Search; workspaces?: WorkspaceLink[] }) {
  const [section = '', id = ''] = path.replace(/^\/+|\/+$/g, '').split('/');
  const name = id ? detail[section] : section;
  const Screen = Object.hasOwn(screens, name ?? '-') ? screens[name as keyof typeof screens] : null;
  if (section === 'scan') {
    return <ClientProvider value={client}><Suspense fallback={<div className='h-dvh bg-black' />}><screens.scan id='' search={search} /></Suspense></ClientProvider>;
  }
  return (
    <ClientProvider value={client}>
      <ExplainProvider>
        <Shell section={section} workspaces={workspaces}>
          <Suspense fallback={<div className='mx-auto max-w-[1440px] px-4 pt-20 md:px-6'><Loading rows={10} /></div>}>
            {Screen ? <Screen key={path} id={id} search={search} /> : <Missing />}
          </Suspense>
        </Shell>
      </ExplainProvider>
    </ClientProvider>
  );
}

function Missing() {
  return (
    <div className='mx-auto max-w-[1440px] px-4 pt-12 md:px-6'>
      <h1 className='text-2xl tracking-tight'>There’s no page here</h1>
      <p className='mt-1 text-sm text-muted-foreground'>The link may be old, or the address has a typo.</p>
      <Button asChild className='mt-5'><AppLink to=''>Go to the overview</AppLink></Button>
    </div>
  );
}

function Shell({ section, workspaces, children }: { section: string; workspaces: WorkspaceLink[]; children: React.ReactNode }) {
  const client = useClient();
  const [showHelp, setShowHelp] = useState(false);
  useShortcuts(() => setShowHelp(true));
  // Fetch the other screens once this one has settled: moving around is instant, also in a dead spot.
  useEffect(() => {
    const timer = setTimeout(() => void Promise.all(Object.values(load).map((get) => get())).catch(() => undefined), 1500);
    return () => clearTimeout(timer);
  }, []);
  const overview = useRead('workspace.overview', {});
  const settings = useRead('workspace.settings', {});
  const action = overview.data ? overview.data.totals.low + overview.data.totals.out : 0;
  const name = settings.data?.workspace.name ?? client.name;
  const iconButton = 'grid size-9 shrink-0 place-items-center hover:bg-muted';
  return (
    <div className='flex min-h-dvh flex-col'>
      <a href='#main' className='sr-only z-50 bg-primary p-3 text-primary-foreground focus:not-sr-only focus:absolute'>Skip to content</a>
      {client.mode === 'try' ? <TryBar /> : null}
      <header className='no-print sticky top-0 z-30 border-b border-rule-strong bg-background'>
        <div className='mx-auto grid max-w-[1440px] grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 px-4 py-2 md:grid-cols-[minmax(10rem,15rem)_minmax(16rem,1fr)_auto] md:gap-x-6 md:px-6'>
          <div className='flex min-w-0 items-center gap-2.5'>
            <Link to='/' aria-label='Binwise home'><LogoMark className='size-7' /></Link>
            {workspaces.length > 0 ? <WorkspaceMenu name={name} workspaces={workspaces} /> : <span className='truncate font-semibold tracking-tight'>{name}</span>}
          </div>
          <div className='col-span-2 row-start-2 md:col-span-1 md:col-start-2 md:row-start-1'><CommandBox /></div>
          <div className='flex items-center md:col-start-3'>
            <AppLink to='scan' className='mr-1 hidden h-9 items-center gap-2 px-2.5 text-sm font-medium hover:bg-muted lg:flex'><ScanIcon /> Scan</AppLink>
            <button type='button' className={cn(iconButton, 'hidden font-mono text-base md:grid')} aria-label='Keyboard shortcuts' title='Keyboard shortcuts' onClick={() => setShowHelp(true)}>?</button>
            <ThemeToggle className={iconButton} />
            <AccountMenu onHelp={() => setShowHelp(true)} />
          </div>
        </div>
        <nav aria-label='Sections' className='mx-auto hidden max-w-[1440px] gap-1 px-6 md:flex'>
          {nav.map((entry) => (
            <AppLink key={entry.path} to={entry.path} aria-current={section === entry.path || (entry.path === 'items' && section === 'import') ? 'page' : undefined}
              className='flex h-9 items-center gap-1.5 border-b-3 border-transparent px-2.5 text-sm text-muted-foreground first:pl-0 hover:text-foreground aria-[current]:border-foreground aria-[current]:font-medium aria-[current]:text-foreground'>
              {entry.label}
              {entry.path === 'reorder' && action > 0 ? <span className='bg-signal px-1 font-mono text-xs leading-4 font-bold text-signal-foreground'>{action}</span> : null}
            </AppLink>
          ))}
        </nav>
      </header>
      <main id='main' className='flex-1'>{children}</main>
      <MobileBar section={section} action={action} />
      <Help open={showHelp} onOpenChange={setShowHelp} />
    </div>
  );
}

export function ScanIcon({ className = 'size-4' }: { className?: string }) {
  return <svg viewBox='0 0 16 16' className={className} aria-hidden fill='none' stroke='currentColor' strokeWidth='1.4'><path d='M1 4.5V1h3.5M11.5 1H15v3.5M15 11.5V15h-3.5M4.5 15H1v-3.5M4 4.5v7M6.5 4.5v7M9 4.5v7M12 4.5v7' /></svg>;
}

function MobileBar({ section, action }: { section: string; action: number }) {
  const cell = 'flex h-14 flex-col items-center justify-center gap-0.5 text-xs text-muted-foreground aria-[current]:font-semibold aria-[current]:text-foreground';
  const tab = (path: string, label: string) => (
    <AppLink to={path} aria-current={section === path ? 'page' : undefined} className={cell}>
      <span className='relative'>{label}{path === '' && action > 0 ? <span className='absolute -top-2 -right-4 bg-signal px-0.5 font-mono text-[11px] leading-4 font-bold text-signal-foreground'>{action}</span> : null}</span>
    </AppLink>
  );
  return (
    <nav aria-label='Sections' className='no-print fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-rule-strong bg-background pb-[env(safe-area-inset-bottom)] md:hidden'>
      {tab('', 'Overview')}
      {tab('items', 'Items')}
      <AppLink to='scan' className='flex h-14 flex-col items-center justify-center gap-1 bg-primary text-xs font-semibold text-primary-foreground'><ScanIcon className='size-5' />Scan</AppLink>
      {tab('shelves', 'Shelves')}
      <DropdownMenu>
        <DropdownMenuTrigger className={cell} aria-current={['reorder', 'orders', 'counts', 'labels', 'settings', 'import'].includes(section) ? 'page' : undefined}>More</DropdownMenuTrigger>
        <DropdownMenuContent align='end' className='w-48'>
          {nav.slice(3).map((entry) => <DropdownMenuItem key={entry.path} asChild className='h-11 text-base'><AppLink to={entry.path}>{entry.label}</AppLink></DropdownMenuItem>)}
        </DropdownMenuContent>
      </DropdownMenu>
    </nav>
  );
}

function TryBar() {
  const client = useClient();
  const queries = useQueryClient();
  const [isBusy, setBusy] = useState(false);
  return (
    <div className='no-print bg-foreground text-background'>
      <div className='mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-6 px-4 py-1.5 text-sm md:px-6'>
        <p><b className='font-semibold'>Try mode<span className='max-sm:hidden'>.</span></b> <span className='hidden sm:inline'>A made-up bicycle shop. Your changes stay in this browser.</span></p>
        <div className='flex gap-5'>
          <button type='button' disabled={isBusy} className='underline underline-offset-3 disabled:opacity-60'
            onClick={async () => {
              setBusy(true);
              try {
                await client.reset?.();
                await queries.invalidateQueries({ queryKey: [client.workspaceId] });
                toast('The sample data is back to how it started.');
              } finally {
                setBusy(false);
              }
            }}>
            {isBusy ? 'Resetting…' : 'Reset'}
          </button>
          <Link to='/sign-up' className='underline underline-offset-3'>Create an account</Link>
        </div>
      </div>
    </div>
  );
}

function WorkspaceMenu({ name, workspaces }: { name: string; workspaces: WorkspaceLink[] }) {
  const client = useClient();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className='flex min-w-0 items-center gap-1.5 py-1 font-semibold tracking-tight' aria-label={`Workspace: ${name}. Switch workspace`}>
        <span className='truncate'>{name}</span>
        <svg viewBox='0 0 10 6' className='h-1.5 w-2.5 shrink-0' fill='none' stroke='currentColor' strokeWidth='1.5' aria-hidden><path d='M1 1l4 4 4-4' /></svg>
      </DropdownMenuTrigger>
      <DropdownMenuContent className='w-64'>
        <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
        {workspaces.map((workspace) => (
          <DropdownMenuItem key={workspace.id} asChild>
            <Link to='/dashboard/$workspaceId/$' params={{ workspaceId: workspace.id, _splat: '' }} search={{}} className={workspace.id === client.workspaceId ? 'font-semibold' : undefined}>
              <span className='truncate'>{workspace.id === client.workspaceId ? name : workspace.name}</span><span className='ml-auto text-xs font-normal text-muted-foreground'>{workspace.role}</span>
            </Link>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild><Link to='/dashboard' search={{ new: 'yes' }}>New workspace…</Link></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AccountMenu({ onHelp }: { onHelp: () => void }) {
  const client = useClient();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className='grid size-9 place-items-center hover:bg-muted' aria-label='Menu'>
        <svg viewBox='0 0 16 16' className='size-4' fill='none' stroke='currentColor' strokeWidth='1.5' aria-hidden><path d='M1 3.5h14M1 8h14M1 12.5h14' /></svg>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end' className='w-60'>
        <DropdownMenuLabel className='truncate'>{client.mode === 'try' ? 'Trying Binwise' : client.user.email}</DropdownMenuLabel>
        <DropdownMenuItem asChild><AppLink to='import'>Import items from CSV</AppLink></DropdownMenuItem>
        <DropdownMenuItem asChild><AppLink to='settings'>Settings</AppLink></DropdownMenuItem>
        <DropdownMenuItem onSelect={onHelp}>Keyboard shortcuts <span className='ml-auto'><Kbd>?</Kbd></span></DropdownMenuItem>
        <DropdownMenuSeparator />
        {client.mode === 'live'
          ? <DropdownMenuItem onSelect={() => void signOut().then(() => window.location.assign('/'))}>Sign out</DropdownMenuItem>
          : <DropdownMenuItem asChild><Link to='/sign-in'>Sign in</Link></DropdownMenuItem>}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className='text-xs text-muted-foreground'><a href='https://layerwise.app' target='_blank' rel='noopener noreferrer'>Powered by Layerwise</a></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

/** "/" for the command box, "?" for help, and G then a letter to go places. */
function useShortcuts(onHelp: () => void) {
  const go = useAppNavigate();
  const latest = useRef({ go, onHelp });
  latest.current = { go, onHelp };
  useEffect(() => {
    let leaderAt = 0;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      const box = document.querySelector<HTMLInputElement>('[data-command-box]');
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        box?.focus();
        box?.select();
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented || isTyping(event.target) || document.querySelector('[role=dialog]')) return;
      if (event.key === '/') {
        event.preventDefault();
        box?.focus();
      } else if (event.key === '?') {
        latest.current.onHelp();
      } else if (event.key === 'g') {
        leaderAt = Date.now();
      } else if (Date.now() - leaderAt < 1200) {
        const target = nav.find((entry) => entry.key === event.key);
        leaderAt = 0;
        if (target) {
          event.preventDefault();
          void latest.current.go(target.path);
        } else if (event.key === 'x') void latest.current.go('scan');
      }
    };
    addEventListener('keydown', onKeyDown);
    return () => removeEventListener('keydown', onKeyDown);
  }, []);
}

function Help({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const row = (keys: React.ReactNode, text: string) => (
    <tr key={text}><td className='w-36 whitespace-nowrap'>{keys}</td><td>{text}</td></tr>
  );
  const command = (text: string) => <code className='font-mono text-[0.8125rem]'>{text}</code>;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className='sm:max-w-2xl'>
        <DialogHeader>
          <DialogTitle>Shortcuts</DialogTitle>
          <DialogDescription>Keys work anywhere outside a text field.</DialogDescription>
        </DialogHeader>
        <div className='grid gap-6 sm:grid-cols-2'>
          <table className='grid-table'>
            <thead><tr><th colSpan={2}>Keys</th></tr></thead>
            <tbody>
              {row(<Kbd>/</Kbd>, 'Command box')}
              {row(<><Kbd>G</Kbd> then <Kbd>X</Kbd></>, 'Scan')}
              {nav.map((entry) => row(<><Kbd>G</Kbd> then <Kbd>{entry.key.toUpperCase()}</Kbd></>, entry.label))}
              {row(<Kbd>?</Kbd>, 'This list')}
            </tbody>
          </table>
          <div className='space-y-6'>
            <table className='grid-table'>
              <thead><tr><th>Commands</th></tr></thead>
              <tbody>
                {['take 4 chain-11', 'take 1.5 housing-b from C4', 'receive 20 tube-700 to A1', 'move 2 pump to B3', 'set chain-11 to 7 in A2 because recount'].map((text) => <tr key={text}><td>{command(text)}</td></tr>)}
              </tbody>
            </table>
            <table className='grid-table'>
              <thead><tr><th colSpan={2}>On the Items page</th></tr></thead>
              <tbody>
                {row(<><Kbd>J</Kbd> <Kbd>K</Kbd></>, 'Next, previous item')}
                {row(<Kbd>X</Kbd>, 'Select the item')}
                {row(<Kbd>↵</Kbd>, 'Open the item')}
                {row(<Kbd>N</Kbd>, 'New item')}
              </tbody>
            </table>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
