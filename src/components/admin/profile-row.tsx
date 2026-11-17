'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { Profile, UserRole, VerificationStatus } from '@/types/domain';
import { apiFetch } from '@/lib/ui/api';
import { Listbox } from '@/components/ui/listbox';

export function ProfileControls({ profile }: { profile: Profile }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function update(patch: { role?: UserRole; verificationStatus?: VerificationStatus }) {
    setBusy(true);
    setError(null);
    const r = await apiFetch(`/api/admin/profiles/${profile.id}`, { method: 'POST', json: patch });
    setBusy(false);
    if (r.ok) router.refresh();
    else setError(r.error.message);
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap gap-2">
        <span className="sr-only" id={`role-${profile.id}-label`}>Role for {profile.displayName}</span>
        <Listbox<UserRole>
          id={`role-${profile.id}`}
          size="sm"
          aria-labelledby={`role-${profile.id}-label`}
          className="w-36"
          value={profile.role}
          disabled={busy}
          options={[
            { value: 'contributor', label: 'Giver' },
            { value: 'organizer', label: 'Organiser' },
            { value: 'reviewer', label: 'Reviewer' },
            { value: 'admin', label: 'Admin' },
          ]}
          onChange={(v) => void update({ role: v })}
        />
        <span className="sr-only" id={`ver-${profile.id}-label`}>Verification for {profile.displayName}</span>
        <Listbox<VerificationStatus>
          id={`ver-${profile.id}`}
          size="sm"
          aria-labelledby={`ver-${profile.id}-label`}
          className="w-40"
          value={profile.verificationStatus}
          disabled={busy}
          options={[
            { value: 'unverified', label: 'Not verified' },
            { value: 'pending', label: 'Pending' },
            { value: 'verified', label: 'Verified' },
            { value: 'rejected', label: 'Declined' },
          ]}
          onChange={(v) => void update({ verificationStatus: v })}
        />
      </div>
      {error ? <p className="text-sm text-danger-ink" role="alert">{error}</p> : null}
    </div>
  );
}
