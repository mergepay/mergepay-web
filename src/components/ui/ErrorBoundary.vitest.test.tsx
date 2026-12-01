import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { ErrorBoundary } from "./ErrorBoundary";

function Bomb({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) {
    throw new Error(
      "Boom! Component exploded during render"
    );
  }
  return <div>Everything is fine</div>;
}

describe("ErrorBoundary", () => {
  let errorLog: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  /** Replace `window.location` so the reload action can be observed. */
  function stubLocation() {
    const original = window.location;
    const reload = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...original, reload },
    });
    return {
      reload,
      restore: () =>
        Object.defineProperty(window, "location", {
          configurable: true,
          value: original,
        }),
    };
  }

  it("renders children normally when no error occurs", () => {
    render(
      <ErrorBoundary>
        <Bomb shouldThrow={false} />
      </ErrorBoundary>
    );
    expect(screen.getByText("Everything is fine")).toBeInTheDocument();
  });

  it("catches error and displays neobrutalist fallback UI", () => {
    render(
      <ErrorBoundary>
        <Bomb shouldThrow={true} />
      </ErrorBoundary>
    );

    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /show error details/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
  });

  it("reveals and hides diagnostic details only when requested", () => {
    render(<ErrorBoundary><Bomb shouldThrow /></ErrorBoundary>);
    expect(screen.queryByText(/Boom! Component exploded/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /show error details/i }));
    expect(screen.getByText(/Boom! Component exploded/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /hide error details/i }));
    expect(screen.queryByText(/Boom! Component exploded/)).not.toBeInTheDocument();
  });

  it("offers a Return to Dashboard navigation link (#479)", () => {
    render(
      <ErrorBoundary>
        <Bomb shouldThrow={true} />
      </ErrorBoundary>
    );

    const link = screen.getByRole("link", { name: /return to dashboard/i });
    expect(link).toHaveAttribute("href", "/dashboard");
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
  });

  it("points the dashboard link at a custom href when provided", () => {
    render(
      <ErrorBoundary dashboardHref="/settings">
        <Bomb shouldThrow={true} />
      </ErrorBoundary>
    );

    expect(screen.getByRole("link", { name: /return to dashboard/i })).toHaveAttribute(
      "href",
      "/settings"
    );
  });

  it("reloads the document when the recovery button is clicked", () => {
    const { reload, restore } = stubLocation();
    try {
      render(
        <ErrorBoundary>
          <Bomb shouldThrow={true} />
        </ErrorBoundary>
      );

      fireEvent.click(screen.getByRole("button", { name: /reload page/i }));
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      restore();
    }
  });

  it("calls onReset so the owning query can refetch", () => {
    const onReset = vi.fn();
    render(
      <ErrorBoundary onReset={onReset}>
        <Bomb shouldThrow={true} />
      </ErrorBoundary>
    );

    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it("resets error state when Try Again button is clicked", () => {
    let throwError = true;

    const { rerender } = render(
      <ErrorBoundary>
        <Bomb shouldThrow={throwError} />
      </ErrorBoundary>
    );

    expect(screen.getByText("Something went wrong")).toBeInTheDocument();

    // Re-render with safe children first, then reset the boundary so the
    // remounted subtree renders normally instead of throwing again.
    throwError = false;
    rerender(
      <ErrorBoundary>
        <Bomb shouldThrow={throwError} />
      </ErrorBoundary>
    );

    fireEvent.click(screen.getByRole("button", { name: /try again/i }));

    expect(screen.getByText("Everything is fine")).toBeInTheDocument();
  });

  /** Lines our boundary logged, ignoring React's own dev-mode noise. */
  function mergepayLines() {
    return (errorLog.mock.calls as unknown[][]).filter(
      ([head]) => typeof head === "string" && head.startsWith("[mergepay]")
    );
  }

  it("logs one structured line with the component stack while developing (#527)", () => {
    errorLog.mockClear();
    render(
      <ErrorBoundary>
        <Bomb shouldThrow={true} />
      </ErrorBoundary>
    );

    const lines = mergepayLines();
    expect(lines).toHaveLength(1);
    expect(lines[0][0]).toBe("[mergepay] render error");
    expect(lines[0][1]).toEqual(
      expect.objectContaining({
        name: "Error",
        message: "Boom! Component exploded during render",
      })
    );
    expect(lines[0][1]).toHaveProperty("componentStack");
  });

  it("logs nothing and shows no internals in production (#527)", () => {
    errorLog.mockClear();
    vi.stubEnv("NODE_ENV", "production");
    try {
      render(
        <ErrorBoundary>
          <Bomb shouldThrow={true} />
        </ErrorBoundary>
      );

      // Recovery UI still appears…
      expect(screen.getByText("Something went wrong")).toBeInTheDocument();
      // …without the raw message, and without a console breadcrumb that could
      // leak wallet or account state out of a user's browser.
      fireEvent.click(screen.getByRole("button", { name: /show error details/i }));
      expect(screen.queryByText(/Boom! Component exploded/)).not.toBeInTheDocument();
      // React's own dev-mode notice may still print; our logger must not.
      expect(mergepayLines()).toHaveLength(0);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
