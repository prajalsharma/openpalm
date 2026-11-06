import type { BudgetLine } from '@/types/domain';
import { formatAmount, toBigInt, TUSD_SYMBOL } from '@/lib/ui/format';

export function BudgetTable({ lines, target }: { lines: BudgetLine[]; target: string }) {
  const total = lines.reduce((s, l) => s + toBigInt(l.amount), 0n);
  const t = toBigInt(target);
  return (
    <table className="w-full text-left text-base">
      <caption className="sr-only">Budget</caption>
      <thead>
        <tr className="border-b border-line text-sm text-ink-2">
          <th scope="col" className="py-2 pr-4 font-medium">Item</th>
          <th scope="col" className="py-2 text-right font-medium">{TUSD_SYMBOL}</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((l, i) => (
          <tr key={i} className="align-top">
            <td className="py-2.5 pr-4">
              <span className="text-ink">{l.item}</span>
              {l.note ? <span className="block text-sm text-ink-2">{l.note}</span> : null}
            </td>
            <td className="py-2.5 text-right tabular-nums text-ink">{formatAmount(l.amount)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="border-t border-line-strong">
          <th scope="row" className="py-2.5 pr-4 font-medium text-ink">Total</th>
          <td className="py-2.5 text-right font-semibold tabular-nums text-ink">{formatAmount(total)}</td>
        </tr>
        {total !== t ? (
          <tr>
            <td colSpan={2} className="pt-1 text-sm text-pending-ink">
              Budget lines add up to {formatAmount(total)}, the target is {formatAmount(t)} {TUSD_SYMBOL}.
            </td>
          </tr>
        ) : null}
      </tfoot>
    </table>
  );
}
