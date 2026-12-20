import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { ExpenseListWrapper } from "@/components/expenses/ExpenseList";

function CrashingSettlementView(): React.ReactNode {
  throw new Error("Stellar settlement state corruption");
}

describe("Group settlement views and expense lists error boundary integration", () => {
  it("renders neobrutalist fallback UI when group settlement view crashes", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <ErrorBoundary>
        <CrashingSettlementView />
      </ErrorBoundary>
    );

    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
    spy.mockRestore();
  });
});
