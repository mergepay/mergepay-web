import * as React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "./app-shell";
import { dialogStack } from "@/lib/dialog";

// A mutable pathname so a test can "navigate" and re-render, the way the app
// re-renders when next/navigation reports a new route.
const nav = vi.hoisted(() => ({ pathname: "/dashboard" }));

vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

// The shell hosts network pollers, banners and wallet panels that have
// nothing to do with the drawer; stub them so this suite only exercises the
// navigation chrome.
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: null, logout: vi.fn() }),
}));
vi.mock("@/lib/queries", () => ({
  useWalletScopedCache: () => {},
}));
vi.mock("@/hooks/useWalletStatus", () => ({
  useWalletStatus: () => ({ refresh: vi.fn(), tone: "success", label: "Online" }),
}));
vi.mock("@/hooks/useOfflineSync", () => ({
  useOfflineSync: () => {},
}));
vi.mock("@/components/HorizonHealthIndicator", () => ({
  HorizonHealthIndicator: () => null,
}));
vi.mock("@/components/OfflineSyncBanner", () => ({
  OfflineSyncBanner: () => null,
}));
vi.mock("@/components/OfflineBanner", () => ({
  OfflineBanner: () => null,
}));
vi.mock("@/components/layout/wallet-disconnected-banner", () => ({
  WalletDisconnectedBanner: () => null,
}));
vi.mock("@/components/wallet/wallet-status", () => ({
  WalletStatusPanel: ({ status }: { status: { label: string } }) => (
    <p data-testid="drawer-wallet-status">Wallet: {status.label}</p>
  ),
}));
vi.mock("@/components/layout/BottomNav", () => ({
  BottomNav: () => null,
}));
vi.mock("@/components/CommandPalette", () => ({
  CommandPalette: () => null,
}));
vi.mock("@/components/ui/theme-toggle", () => ({
  ThemeToggle: () => null,
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

beforeEach(() => {
  dialogStack.clear();
  nav.pathname = "/dashboard";
  document.body.style.overflow = "auto";
});

afterEach(() => {
  dialogStack.clear();
  document.body.style.overflow = "";
});

function renderShell() {
  return render(
    <AppShell>
      <p>Page content</p>
    </AppShell>
  );
}

// #1032: the mobile menu toggle exposes its state and target, the drawer
// carries the wallet connection state, and the current section is marked.
describe("AppShell mobile drawer a11y and wallet state (#1032)", () => {
  it("wires aria-expanded/aria-controls on the toggle to the drawer", async () => {
    renderShell();
    const toggle = screen.getByRole("button", { name: "Open menu" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveAttribute("aria-haspopup", "dialog");
    toggle.focus();
    fireEvent.click(toggle);
    const drawer = await screen.findByRole("dialog", { name: "Navigation menu" });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(drawer).toHaveAttribute("id", toggle.getAttribute("aria-controls"));
  });

  it("shows wallet connection state inside the drawer", async () => {
    renderShell();
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    const drawer = await screen.findByRole("dialog", { name: "Navigation menu" });
    expect(drawer).toContainElement(screen.getAllByTestId("drawer-wallet-status").at(-1)!);
    expect(drawer).toHaveTextContent("Wallet: Online");
  });

  it("marks the current section with aria-current in the drawer", async () => {
    nav.pathname = "/groups/abc";
    renderShell();
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    const drawer = await screen.findByRole("dialog", { name: "Navigation menu" });
    const current = drawer.querySelectorAll('a[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(current[0].getAttribute("href")).toBe("/groups");
  });

  it("closes on a backdrop click and resets aria-expanded", async () => {
    renderShell();
    const toggle = screen.getByRole("button", { name: "Open menu" });
    fireEvent.click(toggle);
    const drawer = await screen.findByRole("dialog", { name: "Navigation menu" });
    fireEvent.click(drawer.parentElement!.querySelector('[aria-hidden="true"]')!);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Navigation menu" })).not.toBeInTheDocument());
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });
});
