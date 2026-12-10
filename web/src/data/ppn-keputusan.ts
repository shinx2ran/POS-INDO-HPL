// The owner's input-PPN decision (putuskan_ppn_masukan, 4.6): the payload, the words and the pairing of what the reads return. The database
// decides everything (what may be decided, how much, what the cost becomes); nothing here works out an amount or a rule. Only the choice of
// WHICH button a row offers follows the row's own flag (the SQL: dibebankan needs a creditable flag, dikreditkan needs a non-creditable one).
import { PESAN_KODE } from "@pos/kontrak";
import type { BarisKeputusanPpn, BarisPerluKeputusan } from "./jenis-laporan.ts";
import { pesanJawaban } from "./kirim.ts";

type M = Record<string, unknown>;
export type JenisKeputusan = "dibebankan" | "dikreditkan" | "pembalikan";
/** A document of the two kinds a decision can be about. */
export interface DokumenPpn { jenisDokumen: "pembelian" | "ongkir"; dokumenId: string; nomor: string; supplierNama: string }

/** The longest `alasan` (kontrak: 1..200). */
export const ALASAN_MAKS = 200;

export const NAMA_DOKUMEN: Record<DokumenPpn["jenisDokumen"], string> = { pembelian: "Pembelian", ongkir: "Tagihan ongkir" };

/** The button and the title of each kind of decision (the spec names the kinds; these words are the screen's). */
export const TEKS_KEPUTUSAN: Record<JenisKeputusan, { tombol: string; judul: string }> = {
  dibebankan: { tombol: "Bebankan ke biaya", judul: "Bebankan PPN masukan ke biaya" },
  dikreditkan: { tombol: "Kreditkan", judul: "Kreditkan PPN masukan" },
  pembalikan: { tombol: "Batalkan keputusan", judul: "Batalkan keputusan PPN masukan" },
};

/** Which decision a document of the "perlu keputusan" list can be given: the SQL wants a creditable flag for dibebankan and a non-creditable one for dikreditkan. */
export const jenisUntuk = (r: Pick<BarisPerluKeputusan, "ppnDapatDikreditkan">): Exclude<JenisKeputusan, "pembalikan"> => (r.ppnDapatDikreditkan ? "dibebankan" : "dikreditkan");

/** What will happen, in words, before anything is sent (spec 4.6 steps 4-6: the cost row, the amount the database decides, nothing else moves). */
export function kalimatKonfirmasi(jenis: JenisKeputusan, d: DokumenPpn, yangDibatalkan?: string | null): string[] {
  const dok = `${NAMA_DOKUMEN[d.jenisDokumen]} ${d.nomor} dari ${d.supplierNama}`;
  const jumlah = "Jumlahnya ditentukan oleh database: PPN dari faktur yang sedang berlaku, atau PPN dokumen bila belum ada faktur.";
  const diam = "Stok, utang dan uang tidak berubah.";
  if (jenis === "dibebankan") return [`PPN masukan ${dok} akan dibebankan ke biaya: tidak dikreditkan, dan satu baris biaya sebesar PPN itu dicatat.`, jumlah, diam];
  if (jenis === "dikreditkan") return [`PPN masukan ${dok} akan dikreditkan: bukan lagi biaya, dan satu baris pengurang biaya sebesar PPN itu dicatat.`, jumlah, diam];
  return [`Keputusan${yangDibatalkan ? ` ${yangDibatalkan}` : ""} atas ${dok} akan dibatalkan, dan baris biayanya dibalik dengan jumlah yang sama.`,
    "Dokumen kembali ke keadaan sebelum diputuskan; sesudahnya bisa diputuskan lagi.", diam];
}

/** The payload, with exactly the keys of the contract: the one document id that is the document's kind, `keputusan_id` only for a pembalikan. */
export function muatanKeputusan(a: { dokumen: Pick<DokumenPpn, "jenisDokumen" | "dokumenId">; jenis: JenisKeputusan; keputusanId?: string | null; alasan: string }): M {
  const m: M = { versi: 1 };
  m[a.dokumen.jenisDokumen === "pembelian" ? "pembelian_id" : "pembagian_ongkir_id"] = a.dokumen.dokumenId;
  m.jenis = a.jenis;
  if (a.jenis === "pembalikan") m.keputusan_id = a.keputusanId;
  m.alasan = a.alasan.trim();
  return m;
}

