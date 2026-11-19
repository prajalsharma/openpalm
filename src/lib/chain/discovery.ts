// Midnight wallet discovery and connection: the ONLY module that reads
// `window.midnight`. Lightweight on purpose (no ledger WASM), so the wallet
// picker and "Sign in with Midnight" work without loading the chain adapter.
// adapter.ts connects through here too.
//
// Each wallet injects one InitialAPI per supported API version under its own
// key (1AM: "1am"; Lace: a UUID), with rdns/name/icon/apiVersion/connect
// (DApp Connector API v4, CAIP-372 draft). VERSION-SENSITIVE: the supported
// apiVersion range lives here.
'use client';

import type { ConnectedAPI, InitialAPI } from '@midnight-ntwrk/dapp-connector-api';

/** Major versions of the DApp Connector API this app speaks. */
export const SUPPORTED_API_MAJORS = [4] as const;
/** How long we wait for a wallet to answer connect() before saying it is not responding. */
export const CONNECT_TIMEOUT_MS = 60_000;

export interface DiscoveredWallet {
  /** Key under window.midnight. Stable per install; used to remember the last wallet. */
  id: string;
  name: string;
  /** Safe to put in <img src>: https: or data:image/ only, else null. */
  icon: string | null;
  apiVersion: string;
  /** Reverse-DNS wallet id (e.g. "com.midnight.1am", "io.lace.wallet"). */
  rdns: string;
  supported: boolean;
}

export type WalletConnectErrorCode = 'NOT_FOUND' | 'LOCKED' | 'REJECTED' | 'WRONG_NETWORK' | 'UNSUPPORTED_VERSION' | 'TIMEOUT' | 'UNKNOWN';

export class WalletConnectError extends Error {
  constructor(
    readonly code: WalletConnectErrorCode,
    message: string,
    readonly detail?: string,
  ) {
    super(message);
    this.name = 'WalletConnectError';
  }
}

type MidnightGlobal = Record<string, InitialAPI | undefined>;

function midnightGlobal(): MidnightGlobal | null {
  if (typeof window === 'undefined') return null;
  const m = (window as unknown as { midnight?: unknown }).midnight;
  return m && typeof m === 'object' ? (m as MidnightGlobal) : null;
}

