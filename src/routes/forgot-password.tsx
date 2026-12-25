import { useMutation } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useState } from 'react';
import { Field, linkClass } from '~/app/ui';
import { AuthPage } from '~/components/Site';
import { Button } from '~/components/ui/button';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '~/components/ui/input-otp';
import { authMessage } from '~/lib/after-sign-in';
import { track } from '~/lib/analytics';
import { authClient } from '~/lib/auth-client';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/forgot-password')({
  head: () => seo({ title: 'Reset your password', noindex: true }),
  component: ForgotPasswordPage
});

const plate = { drawing: 'multitool', plate: 'Folding tool, 15 functions' };

function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const request = useMutation({
    mutationFn: async () => {
      const { error } = await authClient.emailOtp.requestPasswordReset({ email });
      if (error) throw new Error(authMessage(error, 'The code couldn\u2019t be sent. Try again.'));
    }
  });
  const reset = useMutation({
    mutationFn: async () => {
      const { error } = await authClient.emailOtp.resetPassword({ email, otp, password });
      if (error) throw new Error(authMessage(error, 'The password couldn\u2019t be changed. Try again.'));
    },
    onSuccess: () => track('password_reset_completed')
  });

  if (reset.isSuccess) {
    return <AuthPage title='Your password is changed' text='Sign in with the new one.' {...plate}><Button asChild size='lg' className='w-full'><Link to='/sign-in'>Sign in</Link></Button></AuthPage>;
  }
  if (!request.isSuccess) {
    return (
      <AuthPage title='Reset your password' text='We’ll email you a six-digit code.' {...plate}>
        <form className='space-y-4' onSubmit={(event) => { event.preventDefault(); request.mutate(); }}>
          <Field label='Email'>{(id) => <input id={id} type='email' autoComplete='email' autoFocus required className='field h-11' value={email} onChange={(event) => { setEmail(event.target.value); request.reset(); }} />}</Field>
          {request.error ? <p role='alert' className='text-sm text-destructive'>{request.error.message}</p> : null}
          <Button type='submit' size='lg' className='w-full' disabled={request.isPending}>{request.isPending ? 'Sending the code…' : 'Email me a code'}</Button>
        </form>
        <p className='mt-6 text-sm'><Link to='/sign-in' className={linkClass}>Back to sign in</Link></p>
      </AuthPage>
    );
  }
  return (
    <AuthPage title='Choose a new password' text={<>If <span className='break-all text-foreground'>{email}</span> has an account, a code is on its way.</>} {...plate}>
      <form className='space-y-4' onSubmit={(event) => { event.preventDefault(); reset.mutate(); }}>
        <InputOTP autoFocus autoComplete='one-time-code' aria-label='Six-digit code' containerClassName='w-full' maxLength={6} value={otp} onChange={(value) => { setOtp(value); reset.reset(); }}>
          <InputOTPGroup className='w-full'>{Array.from({ length: 6 }, (_, index) => <InputOTPSlot key={index} index={index} className='h-12 flex-1 font-mono text-xl' />)}</InputOTPGroup>
        </InputOTP>
        <Field label='New password' hint='At least 8 characters.'>{(id, hint) => <input id={id} aria-describedby={hint} type='password' autoComplete='new-password' minLength={8} maxLength={128} required className='field h-11' value={password} onChange={(event) => { setPassword(event.target.value); reset.reset(); }} />}</Field>
        {reset.error ? <p role='alert' className='text-sm text-destructive'>{reset.error.message}</p> : null}
        <Button type='submit' size='lg' className='w-full' disabled={otp.length < 6 || reset.isPending}>{reset.isPending ? 'Saving…' : 'Change the password'}</Button>
      </form>
      <p className='mt-6 text-sm'><button type='button' className={linkClass} onClick={() => { setOtp(''); request.reset(); }}>Use another email, or send a new code</button></p>
    </AuthPage>
  );
}
