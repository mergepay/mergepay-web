import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { StellarErrorBoundary } from "./StellarErrorBoundary";

function Thrower({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) throw new Error("User declined the signing request in Freighter");
  return <div>Wallet flow ready</div>;
}

describe("StellarErrorBoundary (#1038)", () => {
  it("renders children when no error occurs", () => {
    render(
      <StellarErrorBoundary>
        <Thrower shouldThrow={false} />
      </StellarErrorBoundary>
    );
    expect(screen.getByText("Wallet flow ready")).toBeInTheDocument();
  });

  it("renders recovery fallback on wallet error and resets", () => {
    const onReset = vi.fn();
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { rerender } = render(
      <StellarErrorBoundary onReset={onReset}>
        <Thrower shouldThrow={true} />
      </StellarErrorBoundary>
    );

    expect(screen.getByText("Stellar action failed")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("User declined the signing request");
    expect(screen.getByText(/rejected/i)).toBeInTheDocument();

    rerender(
      <StellarErrorBoundary onReset={onReset}>
        <Thrower shouldThrow={false} />
      </StellarErrorBoundary>
    );
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Wallet flow ready")).toBeInTheDocument();
    spy.mockRestore();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("hides raw error details and logs nothing to console in production (#1029)", () => {
    vi.stubEnv("NODE_ENV", "production");
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <StellarErrorBoundary>
        <Thrower shouldThrow={true} />
      </StellarErrorBoundary>
    );

    expect(screen.getByRole("alert")).toHaveTextContent(/details were logged for support/i);
    expect(screen.queryByText(/User declined the signing request/)).not.toBeInTheDocument();
    // React logs the caught error in dev tooling; the app's own structured
    // logger (logRenderError) must stay silent in production.
    expect(
      spy.mock.calls.some((call) => call.some((arg) => String(arg).includes("[mergepay] render error")))
    ).toBe(false);
    spy.mockRestore();
  });
});
