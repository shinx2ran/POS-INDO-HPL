// zod payload schemas (spec 1.6), one per action whose body exists (milestone 1b and the selling part of
// the cashier core), field names exactly those of 4.4 / 4.5 / 5.1. The database's readers (_m_*) stay the
// authority; these let web forms and the functions refuse a malformed payload before it is sent. Rules (zod 4, [Checked 6 Dec]):
//   * ids: z.preprocess(normalUuid, z.guid()), never z.uuid() (it refuses the seeded Umum id);
//   * records: the two-argument z.record(z.string(), z.unknown());
//   * money: z.number().int() within the 4.3 reader bounds; quantities (satuan.isi, stok_minimum): strings
//     only, as _m_qty reads them; the measurements tebal_mm and volume_m3 (never summed or priced) also
//     take a JSON number, as the SQL reader does [Builder decision];
//   * unknown keys are dropped, never refused (4.3: an older device talks to a newer database), except
//     where the SQL refuses a key on purpose (10.2): satuan_harga.g (Harga modal: cost stays out of the
//     catalogue) and pelanggan.t (Nama di Toqoo of an older file, which the web app drops before sending).
// db/tests/kontrak.test.ts parses every payload the SQL tests send with these schemas.
import { z } from "zod";
import type { Aksi } from "./aksi.ts";
import { normalUuid } from "./uuid.ts";

export const Id = z.preprocess(normalUuid, z.guid());
const IdAtauNull = z.union([Id, z.null()]);
export const Uang = z.number().int().min(0).max(9_000_000_000_000);
/** a quantity as the _m_qty reader takes it: up to 11 digits and 3 decimals, above 0 */
export const Qty = z.string().regex(/^[0-9]{1,11}(\.[0-9]{1,3})?$/).refine((s) => Number(s) > 0);
/** a decimal as _desimal_teks takes it: a number, or a string with ',' or '.' */
export const Desimal = z.union([z.number(), z.string().max(40)]);
/** a whole number of units as a string of digits (stok_minimum) */
const Bulat = z.string().regex(/^[0-9]{1,11}$/);
export const Tanggal = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Teks = (maks: number) => z.string().max(maks);
const TeksNull = (maks: number) => z.union([z.string().max(maks), z.null()]);
const Versi = z.literal(1);
/** The characters a code (Kode barang, Kode pelanggan) may hold, as the SQL _kode_sah allowlist: printable
 *  ASCII and the Latin letters and signs up to U+024F, without U+00AD (soft hyphen). No space, control,
 *  format, combining or filler character can be in a code, so a code that looks like 'PL2' is that key. */
export const KODE_KELAS = "\\u0021-\\u007E\\u00A1-\\u00AC\\u00AE-\\u024F";
/** one whole code, as _kode_sah tests it (after _m_teks trimmed the spaces around it) */
export const KODE_POLA = new RegExp(`^[${KODE_KELAS}]{1,20}$`);
/** a code field of a form payload: _m_teks trims spaces around it first, so they are allowed here too */
const Kode = z.string().regex(new RegExp(`^ *[${KODE_KELAS}]{1,20} *$`));

export const MuatanBukaSesiKas = z.object({
  versi: Versi, modal_awal: Uang.max(100_000_000), catatan: TeksNull(200).optional(),
});

/** [rev 3.13] Limits of the owner's printed texts (toko.merek_cetak, toko.pesan_nota; 0040_cek.sql). */
export const MEREK_CETAK_MAKS = 30;
export const PESAN_NOTA_MAKS = 300;
export const PESAN_NOTA_BARIS = 5;
/**
 * [rev 3.13] A printed text as simpan_toko stores it (SQL _rapikan_teks_cetak): split at any line break,
 * each line trimmed of spaces and tabs, empty lines dropped, joined by "\n"; null when nothing is left.
 */
export function rapikanTeksCetak(s: string): string | null {
  const t = s.split(/\r\n|\r|\n/).map((b) => b.replace(/^[ \t]+|[ \t]+$/g, "")).filter((b) => b !== "").join("\n");
  return t === "" ? null : t;
}
/** Characters as PostgreSQL char_length counts them (code points, not UTF-16 units). */
export const panjangTeks = (s: string): number => [...s].length;
/** SQL btrim(s): only spaces are cut from both ends (not tabs or line breaks), as _m_teks does. */
export const potongSpasi = (s: string): string => s.replace(/^ +| +$/g, "");
/** A note's length as the SQL counts it, char_length(btrim(s)): code points of the space-trimmed text. */
export const panjangCatatan = (s: string): number => panjangTeks(potongSpasi(s));
/** A tidied printed text within maks characters (line feeds counted) and baris lines; null is always within. */
export function teksCetakSah(s: string | null, maks: number, baris: number): boolean {
  const t = s === null ? null : rapikanTeksCetak(s);
  return t === null || (panjangTeks(t) <= maks && t.split("\n").length <= baris);
}
const TeksCetak = (maks: number, baris: number) =>
  z.union([z.string().refine((s) => teksCetakSah(s, maks, baris)), z.null()]);

export const MuatanSimpanToko = z.object({
  versi: Versi,
  nama: Teks(100), nama_nota: Teks(100), npwp: z.union([z.string().regex(/^[0-9]{16}$/), z.null()]),
  alamat: TeksNull(250), telepon: TeksNull(40), rekening_bank: TeksNull(200),
  merek_cetak: TeksCetak(MEREK_CETAK_MAKS, 1), pesan_nota: TeksCetak(PESAN_NOTA_MAKS, PESAN_NOTA_BARIS),
  awalan_nota: z.string().regex(/^[A-Z0-9]{2,5}$/), mulai_jual: Tanggal,
  modal_awal_default: Uang.max(100_000_000), batas_persetujuan_senior: Uang, batas_kas_keluar_bebas: Uang,
  batas_diskon_bebas: Uang, batas_diskon_bebas_persen: z.number().int().min(0).max(100),
  batas_ongkir_bebas: Uang.max(100_000_000), ongkir_cepat: Uang.max(100_000_000),
  stok_minus: z.enum(["peringatan", "blokir"]), salinan_cetak: z.number().int().min(1).max(5),
  kunci_layar_menit: z.number().int().min(1).max(60), bayar_campur_boleh: z.boolean(),
  transfer_aktif: z.boolean(), tempo_aktif: z.boolean(), laporan_pemilik_saja: z.boolean(),
  pembelian_oleh_senior: z.boolean(),
  admin_penuh: z.boolean(), // [rev 3.47] (decision 329)
}).partial().required({ versi: true });

export const MuatanTambahPengaturanPajak = z.object({
  versi: Versi, berlaku_mulai: Tanggal, pkp: z.boolean(),
  tarif_ppn_bp: z.number().int().min(0).max(10000).optional(),
  dpp_pembilang: z.number().int().min(1).max(1000).optional(),
  dpp_penyebut: z.number().int().min(1).max(1000).optional(),
  harga_termasuk_ppn: z.literal(true).optional(),
  aturan_pembulatan: z.enum(["urutan_coretax", "urutan_brief"]).optional(),
  dasar_ppn_faktur: z.enum(["per_baris", "total"]).optional(),
  dasar_ppn_eceran: z.enum(["per_baris", "total"]).optional(),
  koreksi_bulan_lalu_kurangi_ppn: z.boolean().optional(),
  komisi_dasar_persen: z.number().int().min(0).max(100).optional(),
  komisi_tarif_bp: z.number().int().min(0).max(10000).optional(),
  komisi_kode_objek: TeksNull(20).optional(),
  /** [rev 3.52] (decision 387) false when absent: the commission without the PPN in the difference (PKP store) */
  komisi_selisih_penuh: z.boolean().optional(),
  kode_transaksi_default: z.string().regex(/^[0-9]{2}$/).optional(),
  ppn_ongkir_dikreditkan: z.boolean().optional(),
  catatan: TeksNull(200).optional(),
  berlaku_surut: z.literal(false).optional(),
});

/** [rev 3.19] (decision 289) barang.merek: free text like kategori, at most 40 characters after trim; null or blank = none. */
export const MEREK_MAKS = 40;
const BarangForm = z.object({
  id: IdAtauNull, kode: Kode, nama: Teks(100), kategori: Teks(40), merek: TeksNull(MEREK_MAKS), satuan_dasar: Teks(20),
  tebal_mm: z.union([Desimal, z.null()]), ukuran_lembar: TeksNull(40), volume_m3: z.union([Desimal, z.null()]),
  stok_minimum: z.union([Bulat, z.null()]), kode_barang_djp: TeksNull(20), supplier_utama_id: IdAtauNull,
  qty_pecahan_boleh: z.boolean(), aktif: z.boolean(),
  // [rev 3.28] (decision 300) the twin's item code: a code sets it, null removes it, absent keeps it
  kembaran_kode: z.union([Kode, z.null()]),
}).partial().required({ id: true });
const SatuanForm = z.object({
  id: IdAtauNull.optional(), satuan: Teks(20), isi: Qty, kode_satuan_djp: TeksNull(20).optional(),
  urutan: z.number().int().min(1).max(1000).optional(), aktif: z.boolean().optional(),
});
export const MuatanSimpanBarang = z.object({
  versi: Versi, barang: BarangForm, satuan: z.array(SatuanForm).optional(), kode_toqoo: z.array(Teks(100)).optional(),
});

export const MuatanUbahHarga = z.object({
  versi: Versi,
  harga: z.array(z.object({
    satuan_jual_id: Id, tingkat: z.enum(["standar", "tukang", "langganan"]), harga: z.union([Uang, z.null()]),
  })).min(1),
});

/** One spreadsheet row: its 1-based row number and its cells by lower-case column letter. Other keys
 *  (a formula column such as Cek), of any JSON type, are dropped, as the SQL ignores them (4.3); only a
 *  known cell holding an object or an array is refused, here and by the SQL. */
const Sel = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const NomorBaris = z.number().int().min(1).max(1_000_000);
const Baris = (kolom: readonly string[], lain: z.ZodRawShape = {}) =>
  z.object({ baris: NomorBaris, ...Object.fromEntries(kolom.map((k) => [k, Sel.optional()])), ...lain });
