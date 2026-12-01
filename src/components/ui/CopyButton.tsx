"use client";

import { Check, Copy } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";

import { useClipboard } from "@/hooks/use-clipboard";
import { cn } from "@/lib/utils";

/**
 * Copy-to-clipboard control.
 *
 * Feedback is never colour-only: the icon swaps to a check, any visible
 * label changes to "Copied", and a visually hidden live region announces
 * the result to assistive technology. The actual write goes through
 * `useClipboard` -> `copyTextToClipboard`, so browsers without the async
 * Clipboard API (insecure origins, denied permissions) still fall back to a
 * `execCommand` copy instead of failing outright.
 */
export default function CopyButton({
  text,
  className,
  label,
  what = "value",
}: {
  text: string;
  className?: string;
  label?: string;
  /** What is being copied, e.g. "transaction hash" — used in the a11y label and toast. */
  what?: string;
}) {
  const { copied, copy } = useClipboard({ what });

  return (
    <button
      type="button"
      aria-label={copied ? `${what} copied` : `Copy ${what}`}
      onClick={() => void copy(text)}
      className={cn(
        "relative inline-flex items-center gap-1 border-2 border-ink rounded-lg px-2 py-1 text-xs font-bold shadow-brutal-sm transition-colors",
        copied ? "bg-lime" : "bg-cream hover:bg-butter",
        className
      )}
    >
      <motion.span
        initial={false}
        animate={{ scale: copied ? [1, 1.2, 1] : 1 }}
        transition={{ duration: 0.2 }}
        className="inline-flex items-center"
      >
        {copied ? (
          <Check className="h-4 w-4" aria-hidden="true" data-testid="check-icon" />
        ) : (
          <Copy className="h-4 w-4" aria-hidden="true" data-testid="copy-icon" />
        )}
      </motion.span>
      {label && (
        <motion.span
          initial={false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
        >
          {copied ? "Copied" : label}
        </motion.span>
      )}
      {/* Animated "Copied!" tooltip (#894). Decorative: the live region
          below is what announces the result to assistive technology. */}
      <AnimatePresence>
        {copied && (
          // The outer span centres the tooltip with a CSS translate; only the
          // inner span animates a transform, so the two never fight over it.
          <motion.span
            key="copied-tooltip"
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 -translate-x-1/2"
          >
            <motion.span
              data-testid="copy-tooltip"
              initial={{ opacity: 0, y: 4, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 4, scale: 0.9 }}
              transition={{ duration: 0.15 }}
              className="block whitespace-nowrap rounded-md border-2 border-ink bg-ink px-2 py-0.5 text-[11px] font-bold text-cream shadow-brutal-sm"
            >
              Copied!
            </motion.span>
          </motion.span>
        )}
      </AnimatePresence>
      <span className="sr-only" role="status" aria-live="polite">
        {copied ? `${what} copied to clipboard` : ""}
      </span>
    </button>
  );
}
