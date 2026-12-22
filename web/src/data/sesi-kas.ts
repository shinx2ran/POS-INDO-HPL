// [rev 3.25] (decision 296) "Sesi kas" (owner only, display only): the mapping of the reads SesiKasTutup and MutasiSesiKas and the
// pure figures the screen shows (the label of a drawer row, the shortage/surplus wording, the totals line, the check line).
// Kept apart from the Firebase adapter so the mapping is tested. Money is whole rupiah; Int64 columns arrive as strings or numbers.
import type { MutasiSesiKasBaris, SesiKasTutup } from "./jenis.ts";
import { JENIS_MASUK_PEMILIK, LABEL_JENIS_KEUANGAN } from "./keuangan.ts";
import { labelPindahLaci } from "./kas-kantor.ts";

type R = Record<string, unknown>;

const uang = (v: unknown): number => (v === null || v === undefined || v === "" ? 0 : Number(v));
const uangN = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));
const teksN = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));

export function keSesiKasTutup(r: R): SesiKasTutup {
  return {
    sesiKasId: String(r.sesiKasId), tanggal: String(r.tanggal), dibukaOleh: String(r.dibukaOleh ?? ""), dibukaPada: String(r.dibukaPada ?? ""),
    modalAwal: uang(r.modalAwal), uangSeharusnya: uang(r.uangSeharusnya), penjualanTunai: uang(r.penjualanTunai), pelunasan: uang(r.pelunasan),
    kasMasuk: uang(r.kasMasuk), kasKeluar: uang(r.kasKeluar), setorBank: uang(r.setorBank), pindah: uang(r.pindah), ditutupPada: teksN(r.ditutupPada),
    ditutupOleh: teksN(r.ditutupOleh), uangDihitung: uangN(r.uangDihitung), selisih: uangN(r.selisih), catatanTutup: teksN(r.catatanTutup),
    // an older answer without the field is a counted session
    tutupOtomatis: r.tutupOtomatis === true,
  };
}

export function keMutasiSesiKas(r: R): MutasiSesiKasBaris {
  const nota = (r.nota ?? null) as R | null;
  return {
    id: String(r.id), jenis: String(r.jenis), jumlah: uang(r.jumlah), catatan: teksN(r.catatan), waktu: String(r.waktu),
    dibuatOleh: String(r.dibuatOleh ?? ""), notaId: nota ? teksN(nota.id) : null, notaNomor: nota ? teksN(nota.nomor) : null,
  };
}

/** The label of a drawer row's kind (Kas harian and Sesi kas show the same words). [rev 3.49] A transfer with the office cash ('pindah')
 *  is named by its direction, so `jumlah` (signed as stored) is needed for it: "Pindah ke kas kantor" (minus), "Pindah dari kas kantor" (plus).
 *  A plus 'komisi_dibayar' row is a cancelled commission payment coming back. */
export const labelJenisKas = (jenis: string, jumlah = 0): string =>
  jenis === "komisi_dibayar" && jumlah > 0 ? "Pembatalan komisi" : jenis === "bayar_supplier" ? "Bayar supplier" : jenis === "pindah" ? labelPindahLaci(jumlah) : LABEL_JENIS_KEUANGAN[jenis] ?? jenis.replaceAll("_", " ");

/** The quick filter of "Mutasi laci": each kind of drawer row belongs to one group (display only; the figures come from the read). */
export type KelompokKas = "penjualan" | "pelunasan" | "masuk" | "keluar" | "setor" | "pindah";
/**
 * [rev 3.45] (decision 325) Money in: kas_masuk_lain and the owner kinds setoran_modal, terima_pinjaman and jual_aset; money out is every other
 * kind (bayar_pinjaman, beli_aset and setor_pajak among them), as the view VSesiKas sums them into kas_masuk and kas_keluar.
 * [rev 3.49] (decision 340) A transfer with the office cash is its own group, as VSesiKas.pindah: neither money in nor money out (a plus
 * transfer is never "Keluar").
 */
export const kelompokJenisKas = (jenis: string): KelompokKas =>
  jenis === "penjualan" ? "penjualan" : jenis.startsWith("pelunasan") ? "pelunasan" : jenis === "kas_masuk_lain" || JENIS_MASUK_PEMILIK.includes(jenis) ? "masuk"
    : jenis === "setor_bank" ? "setor" : jenis === "pindah" ? "pindah" : "keluar";

export type KeadaanSelisih = "pas" | "kurang" | "lebih" | "tidak_ada";

/** The wording of a difference (counted minus expected): 0 plain, a shortage and a surplus each with words, never colour alone. */
export function selisihTampil(selisih: number | null, format: (n: number) => string): { jenis: KeadaanSelisih; teks: string } {
  if (selisih === null) return { jenis: "tidak_ada", teks: "-" };
  if (selisih === 0) return { jenis: "pas", teks: format(0) };
  return selisih < 0 ? { jenis: "kurang", teks: `Kurang ${format(-selisih)}` } : { jenis: "lebih", teks: `Lebih ${format(selisih)}` };
}

/** The totals line: number of sessions, the shortages added up and the surpluses added up, kept apart (never netted). */
export function jumlahSesi(baris: readonly SesiKasTutup[]): { sesi: number; kurang: number; lebih: number } {
  let kurang = 0;
  let lebih = 0;
  for (const b of baris) {
    // [rev 3.38] a session closed automatically was not counted: it has no difference to add up
    if (b.tutupOtomatis || b.selisih === null) continue;
    if (b.selisih < 0) kurang += -b.selisih;
    else if (b.selisih > 0) lebih += b.selisih;
  }
  return { sesi: baris.length, kurang, lebih };
}

/** The check of the detail: float + the sum of the drawer rows read, against the stored expected amount. */
export function periksaSesi(modalAwal: number, uangSeharusnya: number, baris: readonly MutasiSesiKasBaris[]): { dihitung: number; cocok: boolean; beda: number } {
  const dihitung = modalAwal + baris.reduce((a, b) => a + b.jumlah, 0);
  return { dihitung, cocok: dihitung === uangSeharusnya, beda: dihitung - uangSeharusnya };
}
