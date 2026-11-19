// Refreshes the Supabase auth session cookie on every matched request
// (@supabase/ssr pattern). No-op when Supabase is not configured.
import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE_OPTIONS } from '@/lib/supabase/env';

export async function middleware(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  let response = NextResponse.next({ request });
  if (!url || !anonKey) return response;

  const supabase = createServerClient(url, anonKey, {
    cookieOptions: SESSION_COOKIE_OPTIONS,
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
      },
    },
  });
  // Must run before anything else reads the session; refreshes expired tokens.
  try {
    await supabase.auth.getUser();
  } catch {
    // Supabase unreachable: continue unauthenticated rather than failing the page.
  }
  return response;
}

export const config = {
  // Skip static assets, ZK artifacts and image optimisation.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|zk/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|wasm|txt|xml)$).*)'],
};
