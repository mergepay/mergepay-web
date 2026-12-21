import type { Metadata } from "next";
import { Archivo_Black, Space_Grotesk, IBM_Plex_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";
import { NetworkStatusBanner } from "@/components/NetworkStatusBanner";
import { NetworkStatusComponent } from "@/components/network-status";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { WalletErrorBoundary } from "@/components/wallet/WalletErrorBoundary";


const display = Archivo_Black({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-display",
});

const body = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-body",
});

const mono = IBM_Plex_Mono({
  weight: ["400", "600"],
  subsets: ["latin"],
  variable: "--font-mono",
});

export const metadata: Metadata = {
  title: "Mergepay — Split expenses on Stellar",
  description:
    "Split expenses on Stellar, settle instantly, track everything transparently. Group settlement for friends, roommates, trips, and small teams.",
  icons: {
    icon: "/favicon.svg",
  },
  openGraph: {
    title: "Mergepay — Split expenses on Stellar",
    description:
      "Turn shared spending into transparent, auditable, low-fee on-chain payments.",
    type: "website",
  },
};

// Pre-paint theme bootstrap (#871): applies the stored/system theme class
// before first render so a dark-mode reload never flashes the light palette.
// Must stay in sync with STORAGE_KEY/getStoredTheme in theme-provider.tsx.
const THEME_BOOTSTRAP_SCRIPT = `(function(){try{var t=localStorage.getItem("mergepay-theme");var d=t==="dark"||(t!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;r.classList.remove("light","dark");r.classList.add(d?"dark":"light");}catch(e){}})();`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }} />
      </head>
      <body
        className={`${display.variable} ${body.variable} ${mono.variable} font-body`}
      >
        {/* NetworkStatusBanner replaces the old OfflineBanner: it shows one
            offline banner (not two stacked), adds API-degraded feedback and
            dismisses itself when the browser fires `online` (#1079). */}
        <NetworkStatusBanner />
        <NetworkStatusComponent />
        <Providers>
          {/* Route-level boundaries live inside the `(app)` group, which leaves
              the sign-in and landing pages uncovered. This catches a crash in
              any of them before it reaches `global-error.tsx` and takes the
              whole document with it. */}
          <WalletErrorBoundary subject="wallet connection">
            <ErrorBoundary dashboardHref="/">{children}</ErrorBoundary>
          </WalletErrorBoundary>
        </Providers>
      </body>

    </html>
  );
}
