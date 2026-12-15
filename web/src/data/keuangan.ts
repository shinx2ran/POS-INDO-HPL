// [rev 3.45] (decision 325) Keuangan (owner only): the types of the three reads (fixed assets, loans, the opening position), the words of the
// money kinds and their choices, the mapping of a read row, and the pure checks that turn a form into the payload of its action. No screen
// code here. Money is whole rupiah; Int64 columns arrive as strings or numbers. The database decides: these checks only stop an empty or
// malformed form at the device, the same way the cash forms do.
import { type Aksi, normalUuid } from "@pos/kontrak";

type R = Record<string, unknown>;

export interface AsetTetap {
  id: string;
  nama: string;
  tanggalPerolehan: string;
  hargaPerolehan: number;
  kelompokFiskal: string;
  umurKomersialBulan: number;
  metodeFiskal: string;
  /** the depreciation already taken before the store's first selling day (0 on an asset bought later) */
  akumulasiKomersialAwal: number;
  akumulasiFiskalAwal: number;
  /** set once, when the asset was sold or written off */
  tanggalDilepas: string | null;
  hargaJual: number | null;
  dibuatPada: string;
  dibuatOleh: string;
  diubahPada: string;
  diubahOleh: string;
}

export interface Pinjaman {
  id: string;
  pemberi: string;
  tanggal: string;
  saldoAwal: number;
  catatan: string | null;
  lunas: boolean;
  /** the balance: saldoAwal + Σ terima_pinjaman − Σ bayar_pinjaman */
  sisa: number;
  dibuatPada: string;
  dibuatOleh: string;
  diubahPada: string;
  diubahOleh: string;
}

export type JenisPosisiAwal = "piutang_lain" | "uang_muka" | "utang_lain" | "utang_pajak";

/** The latest version of the opening position of a store (null from the read when none was ever saved). */
export interface SaldoAwal {
  id: string;
  versi: number;
  saldoBank: number;
  baris: { noBaris: number; jenis: JenisPosisiAwal | string; nama: string; jumlah: number }[];
  dibuatPada: string;
}

const u = (v: unknown): string => String(normalUuid(v));
const uang = (v: unknown): number => (v === null || v === undefined || v === "" ? 0 : Number(v));
const uangN = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));
const teks = (v: unknown): string => (v === null || v === undefined ? "" : String(v));
const teksN = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));

export function keAsetTetap(r: R): AsetTetap {
  return {
    id: u(r.id), nama: teks(r.nama), tanggalPerolehan: teks(r.tanggalPerolehan), hargaPerolehan: uang(r.hargaPerolehan), kelompokFiskal: teks(r.kelompokFiskal),
    umurKomersialBulan: uang(r.umurKomersialBulan), metodeFiskal: teks(r.metodeFiskal), akumulasiKomersialAwal: uang(r.akumulasiKomersialAwal),
    akumulasiFiskalAwal: uang(r.akumulasiFiskalAwal), tanggalDilepas: teksN(r.tanggalDilepas), hargaJual: uangN(r.hargaJual), dibuatPada: teks(r.dibuatPada),
    dibuatOleh: teks(r.dibuatOleh), diubahPada: teks(r.diubahPada), diubahOleh: teks(r.diubahOleh),
  };
}
export function kePinjaman(r: R): Pinjaman {
  return {
    id: u(r.id), pemberi: teks(r.pemberi), tanggal: teks(r.tanggal), saldoAwal: uang(r.saldoAwal), catatan: teksN(r.catatan), lunas: r.lunas === true,
    sisa: uang(r.sisa), dibuatPada: teks(r.dibuatPada), dibuatOleh: teks(r.dibuatOleh), diubahPada: teks(r.diubahPada), diubahOleh: teks(r.diubahOleh),
  };
}
export function keSaldoAwal(r: R, baris: R[]): SaldoAwal {
  return {
    id: u(r.id), versi: uang(r.versi), saldoBank: uang(r.saldoBank), dibuatPada: teks(r.dibuatPada),
    baris: baris.map((b) => ({ noBaris: uang(b.noBaris), jenis: teks(b.jenis), nama: teks(b.nama), jumlah: uang(b.jumlah) })).sort((a, b) => a.noBaris - b.noBaris),
  };
}

