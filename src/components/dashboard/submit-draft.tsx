'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/ui/api';

export function SubmitDraftButton({ campaignId }: { campaignId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-start gap-1.5 sm:items-end">
      <Button
        size="sm"
        loading={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const r = await apiFetch(`/api/campaigns/${campaignId}/submit`, { method: 'POST' });
          setBusy(false);
          if (r.ok) router.refresh();
          else setError(r.error.message);
        }}
      >
        Submit for review
      </Button>
      {error ? <p className="text-sm text-danger-ink" role="alert">{error}</p> : null}
    </div>
  );
}
