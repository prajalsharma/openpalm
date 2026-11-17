'use client';

import { Wallet } from 'lucide-react';
import { useState } from 'react';
import { useWallet } from './wallet-provider';
import { useTx } from './use-tx';
import { ChainErrorNotice } from './chain-error';
import { TxProgress } from './tx-progress';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { formatTusd, parseTusd, shortHex, TUSD_DISCLAIMER } from '@/lib/ui/format';
import { NETWORK_LABEL } from '@/lib/ui/labels';
import type { TxRef } from '@/lib/chain/types';

const MINT_AMOUNT = parseTusd('500') ?? 0n;

/**
 * Wallet connection + balance. Handles: not installed, rejected, wrong network,
 * no tUSD (offers the test faucet), no DUST for fees.
 * `need` = tUSD the next action requires (to flag a low balance).
 * `feeFree` = the action costs the user no network fee (pledges), so the DUST notice is hidden.
 */
export function WalletPanel({ need, compact, feeFree }: { need?: bigint; compact?: boolean; feeFree?: boolean }) {
  const { status, session, error, connect, refresh, adapter } = useWallet();
  const mint = useTx<TxRef>();
  const [minted, setMinted] = useState(false);

  if (!session) {
    return (
      <div className="space-y-3">
        {error ? (
          <ChainErrorNotice
            error={error}
            action={
              error.code !== 'WALLET_NOT_FOUND' ? (
                <Button size="sm" variant="secondary" onClick={() => void connect()}>
                  Retry
                </Button>
              ) : undefined
            }
          />
        ) : null}
        <Button className="w-full" variant={compact ? 'secondary' : 'primary'} loading={status === 'connecting'} onClick={() => void connect()}>
          <Wallet aria-hidden />
          {status === 'connecting' ? 'Connecting…' : 'Connect wallet'}
        </Button>
      </div>
    );
  }

  const low = need !== undefined && need > 0n && session.tusdBalance < need;
  const empty = session.tusdBalance === 0n;

  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-md bg-sunken px-4 py-3 text-sm">
        <dt className="text-ink-2">Wallet</dt>
        <dd className="truncate text-right font-mono text-sm text-ink" title={session.shieldedAddress}>
          {session.walletName} · {shortHex(session.shieldedAddress, 10, 6)}
        </dd>
        <dt className="text-ink-2">Network</dt>
        <dd className="text-right text-ink">{NETWORK_LABEL[session.network] ?? session.network}</dd>
        <dt className="text-ink-2">Balance</dt>
        <dd className="figure text-right font-semibold text-ink">{formatTusd(session.tusdBalance)}</dd>
      </dl>
      <p className="text-sm text-ink-2">{TUSD_DISCLAIMER}</p>

      {!session.canPayFees && !feeFree ? (
        <Notice tone="pending" title="No DUST for fees.">
          This action needs a small network fee. Add fee balance in your wallet, then refresh.
          <div className="mt-2">
            <Button size="sm" variant="secondary" onClick={() => void refresh()}>
              Refresh balance
            </Button>
          </div>
        </Notice>
      ) : null}

      {(empty || low) && mint.state.phase !== 'running' ? (
        <Notice tone="pending" title={empty ? 'This wallet has no tUSD.' : 'Not enough tUSD for this amount.'}>
          Get free test tokens, then continue.
          <div className="mt-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                const r = await mint.run(async (onStage) => (await adapter()).mintTestTokens(MINT_AMOUNT, onStage));
                if (r.ok) {
                  setMinted(true);
                  await refresh();
                }
              }}
            >
              Get {formatTusd(MINT_AMOUNT)}
            </Button>
          </div>
        </Notice>
      ) : null}
      {mint.state.phase === 'running' ? <TxProgress stage={mint.state.stage} /> : null}
      {mint.state.phase === 'failed' ? <ChainErrorNotice error={mint.state.error} network={session.network} /> : null}
      {minted && mint.state.phase === 'done' ? (
        <Notice tone="success" role="status">
          {formatTusd(MINT_AMOUNT)} added to this wallet.
        </Notice>
      ) : null}
    </div>
  );
}
