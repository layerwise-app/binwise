import { useMutation } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { Field, linkClass } from '~/app/ui';
import { AuthPage } from '~/components/Site';
import { Button } from '~/components/ui/button';
import { afterSignIn, authMessage, readInvite } from '~/lib/after-sign-in';
import { track } from '~/lib/analytics';
import { authClient } from '~/lib/auth-client';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/sign-in')({
  validateSearch: readInvite,
  head: () => seo({ title: 'Sign in', noindex: true }),
  component: SignInPage
});

function SignInPage() {
  const navigate = useNavigate();
  const { invite } = Route.useSearch();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [usesPassword, setUsesPassword] = useState(false);

  const sendCode = useMutation({
    mutationFn: async () => {
      const { error } = await authClient.emailOtp.sendVerificationOtp({ email, type: 'sign-in' });
      if (error) throw new Error(authMessage(error, 'The code couldn\u2019t be sent. Try again.'));
    },
    onSuccess: () => navigate({ to: '/sign-in/otp', search: { email, invite } })
  });
  const signIn = useMutation({
    mutationFn: async () => {
      const { error } = await authClient.signIn.email({ email, password });
      if (error) throw new Error(authMessage(error, 'Signing in failed. Try again.'));
    },
    onSuccess: () => {
      track('login_completed', { method: 'password' });
      return navigate(afterSignIn(invite));
    }
  });
  const active = usesPassword ? signIn : sendCode;

  return (
    <AuthPage title='Sign in' text={usesPassword ? 'Use your email and password.' : 'We’ll email you a six-digit code.'} drawing='crank' plate='Crankset, single ring'>
      <form className='space-y-4' onSubmit={(event) => { event.preventDefault(); active.mutate(); }}>
        <Field label='Email'>{(id) => <input id={id} type='email' autoComplete='email' autoFocus required className='field h-11' value={email} onChange={(event) => { setEmail(event.target.value); active.reset(); }} />}</Field>
        {usesPassword ? (
          <Field label={<span className='flex justify-between'>Password <Link to='/forgot-password' className={`font-normal ${linkClass}`}>Forgot it?</Link></span>}>
            {(id) => <input id={id} type='password' autoComplete='current-password' autoFocus required className='field h-11' value={password} onChange={(event) => { setPassword(event.target.value); active.reset(); }} />}
          </Field>
        ) : null}
        {active.error ? <p role='alert' className='text-sm text-destructive'>{active.error.message}</p> : null}
        <Button type='submit' size='lg' className='w-full' disabled={active.isPending}>{usesPassword ? (active.isPending ? 'Signing in…' : 'Sign in') : active.isPending ? 'Sending the code…' : 'Email me a code'}</Button>
      </form>
      <div className='mt-6 flex flex-wrap justify-between gap-x-6 gap-y-2 text-sm'>
        <button type='button' className={linkClass} onClick={() => { setUsesPassword(!usesPassword); active.reset(); }}>{usesPassword ? 'Email me a code instead' : 'Use a password instead'}</button>
        <Link to='/sign-up' search={{ invite }} className={linkClass}>Create an account</Link>
      </div>
    </AuthPage>
  );
}
