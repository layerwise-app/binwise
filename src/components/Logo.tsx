/** A "B" of two stacked bins, the lower one running low. The same shape as `public/logo.svg`. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox='0 0 64 64' className={className} aria-hidden>
      <rect width='64' height='64' fill='currentColor' />
      <path d='M12 8h36v22h4v26H12zM20 16v12h20V16zM20 36v12h24V36z' fill='var(--background)' fillRule='evenodd' />
      <path d='M20 36h24v12H20z' fill='var(--signal)' />
    </svg>
  );
}
