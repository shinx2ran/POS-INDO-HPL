// Sets data-gerak on the routed content wrapper when the pathname changes, and restarts its CSS enter animation.
// Only an attribute on one existing element: no React key, so no page is remounted and nothing waits for the animation.
import { useLayoutEffect, useRef, type RefObject } from "react";
import { useLocation, useNavigationType } from "react-router";
import { gerakAntara, gerakRiwayat } from "./gerak.ts";

function kurangiGerak(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
}

/** The browser history position React Router keeps in history.state (BrowserRouter only; undefined elsewhere). */
function idxRiwayat(): number | undefined {
  const idx = (typeof window !== "undefined" ? (window.history.state as { idx?: unknown } | null) : null)?.idx;
  return typeof idx === "number" ? idx : undefined;
}

/** Longer than the longest enter animation (app.css: 240 ms). */
const BATAS_MS = 400;

export function useGerak(target: RefObject<HTMLElement | null>): void {
  const { pathname } = useLocation();
  const jenisNavigasi = useNavigationType();
  const sebelum = useRef<{ path: string; idx: number | undefined }>({ path: pathname, idx: idxRiwayat() });

  useLayoutEffect(() => {
    const prev = sebelum.current;
    const idx = idxRiwayat();
    sebelum.current = { path: pathname, idx };
    const el = target.current;
    if (!el || pathname === prev.path) return;
    let gerak = gerakAntara(prev.path, pathname);
    if (jenisNavigasi === "POP" && idx !== undefined && prev.idx !== undefined && idx !== prev.idx) {
      gerak = gerakRiwayat(prev.path, pathname, idx < prev.idx ? "mundur" : "maju");
    }
    el.removeAttribute("data-gerak");
    // with a dialog already open inside the content the page stays still (the CSS would hold the animation back and
    // play it when the dialog closes, in the middle of the cashier's work)
    if (gerak === "none" || kurangiGerak() || el.querySelector('[role="dialog"]')) return;
    void el.offsetWidth; // restart the animation when the same kind plays twice in a row
    el.setAttribute("data-gerak", gerak);
    // a hidden tab fires no animation event: the attribute never outlives its animation by much
    const t = setTimeout(() => el.removeAttribute("data-gerak"), BATAS_MS);
    return () => clearTimeout(t);
  }, [pathname, jenisNavigasi, target]);

  // the animation only enters; once it ends the wrapper carries no transform (and no clipping) any more
  useLayoutEffect(() => {
    const el = target.current;
    if (!el) return;
    const selesai = (e: AnimationEvent) => {
      if (e.target === el) el.removeAttribute("data-gerak");
    };
    el.addEventListener("animationend", selesai);
    el.addEventListener("animationcancel", selesai);
    return () => {
      el.removeEventListener("animationend", selesai);
      el.removeEventListener("animationcancel", selesai);
    };
  }, [target]);
}
