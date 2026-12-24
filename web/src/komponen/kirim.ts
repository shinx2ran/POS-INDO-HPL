// Screen-side wrapper of kirimAksi: marks the connection state ("Tidak ada koneksi") and, after a
// successful action that changes the catalogue (ubahKatalog, 8.5.2), refreshes the device copy at once.
import type { Aksi, DataBayarKomisi } from "@pos/kontrak";
import { useCallback } from "react";
import { GalatTransport } from "../data/adapter.ts";
import { type HasilKirim, jawabanLokal, kirimAksi, type OpsiKirim } from "../data/kirim.ts";
import { catatBayaran } from "../data/kabar-komisi.ts";
import { useApp } from "../konteks.tsx";
import { adaUangSalah, fokusUangSalah } from "./umum.tsx";

/** 8.5.2: the device's own actions after whose ok the copy is refreshed (only those the web sends). */
export const UBAH_KATALOG: ReadonlySet<string> = new Set(["simpan_nota", "simpan_keranjang", "simpan_nota_kertas", "koreksi_nota", "batalkan_nota", "sesuaikan_stok", "ubah_harga", "simpan_barang", "impor_barang",
  // [rev 3.8] a purchase, its Koreksi and its reversal move stock (the device copy's stokDasar)
  "simpan_pembelian", "koreksi_pembelian", "batalkan_pembelian",
  // [4.9] approving a stock count posts the differences as stock movements (an opening count posts none; the refresh is harmless)
  "setujui_opname"]);

/** Tests make the resend waits short. */
export const pengaturanKirim: { opsi: OpsiKirim } = { opsi: {} };

/**
 * [rev 3.56] The requests whose outcome is unknown (key -> payload as sent). Sending such a request again is not a new save: it repeats what
 * was sent, so a red money box elsewhere on the page must not refuse it. A local refusal would even be taken for the database's answer
 * (niat.ts: "wrote nothing"), the request would be unlocked and could be recorded twice. After a reload of the page the frozen intents of
 * niat.ts are still in this tab's sessionStorage: they are read once, before anything is sent.
 */
const takPasti = new Map<string, string>();
try {
  for (let i = 0; i < sessionStorage.length; i++) {
    const k = sessionStorage.key(i);
    if (!k?.startsWith("niat:")) continue;
    try {
      const x = JSON.parse(sessionStorage.getItem(k) ?? "null") as { kunci?: unknown; muatan?: unknown; selesai?: unknown } | null;
      if (x && !x.selesai && typeof x.kunci === "string" && x.muatan) takPasti.set(x.kunci, JSON.stringify(x.muatan));
    } catch { /* an unreadable entry is ignored */ }
  }
} catch { /* no storage: nothing was kept */ }
/** Kasir's own saves: it knows a local refusal and stays in doubt after it, and its red boxes belong to the very cart it sends. */
const AKSI_KASIR: ReadonlySet<string> = new Set(["simpan_nota", "simpan_keranjang", "koreksi_nota"]);

export function useKirim() {
  const { adapter, tandaiKoneksi, katalog } = useApp();
  return useCallback(
    // [rev 3.56] `tambahan`: what one caller adds to the options for this send only (the till's `lanjut`, data/kirim.ts rule 8)
    async <T = Record<string, unknown>>(aksi: Aksi, toko: string, kunci: string, muatan: Record<string, unknown>, tambahan?: Pick<OpsiKirim, "lanjut">): Promise<HasilKirim<T>> => {
      const sidik = JSON.stringify(muatan);
      // [rev 3.56] a money box on show holds text that is not an amount: the payload has its last accepted amount, not what is on the screen.
      // Nothing is sent. The focus goes to the box once the screen has unlocked its form again.
      if (adaUangSalah() && (AKSI_KASIR.has(aksi) || takPasti.get(kunci) !== sidik)) {
        setTimeout(fokusUangSalah, 0);
        return { jenis: "jawaban", jawaban: jawabanLokal<T>(aksi, kunci, "MUATAN_TIDAK_VALID", { kolom: "uang", lokal: true }) };
      }
      const h = await kirimAksi<T>(adapter, aksi, toko, kunci, muatan, tambahan ? { ...pengaturanKirim.opsi, ...tambahan } : pengaturanKirim.opsi);
      if (h.jenis !== "jawaban" || h.jawaban.kode === "KUNCI_SUDAH_DIPAKAI") takPasti.set(kunci, sidik);
      else takPasti.delete(kunci);
      tandaiKoneksi(h.jenis === "periksa");
      if (h.jenis === "jawaban" && h.jawaban.ok && UBAH_KATALOG.has(aksi)) {
        // a two-store cart moved stock in both stores: both copies are refreshed (the envelope store is one of them)
        const bagian = aksi === "simpan_keranjang" && Array.isArray(muatan.bagian) ? (muatan.bagian as { toko_id?: unknown }[]).map((b) => b.toko_id) : [];
        for (const t of new Set([toko, ...bagian.filter((x): x is string => typeof x === "string")])) void katalog.segarkan(t).catch(() => undefined);
      }
      // [rev 3.54] every commission payment goes through here, whichever screen sent it and whether or not that screen is still open
      if (h.jenis === "jawaban" && h.jawaban.ok && aksi === "bayar_komisi") {
        const b = (h.jawaban.data as Partial<DataBayarKomisi> | null)?.bayar_komisi;
        if (b) catatBayaran(b);
      }
      return h;
    },
    [adapter, tandaiKoneksi, katalog],
  );
}

/** Run a read; marks the connection state; returns null on failure with the message. */
export function useBaca() {
  const { tandaiKoneksi } = useApp();
  return useCallback(
    async <T,>(f: () => Promise<T>): Promise<{ ok: true; nilai: T } | { ok: false; pesan: string; masukUlang: boolean }> => {
      try {
        const nilai = await f();
        tandaiKoneksi(false);
        return { ok: true, nilai };
      } catch (e) {
        const g = e instanceof GalatTransport ? e : null;
        const ditolak = g?.status === 403 || /BUKAN_ANGGOTA|PERAN_TIDAK_BOLEH/.test(g?.message ?? "");
        if (!ditolak) tandaiKoneksi(true);
        const pesan = /PERAN_TIDAK_BOLEH/.test(g?.message ?? "") ? "Peran Anda tidak boleh membuka ini" : ditolak ? "Tidak boleh membuka data toko ini" : "Tidak ada koneksi";
        return { ok: false, pesan, masukUlang: g?.status === 401 };
      }
    },
    [tandaiKoneksi],
  );
}
