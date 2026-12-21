"use client";

import React, { useId, useRef } from "react";
import { X } from "lucide-react";
import { cn } from "../../lib/utils";
import { useModalAccessibility } from "../../hooks/use-modal-accessibility";

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
  dismissible?: boolean;
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  className,
  dismissible = true,
}: ModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useModalAccessibility({
    open,
    onClose,
    modalRef,
  });

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-surface/60 backdrop-blur-sm transition-opacity"
        onClick={dismissible ? onClose : undefined}
        aria-hidden="true"
      />
      <div
        ref={modalRef}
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
        <div className="shrink-0 flex items-center justify-between pb-4 border-b-2 border-ink">
          <h2 id={titleId} className="font-display text-lg uppercase tracking-wider">
            {title}
          </h2>
          {dismissible && (
            <button
              type="button"
              onClick={onClose}
              aria-label={`Close ${title}`}
              className="min-h-8 min-w-8 flex items-center justify-center rounded-lg p-1 hover:bg-ink/10 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-grape/40"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
        {description && (
          <p id={descriptionId} className="text-sm text-ink/70 mt-2">
            {description}
          </p>
        )}
        <div className="mt-4 overflow-y-auto flex-1 pr-1">
          {children}
        </div>
      </div>
    </div>
  );
}
