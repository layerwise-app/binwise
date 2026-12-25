import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { Drawing } from './Drawing';
import { LogoMark } from './Logo';
import { ThemeToggle } from './ThemeToggle';
import { Button } from './ui/button';

export function SiteHeader({ children }: { children?: ReactNode }) {
  return (
    <header className='border-b border-rule-strong'>
      <div className='mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-4 px-4 md:px-6'>
        <Link to='/' className='flex items-center gap-2.5'><LogoMark className='size-7' /><span className='text-lg font-semibold tracking-tight'>Binwise</span></Link>
        <div className='flex items-center gap-1'>
          <ThemeToggle className='grid size-9 place-items-center hover:bg-muted' />
          {children ?? <><Button variant='ghost' asChild><Link to='/sign-in'>Sign in</Link></Button><Button asChild><Link to='/try/$' params={{ _splat: '' }}>Try it</Link></Button></>}
        </div>
      </div>
    </header>
  );
}

/** The badge has a light and a dark version; CSS shows the right one. */
export function SiteFooter() {
  return (
    <footer className='border-t border-rule-strong'>
      <div className='mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-8 gap-y-5 px-4 py-8 text-sm md:px-6'>
        <nav aria-label='Footer' className='flex flex-wrap gap-x-6 gap-y-2'>
          <Link to='/try/$' params={{ _splat: '' }} className='hover:underline'>Try it</Link>
          <Link to='/sign-up' className='hover:underline'>Create an account</Link>
          <Link to='/sign-in' className='hover:underline'>Sign in</Link>
        </nav>
        <a href='https://layerwise.app' target='_blank' rel='noopener noreferrer'>
          <img src='https://layerwise.app/powered-by.png' alt='Powered by Layerwise' width={174} height={28} loading='lazy' className='block h-7 w-[174px] dark:hidden' />
          <img src='https://layerwise.app/powered-by-dark.png' alt='Powered by Layerwise' width={174} height={28} loading='lazy' className='hidden h-7 w-[174px] dark:block' />
        </a>
      </div>
    </footer>
  );
}

/** Account pages: the form on one side, a plate from the parts catalog on the other. */
export function AuthPage({ title, text, drawing, plate, children }: { title: string; text?: ReactNode; drawing: string; plate: string; children: ReactNode }) {
  return (
    <div className='flex min-h-dvh flex-col'>
      <SiteHeader />
      <main className='grid flex-1 lg:grid-cols-2'>
        <div className='flex justify-center px-4 pt-12 pb-16 md:pt-24'>
          <div className='w-full max-w-sm'>
            <h1 className='text-3xl leading-9 tracking-tight text-balance'>{title}</h1>
            {text ? <p className='mt-2 text-sm text-muted-foreground'>{text}</p> : null}
            <div className='mt-7'>{children}</div>
          </div>
        </div>
        <div className='hidden place-items-center border-l border-rule-strong bg-muted p-12 lg:grid'>
          <figure className='w-full max-w-lg'>
            <Drawing name={drawing} className='w-full [--fine-line:0.35] [--main-line:0.8]' />
            <figcaption className='mt-8 border-t border-rule-strong pt-2 font-mono text-sm'>{plate}</figcaption>
          </figure>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
