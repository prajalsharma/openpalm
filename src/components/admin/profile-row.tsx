'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { Profile, UserRole, VerificationStatus } from '@/types/domain';
import { apiFetch } from '@/lib/ui/api';
import { Select } from '@/components/ui/field';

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
        <label className="sr-only" htmlFor={`role-${profile.id}`}>Role for {profile.displayName}</label>
        <Select id={`role-${profile.id}`} className="h-9 w-36" value={profile.role} disabled={busy} onChange={(e) => void update({ role: e.target.value as UserRole })}>
          <option value="contributor">Contributor</option>
          <option value="organizer">Organizer</option>
          <option value="reviewer">Reviewer</option>
          <option value="admin">Admin</option>
        </Select>
        <label className="sr-only" htmlFor={`ver-${profile.id}`}>Verification for {profile.displayName}</label>
        <Select id={`ver-${profile.id}`} className="h-9 w-40" value={profile.verificationStatus} disabled={busy} onChange={(e) => void update({ verificationStatus: e.target.value as VerificationStatus })}>
          <option value="unverified">Not verified</option>
          <option value="pending">Pending</option>
          <option value="verified">Verified</option>
          <option value="rejected">Declined</option>
        </Select>
      </div>
      {error ? <p className="text-sm text-danger-ink" role="alert">{error}</p> : null}
    </div>
  );
}
