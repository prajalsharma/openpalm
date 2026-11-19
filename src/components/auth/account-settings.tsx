'use client';

import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { AtSign, LogOut, Mail, Wallet } from 'lucide-react';
import { useCallback, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input, describedBy } from '@/components/ui/field';
import { Notice } from '@/components/ui/notice';
import { SectionHeading } from '@/components/ui/page-header';
import { useMidnightSignIn } from './sign-in-options';

const PrivyLogin = dynamic(() => import('./privy-login'), { ssr: false });

export interface MethodView {
  id: string;
  provider: 'midnight' | 'privy';
  label: string;
  lastUsedAt: string;
}

type Flash = { tone: 'success' | 'danger'; text: string } | null;

async function call(url: string, method: 'POST' | 'DELETE', body?: unknown): Promise<{ ok: boolean; message?: string }> {
  try {
    const res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    return res.ok ? { ok: true } : { ok: false, message: json.error?.message ?? 'That did not work. Try again.' };
  } catch {
    return { ok: false, message: "Can't reach OpenPalm. Check your connection." };
  }
}

const dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function AccountSettings({
  email,
  pendingEmail,
  methods,
  walletEnabled,
  privyAppId,
}: {
  email: string | null;
  pendingEmail: string | null;
  methods: MethodView[];
  walletEnabled: boolean;
  privyAppId: string | null;
}) {
  const router = useRouter();
  const [flash, setFlash] = useState<Flash>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const total = methods.length + (email ? 1 : 0);
  const canRemove = total > 1;

  const linked = useCallback(
    (r: { linked?: boolean }) => {
      if (r.linked) setFlash({ tone: 'success', text: 'Linked. You can sign in with it from now on.' });
      router.refresh();
    },
    [router],
  );
  const wallet = useMidnightSignIn('link', undefined, linked);

  const [privyMounted, setPrivyMounted] = useState(false);
  const [privySignal, setPrivySignal] = useState(0);
  const [privyBusy, setPrivyBusy] = useState(false);

  async function remove(key: string, url: string, method: 'POST' | 'DELETE') {
    setBusy(key);
    setFlash(null);
    const r = await call(url, method, method === 'POST' ? {} : undefined);
    setBusy(null);
    if (!r.ok) setFlash({ tone: 'danger', text: r.message! });
    else {
      setFlash({ tone: 'success', text: 'Removed.' });
      router.refresh();
    }
  }

  return (
    <div className="mt-10 space-y-14">
      {flash ? (
        <Notice tone={flash.tone} role={flash.tone === 'danger' ? 'alert' : 'status'}>
          {flash.text}
        </Notice>
      ) : null}

      <section aria-labelledby="methods">
        <SectionHeading id="methods">How you sign in</SectionHeading>
        <ul className="divide-y divide-line border-y border-line">
          {email ? (
            <MethodRow icon={<Mail aria-hidden />} title="Email link" detail={email}>
              <RemoveButton disabled={!canRemove} loading={busy === 'email'} onClick={() => void remove('email', '/api/auth/email/unlink', 'POST')} label={`Remove ${email}`} />
            </MethodRow>
          ) : null}
          {methods.map((m) => (
            <MethodRow
              key={m.id}
              icon={m.provider === 'midnight' ? <Wallet aria-hidden /> : <AtSign aria-hidden />}
              title={m.provider === 'midnight' ? 'Midnight wallet' : m.label.split(' · ')[0] || 'Social sign-in'}
              detail={m.provider === 'midnight' ? m.label : (m.label.split(' · ')[1] ?? '')}
              meta={`Last used ${dateFmt.format(new Date(m.lastUsedAt))}`}
              mono={m.provider === 'midnight'}
            >
              <RemoveButton disabled={!canRemove} loading={busy === m.id} onClick={() => void remove(m.id, `/api/auth/identities/${m.id}`, 'DELETE')} label={`Remove ${m.label}`} />
            </MethodRow>
          ))}
        </ul>
        {!canRemove ? <p className="mt-3 text-sm text-ink-3">This is your only way in, so it can&apos;t be removed. Add another first.</p> : null}
        {pendingEmail ? (
          <Notice tone="pending" className="mt-4" title="Check your inbox.">
            Open the link we sent to {pendingEmail} to finish adding it.
          </Notice>
        ) : null}
      </section>

      <section aria-labelledby="add">
        <SectionHeading id="add" description="Each one opens the same profile.">
          Add a way to sign in
        </SectionHeading>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <Button variant="secondary" onClick={wallet.open} disabled={!walletEnabled} loading={wallet.busy}>
            <Wallet aria-hidden />
            Link a Midnight wallet
          </Button>
          {privyAppId ? (
            <Button
              variant="secondary"
              loading={privyBusy}
              onClick={() => {
                setFlash(null);
                setPrivyMounted(true);
                setPrivySignal((n) => n + 1);
              }}
            >
              Link Google, Apple, X or email
            </Button>
          ) : null}
        </div>
        {!walletEnabled ? <p className="mt-3 text-sm text-ink-3">Wallet sign-in is not switched on yet.</p> : null}
        {wallet.picker}
        {privyAppId && privyMounted ? (
          <PrivyLogin
            appId={privyAppId}
            intent="link"
            openSignal={privySignal}
            onBusy={setPrivyBusy}
            onDone={linked}
            onError={(text) => setFlash({ tone: 'danger', text })}
          />
        ) : null}
        {!email && !pendingEmail ? <AddEmail onSent={(to) => { setFlash({ tone: 'success', text: `We sent a link to ${to}. Open it to finish.` }); router.refresh(); }} /> : null}
      </section>

      <section aria-labelledby="sessions">
        <SectionHeading id="sessions" description="Signs you out on every device and browser, including this one.">
          Sessions
        </SectionHeading>
        <SignOutEverywhere />
      </section>
    </div>
  );
}

