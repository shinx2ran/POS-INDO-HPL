// Display logic of the "Riwayat perubahan" screen (log_audit rows, 8.2 LogAudit): the filter groups, the Indonesian
// labels and the before/after reading of the JSON. Pure functions; nothing here reads a clock or writes anything.
// The JSON of a row may be of any shape (an older row, a summary, a string); nothing here may throw on it.

/** The "Jenis" select: each choice is a list of log_audit.tabel values (every table an action writes, db/migrations). */
export const JENIS_AUDIT: { kode: string; label: string; tabel: string[] }[] = [
  { kode: "barang", label: "Barang dan harga", tabel: ["barang", "satuan_jual", "harga", "barang_toqoo"] },
  { kode: "pelanggan", label: "Pelanggan", tabel: ["pelanggan", "syarat_pelanggan_toko"] },
  { kode: "supplier", label: "Supplier", tabel: ["supplier", "syarat_supplier_toko"] },
  { kode: "pengguna", label: "Pengguna dan toko", tabel: ["pengguna", "rahasia_pengguna", "keanggotaan_toko", "toko", "pengaturan_pajak"] },
  { kode: "penjualan", label: "Penjualan", tabel: ["nota", "kejadian_nota", "nota_ditahan"] },
  { kode: "kas", label: "Kas", tabel: ["sesi_kas", "mutasi_uang", "pembayaran"] },
  { kode: "stok", label: "Stok dan opname", tabel: ["mutasi_stok", "batch_saldo_awal", "stok_opname", "tautan_hitung", "kejadian_opname"] },
  { kode: "pembelian", label: "Pembelian", tabel: ["pembelian", "faktur_masukan", "pembagian_ongkir", "alokasi_utang_supplier", "pembayaran_supplier", "keputusan_ppn_masukan"] },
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
  pelanggan: "Pelanggan", syarat_pelanggan_toko: "Syarat pelanggan",
  supplier: "Supplier", syarat_supplier_toko: "Syarat supplier",
  pengguna: "Pengguna", rahasia_pengguna: "PIN pengguna", keanggotaan_toko: "Keanggotaan toko", toko: "Toko", pengaturan_pajak: "Pengaturan pajak",
  nota: "Nota", kejadian_nota: "Kejadian nota", nota_ditahan: "Nota ditahan",
  sesi_kas: "Sesi kas", mutasi_uang: "Mutasi uang", pembayaran: "Pembayaran",
  mutasi_stok: "Mutasi stok", batch_saldo_awal: "Saldo awal stok", stok_opname: "Stok opname", tautan_hitung: "Tautan hitung", kejadian_opname: "Kejadian opname",
  pembelian: "Pembelian", faktur_masukan: "Faktur masukan", pembagian_ongkir: "Pembagian ongkir", alokasi_utang_supplier: "Alokasi utang supplier",
  pembayaran_supplier: "Pembayaran supplier", keputusan_ppn_masukan: "Keputusan PPN masukan",
  permintaan_persetujuan: "Persetujuan", antrian_cetak: "Antrian cetak",
};

const LABEL_AKSI: Record<string, string> = {
  buka_sesi_kas: "Buka sesi kas", tutup_sesi_kas: "Tutup sesi kas", simpan_toko: "Simpan toko", tambah_pengaturan_pajak: "Tambah pengaturan pajak",
  simpan_barang: "Simpan barang", ubah_harga: "Ubah harga", impor_barang: "Impor barang", simpan_pelanggan: "Simpan pelanggan",
  simpan_syarat_pelanggan: "Simpan syarat pelanggan", impor_pelanggan: "Impor pelanggan", ubah_keanggotaan: "Ubah keanggotaan",
  simpan_pengguna: "Simpan pengguna", simpan_pin: "Simpan PIN", catat_coba_pin: "Coba PIN", simpan_nota: "Simpan nota", simpan_keranjang: "Simpan keranjang",
  catat_kas_masuk: "Kas masuk", catat_kas_keluar: "Kas keluar", setor_bank: "Setor bank", terima_pembayaran_tempo: "Terima pembayaran tempo",
  minta_cetak: "Minta cetak", tandai_cetak: "Tandai cetak", tahan_nota: "Tahan nota", lanjutkan_nota_ditahan: "Lanjutkan nota ditahan",
  minta_persetujuan: "Minta persetujuan", putuskan_persetujuan: "Putuskan persetujuan", koreksi_nota: "Koreksi nota", batalkan_nota: "Batalkan nota",
  simpan_supplier: "Simpan supplier", simpan_syarat_supplier: "Simpan syarat supplier", impor_supplier: "Impor supplier",
  simpan_pembelian: "Simpan pembelian", catat_faktur_masukan: "Catat faktur masukan", koreksi_pembelian: "Koreksi pembelian", batalkan_pembelian: "Batalkan pembelian",
  simpan_pembagian_ongkir: "Simpan pembagian ongkir", batalkan_pembagian_ongkir: "Batalkan pembagian ongkir", kaitkan_kas_pembelian: "Kaitkan kas pembelian",
  bayar_supplier: "Bayar supplier", batalkan_pembayaran_supplier: "Batalkan pembayaran supplier", putuskan_ppn_masukan: "Putuskan PPN masukan",
  simpan_nota_kertas: "Simpan nota kertas", sesuaikan_stok: "Sesuaikan stok", muat_saldo_awal: "Muat saldo awal", mulai_opname: "Mulai opname",
  buat_tautan_hitung: "Buat tautan hitung", tarik_tautan_hitung: "Tarik tautan hitung", buka_tautan_hitung: "Buka tautan hitung", kirim_hitung: "Kirim hitungan",
  tutup_hitung_opname: "Tutup hitungan opname", setujui_opname: "Setujui opname", batalkan_opname: "Batalkan opname", pasang_awal: "Pasang awal",
};