const HURUF = (sampai: string) => "abcdefghijklmnopqrstuvwxyz".slice(0, "abcdefghijklmnopqrstuvwxyz".indexOf(sampai) + 1).split("");

export const MuatanImporBarang = z.object({
  versi: Versi, batch_impor: Teks(100).min(1),
  // [rev 3.19] N (Merek) is optional: a version 5 file sends a..m only and keeps the stored brand;
  // [rev 3.28] O (Kembaran, decision 300) likewise: absent or empty keeps the stored twin
  barang: z.array(Baris(HURUF("o"))).optional(),
  // A..F and H (Catatan, read only for the CONTOH marker); G (Harga modal) is never sent (rev 3.4): the
  // SQL refuses the whole call when a row carries it, and so does this schema
  // [rev 3.56] ubah_isi true: the owner saw the old and the new Isi of this stored unit and said yes; without it the
  // SQL refuses a row whose Isi (C) differs from the stored one (ISI_SATUAN_BERUBAH)
  satuan_harga: z.array(Baris([...HURUF("f"), "h"], { g: z.never().optional(), ubah_isi: z.boolean().optional() })).optional(),
  toqoo: z.array(z.object({ baris: NomorBaris, kode_toqoo: Sel.optional(), nama_toqoo: Sel.optional() })).optional(),
});

const PelangganForm = z.object({
  id: IdAtauNull, kode: Kode, nama: Teks(100), telepon: TeksNull(40), alamat: TeksNull(250),
  jenis: z.enum(["langganan", "tukang", "kontraktor", "internal"]), orang_badan: z.enum(["orang_pribadi", "badan"]),
  jenis_identitas: z.union([z.enum(["npwp", "nik", "paspor", "lainnya"]), z.null()]), nomor_identitas: TeksNull(40),
  jenis_nota_biasa: z.enum(["eceran", "faktur_pajak"]), terima_komisi: z.boolean(), catatan_kasir: TeksNull(200),
  aktif: z.boolean(),
}).partial().required({ id: true });
export const MuatanSimpanPelanggan = z.object({ versi: Versi, pelanggan: PelangganForm });

export const MuatanSimpanSyaratPelanggan = z.object({
  versi: Versi, pelanggan_id: Id, tingkat_harga: z.enum(["standar", "tukang", "langganan"]).optional(),
  tempo_boleh: z.boolean().optional(), limit_tempo: z.union([Uang, z.null()]).optional(),
  lama_tempo_hari: z.union([z.number().int().min(1).max(365), z.null()]).optional(),
});

export const MuatanImporPelanggan = z.object({
  versi: Versi, batch_impor: Teks(100).min(1),
  // A..S of templat-pelanggan version 4. T (Nama di Toqoo) is gone since rev 3.4: the web app drops an
  // older file's column T (4.5), and a row that still carries key t is refused, here and by the SQL (10.2)
  pelanggan: z.array(Baris(HURUF("s"), { t: z.never().optional() })),
});

export const MuatanUbahKeanggotaan = z.object({
  versi: Versi, pengguna_uid: Teks(128).min(1),
  peran: z.enum(["pemilik", "kasir_senior", "kasir", "konsultan", "admin"]).optional(), aktif: z.boolean().optional(),
});

export const MuatanSimpanPengguna = z.object({
  versi: Versi, uid: Teks(128).min(1).refine((s) => !s.includes(":")), nama: Teks(60).optional(), aktif: z.boolean().optional(),
});

export const MuatanSimpanPin = z.object({
  versi: Versi, pin_hash: z.string().regex(/^v1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/), pengguna_uid: Teks(128).optional(),
});

export const MuatanCatatCobaPin = z.object({
  versi: Versi, berhasil: z.boolean(), tujuan_uid: Teks(128).min(1),
});

// ---- selling (spec 5.1, 4.5): simpan_nota and the cash, tempo and print actions -------------------------

const Tingkat = z.enum(["standar", "tukang", "langganan"]);
export const BarisNotaMuatan = z.object({
  barang_id: Id, satuan_jual_id: Id, qty: Qty,
  // [rev 3.16] persetujuan_id no longer required (decision 286); one still sent is checked and used as before
  harga_manual: z.union([z.object({ harga: Uang, persetujuan_id: IdAtauNull.optional() }), z.null()]).optional(),
  /** [rev 3.56] the big selling unit this line was split from by the old-stock split of twin items; absent or null = none.
   *  It changes only the commission base (the recipient's price of that unit per unit of the line), never the price. */
  satuan_asal_id: IdAtauNull.optional(),
});
export const PembayaranNotaMuatan = z.object({
  metode: z.enum(["tunai", "transfer", "tempo"]), jumlah: Uang.min(1),
  uang_diterima: z.union([Uang, z.null()]).optional(), referensi: TeksNull(100).optional(),
}).refine((p) => p.metode === "tunai" || p.uang_diterima == null, { path: ["uang_diterima"] })
  .refine((p) => p.metode === "transfer" || p.referensi == null, { path: ["referensi"] });

/** simpan_nota (5.1). The device never sends a price (except a manual one), tax, cost, number, date or time. */
export const MuatanSimpanNota = z.object({
  versi: Versi,
  jenis_nota: z.enum(["eceran", "faktur_pajak"]),
  pelanggan_id: IdAtauNull.optional(),
  tingkat_harga: z.union([Tingkat, z.null()]).optional(),
  persetujuan_tingkat_id: IdAtauNull.optional(),
  baris: z.array(BarisNotaMuatan).min(1).max(150),
  diskon_nota: z.union([z.object({ jumlah: Uang, persetujuan_id: IdAtauNull.optional() }), z.null()]).optional(),
  ongkir: Uang.max(100_000_000).optional(),
  persetujuan_ongkir_id: IdAtauNull.optional(),
  pembayaran: z.array(PembayaranNotaMuatan).min(1).max(3),
  persetujuan_tempo_id: IdAtauNull.optional(),
  // [rev 3.52] (decision 383) jumlah is the amount the device computed (hitungKomisi); the database computes it again
  // and refuses KOMISI_BERUBAH {komisi, selisih} when they differ
  // [rev 3.53] (decision 398) jumlah may be 0: the device names the recipient even when its own figure is 0, so the
  // database always computes (a device that is behind cannot lose a commission)
  komisi: z.union([z.object({ penerima_id: Id, jumlah: Uang.min(0) }), z.null()]).optional(),
  /** [rev 3.52] (decision 385) the project the sale is for; absent or null = none */
  proyek_id: IdAtauNull.optional(),
  total_tampil: Uang,
  minta_cetak: z.boolean().optional(),
  salinan: z.union([z.number().int().min(1).max(5), z.null()]).optional(),
  perangkat: TeksNull(40).optional(),
  catatan: TeksNull(200).optional(),
});

export const MuatanTutupSesiKas = z.object({
  versi: Versi, sesi_kas_id: Id, uang_dihitung: Uang, catatan: TeksNull(200).optional(),
  minta_cetak: z.boolean().optional(), perangkat: TeksNull(40).optional(),
});

/** [rev 3.45] (decision 325) `tempat` ('laci' when absent; 'rekening' only for the pemilik) and `sumber` ('lain' when absent) are optional: every earlier payload stays valid. */
export const SUMBER_KAS_MASUK = ["lain", "bunga_bank", "penjualan_aset_lain", "klaim", "pembulatan"] as const;
export const MuatanCatatKasMasuk = z.object({
  versi: Versi, jenis: z.union([z.literal("kas_masuk_lain"), z.null()]).optional(), jumlah: Uang.min(1), catatan: Teks(200).min(1),
  tempat: z.union([z.enum(["laci", "rekening"]), z.null()]).optional(), sumber: z.union([z.enum(SUMBER_KAS_MASUK), z.null()]).optional(),
});

export const MuatanCatatKasKeluar = z.object({
  versi: Versi,
  /** [rev 3.53] (decision 393) no 'komisi_dibayar': a commission is paid by bayar_komisi (KOMISI_LEWAT_MENU_KOMISI) */
  jenis: z.enum(["biaya", "pembelian_tunai", "prive", "pengembalian", "kas_keluar_lain"]),
  tempat: z.union([z.enum(["laci", "rekening"]), z.null()]).optional(), utang_supplier_lama: z.union([z.boolean(), z.null()]).optional(),
  jumlah: Uang.min(1), catatan: Teks(200).min(1), persetujuan_id: IdAtauNull.optional(), retur_toqoo: z.union([z.boolean(), z.null()]).optional(),
  /** [rev 3.45] an opening other debt paid (8.6 (5)): 'kas_keluar_lain' only, never with utang_supplier_lama, a note of 5 characters at least */
  utang_lama: z.union([z.boolean(), z.null()]).optional(),
  // the note counts as char_length(btrim(catatan)) (code points of the space-trimmed text), not UTF-16 units
}).refine((m) => !m.utang_supplier_lama || (m.jenis === "kas_keluar_lain" && panjangCatatan(m.catatan) >= 5), { path: ["utang_supplier_lama"] })
  .refine((m) => !m.utang_lama || (m.jenis === "kas_keluar_lain" && !m.utang_supplier_lama && panjangCatatan(m.catatan) >= 5), { path: ["utang_lama"] })
  .refine((m) => !m.retur_toqoo || m.jenis === "pengembalian", { path: ["retur_toqoo"] })
  .refine((m) => m.tempat !== "rekening" || ["biaya", "prive", "kas_keluar_lain"].includes(m.jenis), { path: ["tempat"] });

