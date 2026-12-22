"use client";

/**
 * Semantic transaction history table (#1081).
 *
 * Renders expenses and settlements as real table rows so screen readers can
 * announce the column headers (`scope="col"`), the row header (`scope="row"`)
 * and the table caption instead of walking an unstructured list of cards.
 * Every icon-only action carries an `aria-label` and a visible keyboard focus
 * ring, and decorative icons are hidden from assistive technology.
 */

import { ArrowRight, FileDown, Receipt, Zap } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Money } from "@/components/amount";
import { AssetBadge } from "@/components/asset-badge";
import { SettlementStatusDetail } from "@/components/settle/settlement-status";
import { AuditDetails } from "@/components/GroupHistoryExport";
import { Timestamp } from "@/components/timestamp";
import { printReceipt } from "@/lib/export";
import type { Expense, Settlement } from "@/lib/types";

export type HistoryTableItem =
  | { type: "expense"; item: Expense }
  | { type: "settlement"; item: Settlement };

export interface HistoryTableProps {
  items: ReadonlyArray<HistoryTableItem>;
  caption?: string;
}

export function HistoryTable({
  items,
  caption = "Transaction history",
}: HistoryTableProps) {
  return (
    <div className="overflow-x-auto rounded-2xl border-3 border-ink bg-paper shadow-brutal-sm">
      <table className="w-full min-w-[720px] border-collapse text-left">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b-3 border-ink bg-butter font-display text-[11px] uppercase tracking-widest text-ink">
            <th scope="col" className="px-4 py-3">
              Type
            </th>
            <th scope="col" className="px-4 py-3">
              Date
            </th>
            <th scope="col" className="px-4 py-3">
              Description
            </th>
            <th scope="col" className="px-4 py-3 text-right">
              Amount
            </th>
            <th scope="col" className="px-4 py-3">
              Asset
            </th>
            <th scope="col" className="px-4 py-3">
              Status &amp; actions
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map(({ type, item }) => {
            if (type === "expense") {
              const e = item;
              return (
                <tr
                  key={`e-${e.id}`}
                  className="border-b-2 border-ink/10 align-top last:border-b-0 hover:bg-cream/60 focus-within:bg-butter/40"
                >
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-1.5 rounded-lg border-2 border-ink bg-butter px-2 py-1 font-display text-[10px] uppercase tracking-widest">
                      <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
                      Expense
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-ink/70">
                    <Timestamp value={e.createdAt} />
                  </td>
                  <th scope="row" className="px-4 py-3 font-bold">
                    <span className="block truncate">{e.title}</span>
                    <span className="mt-0.5 block text-xs font-medium text-ink/60">
                      {e.payer.displayName} paid
                    </span>
                    {e.memo && (
                      <span className="mt-1 block font-mono text-[11px] font-normal text-ink/70">
                        Memo: {e.memo}
                      </span>
                    )}
                  </th>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-bold">
                    <Money value={e.amount} assetCode={e.assetCode} />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <AssetBadge code={e.assetCode} />
                  </td>
                  <td className="px-4 py-3 text-xs text-ink/60">Recorded</td>
                </tr>
              );
            }

            const s = item;
            return (
              <tr
                key={`s-${s.id}`}
                className="border-b-2 border-ink/10 align-top last:border-b-0 hover:bg-cream/60 focus-within:bg-butter/40"
              >
                <td className="px-4 py-3">
                  <span className="inline-flex items-center gap-1.5 rounded-lg border-2 border-ink bg-lime px-2 py-1 font-display text-[10px] uppercase tracking-widest">
                    <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                    Settlement
                  </span>
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-xs text-ink/70">
                  <Timestamp value={s.createdAt} />
                </td>
                <th scope="row" className="px-4 py-3">
                  <span className="flex flex-wrap items-center gap-2">
                    <Avatar user={s.from} size="sm" />
                    <span className="text-sm font-bold">{s.from.displayName}</span>
                    <ArrowRight
                      className="h-3.5 w-3.5 text-ink/40"
                      aria-hidden="true"
                    />
                    <Avatar user={s.to} size="sm" />
                    <span className="text-sm font-bold">{s.to.displayName}</span>
                  </span>
                  {s.memo && (
                    <span className="mt-1 block font-mono text-xs font-normal text-ink/70">
                      Memo: {s.memo}
                    </span>
                  )}
                </th>
                <td className="whitespace-nowrap px-4 py-3 text-right font-bold">
                  <Money value={s.amount} assetCode={s.assetCode} />
                </td>
                <td className="whitespace-nowrap px-4 py-3">
                  <AssetBadge code={s.assetCode} />
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-col items-start gap-2">
                    <SettlementStatusDetail settlement={s} />
                    <button
                      type="button"
                      onClick={() => printReceipt(s)}
                      className="inline-flex items-center gap-1 rounded-lg border-2 border-ink bg-cream px-2 py-1 text-xs font-bold shadow-brutal-sm hover:bg-butter focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-grape/40"
                      aria-label={`Print receipt for the settlement from ${s.from.displayName} to ${s.to.displayName}`}
                    >
                      <FileDown className="h-3 w-3" aria-hidden="true" /> PDF
                    </button>
                    <AuditDetails settlement={s} />
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default HistoryTable;
