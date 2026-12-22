// Display logic of the "Riwayat perubahan" screen (log_audit rows, 8.2 LogAudit): the filter groups, the Indonesian
// labels and the before/after reading of the JSON. Pure functions; nothing here reads a clock or writes anything.
// The JSON of a row may be of any shape (an older row, a summary, a string); nothing here may throw on it.
import { persenDariBp } from "./pengaturan.ts";
import { rupiah, tanggalTampil } from "./waktu.ts";

/** The "Jenis" select: each choice is a list of log_audit.tabel values (every table an action writes, db/migrations). */
export const JENIS_AUDIT: { kode: string; label: string; tabel: string[] }[] = [
  { kode: "barang", label: "Barang dan harga", tabel: ["barang", "satuan_jual", "harga", "barang_toqoo"] },
  { kode: "pelanggan", label: "Pelanggan", tabel: ["pelanggan", "syarat_pelanggan_toko", "proyek"] },
  { kode: "supplier", label: "Supplier", tabel: ["supplier", "syarat_supplier_toko"] },
  { kode: "pengguna", label: "Pengguna dan toko", tabel: ["pengguna", "rahasia_pengguna", "keanggotaan_toko", "toko", "pengaturan_pajak"] },
  { kode: "penjualan", label: "Penjualan", tabel: ["nota", "kejadian_nota", "nota_ditahan"] },
  { kode: "kas", label: "Kas", tabel: ["sesi_kas", "mutasi_uang", "pembayaran", "pindah_uang"] },
  { kode: "stok", label: "Stok dan opname", tabel: ["mutasi_stok", "batch_saldo_awal", "stok_opname", "tautan_hitung", "kejadian_opname"] },
  { kode: "pembelian", label: "Pembelian", tabel: ["pembelian", "faktur_masukan", "pembagian_ongkir", "alokasi_utang_supplier", "pembayaran_supplier", "keputusan_ppn_masukan", "cek_faktur_masukan", "pesanan_pembelian", "kejadian_po"] },
  { kode: "keuangan", label: "Keuangan", tabel: ["aset_tetap", "pinjaman", "saldo_awal_neraca", "posisi_awal_lain", "kategori_biaya", "kategori_mutasi_uang"] },
  { kode: "gaji", label: "Gaji karyawan", tabel: ["karyawan", "slip_gaji", "slip_gaji_batal"] },
  { kode: "persetujuan", label: "Persetujuan dan cetak", tabel: ["permintaan_persetujuan", "antrian_cetak"] },
];

/** "Semua" sends every known table. */
export const SEMUA_TABEL: string[] = JENIS_AUDIT.flatMap((j) => j.tabel);

/** The tables to send for a Jenis choice ("" = Semua). */
export function tabelUntuk(kode: string): string[] {
  return JENIS_AUDIT.find((j) => j.kode === kode)?.tabel ?? SEMUA_TABEL;
}

const LABEL_TABEL: Record<string, string> = {
  barang: "Barang", satuan_jual: "Satuan jual", harga: "Harga", barang_toqoo: "Kode lama barang",
  pelanggan: "Pelanggan", syarat_pelanggan_toko: "Syarat pelanggan", proyek: "Proyek",
  supplier: "Supplier", syarat_supplier_toko: "Syarat supplier",
  pengguna: "Pengguna", rahasia_pengguna: "PIN pengguna", keanggotaan_toko: "Keanggotaan toko", toko: "Toko", pengaturan_pajak: "Pengaturan pajak",
  nota: "Nota", kejadian_nota: "Kejadian nota", nota_ditahan: "Nota ditahan",
  sesi_kas: "Sesi kas", mutasi_uang: "Mutasi uang", pembayaran: "Pembayaran", pindah_uang: "Pindah uang",
  mutasi_stok: "Mutasi stok", batch_saldo_awal: "Saldo awal stok", stok_opname: "Stok opname", tautan_hitung: "Tautan hitung", kejadian_opname: "Kejadian opname",
  pembelian: "Pembelian", faktur_masukan: "Faktur masukan", pembagian_ongkir: "Pembagian ongkir", alokasi_utang_supplier: "Alokasi utang supplier",
  pembayaran_supplier: "Pembayaran supplier", keputusan_ppn_masukan: "Keputusan PPN masukan", cek_faktur_masukan: "Cek faktur masukan",
  pesanan_pembelian: "Pesanan pembelian (PO)", kejadian_po: "Kejadian PO",
  permintaan_persetujuan: "Persetujuan", antrian_cetak: "Antrian cetak",
  aset_tetap: "Aset tetap", pinjaman: "Pinjaman", saldo_awal_neraca: "Saldo awal neraca", posisi_awal_lain: "Posisi awal lain",
  kategori_biaya: "Kategori biaya", kategori_mutasi_uang: "Kategori biaya per mutasi",
  karyawan: "Karyawan", slip_gaji: "Slip gaji", slip_gaji_batal: "Pembatalan slip gaji",
};

