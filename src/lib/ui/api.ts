// Small fetch wrapper for the HTTP routes in docs/API.md (client side).

export interface ApiError {
  status: number;
  code: string;
  message: string;
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };

export async function apiFetch<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<ApiResult<T>> {
  const { json, headers, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(path, {
      ...rest,
      headers: json !== undefined ? { 'content-type': 'application/json', ...headers } : headers,
      body: json !== undefined ? JSON.stringify(json) : rest.body,
      credentials: 'same-origin',
    });
  } catch {
    return { ok: false, error: { status: 0, code: 'NETWORK', message: "Can't reach OpenPalm. Check your connection and retry." } };
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    const e = (body as { error?: { code?: string; message?: string } } | null)?.error;
    return {
      ok: false,
      error: {
        status: res.status,
        code: e?.code ?? `HTTP_${res.status}`,
        message: e?.message ?? defaultMessage(res.status),
      },
    };
  }
  return { ok: true, data: body as T };
}

function defaultMessage(status: number): string {
  if (status === 401) return 'Sign in to continue.';
  if (status === 403) return "Your account can't do this.";
  if (status === 404) return 'Not found.';
  if (status === 429) return 'Too many requests. Wait a moment and retry.';
  return 'Something went wrong on our side. Retry in a moment.';
}
