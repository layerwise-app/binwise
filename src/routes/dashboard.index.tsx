import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { Field } from '~/app/ui';
import { localTimeZone } from '~/core/day';
import { SiteHeader } from '~/components/Site';
import { Button } from '~/components/ui/button';
import { signOut } from '~/lib/auth-client';
import { addWorkspace, getAccount } from '~/server/functions';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/dashboard/')({
  validateSearch: (search: Record<string, unknown>): { new?: 'yes' } => (search.new === 'yes' ? { new: 'yes' } : {}),
  loaderDeps: ({ search }) => ({ isNew: search.new === 'yes' }),
  loader: async ({ deps }) => {
    const account = await getAccount();
    if (!account.ok) {
      if (account.code === 'signed_out') throw redirect({ to: '/sign-in' });
      throw new Error(account.message);
    }
    const { workspaces } = account.data;
    if (workspaces.length === 1 && !deps.isNew) throw redirect({ to: '/dashboard/$workspaceId/$', params: { workspaceId: workspaces[0].id, _splat: '' }, search: {} });
    return account.data;
  },
  head: () => seo({ title: 'Workspaces', noindex: true }),
  component: WorkspacesPage
});

function WorkspacesPage() {
  const { workspaces } = Route.useLoaderData();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setBusy] = useState(false);
  return (
    <div className='min-h-dvh'>
      <SiteHeader><Button variant='ghost' onClick={() => void signOut().then(() => window.location.assign('/'))}>Sign out</Button></SiteHeader>
      <main className='mx-auto max-w-xl px-4 py-12 md:py-20'>
        <h1 className='text-3xl tracking-tight'>Workspaces</h1>
        {workspaces.length > 0 ? (
          <ul className='mt-6 border-t border-rule-strong'>{workspaces.map((workspace) => (
            <li key={workspace.id} className='border-b'><Link to='/dashboard/$workspaceId/$' params={{ workspaceId: workspace.id, _splat: '' }} search={{}} className='flex items-baseline justify-between gap-4 py-3.5 hover:bg-muted'><span className='truncate text-lg font-medium'>{workspace.name}</span><span className='text-sm text-muted-foreground'>{workspace.role}</span></Link></li>
          ))}</ul>
        ) : <p className='mt-2 text-muted-foreground'>You’re not in a workspace right now. Make a new one below.</p>}
        <form className='mt-10 flex items-end gap-3' onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setError(null);
          const result = await addWorkspace({ data: { name, timeZone: localTimeZone() } }).catch(() => null);
          setBusy(false);
          if (!result?.ok) return setError(result?.message ?? 'Can\u2019t reach Binwise. Try again.');
          await navigate({ to: '/dashboard/$workspaceId/$', params: { workspaceId: result.data.id, _splat: '' }, search: {} });
        }}>
          <Field label='New workspace' error={error} className='flex-1'>{(id, hint) => <input id={id} aria-describedby={hint} required maxLength={60} placeholder='Name of your shop or team' className='field h-11' value={name} onChange={(event) => setName(event.target.value)} />}</Field>
          <Button type='submit' size='lg' disabled={isBusy} className={error ? 'mb-6' : undefined}>Create</Button>
        </form>
      </main>
    </div>
  );
}
