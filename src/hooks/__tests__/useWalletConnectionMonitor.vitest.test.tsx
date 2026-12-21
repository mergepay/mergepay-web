import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth-store";
import { NETWORK_PASSPHRASE } from "@/lib/constants";
import { resetSessionExpired } from "@/lib/api";
import { probeWallet, UserRejectedError, loginWithWallet } from "@/lib/stellar";
import { useWalletStore } from "@/lib/wallet-store";
import { WalletDisconnectedBanner } from "@/components/layout/wallet-disconnected-banner";
import { useWalletConnectionMonitor, WALLET_POLL_INTERVAL_MS } from "../useWalletConnectionMonitor";

const { client, route, watcher } = vi.hoisted(() => ({
  client: { clear: vi.fn(), invalidateQueries: vi.fn() },
  watcher: { notify: vi.fn() },
  route: { pathname: "/dashboard" },
}));
vi.mock("next/navigation", () => ({ usePathname: () => route.pathname }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => client }));
vi.mock("@stellar/freighter-api", () => ({
  WatchWalletChanges: class {
    watch(callback: typeof watcher.notify) { watcher.notify = callback; }
    stop() {}
  },
}));
vi.mock("@/lib/stellar", async (load) => ({
  ...(await load<typeof import("@/lib/stellar")>()),
  probeWallet: vi.fn(),
  loginWithWallet: vi.fn(),
  isFreighterAvailable: vi.fn().mockResolvedValue(true),
}));
vi.mock("sonner", () => ({ toast: { warning: vi.fn(), info: vi.fn(), success: vi.fn(), error: vi.fn() } }));

const publicKey = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const user = { id: "1", stellarPublicKey: publicKey, displayName: "Ada", createdAt: "", avatarUrl: null };
const online = { status: "resolved" as const, publicKey, networkPassphrase: NETWORK_PASSPHRASE };
const probe = vi.mocked(probeWallet);
const connected = () => useWalletStore.getState().isConnected;
const focus = () => act(async () => { window.dispatchEvent(new Event("focus")); });

describe("live Freighter synchronization", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    resetSessionExpired();
    route.pathname = "/dashboard";
    useAuth.getState().setSession("in-memory", user);
    useWalletStore.getState().setConnected(true, publicKey);
    probe.mockReset().mockResolvedValue(online);
  });

  afterEach(() => {
    vi.useRealTimers();
    useAuth.getState().forgetWallet();
    useWalletStore.getState().setConnected(null);
  });

  it("pauses on a locked wallet, retries silently and rechecks a route change", async () => {
    probe.mockResolvedValueOnce({ ...online, publicKey: null });
    const hook = renderHook(() => useWalletConnectionMonitor(true));
    await act(async () => {});
    expect(connected()).toBe(false);
    expect(useAuth.getState().token).toBe("in-memory");
    await focus();
    expect(connected()).toBe(true);
    expect(toast.success).toHaveBeenCalledTimes(1);
    probe.mockResolvedValueOnce({ ...online, networkPassphrase: "other" });
    route.pathname = "/groups";
    await act(async () => hook.rerender());
    expect(connected()).toBe(false);
    await act(() => vi.advanceTimersByTimeAsync(WALLET_POLL_INTERVAL_MS));
    expect(connected()).toBe(true);
    expect(loginWithWallet).not.toHaveBeenCalled();
    hook.unmount();
    await focus();
    expect(probe).toHaveBeenCalledTimes(4);
  });

  it("lets a watcher recovery supersede an older probe", async () => {
    let finish!: (result: typeof online) => void;
    probe.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    renderHook(() => useWalletConnectionMonitor(true));
    act(() => watcher.notify({ address: "", error: "locked" }));
    expect(connected()).toBe(false);
    act(() => watcher.notify({ address: publicKey, networkPassphrase: NETWORK_PASSPHRASE }));
    await act(async () => finish({ ...online, publicKey: "old-account" }));
    expect(connected()).toBe(true);
    expect(client.clear).not.toHaveBeenCalled();
  });

  it("bounds a hung probe and ignores its late response after an account change", async () => {
    let finish!: (result: typeof online) => void;
    probe.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    renderHook(() => useWalletConnectionMonitor(true));
    await focus();
    expect(probe).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(connected()).toBe(false);
    probe.mockResolvedValueOnce({ ...online, publicKey: "another-account" });
    await focus();
    await act(async () => finish(online));
    expect(client.clear).toHaveBeenCalledOnce();
    expect(useAuth.getState().token).toBeNull();
    expect(connected()).toBeNull();
  });

  it("detects expiry on return from a suspended tab", async () => {
    const exp = Math.floor(Date.now() / 1000) + 60;
    useAuth.getState().setSession("a." + btoa(JSON.stringify({ exp })) + ".b", user);
    renderHook(() => useWalletConnectionMonitor(true));
    await act(async () => {});
    vi.setSystemTime((exp + 1) * 1000);
    await focus();
    expect(useAuth.getState().sessionExpired).toBe(true);
    expect(useAuth.getState().token).toBeNull();
    expect(loginWithWallet).not.toHaveBeenCalled();
  });

  it("keeps the banner after a cancelled SEP-10 request and warns once", async () => {
    probe.mockRejectedValue(new Error("Extension unavailable"));
    vi.mocked(loginWithWallet).mockRejectedValueOnce(new UserRejectedError());
    render(<WalletDisconnectedBanner />);
    await act(async () => {});
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Reconnect" })); });
    expect(toast.warning).toHaveBeenCalledOnce();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(connected()).toBe(false);
  });
});
