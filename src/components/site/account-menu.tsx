'use client';

import Link from 'next/link';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ChevronDown, LayoutDashboard, LogOut, UserRound } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { cn } from '@/lib/ui/cn';

/*
 * Signed-in profile menu (WAI-ARIA menu button).
 *   Button   Enter / Space / ArrowDown open on the first item; ArrowUp on the last
 *   Menu     ArrowUp/Down move, Home/End jump, Escape closes (focus back to the button), Tab closes
 *   Motion   opacity + y 4px, 160ms ease-out; instant under reduced motion (same as Listbox)
 */
const EASE = [0.23, 1, 0.32, 1] as const;

export function AccountMenu({ name, onSignOut }: { name: string; onSignOut: () => void }) {
  const reduce = useReducedMotion();
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  const items = () => [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
  const focusItem = (i: number) => {
    const all = items();
    if (all.length) all[(i + all.length) % all.length]!.focus();
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!button.current?.contains(t) && !menu.current?.contains(t)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  function openAt(i: number) {
    setOpen(true);
    requestAnimationFrame(() => focusItem(i));
  }

  function onButtonKey(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openAt(0);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      openAt(-1);
    }
  }

  function onMenuKey(e: KeyboardEvent<HTMLDivElement>) {
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusItem(at + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusItem(at - 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      focusItem(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      focusItem(-1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      button.current?.focus();
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  }

  const itemClass =
    'flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm font-semibold text-ink-2 outline-none transition-colors duration-150 hover:bg-sunken hover:text-ink focus-visible:bg-sunken focus-visible:text-ink [&_svg]:size-4 [&_svg]:text-ink-3';

  return (
    <div className="relative">
      <button
        ref={button}
        type="button"
        id={`${id}-btn`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? `${id}-menu` : undefined}
        onClick={() => (open ? setOpen(false) : setOpen(true))}
        onKeyDown={onButtonKey}
        className="inline-flex h-9 max-w-36 items-center whitespace-nowrap gap-1 rounded-full px-2.5 text-sm font-semibold text-ink-2 transition-colors duration-150 hover:bg-sunken hover:text-ink aria-expanded:bg-sunken aria-expanded:text-ink"
      >
        <UserRound aria-hidden className="hidden size-4 shrink-0 lg:max-xl:block" />
        <span className="truncate lg:max-xl:sr-only">{name}</span>
        <ChevronDown aria-hidden className={cn('size-4 shrink-0 text-ink-3 transition-transform duration-200 motion-reduce:transition-none', open && 'rotate-180')} />
      </button>
      <AnimatePresence>
        {open ? (
          <motion.div
            ref={menu}
            id={`${id}-menu`}
            role="menu"
            aria-labelledby={`${id}-btn`}
            onKeyDown={onMenuKey}
            initial={reduce ? false : { opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: EASE }}
            className="absolute right-0 top-[calc(100%+6px)] z-40 min-w-48 rounded-lg bg-surface p-1.5 shadow-[0_0_0_1px_var(--line),0_2px_4px_color-mix(in_oklab,var(--deep)_8%,transparent),0_18px_40px_-14px_color-mix(in_oklab,var(--deep)_32%,transparent)]"
          >
            <Link role="menuitem" tabIndex={-1} href="/dashboard" className={itemClass} onClick={() => setOpen(false)}>
              <LayoutDashboard aria-hidden />
              Dashboard
            </Link>
            <Link role="menuitem" tabIndex={-1} href="/dashboard/account" className={itemClass} onClick={() => setOpen(false)}>
              <UserRound aria-hidden />
              Account
            </Link>
            <div className="my-1 h-px bg-line" role="separator" />
            <button
              role="menuitem"
              tabIndex={-1}
              type="button"
              className={itemClass}
              onClick={() => {
                setOpen(false);
                onSignOut();
              }}
            >
              <LogOut aria-hidden />
              Sign out
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
