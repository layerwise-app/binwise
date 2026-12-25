import { useTheme } from 'next-themes';

export function ThemeToggle({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <button type='button' className={className} aria-label='Switch between light and dark' title='Light or dark' onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}>
      <svg viewBox='0 0 16 16' className='size-4' aria-hidden><circle cx='8' cy='8' r='6.25' fill='none' stroke='currentColor' strokeWidth='1.5' /><path d='M8 1.75a6.25 6.25 0 0 1 0 12.5z' fill='currentColor' /></svg>
    </button>
  );
}
