"use client";

import * as React from "react";
import { useRef, useId } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { useDialogFocus } from "./useDialogFocus";

export interface DialogProps {
  id?: string;
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
  /** When false, backdrop clicks, Escape and the close button are disabled. */
  dismissible?: boolean;
}

export interface DialogTriggerProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  open: boolean;
  dialogId?: string;
  "aria-label"?: string;
}

/**
 * Accessible trigger button for neobrutalist dialogs (#1003).
 * Exposes `aria-haspopup="dialog"`, `aria-expanded`, and optional `aria-controls`.
 */
export const DialogTrigger = React.forwardRef<HTMLButtonElement, DialogTriggerProps>(
  function DialogTrigger({ open, dialogId, type = "button", ...props }, ref) {
    return (
      <button
        ref={ref}
        type={type}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={dialogId}
        {...props}
      />
    );
  }
);

export interface DialogProps {
  id?: string;
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
  dismissible?: boolean;
}

export function Dialog({
  id,
  open,
  onClose,
  title,
  description,
  children,
  className,
  dismissible = true,
}: DialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const generatedTitleId = useId();
  const titleId = title ? generatedTitleId : undefined;
  const descriptionId = useId();

  useDialogFocus({ open, onClose, panelRef: dialogRef, contentRef, dismissible });

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-surface/60 backdrop-blur-sm transition-opacity"
        onClick={dismissible ? onClose : undefined}
        aria-hidden="true"
      />

      {/* Dialog Window */}
      <div
        id={id}
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={cn(
          "relative z-10 flex flex-col w-full max-w-[calc(100vw-2rem)] sm:max-w-lg rounded-2xl border-3 border-ink bg-paper p-4 sm:p-6 shadow-brutal outline-none max-h-[85vh] sm:max-h-[90vh]",
          className
        )}
      >
        {title ? (
          <div className="shrink-0 flex items-center justify-between pb-4 border-b-2 border-ink">
            <h2 id={titleId} className="font-display text-lg uppercase tracking-wider">
              {title}
            </h2>
            {dismissible && (
              <Button
                variant="ghost"
                size="sm"
                onClick={onClose}
                aria-label={`Close ${title}`}
                className="h-8 w-8 p-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2"
              >
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
        ) : (
          dismissible && (
            <div className="absolute top-3 right-3">
              <Button
                variant="ghost"
                size="sm"
                onClick={onClose}
                aria-label="Close modal"
                className="h-8 w-8 p-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          )
        )}

        {description && (
          <p id={descriptionId} className="shrink-0 pt-2 text-sm text-ink/70">
            {description}
          </p>
        )}

        {/* `contentRef` is what the focus rules read; the matching attribute
            stays as a stable hook for styling and tests. */}
        <div className="flex-1 overflow-y-auto pt-4" data-dialog-content ref={contentRef}>
          {children}
        </div>
      </div>
    </div>
  );
}

export function DialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex flex-col space-y-1.5 text-left", className)} {...props} />;
}

export function DialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)} {...props} />
  );
}

export function DialogTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h2 className={cn("text-lg font-bold leading-none tracking-tight", className)} {...props} />;
}

export function DialogDescription({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn("text-sm text-muted-foreground", className)} {...props} />;
}