/** [rev 3.45] catat_uang_pemilik (8.6 (3), decision 325): the pemilik's four money kinds. The loan kinds name a loan; setor_pajak names the tax and its month; no other kind carries those. */
export const JENIS_UANG_PEMILIK = ["setoran_modal", "terima_pinjaman", "bayar_pinjaman", "setor_pajak"] as const;
const MASA_POLA = /^[0-9]{4}-(0[1-9]|1[0-2])$/;
export const JENIS_PAJAK = ["ppn", "pph21", "pph23", "pph25", "pph29", "pph_final_umkm", "pph4_2", "sanksi"] as const;
/** [rev 3.49] (decisions 337, 342) tempat 'kas': the office cash (no session). */
export const MuatanCatatUangPemilik = z.object({
  versi: Versi, jenis: z.enum(JENIS_UANG_PEMILIK), tempat: z.enum(["laci", "rekening", "kas"]), jumlah: Uang.min(1), catatan: Teks(200).min(1),
  pinjaman_id: IdAtauNull.optional(), jenis_pajak: z.union([z.enum(JENIS_PAJAK), z.null()]).optional(),
  // _m_teks trims the spaces first and reads a blank as absent; only then the month pattern is tested
  masa: z.union([z.string().refine((s) => { const t = potongSpasi(s); return t === "" || MASA_POLA.test(t); }), z.null()]).optional(),
}).refine((m) => (m.jenis === "terima_pinjaman" || m.jenis === "bayar_pinjaman") === (m.pinjaman_id != null), { path: ["pinjaman_id"] })
  .refine((m) => (m.jenis === "setor_pajak") === (m.jenis_pajak != null), { path: ["jenis_pajak"] })
  .refine((m) => (m.jenis === "setor_pajak") === (m.masa != null && potongSpasi(m.masa) !== ""), { path: ["masa"] });

/** [rev 3.49] pindah_uang (decisions 337-339): a transfer of the store's own money; one side is the office cash ('kas'),
 *  the other 'laci' or 'rekening' (laci to rekening is setor_bank): else MUATAN_TIDAK_VALID {kolom: 'ke'}.
 *  [rev 3.49] (decision 348) persetujuan_id: a cashier's transfer (laci to kas only) above the free limit (the owner's
 *  approval of kind 'pindah_uang', whose rincian is this payload without versi and persetujuan_id). */
export const TEMPAT_UANG = ["laci", "kas", "rekening"] as const;
export const MuatanPindahUang = z.object({
  versi: Versi, dari: z.enum(TEMPAT_UANG), ke: z.enum(TEMPAT_UANG), jumlah: Uang.min(1), catatan: TeksNull(200).optional(),
  persetujuan_id: IdAtauNull.optional(),
}).refine((m) => m.dari !== m.ke && (m.dari === "kas" || m.ke === "kas"), { path: ["ke"] });

/** [rev 3.49] A text as _m_teks reads it: the spaces around it are cut, then at most `maks` characters (code points);
 *  blank reads as absent. */
const TeksSql = (maks: number) => z.string().refine((s) => panjangCatatan(s) <= maks);
/** [rev 3.49] catat_biaya (decisions 343, 344): an office expense from the office cash or the bank account, with its
 *  category. persetujuan_id: an admin's expense above the free limit (the owner's approval of kind 'biaya', whose rincian
 *  is this payload without versi and persetujuan_id). */
export const MuatanCatatBiaya = z.object({
  versi: Versi, tempat: z.enum(["kas", "rekening"]), kategori_biaya_id: Id, jumlah: Uang.min(1),
  penerima: z.union([TeksSql(80), z.null()]).optional(), nomor_bukti: z.union([TeksSql(40), z.null()]).optional(),
  catatan: z.union([TeksSql(200), z.null()]).optional(), persetujuan_id: IdAtauNull.optional(),
});
/** [rev 3.49] batalkan_biaya (decision 345): the owner cancels an office expense; alasan required. */
export const MuatanBatalkanBiaya = z.object({
  versi: Versi, mutasi_uang_id: Id, alasan: TeksSql(200).refine((s) => potongSpasi(s) !== ""),
});
/** [rev 3.49] simpan_kategori_biaya (4.10, decision 346): id null or absent creates (nama required); an id edits (a key
 *  left out keeps the stored value). urutan 0..9999. */
export const MuatanSimpanKategoriBiaya = z.object({
  versi: Versi,
  kategori: z.object({
    id: IdAtauNull.optional(), nama: z.union([TeksSql(60), z.null()]).optional(),
    urutan: z.union([z.number().int().min(0).max(9999), z.null()]).optional(), aktif: z.union([z.boolean(), z.null()]).optional(),
  }).refine((k) => k.id != null || (k.nama != null && potongSpasi(k.nama) !== ""), { path: ["nama"] }),
});
/** [rev 3.49] tandai_kategori_biaya (4.10, decision 346): null (or absent) removes the category. */
export const MuatanTandaiKategoriBiaya = z.object({
  versi: Versi, mutasi_uang_id: Id, kategori_biaya_id: IdAtauNull.optional(),
});

/** [rev 3.52] simpan_proyek (4.5, decision 385): id null or absent creates (nama and tukang_id required); an id edits (a
 *  key left out keeps the stored value; pemilik_rumah, alamat or catatan null clears it; tukang_id, when sent, must be the
 *  stored one). A project is shared by both stores. */
export const MuatanSimpanProyek = z.object({
  versi: Versi,
  proyek: z.object({
    id: IdAtauNull.optional(), nama: z.union([TeksSql(80), z.null()]).optional(), tukang_id: IdAtauNull.optional(),
    pemilik_rumah: z.union([TeksSql(80), z.null()]).optional(), alamat: z.union([TeksSql(200), z.null()]).optional(),
    catatan: z.union([TeksSql(200), z.null()]).optional(), aktif: z.union([z.boolean(), z.null()]).optional(),
  }).refine((p) => p.id != null || (p.nama != null && potongSpasi(p.nama) !== "" && p.tukang_id != null), { path: ["nama"] }),
});

/** [rev 3.51] simpan_karyawan (4.10 "Penggajian", decision 373): id null or absent creates (nama, tanggal_masuk, gaji_pokok
 *  and uang_hadir_per_hari required); an id edits (a key left out keeps the stored value; jabatan or catatan null clears
 *  it). The pemilik, or any admin of the store. */
export const MuatanSimpanKaryawan = z.object({
  versi: Versi,
  karyawan: z.object({
    id: IdAtauNull.optional(), nama: z.union([TeksSql(100), z.null()]).optional(),
    jabatan: z.union([TeksSql(60), z.null()]).optional(), tanggal_masuk: z.union([Tanggal, z.null()]).optional(),
    gaji_pokok: z.union([Uang, z.null()]).optional(), uang_hadir_per_hari: z.union([Uang, z.null()]).optional(),
    aktif: z.union([z.boolean(), z.null()]).optional(), catatan: z.union([TeksSql(200), z.null()]).optional(),
  }).refine((k) => k.id != null || (k.nama != null && potongSpasi(k.nama) !== "" && k.tanggal_masuk != null
    && k.gaji_pokok != null && k.uang_hadir_per_hari != null), { path: ["nama"] }),
});
/** [rev 3.51] A payroll period 'YYYY-MM' (slip_gaji.periode). */
export const PERIODE_GAJI = /^\d{4}-(0[1-9]|1[0-2])$/;
/** [rev 3.51] uang_kehadiran and total of a slip (decision 374), as the database computes them: total = gaji_pokok +
 *  hari_hadir x uang_hadir_per_hari + insentif + tambahan - potongan - pph21 (whole rupiah). */
export function hitungSlipGaji(m: { hari_hadir: number; gaji_pokok: number; uang_hadir_per_hari: number; insentif?: number | null;
  tambahan?: number | null; potongan?: number | null; pph21?: number | null }): { uang_kehadiran: number; total: number } {
  const uang_kehadiran = m.hari_hadir * m.uang_hadir_per_hari;
  return { uang_kehadiran, total: m.gaji_pokok + uang_kehadiran + (m.insentif ?? 0) + (m.tambahan ?? 0) - (m.potongan ?? 0) - (m.pph21 ?? 0) };
}
const UangNull = z.union([Uang, z.null()]).optional();
const CatatanIsi = (jumlah: number | null | undefined, c: string | null | undefined) => (jumlah ?? 0) === 0 || (c != null && potongSpasi(c) !== "");
/** [rev 3.51] simpan_slip_gaji (4.10 "Penggajian", decision 374): the slip's own amounts (pre-filled from the employee,
 *  may be typed); a note when tambahan or potongan is above 0 (ALASAN_WAJIB {kolom}); total_tampil = the computed total
 *  (TOTAL_BEDA); a total below 0 is refused (MUATAN_TIDAK_VALID {kolom: 'total'}). The pemilik, or any admin. */
export const MuatanSimpanSlipGaji = z.object({
  versi: Versi, karyawan_id: Id, periode: z.string().regex(PERIODE_GAJI),
  hari_kerja: z.number().int().min(0).max(31), hari_hadir: z.number().int().min(0).max(31),
  gaji_pokok: Uang, uang_hadir_per_hari: Uang, insentif: UangNull, tambahan: UangNull,
  tambahan_catatan: z.union([TeksSql(200), z.null()]).optional(), potongan: UangNull,
  potongan_catatan: z.union([TeksSql(200), z.null()]).optional(), pph21: UangNull,
  catatan: z.union([TeksSql(200), z.null()]).optional(), total_tampil: Uang,
}).refine((m) => m.hari_hadir <= m.hari_kerja, { path: ["hari_hadir"] })
  .refine((m) => CatatanIsi(m.tambahan, m.tambahan_catatan), { path: ["tambahan_catatan"] })
  .refine((m) => CatatanIsi(m.potongan, m.potongan_catatan), { path: ["potongan_catatan"] })
  .refine((m) => hitungSlipGaji(m).total >= 0, { path: ["total"] })
  .refine((m) => hitungSlipGaji(m).total === m.total_tampil, { path: ["total_tampil"], message: "TOTAL_BEDA" });
/** [rev 3.51] batalkan_slip_gaji (decisions 375, 380, 382): alasan required (ALASAN_WAJIB {kolom: 'alasan'}). An unpaid slip:
 *  the pemilik or any admin of the store; a paid slip: the pemilik only (the payment's mirror row gives the money back).
 *  sudah_dibayar (required): the status the screen showed; a paid slip sent false is SLIP_GAJI_SUDAH_DIBAYAR (paid meanwhile:
 *  never reversed unseen), an unpaid slip sent true MUATAN_TIDAK_VALID {kolom: 'sudah_dibayar', slip_id}. */
