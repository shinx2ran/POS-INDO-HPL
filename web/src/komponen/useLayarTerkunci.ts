// Whether the screen lock is showing (KunciLayar): its stored state, or its dialog in the page. A screen that opens a form of its own by itself waits
// until this is false, so nothing is put in front of, or made inert beside, the lock.
import { useEffect, useState } from "react";
import { terkunciTersimpan } from "../data/kunciLayar.ts";
import { TEKS_TERKUNCI } from "./KunciLayar.tsx";

const ADA_DI_HALAMAN = (): boolean => document.querySelector(`[role="dialog"][aria-modal="true"][aria-label="${TEKS_TERKUNCI}"]`) !== null;

export function useLayarTerkunci(uid: string | null): boolean {
  const baca = () => (uid ? terkunciTersimpan(uid) : false) || ADA_DI_HALAMAN();
  const [terkunci, setTerkunci] = useState(baca);
  useEffect(() => {
    const periksa = () => setTerkunci(baca());
    periksa();
    const o = new MutationObserver(periksa);
    o.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("storage", periksa);
    return () => { o.disconnect(); window.removeEventListener("storage", periksa); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);
  return terkunci;
}
