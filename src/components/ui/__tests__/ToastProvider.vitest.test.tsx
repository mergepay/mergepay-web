import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { ToastProvider, txToast } from "../ToastProvider";

vi.mock("sonner", () => ({
  Toaster: () => <div data-testid="mock-toaster" />,
  toast: {
    custom: (renderFn: (id: string | number) => React.ReactNode) => {
      const id = "test-toast-id";
      return renderFn(id);
    },
  },
}));

describe("ToastProvider & txToast", () => {
  it("renders toaster component via ToastProvider", () => {
    render(<ToastProvider />);
    expect(screen.getByTestId("mock-toaster")).toBeInTheDocument();
  });

  it("renders pending transaction toast correctly", () => {
    const hash = "1234567890abcdef1234567890abcdef";
    txToast.pending({
      title: "Submitting Transaction",
      description: "Broadcasting to Stellar network",
      txHash: hash,
    });
    expect(screen.getByText("Submitting Transaction")).toBeInTheDocument();
    expect(screen.getByText("Broadcasting to Stellar network")).toBeInTheDocument();
  });

  it("renders success transaction toast with explorer link", () => {
    const hash = "abcdef1234567890abcdef1234567890";
    txToast.success({
      title: "Settlement Confirmed",
      description: "Ledger entry recorded",
      txHash: hash,
      explorerUrl: "https://stellar.expert/explorer/testnet/tx/123",
    });
    expect(screen.getByText("Settlement Confirmed")).toBeInTheDocument();
    expect(screen.getByText("Ledger entry recorded")).toBeInTheDocument();
    expect(screen.getByText("View")).toBeInTheDocument();
  });

  it("renders error transaction toast correctly", () => {
    txToast.error({
      title: "Transaction Failed",
      description: "User declined signature",
    });
    expect(screen.getByText("Transaction Failed")).toBeInTheDocument();
    expect(screen.getByText("User declined signature")).toBeInTheDocument();
  });

  it("truncates and provides copy controls for long transaction hashes", () => {
    const longHash = "abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890";
    txToast.success({
      title: "Settlement Confirmed",
      txHash: longHash,
    });
    expect(screen.getByRole("button", { name: /copy transaction hash/i })).toBeInTheDocument();
  });
});
