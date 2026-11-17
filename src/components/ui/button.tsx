import Link from 'next/link';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/ui/cn';

export const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold select-none ' +
    'transition-[background-color,border-color,color,transform,box-shadow] duration-200 ease-[var(--ease-out-expo)] ' +
    'hover:-translate-y-px active:translate-y-0 active:scale-[0.97] active:duration-[160ms] motion-reduce:hover:translate-y-0 disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 ' +
    '[&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'bg-accent text-on-accent shadow-[0_1px_0_color-mix(in_oklab,var(--deep)_30%,transparent)] hover:bg-accent-hover hover:shadow-[var(--shadow-lifted)]',
        secondary: 'border border-accent/70 bg-transparent text-accent-ink hover:border-accent hover:bg-accent-soft',
        ghost: 'text-ink-2 hover:bg-sunken hover:text-ink',
        danger: 'border border-danger/50 bg-transparent text-danger-ink hover:bg-danger-soft',
        link: 'h-auto rounded-sm px-0 text-accent-ink underline-offset-4 hover:translate-y-0 hover:underline',
      },
      size: {
        sm: 'h-9 px-4 text-sm',
        md: 'h-11 px-5 text-sm',
        lg: 'h-12 px-6 text-base',
      },
    },
    compoundVariants: [{ variant: 'link', className: 'h-auto px-0' }],
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);

type ButtonProps = ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { loading?: boolean };

export function Button({ className, variant, size, loading, disabled, children, type = 'button', ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <Loader2 className="animate-spin" aria-hidden /> : null}
      {children}
    </button>
  );
}

type ButtonLinkProps = ComponentProps<typeof Link> & VariantProps<typeof buttonVariants>;

export function ButtonLink({ className, variant, size, ...props }: ButtonLinkProps) {
  return <Link className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