export const MuatanBatalkanSlipGaji = z.object({
  versi: Versi, slip_id: Id, alasan: TeksSql(200).refine((s) => potongSpasi(s) !== ""), sudah_dibayar: z.boolean(),
});
/** [rev 3.51] The slip list of a payment (bayar_gaji and the rincian of its approval, decision 379): 1..200 ids, none twice. */
export const SlipIdsBayar = z.array(Id).min(1).max(200)
  .refine((a) => new Set(a.map((x) => x.replace(/-/g, "").toLowerCase())).size === a.length, { message: "MUATAN_TIDAK_VALID" });
/** [rev 3.51] bayar_gaji (decisions 378, 379): pays the store's unpaid slips (each total above 0) from the office cash or
 *  the bank account, one 'gaji' money row per slip. persetujuan_id: an admin always needs the owner's approval of kind
 *  'gaji' whose rincian is this payload without versi and persetujuan_id; the owner's is ignored. */
export const MuatanBayarGaji = z.object({
  versi: Versi, slip_ids: SlipIdsBayar, tempat: z.enum(["kas", "rekening"]), persetujuan_id: IdAtauNull.optional(),
});

/** [rev 3.53] bayar_komisi (4.10 "Komisi", decisions 389-391): pays a recipient (never Umum) part or all of his commission
 *  balance in the store, PPh 21 withheld. tempat 'laci' (today's drawer: kasir, kasir_senior, pemilik) or 'kas' /
 *  'rekening' (pemilik only). nota_id: the nota it is paid for (of this store, naming this recipient); [rev 3.54] bruto is then
 *  also at most what that nota's commission still has (decision 400). A business (orang_badan 'badan') is held:
 *  KOMISI_BADAN_DITAHAN (decision 401). neto_tampil: the neto the screen showed (bruto − pph21 by potongKomisi with the tax row in force), else KOMISI_BERUBAH. No approval.
 *  [rev 3.54] saldo_tampil (decision 413): the recipient's balance the screen showed (may be 0 or negative), required without nota_id;
 *  when sent and no longer his balance: KOMISI_SALDO_BERUBAH (RincianKomisiSaldoBerubah). */
export const MuatanBayarKomisi = z.object({
  versi: Versi, penerima_id: Id, bruto: Uang.min(1), tempat: z.enum(["laci", "kas", "rekening"]), nota_id: IdAtauNull.optional(),
  catatan: z.union([TeksSql(200), z.null()]).optional(), neto_tampil: Uang,
  saldo_tampil: z.union([z.number().int().min(-9_000_000_000_000).max(9_000_000_000_000), z.null()]).optional(),
}).refine((m) => (m.nota_id ?? null) !== null || (m.saldo_tampil ?? null) !== null, { path: ["saldo_tampil"] });
/** [rev 3.53] batalkan_bayar_komisi (decision 392): the owner cancels a commission payment; alasan required. */
export const MuatanBatalkanBayarKomisi = z.object({
  versi: Versi, bayar_komisi_id: Id, alasan: TeksSql(200).refine((s) => potongSpasi(s) !== ""),
});

/** [rev 3.45] simpan_aset_tetap (8.6 (2)): `id` null or absent creates, an id edits (a key left out keeps the stored value). `bayar` on a create of an asset bought now only. */
export const KELOMPOK_FISKAL = ["1", "2", "3", "4", "bangunan_permanen", "bangunan_tidak_permanen"] as const;
export const MuatanSimpanAsetTetap = z.object({
  versi: Versi,
  aset_tetap: z.object({
    id: IdAtauNull.optional(), nama: z.union([Teks(100).min(1), z.null()]).optional(), tanggal_perolehan: z.union([Tanggal, z.null()]).optional(), harga_perolehan: z.union([Uang, z.null()]).optional(),
    kelompok_fiskal: z.union([z.enum(KELOMPOK_FISKAL), z.null()]).optional(), umur_komersial_bulan: z.union([z.number().int().min(1).max(1200), z.null()]).optional(),
    metode_fiskal: z.union([z.enum(["garis_lurus", "saldo_menurun"]), z.null()]).optional(),
    akumulasi_komersial_awal: z.union([Uang, z.null()]).optional(), akumulasi_fiskal_awal: z.union([Uang, z.null()]).optional(),
  }),
  bayar: z.union([z.object({ tempat: z.enum(["laci", "rekening"]), jumlah: Uang.min(1), catatan: Teks(200).min(1) }), z.null()]).optional(),
});

/** [rev 3.45] lepas_aset_tetap: sold or written off, once; `tempat` only with harga_jual above 0. */
export const MuatanLepasAsetTetap = z.object({
  versi: Versi, aset_tetap_id: Id, harga_jual: Uang, tempat: z.union([z.enum(["laci", "rekening"]), z.null()]).optional(), catatan: Teks(200).min(1),
}).refine((m) => (m.harga_jual > 0) === (m.tempat != null), { path: ["tempat"] });

/** [rev 3.45] simpan_pinjaman (8.6 (4)): `id` null or absent creates; a key left out keeps the stored value; a null catatan clears it. */
export const MuatanSimpanPinjaman = z.object({
  versi: Versi,
  pinjaman: z.object({
    id: IdAtauNull.optional(), pemberi: z.union([Teks(100).min(1), z.null()]).optional(), tanggal: z.union([Tanggal, z.null()]).optional(), saldo_awal: z.union([Uang, z.null()]).optional(),
    catatan: TeksNull(200).optional(), lunas: z.union([z.boolean(), z.null()]).optional(),
  }),
});

/** [rev 3.45] simpan_saldo_awal_neraca (8.6 (5)): a new version of the opening position, at most 200 lines. */
export const JENIS_POSISI_AWAL = ["piutang_lain", "uang_muka", "utang_lain", "utang_pajak"] as const;
export const MuatanSimpanSaldoAwalNeraca = z.object({
  versi: Versi, saldo_bank: Uang,
  baris: z.array(z.object({ jenis: z.enum(JENIS_POSISI_AWAL), nama: Teks(100).min(1), jumlah: Uang.min(1) })).max(200),
});

export const MuatanSetorBank = z.object({
  versi: Versi, jumlah: Uang.min(1), referensi: TeksNull(100).optional(), catatan: TeksNull(200).optional(),
});

export const MuatanTerimaPembayaranTempo = z.object({
  versi: Versi, nota_id: IdAtauNull.optional(), piutang_awal_id: IdAtauNull.optional(),
  metode: z.enum(["tunai", "transfer"]), jumlah: Uang.min(1), uang_diterima: z.union([Uang, z.null()]).optional(),
  referensi: TeksNull(100).optional(), minta_cetak: z.boolean().optional(),
  salinan: z.union([z.number().int().min(1).max(5), z.null()]).optional(), perangkat: TeksNull(40).optional(),
}).refine((m) => (m.nota_id == null) !== (m.piutang_awal_id == null), { path: ["nota_id"] })
  .refine((m) => m.metode === "tunai" || m.uang_diterima == null, { path: ["uang_diterima"] })
  .refine((m) => m.metode === "transfer" || m.referensi == null, { path: ["referensi"] });

export const MuatanMintaCetak = z.discriminatedUnion("jenis_dokumen", [
  z.object({ jenis_dokumen: z.literal("nota"), nota_id: Id }),
  z.object({ jenis_dokumen: z.literal("kwitansi"), pembayaran_id: Id }),
  z.object({ jenis_dokumen: z.literal("ringkasan_kas"), sesi_kas_id: Id }),
  z.object({ jenis_dokumen: z.literal("daftar_harga") }),
]).and(z.object({
  versi: Versi, salinan: z.union([z.number().int().min(1).max(5), z.null()]).optional(), perangkat: TeksNull(40).optional(),
}));

export const MuatanTandaiCetak = z.object({
  versi: Versi, antrian_cetak_id: Id, status: z.enum(["dicetak", "dibatalkan"]),
});

// Part 2 of the cashier core: held notas, approvals, Koreksi and Batalkan (4.5).

export const MuatanTahanNota = z.object({
  versi: Versi, nama_tahan: Teks(40).refine((s) => s.trim().length > 0), keranjang: z.record(z.string(), z.unknown()),
});

export const MuatanLanjutkanNotaDitahan = z.object({
  versi: Versi, nota_ditahan_id: Id, status: z.enum(["dilanjutkan", "dibuang"]),
});

/** The approval kinds of 2.3.24; minta_persetujuan accepts the counter's kinds below (the others answer PERSETUJUAN_BELUM_DIDUKUNG). */
export const JENIS_PERSETUJUAN = ["koreksi", "batalkan", "harga_manual", "diskon", "ongkir", "tingkat_murah", "tempo_lewat",
  "kas_keluar", "nota_kertas", "penyesuaian_stok", "koreksi_pembelian", "batalkan_pembelian", "batalkan_pembagian_ongkir",
  "batalkan_pembayaran_supplier", "pembelian", "pembagian_ongkir", "bayar_supplier", "pajak_surut", "biaya", "pindah_uang",
  "gaji"] as const;
/** The counter's kinds (5.1-5.5). */
export const JENIS_PERSETUJUAN_KASIR = ["koreksi", "batalkan", "harga_manual", "diskon", "ongkir", "tingkat_murah", "tempo_lewat",
  "kas_keluar"] as const;
/** The purchase kinds (4.6, 4.8): the senior's own documents, then the reversals (pemilik only, rujukan_id required). */
export const JENIS_PERSETUJUAN_PEMBELIAN = ["pembelian", "pembagian_ongkir", "bayar_supplier", "koreksi_pembelian",
  "batalkan_pembelian", "batalkan_pembagian_ongkir", "batalkan_pembayaran_supplier"] as const;
/** [rev 3.9] The paper nota and the stock adjustment (simpan_nota_kertas, sesuaikan_stok; decisions 228, 229). */
export const JENIS_PERSETUJUAN_KERTAS_STOK = ["nota_kertas", "penyesuaian_stok"] as const;
/** [rev 3.49] The office expense (catat_biaya, decision 344): asked by the owner or the admin, decided by the owner. */
export const JENIS_PERSETUJUAN_BIAYA = ["biaya"] as const;
/** [rev 3.49] A cashier's transfer from the drawer to the office cash (pindah_uang, decision 348): asked by a kasir, a
 *  kasir_senior or the owner, decided by the owner only. */
