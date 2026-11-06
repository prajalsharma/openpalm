// HTTP helpers shared by every route handler (Agent 2 + Agent 4).
import { ZodError, type ZodType, type ZodTypeDef } from 'zod';

export type ApiErrorCode =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'VALIDATION_ERROR'
  | 'INVALID_JSON'
  | 'CONFLICT'
  | 'INVALID_STATE'
  | 'CHAIN_MISMATCH'
  | 'CHAIN_UNAVAILABLE'
  | 'RATE_LIMITED'
  | 'PAYLOAD_TOO_LARGE'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'SUPABASE_NOT_CONFIGURED'
  | 'PROFILE_MISSING'
  | 'INTEGRITY_ERROR'
  | 'INTERNAL';

export class HttpError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode | string;
  readonly details?: unknown;

  constructor(status: number, code: ApiErrorCode | string, message: string, details?: unknown) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function supabaseNotConfigured(): HttpError {
  return new HttpError(
    503,
    'SUPABASE_NOT_CONFIGURED',
    'The database is not configured on this server yet. Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY.',
  );
}

export function jsonResponse(body: unknown, init?: number | ResponseInit): Response {
  const resInit: ResponseInit = typeof init === 'number' ? { status: init } : (init ?? {});
  const headers = new Headers(resInit.headers);
  headers.set('content-type', 'application/json; charset=utf-8');
  if (!headers.has('cache-control')) headers.set('cache-control', 'no-store');
  return new Response(JSON.stringify(body, bigintReplacer), { ...resInit, headers });
}

/** JSON.stringify replacer: bigints become decimal strings. */
export function bigintReplacer(_key: string, value: unknown): unknown {
  return typeof value === 'bigint' ? value.toString() : value;
}

function zodMessage(e: ZodError): string {
  const first = e.issues[0];
  if (!first) return 'Invalid request.';
  const path = first.path.length ? `${first.path.join('.')}: ` : '';
  return `${path}${first.message}`;
}

export function toErrorResponse(e: unknown): Response {
  if (e instanceof HttpError) {
    const error: Record<string, unknown> = { code: e.code, message: e.message };
    if (e.details !== undefined) error.details = e.details;
    const headers: Record<string, string> = {};
    if (e.status === 429 && typeof e.details === 'object' && e.details && 'retryAfter' in e.details) {
      headers['retry-after'] = String((e.details as { retryAfter: number }).retryAfter);
    }
    return jsonResponse({ error }, { status: e.status, headers });
  }
  if (e instanceof ZodError) {
    return jsonResponse(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: zodMessage(e),
          details: e.issues.slice(0, 20).map((i) => ({ path: i.path.join('.'), message: i.message })),
        },
      },
      400,
    );
  }
  // Unknown failure: log the type and message only (no request bodies, no PII).
  const msg = e instanceof Error ? `${e.name}: ${e.message}` : 'non-error thrown';
  console.error('[api] unhandled error', msg.slice(0, 500));
  return jsonResponse({ error: { code: 'INTERNAL', message: 'Something went wrong on our side.' } }, 500);
}

/** Parse and validate a JSON request body. Throws HttpError(400) / ZodError. */
export async function parseJsonBody<T>(req: Request, schema: ZodType<T, ZodTypeDef, unknown>, maxBytes = 256 * 1024): Promise<T> {
  const len = Number(req.headers.get('content-length') ?? '0');
  if (len > maxBytes) throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
  let text: string;
  try {
    text = await req.text();
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Could not read the request body.');
  }
  if (text.length > maxBytes) throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
  let raw: unknown;
  try {
    raw = text.length ? JSON.parse(text) : {};
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
  }
  return schema.parse(raw);
}

/** Validate route params ([id], [slug], …). Invalid → 404 so ids are not probed. */
export function parseParam<T>(value: unknown, schema: ZodType<T, ZodTypeDef, unknown>, what = 'Resource'): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new HttpError(404, 'NOT_FOUND', `${what} not found.`);
  return r.data;
}

/** Wrap a route handler so every thrown error becomes a typed JSON error. */
export function route<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      return toErrorResponse(e);
    }
  };
}

/** Throw a 500 for an unexpected Supabase error without leaking its text to the client. */
export function dbError(context: string, err: { message?: string; code?: string } | null | undefined): never {
  console.error(`[db] ${context} failed`, err?.code ?? '', (err?.message ?? '').slice(0, 300));
  throw new HttpError(500, 'INTERNAL', 'A database operation failed.');
}
