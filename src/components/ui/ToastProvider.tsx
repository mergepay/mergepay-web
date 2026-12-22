"use client";

import React from "react";
import { Toaster, toast } from "sonner";
import { motion } from "framer-motion";
import { CheckCircle2, AlertTriangle, Loader2, ExternalLink } from "lucide-react";
import CopyButton from "@/components/ui/CopyButton";


export function ToastProvider() {
  return (
    <Toaster
      position="bottom-right"
      toastOptions={{
        className:
          "animate-fade-in !bg-cream !text-ink !border-[3px] !border-ink !rounded-2xl !shadow-[4px_4px_0_0_#18130E] !font-bold",
      }}
    />
  );
}

export interface TxToastOptions {
  title: string;
  description?: string;
  txHash?: string;
  explorerUrl?: string;
}

export const txToast = {
  pending: ({ title, description, txHash }: TxToastOptions) => {
    return toast.custom(() => (
      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 10, scale: 0.95 }}
        className="flex flex-col gap-2 w-full max-w-sm rounded-xl border-3 border-ink bg-butter p-4 shadow-brutal font-body"
      >
        <div className="flex items-start gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-2 border-ink bg-paper shadow-brutal-sm">
            <Loader2 className="h-4 w-4 animate-spin text-ink" />
          </div>
          <div className="flex-1 min-w-0">
            <h4 className="font-display text-sm uppercase tracking-wide font-bold text-ink">
              {title}
            </h4>
            {description && (
              <p className="text-xs text-ink/80 mt-0.5">{description}</p>
            )}
          </div>
        </div>
        {txHash && (
          <div className="flex items-center justify-between gap-2 mt-1 pt-2 border-t-2 border-ink/20 text-xs">
            <span className="font-mono font-semibold truncate">
              {txHash.slice(0, 8)}...{txHash.slice(-8)}
            </span>
            <CopyButton text={txHash} what="transaction hash" label="Copy" />
          </div>
        )}
      </motion.div>
    ));
  },

  success: ({ title, description, txHash, explorerUrl }: TxToastOptions) => {
    return toast.custom(() => (
      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 10, scale: 0.95 }}
        className="flex flex-col gap-2 w-full max-w-sm rounded-xl border-3 border-ink bg-lime p-4 shadow-brutal font-body"
      >
        <div className="flex items-start gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-2 border-ink bg-paper shadow-brutal-sm">
            <CheckCircle2 className="h-4 w-4 text-ink" />
          </div>
          <div className="flex-1 min-w-0">
            <h4 className="font-display text-sm uppercase tracking-wide font-bold text-ink">
              {title}
            </h4>
            {description && (
              <p className="text-xs text-ink/80 mt-0.5">{description}</p>
            )}
          </div>
        </div>
        {txHash && (
          <div className="flex items-center justify-between gap-2 mt-1 pt-2 border-t-2 border-ink/20 text-xs">
            <span className="font-mono font-semibold truncate">
              {txHash.slice(0, 8)}...{txHash.slice(-8)}
            </span>
            <div className="flex items-center gap-1.5">
              <CopyButton text={txHash} what="transaction hash" label="Copy" />
              {explorerUrl && (
                <a
                  href={explorerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 border-2 border-ink rounded-lg px-2 py-1 text-xs font-bold bg-cream hover:bg-butter shadow-brutal-sm transition-colors"
                >
                  <span>View</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          </div>
        )}
      </motion.div>
    ));
  },

  error: ({ title, description, txHash }: TxToastOptions) => {
    return toast.custom(() => (
      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 10, scale: 0.95 }}
        className="flex flex-col gap-2 w-full max-w-sm rounded-xl border-3 border-ink bg-flamingo p-4 shadow-brutal font-body"
      >
        <div className="flex items-start gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-2 border-ink bg-paper shadow-brutal-sm">
            <AlertTriangle className="h-4 w-4 text-ink" />
          </div>
          <div className="flex-1 min-w-0">
            <h4 className="font-display text-sm uppercase tracking-wide font-bold text-ink">
              {title}
            </h4>
            {description && (
              <p className="text-xs text-ink/80 mt-0.5">{description}</p>
            )}
          </div>
        </div>
        {txHash && (
          <div className="flex items-center justify-between gap-2 mt-1 pt-2 border-t-2 border-ink/20 text-xs">
            <span className="font-mono font-semibold truncate">
              {txHash.slice(0, 8)}...{txHash.slice(-8)}
            </span>
            <CopyButton text={txHash} what="transaction hash" label="Copy" />
          </div>
        )}
      </motion.div>
    ));
  },
};
