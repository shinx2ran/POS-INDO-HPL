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

export const MuatanSimpanToko = z.object({
  versi: Versi,
  nama: Teks(100), nama_nota: Teks(100), npwp: z.union([z.string().regex(/^[0-9]{16}$/), z.null()]),
  alamat: TeksNull(250), telepon: TeksNull(40), rekening_bank: TeksNull(200),
  awalan_nota: z.string().regex(/^[A-Z0-9]{2,5}$/), mulai_jual: Tanggal,
  modal_awal_default: Uang.max(100_000_000), batas_persetujuan_senior: Uang, batas_kas_keluar_bebas: Uang,
  batas_diskon_bebas: Uang, batas_diskon_bebas_persen: z.number().int().min(0).max(100),
  batas_ongkir_bebas: Uang.max(100_000_000), ongkir_cepat: Uang.max(100_000_000),
  stok_minus: z.enum(["peringatan", "blokir"]), salinan_cetak: z.number().int().min(1).max(5),
  kunci_layar_menit: z.number().int().min(1).max(60), bayar_campur_boleh: z.literal(false),
  transfer_aktif: z.boolean(), tempo_aktif: z.boolean(), laporan_pemilik_saja: z.boolean(),
  pembelian_oleh_senior: z.boolean(),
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
  kode_transaksi_default: z.string().regex(/^[0-9]{2}$/).optional(),
  ppn_ongkir_dikreditkan: z.boolean().optional(),
  catatan: TeksNull(200).optional(),
  berlaku_surut: z.literal(false).optional(),
});

const BarangForm = z.object({
  id: IdAtauNull, kode: Kode, nama: Teks(100), kategori: Teks(40), satuan_dasar: Teks(20),
  tebal_mm: z.union([Desimal, z.null()]), ukuran_lembar: TeksNull(40), volume_m3: z.union([Desimal, z.null()]),
  stok_minimum: z.union([Bulat, z.null()]), kode_barang_djp: TeksNull(20), supplier_utama_id: IdAtauNull,
  qty_pecahan_boleh: z.boolean(), aktif: z.boolean(),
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
  barang: z.array(Baris(HURUF("m"))).optional(),
  // A..F and H (Catatan, read only for the CONTOH marker); G (Harga modal) is never sent (rev 3.4): the
  // SQL refuses the whole call when a row carries it, and so does this schema
  satuan_harga: z.array(Baris([...HURUF("f"), "h"], { g: z.never().optional() })).optional(),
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
  peran: z.enum(["pemilik", "kasir_senior", "kasir", "konsultan"]).optional(), aktif: z.boolean().optional(),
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
  harga_manual: z.union([z.object({ harga: Uang, persetujuan_id: IdAtauNull.optional() }), z.null()]).optional(),
});
export const PembayaranNotaMuatan = z.object({
  metode: z.enum(["tunai", "transfer", "tempo"]), jumlah: Uang.min(1),
  uang_diterima: z.union([Uang, z.null()]).optional(), referensi: TeksNull(100).optional(),
}).refine((p) => p.metode === "tunai" || p.uang_diterima == null, { path: ["uang_diterima"] })
  .refine((p) => p.metode === "transfer" || p.referensi == null, { path: ["referensi"] });

/** simpan_nota (5.1). The device never sends a price (except an approved manual one), tax, cost, number, date or time. */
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
  komisi: z.union([z.object({ penerima_id: Id, jumlah: Uang.min(1) }), z.null()]).optional(),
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

export const MuatanCatatKasMasuk = z.object({
  versi: Versi, jenis: z.literal("kas_masuk_lain").optional(), jumlah: Uang.min(1), catatan: Teks(200).min(1),
});

