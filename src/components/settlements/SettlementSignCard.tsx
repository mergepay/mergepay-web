"use client";

import { Copy, ExternalLink } from "lucide-react";
import { useCallback } from "react";
import { Button } from "@/components/ui/button";
import CopyButton from "@/components/ui/CopyButton";
import { cn } from "@/lib/utils";

export interface SettlementSignCardProps {
  xdr: string;
  onCopy?: () => void;
}

export function SettlementSignCard({ xdr, onCopy }: SettlementSignCardProps) {
  const handleCopy = useCallback(() => {
    // The CopyButton manages its own state; callers may hook into onCopy if needed.
    onCopy?.();
  }, [onCopy]);

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-ink/80 uppercase tracking-wider">
        Transaction XDR
      </p>
      <div
        className={cn("rounded-xl border-2 border-ink bg-cream p-4 shadow-brutal-sm", "overflow-x-auto")}
      >
        <CopyButton text={xdr} what="XDR" />
      </div>
      {onCopy && (
        <Button
          variant="ghost"
          size="sm"
          onClick={handleCopy}
          className="mt-2"
          data-testid="copy-xdr-button"
        >
          <ExternalLink className="h-3.5 w-3.5 mr-1" />
          Copy XDR
        </Button>
      )}
    </div>
  );
}