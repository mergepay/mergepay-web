import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";

let shouldCrash = true;

function SettlementView(): React.ReactNode {
  if (shouldCrash) throw new Error("Stellar settlement state corruption");
  return <p>Settlement recovered</p>;
}

describe("Group settlement views error boundary integration", () => {
  it("renders the fallback when a settlement view crashes and recovers on Try Again", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    shouldCrash = true;
    render(
      <ErrorBoundary>
        <SettlementView />
      </ErrorBoundary>
    );

    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
    shouldCrash = false;
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(screen.getByText("Settlement recovered")).toBeInTheDocument();
    spy.mockRestore();
  });
});