// ---- words ----
export const JENIS_UANG_PEMILIK = [
  ["setoran_modal", "Setoran modal"], ["terima_pinjaman", "Terima pinjaman"], ["bayar_pinjaman", "Bayar pinjaman"], ["setor_pajak", "Setor pajak"],
] as const;
export type JenisUangPemilik = (typeof JENIS_UANG_PEMILIK)[number][0];

/** The kinds that bring money in (the drawer's "Masuk" group), among the six of 8.6 (3). */
export const JENIS_MASUK_PEMILIK: readonly string[] = ["setoran_modal", "terima_pinjaman", "jual_aset"];

export const LABEL_JENIS_KEUANGAN: Record<string, string> = {
  setoran_modal: "Setoran modal", terima_pinjaman: "Terima pinjaman", bayar_pinjaman: "Bayar pinjaman", beli_aset: "Beli aset", jual_aset: "Jual aset", setor_pajak: "Setor pajak",
  gaji: "Gaji",
};

export const JENIS_PAJAK = [
  ["ppn", "PPN"], ["pph21", "PPh 21"], ["pph23", "PPh 23"], ["pph25", "PPh 25"], ["pph29", "PPh 29"], ["pph_final_umkm", "PPh final UMKM"], ["pph4_2", "PPh Pasal 4 ayat 2"], ["sanksi", "Sanksi pajak"],
] as const;

export const SUMBER_KAS_MASUK = [
  ["lain", "Lainnya"], ["bunga_bank", "Bunga bank"], ["penjualan_aset_lain", "Penjualan aset lain"], ["klaim", "Klaim"], ["pembulatan", "Pembulatan"],
] as const;

export const KELOMPOK_FISKAL = [
  ["1", "Kelompok 1 (4 tahun)"], ["2", "Kelompok 2 (8 tahun)"], ["3", "Kelompok 3 (16 tahun)"], ["4", "Kelompok 4 (20 tahun)"],
  ["bangunan_permanen", "Bangunan permanen (20 tahun)"], ["bangunan_tidak_permanen", "Bangunan tidak permanen (10 tahun)"],
] as const;
export const METODE_FISKAL = [["garis_lurus", "Garis lurus"], ["saldo_menurun", "Saldo menurun"]] as const;
export const JENIS_POSISI_AWAL = [["piutang_lain", "Piutang lain"], ["uang_muka", "Uang muka"], ["utang_lain", "Utang lain"], ["utang_pajak", "Utang pajak"]] as const;

const cari = (daftar: readonly (readonly [string, string])[], k: string) => daftar.find(([v]) => v === k)?.[1] ?? k;
export const labelKelompok = (k: string) => cari(KELOMPOK_FISKAL, k);
export const labelMetode = (k: string) => cari(METODE_FISKAL, k);
export const labelPosisi = (k: string) => cari(JENIS_POSISI_AWAL, k);
export const labelPajak = (k: string) => cari(JENIS_PAJAK, k);

/** A building takes only the straight-line method. */
export const kelompokBangunan = (k: string) => k.startsWith("bangunan");

// ---- forms -> payloads ----
export type Hasil<T> = { ok: true; muatan: T } | { ok: false; pesan: string };
const TGL = /^\d{4}-\d{2}-\d{2}$/;
const MASA = /^[0-9]{4}-(0[1-9]|1[0-2])$/;
const gagal = (pesan: string): { ok: false; pesan: string } => ({ ok: false, pesan });

export interface FormUangPemilik {
  jenis: JenisUangPemilik;
  /** 'kas': [rev 3.49] the office cash (decision 342) */
  tempat: "laci" | "rekening" | "kas";
  jumlah: number;
  catatan: string;
  pinjamanId: string;
  jenisPajak: string;
  masa: string;
}
export const formUangPemilikKosong = (jenis: JenisUangPemilik = "setoran_modal"): FormUangPemilik =>
  ({ jenis, tempat: "laci", jumlah: 0, catatan: "", pinjamanId: "", jenisPajak: "ppn", masa: "" });

