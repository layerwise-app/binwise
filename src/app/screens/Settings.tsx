import { Link, useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import { toast } from 'sonner';
import { invitationDays, limits } from '~/config';
import { useAct, useCan, useClient, useDates, useRead } from '~/client/client';
import { saveCsv } from '~/client/exports';
import { plural } from '~/client/format';
import { Button } from '~/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '~/components/ui/dialog';
import type { Output } from '~/core/api';
import type { Role } from '~/core/context';
import { messageOf } from '~/core/errors';
import type { ScreenProps } from '../App';
import { Await, Field, linkClass, Page, SectionTitle } from '../ui';

type Settings = Output<'workspace.settings'>;
const roleNames: Record<Role, string> = { owner: 'Owner', manager: 'Manager', staff: 'Staff' };
const currencies = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'JPY', 'CNY', 'INR', 'BRL', 'MXN', 'ZAR'];

export default function SettingsScreen(_: ScreenProps) {
  const query = useRead('workspace.settings', {});
  return <Page title='Settings' wide={false}><Await query={query}>{(data) => <Sections data={data} />}</Await></Page>;
}

function Sections({ data }: { data: Settings }) {
  const client = useClient();
  const isManager = useCan('manager');
  const isOwner = useCan('owner');
  const { act } = useAct();
  const [notify, setNotify] = useState<boolean | null>(null);
  const me = data.members.find((member) => member.userId === client.user.id);
  return (
    <div className='space-y-12'>
      {isManager ? <Workspace key={data.workspace.name} workspace={data.workspace} /> : null}
      <section>
        <SectionTitle>Notices</SectionTitle>
        <label className='flex items-start gap-3 border-y border-t-rule-strong py-3 text-sm'>
          <input type='checkbox' className='mt-0.5 size-4 accent-foreground' checked={notify ?? Boolean(me?.notifyLow)} onChange={(event) => { setNotify(event.target.checked); void act('workspace.notifyMe', { on: event.target.checked }).then(() => setNotify(null)); }} />
          <span>Email me when an item falls below its minimum<span className='block text-muted-foreground'>One email per item until it recovers.{client.mode === 'try' ? ' Try mode never sends email.' : ''}</span></span>
        </label>
      </section>
      <Suppliers canEdit={isManager} />
      <Members data={data} isOwner={isOwner} />
      {client.mode === 'live' ? <Leave name={data.workspace.name} isOwner={isOwner} /> : (
        <section className='bg-muted p-5'><h2 className='text-base'>Keep your own stock</h2><p className='mt-1 mb-4 text-sm text-muted-foreground'>An account gives you an empty workspace, a team, and email notices.</p><Button asChild><Link to='/sign-up'>Create an account</Link></Button></section>
      )}
    </div>
  );
}

function Workspace({ workspace }: { workspace: Settings['workspace'] }) {
  const router = useRouter();
  const { act, isBusy } = useAct();
  const [name, setName] = useState(workspace.name);
  const [currency, setCurrency] = useState(workspace.currency);
  const [timeZone, setTimeZone] = useState(workspace.timeZone);
  const isTry = useClient().mode === 'try';
  return (
    <section>
      <SectionTitle>Workspace</SectionTitle>
      <form className='grid items-end gap-3 border-t border-rule-strong pt-3 sm:grid-cols-[minmax(0,1fr)_7rem_15rem_auto]' onSubmit={async (event) => { event.preventDefault(); if (await act('workspace.rename', { name, currency, timeZone })) { toast('Saved.'); await router.invalidate(); } }}>
        <Field label='Name'>{(id) => <input id={id} className='field' required maxLength={60} value={name} onChange={(event) => setName(event.target.value)} />}</Field>
        <Field label='Currency'>{(id) => <select id={id} className='field' value={currency} onChange={(event) => setCurrency(event.target.value)}>{[...new Set([workspace.currency, ...currencies])].map((code) => <option key={code}>{code}</option>)}</select>}</Field>
        <Field label='Time zone'>{(id) => <select id={id} className='field' disabled={isTry} value={timeZone} onChange={(event) => setTimeZone(event.target.value)}>{[...new Set([workspace.timeZone, 'UTC', ...Intl.supportedValuesOf('timeZone')])].map((zone) => <option key={zone} value={zone}>{zone.replaceAll('_', ' ')}</option>)}</select>}</Field>
        <Button type='submit' disabled={isBusy || (name === workspace.name && currency === workspace.currency && timeZone === workspace.timeZone)}>Save</Button>
      </form>
      <p className='mt-2 text-xs text-muted-foreground'>{isTry ? 'Try mode uses this browser\u2019s time zone.' : 'The time zone sets when a day starts for everyone here, such as the day an order becomes late.'}</p>
    </section>
  );
}

