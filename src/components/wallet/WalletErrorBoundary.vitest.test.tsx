import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi, beforeAll, afterAll } from "vitest";
import { WalletErrorBoundary, WALLET_SUPPORT_URL } from "./WalletErrorBoundary";
import { WalletNotInstalledError, WalletLockedError, UserRejectedError } from "@/lib/stellar";

function Bomb({ error }: { error: Error }): never {
  throw error;
}

describe("WalletErrorBoundary", () => {
  // Suppress console.error in tests for expected thrown errors
  const originalError = console.error;
  beforeAll(() => {
    console.error = vi.fn();
  });
  afterAll(() => {
    console.error = originalError;
  });

  it("renders children normally when no error occurs", () => {
    render(
      <WalletErrorBoundary>
        <div>All systems operational</div>
      </WalletErrorBoundary>
    );
    expect(screen.getByText("All systems operational")).toBeInTheDocument();
  });

  it("renders Freighter not installed fallback card correctly", () => {
    render(
      <WalletErrorBoundary>
        <Bomb error={new WalletNotInstalledError()} />
      </WalletErrorBoundary>
    );
    expect(screen.getByText("Freighter Not Detected")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /install freighter/i })).toHaveAttribute(
      "href",
      "https://freighter.app"
    );
  });

  it("renders wallet locked fallback card with Reconnect Wallet action", () => {
    render(
      <WalletErrorBoundary>
        <Bomb error={new WalletLockedError()} />
      </WalletErrorBoundary>
    );
    expect(screen.getByText("Wallet Locked")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /reconnect wallet/i })).toBeInTheDocument();
  });

  it("renders user rejected cancellation fallback correctly", () => {
    render(
      <WalletErrorBoundary>
        <Bomb error={new UserRejectedError()} />
      </WalletErrorBoundary>
    );
    expect(screen.getByText("Request Cancelled")).toBeInTheDocument();
  });
  it("links to support from the fallback", () => {
    render(
      <WalletErrorBoundary>
        <Bomb error={new WalletLockedError()} />
      </WalletErrorBoundary>
    );
    expect(screen.getByRole("link", { name: /get support/i })).toHaveAttribute(
      "href",
      WALLET_SUPPORT_URL
    );
  });

  it("recovers and renders children again after Reconnect Wallet once the fault is cleared", () => {
    let shouldThrow = true;
    function Flaky() {
      if (shouldThrow) throw new WalletLockedError();
      return <div>Wallet ready</div>;
    }
    const onReset = vi.fn();
    render(
      <WalletErrorBoundary onReset={onReset}>
        <Flaky />
      </WalletErrorBoundary>
    );
    expect(screen.getByText("Wallet Locked")).toBeInTheDocument();
    shouldThrow = false;
    fireEvent.click(screen.getByRole("button", { name: /reconnect wallet/i }));
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Wallet ready")).toBeInTheDocument();
  });
});