const LABEL_AKSI: Record<string, string> = {
  buka_sesi_kas: "Buka sesi kas", tutup_sesi_kas: "Tutup sesi kas", simpan_toko: "Simpan toko", tambah_pengaturan_pajak: "Tambah pengaturan pajak",
  simpan_barang: "Simpan barang", ubah_harga: "Ubah harga", impor_barang: "Impor barang", simpan_pelanggan: "Simpan pelanggan",
  simpan_syarat_pelanggan: "Simpan syarat pelanggan", simpan_proyek: "Simpan proyek", impor_pelanggan: "Impor pelanggan", ubah_keanggotaan: "Ubah keanggotaan",
  simpan_pengguna: "Simpan pengguna", simpan_pin: "Simpan PIN", catat_coba_pin: "Coba PIN", simpan_nota: "Simpan nota", simpan_keranjang: "Simpan keranjang",
  catat_kas_masuk: "Kas masuk", catat_kas_keluar: "Kas keluar", setor_bank: "Setor bank", terima_pembayaran_tempo: "Terima pembayaran tempo",
  minta_cetak: "Minta cetak", tandai_cetak: "Tandai cetak", tahan_nota: "Tahan nota", lanjutkan_nota_ditahan: "Lanjutkan nota ditahan",
  minta_persetujuan: "Minta persetujuan", putuskan_persetujuan: "Putuskan persetujuan", koreksi_nota: "Koreksi nota", batalkan_nota: "Batalkan nota",
  simpan_supplier: "Simpan supplier", simpan_syarat_supplier: "Simpan syarat supplier", impor_supplier: "Impor supplier",
  simpan_pembelian: "Simpan pembelian", catat_faktur_masukan: "Catat faktur masukan", koreksi_pembelian: "Koreksi pembelian", batalkan_pembelian: "Batalkan pembelian",
  simpan_pembagian_ongkir: "Simpan pembagian ongkir", batalkan_pembagian_ongkir: "Batalkan pembagian ongkir", kaitkan_kas_pembelian: "Kaitkan kas pembelian",
  bayar_supplier: "Bayar supplier", batalkan_pembayaran_supplier: "Batalkan pembayaran supplier", putuskan_ppn_masukan: "Putuskan PPN masukan",
  cek_faktur_masukan: "Cek faktur masukan", simpan_po: "Simpan PO", putuskan_po: "Putuskan PO", batalkan_po: "Batalkan PO", tutup_po: "Tutup PO",
  simpan_nota_kertas: "Simpan nota kertas", sesuaikan_stok: "Sesuaikan stok", muat_saldo_awal: "Muat saldo awal", mulai_opname: "Mulai opname",
  buat_tautan_hitung: "Buat tautan hitung", tarik_tautan_hitung: "Tarik tautan hitung", buka_tautan_hitung: "Buka tautan hitung", kirim_hitung: "Kirim hitungan",
  tutup_hitung_opname: "Tutup hitungan opname", setujui_opname: "Setujui opname", batalkan_opname: "Batalkan opname", pasang_awal: "Pasang awal",
  catat_uang_pemilik: "Catat uang pemilik", simpan_aset_tetap: "Simpan aset tetap", lepas_aset_tetap: "Lepas aset tetap",
  simpan_pinjaman: "Simpan pinjaman", simpan_saldo_awal_neraca: "Simpan saldo awal neraca",
  pindah_uang: "Pindah uang", catat_biaya: "Catat biaya", batalkan_biaya: "Batalkan biaya", simpan_kategori_biaya: "Simpan kategori biaya",
  tandai_kategori_biaya: "Tandai kategori biaya", simpan_karyawan: "Simpan karyawan", simpan_slip_gaji: "Simpan slip gaji",
  batalkan_slip_gaji: "Batalkan slip gaji", bayar_gaji: "Bayar gaji",
  bayar_komisi: "Bayar komisi", batalkan_bayar_komisi: "Batalkan bayar komisi",
};

