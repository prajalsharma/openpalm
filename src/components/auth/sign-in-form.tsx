'use client';

import { useId, useState } from 'react';
import { MailCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Field, Input, describedBy } from '@/components/ui/field';
import { Notice } from '@/components/ui/notice';

type State = { phase: 'idle' } | { phase: 'sending' } | { phase: 'sent'; email: string } | { phase: 'error'; message: string };

export function SignInForm({ next, submitLabel = 'Email me a sign-in link', variant = 'primary' }: { next?: string; submitLabel?: string; variant?: 'primary' | 'secondary' }) {
  const id = useId();
  const [email, setEmail] = useState('');
  const [state, setState] = useState<State>({ phase: 'idle' });
  const [invalid, setInvalid] = useState<string | null>(null);

  if (state.phase === 'sent')
    return (
      <div className="enter flex gap-3" role="status">
        <MailCheck className="mt-0.5 size-5 shrink-0 text-accent-ink" aria-hidden />
        <div>
          <p className="text-md font-semibold text-ink">Check your inbox</p>
          <p className="mt-1 text-base text-ink-2">
            We sent a sign-in link to <span className="font-medium text-ink">{state.email}</span>. It works once and expires in an hour.
          </p>
          <button type="button" className="mt-3 text-base text-accent-ink underline-offset-4 hover:underline" onClick={() => setState({ phase: 'idle' })}>
            Use a different email
          </button>
        </div>
      </div>
    );

  return (
    <form
      noValidate
      className="space-y-5"
      onSubmit={async (e) => {
        e.preventDefault();
        const value = email.trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
          setInvalid('Enter a valid email address.');
          return;
        }
        setInvalid(null);
        setState({ phase: 'sending' });
        try {
          const res = await fetch('/api/auth/email', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ email: value, next }),
          });
          const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
          if (!res.ok) setState({ phase: 'error', message: json.error?.message || "We couldn't send the link. Retry in a moment." });
          else setState({ phase: 'sent', email: value });
        } catch {
          setState({ phase: 'error', message: "Sign-in isn't available right now. Retry in a moment." });
        }
      }}
    >
      <Field id={`${id}-email`} label="Email" error={invalid}>
        <Input
          id={`${id}-email`}
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={describedBy(`${id}-email`, { error: invalid })}
        />
      </Field>
      {state.phase === 'error' ? <Notice tone="danger" role="alert">{state.message}</Notice> : null}
      <Button type="submit" className="w-full" size="lg" variant={variant} loading={state.phase === 'sending'}>
        {submitLabel}
      </Button>
    </form>
  );
}
