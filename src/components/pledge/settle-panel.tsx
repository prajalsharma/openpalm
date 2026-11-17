'use client';

import { useState } from 'react';
import type { SettlementBatchStatus } from '@/types/offers';
import { apiFetch } from '@/lib/ui/api';
import { formatAmount, TUSD_SYMBOL } from '@/lib/ui/format';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { Status } from '@/components/ui/status';
import { Hash } from '@/components/ui/hash';
import type { Tone } from '@/lib/ui/labels';

interface BatchJson {
  id: string;
  batchNumber: number;
  offerIds: string[];
  totalFunding: string;
  status: SettlementBatchStatus;
  tx: { txHash: string; blockHeight: number | null } | null;
  error?: string;
}

const BATCH: Record<SettlementBatchStatus, { label: string; tone: Tone }> = {
  PLANNED: { label: 'Planned', tone: 'muted' },
  PROVING: { label: 'Proving', tone: 'pending' },
  SUBMITTED: { label: 'Submitted', tone: 'pending' },
  CONFIRMED: { label: 'Confirmed on chain', tone: 'verified' },
  FAILED: { label: 'Failed', tone: 'danger' },
  ABANDONED: { label: 'Abandoned', tone: 'muted' },
};

/** Organiser: settle live pledges into the campaign. Shows only what the server reports back. */
export function SettlePanel({ campaignId }: { campaignId: string }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: true; batches: BatchJson[] } | { ok: false; message: string } | null>(null);

  async function settle() {
    setBusy(true);
    const r = await apiFetch<{ batches?: BatchJson[] } | BatchJson[]>(`/api/campaigns/${encodeURIComponent(campaignId)}/settle`, { method: 'POST', json: {} });
    setBusy(false);
    if (!r.ok) {
      setResult({ ok: false, message: r.error.status === 404 || r.error.status === 405 ? 'Settlement is not available yet.' : r.error.message });
      return;
    }
    const list = Array.isArray(r.data) ? r.data : (r.data.batches ?? []);
    setResult({ ok: true, batches: list });
  }

  return (
    <div className="space-y-4">
      <h2 className="text-md font-semibold">Settle pledges</h2>
      <p className="text-sm text-ink-2">Moves live pledges into the campaign in one or more public transactions. Below the self-serve threshold only the operator can settle. The network fee is paid from the settler&apos;s wallet, never by givers.</p>
      <Button onClick={() => void settle()} loading={busy} className="w-full">
        {busy ? 'Settling…' : 'Settle live pledges'}
      </Button>
      {result && !result.ok ? <Notice tone="danger" role="alert" title={result.message} /> : null}
      {result && result.ok ? (
        result.batches.length ? (
          <ul className="divide-y divide-line border-y border-line text-sm">
            {result.batches.map((b) => (
              <li key={b.id} className="space-y-1 py-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-semibold text-ink">Batch {b.batchNumber}</span>
                  <Status tone={BATCH[b.status]?.tone ?? 'muted'}>{BATCH[b.status]?.label ?? b.status}</Status>
                </div>
                <p className="figure text-ink-2">
                  {formatAmount(b.totalFunding)} {TUSD_SYMBOL} from {b.offerIds.length} pledge{b.offerIds.length === 1 ? '' : 's'}
                </p>
                {b.tx ? <Hash value={b.tx.txHash} label="settlement transaction" /> : null}
                {b.error ? <p className="text-danger-ink">{b.error}</p> : null}
              </li>
            ))}
          </ul>
        ) : (
          <Notice title="Nothing to settle.">No live pledges qualify right now.</Notice>
        )
      ) : null}
    </div>
  );
}
