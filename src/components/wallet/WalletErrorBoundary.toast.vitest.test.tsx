import { render } from "@testing-library/react";
import { describe, expect, it, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { WalletErrorBoundary } from "./WalletErrorBoundary";
import { UserRejectedError, WalletLockedError, WalletNotInstalledError } from "@/lib/stellar";

// #1020: a wallet error caught by the boundary is also announced as a toast.
const showWalletErrorToast = vi.fn();
vi.mock("@/lib/walletToasts", () => ({
  showWalletErrorToast: (...args: unknown[]) => showWalletErrorToast(...args),
}));

function Bomb({ error }: { error: Error }): never {
  throw error;
}

describe("WalletErrorBoundary toasts (#1020)", () => {
  const originalError = console.error;
  beforeAll(() => {
    console.error = vi.fn();
  });
  afterAll(() => {
    console.error = originalError;
  });
  beforeEach(() => showWalletErrorToast.mockReset());

  it.each([
    ["user_rejected", new UserRejectedError()],
    ["locked", new WalletLockedError()],
    ["not_installed", new WalletNotInstalledError()],
  ])("toasts a caught %s error with its code", (code, error) => {
    render(
      <WalletErrorBoundary>
        <Bomb error={error} />
      </WalletErrorBoundary>
    );
    expect(showWalletErrorToast).toHaveBeenCalledTimes(1);
    expect(showWalletErrorToast).toHaveBeenCalledWith(code, error.message);
  });

  it("does not toast an unrelated render error", () => {
    render(
      <WalletErrorBoundary>
        <Bomb error={new Error("internal detail")} />
      </WalletErrorBoundary>
    );
    expect(showWalletErrorToast).not.toHaveBeenCalled();
  });
});
