'use client';

import type { ReactNode } from 'react';
import type { ChainError } from '@/lib/chain/types';
import { Notice } from '@/components/ui/notice';
import { NETWORK_LABEL } from '@/lib/ui/labels';
import { INSTALL_OPTIONS } from '@/lib/chain/discovery';

/** Plain-language chain error with a next step. */
export function ChainErrorNotice({ error, network, action }: { error: ChainError; network?: string; action?: ReactNode }) {
  const { title, body } = describe(error, network);
  return (
    <Notice tone="danger" role="alert" title={title} action={action}>
      {body}
    </Notice>
  );
}

function describe(e: ChainError, network?: string): { title: string; body?: ReactNode } {
  const net = network ? (NETWORK_LABEL[network] ?? network) : 'the right network';
  switch (e.code) {
    case 'WALLET_NOT_FOUND':
      return {
        title: 'No compatible wallet found.',
        body: (
          <>
            Install{' '}
            <a className="font-semibold text-accent-ink underline underline-offset-2" href={INSTALL_OPTIONS[0]!.href} target="_blank" rel="noopener noreferrer">
              {INSTALL_OPTIONS[0]!.name}
            </a>{' '}
            or{' '}
            <a className="font-semibold text-accent-ink underline underline-offset-2" href={INSTALL_OPTIONS[1]!.href} target="_blank" rel="noopener noreferrer">
              {INSTALL_OPTIONS[1]!.name}
            </a>
            , then reload this page.
          </>
        ),
      };
    case 'WALLET_LOCKED':
      return { title: 'Your wallet is locked.', body: 'Unlock it, then retry.' };
    case 'WALLET_TIMEOUT':
      return { title: 'The wallet is not responding.', body: 'Open the wallet, check it is unlocked, then retry.' };
    case 'UNSUPPORTED_WALLET':
      return { title: 'This wallet needs an update.', body: e.message };
    case 'WALLET_REJECTED':
      return { title: 'You declined in the wallet.', body: 'Nothing was sent. Retry when ready.' };
    case 'NOT_CONNECTED':
      return { title: 'Wallet not connected.', body: 'Connect your wallet, then retry.' };
    case 'WRONG_NETWORK':
      return { title: 'Wrong network.', body: `Switch your wallet to ${net}, then retry.` };
    case 'INSUFFICIENT_FUNDS':
      return { title: 'Not enough funds.', body: e.message || 'Add tUSD to this wallet, then retry.' };
    case 'CONTRACT_REJECTED':
      return { title: 'The contract refused this.', body: e.message };
    case 'MISSING_SECRET':
      return {
        title: 'The key for this action is not on this device.',
        body: 'Restore your key backup on this device, or use the device you registered with.',
      };
    case 'PROOF_SERVER_UNAVAILABLE':
      return { title: "Can't reach the proof server.", body: 'Check that your wallet can generate proofs, then retry.' };
    case 'INDEXER_UNAVAILABLE':
      return { title: "Can't read the chain right now.", body: 'Retry in a moment.' };
    case 'NOT_FOUND':
      return { title: 'Nothing found at this address.', body: e.message };
    case 'TIMEOUT':
      return {
        title: 'The network took too long to confirm.',
        body: 'It may still go through. Check the campaign page before you retry.',
      };
    default:
      return { title: e.message || 'Something went wrong.', body: undefined };
  }
}
