"use client";

import * as React from "react";
import { useEffect, useRef, useId } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./button";

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
  dismissible?: boolean;
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  className,
  dismissible = true,
}: DialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousActiveElementRef = useRef<HTMLElement | null>(null);

  const generatedTitleId = useId();
  const generatedDescriptionId = useId();
  const titleId = title ? generatedTitleId : undefined;
  const descriptionId = description ? generatedDescriptionId : undefined;

  useEffect(() => {
    if (!open) return;

    previousActiveElementRef.current = document.activeElement as HTMLElement;

    const dialogNode = dialogRef.current;
    if (dialogNode) {
      const focusableElements = dialogNode.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      const closeButton = dialogNode.querySelector<HTMLElement>('button[aria-label^="Close"]');
      const targetElement = (focusableElements.length > 0 && focusableElements[0] !== closeButton)
        ? focusableElements[0]
        : (focusableElements.length > 1 ? focusableElements[1] : (focusableElements[0] || dialogNode));
      targetElement.focus();
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && dismissible) {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key === "Tab" && dialogNode) {
        const focusableElements = dialogNode.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (focusableElements.length === 0) {
          event.preventDefault();
          return;
        }

        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (event.shiftKey) {
          if (document.activeElement === firstElement) {
            event.preventDefault();
            lastElement.focus();
          }
        } else {
          if (document.activeElement === lastElement) {
            event.preventDefault();
            firstElement.focus();
          }
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      if (previousActiveElementRef.current && typeof previousActiveElementRef.current.focus === "function") {
        previousActiveElementRef.current.focus();
      }
    };
  }, [open, onClose, dismissible]);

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
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        aria-label={!title ? "Dialog" : undefined}
        tabIndex={-1}
        className={cn(
          "relative z-10 flex flex-col w-full max-w-[calc(100vw-2rem)] sm:max-w-lg rounded-2xl border-3 border-ink bg-paper p-4 sm:p-6 shadow-brutal outline-none max-h-[85vh] sm:max-h-[90vh]",
          className,
        )}
      >
        {title && (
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
        )}

        {description && (
          <p id={descriptionId} className="shrink-0 pt-2 text-sm text-ink/70">
            {description}
          </p>
        )}

        <div className="flex-1 overflow-y-auto pt-4">
          {children}
        </div>
      </div>
    </div>
  );
}
