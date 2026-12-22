"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Banknote,
  History,
  Keyboard,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { AnimatePresence, motion } from "framer-motion";
import { Logo, LogoMark } from "./logo";
import { Avatar } from "./ui/avatar";
import { Badge } from "./ui/badge";
import { WalletDisconnectedBanner } from "./layout/wallet-disconnected-banner";
import { NetworkMismatchBanner } from "./wallet/network-mismatch-banner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/useAuth";
import { useWalletScopedCache } from "@/lib/queries";
import { useWalletStatus } from "@/hooks/useWalletStatus";
import { WalletStatusPanel } from "./wallet/wallet-status";
import { shortKey } from "@/lib/format";
import { useDialogFocus } from "./ui/useDialogFocus";

import { HorizonHealthIndicator } from "./HorizonHealthIndicator";
import { ThemeToggle } from "./ui/theme-toggle";
import { OfflineSyncBanner } from "./OfflineSyncBanner";
import { OfflineBanner } from "./OfflineBanner";
import { useOfflineSync } from "@/hooks/useOfflineSync";
import { BottomNav } from "./layout/BottomNav";
import { CommandPalette } from "./CommandPalette";
import { GroupSwitchDialog } from "./layout/GroupSwitchDialog";
import { useShortcut } from "@/hooks/useShortcut";
import { runShortcut } from "@/lib/keyboardShortcuts";


export const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/groups", label: "Groups", icon: Users },
  { href: "/anchors", label: "Anchors", icon: Banknote },
  { href: "/history", label: "History", icon: History },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

export type NAV = typeof NAV[number];


