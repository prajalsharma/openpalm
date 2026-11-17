'use client';

import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import type { Profile } from '@/types/domain';
import { Button } from '@/components/ui/button';
import { Field, Textarea } from '@/components/ui/field';
import { Listbox } from '@/components/ui/listbox';
import { Notice } from '@/components/ui/notice';
import { apiFetch } from '@/lib/ui/api';

type Decision = 'approve' | 'reject' | 'request_changes';

/** Approve (with 3 distinct reviewers), request changes, or reject a submitted campaign. */
export function ApplicationActions({ campaignId, organizerId, reviewers }: { campaignId: string; organizerId: string; reviewers: Pick<Profile, 'id' | 'displayName' | 'email'>[] }) {
  const id = useId();
  const router = useRouter();
  const pool = reviewers.filter((r) => r.id !== organizerId);
  const [picked, setPicked] = useState<[string, string, string]>(['', '', '']);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<Decision | null>(null);
  const [error, setError] = useState<string | null>(null);

  const distinct = new Set(picked.filter(Boolean)).size === 3;

  async function decide(decision: Decision) {
    setError(null);
    if (decision === 'approve' && !distinct) return setError('Pick three different reviewers.');
    if (decision !== 'approve' && !note.trim()) return setError('Add a note so the organiser knows why.');
    setBusy(decision);
    const r = await apiFetch(`/api/campaigns/${campaignId}/review`, {
      method: 'POST',
      json: { decision, ...(note.trim() ? { note: note.trim() } : {}), ...(decision === 'approve' ? { reviewerProfileIds: picked } : {}) },
    });
    setBusy(null);
    if (r.ok) router.refresh();
    else setError(r.error.message);
  }

  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="text-sm font-medium text-ink">Reviewers</legend>
        {pool.length < 3 ? (
          <p className="mt-1 text-sm text-pending-ink">You need at least three reviewer accounts (other than the organiser). Set roles in the Organisers tab.</p>
        ) : null}
        <div className="mt-2 grid gap-3 sm:grid-cols-3">
          {[0, 1, 2].map((slot) => (
            <div key={slot} className="flex flex-col gap-1.5">
              <label id={`${id}-r${slot}-label`} htmlFor={`${id}-r${slot}`} className="text-sm text-ink-2">Seat {slot + 1}</label>
              <Listbox
                id={`${id}-r${slot}`}
                aria-labelledby={`${id}-r${slot}-label`}
                value={picked[slot] ?? ''}
                placeholder="Choose"
                options={[
                  { value: '', label: 'Choose' },
                  ...pool.map((r) => ({ value: r.id, label: `${r.displayName}${r.email ? ` (${r.email})` : ''}`, disabled: picked.includes(r.id) && picked[slot] !== r.id })),
                ]}
                onChange={(v) => setPicked((p) => p.map((x, i) => (i === slot ? v : x)) as [string, string, string])}
              />
            </div>
          ))}
        </div>
      </fieldset>
      <Field id={`${id}-note`} label="Note to organiser" hint="Required when you reject or request changes.">
        <Textarea id={`${id}-note`} aria-describedby={`${id}-note-hint`} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {error ? <Notice tone="danger" role="alert">{error}</Notice> : null}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void decide('approve')} loading={busy === 'approve'} disabled={!!busy}>Approve</Button>
        <Button variant="secondary" onClick={() => void decide('request_changes')} loading={busy === 'request_changes'} disabled={!!busy}>Request changes</Button>
        <Button variant="danger" onClick={() => void decide('reject')} loading={busy === 'reject'} disabled={!!busy}>Reject</Button>
      </div>
    </div>
  );
}
