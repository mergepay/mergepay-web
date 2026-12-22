import { cn } from "@/lib/utils";

interface MonospaceAmountProps {
  value: string;
  className?: string;
}

export function MonospaceAmount({ value, className }: MonospaceAmountProps) {
  return (
    <span className={cn("font-mono font-bold tabular-nums text-ink", className)}>
      {value}
    </span>
  );
}