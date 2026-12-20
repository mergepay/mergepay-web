"use client";

import React, { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, LayoutDashboard, RefreshCw, RotateCcw, ChevronDown } from "lucide-react";
import { Button, buttonClassName } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { logRenderError } from "@/lib/errorHandler";

interface Props {
  children: ReactNode;
  fallback?: ReactNode | ((error: Error, resetErrorBoundary: () => void) => ReactNode);
  onReset?: () => void;
  onError?: (error: Error, errorInfo: ErrorInfo) => void;
  dashboardHref?: string;
}

const DEFAULT_DASHBOARD_HREF = "/dashboard";

interface State {
  hasError: boolean;
  error: Error | null;
  showDetails: boolean;
  retryCount: number;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    showDetails: false,
    retryCount: 0,
  };

  public static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error, showDetails: false };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    logRenderError(error, { componentStack: errorInfo.componentStack });
    this.props.onError?.(error, errorInfo);
  }

  private handleReset = () => {
    this.props.onReset?.();
    this.setState((previous) => ({ hasError: false, error: null, showDetails: false, retryCount: previous.retryCount + 1 }));
  };

  private handleReload = () => {
    window.location.reload();
  };

  private toggleDetails = () => {
    this.setState((previous) => ({ showDetails: !previous.showDetails }));
  };

  public render() {
    if (this.state.hasError && this.state.error) {
      if (this.props.fallback) {
        if (typeof this.props.fallback === "function") {
          return this.props.fallback(this.state.error, this.handleReset);
        }
        return this.props.fallback;
      }

      return (
        <Card className="mx-auto my-6 max-w-lg border-3 border-ink bg-flamingo-pale shadow-brutal">
          <CardContent className="space-y-4 p-6">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-3 border-ink bg-flamingo shadow-brutal-sm">
                <AlertTriangle className="h-6 w-6 text-ink" />
              </div>
              <div>
                <h2 className="font-display text-lg uppercase tracking-tight text-ink">
                  Something went wrong
                </h2>
                <p className="text-xs text-ink/70">
                  An unexpected error occurred while rendering this component.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <Button type="button" variant="outline" onClick={this.toggleDetails}
                aria-expanded={this.state.showDetails} aria-controls="mergepay-error-details">
                <ChevronDown className="mr-1 h-4 w-4" aria-hidden="true" />
                {this.state.showDetails ? "Hide error details" : "Show error details"}
              </Button>
              {this.state.showDetails && (
                <div id="mergepay-error-details" role="status"
                  className="max-h-40 overflow-auto break-words rounded-xl border-2 border-ink bg-white p-3 font-mono text-xs text-ink/80">
                  {process.env.NODE_ENV === "production"
                    ? "An unexpected rendering error occurred. Reload the page if retrying does not help."
                    : `${this.state.error.name}: ${this.state.error.message}`}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <a
                href={this.props.dashboardHref ?? DEFAULT_DASHBOARD_HREF}
                className={buttonClassName("outline", "md")}
                aria-label="Return to dashboard"
              >
                <LayoutDashboard className="h-4 w-4 mr-1" />
                Return to Dashboard
              </a>
              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={this.handleReload} variant="outline">
                  <RefreshCw className="h-4 w-4 mr-1" />
                  Reload page
                </Button>
                <Button onClick={this.handleReset} variant="primary" disabled={this.state.retryCount >= 2}>
                  <RotateCcw className="h-4 w-4 mr-1" />
                  {this.state.retryCount >= 2 ? "Reload to recover" : "Try Again"}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      );
    }

    return this.props.children;
  }
}