/** catat_uang_pemilik: the loan kinds name a loan, setor_pajak names the tax and its month, and no other field goes with a kind it does not belong to. */
export function muatanUangPemilik(f: FormUangPemilik): Hasil<Record<string, unknown>> {
  if (f.jumlah <= 0) return gagal("Isi jumlahnya.");
  if (!f.catatan.trim()) return gagal("Isi catatan.");
  const m: Record<string, unknown> = { jenis: f.jenis, tempat: f.tempat, jumlah: f.jumlah, catatan: f.catatan.trim() };
  if (f.jenis === "terima_pinjaman" || f.jenis === "bayar_pinjaman") {
    if (!f.pinjamanId) return gagal("Pilih pinjamannya.");
    m.pinjaman_id = f.pinjamanId;
  }
  if (f.jenis === "setor_pajak") {
    if (!MASA.test(f.masa.trim())) return gagal("Isi masa pajak dengan bulan dan tahun, misalnya 2027-01.");
    m.jenis_pajak = f.jenisPajak;
    m.masa = f.masa.trim();
  }
  return { ok: true, muatan: m };
}

export interface FormAset {
  /** the id of the asset being edited; "" for a new one */
  id: string;
  nama: string;
  tanggalPerolehan: string;
  hargaPerolehan: number;
  kelompokFiskal: string;
  umurKomersialBulan: string;
  metodeFiskal: string;
  akumulasiKomersialAwal: number;
  akumulasiFiskalAwal: number;
  /** a new asset bought on or after the first selling day is paid from here */
  bayarTempat: "laci" | "rekening";
  bayarCatatan: string;
}
export const formAsetKosong = (): FormAset => ({
  id: "", nama: "", tanggalPerolehan: "", hargaPerolehan: 0, kelompokFiskal: "1", umurKomersialBulan: "", metodeFiskal: "garis_lurus",
  akumulasiKomersialAwal: 0, akumulasiFiskalAwal: 0, bayarTempat: "laci", bayarCatatan: "",
});
export const formAsetDari = (a: AsetTetap): FormAset => ({
  id: a.id, nama: a.nama, tanggalPerolehan: a.tanggalPerolehan, hargaPerolehan: a.hargaPerolehan, kelompokFiskal: a.kelompokFiskal,
  umurKomersialBulan: String(a.umurKomersialBulan), metodeFiskal: a.metodeFiskal, akumulasiKomersialAwal: a.akumulasiKomersialAwal,
  akumulasiFiskalAwal: a.akumulasiFiskalAwal, bayarTempat: "laci", bayarCatatan: "",
});

/**
 * simpan_aset_tetap. A new asset dated before the first selling day is one owned already (the depreciation taken so far goes with it, no
 * payment); one dated from that day on is bought now and carries `bayar` for its whole price. An edit sends the name alone when the asset has
 * a payment or is released (the database refuses a changed money field then), else every field.
 */
export function muatanAset(f: FormAset, mulaiJual: string, hanyaNama: boolean): Hasil<Record<string, unknown>> {
  const nama = f.nama.trim();
  if (!nama) return gagal("Isi nama aset.");
  if (f.id && hanyaNama) return { ok: true, muatan: { aset_tetap: { id: f.id, nama } } };
  if (!TGL.test(f.tanggalPerolehan)) return gagal("Isi tanggal perolehan.");
  const umur = Number(f.umurKomersialBulan);
  if (!Number.isInteger(umur) || umur < 1 || umur > 1200) return gagal("Isi umur komersial dalam bulan (1 sampai 1200).");
  if (f.hargaPerolehan <= 0) return gagal("Isi harga perolehan.");
  if (kelompokBangunan(f.kelompokFiskal) && f.metodeFiskal !== "garis_lurus") return gagal("Bangunan hanya memakai metode garis lurus.");
  const awal = f.tanggalPerolehan < mulaiJual;
  const aset: Record<string, unknown> = {
    id: f.id || null, nama, tanggal_perolehan: f.tanggalPerolehan, harga_perolehan: f.hargaPerolehan, kelompok_fiskal: f.kelompokFiskal,
    umur_komersial_bulan: umur, metode_fiskal: f.metodeFiskal,
  };
  if (awal) {
    if (f.akumulasiKomersialAwal > f.hargaPerolehan || f.akumulasiFiskalAwal > f.hargaPerolehan) return gagal("Penyusutan yang sudah diambil tidak boleh melebihi harga perolehan.");
    aset.akumulasi_komersial_awal = f.akumulasiKomersialAwal;
    aset.akumulasi_fiskal_awal = f.akumulasiFiskalAwal;
    return { ok: true, muatan: { aset_tetap: aset } };
  }
  if (f.id) return { ok: true, muatan: { aset_tetap: aset } };
  if (!f.bayarCatatan.trim()) return gagal("Isi catatan pembayaran.");
  return { ok: true, muatan: { aset_tetap: aset, bayar: { tempat: f.bayarTempat, jumlah: f.hargaPerolehan, catatan: f.bayarCatatan.trim() } } };
}