export const JENIS_PERSETUJUAN_PINDAH_UANG = ["pindah_uang"] as const;
/** [rev 3.51] The payroll payment (bayar_gaji, decision 379): asked by the owner or any admin, decided by the owner only. */
export const JENIS_PERSETUJUAN_GAJI = ["gaji"] as const;
/** The kinds minta_persetujuan takes now (their using actions exist); pajak_surut waits. */
export const JENIS_PERSETUJUAN_DIDUKUNG = [...JENIS_PERSETUJUAN_KASIR, ...JENIS_PERSETUJUAN_KERTAS_STOK,
  ...JENIS_PERSETUJUAN_PEMBELIAN, ...JENIS_PERSETUJUAN_BIAYA, ...JENIS_PERSETUJUAN_PINDAH_UANG, ...JENIS_PERSETUJUAN_GAJI] as const;

/** A Koreksi replacement: a simpan_nota payload without versi and pembayaran (the database settles the money). */
export const PenggantiNota = MuatanSimpanNota.omit({ versi: true, pembayaran: true }).extend({ pembayaran: z.never().optional() });

const TotalTampil = z.object({ total_tampil: Uang.min(1) });
const PEMBELIAN_SENDIRI: readonly string[] = ["pembelian", "pembagian_ongkir", "bayar_supplier"];
export const MuatanMintaPersetujuan = z.object({
  versi: Versi, jenis_aksi: z.enum(JENIS_PERSETUJUAN_DIDUKUNG), nota_id: IdAtauNull.optional(),
  rujukan_id: IdAtauNull.optional(), alasan: Teks(200).refine((s) => s.trim().length > 0),
  rincian: z.union([z.record(z.string(), z.unknown()), z.null()]).optional(),
}).superRefine((m, c) => {
  const r = (m.rincian ?? {}) as Record<string, unknown>;
  const salah = (path: (string | number)[]) => c.addIssue({ code: "custom", path, message: "MUATAN_TIDAK_VALID" });
  if (m.jenis_aksi === "biaya" || m.jenis_aksi === "pindah_uang") {
    // [rev 3.49] (decision 344) as bayar_supplier: no nota_id, no rujukan_id, rincian (the catat_biaya payload) with jumlah;
    // (decision 348) pindah_uang the same (rincian: the pindah_uang payload)
    if (m.nota_id != null) salah(["nota_id"]);
    if (m.rujukan_id != null) salah(["rujukan_id"]);
    if (m.rincian == null) salah(["rincian"]);
    if (!Uang.min(1).safeParse(r.jumlah).success) salah(["rincian", "jumlah"]);
    return;
  }
  if (m.jenis_aksi === "gaji") {
    // [rev 3.51] (decision 379) no nota_id, no rujukan_id; rincian = the bayar_gaji payload (slip_ids, tempat); the
    // database sums the slips' totals (nilai_banding)
    if (m.nota_id != null) salah(["nota_id"]);
    if (m.rujukan_id != null) salah(["rujukan_id"]);
    if (m.rincian == null) salah(["rincian"]);
    if (!SlipIdsBayar.safeParse(r.slip_ids).success) salah(["rincian", "slip_ids"]);
    if (!z.enum(["kas", "rekening"]).safeParse(r.tempat).success) salah(["rincian", "tempat"]);
    return;
  }
  if ((JENIS_PERSETUJUAN_PEMBELIAN as readonly string[]).includes(m.jenis_aksi)) {
    // [rev 3.8] a purchase kind: no nota_id, rincian an object, rujukan_id for the reversals only
    if (m.nota_id != null) salah(["nota_id"]);
    if (m.rincian == null) salah(["rincian"]);
    if (PEMBELIAN_SENDIRI.includes(m.jenis_aksi) ? m.rujukan_id != null : m.rujukan_id == null) salah(["rujukan_id"]);
    if (m.jenis_aksi === "pembelian" && !TotalTampil.safeParse(r).success) salah(["rincian", "total_tampil"]);
    if ((m.jenis_aksi === "pembagian_ongkir" || m.jenis_aksi === "bayar_supplier") && !Uang.min(1).safeParse(r.jumlah).success) {
      salah(["rincian", "jumlah"]);
    }
    if (m.jenis_aksi === "koreksi_pembelian" && !z.object({ total_tampil: Uang }).safeParse(r.pengganti).success) {
      salah(["rincian", "pengganti"]);
    }
    return;
  }
  if ((m.jenis_aksi === "koreksi" || m.jenis_aksi === "batalkan") && m.nota_id == null) salah(["nota_id"]);
  if (["kas_keluar", "nota_kertas", "penyesuaian_stok"].includes(m.jenis_aksi) && m.nota_id != null) salah(["nota_id"]);
  if (m.jenis_aksi === "koreksi" && !TotalTampil.safeParse(r.pengganti).success) salah(["rincian", "pengganti"]);
  if (m.jenis_aksi === "kas_keluar" && !Uang.min(1).safeParse(r.jumlah).success) salah(["rincian", "jumlah"]);
  if (!["koreksi", "batalkan", "kas_keluar", "penyesuaian_stok"].includes(m.jenis_aksi) && !TotalTampil.safeParse(r).success) {
    salah(["rincian", "total_tampil"]);
  }
  // [rev 3.9] the paper nota (number and paper date) and the stock adjustment (item, direction, base quantity)
  if (m.jenis_aksi === "nota_kertas") {
    if (!z.string().refine((x) => { const t = x.trim(); return t.length > 0 && t.length <= 40; }).safeParse(r.nomor_kertas).success) {
      salah(["rincian", "nomor_kertas"]);
    }
    if (!Tanggal.safeParse(r.tanggal_kertas).success) salah(["rincian", "tanggal_kertas"]);
  }
  if (m.jenis_aksi === "penyesuaian_stok") {
    if (!Id.safeParse(r.barang_id).success) salah(["rincian", "barang_id"]);
    if (!z.enum(["tambah", "kurang"]).safeParse(r.arah).success) salah(["rincian", "arah"]);
    if (!Qty.safeParse(r.qty).success) salah(["rincian", "qty"]);
    // [rev 3.9] (decision 229) the retur_toqoo flag is approved too: a boolean (null or absent = false), true with tambah only
    if (!z.boolean().nullish().safeParse(r.retur_toqoo).success || (r.retur_toqoo === true && r.arah !== "tambah")) {
      salah(["rincian", "retur_toqoo"]);
    }
  }
  // [rev 3.6] the figure each cart kind approves (compared when the approval is used)
  if (m.jenis_aksi === "diskon" && !Uang.min(1).safeParse(r.jumlah).success) salah(["rincian", "jumlah"]);
  if (m.jenis_aksi === "ongkir" && !Uang.max(100_000_000).safeParse(r.ongkir).success) salah(["rincian", "ongkir"]);
  if (m.jenis_aksi === "harga_manual" && !Id.safeParse(r.satuan_jual_id).success) salah(["rincian", "satuan_jual_id"]);
  if (m.jenis_aksi === "harga_manual" && !Uang.safeParse(r.harga).success) salah(["rincian", "harga"]);
  if (m.jenis_aksi === "tingkat_murah" && !z.enum(["standar", "tukang", "langganan"]).safeParse(r.tingkat_harga).success) {
    salah(["rincian", "tingkat_harga"]);
  }
  if (m.jenis_aksi === "tempo_lewat" && !Id.safeParse(r.pelanggan_id).success) salah(["rincian", "pelanggan_id"]);
  // [rev 3.7] the cart it is asked for: the key the cart will be saved under, and its customer (null = Pelanggan umum)
  if (["harga_manual", "diskon", "ongkir", "tingkat_murah", "tempo_lewat", "nota_kertas"].includes(m.jenis_aksi)) {
    if (!Id.safeParse(r.kunci_perangkat).success) salah(["rincian", "kunci_perangkat"]);
    if (r.pelanggan_id != null && !Id.safeParse(r.pelanggan_id).success) salah(["rincian", "pelanggan_id"]);
  }
});

/** putuskan_persetujuan (jalur S: built by the PIN function, never sent by a device). */
export const MuatanPutuskanPersetujuan = z.object({
  versi: Versi, permintaan_id: Id, keputusan: z.enum(["disetujui", "ditolak"]), cara: z.enum(["pin_di_kasir", "ponsel"]),
  catatan: TeksNull(200).optional(),
});

export const MuatanKoreksiNota = z.object({
  versi: Versi, nota_id: Id, alasan: Teks(200).refine((s) => s.trim().length > 0), persetujuan_id: Id,
  pengganti: PenggantiNota,
  selisih: z.union([z.object({
    metode: z.enum(["tunai", "transfer", "tempo"]), uang_diterima: z.union([Uang, z.null()]).optional(),
    referensi: TeksNull(100).optional(),
  }).refine((s) => s.metode === "tunai" || s.uang_diterima == null, { path: ["uang_diterima"] })
    .refine((s) => s.metode === "transfer" || s.referensi == null, { path: ["referensi"] }), z.null()]).optional(),
});

export const MuatanBatalkanNota = z.object({
  versi: Versi, nota_id: Id, alasan: Teks(200).refine((s) => s.trim().length > 0), persetujuan_id: Id,
  pengembalian: z.union([z.object({ metode: z.enum(["tunai", "transfer"]), referensi: TeksNull(100).optional() })
    .refine((s) => s.metode === "transfer" || s.referensi == null, { path: ["referensi"] }), z.null()]).optional(),
});

// ---- Supplier and Pembelian (4.5 rows, 4.6, 4.7, 4.8) -------------------------------------------------

const Alasan = Teks(200).refine((s) => s.trim().length > 0);
const AlasanBoleh = TeksNull(200).optional();
/** An NPWP as the reader takes it: blank or null = none; else 15 or 16 digits once '-', '.' and spaces are dropped. */
const Npwp = z.union([z.string().refine((s) => {
  const d = s.replace(/[-.  ]/g, "");
  return d === "" || /^[0-9]{15,16}$/.test(d);
}), z.null()]);
/** A Faktur Pajak number: 13 to 20 digits once '-', '.' and white space are dropped. */
const NomorFaktur = z.string().refine((s) => /^[0-9]{13,20}$/.test(s.replace(/[-.\s ]/g, "")));
const BoolNull = z.union([z.boolean(), z.null()]);
const TeksIsi = (maks: number) => z.string().refine((s) => { const t = s.trim(); return t.length > 0 && t.length <= maks; });

