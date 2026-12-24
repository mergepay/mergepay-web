import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { useWalletStore } from "../../store/wallet";
import { WalletReconnectBanner } from "../../components/WalletReconnectBanner";
import * as freighterApi from "@stellar/freighter-api";

vi.mock("@stellar/freighter-api", () => ({
  isConnected: vi.fn(),
  requestAccess: vi.fn(),
  getAddress: vi.fn(),
}));

describe("Wallet Recovery State Machine & Banner (#716)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useWalletStore.setState({
      isConnected: true,
      address: "G12345",
      status: "connected",
      error: null,
      isLocked: false,
    });
  });

  it("does not render banner when wallet is connected", () => {
    render(<WalletReconnectBanner />);
    expect(screen.queryByText(/Wallet Connection Lost/i)).toBeNull();
  });

  it("renders banner and allows reconnect when wallet is disconnected", async () => {
    useWalletStore.setState({
      isConnected: false,
      status: "disconnected",
      error: "Connection dropped",
    });

    vi.mocked(freighterApi.requestAccess).mockResolvedValue({
      address: "G12345",
    });

    render(<WalletReconnectBanner />);
    expect(screen.getByText(/Wallet Connection Lost/i)).toBeDefined();

    const btn = screen.getByRole("button", { name: /Reconnect Wallet/i });
    fireEvent.click(btn);

    await waitFor(() => {
      expect(useWalletStore.getState().isConnected).toBe(true);
    });
  });

  it("handles locked wallet state correctly during session check", async () => {
    vi.mocked(freighterApi.isConnected).mockResolvedValue({ isConnected: true });
    vi.mocked(freighterApi.getAddress).mockRejectedValue(new Error("Wallet is locked"));

    const success = await useWalletStore.getState().checkSession();
    expect(success).toBe(false);

    const state = useWalletStore.getState();
    expect(state.isLocked).toBe(true);
    expect(state.status).toBe("locked");
  });
});
