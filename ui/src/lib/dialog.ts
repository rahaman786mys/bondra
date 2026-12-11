import { useLayoutEffect, useRef } from "react";

function usable(node: HTMLElement): boolean {
  return node.isConnected && !node.closest("[inert]") && !node.matches(":disabled") &&
    node.getClientRects().length > 0 && getComputedStyle(node).visibility === "visible";
}

export function focusHeading(screen: Element | null = document.querySelector("main")) {
  if (document.querySelector('[aria-modal="true"]')) return;
  const heading = screen?.querySelector<HTMLElement>("h1");
  if (!heading || !usable(heading)) return;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
}

/**
 * Dialog behaviour shared by every modal: accessible name is provided by the
 * caller; this hook adds focus entry, a contained Tab cycle, Escape to close,
 * and focus restoration. If the opener disappeared (a coupon row re-rendered),
 * focus falls back to the screen heading instead of dropping to <body>.
 */
export function useDialog(onClose: () => void, dismissible = true) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef<(() => void) | null>(null);
  closeRef.current = dismissible ? onClose : null;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const previous = document.activeElement as HTMLElement | null;
    // All dialogs are portaled outside the app root, so the entire
    // background (including controls added while busy) can be inert.
    const background = document.getElementById("root");
    const wasInert = background?.inert ?? false;
    if (background) background.inert = true;

    const focusables = () =>
      Array.from(
        el.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, [tabindex]"),
      ).filter((node) => node.tabIndex >= 0 && usable(node));

    const first = focusables()[0];
    if (first) {
      first.focus();
    } else {
      el.tabIndex = -1;
      el.focus();
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeRef.current?.();
        return;
      }
      if (e.key !== "Tab") return;
      const nodes = focusables();
      if (nodes.length === 0) {
        e.preventDefault();
        return;
      }
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const active = document.activeElement;
      if (!nodes.some((node) => node === active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (background) background.inert = wasInert;
      queueMicrotask(() => {
        if (document.querySelector('[aria-modal="true"]')) return;
        const active = document.activeElement;
        if (active && active !== document.body && !el.contains(active)) return;
        if (previous && previous !== document.body && usable(previous)) previous.focus();
        else focusHeading();
      });
    };
  }, []);

  return ref;
}