export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const { refresh: refreshWallet, ...walletStatus } = useWalletStatus();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [cmdPaletteOpen, setCmdPaletteOpen] = useState(false);
  const [groupSwitchOpen, setGroupSwitchOpen] = useState(false);

  // "G" — switch group, on every signed-in page (#927).
  useShortcut("switch-group", () => setGroupSwitchOpen(true));
  const drawerRef = useRef<HTMLDivElement>(null);

  // Escape, Tab trapping, focus containment and the page scroll lock while the
  // nav drawer is open — the same contract the dialog primitive gives, so a
  // dialog opened over the drawer owns Escape and focus instead of both
  // surfaces reacting to the same key press.
  useDialogFocus({
    open: mobileOpen,
    onClose: () => setMobileOpen(false),
    panelRef: drawerRef,
  });

  // The drawer belongs to the page it was opened over. Link clicks inside it
  // close it directly, but a back/forward navigation or a programmatic
  // redirect changes the route without firing those, so every route change
  // closes it here (#619).
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    function handleGlobalKeyDown(e: KeyboardEvent) {
      const tag = (document.activeElement?.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || document.activeElement?.hasAttribute("contenteditable")) return;
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        e.stopPropagation();
        setCmdPaletteOpen((prev) => !prev);
      }
    }
    window.addEventListener("keydown", handleGlobalKeyDown, true);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown, true);
  }, []);

  // Group content must never survive a switch to a different wallet.
  useWalletScopedCache();

  // Host the network listeners + auto-flush for the offline draft queue.
  useOfflineSync();

  async function handleLogout() {
    await logout();
    toast.success("Signed out");
    router.replace("/login");
  }

  const navContent = (
    <>
      <div className="px-4 py-5">
        <Link href="/dashboard" onClick={() => setMobileOpen(false)}>
          <Logo />
        </Link>
      </div>
      <nav className="flex-1 space-y-1.5 px-3">
        {NAV.map((item) => {
          const active =
            pathname === item.href || pathname.startsWith(item.href + "/");
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-xl border-2 px-3.5 py-2.5 font-display text-sm uppercase tracking-wide transition-all duration-100",
                active
                  ? "border-ink bg-grape text-white shadow-brutal-sm"
                  : "border-transparent text-ink/70 hover:border-ink hover:bg-cream"
              )}
            >
              <Icon className="h-5 w-5" />
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="space-y-2 px-3 pb-3">
        <div className="flex items-center justify-between gap-2">
          <HorizonHealthIndicator className="w-full justify-between" />
          <ThemeToggle />
        </div>
        <WalletStatusPanel status={walletStatus} onRefresh={refreshWallet} />
        {/* A pointer- and screen-reader-reachable way into the cheat sheet,
            which keeps working with single-key shortcuts turned off. */}
        <button
          type="button"
          onClick={() => {
            setMobileOpen(false);
            runShortcut("show-help");
          }}
          aria-keyshortcuts="?"
          aria-haspopup="dialog"
          data-testid="open-keyboard-shortcuts"
          className="flex w-full items-center gap-2 rounded-xl border-2 border-transparent px-3.5 py-2 text-sm font-bold text-ink/70 transition-colors hover:border-ink hover:bg-cream focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-grape/40"
        >
          <Keyboard className="h-4 w-4" aria-hidden="true" />
          Keyboard shortcuts
          <kbd className="ml-auto rounded-md border-2 border-ink bg-cream px-1.5 font-mono text-xs" aria-hidden="true">
            ?
          </kbd>
        </button>
      </div>
      {user && (
        <div className="border-t-3 border-ink p-3">
          <div className="flex items-center gap-3 rounded-xl border-2 border-ink bg-cream px-3 py-2.5">
            <Avatar user={user} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-bold text-sm">{user.displayName}</p>
              <p
                className="truncate font-mono text-[11px] text-ink/50"
                aria-hidden="true"
              >
                {shortKey(user.stellarPublicKey, 5)}
              </p>
              <span className="sr-only">
                Signed in as {user.displayName}, Stellar address{" "}
                {user.stellarPublicKey}
              </span>
            </div>
            <button
              onClick={handleLogout}
              aria-label="Sign out"
              className="rounded-lg border-2 border-ink bg-paper p-1.5 shadow-brutal-sm hover:bg-flamingo transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-grape/40"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </>
  );

  return (
    <div className="min-h-screen bg-paper">
      {/* desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r-3 border-ink bg-paper lg:flex">
        {navContent}
      </aside>

      {/* mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b-3 border-ink bg-paper px-4 py-3 lg:hidden">
        <Link href="/dashboard">
          <Logo markSize={30} />
        </Link>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <HorizonHealthIndicator />
          <Badge tone={walletStatus.tone}>{walletStatus.label}</Badge>
          <button
            onClick={() => setMobileOpen(true)}
            aria-label="Open menu"
            aria-haspopup="dialog"
            aria-expanded={mobileOpen}
            aria-controls="app-mobile-nav"
            className="rounded-xl border-3 border-ink bg-cream p-2 shadow-brutal-sm focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-grape/40"
          >
            <Menu className="h-5 w-5" />
          </button>
        </div>
      </header>


      {/* mobile drawer — framer-motion slide-over (#619): the panel springs
          in from the left edge and the backdrop fades, matching the
          MobileNavDrawer used by the public navbar. AnimatePresence keeps the
          panel mounted for the exit animation; the focus/scroll-lock contract
          still follows `mobileOpen` via useDialogFocus. */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileOpen(false)}
              aria-hidden="true"
              className="absolute inset-0 bg-surface/60"
            />
            <motion.div
              ref={drawerRef}
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "spring", damping: 25, stiffness: 200 }}
              id="app-mobile-nav"
              role="dialog"
              aria-modal="true"
              aria-labelledby="app-mobile-nav-title"
              // The dialog is where focus lands, so it has to be focusable.
              tabIndex={-1}
              className="absolute inset-y-0 left-0 flex w-72 flex-col border-r-3 border-ink bg-paper outline-none"
            >
              <h2 id="app-mobile-nav-title" className="sr-only">
                Navigation menu
              </h2>
              <button
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="absolute right-3 top-4 rounded-lg border-2 border-ink bg-cream p-1.5 shadow-brutal-sm focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-grape/40"
              >
                <X className="h-4 w-4" />
              </button>
              {navContent}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* The bottom padding clears the fixed mobile bottom nav, plus the
          device's safe-area inset so content is not hidden by a home
          indicator (#542). */}
      <main className="lg:pl-64 pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-0">
        {/* Persistent reconnect prompt while the Freighter wallet is
            disconnected; also hosts the connection poll. */}
        <WalletDisconnectedBanner />
        {/* App-wide prompt when Freighter points at a different network than
            NEXT_PUBLIC_STELLAR_NETWORK; signing controls stay blocked via
            `walletStatus.canSign` (#908). */}
        <NetworkMismatchBanner
          status={walletStatus}
          onRefresh={refreshWallet}
        />
        <OfflineBanner />
        <OfflineSyncBanner />
        <div className="mx-auto max-w-5xl px-4 py-6 md:px-8 md:py-10">
          {children}
        </div>
      </main>
      <BottomNav />
      <CommandPalette open={cmdPaletteOpen} onClose={() => setCmdPaletteOpen(false)} />
      {/* Mounted only while open, so the shell does not subscribe every page
          to the groups query just to have the switcher ready. Closing still
          returns focus: the dialog's focus hook restores it on unmount. */}
      {groupSwitchOpen && (
        <GroupSwitchDialog open onClose={() => setGroupSwitchOpen(false)} />
      )}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  action,
  back,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  back?: { href: string; label: string };
}) {
  return (
    <div className="mb-8">
      {back && (
        <Link
          href={back.href}
          className="mb-3 inline-flex items-center gap-1 font-display text-xs uppercase tracking-widest text-ink/60 hover:text-grape"
        >
          ← {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl uppercase tracking-tight md:text-4xl">
            {title}
          </h1>
          {description && (
            <p className="mt-1.5 max-w-xl text-ink/60">{description}</p>
          )}
        </div>
        {action}
      </div>
    </div>
  );
}