/** In the order in which the short view shows them (who and what first): it has room for a few. */
const LABEL_KOLOM: Record<string, string> = {
  nama: "Nama", penerima_nama: "Penerima", kode: "Kode", nomor: "Nomor", harga: "Harga", aktif: "Aktif", peran: "Peran", tingkat: "Tingkat harga", limit_tempo: "Batas tempo",
  hari_tempo: "Hari tempo", tempo_boleh: "Tempo boleh", stok_minimum: "Stok minimum", alamat: "Alamat", telepon: "Telepon", kategori: "Kategori",
  satuan_dasar: "Satuan dasar", jumlah: "Jumlah", total: "Total", tanggal: "Tanggal", status: "Status", jenis: "Jenis", metode: "Metode",
  bruto: "Komisi bruto", pph21: "PPh 21 dipotong", neto: "Diterima", tempat: "Tempat", dasar_persen: "Dasar PPh 21 (%)", tarif_bp: "Tarif PPh 21 (%)",
  berlaku_mulai: "Berlaku mulai", tarif_ppn_bp: "Tarif PPN (%)", terima_komisi: "Tukang komisi tetap", komisi_selisih_penuh: "Komisi tanpa potong PPN", komisi_dasar_persen: "Dasar PPh 21 komisi (%)", komisi_tarif_bp: "Tarif PPh 21 komisi (%)", komisi_kode_objek: "Kode objek pajak komisi",
  jenis_nota: "Jenis nota", jenis_identitas: "Jenis identitas", nomor_identitas: "Nomor identitas",
  nama_nota: "Nama di nota", pemilik_rumah: "Pemilik rumah", nomor_nota: "Nomor nota", pkp: "PKP", alasan: "Alasan", catatan: "Catatan", barang: "Barang",
};

const URUT_LABEL = Object.keys(LABEL_KOLOM);

/** Columns the short view hides: ids (including "id"), the stamps and who stamped them. */
export const kolomTeknis = (k: string): boolean => k === "id" || k.endsWith("_id") || ["dibuat_pada", "diubah_pada", "dibuat_oleh", "diubah_oleh", "nama_kunci"].includes(k);

export const labelTabel = (t: string): string => LABEL_TABEL[t] ?? t;
export const labelAksi = (a: string): string => LABEL_AKSI[a] ?? a;
export const labelKolom = (k: string): string => LABEL_KOLOM[k] ?? k;

const BATAS_TEKS = 120;

/** Any JSON value as compact, safe, whole text: null "-", booleans "ya"/"tidak", objects and arrays as compact JSON. */
export function nilaiPenuh(v: unknown): string {
  if (v === null || v === undefined) return "-";
  if (typeof v === "boolean") return v ? "ya" : "tidak";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "bigint") return String(v);
  try { return JSON.stringify(v) ?? "-"; } catch { return "-"; }
}

