// The approval requests waiting (7.4), counted over every store where the user may decide (pemilik, kasir_senior), for the menu's
// Persetujuan entry and the tab title. A side read of the frame: a failed one is silent (no message, the connection state is not
// touched) and that store keeps its last known number.
import { useEffect, useState } from "react";
import { useApp } from "../konteks.tsx";

const JEDA_BACA = 30_000;

const uraikan = (wewenang: string) => (wewenang ? wewenang.split(",").map((x) => x.split(" ") as [string, string]) : []);

export function useJumlahPersetujuan(): number {
  const { adapter, saya } = useApp();
  const uid = saya?.uid ?? "";
  // "toko peran" per store where the user decides; a string, so a fresh SiapaSaya with the same stores does not restart the reads
  const wewenang = (saya?.keanggotaan ?? [])
    .filter((k) => k.toko.aktif && (k.peran === "pemilik" || k.peran === "kasir_senior"))
    .map((k) => `${k.toko.id} ${k.peran}`).join(",");
  /** by user and store, so what was counted for another user of this tab is never added */
  const [angka, setAngka] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!wewenang) return;
    const daftar = uraikan(wewenang);
    let hidup = true;
    let urut = 0;
    const dipakai: Record<string, number> = {};   // the newest round applied per store: a slower, older answer is dropped
    const muat = () => {
      if (document.visibilityState !== "visible") return;
      const ini = ++urut;
      for (const [toko, peran] of daftar) {
        // the same reads as the Persetujuan page: the second is the owner's alone
        Promise.all([adapter.persetujuanMenunggu(toko), peran === "pemilik" ? adapter.persetujuanMenungguPemilik(toko) : []])
          .then(([a, b]) => {
            if (!hidup || ini < (dipakai[toko] ?? 0)) return;
            dipakai[toko] = ini;
            setAngka((x) => ({ ...x, [`${uid} ${toko}`]: a.length + b.length }));
          })
          .catch(() => {});
      }
    };
    muat();
    const t = setInterval(muat, JEDA_BACA);
    document.addEventListener("visibilitychange", muat);
    return () => { hidup = false; clearInterval(t); document.removeEventListener("visibilitychange", muat); };
  }, [adapter, uid, wewenang]);
  const jumlah = uraikan(wewenang).reduce((n, [toko]) => n + (angka[`${uid} ${toko}`] ?? 0), 0);
  useEffect(() => {
    if (!jumlah) return;
    const asli = document.title;
    document.title = `(${jumlah}) ${asli}`;
    return () => { document.title = asli; };
  }, [jumlah]);
  return jumlah;
}
