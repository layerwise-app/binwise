import { useMutation } from '@tanstack/react-query';
import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { linkClass } from '~/app/ui';
import { AuthPage } from '~/components/Site';
import { Button } from '~/components/ui/button';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '~/components/ui/input-otp';
import { afterSignIn, authMessage, readInvite } from '~/lib/after-sign-in';
import { track } from '~/lib/analytics';
import { authClient } from '~/lib/auth-client';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/sign-in_/otp')({
  validateSearch: (search: Record<string, unknown>) => ({ email: typeof search.email === 'string' ? search.email.trim() : '', ...readInvite(search) }),
  beforeLoad: ({ search }) => {
    if (!search.email) throw redirect({ to: '/sign-in' });
  },
  head: () => seo({ title: 'Check your email', noindex: true }),
  component: EmailCodePage
});

function EmailCodePage() {
  const navigate = useNavigate();
  const { email, invite } = Route.useSearch();
  const [otp, setOtp] = useState('');
  const verify = useMutation({
    mutationFn: async (code: string) => {
      const { error } = await authClient.signIn.emailOtp({ email, otp: code });
      if (error) throw new Error(authMessage(error, 'This code isn\u2019t right.'));
    },
    onSuccess: () => {
      track('login_completed', { method: 'email_code' });
      return navigate(afterSignIn(invite));
    }
  });
  const resend = useMutation({
    mutationFn: async () => {
      const { error } = await authClient.emailOtp.sendVerificationOtp({ email, type: 'sign-in' });
      if (error) throw new Error(authMessage(error, 'The code couldn\u2019t be sent. Try again.'));
    }
  });
  return (
    <AuthPage title='Check your email' text={<>Enter the six-digit code we sent to <span className='break-all text-foreground'>{email}</span>.</>} drawing='pump' plate='Floor pump, dual head, 11 bar'>
      <form className='space-y-4' onSubmit={(event) => { event.preventDefault(); verify.mutate(otp); }}>
        <InputOTP autoFocus autoComplete='one-time-code' aria-label='Six-digit code' containerClassName='w-full' maxLength={6} value={otp} onChange={(value) => { setOtp(value); verify.reset(); if (value.length === 6) verify.mutate(value); }}>
          <InputOTPGroup className='w-full'>{Array.from({ length: 6 }, (_, index) => <InputOTPSlot key={index} index={index} className='h-12 flex-1 font-mono text-xl' />)}</InputOTPGroup>
        </InputOTP>
        {verify.error ? <p role='alert' className='text-sm text-destructive'>{verify.error.message}</p> : null}
        <Button type='submit' size='lg' className='w-full' disabled={otp.length < 6 || verify.isPending}>{verify.isPending ? 'Checking…' : 'Sign in'}</Button>
      </form>
      <div className='mt-6 flex flex-wrap justify-between gap-x-6 gap-y-2 text-sm'>
        <button type='button' className={linkClass} disabled={resend.isPending} onClick={() => resend.mutate()}>{resend.isPending ? 'Sending…' : resend.isSuccess ? 'Sent again' : 'Send a new code'}</button>
        <Link to='/sign-in' search={{ invite }} className={linkClass}>Use another email</Link>
      </div>
      {resend.error ? <p role='alert' className='mt-3 text-sm text-destructive'>{resend.error.message}</p> : null}
    </AuthPage>
  );
}
