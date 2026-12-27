import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { ToastProvider, txToast } from "../ToastProvider";

vi.mock("sonner", () => ({
  Toaster: ({ toastOptions }: { toastOptions?: { className?: string } }) => (
    <div data-testid="mock-toaster" data-toast-class={toastOptions?.className ?? ""} />
  ),
  toast: {
    // Render the custom toast content so its markup can be asserted.
    custom: (renderFn: (id: string | number) => React.ReactElement) => {
      render(renderFn("test-toast-id"));
      return "test-toast-id";
    },
  },
}));

describe("ToastProvider & txToast", () => {
  it("renders the toaster with theme-aware brutal shadow", () => {
    render(<ToastProvider />);
    const toaster = screen.getByTestId("mock-toaster");
    expect(toaster).toBeTruthy();
    const className = toaster.getAttribute("data-toast-class") ?? "";
    expect(className).toContain("!shadow-brutal");
    expect(className).not.toContain("#18130E");
  });

  it("shows the pending toast", () => {
    txToast.pending({
      title: "Submitting Transaction",
      description: "Broadcasting to Stellar network",
      txHash: "1234567890abcdef1234567890abcdef",
    });
    expect(screen.getByText("Submitting Transaction")).toBeTruthy();
    expect(screen.getByText("Broadcasting to Stellar network")).toBeTruthy();
  });

  it("shows the success toast with an explorer link", () => {
    txToast.success({
      title: "Settlement Confirmed",
      description: "Ledger entry recorded",
      txHash: "abcdef1234567890abcdef1234567890",
      explorerUrl: "https://stellar.expert/explorer/testnet/tx/123",
    });
    expect(screen.getByText("Settlement Confirmed")).toBeTruthy();
    expect(screen.getByText("View")).toBeTruthy();
  });

  it("shows the error toast", () => {
    txToast.error({
      title: "Transaction Failed",
      description: "User declined signature",
    });
    expect(screen.getByText("Transaction Failed")).toBeTruthy();
    expect(screen.getByText("User declined signature")).toBeTruthy();
  });

  it("truncates a long hash and offers a copy control", () => {
    const longHash = "abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890";
    txToast.success({ title: "Settlement Confirmed", txHash: longHash });
    expect(screen.queryByText(longHash)).toBeNull();
    expect(screen.getByText("abcdef12...34567890")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /copy/i }).length).toBeGreaterThan(0);
  });
});
