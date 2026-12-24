import { SETTLEMENT_MEMO_PREFIX } from "@/lib/constants";

/** Longest memo text a Stellar MEMO_TEXT can hold. */
const MEMO_TEXT_MAX_BYTES = 28;

/**
 * Extract the expense code from a mergepay `MP:<code>` settlement memo.
 * Returns `null` for anything that does not conform so the UI can show its
 * "No memo" placeholder.
 */
export function parseMemoMemoCode(memo: string | null | undefined): string | null {
  if (!memo) return null;
  const trimmed = memo.trim();
  if (!trimmed.toUpperCase().startsWith(SETTLEMENT_MEMO_PREFIX.toUpperCase())) return null;
  const code = trimmed.slice(SETTLEMENT_MEMO_PREFIX.length);
  if (!code || new TextEncoder().encode(trimmed).length > MEMO_TEXT_MAX_BYTES) return null;
  return code;
}
