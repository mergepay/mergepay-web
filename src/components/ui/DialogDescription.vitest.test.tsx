import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AccessibleDialog } from "./AccessibleDialog";
import { MobileDrawer } from "./MobileDrawer";

describe("dialog descriptions (#1054)", () => {
  it("AccessibleDialog points aria-describedby at its description", () => {
    render(
      <AccessibleDialog isOpen onClose={vi.fn()} title="Settle up" description="Pick how to pay.">
        <button>Pay</button>
      </AccessibleDialog>
    );
    const dialog = screen.getByRole("dialog", { name: "Settle up" });
    expect(dialog).toHaveAccessibleDescription("Pick how to pay.");
  });

  it("AccessibleDialog omits aria-describedby without a description", () => {
    render(
      <AccessibleDialog isOpen onClose={vi.fn()} title="Settle up">
        <button>Pay</button>
      </AccessibleDialog>
    );
    expect(screen.getByRole("dialog", { name: "Settle up" })).not.toHaveAttribute("aria-describedby");
  });

  it("MobileDrawer points aria-describedby at its description", async () => {
    render(
      <MobileDrawer open onClose={vi.fn()} title="Filters" description="Narrow the expense list.">
        <button>Apply</button>
      </MobileDrawer>
    );
    const dialog = await screen.findByRole("dialog", { name: "Filters" });
    expect(dialog).toHaveAccessibleDescription("Narrow the expense list.");
  });

  it("MobileDrawer omits aria-describedby without a description", async () => {
    render(
      <MobileDrawer open onClose={vi.fn()} title="Filters">
        <button>Apply</button>
      </MobileDrawer>
    );
    expect(await screen.findByRole("dialog", { name: "Filters" })).not.toHaveAttribute("aria-describedby");
  });
});
