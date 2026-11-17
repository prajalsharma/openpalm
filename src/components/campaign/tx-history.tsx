import type { ChainTransaction } from '@/types/domain';
import { Status } from '@/components/ui/status';
import { EmptyState } from '@/components/ui/empty';
import { CIRCUIT_LABEL } from '@/lib/ui/labels';
import { formatDateTime } from '@/lib/ui/format';
import { Hash } from '@/components/ui/hash';

/** Transactions recorded by the OpenPalm indexer. "Finalized" only once the indexer has seen it. */
export function TxHistory({ transactions }: { transactions: ChainTransaction[] }) {
  if (!transactions.length) return <EmptyState title="No transactions yet">Settlements, reviews and evidence commits appear here once they reach the chain.</EmptyState>;
  const sorted = [...transactions].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <div className="-mx-4 overflow-x-auto sm:mx-0">
      <table className="w-full min-w-[34rem] text-left text-base">
        <caption className="sr-only">Transaction history</caption>
        <thead>
          <tr className="border-b border-line text-sm text-ink-2">
            <th scope="col" className="py-2 pl-4 pr-3 font-medium sm:pl-0">Action</th>
            <th scope="col" className="px-3 py-2 font-medium">Transaction</th>
            <th scope="col" className="px-3 py-2 font-medium">Status</th>
            <th scope="col" className="py-2 pl-3 pr-4 text-right font-medium sm:pr-0">Time</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {sorted.map((t) => (
            <tr key={t.id}>
              <td className="py-3 pl-4 pr-3 text-ink sm:pl-0">
                {CIRCUIT_LABEL[t.circuitName] ?? t.operation}
                {t.milestonePosition !== null ? <span className="text-ink-2"> · milestone {t.milestonePosition + 1}</span> : null}
              </td>
              <td className="px-3 py-3">
                <Hash value={t.txHash} label="transaction hash" />
              </td>
              <td className="px-3 py-3">
                {t.confirmationStatus === 'finalized' ? (
                  <Status tone="accent">{t.blockHeight !== null ? `Block ${t.blockHeight.toLocaleString('en-US')}` : 'Finalized'}</Status>
                ) : t.confirmationStatus === 'pending' ? (
                  <Status tone="pending">Not yet seen on chain</Status>
                ) : (
                  <Status tone="danger">Failed</Status>
                )}
              </td>
              <td className="whitespace-nowrap py-3 pl-3 pr-4 text-right text-sm tabular-nums text-ink-2 sm:pr-0">{formatDateTime(t.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
