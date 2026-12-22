import { type ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";

import { cn } from "@/lib/utils";

export function Skeleton({ className, ...props }: { className?: string } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      {...props}
      className={cn(
        // `motion-reduce` stops the pulse for users who asked the OS for less
        // movement — the block still reads as a placeholder without animating.
        "motion-safe:animate-pulse rounded-xl border-2 border-ink/10 bg-ink/10",
        className
      )}
    />
  );
}

export function SkeletonText({ lines = 1, className, ...props }: { lines?: number; className?: string } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...props} className={cn("space-y-2", className)}>
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton key={i} className="h-4 w-full" />
      ))}
    </div>
  );
}

export function SkeletonAvatar({ className, size = "md", ...props }: { className?: string; size?: "sm" | "md" | "lg" } & React.HTMLAttributes<HTMLDivElement>) {
  const sizeClasses = {
    sm: "h-7 w-7",
    md: "h-10 w-10",
    lg: "h-14 w-14",
  };
  return (
    <Skeleton
      {...props}
      className={cn(sizeClasses[size], "rounded-full", className)}
    />
  );
}

export function SkeletonBadge({ className, ...props }: { className?: string } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <Skeleton
      {...props}
      className={cn("h-5 w-20 rounded-lg", className)}
    />
  );
}

export function SkeletonButton({ className, ...props }: { className?: string } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <Skeleton
      {...props}
      className={cn("h-9 w-24 rounded-lg", className)}
    />
  );
}

export function CardSkeleton({ className }: { className?: string }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading card"
      className={cn("bg-cream border-3 border-ink rounded-2xl shadow-brutal p-5 space-y-3", className)}
    >
      <Skeleton className="h-5 w-1/3" />
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-4 w-1/2" />
    </div>
  );
}

export function ExpenseCardSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn("bg-cream border-3 border-ink rounded-2xl shadow-brutal overflow-hidden", className)}>
      <div className="p-4">
        <div className="flex items-center gap-3">
          <SkeletonAvatar size="md" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-5 w-1/3" />
            <Skeleton className="h-3 w-1/2" />
          </div>
          <div className="text-right space-y-2">
            <Skeleton className="h-6 w-24" />
            <Skeleton className="h-3 w-16" />
          </div>
        </div>
      </div>
      <div className="border-t-3 border-ink bg-paper px-4 py-3 space-y-2">
        <SkeletonText lines={2} className="max-w-md" />
        <div className="space-y-1.5">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="flex items-center justify-between rounded-lg border-2 border-ink bg-white px-3 py-1.5">
              <div className="flex items-center gap-2">
                <SkeletonAvatar size="sm" />
                <Skeleton className="h-4 w-24" />
              </div>
              <div className="flex items-center gap-2">
                <Skeleton className="h-4 w-20" />
                <SkeletonBadge />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function BalanceCardSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn("bg-cream border-3 border-ink rounded-2xl shadow-brutal p-3 flex items-center justify-between", className)}>
      <div className="flex items-center gap-2">
        <SkeletonAvatar size="sm" />
        <Skeleton className="h-4 w-24" />
      </div>
      <div className="flex items-center gap-2">
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-4 w-16" />
      </div>
    </div>
  );
}

export function SettlementPathSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn("bg-cream border-3 border-ink rounded-2xl shadow-brutal p-3", className)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <SkeletonAvatar size="sm" />
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-4 w-4" />
          <SkeletonAvatar size="sm" />
          <Skeleton className="h-4 w-20" />
        </div>
        <div className="flex items-center gap-3">
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-4 w-16" />
          <SkeletonButton className="w-20" />
        </div>
      </div>
    </div>
  );
}

export function GroupHeaderSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn("bg-cream border-3 border-ink rounded-2xl shadow-brutal p-6 space-y-2", className)}>
      <Skeleton className="h-8 w-1/2" />
      <Skeleton className="h-4 w-3/4" />
    </div>
  );
}

export function ActivityItemSkeleton({ className }: { className?: string }) {
  return (
    <div
      data-testid="activity-item-skeleton"
      className={cn(
        "relative flex items-start gap-3 rounded-xl border-3 border-ink bg-paper p-4 shadow-brutal-sm",
        className
      )}
    >
      <SkeletonAvatar size="sm" />
      <div className="flex-1 min-w-0 space-y-2">
        <div className="flex items-center gap-2">
          <Skeleton className="h-4 w-28" />
          <SkeletonBadge className="h-4 w-16" />
        </div>
        <Skeleton className="h-3 w-44" />
        <Skeleton className="h-3 w-20" />
      </div>
      <div className="text-right space-y-1.5 flex flex-col items-end">
        <Skeleton className="h-4 w-16" />
        <Skeleton className="h-3 w-10" />
      </div>
    </div>
  );
}

export function ActivityFeedSkeleton({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div data-testid="activity-feed-skeleton" className={cn("space-y-3", className)}>
      {Array.from({ length: rows }).map((_, i) => (
        <ActivityItemSkeleton key={i} />
      ))}
    </div>
  );
}

