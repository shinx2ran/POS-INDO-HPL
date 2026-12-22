// The frame of the dialogs of "Proyek" and "Tukang": the page behind is inert, Tab stays inside, Escape closes (this dialog only, and also when
// the focus has fallen on the page: a pressed button that disappears, a field that is switched off).
import { useEffect, useRef } from "react";
import { jebakTab, useBelakangInert } from "./useJebakFokus.ts";

export function Bingkai({ judul, tutup, children }: { judul: string; tutup: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useBelakangInert(ref);
  // a dialog without a field that takes the focus takes it itself, so Escape and Tab work from the start; so it does when what had the focus is gone
  useEffect(() => { if (!ref.current?.contains(document.activeElement)) ref.current?.focus(); }, []);
  useEffect(() => { if (document.activeElement === null || document.activeElement === document.body) ref.current?.focus(); });
  const tutupKini = useRef(tutup);
  tutupKini.current = tutup;
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing || e.defaultPrevented || e.target !== document.body) return;
      const el = ref.current;
      // not under another page, and not while another dialog (the screen lock) lies above
      if (!el || el.closest("[hidden]") || [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].some((x) => x !== el && !x.contains(el))) return;
      e.preventDefault();
      e.stopPropagation();
      tutupKini.current();
    };
    document.addEventListener("keydown", f);
    return () => document.removeEventListener("keydown", f);
  }, []);
  return (
    <div ref={ref} role="dialog" aria-modal="true" aria-label={judul} tabIndex={-1} className="outline-none dialog-latar fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") { e.preventDefault(); e.nativeEvent.stopPropagation(); tutup(); return; }
        jebakTab(e);
      }}>
      <div className="dialog-panel max-h-full w-full max-w-md overflow-auto rounded bg-white p-4 shadow-xl">
        <h2 className="mb-2 text-lg font-bold">{judul}</h2>
        {children}
      </div>
    </div>
  );
}
