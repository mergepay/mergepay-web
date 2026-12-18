import React from "react";
import { render, screen } from "@testing-library/react";
import { fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { WalletQrModal } from "./WalletQrModal";

describe("WalletQrModal", () => {
  const testAddress = "GCK3V...TESTADDRESS";

  it("renders when open and displays address", () => {
    render(
      <WalletQrModal
        open={true}
        onClose={() => {}}
        address={testAddress}
      />
    );

    expect(screen.getByText(/Share Wallet Address/i)).toBeInTheDocument();
    expect(screen.getByText(testAddress)).toBeInTheDocument();
  });

  it("does not render when closed", () => {
    render(
      <WalletQrModal
        open={false}
        onClose={() => {}}
        address={testAddress}
      />
    );

    expect(screen.queryByText(testAddress)).not.toBeInTheDocument();
  });

  it("calls onClose when close button is clicked", async () => {
    const handleClose = vi.fn();
    render(
      <WalletQrModal
        open={true}
        onClose={handleClose}
        address={testAddress}
      />
    );

    const closeButton = screen.getByRole("button", { name: /close/i });
    fireEvent.click(closeButton);

    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  it("copies address to clipboard on copy button click", async () => {
    const writeTextSpy = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, {
      clipboard: {
        writeText: writeTextSpy,
      },
    });

    render(
      <WalletQrModal
        open={true}
        onClose={() => {}}
        address={testAddress}
      />
    );

    const copyButton = screen.getByRole("button", { name: /copy wallet address/i });
    fireEvent.click(copyButton);

    expect(writeTextSpy).toHaveBeenCalledWith(testAddress);
  });
});