function MethodRow({ icon, title, detail, meta, mono, children }: { icon: React.ReactNode; title: string; detail: string; meta?: string; mono?: boolean; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-4 py-4">
      <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent-ink [&_svg]:size-4">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-base font-semibold text-ink">{title}</p>
        <p className={mono ? 'truncate font-mono text-sm text-ink-2' : 'truncate text-sm text-ink-2'} title={detail}>
          {detail}
        </p>
        {meta ? <p className="text-xs text-ink-3">{meta}</p> : null}
      </div>
      {children}
    </li>
  );
}

function RemoveButton({ disabled, loading, onClick, label }: { disabled: boolean; loading: boolean; onClick: () => void; label: string }) {
  return (
    <Button size="sm" variant="ghost" disabled={disabled} loading={loading} onClick={onClick} aria-label={label}>
      Remove
    </Button>
  );
}

function AddEmail({ onSent }: { onSent: (to: string) => void }) {
  const id = useId();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  return (
    <form
      noValidate
      className="mt-8 max-w-sm space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const v = value.trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) {
          setError('Enter a valid email address.');
          return;
        }
        setError(null);
        setSending(true);
        const r = await call('/api/auth/email/link', 'POST', { email: v });
        setSending(false);
        if (r.ok) {
          setValue('');
          onSent(v);
        } else setError(r.message ?? 'That did not work.');
      }}
    >
      <Field id={`${id}-email`} label="Add an email for link sign-in" error={error}>
        <Input
          id={`${id}-email`}
          type="email"
          autoComplete="email"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(`${id}-email`, { error })}
        />
      </Field>
      <Button type="submit" variant="secondary" loading={sending}>
        <Mail aria-hidden />
        Send confirmation link
      </Button>
    </form>
  );
}

function SignOutEverywhere() {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!confirming)
    return (
      <Button variant="danger" onClick={() => setConfirming(true)}>
        <LogOut aria-hidden />
        Sign out everywhere
      </Button>
    );
  return (
    <div className="space-y-3" role="group" aria-label="Confirm sign out everywhere">
      <p className="text-base text-ink">Sign out on every device now?</p>
      {error ? (
        <Notice tone="danger" role="alert">
          {error}
        </Notice>
      ) : null}
      <div className="flex flex-wrap gap-3">
        <Button
          variant="danger"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            const r = await call('/api/auth/sign-out', 'POST', { everywhere: true });
            if (r.ok) window.location.assign('/');
            else {
              setBusy(false);
              setError(r.message ?? 'That did not work.');
            }
          }}
        >
          Yes, sign out everywhere
        </Button>
        <Button variant="ghost" onClick={() => setConfirming(false)} disabled={busy}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