type Supplier = Output<'suppliers.list'>[number];

function Suppliers({ canEdit }: { canEdit: boolean }) {
  const client = useClient();
  const query = useRead('suppliers.list', {});
  const [editing, setEditing] = useState<Supplier | 'new' | null>(null);
  return (
    <section>
      <SectionTitle aside={<span className='flex gap-4'>{query.data?.length ? <button type='button' className={linkClass} onClick={() => saveCsv(client, 'suppliers', ['Name', 'Email', 'Phone', 'Lead time in days', 'Note', 'Items'], query.data!.map((s) => [s.name, s.email, s.phone, s.leadDays, s.note, s.items]))}>Export CSV</button> : null}{canEdit ? <button type='button' className={linkClass} onClick={() => setEditing('new')}>Add a supplier</button> : null}</span>}>Suppliers</SectionTitle>
      <Await query={query} rows={4}>{(suppliers) => (
        <table className='grid-table'>
          <thead><tr><th>Name</th><th className='hidden sm:table-cell'>Contact</th><th className='num'>Lead time</th><th className='num'>Items</th>{canEdit ? <th><span className='sr-only'>Edit</span></th> : null}</tr></thead>
          <tbody>
            {suppliers.map((supplier) => <tr key={supplier.id}><td className='font-medium'>{supplier.name}{supplier.note ? <span className='block text-xs font-normal text-muted-foreground'>{supplier.note}</span> : null}</td><td className='hidden text-muted-foreground sm:table-cell'>{supplier.email}{supplier.phone ? <span className='block text-xs'>{supplier.phone}</span> : null}</td><td className='num'>{plural(supplier.leadDays, 'day')}</td><td className='num'>{supplier.items}</td>{canEdit ? <td className='text-right'><button type='button' className={linkClass} onClick={() => setEditing(supplier)}>Edit</button></td> : null}</tr>)}
            {suppliers.length === 0 ? <tr><td colSpan={5} className='py-5! text-muted-foreground'>No suppliers yet. Lead times make the reorder suggestions better.</td></tr> : null}
          </tbody>
        </table>
      )}</Await>
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}><DialogContent>{editing ? <SupplierForm supplier={editing === 'new' ? undefined : editing} onDone={() => setEditing(null)} /> : null}</DialogContent></Dialog>
    </section>
  );
}

