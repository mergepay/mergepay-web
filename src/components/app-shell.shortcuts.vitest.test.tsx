import * as React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "./app-shell";
import { dialogStack } from "@/lib/dialog";
import { KeyboardShortcuts } from "./KeyboardShortcuts";
import { resetShortcutHandlers } from "@/lib/keyboardShortcuts";

// A mutable pathname so a test can "navigate" and re-render, the way the app
// re-renders when next/navigation reports a new route.
const nav = vi.hoisted(() => ({ pathname: "/dashboard" }));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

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
  useGroups: () => ({
    isLoading: false,
    data: {
      groups: [
        { id: "g1", name: "Lagos trip" },
        { id: "g2", name: "Flatmates" },
      ],
    },
  }),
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
  WalletStatusPanel: () => null,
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
  resetShortcutHandlers();
  nav.pathname = "/groups/g2";
});

afterEach(() => {
  dialogStack.clear();
  resetShortcutHandlers();
  document.body.style.overflow = "";
});

function renderShell() {
  return render(
    <>
      <KeyboardShortcuts />
      <AppShell>
        <p>Page content</p>
      </AppShell>
    </>
  );
}

describe("AppShell keyboard shortcuts (#927)", () => {
  it("G opens the group switcher with the current group focused and marked", async () => {
    renderShell();
    fireEvent.keyDown(document.body, { key: "g", bubbles: true });

    const dialog = await screen.findByRole("dialog", { name: "Switch group" });
    const current = screen.getByRole("link", { name: /Flatmates/ });
    expect(current).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: /Lagos trip/ })).toHaveAttribute("href", "/groups/g1");
    await waitFor(() => expect(current).toHaveFocus());

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });

  it("G does nothing while typing in a field", () => {
    renderShell();
    const field = document.createElement("input");
    document.body.appendChild(field);
    field.focus();
    fireEvent.keyDown(field, { key: "g", bubbles: true });
    expect(screen.queryByRole("dialog", { name: "Switch group" })).toBeNull();
    field.remove();
  });

  it("the sidebar button opens the cheat sheet, which lists G as available", async () => {
    renderShell();
    const [button] = screen.getAllByTestId("open-keyboard-shortcuts");
    expect(button).toHaveAttribute("aria-keyshortcuts", "?");
    fireEvent.click(button!);

    const sheet = await screen.findByRole("dialog", { name: "Keyboard shortcuts" });
    expect(within(sheet).getByTestId("shortcut-row-switch-group")).toHaveTextContent(
      "Available on this page"
    );
    expect(within(sheet).getByTestId("shortcut-row-focus-search")).toHaveTextContent(
      "Not available on this page"
    );
  });

  it("the sidebar button still works with single-key shortcuts turned off", async () => {
    window.localStorage.setItem("mergepay:single-key-shortcuts", "off");
    try {
      renderShell();
      fireEvent.keyDown(document.body, { key: "?", shiftKey: true, bubbles: true });
      expect(screen.queryByRole("dialog", { name: "Keyboard shortcuts" })).toBeNull();
      fireEvent.click(screen.getAllByTestId("open-keyboard-shortcuts")[0]!);
      expect(await screen.findByRole("dialog", { name: "Keyboard shortcuts" })).toBeInTheDocument();
    } finally {
      window.localStorage.removeItem("mergepay:single-key-shortcuts");
    }
  });
});
