import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { SiteFooter, SiteHeader } from './Site';
import { Button } from './ui/button';

export function NotFound({ title = 'There\u2019s nothing on this shelf', children }: { title?: string; children?: ReactNode }) {
  return (
    <div className='flex min-h-dvh flex-col'>
      <SiteHeader />
      <main className='mx-auto w-full max-w-[1440px] flex-1 px-4 py-20 md:px-6 md:py-32'>
        <svg viewBox='0 0 240 96' className='w-60' fill='none' stroke='currentColor' strokeWidth='1.5' aria-hidden><path d='M2 6v88M238 6v88M2 84h236M2 30h236' /><path d='M88 84V52h64v32' strokeDasharray='5 4' /></svg>
        <h1 className='mt-8 text-3xl tracking-tight'>{title}</h1>
        <p className='mt-2 text-muted-foreground'>{children ?? 'The page may have moved, or the address has a typo.'}</p>
        <Button asChild className='mt-6'><Link to='/'>Go to the start page</Link></Button>
      </main>
      <SiteFooter />
    </div>
  );
}
