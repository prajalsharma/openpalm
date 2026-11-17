/* eslint-disable @next/next/no-img-element -- brand SVGs are served as-is; next/image would rasterise or require dangerouslyAllowSVG. */
import { cn } from '@/lib/ui/cn';

// Official assets (docs/BRAND.md). Both themes are rendered; CSS shows one.
// Sized by height only. Never retype the wordmark.
const LOGO_RATIO = 215.6 / 56;

/** Horizontal logo. `height` in px (brand minimum 20). */
export function Logo({ height = 28, className }: { height?: number; className?: string }) {
  const width = Math.round(height * LOGO_RATIO);
  const common = { width, height, style: { height, width: 'auto' } } as const;
  return (
    <span className={cn('inline-flex shrink-0 items-center', className)}>
      <img src="/brand/openpalm-logo-light.svg" alt="OpenPalm" {...common} className="theme-light-only" />
      <img src="/brand/openpalm-logo-dark.svg" alt="OpenPalm" {...common} className="theme-dark-only" />
    </span>
  );
}

/** Symbol only: tight spaces and empty image slots (brand minimum 24px). Decorative unless `label` is given. */
export function LogoSymbol({ size = 32, className, label, onDark }: { size?: number; className?: string; label?: string; onDark?: boolean }) {
  const common = { width: size, height: size, alt: label ?? '', 'aria-hidden': label ? undefined : true } as const;
  // On a Deep Forest or Dark Surface panel the dark-theme asset is correct in both themes.
  if (onDark)
    return (
      <span className={cn('inline-flex shrink-0', className)}>
        <img src="/brand/openpalm-symbol-dark.svg" {...common} />
      </span>
    );
  return (
    <span className={cn('inline-flex shrink-0', className)}>
      <img src="/brand/openpalm-symbol-light.svg" {...common} className="theme-light-only" />
      <img src="/brand/openpalm-symbol-dark.svg" {...common} className="theme-dark-only" />
    </span>
  );
}