const SupplierForm = z.object({
  id: IdAtauNull.optional(), nama: TeksIsi(100).optional(), npwp: Npwp.optional(), pkp: BoolNull.optional(),
  harga_termasuk_ppn: BoolNull.optional(), alamat: TeksNull(200).optional(), telepon: TeksNull(40).optional(),
  catatan: TeksNull(200).optional(), tempo_hari: z.union([z.number().int().min(0).max(365), z.null()]).optional(),
  ekspedisi: z.boolean().optional(), aktif: z.boolean().optional(),
}).refine((s) => s.id != null || s.nama !== undefined, { path: ["nama"] });
export const MuatanSimpanSupplier = z.object({ versi: Versi, supplier: SupplierForm });

export const MuatanSimpanSyaratSupplier = z.object({
  versi: Versi, supplier_id: Id, tempo_hari: z.number().int().min(0).max(365), catatan: TeksNull(200).optional(),
});

export const MuatanImporSupplier = z.object({
  versi: Versi, batch_impor: Teks(100).refine((s) => s.trim().length > 0),
  // A..H of templat-barang sheet Supplier, and I (Catatan, read only for the CONTOH marker); nothing past I
  supplier: z.array(Baris(HURUF("i"), { j: z.never().optional() })).optional(),
});

/** A bill: a purchase or a freight split, exactly one. */
const Tagihan = z.object({ pembelian_id: IdAtauNull.optional(), pembagian_ongkir_id: IdAtauNull.optional() })
  .refine((t) => (t.pembelian_id == null) !== (t.pembagian_ongkir_id == null), { path: ["pembelian_id"] });
const TagihanJumlah = z.object({ pembelian_id: IdAtauNull.optional(), pembagian_ongkir_id: IdAtauNull.optional(), jumlah: Uang.min(1) })
  .refine((t) => (t.pembelian_id == null) !== (t.pembagian_ongkir_id == null), { path: ["pembelian_id"] });

const FakturMasukan = z.object({
  nomor_faktur: NomorFaktur, tanggal_faktur: Tanggal, dpp: Uang, ppn: Uang, npwp_penjual: Npwp.optional(),
});
const KasTunai = z.object({ mutasi_uang_id: Id, jumlah: Uang.min(1) });
const BayarLampiran = z.object({ tempat: z.enum(["laci", "rekening"]), jumlah: Uang.min(1), referensi: TeksNull(100).optional() });

export const BarisPembelianMuatan = z.object({ barang_id: Id, satuan_jual_id: Id, qty: Qty, harga_satuan: Uang });
/** [rev 3.50] (decision 358) A purchase line may name the PO line it receives (po_baris_id; only with the purchase's
 *  po_id, else MUATAN_TIDAK_VALID {kolom: 'baris[i].po_baris_id'}). Optional: older app versions send none. */
export const BarisPembelianRealisasiMuatan = BarisPembelianMuatan.extend({ po_baris_id: IdAtauNull.optional() });
/** simpan_pembelian (4.6). The device never sends a cost, tax figure, layer or number of its own.
 *  [rev 3.50] (decision 358) po_id: the approved purchase order this purchase realises (optional). */
export const MuatanSimpanPembelian = z.object({
  versi: Versi, supplier_id: Id, supplier_pkp: BoolNull.optional(), nomor_nota: TeksIsi(60), tanggal_nota: Tanggal,
  tanggal_terima: Tanggal, cara_bayar: z.enum(["tunai", "tempo"]), jatuh_tempo: z.union([Tanggal, z.null()]).optional(),
  harga_termasuk_ppn: z.boolean(), total_tampil: Uang, catatan: TeksNull(200).optional(),
  dokumen_lain_dikonfirmasi: z.boolean().optional(), persetujuan_id: IdAtauNull.optional(), po_id: IdAtauNull.optional(),
  baris: z.array(BarisPembelianRealisasiMuatan).min(1).max(150),
  faktur: z.union([FakturMasukan, z.null()]).optional(),
  kas_tunai: z.union([z.array(KasTunai).max(50), z.null()]).optional(),
  bayar: z.union([BayarLampiran, z.null()]).optional(),
});

/** A Koreksi replacement: a simpan_pembelian payload without versi and bayar. */
export const PenggantiPembelian = MuatanSimpanPembelian.omit({ versi: true, bayar: true })
  .extend({ versi: z.null().optional(), bayar: z.null().optional() });

/** catat_faktur_masukan (4.6). [rev 3.48] (decision 336) 'dibatalkan' may name the faktur the user means
 *  (faktur_masukan_id): the database then cancels only that one (FAKTUR_SUDAH_DIGANTI when it no longer stands). Optional:
 *  older app versions send none. On 'diterima' it is an unknown key, ignored (4.3). */
export const MuatanCatatFakturMasukan = z.discriminatedUnion("jenis", [
  FakturMasukan.extend({ jenis: z.literal("diterima") }),
  z.object({ jenis: z.literal("dibatalkan"), faktur_masukan_id: IdAtauNull.optional() }),
]).and(z.object({
  versi: Versi, pembelian_id: IdAtauNull.optional(), pembagian_ongkir_id: IdAtauNull.optional(), alasan: AlasanBoleh,
})).refine((m) => (m.pembelian_id == null) !== (m.pembagian_ongkir_id == null), { path: ["pembelian_id"] });

/** [rev 3.48] cek_faktur_masukan (4.6): the check of the standing faktur row; catatan is required on 'beda', and on
 *  'cocok' when the database sees a difference (ALASAN_WAJIB {kolom: 'catatan'}; only the database knows that case). */
export const MuatanCekFakturMasukan = z.object({
  versi: Versi, faktur_masukan_id: Id, hasil: z.enum(["cocok", "beda"]), catatan: TeksNull(200).optional(),
}).refine((m) => m.hasil !== "beda" || (m.catatan ?? "").trim() !== "", { path: ["catatan"] });

/** [rev 3.50] simpan_po (4.6 "Purchase order", decision 354): a purchase order of the store; the lines as a purchase
 *  line is typed (the unit bought and its price incl. or excl. PPN per harga_termasuk_ppn). The database numbers it,
 *  computes the estimate total and, for the owner, approves it at once. No total, number or date from the device. */
export const MuatanSimpanPo = z.object({
  versi: Versi, supplier_id: Id, harga_termasuk_ppn: z.boolean(), catatan: z.union([TeksSql(200), z.null()]).optional(),
  baris: z.array(BarisPembelianMuatan).min(1).max(150),
});
/** [rev 3.50] putuskan_po (decision 354): the owner approves or rejects a waiting PO; no expiry. */
export const MuatanPutuskanPo = z.object({
  versi: Versi, po_id: Id, keputusan: z.enum(["disetujui", "ditolak"]), catatan: z.union([TeksSql(200), z.null()]).optional(),
});
/** [rev 3.50] batalkan_po (before anything is received) and tutup_po (an approved PO whose rest is not coming): alasan
 *  required (ALASAN_WAJIB {kolom: 'alasan'}). */
export const MuatanBatalkanPo = z.object({
  versi: Versi, po_id: Id, alasan: TeksSql(200).refine((s) => potongSpasi(s) !== ""),
});
export const MuatanTutupPo = MuatanBatalkanPo;

export const MuatanKoreksiPembelian = z.object({
  versi: Versi, pembelian_id: Id, alasan: Alasan, persetujuan_id: Id, pengganti: PenggantiPembelian,
});

export const MuatanBatalkanPembelian = z.object({ versi: Versi, pembelian_id: Id, alasan: Alasan, persetujuan_id: Id });

export const MuatanSimpanPembagianOngkir = z.object({
  versi: Versi, supplier_id: Id, nomor_tagihan: TeksIsi(60), tanggal_tagihan: Tanggal, jumlah: Uang.min(1),
  ppn_tertera: z.union([Uang, z.null()]).optional(), metode: z.union([z.enum(["volume", "nilai", "qty"]), z.null()]).optional(),
  cara_bayar: z.enum(["tunai", "tempo"]), jatuh_tempo: z.union([Tanggal, z.null()]).optional(), catatan: TeksNull(200).optional(),
  dokumen_lain_dikonfirmasi: z.boolean().optional(), persetujuan_id: IdAtauNull.optional(),
  baris_pembelian_id: z.array(Id).min(1).max(300).optional(), pembelian_id: z.array(Id).min(1).max(300).optional(),
  faktur: z.union([FakturMasukan, z.null()]).optional(),
  kas_tunai: z.union([z.array(KasTunai).max(50), z.null()]).optional(),
  bayar: z.union([BayarLampiran, z.null()]).optional(),
}).refine((m) => (m.baris_pembelian_id === undefined) !== (m.pembelian_id === undefined), { path: ["baris_pembelian_id"] })
  .refine((m) => m.ppn_tertera == null || m.ppn_tertera <= m.jumlah, { path: ["ppn_tertera"] })
  .refine((m) => { const a = m.baris_pembelian_id ?? m.pembelian_id ?? []; return new Set(a).size === a.length; }, { path: ["baris_pembelian_id"] });

export const MuatanBatalkanPembagianOngkir = z.object({ versi: Versi, pembagian_ongkir_id: Id, alasan: Alasan, persetujuan_id: Id });

export const MuatanKaitkanKasPembelian = z.object({
  versi: Versi, mutasi_uang_id: Id, pembelian_id: IdAtauNull.optional(), pembagian_ongkir_id: IdAtauNull.optional(), jumlah: Uang.min(1),
}).refine((m) => (m.pembelian_id == null) !== (m.pembagian_ongkir_id == null), { path: ["pembelian_id"] });