export interface FormLepas {
  asetId: string;
  hargaJual: number;
  tempat: "laci" | "rekening";
  catatan: string;
}
export function muatanLepas(f: FormLepas): Hasil<Record<string, unknown>> {
  if (!f.catatan.trim()) return gagal("Isi catatan.");
  const m: Record<string, unknown> = { aset_tetap_id: f.asetId, harga_jual: f.hargaJual, catatan: f.catatan.trim() };
  if (f.hargaJual > 0) m.tempat = f.tempat;
  return { ok: true, muatan: m };
}

export interface FormPinjaman {
  id: string;
  pemberi: string;
  tanggal: string;
  saldoAwal: number;
  catatan: string;
}
export const formPinjamanKosong = (): FormPinjaman => ({ id: "", pemberi: "", tanggal: "", saldoAwal: 0, catatan: "" });
export const formPinjamanDari = (p: Pinjaman): FormPinjaman => ({ id: p.id, pemberi: p.pemberi, tanggal: p.tanggal, saldoAwal: p.saldoAwal, catatan: p.catatan ?? "" });
export function muatanPinjaman(f: FormPinjaman): Hasil<Record<string, unknown>> {
  if (!f.pemberi.trim()) return gagal("Isi nama pemberi pinjaman.");
  if (!TGL.test(f.tanggal)) return gagal("Isi tanggal pinjaman.");
  return { ok: true, muatan: { pinjaman: { id: f.id || null, pemberi: f.pemberi.trim(), tanggal: f.tanggal, saldo_awal: f.saldoAwal, catatan: f.catatan.trim() || null } } };
}
/** "Tandai lunas": the loan's balance is 0 (the database refuses otherwise). */
export const muatanLunas = (id: string): Record<string, unknown> => ({ pinjaman: { id, lunas: true } });

export interface FormSaldoAwal {
  saldoBank: number;
  baris: { jenis: JenisPosisiAwal; nama: string; jumlah: number }[];
}
export const formSaldoAwalDari = (s: SaldoAwal | null): FormSaldoAwal => ({
  saldoBank: s?.saldoBank ?? 0, baris: (s?.baris ?? []).map((b) => ({ jenis: b.jenis as JenisPosisiAwal, nama: b.nama, jumlah: b.jumlah })),
});
export function muatanSaldoAwal(f: FormSaldoAwal): Hasil<Record<string, unknown>> {
  if (f.baris.length > 200) return gagal("Paling banyak 200 baris.");
  for (const [i, b] of f.baris.entries()) {
    if (!b.nama.trim()) return gagal(`Isi nama pada baris ${i + 1}.`);
    if (b.jumlah <= 0) return gagal(`Isi jumlah pada baris ${i + 1}.`);
  }
  return { ok: true, muatan: { saldo_bank: f.saldoBank, baris: f.baris.map((b) => ({ jenis: b.jenis, nama: b.nama.trim(), jumlah: b.jumlah })) } };
}

/** The action each intent of the Keuangan screen sends. */
export const AKSI_KEUANGAN: Record<"saldo" | "aset" | "lepas" | "pinjaman" | "lunas", Aksi> = {
  saldo: "simpan_saldo_awal_neraca", aset: "simpan_aset_tetap", lepas: "lepas_aset_tetap", pinjaman: "simpan_pinjaman", lunas: "simpan_pinjaman",
};