function SupplierForm({ supplier, onDone }: { supplier?: Supplier; onDone: () => void }) {
  const { act, isBusy } = useAct();
  const [values, setValues] = useState({ name: supplier?.name ?? '', email: supplier?.email ?? '', phone: supplier?.phone ?? '', leadDays: String(supplier?.leadDays ?? 7), note: supplier?.note ?? '' });
  const [error, setError] = useState<string | null>(null);
  const field = (key: keyof typeof values, label: string, props: React.ComponentProps<'input'> = {}) => <Field label={label}>{(id) => <input id={id} className='field' value={values[key]} onChange={(event) => setValues({ ...values, [key]: event.target.value })} {...props} />}</Field>;
  const run = async (work: () => Promise<unknown>) => { try { setError(null); await work(); onDone(); } catch (problem) { setError(messageOf(problem)); } };
  return (
    <form className='space-y-4' onSubmit={(event) => { event.preventDefault(); void run(() => act('suppliers.save', { ...values, leadDays: Number(values.leadDays), id: supplier?.id }, { quiet: true })); }}>
      <DialogHeader><DialogTitle>{supplier ? `Edit ${supplier.name}` : 'New supplier'}</DialogTitle><DialogDescription>The lead time decides how much stock to order.</DialogDescription></DialogHeader>
      {field('name', 'Name', { required: true, maxLength: 80, autoFocus: true })}
      <div className='grid grid-cols-2 gap-3'>{field('email', 'Email', { type: 'email' })}{field('phone', 'Phone', { maxLength: 40, type: 'tel' })}</div>
      {field('leadDays', 'Lead time in days', { type: 'number', min: 0, max: 365, required: true })}
      {field('note', 'Note', { maxLength: 300 })}
      {error ? <p role='alert' className='text-sm text-destructive'>{error}</p> : null}
      <div className='flex justify-between'>{supplier ? <Button type='button' variant='destructive' disabled={isBusy} onClick={() => void run(() => act('suppliers.remove', { id: supplier.id }, { quiet: true }))}>Delete</Button> : <span />}<Button type='submit' disabled={isBusy}>{supplier ? 'Save changes' : 'Add supplier'}</Button></div>
    </form>
  );
}