function safeIcon(icon: unknown): string | null {
  if (typeof icon !== 'string' || icon.length > 200_000) return null;
  if (/^data:image\/(png|svg\+xml|jpeg|webp|gif);/i.test(icon)) return icon;
  try {
    const u = new URL(icon);
    return u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

function cleanText(v: unknown, max: number): string {
  return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '';
}

export function isSupportedApiVersion(v: string): boolean {
  const major = Number(/^(\d+)\./.exec(v)?.[1] ?? NaN);
  return (SUPPORTED_API_MAJORS as readonly number[]).includes(major);
}

function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

/**
 * Every compliant wallet under window.midnight. One entry per wallet (rdns):
 * when a wallet injects several API versions, the newest supported one wins.
 */
export function listWallets(): DiscoveredWallet[] {
  const g = midnightGlobal();
  if (!g) return [];
  const byRdns = new Map<string, DiscoveredWallet>();
  for (const [id, api] of Object.entries(g)) {
    if (!api || typeof api !== 'object' || typeof api.connect !== 'function') continue;
    const apiVersion = cleanText(api.apiVersion, 32);
    const rdns = cleanText(api.rdns, 120) || `key:${id}`;
    const w: DiscoveredWallet = {
      id,
      name: cleanText(api.name, 60) || 'Midnight wallet',
      icon: safeIcon(api.icon),
      apiVersion,
      rdns,
      supported: isSupportedApiVersion(apiVersion),
    };
    const prev = byRdns.get(rdns);
    const better = !prev || (w.supported && !prev.supported) || (w.supported === prev.supported && compareVersions(w.apiVersion, prev.apiVersion) > 0);
    if (better) byRdns.set(rdns, w);
  }
  return [...byRdns.values()].sort((a, b) => Number(b.supported) - Number(a.supported) || a.name.localeCompare(b.name));
}

export function getInitialApi(id: string): InitialAPI | null {
  const api = midnightGlobal()?.[id];
  return api && typeof api.connect === 'function' ? api : null;
}

function collectText(e: unknown): string {
  const parts: string[] = [];
  let cur: unknown = e;
  for (let i = 0; i < 4 && cur; i++) {
    if (typeof cur === 'string') parts.push(cur);
    else if (typeof cur === 'object') {
      const o = cur as { message?: unknown; reason?: unknown; code?: unknown; cause?: unknown };
      for (const k of [o.message, o.reason, o.code]) if (typeof k === 'string') parts.push(k);
      cur = o.cause;
      continue;
    }
    break;
  }
  return parts.join(' | ').slice(0, 500);
}

/** Map anything a wallet throws to one of our plain codes. */
export function toWalletConnectError(e: unknown, networkLabel: string): WalletConnectError {
  if (e instanceof WalletConnectError) return e;
  const text = collectText(e);
  const o = (e ?? {}) as { type?: unknown; code?: unknown };
  if (/lock/i.test(text)) return new WalletConnectError('LOCKED', 'Your wallet is locked. Unlock it, then try again.', text);
  if ((o.type === 'DAppConnectorAPIError' && (o.code === 'Rejected' || o.code === 'PermissionRejected')) || /reject|denied|declined|cancel/i.test(text)) {
    return new WalletConnectError('REJECTED', 'You declined in the wallet. Nothing was shared.', text);
  }
  if (/network/i.test(text)) return new WalletConnectError('WRONG_NETWORK', `Switch your wallet to ${networkLabel}, then try again.`, text);
  return new WalletConnectError('UNKNOWN', 'The wallet did not connect. Try again.', text);
}

/** connect(), with a timeout and a network check. Throws WalletConnectError. */
export async function connectWallet(id: string, networkId: string, networkLabel: string, timeoutMs = CONNECT_TIMEOUT_MS): Promise<{ api: ConnectedAPI; wallet: DiscoveredWallet }> {
  const wallet = listWallets().find((w) => w.id === id) ?? null;
  const initial = getInitialApi(id);
  if (!wallet || !initial) throw new WalletConnectError('NOT_FOUND', 'That wallet is not installed in this browser.');
  if (!wallet.supported) {
    throw new WalletConnectError('UNSUPPORTED_VERSION', `${wallet.name} uses connector version ${wallet.apiVersion || 'unknown'}. Update the wallet, then try again.`);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new WalletConnectError('TIMEOUT', `${wallet.name} is not responding. Open the wallet, check it is unlocked, then try again.`)),
      timeoutMs,
    );
  });
  let api: ConnectedAPI;
  try {
    api = await Promise.race([initial.connect(networkId), timeout]);
  } catch (e) {
    throw toWalletConnectError(e, networkLabel);
  } finally {
    clearTimeout(timer);
  }
  try {
    const cfg = await api.getConfiguration();
    if (cfg.networkId !== networkId) {
      throw new WalletConnectError('WRONG_NETWORK', `Your wallet is on ${cfg.networkId}. Switch it to ${networkLabel}, then try again.`);
    }
  } catch (e) {
    throw toWalletConnectError(e, networkLabel);
  }
  return { api, wallet };
}

// ───────── Last-used wallet (per browser convenience; never required) ─────────

const LAST_KEY = 'openpalm.wallet.last';

export function rememberWallet(id: string | null): void {
  try {
    if (id) localStorage.setItem(LAST_KEY, id);
    else localStorage.removeItem(LAST_KEY);
  } catch {
    /* storage blocked */
  }
}

export function lastWalletId(): string | null {
  try {
    return localStorage.getItem(LAST_KEY);
  } catch {
    return null;
  }
}

// ───────── Install options (verified official links) ─────────

export interface InstallOption {
  name: string;
  href: string;
  note: string;
}

/**
 * Official install links.
 *   1AM: Chrome Web Store listing named by the Midnight docs community-wallets reference
 *        (docs.midnight.network/sdks/community/wallets/community-wallets-reference).
 *   Lace: Chrome Web Store listing linked from https://www.lace.io/ (the official site).
 */
export const INSTALL_OPTIONS: InstallOption[] = [
  { name: '1AM Wallet', href: 'https://chromewebstore.google.com/detail/1am/bphnkdkcnfhompoegfpgnkidcjfbojjp', note: 'Chrome Web Store' },
  { name: 'Lace Wallet', href: 'https://chromewebstore.google.com/detail/lace/gafhhkghbfjjkeiendhlofajokpaflmk', note: 'Chrome Web Store' },
];