/** The device's own check of `alasan` (1..200): null when fine, else the sentence. */
export function periksaAlasan(alasan: string): string | null {
  const t = alasan.trim();
  if (t.length === 0) return PESAN_KODE.ALASAN_WAJIB ?? "Alasan wajib diisi";
  if ([...t].length > ALASAN_MAKS) return `Alasan paling banyak ${ALASAN_MAKS} huruf`;
  return null;
}

/** The sentence for a refusal of putuskan_ppn_masukan: every code the action gives, and each `sebab` of KEPUTUSAN_PPN_TIDAK_SESUAI. */
export function pesanKeputusan(j: { kode: string; pesan?: string; rincian?: unknown }): string {
  const r = (j.rincian ?? {}) as { kolom?: string; sebab?: string; jenis?: string; ppn_dapat_dikreditkan?: boolean; supplier_pkp?: boolean };
  switch (j.kode) {
    case "PERAN_TIDAK_BOLEH": return "Hanya pemilik yang boleh memutuskan PPN masukan";
    case "KEPUTUSAN_PPN_SUDAH_ADA":
      return `${PESAN_KODE.KEPUTUSAN_PPN_SUDAH_ADA ?? ""}${r.jenis === "dibebankan" || r.jenis === "dikreditkan" ? `. Keputusan yang ada: ${r.jenis}` : ""}`;
    case "KEPUTUSAN_PPN_TIDAK_SESUAI":
      if (r.sebab === "pembeli_non_pkp") return "Toko belum PKP pada tanggal dokumen ini, jadi PPN masukannya sudah masuk biaya dan tidak bisa dikreditkan";
      if (r.sebab === "ppn_nol") return "Dokumen ini tidak punya PPN, jadi tidak ada yang bisa diputuskan";
      if (r.jenis === "dibebankan") return "PPN dokumen ini sudah masuk biaya sejak awal, jadi tidak perlu dibebankan lagi";
      if (r.jenis === "dikreditkan" && r.ppn_dapat_dikreditkan === true) return "PPN dokumen ini sudah dapat dikreditkan sejak awal, jadi tidak perlu dikreditkan lagi";
      if (r.jenis === "dikreditkan" && r.supplier_pkp === false) return "Supplier dokumen ini bukan PKP, jadi PPN-nya tidak bisa dikreditkan";
      return PESAN_KODE.KEPUTUSAN_PPN_TIDAK_SESUAI ?? "Keputusan PPN ini tidak sesuai dengan status dokumen";
    case "MUATAN_TIDAK_VALID":
      if (r.kolom === "alasan") return `Alasan tidak valid (1 sampai ${ALASAN_MAKS} huruf)`;
      return PESAN_KODE.MUATAN_TIDAK_VALID ?? "Data permintaan tidak lengkap atau salah";
    default: return PESAN_KODE[j.kode] ?? pesanJawaban({ kode: j.kode, pesan: j.pesan ?? j.kode });
  }
}

/** Why a document is on the list, in words from the read's own fields (the spec's causes of perlu_keputusan, and decision 274). */
export function sebabPerlu(r: BarisPerluKeputusan, aktif: BarisKeputusanPpn | null): string {
  const s: string[] = [];
  if (aktif) s.push(`Sudah ada keputusan (${aktif.jenis}), tetapi PPN dokumen sekarang Rp 0: tinjau, atau batalkan keputusannya`);
  else {
    if (r.bedaPkp) s.push("Status PKP toko berbeda antara tanggal nota dan tanggal faktur atau pengaturan pajak");
    if (r.statusPpnMasukan === "menunggu_faktur") s.push(`Faktur belum diterima${r.umurHari === null ? "" : ` setelah ${r.umurHari} hari`}`);
  }
  return s.length ? s.join("; ") : "Perlu keputusan pemilik";
}

/** The decisions that are still active: not a pembalikan, and no row undoes it. Keyed by document id. */
export function keputusanAktif(rows: readonly BarisKeputusanPpn[]): Map<string, BarisKeputusanPpn> {
  const dibalik = new Set(rows.map((r) => r.membalikKeputusanId).filter((x): x is string => !!x));
  const out = new Map<string, BarisKeputusanPpn>();
  for (const r of rows) if (r.jenis !== "pembalikan" && !dibalik.has(r.keputusanId)) out.set(r.dokumenId, r);
  return out;
}
