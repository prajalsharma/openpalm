import type { ReactNode } from 'react';
import { cn } from '@/lib/ui/cn';

export function Container({ children, className, size = 'wide' }: { children: ReactNode; className?: string; size?: 'wide' | 'narrow' }) {
  return <div className={cn('mx-auto w-full px-4 sm:px-6 lg:px-8', size === 'wide' ? 'max-w-6xl' : 'max-w-3xl', className)}>{children}</div>;
}
