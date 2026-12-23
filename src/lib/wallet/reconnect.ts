import { getAddress, isFreighterAvailable } from "@/lib/stellar";

/**
 * Checks whether a previously persisted wallet address is still authorized
 * in Freighter without forcing a popup prompt. Only the public address is
 * ever compared or stored.
 */
export async function tryReconnectLastWallet(persistedAddress: string | null): Promise<string | null> {
  if (!persistedAddress) return null;

  try {
    if (!(await isFreighterAvailable())) return null;
    const { address, error } = await getAddress();
    if (!error && address && address === persistedAddress) return address;
  } catch {
    // Extension locked, removed or throwing: fall back to the normal connect flow.
  }
  return null;
}
