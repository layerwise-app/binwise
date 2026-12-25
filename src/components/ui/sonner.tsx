import { useTheme } from 'next-themes';
import { Toaster as Sonner, type ToasterProps } from 'sonner';

function Toaster(props: ToasterProps) {
  const { theme = 'system' } = useTheme();
  return (
    <Sonner
      theme={theme as ToasterProps['theme']}
      position='bottom-right'
      offset={16}
      mobileOffset={{ bottom: 80 }}
      style={{
        '--normal-bg': 'var(--primary)',
        '--normal-text': 'var(--primary-foreground)',
        '--normal-border': 'var(--primary)',
        '--border-radius': 'var(--radius)',
        fontFamily: 'var(--font-body)'
      } as React.CSSProperties}
      toastOptions={{ classNames: { description: 'text-current! opacity-75', actionButton: 'bg-background! text-foreground! rounded-none!' } }}
      {...props}
    />
  );
}

export { Toaster };
