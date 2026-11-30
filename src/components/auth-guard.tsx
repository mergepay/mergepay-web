"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import { LogoMark } from "./logo";
import { SessionExpiryDialog } from "./session-expiry-dialog";
import { useAuth as useAuthStore } from "@/lib/auth-store";
import { useTokenExpiry } from "@/hooks/useTokenExpiry";

/**
 * Client-side guard: waits for the persisted wallet session to be
 * restored, then redirects to /login when there is still no session.
 *
 * The redirect must not fire while a restore is in flight — bouncing a
 * still-connected wallet to the login screen is exactly the confusing
 * state this guard exists to avoid.
 */
export function AuthGuard({ children }: { children: React.ReactNode }) {
  const { token, restoring, logout } = useAuth();
  const { replace } = useRouter();
  const sessionExpired = useAuthStore((s) => s.sessionExpired);

  // Proactive, `exp`-claim-driven session timeout (#393): sign out right as
  // the token expires even if no network call surfaces a 401. Defined with
  // `logout` as a stable reference so the expiry timer never self-reschedules
  // on unrelated re-renders.
  useTokenExpiry({
    onExpire: () => {
      void logout().then(() => replace("/login"));
    },
  });

  useEffect(() => {
    // The expired flag owns the screen until the user re-signs. Redirecting
    // to /login here would fight that dialog and bounce the route on every
    // 401 that follows.
    if (sessionExpired) return;
    if (!restoring && !token) replace("/login");
  }, [restoring, token, replace, sessionExpired]);

  if (sessionExpired) {
    return <SessionExpiryDialog />;
  }

  if (restoring || !token) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-paper">
        <div className="animate-wiggle">
          <LogoMark size={56} />
        </div>
        <p
          className="font-display text-xs uppercase tracking-widest text-ink/50"
          role="status"
          aria-live="polite"
        >
          {restoring ? "Restoring your session…" : "Loading…"}
        </p>
      </div>
    );
  }

  // The app layout owns the idle warning and lock for authenticated routes.
  return <>{children}</>;
}