function Members({ data, isOwner }: { data: Settings; isOwner: boolean }) {
  const client = useClient();
  const dates = useDates();
  const router = useRouter();
  const { act, isBusy } = useAct();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('staff');
  const [message, setMessage] = useState<string | null>(null);
  const canInvite = isOwner && client.mode === 'live';
  return (
    <section>
      <SectionTitle aside={`${data.members.length} of ${limits.membersPerWorkspace}`}>People</SectionTitle>
      <table className='grid-table'>
        <thead><tr><th>Name</th><th className='hidden sm:table-cell'>Since</th><th>Role</th>{canInvite ? <th><span className='sr-only'>Remove</span></th> : null}</tr></thead>
        <tbody>{data.members.map((member) => (
          <tr key={member.userId}>
            <td><span className='font-medium'>{member.name}</span>{member.userId === client.user.id && member.name !== 'You' ? <span className='text-muted-foreground'> (you)</span> : null}<span className='block text-xs break-all text-muted-foreground'>{member.email}</span></td>
            <td className='hidden text-muted-foreground sm:table-cell'>{dates.day(member.createdAt)}</td>
            <td className='w-32'>{canInvite ? <select className='field h-8' aria-label={`Role of ${member.name}`} disabled={isBusy} value={member.role} onChange={async (event) => { if (await act('workspace.setRole', { userId: member.userId, role: event.target.value as Role })) await router.invalidate(); }}>{Object.entries(roleNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select> : roleNames[member.role]}</td>
            {canInvite ? <td className='w-20 text-right'>{member.userId !== client.user.id ? <Confirm label='Remove' question={`Remove ${member.name}?`} onConfirm={() => act('workspace.removeMember', { userId: member.userId })} /> : null}</td> : null}
          </tr>
        ))}</tbody>
      </table>
      <p className='mt-2 text-xs text-muted-foreground'>Staff record movements and count. Managers also edit items, shelves, orders and settings. Owners also manage people.</p>
      {canInvite ? (
        <form className='mt-6 grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_9rem_auto]' onSubmit={async (event) => {
          event.preventDefault();
          setMessage(null);
          const result = await act('workspace.invite', { email, role });
          if (!result) return;
          setMessage(result.sent ? `Invitation sent to ${email}.` : `The invitation is saved, but its email didn\u2019t go out. ${result.message ?? ''}`);
          setEmail('');
        }}>
          <Field label='Invite someone by email'>{(id) => <input id={id} type='email' required className='field' placeholder='name@example.com' value={email} onChange={(event) => setEmail(event.target.value)} />}</Field>
          <Field label='As'>{(id) => <select id={id} className='field' value={role} onChange={(event) => setRole(event.target.value as Role)}>{Object.entries(roleNames).reverse().map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>}</Field>
          <Button type='submit' disabled={isBusy}>Send invitation</Button>
          <p role='status' className='text-sm text-muted-foreground sm:col-span-3'>{message ?? `The link works once and expires in ${invitationDays} days.`}</p>
        </form>
      ) : null}
      {data.invitations.length > 0 ? (
        <div className='mt-6'><h3 className='mb-1 text-sm'>Waiting for an answer</h3>
          <ul className='border-t border-rule-strong text-sm'>{data.invitations.map((invitation) => <li key={invitation.id} className='flex items-center justify-between gap-4 border-b py-2'><span className='min-w-0'><span className='break-all'>{invitation.email}</span><span className='text-muted-foreground'>, {roleNames[invitation.role].toLowerCase()}, {invitation.expiresAt <= Date.now() ? 'expired' : `until ${dates.day(invitation.expiresAt - 1)}`}</span></span><button type='button' className={linkClass} onClick={() => void act('workspace.revokeInvitation', { id: invitation.id })}>Withdraw</button></li>)}</ul>
        </div>
      ) : null}
    </section>
  );
}

function Confirm({ label, question, onConfirm }: { label: string; question: string; onConfirm: () => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type='button' className={linkClass} onClick={() => setOpen(true)}>{label}</button>
      <Dialog open={open} onOpenChange={setOpen}><DialogContent><DialogHeader><DialogTitle className='text-left'>{question}</DialogTitle><DialogDescription className='text-left'>They lose access right away. Their movements stay in the history.</DialogDescription></DialogHeader><div className='flex justify-end gap-2'><Button variant='outline' onClick={() => setOpen(false)}>Cancel</Button><Button variant='destructive' onClick={async () => { await onConfirm(); setOpen(false); }}>{label}</Button></div></DialogContent></Dialog>
    </>
  );
}

function Leave({ name, isOwner }: { name: string; isOwner: boolean }) {
  const { act, isBusy } = useAct();
  const [isDeleting, setDeleting] = useState(false);
  const [typed, setTyped] = useState('');
  return (
    <section>
      <SectionTitle>Leave or delete</SectionTitle>
      <div className='flex flex-wrap gap-2 border-t border-rule-strong pt-3'>
        <Button variant='outline' disabled={isBusy} onClick={async () => { if (await act('workspace.leave', {})) window.location.assign('/dashboard'); }}>Leave this workspace</Button>
        {isOwner ? <Button variant='destructive' onClick={() => setDeleting(true)}>Delete this workspace</Button> : null}
      </div>
      <Dialog open={isDeleting} onOpenChange={(open) => { setDeleting(open); setTyped(''); }}>
        <DialogContent>
          <form className='space-y-4' onSubmit={async (event) => { event.preventDefault(); if (await act('workspace.remove', { name: typed })) window.location.assign('/dashboard'); }}>
            <DialogHeader><DialogTitle>Delete {name}?</DialogTitle><DialogDescription>This removes its items, history, orders, counts and photos for everyone. It can’t be undone. Export what you need first.</DialogDescription></DialogHeader>
            <Field label={<>Type <b>{name}</b> to confirm</>}>{(id) => <input id={id} autoFocus autoComplete='off' className='field' value={typed} onChange={(event) => setTyped(event.target.value)} />}</Field>
            <div className='flex justify-end gap-2'><Button type='button' variant='outline' onClick={() => setDeleting(false)}>Cancel</Button><Button type='submit' variant='destructive' disabled={isBusy || typed !== name}>Delete everything</Button></div>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
