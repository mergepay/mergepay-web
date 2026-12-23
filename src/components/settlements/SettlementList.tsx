"use client";

import { useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Money } from "@/components/amount";
import { AssetBadge } from "@/components/asset-badge";
import type { Settlement } from "@/lib/types";
import { parseMemoMemoCode } from "@/lib/stellar/transactions";

export interface SettlementListProps {
  settlements: Settlement[];
  className?: string;
}

function SettlementRowMemo({ memo }: { memo?: string }) {
  const [copied, setCopied] = useState(false);
  const code = parseMemoMemoCode(memo);

  if (!code) {
    return <span className="text-xs text-ink/40 italic">No memo</span>;
  }

  async function handleCopy(e: React.MouseEvent) {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(memo ?? "");
      setCopied(true);
      toast.success("Full memo copied");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy memo");
    }
  }

  return (
    <div className="flex items-center gap-1.5">
      <Badge
        variant="outline"
        className="font-mono text-xs bg-paper border-2 border-ink px-2 py-0.5"
        title={memo}
      >
        <span className="text-ink/50">MP:</span>
        <span className="font-bold text-ink truncate max-w-[100px] sm:max-w-[140px]">{code}</span>
      </Badge>
      <button
        type="button"
        onClick={handleCopy}
        aria-label={`Copy full memo ${memo}`}
        className="p-1 text-ink/60 hover:text-ink transition-colors"
      >
        {copied ? <Check className="h-3 w-3 text-lime-dark" /> : <Copy className="h-3 w-3" />}
      </button>
    </div>
  );
}

export function SettlementList({ settlements, className = "" }: SettlementListProps) {
  if (!settlements || settlements.length === 0) {
    return (
      <div className="rounded-2xl border-3 border-ink bg-cream p-8 text-center">
        <p className="font-display text-sm text-ink/60">No settlements recorded yet.</p>
      </div>
    );
  }

  return (
    <div className={`space-y-3 ${className}`}>
      {settlements.map((s) => (
        <div
          key={s.id}
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border-3 border-ink bg-cream p-4 shadow-brutal-sm"
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="font-display font-bold text-ink">
                {s.from?.displayName ?? "Someone"} → {s.to?.displayName ?? "Someone"}
              </span>
              <Badge variant="outline" className="bg-lime-pale text-[10px] uppercase font-display">
                {s.status}
              </Badge>
            </div>
            <div className="flex items-center gap-3 text-xs text-ink/70">
              <span>{new Date(s.createdAt).toLocaleDateString()}</span>
              <span>•</span>
              <SettlementRowMemo memo={s.memo} />
            </div>
          </div>
          <div className="flex items-center justify-between sm:justify-end gap-3">
            <div className="text-right">
              <Money amount={s.amount} />
              <span className="ml-1.5"><AssetBadge code={s.assetCode} issuer={s.assetIssuer} /></span>
            </div>
            {s.stellarTxHash && (
              <a
                href={`https://stellar.expert/explorer/testnet/tx/${s.stellarTxHash}`}
                target="_blank"
                rel="noreferrer"
                className="rounded-xl border-2 border-ink bg-paper p-2 text-ink hover:bg-butter transition-colors"
                aria-label="View transaction on explorer"
              >
                <ExternalLink className="h-4 w-4" />
              </a>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
