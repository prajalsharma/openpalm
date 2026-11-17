/* eslint-disable @next/next/no-img-element -- brand SVGs are served as-is; next/image would rasterise or require dangerouslyAllowSVG. */
import { cn } from '@/lib/ui/cn';

// Official assets (docs/BRAND.md). Both themes are rendered with an identical box; CSS shows one,
// so a theme switch never shifts layout. Sized by height only. Never retype the wordmark.
// The artwork is vertically centred in its 56-unit box, so the images are display:block (no inline
// baseline gap) and the parent centres them.
const LOGO_RATIO = 215.6 / 56;

const SIZES = {
  /** Header: 28px on mobile and tablet, 32px from 1024px. */
  header: { base: 28, lg: 32, cls: 'h-7 lg:h-8' },
  /** Footer: 24px, 28px from 640px. */
  footer: { base: 24, lg: 28, cls: 'h-6 sm:h-7' },
} as const;

/** Horizontal logo. Either a fixed `height` in px (brand minimum 20) or a responsive `size`. */
export function Logo({ height = 28, size, className }: { height?: number; size?: keyof typeof SIZES; className?: string }) {
  const h = size ? SIZES[size].lg : height;
  const width = Math.round(h * LOGO_RATIO);
  const imgCls = cn('logo-img block w-auto max-w-none', size ? SIZES[size].cls : undefined);
  const style = size ? undefined : { height, width: 'auto' };
  return (
    <span className={cn('inline-flex shrink-0 items-center leading-none', className)}>
      <img src="/brand/openpalm-logo-light.svg" alt="OpenPalm" width={width} height={h} style={style} className={cn(imgCls, 'theme-light-only')} />
      <img src="/brand/openpalm-logo-dark.svg" alt="OpenPalm" width={width} height={h} style={style} className={cn(imgCls, 'theme-dark-only')} />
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
        <img src="/brand/openpalm-symbol-dark.svg" {...common} className="block" />
      </span>
    );
  return (
    <span className={cn('inline-flex shrink-0', className)}>
      <img src="/brand/openpalm-symbol-light.svg" {...common} className="logo-img block theme-light-only" />
      <img src="/brand/openpalm-symbol-dark.svg" {...common} className="logo-img block theme-dark-only" />
    </span>
  );
}
