"use client";

/**
 * Minimal accessible dialog primitive built on the native `<dialog>` element.
 *
 * `showModal()` provides `role="dialog"`, `aria-modal="true"` semantics, focus
 * containment, and Escape-key dismissal for free. The Escape-to-close behavior
 * is wired through the `cancel` event (fired when the user presses Escape
 * while the dialog is modal) and `onClose` is invoked for both programmatic
 * and user-initiated dismissal so trigger buttons regain focus via the
 * browser's built-in restore.
 */

import { useEffect, useId, useRef } from "react";
import {
  FOCUSABLE_SELECTOR,
  createFocusContainmentListener,
  dialogStack,
  nextFocusIndex,
  shouldCloseOnEscape,
} from "@/lib/dialog";
import { useBodyScrollLock } from "@/lib/useBodyScrollLock";

export interface AccessibleDialogProps {
  /** Whether the dialog is open. */
  isOpen: boolean;
  /** Called when the dialog is dismissed via Escape or the close affordance. */
  onClose: () => void;
  /** Accessible name for the dialog (rendered via the internal heading). */
  title?: string;
  /** Optional supporting text, wired to the dialog via `aria-describedby`. */
  description?: string;
  /** Disable Escape/backdrop dismissal, e.g. for destructive flows. */
  dismissible?: boolean;
  children: React.ReactNode;
  className?: string;
}

export function AccessibleDialog({
  isOpen,
  onClose,
  title,
  description,
  dismissible = true,
  children,
  className,
}: AccessibleDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const wasOpenRef = useRef(false);
  const stackId = useId();
  const titleId = useId();
  const descriptionId = useId();

  // `showModal()` makes the page inert but does not stop it scrolling behind
  // the backdrop; share the app's reference-counted lock so stacked overlays
  // release it only when the last one closes.
  useBodyScrollLock(isOpen);

  // Whatever had focus when the dialog opened, noted during render — before
  // `showModal()` moves focus inside.
  const openerRef = useRef<HTMLElement | null>(null);
  if (isOpen && !wasOpenRef.current && typeof document !== "undefined") {
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }

  // Register with the shared stack so only the topmost dialog reacts to Escape,
  // and hand focus back to the trigger when the dialog closes or unmounts.
  // Browsers restore focus after `close()`, but not when React removes the
  // element outright, so this does it explicitly for both paths.
  useEffect(() => {
    if (!isOpen) return;
    dialogStack.push(stackId);
    const opener = openerRef.current;
    return () => {
      dialogStack.remove(stackId);
      if (opener?.isConnected && typeof opener.focus === "function") opener.focus();
    };
  }, [isOpen, stackId]);

  // Keep the native element in sync with the React-driven open state.
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) {
      dialog.showModal();
      // #1024: don't rely on the browser's choice of initial focus. Prefer a
      // `data-autofocus` control, then the first focusable one, then the
      // dialog itself, matching the shared Dialog primitive.
      if (!dialog.contains(document.activeElement)) {
        const preferred = dialog.querySelector<HTMLElement>("[data-autofocus]");
        (preferred ?? focusableIn(dialog)[0] ?? dialog).focus();
      }
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  // #1024: `showModal()` makes the page inert, but Tab can still leave for
  // browser chrome and focus can be moved out programmatically. Pull any
  // focus that escapes back into the topmost open dialog.
  useEffect(() => {
    if (!isOpen) return;
    const listener = createFocusContainmentListener({
      getContainer: () => ref.current,
      getFocusable: () => (ref.current ? focusableIn(ref.current) : []),
      isActive: () => dialogStack.isTopmost(stackId),
    });
    document.addEventListener("focusin", listener);
    return () => document.removeEventListener("focusin", listener);
  }, [isOpen, stackId]);

  // Escape is routed through the shared `shouldCloseOnEscape` policy so stacked
  // dialogs only react when they are the topmost entry.
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const handleCancel = (event: Event) => {
      const allowed = shouldCloseOnEscape({
        key: "Escape",
        dismissible,
        isTopmost: dialogStack.isTopmost(stackId),
      });
      // Always prevent the native default so dismissal goes through React state.
      event.preventDefault();
      if (allowed) onClose();
    };
    dialog.addEventListener("cancel", handleCancel);
    return () => dialog.removeEventListener("cancel", handleCancel);
  }, [dismissible, onClose, stackId]);

  // Closing the element outside of React state (e.g. the native close button)
  // is surfaced so the parent can reset `isOpen`.
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const handleClose = () => {
      if (wasOpenRef.current) onClose();
    };
    dialog.addEventListener("close", handleClose);
    return () => dialog.removeEventListener("close", handleClose);
  }, [onClose, stackId]);

  useEffect(() => {
    wasOpenRef.current = isOpen;
  }, [isOpen]);

  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby={title ? titleId : undefined}
      aria-label={title ? undefined : "Dialog"}
      aria-describedby={description ? descriptionId : undefined}
      onKeyDown={(e) => {
        if (e.key === "Tab") {
          // Wrap Tab/Shift+Tab inside the dialog (#1024).
          const dialog = ref.current;
          if (!dialog || !dialogStack.isTopmost(stackId)) return;
          const items = focusableIn(dialog);
          const current = items.indexOf(document.activeElement as HTMLElement);
          const next = nextFocusIndex(items.length, current, e.shiftKey);
          if (items.length === 0) {
            e.preventDefault();
            dialog.focus();
          } else if (next !== null) {
            e.preventDefault();
            items[next].focus();
          }
          return;
        }
        if (e.key !== "Escape") return;
        // Always swallow the native default: otherwise the browser also fires
        // `cancel`, and `onClose` would run twice for one key press.
        e.preventDefault();
        if (
          shouldCloseOnEscape({
            key: e.key,
            dismissible,
            isTopmost: dialogStack.isTopmost(stackId),
            isComposing: e.nativeEvent.isComposing,
          })
        ) {
          e.stopPropagation();
          onClose();
        }
      }}
      onClick={(e) => {
        // Click on the backdrop (the dialog element itself outside the box)
        const dialog = ref.current;
        if (dialog && dismissible && dialogStack.isTopmost(stackId)) {
          const rect = dialog.getBoundingClientRect();
          if (
            e.clientX < rect.left ||
            e.clientX > rect.right ||
            e.clientY < rect.top ||
            e.clientY > rect.bottom
          ) {
            onClose();
          }
        }
      }}
      className={className ?? "flex flex-col w-full max-w-[calc(100vw-2rem)] sm:max-w-lg rounded-2xl border-3 border-ink bg-cream p-4 sm:p-6 shadow-brutal max-h-[85vh] sm:max-h-[90vh] overflow-y-auto"}
    >
      {title && (
        <h2 id={titleId} className="shrink-0 font-display text-lg uppercase tracking-tight">{title}</h2>
      )}
      {description && (
        <p id={descriptionId} className="shrink-0 pt-2 text-sm text-ink/70">{description}</p>
      )}
      <div className="flex-1 overflow-y-auto">
        {children}
      </div>
    </dialog>
  );
}

/** Visible, enabled focusable controls inside `root`, in DOM order. */
function focusableIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute("hidden") && el.getAttribute("aria-hidden") !== "true"
  );
}
