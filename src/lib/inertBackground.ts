const IGNORED_TAGS = new Set(["SCRIPT", "STYLE", "TEMPLATE", "LINK", "NOSCRIPT"]);

interface InertRecord {
  count: number;
  prevAriaHidden: string | null;
  prevInert: boolean;
}

const inertRecords = new WeakMap<HTMLElement, InertRecord>();

function shouldSkipSibling(el: HTMLElement): boolean {
  if (IGNORED_TAGS.has(el.tagName)) return true;
  if (el.hasAttribute("data-sonner-toaster")) return true;
  if (el.querySelector("[data-sonner-toaster]")) return true;
  if (el.getAttribute("role") === "dialog" || el.querySelector("[role='dialog']")) {
    return true;
  }
  return false;
}

/**
 * Mark sibling DOM subtrees outside `panel` as `inert` and `aria-hidden="true"`
 * while a modal dialog is active, using a per-element reference count so nested
 * dialogs restore the page cleanly only when the last modal closes.
 */
export function lockBackgroundInert(panel: HTMLElement | null): () => void {
  if (!panel || typeof document === "undefined" || !document.body) {
    return () => {};
  }

  const locked: HTMLElement[] = [];
  let current: HTMLElement | null = panel;

  while (current && current !== document.body) {
    const parent: HTMLElement | null = current.parentElement;
    if (!parent) break;

    for (const child of Array.from(parent.children)) {
      if (child === current || !(child instanceof HTMLElement)) continue;
      if (shouldSkipSibling(child)) continue;

      const existing = inertRecords.get(child);
      if (existing) {
        existing.count += 1;
      } else {
        inertRecords.set(child, {
          count: 1,
          prevAriaHidden: child.getAttribute("aria-hidden"),
          prevInert: child.hasAttribute("inert"),
        });
        child.setAttribute("aria-hidden", "true");
        child.setAttribute("inert", "");
      }
      locked.push(child);
    }

    current = parent;
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;

    for (const el of locked) {
      const record = inertRecords.get(el);
      if (!record) continue;
      record.count -= 1;
      if (record.count <= 0) {
        inertRecords.delete(el);
        if (record.prevAriaHidden === null) {
          el.removeAttribute("aria-hidden");
        } else {
          el.setAttribute("aria-hidden", record.prevAriaHidden);
        }
        if (!record.prevInert) {
          el.removeAttribute("inert");
        }
      }
    }
  };
}