/** The same text cut for the short view (the cut is for display only: compare with samaNilai, show whole in Rincian). */
export function nilaiTeks(v: unknown): string {
  const t = nilaiPenuh(v);
  return t.length > BATAS_TEKS ? `${t.slice(0, BATAS_TEKS - 1)}…` : t;
}
/** A column's value as people read it: a rate kept in basis points as a percent (its label says %). */
const nilaiKolom = (k: string, v: unknown): string => nilaiTeks(["tarif_bp", "tarif_ppn_bp", "komisi_tarif_bp"].includes(k) && typeof v === "number" ? persenDariBp(v) : v);

/** The value with the keys of every object in sorted order, so two equal objects print the same JSON. */
function urutkanKunci(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(urutkanKunci);
  if (typeof v === "object" && v !== null) return Object.fromEntries(Object.keys(v).sort().map((k) => [k, urutkanKunci((v as Record<string, unknown>)[k])]));
  return v;
}

/** Whether two column values are the same: the whole values (never the cut text) and objects whatever the key order. */
export const samaNilai = (a: unknown, b: unknown): boolean => {
  // the raw values, not their display text: null and "-" differ, and so do true and "ya", 5 and "5" (missing counts as null)
  const mentah = (v: unknown) => JSON.stringify(urutkanKunci(v) ?? null);
  return mentah(a) === mentah(b);
};

const TANGGAL = /^\d{4}-\d{2}-\d{2}$/;
export type Rentang = { ok: true; dari: string; sampai: string } | { ok: false; pesan: string };

/**
 * Two WIB dates (yyyy-mm-dd, the value of a date field) -> the instants from the start of Dari up to, not including, the
 * start of the day after Sampai. An empty or odd date, or Dari after Sampai, gives the message instead: the screen then sends no read.
 */
export function rentangWib(dari: string, sampai: string): Rentang {
  const awal = (t: string) => (TANGGAL.test(t) ? new Date(`${t}T00:00:00+07:00`).getTime() : Number.NaN);
  const a = awal(dari);
  const b = awal(sampai);
  if (Number.isNaN(a) || Number.isNaN(b)) return { ok: false, pesan: "Isi tanggal Dari dan Sampai" };
  if (a > b) return { ok: false, pesan: "Tanggal Dari harus sebelum atau sama dengan Sampai" };
  return { ok: true, dari: new Date(a).toISOString(), sampai: new Date(b + 86_400_000).toISOString() };
}

export type Objek = Record<string, unknown>;
export const adalahObjek = (v: unknown): v is Objek => typeof v === "object" && v !== null && !Array.isArray(v);

/** A JSON column that may arrive as text holding an object (some transports hand jsonb over as a string). */
function bukaJson(v: unknown): unknown {
  if (typeof v === "string") {
    const t = v.trim();
    if (t.startsWith("{") || t.startsWith("[")) {
      try { return JSON.parse(t) as unknown; } catch { return v; }
    }
  }
  return v;
}

export interface BarisUbah { kolom: string; label: string; lama: string | null; baru: string }
export interface Perubahan {
  /** "ubah": edit (lama and baru shown), "buat": "Dibuat" + main fields, "ringkas": a summary of sesudah, "kosong": nothing readable */
  jenis: "ubah" | "buat" | "ringkas" | "kosong";
  baris: BarisUbah[];
  /** a sesudah or sebelum that is no object, as compact text */
  teks: string | null;
}

/** Tables whose row is master data (a first sebelum = null there means the record was created). */
const TABEL_DATA_INDUK = new Set([
  "barang", "satuan_jual", "barang_toqoo", "pelanggan", "syarat_pelanggan_toko", "supplier", "syarat_supplier_toko",
  "pengguna", "keanggotaan_toko", "toko", "pengaturan_pajak", "proyek",
]);

const BARIS_RINGKAS_MAKS = 9;

