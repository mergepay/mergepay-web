import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WalletDisconnectedBanner } from "./wallet-disconnected-banner";
import { useWalletStore } from "@/lib/wallet-store";
import { UserRejectedError, WalletLockedError } from "@/lib/stellar";

// #1022: reconnect failures are announced (they used to be swallowed) and the
// banner stays up with a one-click retry.
const login = vi.fn();
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ token: "t", login }) }));
vi.mock("@/hooks/useWalletConnectionMonitor", () => ({ useWalletConnectionMonitor: () => {} }));
const showWalletErrorToast = vi.fn();
vi.mock("@/lib/walletToasts", () => ({
  showWalletErrorToast: (...a: unknown[]) => showWalletErrorToast(...a),
}));
const handleApiError = vi.fn();
vi.mock("@/lib/errorHandler", () => ({ handleApiError: (...a: unknown[]) => handleApiError(...a) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function renderBanner() {
  const qc = new QueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <WalletDisconnectedBanner />
    </QueryClientProvider>
  );
}

describe("WalletDisconnectedBanner (#1022)", () => {
  beforeEach(() => {
    login.mockReset();
    showWalletErrorToast.mockReset();
    handleApiError.mockReset();
    useWalletStore.getState().setConnected(false);
  });

  it("toasts a rejected reconnect and switches to a retry state", async () => {
    const err = new UserRejectedError();
    login.mockRejectedValueOnce(err);
    renderBanner();
    fireEvent.click(screen.getByTestId("wallet-reconnect"));
    await waitFor(() => expect(showWalletErrorToast).toHaveBeenCalledWith("user_rejected", err.message));
    expect(screen.getByText(/Reconnect failed/)).toBeInTheDocument();
    expect(screen.getByTestId("wallet-reconnect")).toHaveTextContent("Try again");
  });

  it("routes non-wallet failures through the central error handler", async () => {
    login.mockRejectedValueOnce(new Error("network down"));
    renderBanner();
    fireEvent.click(screen.getByTestId("wallet-reconnect"));
    await waitFor(() => expect(handleApiError).toHaveBeenCalled());
    expect(showWalletErrorToast).not.toHaveBeenCalled();
  });

  it("recovers on a retry: the banner disappears once reconnected", async () => {
    login.mockRejectedValueOnce(new WalletLockedError()).mockResolvedValueOnce({ id: "u" });
    renderBanner();
    fireEvent.click(screen.getByTestId("wallet-reconnect"));
    await screen.findByText(/Reconnect failed/);
    fireEvent.click(screen.getByTestId("wallet-reconnect"));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(login).toHaveBeenCalledTimes(2);
  });
});
