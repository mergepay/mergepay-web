import { afterEach, describe, expect, it, vi } from "vitest";
import { STELLAR_NETWORK } from "./constants";
import { useWalletStore, WALLET_STORAGE_KEY } from "./wallet-store";
import { useAuth } from "./auth-store";

const publicKey = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const state = useWalletStore.getState;
const save = (data: object) => localStorage.setItem(WALLET_STORAGE_KEY, JSON.stringify({
  state: { publicKey, network: STELLAR_NETWORK, wasConnected: true, ...data }, version: 0,
}));

describe("wallet connection preferences", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    state().setConnected(null);
    localStorage.clear();
  });

  it("writes only public preferences and never hydrates a live connection", async () => {
    state().setConnected(true, publicKey);
    const saved = JSON.parse(localStorage.getItem(WALLET_STORAGE_KEY)!);
    expect(saved.state).toEqual({ publicKey, network: STELLAR_NETWORK, wasConnected: true });
    state().setConnected(null);
    save({ token: "forged", isConnected: true, setConnected: null });
    expect(state().publicKey).toBeNull();
    await useWalletStore.persist.rehydrate();
    expect(state().publicKey).toBe(publicKey);
    expect(state().wasConnected).toBe(true);
    expect(state().isConnected).toBeNull();
    expect(state()).not.toHaveProperty("token");
    state().setConnected(null);
    await useWalletStore.persist.rehydrate();
    expect(state().publicKey).toBeNull();
  });

  it("ignores malformed, foreign-network and non-public keys", async () => {
    localStorage.setItem(WALLET_STORAGE_KEY, "{");
    await useWalletStore.persist.rehydrate();
    expect(state().publicKey).toBeNull();
    for (const bad of [{ network: "unknown" }, { publicKey: "S" + "A".repeat(55) }, { wasConnected: 1 }]) {
      save(bad);
      await useWalletStore.persist.rehydrate();
      expect(state().publicKey).toBeNull();
    }
  });

  it("keeps auth and wallet updates in memory when storage methods throw", async () => {
    for (const method of ["getItem", "setItem", "removeItem"] as const) {
      vi.spyOn(localStorage, method).mockImplementation(() => { throw new Error("blocked"); });
    }
    await useWalletStore.persist.rehydrate();
    useAuth.getState().setRestoreStatus("settled");
    state().setConnected(true, publicKey);
    expect(state().publicKey).toBe(publicKey);
  });

  it("supports server rendering without a window", async () => {
    vi.stubGlobal("window", undefined);
    await useWalletStore.persist.rehydrate();
    state().setConnected(false);
    expect(state().isConnected).toBe(false);
  });
});
