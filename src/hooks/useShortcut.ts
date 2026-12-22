import { useEffect, useRef } from "react";
import { type ShortcutId, registerShortcutHandler } from "@/lib/keyboardShortcuts";

/**
 * Attach `handler` to the global shortcut `id` while the calling component is
 * mounted.
 *
 * The registration is made once per `id` and always calls the latest
 * `handler`, so callers can pass an inline function. Re-registering on every
 * render would also reorder the registry, which is "most recent wins", and
 * let a re-rendering layout steal a shortcut from the page inside it.
 */
export function useShortcut(id: ShortcutId, handler: () => void): void {
  const handlerRef = useRef(handler);
  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);

  useEffect(() => {
    return registerShortcutHandler(id, () => handlerRef.current());
  }, [id]);
}