/** [rev 3.49] (decision 342) tempat 'kas' (the office cash): the pemilik and the admin only (a senior is refused PERAN_TIDAK_BOLEH). */
export const MuatanBayarSupplier = z.object({
  versi: Versi, supplier_id: Id, tempat: z.enum(["laci", "rekening", "kas"]), jumlah: Uang, referensi: TeksNull(100).optional(),
  catatan: TeksNull(200).optional(), persetujuan_id: IdAtauNull.optional(),
  alokasi: z.union([z.array(TagihanJumlah).max(200), z.null()]).optional(),
  kredit: z.union([z.array(z.object({ dari: Tagihan, ke: Tagihan, jumlah: Uang.min(1) })).max(50), z.null()]).optional(),
}).refine((m) => (m.alokasi ?? []).reduce((s, a) => s + a.jumlah, 0) === m.jumlah, { path: ["alokasi"], message: "BAYAR_ALOKASI_TIDAK_SAMA" })
  .refine((m) => m.jumlah > 0 || (m.kredit ?? []).length > 0, { path: ["jumlah"] })
  .refine((m) => { const k = (m.alokasi ?? []).map((a) => a.pembelian_id ?? a.pembagian_ongkir_id); return new Set(k).size === k.length; },
    { path: ["alokasi"] });

export const MuatanBatalkanPembayaranSupplier = z.object({
  versi: Versi, pembayaran_supplier_id: Id, alasan: Alasan, persetujuan_id: Id,
  tarik: z.union([z.array(TagihanJumlah).min(1).max(200), z.null()]).optional(),
});

export const MuatanPutuskanPpnMasukan = z.object({
  versi: Versi, pembelian_id: IdAtauNull.optional(), pembagian_ongkir_id: IdAtauNull.optional(),
  jenis: z.enum(["dibebankan", "dikreditkan", "pembalikan"]), keputusan_id: IdAtauNull.optional(), alasan: Alasan,
}).refine((m) => (m.pembelian_id == null) !== (m.pembagian_ongkir_id == null), { path: ["pembelian_id"] })
  .refine((m) => m.jenis !== "pembalikan" || m.keputusan_id != null, { path: ["keputusan_id"] });

// ---- the rest of the cashier core (4.5 rows "by Sat 26 Dec"): paper nota, stock adjustment, opening load ----

/** simpan_nota_kertas: the paper's number and date, the nota_kertas approval, and a simpan_nota payload without versi. */
export const MuatanSimpanNotaKertas = z.object({
  versi: Versi, nomor_kertas: TeksIsi(40), tanggal_kertas: Tanggal, persetujuan_id: Id,
  nota: MuatanSimpanNota.omit({ versi: true }),
});

/** One part of a two-store cart: its store and a simpan_nota payload without versi (a part with versi is refused). */
export const BagianKeranjang = MuatanSimpanNota.omit({ versi: true }).extend({ toko_id: Id, versi: z.never().optional() });
/** simpan_keranjang (4.5): exactly two parts of two different stores, saved as two notas, both or none. The envelope
 * store must be one of the two (checked by the database, KERANJANG_TIDAK_VALID). */
export const MuatanSimpanKeranjang = z.object({
  versi: Versi, keranjang_id: Id, bagian: z.array(BagianKeranjang).length(2),
}).refine((m) => m.bagian.length !== 2 || m.bagian[0]?.toko_id !== m.bagian[1]?.toko_id, { path: ["bagian"], message: "KERANJANG_TIDAK_VALID" });

/** sesuaikan_stok: base units; biaya_satuan (pemilik only) and retur_toqoo with tambah only. */
export const MuatanSesuaikanStok = z.object({
  versi: Versi, barang_id: Id, arah: z.enum(["tambah", "kurang"]), qty: Qty, alasan: Alasan,
  biaya_satuan: z.union([Uang, z.null()]).optional(), retur_toqoo: z.boolean().optional(), persetujuan_id: Id,
}).refine((m) => m.biaya_satuan == null || m.arah === "tambah", { path: ["biaya_satuan"] })
  .refine((m) => !m.retur_toqoo || m.arah === "tambah", { path: ["retur_toqoo"] });

/** The batch fields of muat_saldo_awal; the rows by jenis. The row rules (dates, duplicates, lengths, the
 * quantity rule) are the database's (BARIS_TIDAK_VALID); these are the readers' shapes. */
const BatchSaldoAwal = {
  versi: Versi, nomor_batch: TeksIsi(40), berkas_sha256: z.string().refine((x) => /^[0-9a-fA-F]{64}$/.test(x.trim())),
  tanggal: Tanggal, jumlah_baris: z.number().int().min(0).max(1_000_000), total_nilai: Uang,
  /** [rev 3.11] (decision 250) 1..200 characters after trimming spaces (the SQL's btrim); absent or null = none ("Opname <id>" from the tool) */
  catatan: z.union([z.string().refine((x) => { const t = x.replace(/^ +| +$/g, ""); return t.length >= 1 && t.length <= 200; }), z.null()]).optional(),
};
const NoBaris = z.number().int().min(1).max(1_000_000);
const nomorUnik = (baris: { no: number }[]) => new Set(baris.map((b) => b.no)).size === baris.length;
export const MuatanMuatSaldoAwal = z.discriminatedUnion("jenis", [
  z.object({ ...BatchSaldoAwal, jenis: z.literal("stok"), baris: z.array(z.object({
    no: NoBaris, kode_barang: TeksIsi(200), qty: Qty, biaya_satuan: Uang, tanggal_masuk: z.union([Tanggal, z.null()]).optional(),
  })) }),
  z.object({ ...BatchSaldoAwal, jenis: z.literal("piutang_awal"), baris: z.array(z.object({
    no: NoBaris, kode_pelanggan: TeksIsi(200), nomor_asal: TeksIsi(1000), tanggal_asal: Tanggal, jatuh_tempo: Tanggal, jumlah: Uang,
    catatan: TeksNull(10000).optional(),
  })) }),
  // [rev 3.9] (decision 234) the float is capped as buka_sesi_kas caps it
  z.object({ ...BatchSaldoAwal, jenis: z.literal("modal_awal"),
    baris: z.array(z.object({ no: NoBaris, jumlah: Uang.max(100_000_000) })).length(1) }),
]).refine((m) => nomorUnik(m.baris), { path: ["baris"] });

// ---- the stock count and the count links (4.9, 7.6; rows "by Sun 27 Dec") ----

/** An area list: 1..50 names, each 1..40 characters after trimming, none repeated after trimming (AREA_TIDAK_VALID). */
const DaftarArea = z.array(z.string()).min(1).max(50).refine((a) => {
  const t = a.map((x) => x.trim());
  return t.every((x) => x.length > 0 && x.length <= 40) && new Set(t).size === t.length;
});
/** An instant as ISO 8601 text with its zone (Z or ±hh:mm), as toISOString() writes it, from 2000 up to 2100
 *  (the database's _m_waktu). */
export const Waktu = z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]{1,6})?)?(Z|[+-][0-9]{2}:[0-9]{2})$/)
  .refine((s) => {
    // Date.parse rolls 30 February over to March; PostgreSQL refuses it
    const [y, mo, d] = s.slice(0, 10).split("-").map(Number) as [number, number, number];
    const t = Date.parse(s);
    return mo >= 1 && mo <= 12 && d >= 1 && d <= new Date(Date.UTC(y, mo, 0)).getUTCDate()
      && t >= Date.UTC(2000, 0, 1) && t < Date.UTC(2100, 0, 1);
  });
/** A keyed HMAC-SHA256 in lower-case hex (7.6). */
export const Hash = z.string().regex(/^[0-9a-f]{64}$/);
/** A count quantity: as Qty, but "0" is allowed (looked, found none). */
export const QtyHitung = z.string().regex(/^[0-9]{1,11}(\.[0-9]{1,3})?$/);

/** mulai_opname: one count per store at a time; 'awal' only on a store with no stock movement. */
export const MuatanMulaiOpname = z.object({
  versi: Versi, jenis: z.enum(["stok", "awal"]), lengkap: z.boolean().optional(), area: DaftarArea, judul: TeksIsi(60),
  catatan: TeksNull(500).optional(),
});

/** buat_tautan_hitung (jalur SV, from buatTautanHitung): only the code's hash travels. */
export const MuatanBuatTautanHitung = z.object({
  versi: Versi, stok_opname_id: Id, nama_penghitung: TeksIsi(40), area: DaftarArea, hitung_ulang: z.boolean().optional(),
  ikat_ponsel: z.boolean().optional(), kode_hash: Hash, berlaku_sampai: z.union([Waktu, z.null()]).optional(),
});

export const MuatanTarikTautanHitung = z.object({ versi: Versi, tautan_hitung_id: Id });

/** buka_tautan_hitung (jalur H): both fields filled by the function tautanHitung. */
export const MuatanBukaTautanHitung = z.object({ versi: Versi, tautan_hitung_id: Id, perangkat_hash: Hash });

export const BarisHitungMuatan = z.object({
  barang_id: Id, satuan_jual_id: Id, qty: QtyHitung, area: TeksIsi(200), diketik_pada: Waktu,
});
/** [rev 3.56] Server time minus phone time in whole milliseconds, measured when the link was opened; at most 24 hours. */
export const SELISIH_JAM_MAKS_MS = 86_400_000;
export const SelisihJam = z.union([z.number().int().min(-SELISIH_JAM_MAKS_MS).max(SELISIH_JAM_MAKS_MS), z.null()]).optional();
/** kirim_hitung (jalur H): 1..1,500 rows (BARIS_HITUNG_TERLALU_BANYAK above). [rev 3.56] selisih_jam_ms is absent from
 *  a page loaded before that revision. */
export const MuatanKirimHitung = z.object({
  versi: Versi, tautan_hitung_id: Id, perangkat_hash: Hash, waktu_kirim_ponsel: Waktu, selisih_jam_ms: SelisihJam,
  baris: z.array(BarisHitungMuatan).min(1).max(1500),
});

/** [rev 3.21] (decision 291) kirim_hitung_pc (J, jalur D): counts typed on the PC by a member of the store, for one
 *  count that is 'dibuka'. qty in the item's base unit, or [rev 3.22] (decision 292) in the selling unit satuan_jual_id
 *  names (optional; absent or null = the base unit), for items with no selling unit in the base unit; area one of the count's areas; catatan trimmed, up to 80
 *  characters (blank or null = none). 1..1,500 rows. */
