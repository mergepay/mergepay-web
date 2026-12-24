import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WalletConnection } from "./WalletConnection";
import * as stellar from "@/lib/stellar";
import { useAuth as useAuthStore } from "@/lib/auth-store";
import { toast } from "sonner";

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
    warning: vi.fn(),
    success: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
  }),
}));

vi.mock("@/lib/stellar", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/stellar")>();
  return {
    ...actual,
    isFreighterAvailable: vi.fn(),
  };
});

function renderWithClient(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      {ui}
    </QueryClientProvider>
  );
}

describe("WalletConnection Component (#716)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().clear();
    useAuthStore.getState().clearWalletError();
    sessionStorage.clear();
  });

  it("renders connect button initially", () => {
    renderWithClient(<WalletConnection />);
    expect(screen.getByTestId("wallet-connection-trigger")).toBeInTheDocument();
    expect(screen.getByText(/Connect Freighter/i)).toBeInTheDocument();
  });

  it("detects missing extension before connecting and displays distinct warning dialog", async () => {
    vi.mocked(stellar.isFreighterAvailable).mockResolvedValue(false);

    renderWithClient(<WalletConnection />);
    const button = screen.getByTestId("wallet-connection-trigger");
    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.getByTestId("wallet-warning-dialog")).toBeInTheDocument();
    });

    expect(stellar.isFreighterAvailable).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("wallet-warning-title")).toHaveTextContent(/Freighter Not Detected/i);
    expect(screen.getByTestId("install-freighter-button")).toBeInTheDocument();
    expect(screen.getByTestId("retry-connection-button")).toBeInTheDocument();
    expect(useAuthStore.getState().walletError?.code).toBe("not_installed");
  });

  it("invokes onConnect when Freighter is available", async () => {
    vi.mocked(stellar.isFreighterAvailable).mockResolvedValue(true);
    const handleConnect = vi.fn().mockResolvedValue(undefined);

    renderWithClient(<WalletConnection onConnect={handleConnect} />);
    const button = screen.getByTestId("wallet-connection-trigger");
    fireEvent.click(button);

    await waitFor(() => {
      expect(handleConnect).toHaveBeenCalledTimes(1);
    });

    expect(screen.queryByTestId("wallet-warning-dialog")).not.toBeInTheDocument();
  });

  it("opens warning dialog when onConnect throws WalletLockedError and provides retry", async () => {
    vi.mocked(stellar.isFreighterAvailable).mockResolvedValue(true);
    const handleConnect = vi.fn().mockRejectedValueOnce(new stellar.WalletLockedError()).mockResolvedValueOnce(undefined);

    renderWithClient(<WalletConnection onConnect={handleConnect} />);
    const button = screen.getByTestId("wallet-connection-trigger");
    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.getByTestId("wallet-warning-dialog")).toBeInTheDocument();
    });

    expect(screen.getByTestId("wallet-warning-title")).toHaveTextContent(/Freighter Wallet Locked/i);

    const retryBtn = screen.getByTestId("retry-connection-button");
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(handleConnect).toHaveBeenCalledTimes(2);
    });
  });

  it("maps a NotFoundError rejection to install guidance and an install action", async () => {
    vi.mocked(stellar.isFreighterAvailable).mockResolvedValue(true);
    const notFound = Object.assign(new Error("missing"), { name: "NotFoundError" });
    const handleConnect = vi.fn().mockRejectedValueOnce(notFound);

    renderWithClient(<WalletConnection onConnect={handleConnect} />);
    fireEvent.click(screen.getByTestId("wallet-connection-trigger"));

    await waitFor(() => {
      expect(screen.getByTestId("wallet-warning-title")).toHaveTextContent(/Freighter Not Detected/i);
    });

    expect(useAuthStore.getState().walletError?.code).toBe("not_installed");
    const [message, options] = vi.mocked(toast.error).mock.calls[0] as [
      string,
      { description?: string; action?: { label?: string } },
    ];
    expect(message).toMatch(/extension not found/i);
    expect(options?.description).toMatch(/install/i);
    expect(options?.action?.label).toBe("Install Freighter");
  });

  it("shows both networks and a switch action for a wrong-network failure", async () => {
    vi.mocked(stellar.isFreighterAvailable).mockResolvedValue(true);
    const handleConnect = vi
      .fn()
      .mockRejectedValueOnce(new stellar.NetworkMismatchError("Stellar Testnet", "Stellar Mainnet"))
      .mockResolvedValueOnce(undefined);

    renderWithClient(<WalletConnection onConnect={handleConnect} />);
    fireEvent.click(screen.getByTestId("wallet-connection-trigger"));

    await waitFor(() => {
      expect(screen.getByTestId("wallet-warning-title")).toHaveTextContent(/Wrong Stellar Network/i);
    });

    expect(screen.getByTestId("wallet-warning-message")).toHaveTextContent(/Stellar Testnet/);
    expect(screen.getByTestId("wallet-warning-message")).toHaveTextContent(/Stellar Mainnet/);
    expect(screen.getByTestId("wallet-warning-guidance")).toHaveTextContent(/switch the network/i);

    const retryBtn = screen.getByTestId("retry-connection-button");
    expect(retryBtn).toHaveTextContent(/Switch network/i);
    fireEvent.click(retryBtn);

    await waitFor(() => expect(handleConnect).toHaveBeenCalledTimes(2));
  });

  it("shows retry guidance and a warning toast for user rejection", async () => {
    vi.mocked(stellar.isFreighterAvailable).mockResolvedValue(true);
    const handleConnect = vi
      .fn()
      .mockRejectedValueOnce(new stellar.UserRejectedError())
      .mockResolvedValueOnce(undefined);

    renderWithClient(<WalletConnection onConnect={handleConnect} />);
    fireEvent.click(screen.getByTestId("wallet-connection-trigger"));

    await waitFor(() => {
      expect(screen.getByTestId("wallet-warning-title")).toHaveTextContent(/Connection Request Declined/i);
    });

    expect(screen.getByTestId("wallet-warning-guidance")).toHaveTextContent(/Try again/i);
    const [message, options] = vi.mocked(toast.warning).mock.calls[0];
    expect(message).toMatch(/cancelled/i);
    expect(options?.description).toMatch(/try again/i);

    const retryBtn = screen.getByTestId("retry-connection-button");
    expect(retryBtn).toHaveTextContent(/Try again/i);
    fireEvent.click(retryBtn);
    await waitFor(() => expect(handleConnect).toHaveBeenCalledTimes(2));
  });

  it("disables the trigger and ignores duplicate clicks while a connection is pending", async () => {
    vi.mocked(stellar.isFreighterAvailable).mockResolvedValue(true);
    let release!: () => void;
    const handleConnect = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        })
    );

    renderWithClient(<WalletConnection onConnect={handleConnect} />);
    const button = screen.getByTestId("wallet-connection-trigger");
    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => expect(handleConnect).toHaveBeenCalledTimes(1));
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent(/Connecting/i);

    release();
    await waitFor(() => expect(button).toBeEnabled());
    expect(handleConnect).toHaveBeenCalledTimes(1);
  });

});
