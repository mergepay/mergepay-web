"use client";

import React, { type ReactNode, type ErrorInfo } from "react";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";

interface Props {
  children: ReactNode;
  fallback?: ReactNode | ((error: Error, resetErrorBoundary: () => void) => ReactNode);
  onReset?: () => void;
  onError?: (error: Error, errorInfo: ErrorInfo) => void;
}

interface State {
  hasError: boolean;
  error: Error | null;
}
export function GroupErrorBoundary(props: { children: ReactNode; fallback?: any; onReset?: () => void; onError?: (error: Error, errorInfo: any) => void }) {
  return <ErrorBoundary {...props} />;
}
