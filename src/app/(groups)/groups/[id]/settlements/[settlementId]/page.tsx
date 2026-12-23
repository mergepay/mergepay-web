"use client";

import { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Check, Copy, ExternalLink, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Money } from "@/components/amount";
import { AssetBadge } from "@/components/asset-badge";
import { api } from "@/lib/api";
import type { Settlement } from "@/lib/types";
import { parseMemoMemoCode } from "@/lib/stellar/transactions";

export default function SettlementDetailPage() {
  const params = useParams();
  const router = useRouter();
  const settlementId = params.settlementId as string;

  const [settlement, setSettlement] = useState<Settlement | null>(null);
  const [loading, setLoading] = useState(true);
  const [copiedMemo, setCopiedMemo] = useState(false);
  const [copiedHash, setCopiedHash] = useState(false);

  useEffect(() => {
    async function load() {
      try {
        const data = await api.getSettlement(settlementId);
        setSettlement(data.settlement);
      } catch {
        toast.error("Could not load settlement details");
      } finally {
        setLoading(false);
      }
    }
    if (settlementId) {
      load();
    }
  }, [settlementId]);

  async function handleCopyMemo() {
    if (!settlement?.memo) return;
    try {
      await navigator.clipboard.writeText(settlement.memo);
      setCopiedMemo(true);
      toast.success("Full memo copied");
      setTimeout(() => setCopiedMemo(false), 2000);
    } catch {
      toast.error("Could not copy memo");
    }
  }

  async function handleCopyHash() {
    if (!settlement?.stellarTxHash) return;
    try {
      await navigator.clipboard.writeText(settlement.stellarTxHash);
      setCopiedHash(true);
      toast.success("Transaction hash copied");
      setTimeout(() => setCopiedHash(false), 2000);
    } catch {
      toast.error("Could not copy transaction hash");
    }
  }

  if (loading) {
    return (
      <div className="container mx-auto max-w-2xl px-4 py-8">
        <p className="font-display text-ink/60">Loading settlement details...</p>
      </div>
    );
  }

  if (!settlement) {
    return (
      <div className="container mx-auto max-w-2xl px-4 py-8 space-y-4">
        <p className="font-display text-ink">Settlement not found.</p>
        <Button onClick={() => router.back()}>Go Back</Button>
      </div>
    );
  }

  const memoCode = parseMemoMemoCode(settlement.memo);

  return (
    <div className="container mx-auto max-w-2xl px-4 py-8 space-y-6">
      <Button variant="outline" onClick={() => router.back()} className="gap-2">
        <ArrowLeft className="h-4 w-4" /> Back
      </Button>

      <div className="rounded-3xl border-3 border-ink bg-cream p-6 shadow-brutal space-y-6">
        <div className="flex items-center justify-between border-b-2 border-ink/20 pb-4">
          <h1 className="font-display text-xl font-bold text-ink">Settlement Details</h1>
          <Badge variant="outline" className="bg-lime-pale uppercase font-display">
            {settlement.status}
          </Badge>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <span className="font-display text-xs text-ink/50 uppercase tracking-widest">From</span>
            <p className="font-display font-bold text-ink text-lg">{settlement.from?.displayName ?? "Unknown"}</p>
          </div>
          <div>
            <span className="font-display text-xs text-ink/50 uppercase tracking-widest">To</span>
            <p className="font-display font-bold text-ink text-lg">{settlement.to?.displayName ?? "Unknown"}</p>
          </div>
        </div>

        <div className="rounded-2xl border-2 border-ink bg-paper p-4 space-y-2">
          <span className="font-display text-xs text-ink/50 uppercase tracking-widest">Amount Settled</span>
          <div className="flex items-center gap-2">
            <span className="text-2xl font-bold font-display text-ink">
              <Money amount={settlement.amount} />
            </span>
            <AssetBadge code={settlement.assetCode} issuer={settlement.assetIssuer} />
          </div>
        </div>

        <div className="space-y-2">
          <span className="font-display text-xs text-ink/50 uppercase tracking-widest">On-Chain Settlement Memo</span>
          <div className="flex items-center justify-between rounded-2xl border-2 border-ink bg-paper p-4">
            {settlement.memo ? (
              <div className="flex items-center gap-3">
                <Badge variant="outline" className="font-mono text-sm bg-cream border-2 border-ink px-3 py-1">
                  <span className="text-ink/50">MP:</span>
                  <span className="font-bold text-ink ml-1">{memoCode ?? settlement.memo}</span>
                </Badge>
                <span className="text-xs text-ink/60 font-mono">Full: {settlement.memo}</span>
              </div>
            ) : (
              <span className="text-sm text-ink/40 italic">No memo</span>
            )}
            {settlement.memo && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleCopyMemo}
                aria-label="Copy full settlement memo"
                className="gap-1.5"
              >
                {copiedMemo ? <Check className="h-4 w-4 text-lime-dark" /> : <Copy className="h-4 w-4" />}
                {copiedMemo ? "Copied" : "Copy Memo"}
              </Button>
            )}
          </div>
        </div>

        {settlement.stellarTxHash && (
          <div className="space-y-2">
            <span className="font-display text-xs text-ink/50 uppercase tracking-widest">Transaction Hash</span>
            <div className="flex items-center justify-between rounded-2xl border-2 border-ink bg-paper p-4">
              <span className="font-mono text-xs text-ink truncate max-w-[260px] sm:max-w-[380px]">
                {settlement.stellarTxHash}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleCopyHash}
                  aria-label="Copy transaction hash"
                  className="gap-1.5"
                >
                  {copiedHash ? <Check className="h-4 w-4 text-lime-dark" /> : <Copy className="h-4 w-4" />}
                  {copiedHash ? "Copied" : "Copy Hash"}
                </Button>
                <a
                  href={`https://stellar.expert/explorer/testnet/tx/${settlement.stellarTxHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center rounded-xl border-2 border-ink bg-butter p-2 text-ink hover:bg-butter/80"
                  aria-label="View transaction on explorer"
                >
                  <ExternalLink className="h-4 w-4" />
                </a>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
