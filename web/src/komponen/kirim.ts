// Screen-side wrapper of kirimAksi: marks the connection state ("Tidak ada koneksi") and, after a
// successful action that changes the catalogue (ubahKatalog, 8.5.2), refreshes the device copy at once.
import type { Aksi } from "@pos/kontrak";
import { useCallback } from "react";
import { GalatTransport } from "../data/adapter.ts";
import { type HasilKirim, kirimAksi, type OpsiKirim } from "../data/kirim.ts";
import { catatBayaran, mulaiBayar } from "../data/kabar-komisi.ts";
import { useApp } from "../konteks.tsx";

/** 8.5.2: the device's own actions after whose ok the copy is refreshed (only those the web sends). */
export const UBAH_KATALOG: ReadonlySet<string> = new Set(["simpan_nota", "simpan_keranjang", "simpan_nota_kertas", "koreksi_nota", "batalkan_nota", "sesuaikan_stok", "ubah_harga", "simpan_barang", "impor_barang",
  // [rev 3.8] a purchase, its Koreksi and its reversal move stock (the device copy's stokDasar)
  "simpan_pembelian", "koreksi_pembelian", "batalkan_pembelian",
  // [4.9] approving a stock count posts the differences as stock movements (an opening count posts none; the refresh is harmless)
  "setujui_opname"]);

/** Tests make the resend waits short. */
export const pengaturanKirim: { opsi: OpsiKirim } = { opsi: {} };

export function useKirim() {
  const { adapter, tandaiKoneksi, katalog } = useApp();
  return useCallback(
    async <T = Record<string, unknown>>(aksi: Aksi, toko: string, kunci: string, muatan: Record<string, unknown>): Promise<HasilKirim<T>> => {
      if (aksi === "bayar_komisi") mulaiBayar(kunci);
      const h = await kirimAksi<T>(adapter, aksi, toko, kunci, muatan, pengaturanKirim.opsi);
      tandaiKoneksi(h.jenis === "periksa");
      if (h.jenis === "jawaban" && h.jawaban.ok && UBAH_KATALOG.has(aksi)) {
        // a two-store cart moved stock in both stores: both copies are refreshed (the envelope store is one of them)
        const bagian = aksi === "simpan_keranjang" && Array.isArray(muatan.bagian) ? (muatan.bagian as { toko_id?: unknown }[]).map((b) => b.toko_id) : [];
        for (const t of new Set([toko, ...bagian.filter((x): x is string => typeof x === "string")])) void katalog.segarkan(t).catch(() => undefined);
      }
      // [rev 3.54] every commission payment goes through here, whichever screen sent it and whether or not that screen is still open
      if (h.jenis === "jawaban" && h.jawaban.ok && aksi === "bayar_komisi") {
        catatBayaran({ toko, penerimaId: String(muatan.penerima_id), notaId: typeof muatan.nota_id === "string" ? muatan.nota_id : null, kunci, ulangan: h.jawaban.ulangan });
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
