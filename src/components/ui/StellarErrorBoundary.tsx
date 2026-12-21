"use client";

import React, { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RefreshCw, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { logRenderError } from "@/lib/errorHandler";

interface StellarErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode | ((error: Error, reset: () => void) => ReactNode);
  onReset?: () => void;
  title?: string;
}

interface StellarErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

function getMessage(error: Error | null): string {
  const message = error?.message?.toLowerCase() ?? "";
  if (message.includes("user declined") || message.includes("rejected")) {
    return "The wallet request was rejected. Nothing was signed or sent.";
  }
  if (message.includes("freighter not found") || message.includes("not installed")) {
    return "Freighter wallet was not detected. Install or unlock Freighter, then try again.";
  }
  if (message.includes("timeout") || message.includes("network") || message.includes("failed to fetch")) {
    return "A network or wallet connection issue interrupted this action. Check your connection and try again.";
  }
  return "A wallet or network error interrupted this Stellar action.";
}

export class StellarErrorBoundary extends Component<
  StellarErrorBoundaryProps,
  StellarErrorBoundaryState
> {
  public state: StellarErrorBoundaryState = { hasError: false, error: null };

  public static getDerivedStateFromError(error: Error): StellarErrorBoundaryState {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    // Structured and production-silent: never logs raw stacks or wallet data
    // to the browser console in a production build (#1029).
    logRenderError(error, { componentStack: errorInfo.componentStack });
  }

  private handleReset = () => {
    this.props.onReset?.();
    this.setState({ hasError: false, error: null });
  };

  public render() {
    if (this.state.hasError && this.state.error) {
      if (typeof this.props.fallback === "function") {
        return this.props.fallback(this.state.error, this.handleReset);
      }
      if (this.props.fallback) return this.props.fallback;

      return (
        <Card className="mx-auto my-4 max-w-lg border-3 border-ink bg-flamingo-pale shadow-brutal">
          <CardContent className="space-y-4 p-5">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-3 border-ink bg-flamingo shadow-brutal-sm">
                <Wallet className="h-5 w-5 text-ink" />
              </div>
              <div className="min-w-0">
                <h3 className="font-display text-base font-bold uppercase tracking-tight text-ink">
                  {this.props.title ?? "Stellar action failed"}
                </h3>
                <p className="mt-1 text-sm text-ink/80">{getMessage(this.state.error)}</p>
              </div>
            </div>
            <div
              role="alert"
              className="rounded-xl border-2 border-ink bg-white p-3 font-mono text-xs text-ink/90 break-words"
            >
              <span className="inline-flex items-center gap-2 font-bold">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                {process.env.NODE_ENV === "production"
                  ? "Details were logged for support."
                  : this.state.error.message || "Unexpected error"}
              </span>
            </div>
            <div className="flex justify-end">
              <Button type="button" variant="primary" size="sm" onClick={this.handleReset}>
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                Try Again
              </Button>
            </div>
          </CardContent>
        </Card>
      );
    }

    return this.props.children;
  }
}
