// One request key per user intent (6.3, and "Why only ok is final", 4.2): a key is made the first time an intent
// is sent and kept until the database answers ok. A refusal leaves nothing behind, so the same key may go again
// (with a changed payload if need be). When the outcome is unknown (every resend failed) the payload is FROZEN with
// its key: the only thing the screen may send is that same request again, or ask the database what became of it
// (JawabanAksi). A changed payload under a key that may already have been used would be KUNCI_SUDAH_DIPAKAI, or
// worse, a second write; the stock-count screens never let that happen.
import type { Aksi, Jawaban } from "@pos/kontrak";
import { useCallback, useRef, useState } from "react";
import { kunciBaru } from "../data/kirim.ts";
import { useApp } from "../konteks.tsx";
import { useKirim } from "./kirim.ts";

type M = Record<string, unknown>;

interface Niat {
  kunci: string;
  muatan: M;
  /** every resend failed: the request may or may not have arrived */
  tidakPasti: boolean;
}

export type HasilTulis<T> =
  | { jenis: "ok"; jawaban: Jawaban<T> }
  /** ok:false: the database refused; nothing was written; the key is kept for the same intent */
  | { jenis: "tolak"; jawaban: Jawaban<T> }
  /** the outcome is unknown: the request and its key are kept, "Kirim ulang" sends the same ones */
  | { jenis: "periksa" }
  | { jenis: "masuk_ulang" }
  /** another request of this screen is still on its way */
  | { jenis: "sibuk" };

export interface PenulisNiat {
  /** a request is on its way */
  sibuk: boolean;
  /** the intent's outcome is unknown (its form must stay as it was sent) */
  tidakPasti: (nama: string) => boolean;
  /** the kept request of an intent, if any */
  tertahan: (nama: string) => { kunci: string; muatan: M } | null;
  /** the request to send for an intent: its key is made now, or the kept one is used; a frozen intent returns its kept payload */
  ambil: (nama: string, muatan: M) => { kunci: string; muatan: M };
  /** mark the outcome of the intent's last request as unknown (true) or known (false) */
  tandai: (nama: string, tidakPasti: boolean) => void;
  /** run one request at a time on this screen: a second one while the first is on its way answers "sibuk" */
  jaga: <T>(f: () => Promise<T>) => Promise<T | "sibuk">;
  /** send an action for an intent (6.3: the same key resent after 1 s, 2 s, 4 s when the outcome is unknown) */
  tulis: <T = M>(nama: string, aksi: Aksi, muatan: M) => Promise<HasilTulis<T>>;
  /** send the kept request again (same key, same payload) */
  ulang: <T = M>(nama: string, aksi: Aksi) => Promise<HasilTulis<T>>;
  /** ask the database what became of an intent's request: its stored ok answer, or null when it did not arrive (an older refusal under the same key is not an arrival) */
  periksa: (nama: string) => Promise<Jawaban | null>;
  /** the intent is finished (its answer was applied): its key is dropped */
  selesai: (nama: string) => void;
}

/** The request keys of one screen, by intent name. `toko` is the store the requests are made in. */
export function useNiat(toko: string): PenulisNiat {
  const { adapter } = useApp();
  const kirim = useKirim();
  const peta = useRef(new Map<string, Niat>());
  const terbang = useRef(false);
  const [sibuk, setSibuk] = useState(false);
  const [, ubah] = useState(0);
  const segarkan = useCallback(() => ubah((x) => x + 1), []);

  const jaga = useCallback(async <T,>(f: () => Promise<T>): Promise<T | "sibuk"> => {
    if (terbang.current) return "sibuk";
    terbang.current = true;
    setSibuk(true);
    try {
      return await f();
    } finally {
      terbang.current = false;
      setSibuk(false);
      segarkan();
    }
  }, [segarkan]);

  const ambil = useCallback((nama: string, muatan: M) => {
    const ada = peta.current.get(nama);
    // a frozen intent sends what it sent before, whatever the form says now
    const n: Niat = ada?.tidakPasti ? ada : { kunci: ada?.kunci ?? kunciBaru(), muatan, tidakPasti: false };
    peta.current.set(nama, n);
    return { kunci: n.kunci, muatan: n.muatan };
  }, []);

  const tandai = useCallback((nama: string, tidakPasti: boolean) => {
    const n = peta.current.get(nama);
    if (n) n.tidakPasti = tidakPasti;
    segarkan();
  }, [segarkan]);

  const kirimNiat = useCallback(async <T,>(nama: string, aksi: Aksi): Promise<HasilTulis<T>> => {
    const n = peta.current.get(nama);
    if (!n) return { jenis: "sibuk" };
    const h = await jaga(() => kirim<T>(aksi, toko, n.kunci, n.muatan));
    if (h === "sibuk") return { jenis: "sibuk" };
    if (h.jenis === "jawaban") {
      n.tidakPasti = false;
      // 6.3 rule 4: an `ulangan` answer is the original one and counts as ok
      return h.jawaban.ok ? { jenis: "ok", jawaban: h.jawaban } : { jenis: "tolak", jawaban: h.jawaban };
    }
    if (h.jenis === "periksa") {
      n.tidakPasti = true;
      return { jenis: "periksa" };
    }
    return { jenis: "masuk_ulang" };
  }, [jaga, kirim, toko]);

  const tulis = useCallback(async <T,>(nama: string, aksi: Aksi, muatan: M): Promise<HasilTulis<T>> => {
    ambil(nama, muatan);
    return kirimNiat<T>(nama, aksi);
  }, [ambil, kirimNiat]);

  const periksa = useCallback(async (nama: string): Promise<Jawaban | null> => {
    const n = peta.current.get(nama);
    if (!n) return null;
    const slip = await adapter.jawabanAksi(toko, n.kunci);
    // only an ok answer proves the request arrived: the key is kept after a refusal, so the history may hold the
    // refusal of an older payload (Kasir.tsx: periksaNota)
    return slip.map((x) => x.jawaban as Jawaban | null).find((x) => x && typeof x === "object" && x.ok === true) ?? null;
  }, [adapter, toko]);

  const selesai = useCallback((nama: string) => {
    peta.current.delete(nama);
    segarkan();
  }, [segarkan]);

  return {
    sibuk,
    tidakPasti: (nama) => peta.current.get(nama)?.tidakPasti === true,
    tertahan: (nama) => {
      const n = peta.current.get(nama);
      return n ? { kunci: n.kunci, muatan: n.muatan } : null;
    },
    ambil, tandai, jaga, tulis, ulang: kirimNiat, periksa, selesai,
  };
}
