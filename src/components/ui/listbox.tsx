'use client';

import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, ChevronDown } from 'lucide-react';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/ui/cn';

/*
 * Brand select: a button that opens a listbox popover (WAI-ARIA "select-only combobox" behaviour
 * with aria-activedescendant). Replaces native <select> in user-facing UI.
 *
 *   Trigger   Enter / Space / ArrowDown / ArrowUp open; type-ahead jumps while closed too
 *   Listbox   ArrowUp/Down move, Home/End jump, type-ahead (0.5s buffer), Enter/Space choose,
 *             Escape closes, Tab chooses the active option and moves on; focus returns to the trigger
 *   Pointer   click an option; click outside closes
 *
 * The popover is portalled with fixed positioning so overflow containers never clip it, and it flips
 * above the trigger when there is no room below. Motion: opacity + y 4px, 160ms ease-out; instant
 * under reduced motion. Works with <label htmlFor={id}> (a button is labelable).
 */
export type ListboxOption<V extends string> = { value: V; label: string; disabled?: boolean };

const EASE = [0.23, 1, 0.32, 1] as const;
const TYPEAHEAD_MS = 500;

export function Listbox<V extends string>({
  id,
  value,
  options,
  onChange,
  placeholder = 'Choose one',
  disabled,
  size = 'md',
  className,
  popoverClassName,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledby,
  'aria-describedby': ariaDescribedby,
  'aria-invalid': ariaInvalid,
}: {
  id?: string;
  value: V | '' | null;
  options: ListboxOption<V>[];
  onChange: (value: V) => void;
  placeholder?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  className?: string;
  popoverClassName?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
}) {
  const reduce = useReducedMotion();
  const auto = useId();
  const triggerId = id ?? `lb-${auto}`;
  const listId = `${triggerId}-list`;
  const optId = (i: number) => `${triggerId}-opt-${i}`;

  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; above: boolean } | null>(null);
  const typed = useRef({ text: '', at: 0 });
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : null;
  const enabled = (i: number) => i >= 0 && i < options.length && !options[i]!.disabled;

  const step = (from: number, dir: 1 | -1) => {
    for (let i = from + dir, n = 0; n < options.length; i += dir, n++) {
      const k = (i + options.length) % options.length;
      if (enabled(k)) return k;
    }
    return from;
  };
  const firstEnabled = () => options.findIndex((o) => !o.disabled);
  const lastEnabled = () => {
    for (let i = options.length - 1; i >= 0; i--) if (enabled(i)) return i;
    return -1;
  };

  const place = useCallback(() => {
    const t = trigger.current;
    if (!t) return;
    const r = t.getBoundingClientRect();
    const want = Math.min(320, options.length * 40 + 12);
    const above = window.innerHeight - r.bottom < want + 12 && r.top > want + 12;
    setPos({ left: r.left, top: above ? r.top - 6 : r.bottom + 6, width: Math.max(r.width, 176), above });
  }, [options.length]);

  const openList = (at?: number) => {
    if (disabled) return;
    place();
    setActive(at ?? (selectedIndex >= 0 ? selectedIndex : firstEnabled()));
    setOpen(true);
  };
  const close = (focusTrigger = true) => {
    setOpen(false);
    if (focusTrigger) trigger.current?.focus();
  };
  const choose = (i: number, focusTrigger = true) => {
    if (!enabled(i)) return;
    const o = options[i]!;
    if (o.value !== value) onChange(o.value);
    close(focusTrigger);
  };

  const typeahead = (key: string, from: number) => {
    const now = Date.now();
    typed.current = { text: (now - typed.current.at > TYPEAHEAD_MS ? '' : typed.current.text) + key.toLowerCase(), at: now };
    const q = typed.current.text;
    const order = options.map((_, i) => (from + 1 + i) % options.length);
    const hit = order.find((i) => enabled(i) && options[i]!.label.toLowerCase().startsWith(q)) ?? order.find((i) => enabled(i) && options[i]!.label.toLowerCase().startsWith(q[0]!));
    return hit ?? -1;
  };

  useLayoutEffect(() => {
    if (!open) return;
    list.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (trigger.current?.contains(t) || list.current?.contains(t)) return;
      close(false);
    };
    const onMove = () => place();
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('resize', onMove);
      window.removeEventListener('scroll', onMove, true);
    };
  }, [open, place]);

  useEffect(() => {
    if (open && active >= 0) document.getElementById(optId(active))?.scrollIntoView({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, active]);

  function onTriggerKey(e: KeyboardEvent<HTMLButtonElement>) {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
      e.preventDefault();
      openList(e.key === 'ArrowUp' && selectedIndex < 0 ? lastEnabled() : undefined);
    } else if (e.key.length === 1 && /\S/.test(e.key)) {
      const hit = typeahead(e.key, selectedIndex);
      if (hit >= 0) onChange(options[hit]!.value);
    }
  }

  function onListKey(e: KeyboardEvent<HTMLUListElement>) {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setActive((a) => step(a, 1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setActive((a) => step(a, -1));
        break;
      case 'Home':
        e.preventDefault();
        setActive(firstEnabled());
        break;
      case 'End':
        e.preventDefault();
        setActive(lastEnabled());
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        choose(active);
        break;
      case 'Escape':
        e.preventDefault();
        close();
        break;
      case 'Tab':
        // Focus goes back to the trigger first, so the browser's Tab continues from there.
        choose(active);
        break;
      default:
        if (e.key.length === 1 && /\S/.test(e.key)) {
          const hit = typeahead(e.key, active);
          if (hit >= 0) setActive(hit);
        }
    }
  }

  return (
    <>
      <button
        ref={trigger}
        id={triggerId}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledby ? `${ariaLabelledby} ${triggerId}` : undefined}
        aria-describedby={ariaDescribedby}
        aria-invalid={ariaInvalid}
        onClick={() => (open ? close() : openList())}
        onKeyDown={onTriggerKey}
        className={cn(
          'group inline-flex w-full min-w-0 items-center justify-between gap-3 rounded-[12px] border bg-surface text-left text-ink',
          'border-line-strong transition-[border-color,box-shadow,transform] duration-200 ease-[var(--ease-out)] hover:border-ink-3 active:scale-[0.99]',
          'focus-visible:border-accent focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-accent/20',
          'aria-expanded:border-accent aria-invalid:border-danger disabled:cursor-not-allowed disabled:bg-sunken disabled:opacity-60',
          size === 'md' ? 'h-11 px-4 text-base' : 'h-9 px-3 text-sm',
          className,
        )}
      >
        <span className={cn('truncate', selected ? 'font-semibold' : 'text-ink-3')}>{selected?.label ?? placeholder}</span>
        <ChevronDown
          aria-hidden
          className={cn('size-4 shrink-0 text-ink-3 transition-transform duration-200 ease-[var(--ease-out)] motion-reduce:transition-none', open && 'rotate-180 text-accent-ink')}
        />
      </button>
      {mounted
        ? createPortal(
            <AnimatePresence>
              {open && pos ? (
                <motion.ul
                  ref={list}
                  key="list"
                  id={listId}
                  role="listbox"
                  tabIndex={-1}
                  aria-labelledby={ariaLabelledby ?? triggerId}
                  aria-activedescendant={active >= 0 ? optId(active) : undefined}
                  onKeyDown={onListKey}
                  initial={reduce ? false : { opacity: 0, y: pos.above ? 4 : -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: pos.above ? 4 : -4 }}
                  transition={{ duration: 0.16, ease: EASE }}
                  style={{ position: 'fixed', left: pos.left, top: pos.top, minWidth: pos.width, translate: pos.above ? '0 -100%' : undefined }}
                  className={cn(
                    'z-50 max-h-80 overflow-auto rounded-lg bg-surface p-1.5 text-sm outline-none',
                    'shadow-[0_0_0_1px_var(--line),0_2px_4px_color-mix(in_oklab,var(--deep)_8%,transparent),0_18px_40px_-14px_color-mix(in_oklab,var(--deep)_32%,transparent)]',
                    popoverClassName,
                  )}
                >
                  {options.map((o, i) => {
                    const isSel = i === selectedIndex;
                    const isActive = i === active;
                    return (
                      <li
                        key={o.value || `empty-${i}`}
                        id={optId(i)}
                        role="option"
                        aria-selected={isSel}
                        aria-disabled={o.disabled || undefined}
                        onPointerMove={() => !o.disabled && setActive(i)}
                        onClick={() => choose(i)}
                        className={cn(
                          'flex cursor-pointer items-center justify-between gap-6 rounded-md px-3 py-2.5 transition-colors duration-150',
                          isActive ? 'bg-accent-soft text-accent-ink' : 'text-ink',
                          isSel && 'font-semibold',
                          o.disabled && 'cursor-not-allowed text-ink-3 opacity-60',
                        )}
                      >
                        <span className="truncate">{o.label}</span>
                        <Check aria-hidden className={cn('size-4 shrink-0 text-accent-ink', isSel ? 'opacity-100' : 'opacity-0')} />
                      </li>
                    );
                  })}
                </motion.ul>
              ) : null}
            </AnimatePresence>,
            document.body,
          )
        : null}
    </>
  );
}
