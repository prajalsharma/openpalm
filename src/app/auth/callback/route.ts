import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { sanitizeNext } from '@/lib/auth/redirect';
import { audit } from '@/server/campaigns';

// Magic-link (and email-change) landing: exchange the one-time code for a session cookie, then continue.
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const next = sanitizeNext(url.searchParams.get('next'));
  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const admin = getSupabaseAdminClient();
      if (admin && data.user) {
        await audit(admin, { campaignId: null, type: 'auth.sign_in', actorId: data.user.id, metadata: { method: 'email' } });
      }
      return NextResponse.redirect(new URL(next, url.origin));
    }
  }
  return NextResponse.redirect(new URL('/sign-in?error=link', url.origin));
}
