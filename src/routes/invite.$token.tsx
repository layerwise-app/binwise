import { createFileRoute, Link } from '@tanstack/react-router';
import { useState } from 'react';
import { datesIn } from '~/client/format';
import { AuthPage } from '~/components/Site';
import { Button } from '~/components/ui/button';
import { signOut } from '~/lib/auth-client';
import { getAccount, getInvitation, joinWorkspace } from '~/server/functions';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/invite/$token')({
  loader: async ({ params }) => {
    const [invitation, account] = await Promise.all([getInvitation({ data: { token: params.token } }), getAccount()]);
    if (!invitation.ok) throw new Error(invitation.message);
    return { invitation: invitation.data, user: account.ok ? account.data.user : null };
  },
  head: () => ({ ...seo({ title: 'Invitation', noindex: true }), meta: [...seo({ title: 'Invitation', noindex: true }).meta, { name: 'referrer', content: 'no-referrer' }] }),
  component: InvitePage
});

const plate = { drawing: 'box', plate: 'Storage bin, stackable' };

function InvitePage() {
  const { invitation, user } = Route.useLoaderData();
  const { token } = Route.useParams();
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setBusy] = useState(false);

  if (invitation.state !== 'open') {
    const text = { used: 'It was already accepted. If that was you, sign in to open the workspace.', expired: 'Invitations last 7 days. Ask the person who invited you for a new one.', missing: 'The link is wrong, or the invitation was withdrawn.' }[invitation.state];
    return <AuthPage title={invitation.state === 'missing' ? 'This invitation doesn’t exist' : `This invitation ${invitation.state === 'used' ? 'was used' : 'has expired'}`} text={text} {...plate}><Button asChild size='lg'><Link to={user ? '/dashboard' : '/sign-in'}>{user ? 'Your workspaces' : 'Sign in'}</Link></Button></AuthPage>;
  }
  const isRightPerson = user?.email.toLowerCase() === invitation.email;
  return (
    <AuthPage title={`Join ${invitation.workspace}`} text={<>{invitation.invitedBy} invited <span className='break-all text-foreground'>{invitation.email}</span> as {invitation.role === 'owner' ? 'an owner' : invitation.role === 'manager' ? 'a manager' : 'staff'}. The link works until {datesIn('UTC').day(invitation.lastDay)}.</>} {...plate}>
      {!user ? (
        <div className='space-y-2'>
          <Button asChild size='lg' className='w-full'><Link to='/sign-up' search={{ invite: token }}>Create an account</Link></Button>
          <Button asChild size='lg' variant='outline' className='w-full'><Link to='/sign-in' search={{ invite: token }}>I have an account</Link></Button>
        </div>
      ) : isRightPerson ? (
        <Button size='lg' className='w-full' disabled={isBusy} onClick={async () => {
          setBusy(true);
          const result = await joinWorkspace({ data: { token } }).catch(() => null);
          if (result?.ok) return window.location.assign(`/dashboard/${result.data.workspaceId}`);
          setBusy(false);
          setError(result?.message ?? 'Can\u2019t reach Binwise. Try again.');
        }}>{isBusy ? 'Joining…' : 'Join the workspace'}</Button>
      ) : (
        <>
          <p className='text-sm'>You’re signed in as <b className='break-all'>{user.email}</b>. Sign in with the invited address to accept.</p>
          <Button size='lg' variant='outline' className='mt-4 w-full' onClick={() => void signOut().then(() => window.location.reload())}>Sign out</Button>
        </>
      )}
      {error ? <p role='alert' className='mt-3 text-sm text-destructive'>{error}</p> : null}
    </AuthPage>
  );
}
