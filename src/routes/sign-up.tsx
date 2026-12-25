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

export const Route = createFileRoute('/sign-up')({
  validateSearch: readInvite,
  head: () => seo({ title: 'Create an account', noindex: true }),
  component: SignUpPage
});

function SignUpPage() {
  const navigate = useNavigate();
  const { invite } = Route.useSearch();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const signUp = useMutation({
    mutationFn: async () => {
      const { error } = await authClient.signUp.email({ name, email, password });
      if (error) throw new Error(authMessage(error, 'The account couldn\u2019t be created. Try again.'));
    },
    onSuccess: () => {
      track('signup_completed', { method: 'password' });
      return navigate(afterSignIn(invite));
    }
  });
  return (
    <AuthPage title='Create an account' text={invite ? 'Use the address your invitation was sent to.' : 'You start with an empty workspace of your own.'} drawing='cassette' plate='Cassette, 11-speed, 11–32'>
      <form className='space-y-4' onSubmit={(event) => { event.preventDefault(); signUp.mutate(); }}>
        <Field label='Name' hint='Shown next to the movements you record.'>{(id, hint) => <input id={id} aria-describedby={hint} autoComplete='name' autoFocus required maxLength={80} className='field h-11' value={name} onChange={(event) => setName(event.target.value)} />}</Field>
        <Field label='Email'>{(id) => <input id={id} type='email' autoComplete='email' required className='field h-11' value={email} onChange={(event) => { setEmail(event.target.value); signUp.reset(); }} />}</Field>
        <Field label='Password' hint='At least 8 characters.'>{(id, hint) => <input id={id} aria-describedby={hint} type='password' autoComplete='new-password' minLength={8} maxLength={128} required className='field h-11' value={password} onChange={(event) => { setPassword(event.target.value); signUp.reset(); }} />}</Field>
        {signUp.error ? <p role='alert' className='text-sm text-destructive'>{signUp.error.message}</p> : null}
        <Button type='submit' size='lg' className='w-full' disabled={signUp.isPending}>{signUp.isPending ? 'Creating it…' : 'Create account'}</Button>
      </form>
      <p className='mt-6 text-sm text-muted-foreground'>Already have one? <Link to='/sign-in' search={{ invite }} className={`text-foreground ${linkClass}`}>Sign in</Link></p>
    </AuthPage>
  );
}
