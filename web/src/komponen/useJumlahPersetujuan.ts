// The approval requests waiting (7.4), counted over every store where the user may decide (pemilik, kasir_senior), for the menu's
// Persetujuan entry and the tab title. A side read of the frame: a failed one is silent (no message, the connection state is not
// touched) and that store keeps its last known number.
// [rev 3.56] The owner's number includes the purchase orders waiting for the owner, which the Persetujuan page lists too. The numbers per
// store are kept beside the sum (useJumlahPerToko), so that page can say in which other store requests are waiting. The purchase orders are
// read apart from the requests: when only one of the two reads fails, the other is counted and the failed one keeps its last known number.
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import type { Adapter } from "../data/adapter.ts";
import type { Keanggotaan, Saya } from "../data/jenis.ts";
import { useApp } from "../konteks.tsx";

const JEDA_BACA = 30_000;

const uraikan = (wewenang: string) => (wewenang ? wewenang.split(",").map((x) => x.split(" ") as [string, string]) : []);
/** The stores where the user decides. */
const tokoPutus = (saya: Saya | null): Keanggotaan[] => (saya?.keanggotaan ?? []).filter((k) => k.toko.aktif && (k.peran === "pemilik" || k.peran === "kasir_senior"));

/** [rev 3.56] What was counted for a store: its requests, and for its owner the waiting purchase orders. */
const kunciPo = (uid: string, toko: string) => `${uid} ${toko} po`;
const jumlahToko = (angka: Readonly<Record<string, number>>, uid: string, toko: string, peran: string): number =>
  (angka[`${uid} ${toko}`] ?? 0) + (peran === "pemilik" ? angka[kunciPo(uid, toko)] ?? 0 : 0);

/** What the frame counted, for the frame and the page. `isi`: by user and store, so what was counted for another user of this tab is never added. */
class Hitungan {
  isi: Readonly<Record<string, number>> = {};
  private pendengar = new Set<() => void>();
  /** the frame's read, while the frame is on the screen */
  baca: (() => void) | null = null;
  dengar = (f: () => void) => { this.pendengar.add(f); return () => { this.pendengar.delete(f); }; };
  kini = () => this.isi;
  atur(isi: Readonly<Record<string, number>>): void {
    this.isi = isi;
    for (const f of [...this.pendengar]) f();
  }
}
const perAdapter = new WeakMap<Adapter, Hitungan>();
function hitunganUntuk(adapter: Adapter): Hitungan {
  let h = perAdapter.get(adapter);
  if (!h) perAdapter.set(adapter, (h = new Hitungan()));
  return h;
}

/** [rev 3.56] The numbers the frame counted, per store where the user decides, and a request to count again now (after a decision). */
export function useJumlahPerToko(): { perToko: { toko: Keanggotaan["toko"]; jumlah: number }[]; hitungUlang: () => void } {
  const { adapter, saya } = useApp();
  const h = hitunganUntuk(adapter);
  const angka = useSyncExternalStore(h.dengar, h.kini);
  const perToko = useMemo(() => tokoPutus(saya).map((k) => ({ toko: k.toko, jumlah: jumlahToko(angka, saya!.uid, k.toko.id, k.peran) })), [saya, angka]);
  return { perToko, hitungUlang: useCallback(() => h.baca?.(), [h]) };
}

/** The sum of every store. Used once, by the frame: this is what reads. */
export function useJumlahPersetujuan(): number {
  const { adapter, saya } = useApp();
  const uid = saya?.uid ?? "";
  const h = hitunganUntuk(adapter);
  const angka = useSyncExternalStore(h.dengar, h.kini);
  // "toko peran" per store where the user decides; a string, so a fresh SiapaSaya with the same stores does not restart the reads
  const wewenang = tokoPutus(saya).map((k) => `${k.toko.id} ${k.peran}`).join(",");
  useEffect(() => () => h.atur({}), [h]);   // signed out: nothing is kept
  useEffect(() => {
    if (!wewenang) return;
    const daftar = uraikan(wewenang);
    let hidup = true;
    let urut = 0;
    const dipakai: Record<string, number> = {};   // the newest round applied per store and read: a slower, older answer is dropped
    const muat = () => {
      if (document.visibilityState !== "visible") return;
      const ini = ++urut;
      const hitung = (kunci: string, baca: Promise<unknown[][]>) => {
        baca.then((bagian) => {
          if (!hidup || ini < (dipakai[kunci] ?? 0)) return;
          dipakai[kunci] = ini;
          h.atur({ ...h.isi, [kunci]: bagian.reduce((n, x) => n + x.length, 0) });
        }).catch(() => {});
      };
      for (const [toko, peran] of daftar) {
        // the same reads as the Persetujuan page: the second and the purchase orders are the owner's alone
        hitung(`${uid} ${toko}`, Promise.all([adapter.persetujuanMenunggu(toko), ...(peran === "pemilik" ? [adapter.persetujuanMenungguPemilik(toko)] : [])]));
        if (peran === "pemilik") hitung(kunciPo(uid, toko), Promise.all([adapter.poMenunggu(toko)]));
      }
    };
    muat();
    h.baca = muat;
    const t = setInterval(muat, JEDA_BACA);
    document.addEventListener("visibilitychange", muat);
    return () => { hidup = false; if (h.baca === muat) h.baca = null; clearInterval(t); document.removeEventListener("visibilitychange", muat); };
  }, [adapter, h, uid, wewenang]);
  const jumlah = uraikan(wewenang).reduce((n, [toko, peran]) => n + jumlahToko(angka, uid, toko, peran), 0);
  useEffect(() => {
    if (!jumlah) return;
    const asli = document.title;
    document.title = `(${jumlah}) ${asli}`;
    return () => { document.title = asli; };
  }, [jumlah]);
  return jumlah;
}
