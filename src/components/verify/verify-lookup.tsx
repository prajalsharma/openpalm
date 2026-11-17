'use client';

import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Field, Input, describedBy } from '@/components/ui/field';

/** Paste a pledge ID or a campaign ID. Nothing is sent anywhere until the page it opens reads the chain. */
export function VerifyLookup() {
  const router = useRouter();
  const id = useId();
  const [kind, setKind] = useState<'pledge' | 'campaign'>('pledge');
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  function go() {
    const v = value.trim().toLowerCase().replace(/^0x/, '').split(/[/?#]/).filter(Boolean).pop() ?? '';
    if (kind === 'pledge' && !/^[0-9a-f]{64}$/.test(v)) return setError('A pledge ID is 64 characters of 0-9 and a-f.');
    if (!v) return setError('Paste an ID first.');
    setError(null);
    router.push(kind === 'pledge' ? `/verify/${v}` : `/verify/campaign/${encodeURIComponent(v)}`);
  }

  return (
    <form
      className="space-y-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        go();
      }}
    >
      <fieldset>
        <legend className="text-sm font-semibold text-ink">What do you want to check?</legend>
        <div className="mt-3 inline-flex rounded-full border border-line-strong p-1">
          {(['pledge', 'campaign'] as const).map((k) => (
            <label key={k} className={`cursor-pointer rounded-full px-4 py-2 text-sm font-semibold transition-colors duration-150 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus ${kind === k ? 'bg-accent text-on-accent' : 'text-ink-2 hover:text-accent-ink'}`}>
              <input type="radio" name={`${id}-kind`} value={k} checked={kind === k} onChange={() => setKind(k)} className="sr-only" />
              {k === 'pledge' ? 'A pledge' : 'A campaign'}
            </label>
          ))}
        </div>
      </fieldset>
      <Field id={`${id}-v`} label={kind === 'pledge' ? 'Pledge ID' : 'Campaign ID or link'} error={error}>
        <Input
          id={`${id}-v`}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          placeholder={kind === 'pledge' ? '64-character pledge ID' : 'Campaign ID, or its page link'}
          className="font-mono text-sm"
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(`${id}-v`, { error })}
        />
      </Field>
      <Button type="submit">
        Check <ArrowRight aria-hidden />
      </Button>
    </form>
  );
}
