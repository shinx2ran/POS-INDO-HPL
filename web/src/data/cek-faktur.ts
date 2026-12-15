// [rev 3.48] (decisions 332-335) Display logic of "Cek faktur pajak" (8.4): the status labels, the month range, the rule for when the
// device asks for a Catatan (a convenience; the database refuses with ALASAN_WAJIB all the same), the payloads of the check and of
// recording / cancelling a faktur from this screen, and the paged read. Pure functions apart from the read; nothing here reads a clock.
import type { Adapter } from "./adapter.ts";
import type { BarisCekFaktur, FilterCekFaktur, JenisCekFaktur, StatusCekFaktur } from "./jenis-laporan.ts";
import type { FakturForm } from "./pembelian.ts";

export const LABEL_STATUS_CEK: Record<StatusCekFaktur, string> = {
  menunggu_faktur: "Menunggu faktur", belum_dicek: "Belum dicek", cocok: "Cocok", beda: "Beda",
};
export const PILIHAN_STATUS_CEK: readonly StatusCekFaktur[] = ["menunggu_faktur", "belum_dicek", "cocok", "beda"];
export const adalahStatusCek = (x: unknown): x is StatusCekFaktur => (PILIHAN_STATUS_CEK as readonly unknown[]).includes(x);

/** The two tabs: "Supplier" lists the purchases, "Ekspedisi" the freight bills. */
export const TAB_CEK: readonly { jenis: JenisCekFaktur; label: string }[] = [{ jenis: "pembelian", label: "Supplier" }, { jenis: "ongkir", label: "Ekspedisi" }];

/** The hint of a required Catatan (spec 8.4, exactly). */
export const PETUNJUK_CATATAN = "Isi catatan: faktur ini berbeda dengan invoice.";

/** "YYYY-MM" → the first and last day of that month (posting dates). Null for anything else. */
export function rentangBulan(bulan: string): { dari: string; sampai: string } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(bulan);
  if (!m) return null;
  const th = Number(m[1]);
  const bl = Number(m[2]);
  if (bl < 1 || bl > 12) return null;
  const akhir = new Date(Date.UTC(th, bl, 0)).getUTCDate();
  return { dari: `${m[1]}-${m[2]}-01`, sampai: `${m[1]}-${m[2]}-${String(akhir).padStart(2, "0")}` };
}

/** [rev 3.48] (decision 336) The URL value of the period "4 bulan terakhir" (parameter `periode`). */
export const PERIODE_EMPAT_BULAN = "4bulan";

/** [rev 3.48] (decision 336) "4 bulan terakhir" of a month "YYYY-MM" (this month, WIB): the first day of the month 3 months before it to the
 *  last day of that month (posting dates). Null for anything else. */
export function rentangEmpatBulan(bulan: string): { dari: string; sampai: string } | null {
  const r = rentangBulan(bulan);
  if (!r) return null;
  const th = Number(bulan.slice(0, 4));
  const bl = Number(bulan.slice(5, 7)) - 3;
  const awal = bl >= 1 ? { th, bl } : { th: th - 1, bl: bl + 12 };
  return { dari: `${String(awal.th).padStart(4, "0")}-${String(awal.bl).padStart(2, "0")}-01`, sampai: r.sampai };
}

/** Does the check need a Catatan? 'beda' always; 'cocok' while the database sees a difference on the row. */
export const catatanWajib = (r: Pick<BarisCekFaktur, "adaSelisih">, hasil: "cocok" | "beda"): boolean => hasil === "beda" || r.adaSelisih === true;

/** cek_faktur_masukan {versi, faktur_masukan_id, hasil, catatan} (4.6 [rev 3.48]). An empty Catatan is sent as null. */
export function muatanCek(fakturMasukanId: string, hasil: "cocok" | "beda", catatan: string): Record<string, unknown> {
  return { versi: 1, faktur_masukan_id: fakturMasukanId, hasil, catatan: catatan.trim() || null };
}

/** The document key of catat_faktur_masukan: a purchase's pembelian_id, a freight bill's pembagian_ongkir_id. */
const kunciDokumen = (r: Pick<BarisCekFaktur, "jenis" | "dokumenId">) =>
  r.jenis === "ongkir" ? { pembagian_ongkir_id: r.dokumenId } : { pembelian_id: r.dokumenId };

/** catat_faktur_masukan 'diterima' for the row's document (the same fields as the purchase detail sends; no NPWP key when none is typed). */
export function muatanFakturDiterima(r: Pick<BarisCekFaktur, "jenis" | "dokumenId">, f: FakturForm): Record<string, unknown> {
  return {
    versi: 1, ...kunciDokumen(r), jenis: "diterima", nomor_faktur: f.nomor.trim(), tanggal_faktur: f.tanggal, dpp: f.dpp, ppn: f.ppn,
    ...(f.npwp.trim() ? { npwp_penjual: f.npwp.trim() } : {}), alasan: null,
  };
}

/** catat_faktur_masukan 'dibatalkan' for the row's document, naming the faktur shown ([rev 3.48] decision 336: the database refuses
 *  FAKTUR_SUDAH_DIGANTI when it no longer stands, so a faktur replaced meanwhile is never cancelled unseen). */
export function muatanFakturBatal(r: Pick<BarisCekFaktur, "jenis" | "dokumenId" | "fakturMasukanId">, alasan: string): Record<string, unknown> {
  return { versi: 1, ...kunciDokumen(r), jenis: "dibatalkan", faktur_masukan_id: r.fakturMasukanId, alasan: alasan.trim() || null };
}

/** A page of the read, and at most this many pages. */
export const HALAMAN_CEK = 500;
export const HALAMAN_CEK_MAKS = 4;

/** Every row of the filter, page by page; `terpotong` when the last allowed page was full (more may exist). A row already seen on an
 *  earlier page (key jenis:dokumenId; the list shifted between two reads) is dropped, so no row shows twice. */
export async function bacaCekFaktur(adapter: Adapter, toko: string, f: FilterCekFaktur): Promise<{ baris: BarisCekFaktur[]; terpotong: boolean }> {
  const baris: BarisCekFaktur[] = [];
  const dilihat = new Set<string>();
  let lewati = 0;
  for (let i = 0; i < HALAMAN_CEK_MAKS; i++) {
    const h = await adapter.cekFaktur(toko, f, HALAMAN_CEK, lewati);
    lewati += h.length;
    for (const r of h) {
      const k = `${r.jenis}:${r.dokumenId}`;
      if (dilihat.has(k)) continue;
      dilihat.add(k);
      baris.push(r);
    }
    if (h.length < HALAMAN_CEK) return { baris, terpotong: false };
  }
  return { baris, terpotong: true };
}