/** [rev 3.21] (decision 291) The longest note of a row counted on the PC (kirim_hitung_pc), in characters after trimming. */
export const CATATAN_HITUNG_PC_MAKS = 80;
/** [rev 3.56] The largest umur_ms: 7 days. A row at it may be older, so the database marks its time as uncertain. */
export const UMUR_HITUNG_PC_MAKS_MS = 604_800_000;
/** [rev 3.56] The count time of a row, at most one of: diketik_pada, an untouched prefilled row's earlier count time as read;
 *  umur_ms, how long before the press of "Kirim" the row was last edited. Neither (an older page) = the call's time.
 *  waktu_ragu (absent or null = false): the PC cannot say when the row was counted (its clock was corrected after the edit):
 *  the time stays as computed and the row is marked waktu_disesuaikan. */
export const BarisHitungPcMuatan = z.object({
  barang_id: Id, satuan_jual_id: IdAtauNull.optional(), qty: QtyHitung, area: TeksIsi(200),
  catatan: z.union([z.string().refine((s) => [...s.trim()].length <= CATATAN_HITUNG_PC_MAKS), z.null()]).optional(),
  diketik_pada: Waktu.nullable().optional(), umur_ms: z.number().int().min(0).max(UMUR_HITUNG_PC_MAKS_MS).nullable().optional(),
  waktu_ragu: z.boolean().nullable().optional(),
}).refine((r) => (r.diketik_pada ?? null) === null || (r.umur_ms ?? null) === null, { path: ["umur_ms"] });
/** [rev 3.56] waktu_kirim_pc (optional): the PC's clock at the press; over 2 minutes from the call marks the umur_ms rows.
 *  [rev 3.22] (decision 292) berlaku_sebelum (optional): per area of the call, the link whose rows counted for it when the
 *  sheet was started (null = none). The database refuses TAUTAN_AREA_BENTROK when an area was counted again meanwhile;
 *  its keys must be exactly the call's areas (MUATAN_TIDAK_VALID otherwise, checked by the database). */
export const MuatanKirimHitungPc = z.object({
  versi: Versi, stok_opname_id: Id, baris: z.array(BarisHitungPcMuatan).min(1).max(1500),
  berlaku_sebelum: z.record(z.string(), IdAtauNull).optional(), waktu_kirim_pc: Waktu.nullable().optional(),
});

export const MuatanTutupHitungOpname = z.object({ versi: Versi, stok_opname_id: Id, buka_lagi: z.boolean().optional() });

/** setujui_opname: tidak_dihitung only on a full stock count, each item once; area_kosong as an area list. */
export const MuatanSetujuiOpname = z.object({
  versi: Versi, stok_opname_id: Id,
  tidak_dihitung: z.array(z.object({ barang_id: Id, pilihan: z.literal("nol") })).optional(),
  catatan: TeksNull(500).optional(),
  /** [rev 3.10] (decision 247) the count's areas declared empty at approval; [] or absent = none */
  area_kosong: z.union([z.array(z.string()).length(0), DaftarArea]).nullable().optional(),
}).refine((m) => new Set((m.tidak_dihitung ?? []).map((t) => t.barang_id.toLowerCase())).size === (m.tidak_dihitung ?? []).length,
  { path: ["tidak_dihitung"] });

export const MuatanBatalkanOpname = z.object({ versi: Versi, stok_opname_id: Id, alasan: Alasan });

// ---- the Coretax record of a faktur nota (4.5 row catat_coretax, 2.3.17) ----

/** A length in characters (code points), as SQL char_length counts: an emoji is one, not two UTF-16 units. */
const panjangKarakter = (s: string): number => [...s].length;
/** [rev 3.26] (decision 298) The Coretax number: no whitespace of any kind anywhere (not trimmed), 1..40
 *  characters. JS `\s` is the whitespace set the SQL action lists character by character. */
const NomorCoretax = z.string().refine((s) => !/\s/.test(s) && panjangKarakter(s) >= 1 && panjangKarakter(s) <= 40);
/** The Coretax status: 1..40 characters after `trim()`, whose set is the same JS `\s` the SQL trims. */
const StatusCoretax = z.string().refine((s) => { const n = panjangKarakter(s.trim()); return n >= 1 && n <= 40; });
/** A YYYY-MM-DD date that exists in the calendar (year 0001 or later), as the SQL _m_tanggal round trip. */
const TanggalKalender = Tanggal.refine((s) => {
  const [y, m, d] = s.split("-").map(Number) as [number, number, number];
  const t = new Date(0);
  t.setUTCFullYear(y, m - 1, d);
  return y >= 1 && t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
});

/** catat_coretax (P): the faktur number, date and status typed from Coretax. [rev 3.26] (decision 298) zod and the
 *  database accept the same payload shapes (db/tests/coretax.test.ts checks both). The database alone also refuses
 *  a date after today (MUATAN_TIDAK_VALID {kolom: 'coretax_tanggal', sebab: 'masa_depan'}) or before the nota's
 *  date (sebab 'sebelum_nota'), and an eceran nota (NOTA_BUKAN_FAKTUR): the device does not know them. */
export const MuatanCatatCoretax = z.object({
  versi: Versi, nota_id: Id, coretax_nomor: NomorCoretax, coretax_tanggal: TanggalKalender, coretax_status: StatusCoretax,
});

/** The schema of each action whose body exists; the others are added with their bodies. */
export const MUATAN: Partial<Record<Aksi, z.ZodType>> = {
  buka_sesi_kas: MuatanBukaSesiKas,
  simpan_toko: MuatanSimpanToko,
  tambah_pengaturan_pajak: MuatanTambahPengaturanPajak,
  simpan_barang: MuatanSimpanBarang,
  ubah_harga: MuatanUbahHarga,
  impor_barang: MuatanImporBarang,
  simpan_pelanggan: MuatanSimpanPelanggan,
  simpan_syarat_pelanggan: MuatanSimpanSyaratPelanggan,
  simpan_proyek: MuatanSimpanProyek,
  impor_pelanggan: MuatanImporPelanggan,
  ubah_keanggotaan: MuatanUbahKeanggotaan,
  simpan_pengguna: MuatanSimpanPengguna,
  simpan_pin: MuatanSimpanPin,
  catat_coba_pin: MuatanCatatCobaPin,
  simpan_nota: MuatanSimpanNota,
  simpan_keranjang: MuatanSimpanKeranjang,
  tutup_sesi_kas: MuatanTutupSesiKas,
  catat_kas_masuk: MuatanCatatKasMasuk,
  catat_kas_keluar: MuatanCatatKasKeluar,
  catat_uang_pemilik: MuatanCatatUangPemilik,
  pindah_uang: MuatanPindahUang,
  catat_biaya: MuatanCatatBiaya,
  batalkan_biaya: MuatanBatalkanBiaya,
  simpan_kategori_biaya: MuatanSimpanKategoriBiaya,
  tandai_kategori_biaya: MuatanTandaiKategoriBiaya,
  simpan_aset_tetap: MuatanSimpanAsetTetap,
  lepas_aset_tetap: MuatanLepasAsetTetap,
  simpan_pinjaman: MuatanSimpanPinjaman,
  simpan_saldo_awal_neraca: MuatanSimpanSaldoAwalNeraca,
  setor_bank: MuatanSetorBank,
  terima_pembayaran_tempo: MuatanTerimaPembayaranTempo,
  minta_cetak: MuatanMintaCetak,
  tandai_cetak: MuatanTandaiCetak,
  tahan_nota: MuatanTahanNota,
  lanjutkan_nota_ditahan: MuatanLanjutkanNotaDitahan,
  minta_persetujuan: MuatanMintaPersetujuan,
  putuskan_persetujuan: MuatanPutuskanPersetujuan,
  koreksi_nota: MuatanKoreksiNota,
  batalkan_nota: MuatanBatalkanNota,
  simpan_supplier: MuatanSimpanSupplier,
  simpan_syarat_supplier: MuatanSimpanSyaratSupplier,
  impor_supplier: MuatanImporSupplier,
  simpan_pembelian: MuatanSimpanPembelian,
  catat_faktur_masukan: MuatanCatatFakturMasukan,
  cek_faktur_masukan: MuatanCekFakturMasukan,
  simpan_po: MuatanSimpanPo,
  putuskan_po: MuatanPutuskanPo,
  batalkan_po: MuatanBatalkanPo,
  tutup_po: MuatanTutupPo,
  simpan_karyawan: MuatanSimpanKaryawan,
  simpan_slip_gaji: MuatanSimpanSlipGaji,
  batalkan_slip_gaji: MuatanBatalkanSlipGaji,
  bayar_gaji: MuatanBayarGaji,
  bayar_komisi: MuatanBayarKomisi,
  batalkan_bayar_komisi: MuatanBatalkanBayarKomisi,
  koreksi_pembelian: MuatanKoreksiPembelian,
  batalkan_pembelian: MuatanBatalkanPembelian,
  simpan_pembagian_ongkir: MuatanSimpanPembagianOngkir,
  batalkan_pembagian_ongkir: MuatanBatalkanPembagianOngkir,
  kaitkan_kas_pembelian: MuatanKaitkanKasPembelian,
  bayar_supplier: MuatanBayarSupplier,
  batalkan_pembayaran_supplier: MuatanBatalkanPembayaranSupplier,
  putuskan_ppn_masukan: MuatanPutuskanPpnMasukan,
  simpan_nota_kertas: MuatanSimpanNotaKertas,
  sesuaikan_stok: MuatanSesuaikanStok,
  muat_saldo_awal: MuatanMuatSaldoAwal,
  mulai_opname: MuatanMulaiOpname,
  buat_tautan_hitung: MuatanBuatTautanHitung,
  tarik_tautan_hitung: MuatanTarikTautanHitung,
  buka_tautan_hitung: MuatanBukaTautanHitung,
  kirim_hitung: MuatanKirimHitung,
  kirim_hitung_pc: MuatanKirimHitungPc,
  tutup_hitung_opname: MuatanTutupHitungOpname,
  setujui_opname: MuatanSetujuiOpname,
  batalkan_opname: MuatanBatalkanOpname,
  catat_coretax: MuatanCatatCoretax,
};

/** The envelope route C receives (7.3 step 3), for the actions in `aksi`. */
export const permintaanRuteC = <A extends readonly [string, ...string[]]>(aksi: A) => z.object({
  aksi: z.enum(aksi), toko: Id, kunci: Id, muatan: z.record(z.string(), z.unknown()),
});
