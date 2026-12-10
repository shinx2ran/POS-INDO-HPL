// Keeps Tab and Shift+Tab inside a modal dialog: from the last control it goes to the first, and back. Used as the dialog's `onKeyDown`
// (the controls are looked up when the key is pressed). Returns true when it handled the key. The page behind a dialog is made `inert`
// by its owner, so the browser's own Tab order cannot reach it either.
import { type KeyboardEvent, type RefObject, useEffect } from "react";

const BISA_FOKUS = 'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])';

export function jebakTab(e: KeyboardEvent<HTMLElement>): boolean {
  if (e.key !== "Tab" || e.nativeEvent.isComposing) return false;
  const f = [...e.currentTarget.querySelectorAll<HTMLElement>(BISA_FOKUS)].filter((x) => !x.matches(":disabled") && !x.closest("[hidden]"));
  const awal = f[0];
  const akhir = f[f.length - 1];
  const di = document.activeElement;
  const dalam = di instanceof Node && e.currentTarget.contains(di);
  if (e.shiftKey && (di === awal || !dalam)) { e.preventDefault(); akhir?.focus(); return true; }
  if (!e.shiftKey && (di === akhir || !dalam)) { e.preventDefault(); awal?.focus(); return true; }
  return false;
}

/**
 * While the dialog `ref` is mounted, everything else on the page is `inert` (every sibling of the dialog and of each of its ancestors, up to
 * the page), so nothing behind it can be reached by Tab, click or a screen reader. What was already inert stays so; all is put back at the end.
 */
export function useBelakangInert(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const diubah: Element[] = [];
    for (let n: Element = el; n.parentElement && n.parentElement !== document.documentElement; n = n.parentElement) {
      for (const s of n.parentElement.children) {
        if (s === n || s.tagName === "SCRIPT" || s.hasAttribute("inert")) continue;
        s.setAttribute("inert", "");
        diubah.push(s);
      }
    }
    return () => { for (const s of diubah) s.removeAttribute("inert"); };
  }, [ref]);
}
