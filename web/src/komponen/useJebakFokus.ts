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

const MODAL = '[role="dialog"][aria-modal="true"]';
/** The marker of what a dialog made inert, with the dialog's own token: only that is undone, and only if it is still there. */
const TANDA = "data-inert-oleh-dialog";
let nomorToken = 0;

/**
 * While the dialog `ref` is mounted, everything else on the page is `inert` (every sibling of the dialog and of each of its ancestors, up to
 * the page), so nothing behind it can be reached by Tab, click or a screen reader. Never made inert: what was already inert, another modal dialog
 * (the screen lock, an approval, a sign-in) or what holds one, and the side menu `#menu-samping` (the owner can always leave the page). At the
 * end only what this dialog marked is put back. Not exact when React itself sets `inert` on an element this dialog marked in the meantime: the
 * element is then freed with the dialog's marker.
 * [rev 3.54] A dialog that is hidden with its page (Kasir stays mounted under `hidden` while another page is on show) covers nothing, so what
 * it marked is let go; it is marked again when the page comes back.
 */
export function useBelakangInert(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const token = String(++nomorToken);
    let diubah: Element[] = [];
    const tandai = () => {
      for (let n: Element = el; n.parentElement && n.parentElement !== document.documentElement; n = n.parentElement) {
        for (const s of n.parentElement.children) {
          if (s === n || s.tagName === "SCRIPT" || s.hasAttribute("inert")) continue;
          if (s.matches(MODAL) || s.querySelector(MODAL) || s.matches("#menu-samping") || s.querySelector("#menu-samping")) continue;
          s.setAttribute("inert", "");
          s.setAttribute(TANDA, token);
          diubah.push(s);
        }
      }
    };
    const lepas = () => {
      for (const s of diubah) {
        if (s.getAttribute(TANDA) !== token) continue;
        s.removeAttribute("inert");
        s.removeAttribute(TANDA);
      }
      diubah = [];
    };
    let tampak = false;
    const cocokkan = () => {
      const kini = el.closest("[hidden]") === null;
      if (kini === tampak) return;
      tampak = kini;
      if (kini) tandai(); else lepas();
    };
    cocokkan();
    const pengamat = new MutationObserver(cocokkan);
    for (let n: Element | null = el; n; n = n.parentElement) pengamat.observe(n, { attributes: true, attributeFilter: ["hidden"] });
    return () => { pengamat.disconnect(); lepas(); };
  }, [ref]);
}
