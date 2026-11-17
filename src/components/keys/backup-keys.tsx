'use client';

import { Download, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { useWallet } from '@/components/chain/wallet-provider';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { backupFilename, downloadText } from '@/lib/ui/download';
import { adapterLoadError } from '@/lib/ui/chain';
import type { ChainError } from '@/lib/chain/types';
import { ChainErrorNotice } from '@/components/chain/chain-error';
import { cn } from '@/lib/ui/cn';

/** Download the device vault (role keys + receipts). */
export function BackupKeysButton({ variant = 'secondary', size = 'md', className }: { variant?: 'primary' | 'secondary'; size?: 'sm' | 'md'; className?: string }) {
  const { adapter } = useWallet();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ChainError | null>(null);
  return (
    <div className={cn('space-y-2', className)}>
      <Button
        variant={variant}
        size={size}
        loading={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const json = await (await adapter()).exportLocalVault();
            downloadText(backupFilename(), json);
          } catch (e) {
            setError(adapterLoadError(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Download aria-hidden /> Download backup
      </Button>
      {error ? <ChainErrorNotice error={error} /> : null}
    </div>
  );
}

/** Prominent backup block: losing this device loses the receipts and keys stored on it. */
export function BackupKeysPanel({ className }: { className?: string }) {
  const { adapter } = useWallet();
  const fileRef = useRef<HTMLInputElement>(null);
  const [restore, setRestore] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  return (
    <section aria-labelledby="backup-title" className={cn('rounded-lg border border-line bg-surface p-6', className)}>
      <h2 id="backup-title" className="text-md font-semibold">Back up this browser</h2>
      <p className="mt-2 max-w-prose text-base text-ink-2">
        Pledge receipts and role keys live only here. Without a backup, a cleared browser or lost device means you can no longer follow or cancel your pledges. Keep the file somewhere safe and private.
      </p>
      <div className="mt-4 flex flex-wrap items-start gap-3">
        <BackupKeysButton variant="primary" />
        <Button variant="ghost" onClick={() => fileRef.current?.click()}>
          <Upload aria-hidden /> Restore from file
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          aria-label="Choose a key backup file"
          onChange={async (ev) => {
            const f = ev.target.files?.[0];
            ev.target.value = '';
            if (!f) return;
            try {
              const r = await (await adapter()).importLocalVault(await f.text());
              setRestore(
                r.ok
                  ? { tone: 'success', text: `Restored ${r.value.receipts} receipt${r.value.receipts === 1 ? '' : 's'} and ${r.value.identities} key${r.value.identities === 1 ? '' : 's'}.` }
                  : { tone: 'danger', text: r.error.message },
              );
            } catch (e) {
              setRestore({ tone: 'danger', text: adapterLoadError(e).message });
            }
          }}
        />
      </div>
      {restore ? (
        <Notice className="mt-4" tone={restore.tone} role="status">
          {restore.text}
        </Notice>
      ) : null}
    </section>
  );
}
