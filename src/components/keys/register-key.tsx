'use client';

import { KeyRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Role, RoleIdentity } from '@/lib/chain/types';
import { useWallet } from '@/components/chain/wallet-provider';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { Status } from '@/components/ui/status';
import { Hash } from '@/components/ui/hash';
import { apiFetch } from '@/lib/ui/api';
import { adapterLoadError } from '@/lib/ui/chain';
import { Skeleton } from '@/components/ui/skeleton';

const ROLE_LABEL: Record<Role, string> = {
  organizer: 'Organizer key',
  admin: 'Platform admin key',
  reviewer: 'Reviewer key',
  beneficiary: 'Recipient key',
};

const ROLE_USE: Record<Role, string> = {
  organizer: 'Lets you commit evidence for each milestone.',
  admin: 'Lets the platform cancel this campaign. It can never move funds.',
  reviewer: 'Lets you approve or reject milestone evidence.',
  beneficiary: 'Lets you claim approved payouts into your wallet.',
};

type Local = { phase: 'loading' } | { phase: 'ready'; identity: RoleIdentity | null } | { phase: 'error'; message: string };

/**
 * Create this device's secret for one role on one campaign and send only the public key.
 * `registeredKey`: the key the server already holds (null = none, undefined = not known to the UI).
 */
export function RegisterKeyCard({
  campaignId,
  chainCampaignId,
  role,
  slot,
  registeredKey,
  label,
}: {
  campaignId: string;
  chainCampaignId: string;
  role: Role;
  slot?: 0 | 1 | 2;
  registeredKey: string | null | undefined;
  label?: string;
}) {
  const { adapter } = useWallet();
  const [local, setLocal] = useState<Local>({ phase: 'loading' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    adapter()
      .then((a) => a.getRoleIdentity(chainCampaignId, role))
      .then((identity) => !cancelled && setLocal({ phase: 'ready', identity }))
      .catch((e) => !cancelled && setLocal({ phase: 'error', message: adapterLoadError(e).message }));
    return () => {
      cancelled = true;
    };
  }, [adapter, chainCampaignId, role]);

  const serverKey = sent ?? registeredKey;
  const localKey = local.phase === 'ready' ? local.identity?.publicKey ?? null : null;

  async function register() {
    setBusy(true);
    setError(null);
    try {
      const identity = await (await adapter()).getOrCreateRoleIdentity(chainCampaignId, role);
      setLocal({ phase: 'ready', identity });
      const r = await apiFetch<{ ok: true }>(`/api/campaigns/${campaignId}/keys`, {
        method: 'POST',
        json: { role, ...(slot !== undefined ? { slot } : {}), publicKey: identity.publicKey },
      });
      if (r.ok) setSent(identity.publicKey);
      else setError(r.error.message);
    } catch (e) {
      setError(adapterLoadError(e).message);
    } finally {
      setBusy(false);
    }
  }

  let status: React.ReactNode;
  let action: React.ReactNode = null;
  if (local.phase === 'loading') status = <Skeleton className="h-4 w-40" />;
  else if (local.phase === 'error') status = <Status tone="danger">{local.message}</Status>;
  else if (serverKey && localKey && serverKey.toLowerCase() === localKey.toLowerCase()) status = <Status tone="accent">Registered from this device</Status>;
  else if (serverKey && !localKey) status = <Status tone="pending">Registered, but the secret is not on this device</Status>;
  else if (serverKey && localKey) status = <Status tone="danger">This device holds a different key</Status>;
  else if (localKey && registeredKey === undefined) {
    status = <Status tone="accent">Key on this device</Status>;
    action = (
      <Button size="sm" variant="secondary" onClick={register} loading={busy}>
        Send public key again
      </Button>
    );
  } else {
    status = <Status tone="muted">Not registered</Status>;
    action = (
      <Button size="sm" onClick={register} loading={busy}>
        <KeyRound aria-hidden /> Create and register key
      </Button>
    );
  }

  return (
    <div className="flex flex-col gap-3 py-5 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <p className="text-base font-medium text-ink">{label ?? ROLE_LABEL[role]}</p>
        <p className="mt-0.5 text-sm text-ink-2">{ROLE_USE[role]}</p>
        <div className="mt-2">{status}</div>
        {localKey ? (
          <p className="mt-1.5 flex items-center gap-1.5 text-sm text-ink-2">
            Public key <Hash value={localKey} label="public key" />
          </p>
        ) : null}
        {local.phase === 'ready' && serverKey && !localKey ? (
          <p className="mt-1.5 text-sm text-ink-2">Restore your key backup below, or open this page on the device you registered with.</p>
        ) : null}
        {error ? <Notice tone="danger" role="alert" className="mt-3">{error}</Notice> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
