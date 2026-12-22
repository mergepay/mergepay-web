"use client";

import * as React from "react";
import { AlertTriangle, Info, RefreshCw, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ParsedStellarError } from "@/lib/stellarErrorParser";

export interface StellarErrorBannerProps {
  error: ParsedStellarError | null;
  onDismiss?: () => void;
  onRetry?: () => void;
  className?: string;
}

const SEVERITY_STYLES: Record<ParsedStellarError["severity"], string> = {
  info: "border-ink bg-paper text-ink",
  warning: "border-ink bg-amber-100 text-ink",
  error: "border-ink bg-red-100 text-ink",
};

/**
 * Neobrutalist inline banner for parsed Stellar/Freighter errors with
 * actionable recovery guidance.
 */
export function StellarErrorBanner({
  error,
  onDismiss,
  onRetry,
  className,
}: StellarErrorBannerProps) {
  if (!error) return null;

  const Icon = error.severity === "info" ? Info : AlertTriangle;
  const role = error.severity === "info" ? "status" : "alert";

  return (
    <div
      role={role}
      className={cn(
        "rounded-xl border-2 p-4 shadow-brutal flex items-start gap-3",
        SEVERITY_STYLES[error.severity],
        className
      )}
    >
      <Icon className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
      <div className="flex-1 min-w-0 space-y-1">
        <p className="font-display text-sm font-bold uppercase tracking-wide">{error.title}</p>
        <p className="text-sm">{error.message}</p>
        <p className="text-xs font-medium opacity-80">{error.recoveryStep}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-2 inline-flex items-center gap-1.5 rounded-lg border-2 border-ink bg-paper px-3 py-1 text-xs font-bold uppercase tracking-wide hover:bg-ink hover:text-paper transition-colors"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Try again
          </button>
        )}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss error banner"
          className="rounded-lg p-1 hover:bg-ink/10 transition-colors"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

