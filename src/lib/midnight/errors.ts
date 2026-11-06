// Map anything thrown by the wallet, midnight-js, the proof server or the
// indexer to a ChainError with a short, plain message. Messages never contain
// secrets: we only ever surface assert text, error codes and tags.
import type { ChainError, ChainErrorCode, Result } from '@/lib/chain/types';

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const fail = <T = never>(code: ChainErrorCode, message: string, detail?: string): Result<T> => ({
  ok: false,
  error: { code, message, ...(detail ? { detail: redact(detail) } : {}) },
});

export class ChainFailure extends Error {
  constructor(readonly chainError: ChainError) {
    super(chainError.message);
    this.name = 'ChainFailure';
  }
}

export const failure = (code: ChainErrorCode, message: string, detail?: string) =>
  new ChainFailure({ code, message, ...(detail ? { detail: redact(detail) } : {}) });

/** Strip anything that looks like a Blockfrost project id or a 32-byte+ hex blob from log detail. */
export function redact(s: string): string {
  return s.replace(/project_id=[^&\s"]+/g, 'project_id=***').slice(0, 2000);
}

/** Every message we can find in an error-ish value (Effect causes, connector errors, Error.cause chains). */
export function collectMessages(err: unknown, depth = 0, out: string[] = []): string[] {
  if (depth > 6 || err == null) return out;
  if (typeof err === 'string') {
    if (err) out.push(err);
    return out;
  }
  if (typeof err !== 'object') {
    out.push(String(err));
    return out;
  }
  const e = err as Record<string, unknown>;
  for (const k of ['reason', 'message', '_tag', 'code', 'name']) {
    if (typeof e[k] === 'string' && e[k]) out.push(e[k] as string);
  }
  for (const k of ['failure', 'defect', 'cause', 'error']) collectMessages(e[k], depth + 1, out);
  return out;
}

/** The Compact assert text, if the error is a failed circuit assert. */
export function assertText(all: string): string | null {
  // compact-runtime: "failed assert: <message>"
  const m = /failed assert:\s*([^\n]+)/i.exec(all);
  return m ? m[1]!.trim() : null;
}

export function toChainError(err: unknown, fallback = 'Something went wrong talking to Midnight.'): ChainError {
  if (err instanceof ChainFailure) return err.chainError;
  const msgs = collectMessages(err);
  const all = msgs.join(' | ');
  const detail = redact(all || String(err));
  const mk = (code: ChainErrorCode, message: string): ChainError => ({ code, message, detail });

  const asserted = assertText(all);
  if (asserted) return mk('CONTRACT_REJECTED', asserted);

  const e = (err ?? {}) as { type?: unknown; code?: unknown };
  if (e.type === 'DAppConnectorAPIError') {
    if (e.code === 'Rejected' || e.code === 'PermissionRejected') return mk('WALLET_REJECTED', 'You declined the request in your wallet.');
    if (e.code === 'Disconnected') return mk('NOT_CONNECTED', 'The wallet disconnected. Connect it again.');
  }
  if (/InsufficientFunds|insufficient funds|could not balance|not enough/i.test(all)) {
    return mk(
      'INSUFFICIENT_FUNDS',
      /dust/i.test(all) ? 'Not enough DUST to pay the fee.' : 'Not enough tUSD in your wallet for this.',
    );
  }
  if (/reject|denied|declined|cancel+ed by user/i.test(all) && /user|wallet/i.test(all)) {
    return mk('WALLET_REJECTED', 'You declined the request in your wallet.');
  }
  if (/proof server|prover|proving|6300|ProofServer/i.test(all) && /fetch|connect|ECONNREFUSED|unavailable|network|failed/i.test(all)) {
    return mk('PROOF_SERVER_UNAVAILABLE', 'The proof server is not reachable.');
  }
  if (/indexer|graphql|apollo/i.test(all) && /fetch|connect|ECONNREFUSED|network|failed|timeout/i.test(all)) {
    return mk('INDEXER_UNAVAILABLE', 'The Midnight indexer is not reachable.');
  }
  if (/ECONNREFUSED|Failed to fetch|NetworkError|fetch failed/i.test(all)) {
    return mk('INDEXER_UNAVAILABLE', 'A Midnight service is not reachable.');
  }
  if (/timed? ?out|timeout/i.test(all)) return mk('TIMEOUT', 'The network took too long to answer.');
  if (/TxFailedError|SucceedEntirely|FailEntirely|FailFallible/i.test(all)) {
    return mk('CONTRACT_REJECTED', 'The transaction was included but failed on chain.');
  }
  return mk('UNKNOWN', fallback);
}