const LABEL_KOLOM: Record<string, string> = {
  nama: "Nama", kode: "Kode", nomor: "Nomor", harga: "Harga", aktif: "Aktif", peran: "Peran", tingkat: "Tingkat harga", limit_tempo: "Batas tempo",
  hari_tempo: "Hari tempo", tempo_boleh: "Tempo boleh", stok_minimum: "Stok minimum", alamat: "Alamat", telepon: "Telepon", kategori: "Kategori",
  satuan_dasar: "Satuan dasar", jumlah: "Jumlah", total: "Total", tanggal: "Tanggal", status: "Status", jenis: "Jenis", metode: "Metode",
  terima_komisi: "Terima komisi", jenis_nota: "Jenis nota", jenis_identitas: "Jenis identitas", nomor_identitas: "Nomor identitas",
  nama_nota: "Nama di nota", nomor_nota: "Nomor nota", pkp: "PKP", alasan: "Alasan", catatan: "Catatan", barang: "Barang",
};

/** Columns the short view hides: ids (including "id"), the stamps and who stamped them. */
export const kolomTeknis = (k: string): boolean => k === "id" || k.endsWith("_id") || ["dibuat_pada", "diubah_pada", "dibuat_oleh", "diubah_oleh"].includes(k);

export const labelTabel = (t: string): string => LABEL_TABEL[t] ?? t;
export const labelAksi = (a: string): string => LABEL_AKSI[a] ?? a;
export const labelKolom = (k: string): string => LABEL_KOLOM[k] ?? k;

const BATAS_TEKS = 120;

/** Any JSON value as compact, safe text: null "-", booleans "ya"/"tidak", objects and arrays as compact JSON. */
export function nilaiTeks(v: unknown): string {
  if (v === null || v === undefined) return "-";
  if (typeof v === "boolean") return v ? "ya" : "tidak";
  let t: string;
  if (typeof v === "string") t = v;
  else if (typeof v === "number" || typeof v === "bigint") t = String(v);
  else {
    try { t = JSON.stringify(v) ?? "-"; } catch { t = "-"; }
  }
  return t.length > BATAS_TEKS ? `${t.slice(0, BATAS_TEKS - 1)}…` : t;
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
  "pengguna", "keanggotaan_toko", "toko", "pengaturan_pajak",
]);

const BARIS_RINGKAS_MAKS = 8;

/** What the "Perubahan" column shows for a row. */
export function ringkasPerubahan(tabel: string, sebelumMentah: unknown, sesudahMentah: unknown): Perubahan {
  const sebelum = bukaJson(sebelumMentah);
  const sesudah = bukaJson(sesudahMentah);
  if (adalahObjek(sebelum) && adalahObjek(sesudah)) {
    const kunci = [...new Set([...Object.keys(sebelum), ...Object.keys(sesudah)])];
    const baris = kunci.filter((k) => !kolomTeknis(k) && nilaiTeks(sebelum[k]) !== nilaiTeks(sesudah[k]))
      .map((k) => ({ kolom: k, label: labelKolom(k), lama: nilaiTeks(sebelum[k]), baru: nilaiTeks(sesudah[k]) }));
    return { jenis: "ubah", baris, teks: null };
  }
  if (adalahObjek(sesudah)) {
    const baris = Object.keys(sesudah).filter((k) => !kolomTeknis(k) && sesudah[k] !== null && sesudah[k] !== undefined)
      .slice(0, BARIS_RINGKAS_MAKS).map((k) => ({ kolom: k, label: labelKolom(k), lama: null, baru: nilaiTeks(sesudah[k]) }));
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
    return [{ kolom: "(nilai)", sebelum: nilaiTeks(sebelum), sesudah: nilaiTeks(sesudah) }];
  }
  const kunci = [...new Set([...Object.keys(o(sebelum)), ...Object.keys(o(sesudah))])].sort();
  return kunci.map((k) => ({ kolom: k, sebelum: nilaiTeks(o(sebelum)[k]), sesudah: nilaiTeks(o(sesudah)[k]) }));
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
