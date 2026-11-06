// Formatting helpers shared by server and client components.
// tUSD is a test token: 1 tUSD = 10^TUSD_DECIMALS base units (lead-owned constant).
import { TUSD_DECIMALS, TUSD_SYMBOL } from '@/types/token';

export { TUSD_DECIMALS, TUSD_SYMBOL };
export const TUSD_DISCLAIMER = 'tUSD is a test token with no monetary value.';
const SCALE = 10n ** BigInt(TUSD_DECIMALS);

export function toBigInt(v: bigint | string | number | null | undefined): bigint {
  if (typeof v === 'bigint') return v;
  if (v === null || v === undefined || v === '') return 0n;
  try {
    return BigInt(typeof v === 'number' ? Math.trunc(v) : v);
  } catch {
    return 0n;
  }
}

/** Base units -> "1,250.5" (trailing zeros trimmed, max 2 decimals unless precise). */
export function formatAmount(base: bigint | string, opts: { precise?: boolean } = {}): string {
  const v = toBigInt(base);
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const whole = abs / SCALE;
  const frac = abs % SCALE;
  const wholeStr = whole.toLocaleString('en-US');
  let fracStr = frac.toString().padStart(TUSD_DECIMALS, '0');
  if (!opts.precise) fracStr = fracStr.slice(0, 2);
  fracStr = fracStr.replace(/0+$/, '');
  return `${neg ? '-' : ''}${wholeStr}${fracStr ? `.${fracStr}` : ''}`;
}

export function formatTusd(base: bigint | string, opts: { precise?: boolean } = {}): string {
  return `${formatAmount(base, opts)} ${TUSD_SYMBOL}`;
}

/** "1250.50" -> base units, or null if not a valid non-negative amount. */
export function parseTusd(input: string): bigint | null {
  const s = input.trim().replace(/,/g, '');
  if (!/^\d*(\.\d*)?$/.test(s) || s === '' || s === '.') return null;
  const [w = '0', f = ''] = s.split('.');
  if (f.length > TUSD_DECIMALS) return null;
  return BigInt(w || '0') * SCALE + BigInt((f || '').padEnd(TUSD_DECIMALS, '0') || '0');
}

export function percent(part: bigint, whole: bigint): number {
  if (whole <= 0n) return 0;
  const p = Number((part * 10000n) / whole) / 100;
  return Math.max(0, Math.min(100, p));
}

export function shortHex(hex: string | null | undefined, head = 6, tail = 4): string {
  if (!hex) return '';
  const h = hex.replace(/^0x/, '');
  if (h.length <= head + tail + 1) return h;
  return `${h.slice(0, head)}…${h.slice(-tail)}`;
}

const dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatDate(iso: string | number | Date): string {
  const d = iso instanceof Date ? iso : new Date(typeof iso === 'number' ? iso : iso);
  return Number.isNaN(d.getTime()) ? '' : dateFmt.format(d);
}

export function formatDateTime(iso: string | number | Date): string {
  const d = iso instanceof Date ? iso : new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : dateTimeFmt.format(d);
}

/** "12 days left", "Ends today", "Ended 3 Nov 2026". */
export function deadlineLabel(deadline: string | number, now = Date.now()): string {
  const t = typeof deadline === 'number' ? deadline * 1000 : new Date(deadline).getTime();
  const diff = t - now;
  if (diff <= 0) return `Ended ${formatDate(t)}`;
  const days = Math.floor(diff / 86_400_000);
  if (days === 0) return 'Ends today';
  if (days === 1) return '1 day left';
  return `${days} days left`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
