import { isFreighterAvailable } from "@/lib/stellar";
import { getPublicKey } from "@stellar/freighter-api";

/**
 * Checks whether a previously persisted wallet address is still authorized
 * in Freighter without forcing a popup prompt.
 */
export async function tryReconnectLastWallet(persistedAddress: string | null): Promise<string | null> {
  if (!persistedAddress) return null;

  try {
    const available = await isFreighterAvailable();
    if (!available) return null;

    const currentAddress = await getPublicKey();
    if (currentAddress && currentAddress === persistedAddress) {
      return currentAddress;
    }
  } catch {
    // If extension is locked, unavailable, or throws, fail gracefully.
  }

  return null;
}