export const MuatanCatatKasKeluar = z.object({
  versi: Versi,
  jenis: z.enum(["biaya", "pembelian_tunai", "prive", "komisi_dibayar", "pengembalian", "kas_keluar_lain"]),
  tempat: z.enum(["laci", "rekening"]).optional(), utang_supplier_lama: z.boolean().optional(),
  jumlah: Uang.min(1), catatan: Teks(200).min(1), persetujuan_id: IdAtauNull.optional(), retur_toqoo: z.boolean().optional(),
}).refine((m) => !m.utang_supplier_lama || (m.jenis === "kas_keluar_lain" && m.catatan.trim().length >= 5), { path: ["utang_supplier_lama"] })
  .refine((m) => !m.retur_toqoo || m.jenis === "pengembalian", { path: ["retur_toqoo"] })
  .refine((m) => m.tempat !== "rekening" || ["biaya", "prive", "komisi_dibayar", "kas_keluar_lain"].includes(m.jenis), { path: ["tempat"] });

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
  "batalkan_pembayaran_supplier", "pembelian", "pembagian_ongkir", "bayar_supplier", "pajak_surut"] as const;
/** The kinds minta_persetujuan takes now (their using actions exist). */
export const JENIS_PERSETUJUAN_KASIR = ["koreksi", "batalkan", "harga_manual", "diskon", "ongkir", "tingkat_murah", "tempo_lewat",
  "kas_keluar"] as const;

/** A Koreksi replacement: a simpan_nota payload without versi and pembayaran (the database settles the money). */
export const PenggantiNota = MuatanSimpanNota.omit({ versi: true, pembayaran: true }).extend({ pembayaran: z.never().optional() });

const TotalTampil = z.object({ total_tampil: Uang.min(1) });
export const MuatanMintaPersetujuan = z.object({
  versi: Versi, jenis_aksi: z.enum(JENIS_PERSETUJUAN_KASIR), nota_id: IdAtauNull.optional(), alasan: Teks(200).refine((s) => s.trim().length > 0),
  rincian: z.union([z.record(z.string(), z.unknown()), z.null()]).optional(),
}).superRefine((m, c) => {
  const r = (m.rincian ?? {}) as Record<string, unknown>;
  const salah = (path: (string | number)[]) => c.addIssue({ code: "custom", path, message: "MUATAN_TIDAK_VALID" });
  if ((m.jenis_aksi === "koreksi" || m.jenis_aksi === "batalkan") && m.nota_id == null) salah(["nota_id"]);
  if (m.jenis_aksi === "kas_keluar" && m.nota_id != null) salah(["nota_id"]);
  if (m.jenis_aksi === "koreksi" && !TotalTampil.safeParse(r.pengganti).success) salah(["rincian", "pengganti"]);
  if (m.jenis_aksi === "kas_keluar" && !Uang.min(1).safeParse(r.jumlah).success) salah(["rincian", "jumlah"]);
  if (!["koreksi", "batalkan", "kas_keluar"].includes(m.jenis_aksi) && !TotalTampil.safeParse(r).success) salah(["rincian", "total_tampil"]);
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
  if (["harga_manual", "diskon", "ongkir", "tingkat_murah", "tempo_lewat"].includes(m.jenis_aksi)) {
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
  impor_pelanggan: MuatanImporPelanggan,
  ubah_keanggotaan: MuatanUbahKeanggotaan,
  simpan_pengguna: MuatanSimpanPengguna,
  simpan_pin: MuatanSimpanPin,
  catat_coba_pin: MuatanCatatCobaPin,
  simpan_nota: MuatanSimpanNota,
  tutup_sesi_kas: MuatanTutupSesiKas,
  catat_kas_masuk: MuatanCatatKasMasuk,
  catat_kas_keluar: MuatanCatatKasKeluar,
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
};

/** The envelope route C receives (7.3 step 3), for the actions in `aksi`. */
export const permintaanRuteC = <A extends readonly [string, ...string[]]>(aksi: A) => z.object({
  aksi: z.enum(aksi), toko: Id, kunci: Id, muatan: z.record(z.string(), z.unknown()),
});
