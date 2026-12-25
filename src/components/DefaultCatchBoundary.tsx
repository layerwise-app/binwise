import { Link, useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { AppError } from '~/core/errors';
import { SiteHeader } from './Site';
import { Button } from './ui/button';

export function DefaultCatchBoundary({ error }: ErrorComponentProps) {
  const router = useRouter();
  console.error(error);
  return (
    <div className='flex min-h-dvh flex-col'>
      <SiteHeader><span /></SiteHeader>
      <main role='alert' className='mx-auto w-full max-w-[1440px] flex-1 px-4 py-20 md:px-6 md:py-32'>
        <h1 className='text-3xl tracking-tight'>This page didn’t load</h1>
        <p className='mt-2 text-muted-foreground'>{error instanceof AppError ? error.message : 'Something went wrong on our side. Your stock is safe.'}</p>
        <div className='mt-6 flex gap-2'>
          <Button onClick={() => void router.invalidate()}>Try again</Button>
          <Button variant='outline' asChild><Link to='/'>Go to the start page</Link></Button>
        </div>
      </main>
    </div>
  );
}
