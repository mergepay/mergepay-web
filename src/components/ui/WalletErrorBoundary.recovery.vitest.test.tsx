import React, { useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { WalletErrorBoundary, WalletErrorFallback } from "./WalletErrorBoundary";

// #1014: a crash in a wallet/settlement child renders the fallback, Reconnect
// resets the boundary and re-renders the child, and Reload is always offered.
let shouldThrow = true;
function SettlePanel() {
  if (shouldThrow) throw new Error("User declined the signing request in Freighter");
  return <p>Settle up</p>;
}

describe("WalletErrorBoundary recovery (#1014)", () => {
  let errorLog: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    shouldThrow = true;
    errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => errorLog.mockRestore());

  it("shows the fallback, then re-renders the child after Reconnect", () => {
    const onReset = vi.fn(() => {
      shouldThrow = false;
    });
    render(
      <div>
        <p>Group header</p>
        <WalletErrorBoundary onReset={onReset}>
          <SettlePanel />
        </WalletErrorBoundary>
      </div>
    );
    expect(screen.getByText("Wallet Connection Failed")).toBeInTheDocument();
    expect(screen.getByText("Connection request was rejected in your wallet.")).toBeInTheDocument();
    // The rest of the page survives the crash.
    expect(screen.getByText("Group header")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /reconnect wallet/i }));
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Settle up")).toBeInTheDocument();
  });

  it("offers Reload page, wired to the reload handler", () => {
    const onReload = vi.fn();
    render(<WalletErrorFallback error={new Error("boom")} onReload={onReload} />);
    fireEvent.click(screen.getByRole("button", { name: /reload page/i }));
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it("keeps catching on a second crash after a failed retry", () => {
    function Harness() {
      const [n, setN] = useState(0);
      return (
        <WalletErrorBoundary onReset={() => setN((x) => x + 1)}>
          <SettlePanel key={n} />
        </WalletErrorBoundary>
      );
    }
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: /reconnect wallet/i }));
    expect(screen.getByText("Wallet Connection Failed")).toBeInTheDocument();
  });
});