/** What the "Perubahan" column shows for a row. */
export function ringkasPerubahan(tabel: string, sebelumMentah: unknown, sesudahMentah: unknown): Perubahan {
  const sebelum = bukaJson(sebelumMentah);
  const sesudah = bukaJson(sesudahMentah);
  // [rev 3.38] the automatic close of a drawer session (the next opening of the drawer), not counted
  if (tabel === "sesi_kas" && adalahObjek(sesudah) && sesudah.tutup_otomatis === true) {
    const seharusnya = typeof sesudah.uang_seharusnya === "number" ? ` (uang seharusnya ${rupiah(sesudah.uang_seharusnya)})` : "";
    return { jenis: "ringkas", baris: [], teks: `Sesi kas${typeof sesudah.tanggal === "string" ? ` tanggal ${tanggalTampil(sesudah.tanggal)}` : ""} ditutup otomatis, tidak dihitung${seharusnya}` };
  }
  if (adalahObjek(sebelum) && adalahObjek(sesudah)) {
    const kunci = [...new Set([...Object.keys(sebelum), ...Object.keys(sesudah)])];
    const baris = kunci.filter((k) => !kolomTeknis(k) && !samaNilai(sebelum[k], sesudah[k]))
      .map((k) => ({ kolom: k, label: labelKolom(k), lama: nilaiKolom(k, sebelum[k]), baru: nilaiKolom(k, sesudah[k]) }));
    return { jenis: "ubah", baris, teks: null };
  }
  if (adalahObjek(sesudah)) {
    // the labelled columns first, in the order of the labels: the database gives the keys shortest first, and only a few have room
    const urutan = (k: string) => { const i = URUT_LABEL.indexOf(k); return i < 0 ? URUT_LABEL.length : i; };
    const baris = Object.keys(sesudah).filter((k) => !kolomTeknis(k) && sesudah[k] !== null && sesudah[k] !== undefined)
      .sort((a, b) => urutan(a) - urutan(b)).slice(0, BARIS_RINGKAS_MAKS).map((k) => ({ kolom: k, label: labelKolom(k), lama: null, baru: nilaiKolom(k, sesudah[k]) }));
    const buat = sebelum === null || sebelum === undefined ? TABEL_DATA_INDUK.has(tabel) : false;
    return { jenis: buat ? "buat" : "ringkas", baris, teks: null };
  }
  const sisa = sesudah !== null && sesudah !== undefined ? sesudah : sebelum;
  if (sisa === null || sisa === undefined) return { jenis: "kosong", baris: [], teks: null };
  return { jenis: "ringkas", baris: [], teks: nilaiTeks(sisa) };
}

/** What identifies the record when the JSON holds it: kode, nama or nomor (the first found, after first, before). */
export function penandaRekaman(sebelum: unknown, sesudah: unknown): string | null {
  for (const sumber of [bukaJson(sesudah), bukaJson(sebelum)]) {
    if (!adalahObjek(sumber)) continue;
    for (const k of ["kode", "nama", "nomor"]) {
      const v = sumber[k];
      if (typeof v === "string" && v.trim() || typeof v === "number") return String(v);
    }
  }
  return null;
}

/** Every field of sebelum and sesudah for the "Rincian" view (technical ones included), in a stable order. */
export function rincianLengkap(sebelumMentah: unknown, sesudahMentah: unknown): { kolom: string; sebelum: string; sesudah: string }[] {
  const sebelum = bukaJson(sebelumMentah);
  const sesudah = bukaJson(sesudahMentah);
  const o = (v: unknown): Objek => (adalahObjek(v) ? v : {});
  if (!adalahObjek(sebelum) && !adalahObjek(sesudah)) {
    return [{ kolom: "(nilai)", sebelum: nilaiPenuh(sebelum), sesudah: nilaiPenuh(sesudah) }];
  }
  const kunci = [...new Set([...Object.keys(o(sebelum)), ...Object.keys(o(sesudah))])].sort();
  return kunci.map((k) => ({ kolom: k, sebelum: nilaiPenuh(o(sebelum)[k]), sesudah: nilaiPenuh(o(sesudah)[k]) }));
}

/** "07 Des 2026 10:00:05" (WIB, with seconds) for the Waktu column. */
export function waktuDetik(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return iso;
  const d = new Date(t + 7 * 3600_000);
  const bulan = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"][d.getUTCMonth()];
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())} ${bulan} ${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}