export function BalanceSummarySkeleton({ className }: { className?: string }) {
  return (
    <div
      data-testid="balance-summary-skeleton"
      className={cn("bg-cream border-3 border-ink rounded-2xl shadow-brutal p-5 space-y-4", className)}
    >
      <div className="flex items-center justify-between border-b-2 border-ink/10 pb-3">
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-5 w-20" />
      </div>
      <div className="space-y-3">
        <BalanceCardSkeleton />
        <BalanceCardSkeleton />
        <BalanceCardSkeleton />
      </div>
    </div>
  );
}

export function ExpenseListSkeleton({ rows = 3 }: { rows?: number }) {
  return <ListSkeleton rows={rows} variant="expense" />;
}

export function TransactionRowSkeleton({ className }: { className?: string }) {
  return (
    <div
      role="status"
      aria-busy="true"
      className={cn(
        "flex min-w-0 max-w-full flex-wrap items-center justify-between gap-3 rounded-xl border-3 border-ink bg-cream p-4 shadow-brutal-sm",
        className
      )}
    >
      <span className="sr-only">Loading transactions…</span>
      <div aria-hidden="true" className="flex min-w-0 flex-1 items-center gap-3">
        <Skeleton className="h-9 w-9 shrink-0 rounded-lg border-2 border-ink" />
        <div className="min-w-0 flex-1 space-y-2">
          <Skeleton className="h-4 w-2/3 max-w-[14rem]" />
          <Skeleton className="h-3 w-1/2 max-w-[10rem]" />
        </div>
      </div>
      <div aria-hidden="true" className="flex items-center gap-2">
        <Skeleton className="h-5 w-20" />
        <Skeleton className="hidden h-4 w-16 sm:block" />
      </div>
    </div>
  );
}

export function TransactionHistorySkeleton({
  rows = 3,
  className,
}: {
  rows?: number;
  className?: string;
}) {
  return (
    <div
      data-testid="transaction-history-skeleton"
      aria-busy="true"
      className={cn("space-y-3", className)}
    >
      {Array.from({ length: rows }).map((_, i) => (
        <TransactionRowSkeleton key={i} />
      ))}
    </div>
  );
}

export function BalanceListSkeleton({ rows = 3 }: { rows?: number }) {
  return <ListSkeleton rows={rows} variant="balance" />;
}

export function ListSkeleton({
  rows = 3,
  variant = "card",
  className,
}: {
  rows?: number;
  variant?: "card" | "expense" | "balance" | "settlement" | "activity";
  className?: string;
}) {
  const Item =
    variant === "expense"
      ? ExpenseCardSkeleton
      : variant === "balance"
      ? BalanceCardSkeleton
      : variant === "settlement"
      ? SettlementPathSkeleton
      : variant === "activity"
      ? ActivityItemSkeleton
      : CardSkeleton;

  return (
    <div className={cn("space-y-3", className)}>
      {Array.from({ length: rows }).map((_, i) => (
        <Item key={i} />
      ))}
    </div>
  );
}

export function GroupCardSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn("bg-cream border-3 border-ink rounded-2xl shadow-brutal h-full transition-all", className)}>
      <div className="p-5 flex flex-col justify-between h-full space-y-4">
        <div>
          <div className="flex items-center justify-between mb-3">
            <Skeleton className="flex h-10 w-10 items-center justify-center rounded-xl border-3 border-ink bg-ink/10" />
            <Skeleton className="h-3 w-20" />
          </div>
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="h-4 w-3/4" />
        </div>
        <div className="mt-4 pt-3 border-t-2 border-ink/10 flex items-center justify-between text-xs font-bold uppercase">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-4 w-4" />
        </div>
      </div>
    </div>
  );
}

/**
 * Skeleton for the dashboard area showing pending groups and expenses.
 * Fades in real content via SkeletonBoundary when data resolves.
 */
export function DashboardSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn("grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3", className)}>
      <GroupCardSkeleton />
      <GroupCardSkeleton />
      <GroupCardSkeleton />
    </div>
  );
}

export function DashboardCardSkeleton({ className }: { className?: string }) {
  return <GroupCardSkeleton className={className} />;
}

/**
 * Cross-fade between a loading placeholder and resolved content.
 *
 * A hard swap makes the page "pop" as the real layout replaces differently
 * sized blocks, which is exactly the layout shift the skeletons exist to
 * hide. This fades the incoming side in over a short, eased transition —
 * and only ever animates opacity, so nothing reflows mid-transition.
 *
 * While `isPending` the skeleton is the only thing in the tree: a fading
 * placeholder underneath live content would let users click rows that are
 * about to be replaced. Content is also hidden from assistive tech until
 * data lands, so a screen reader doesn't announce stale or empty regions.
 *
 * Respects `prefers-reduced-motion` — the swap becomes instant rather than
 * animated.
 */
export function SkeletonBoundary({
  isPending,
  skeleton,
  children,
  durationMs = 200,
  className,
}: {
  isPending: boolean;
  /** Placeholder rendered while the query is pending. */
  skeleton: ReactNode;
  /** Real content, rendered once the query resolves. */
  children: ReactNode;
  durationMs?: number;
  className?: string;
}) {
  const duration = durationMs / 1000;
  const prefersReducedMotion = useReducedMotion();
  const transition = prefersReducedMotion
    ? { duration: 0 }
    : { duration, ease: [0.4, 0, 0.2, 1] as const };

  if (isPending) {
    return <div className={className}>{skeleton}</div>;
  }

  return (
    <motion.div
      className={className}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={transition}
    >
      {children}
    </motion.div>
  );
}
