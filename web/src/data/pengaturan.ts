// The owner's settings screens, as plain logic (spec 2.3.1, 2.3.2, decision 293): "Pengaturan toko" (simpan_toko, only the keys that changed) and
// "Pengaturan pajak" (tambah_pengaturan_pajak, a new row that carries every other parameter forward). What the form holds, the checks the device makes
// before anything is sent, which tax row is in force on a date (the rule of _pengaturan_pajak_berlaku), the badges of the list and the exact payloads.
// [Builder decision] The database decides (it refuses what is wrong with a code); these checks only keep an obviously wrong request from leaving the device.
import { potongKomisi } from "@pos/hitung";
import { MuatanSimpanToko } from "@pos/kontrak";
import type { PengaturanPajakBaris, PengaturanTokoBaris } from "./jenis.ts";
import { bacaLimit, teksLimit } from "./pelanggan-form.ts";
import { rupiah, tanggalTampil } from "./waktu.ts";

type M = Record<string, unknown>;
const rapi = (s: string) => s.trim();
const panjang = (s: string) => [...s].length;

// ================================================================= Pengaturan toko

export type BagianToko = "identitas" | "kasir" | "batas" | "wewenang";
type Jenis = "teks" | "teksOpsi" | "uang" | "bulat" | "pilihan" | "saklar";
export type FieldToko =
  | "nama" | "namaNota" | "npwp" | "alamat" | "telepon" | "rekeningBank"
  | "modalAwalDefault" | "kunciLayarMenit" | "stokMinus" | "ongkirCepat" | "transferAktif" | "tempoAktif" | "bayarCampurBoleh"
  | "batasDiskonBebas" | "batasDiskonBebasPersen" | "batasOngkirBebas" | "batasKasKeluarBebas" | "batasPersetujuanSenior"
  | "laporanPemilikSaja" | "pembelianOlehSenior" | "adminPenuh";

export interface BidangToko {
  /** the key of PengaturanTokoBaris and of the form */
  field: FieldToko;
  /** the key of the simpan_toko payload */
  kunci: string;
  label: string;
  bagian: BagianToko;
  jenis: Jenis;
  /** teks: the most characters; uang and bulat: the largest value */
  maks?: number;
  /** bulat: the smallest value */
  min?: number;
  /** the unit shown after a bulat value */
  satuan?: string;
  /** what the setting really does (spec 2.3.1 and the places it points to) */
  bantu: string;
}

const UANG_MAKS = 9_000_000_000_000;

export const BIDANG_TOKO: readonly BidangToko[] = [
  { field: "nama", kunci: "nama", label: "Nama toko", bagian: "identitas", jenis: "teks", maks: 100, bantu: "Nama toko di aplikasi. Wajib, paling banyak 100 karakter." },
  { field: "namaNota", kunci: "nama_nota", label: "Nama di nota", bagian: "identitas", jenis: "teks", maks: 100, bantu: "Nama yang dicetak di nota. Wajib, paling banyak 100 karakter." },
  { field: "npwp", kunci: "npwp", label: "NPWP", bagian: "identitas", jenis: "teksOpsi", maks: 16, bantu: "16 angka, tanpa titik atau tanda lain. Kosongkan bila tidak ada." },
  { field: "alamat", kunci: "alamat", label: "Alamat", bagian: "identitas", jenis: "teksOpsi", maks: 250, bantu: "Paling banyak 250 karakter. Perlu diisi agar nota bisa dicetak." },
  { field: "telepon", kunci: "telepon", label: "Telepon", bagian: "identitas", jenis: "teksOpsi", maks: 40, bantu: "Paling banyak 40 karakter." },
  { field: "rekeningBank", kunci: "rekening_bank", label: "Rekening bank", bagian: "identitas", jenis: "teksOpsi", maks: 200,
    bantu: "Teks rekening untuk pembayaran transfer, dicetak di nota. Paling banyak 200 karakter." },
  { field: "modalAwalDefault", kunci: "modal_awal_default", label: "Modal awal laci", bagian: "kasir", jenis: "uang", maks: 100_000_000,
    bantu: "Uang awal laci yang disarankan saat sesi kas dibuka. Modal lain tetap boleh, hanya diberi peringatan. Paling banyak Rp 100.000.000." },
  { field: "kunciLayarMenit", kunci: "kunci_layar_menit", label: "Kunci layar setelah", bagian: "kasir", jenis: "bulat", min: 1, maks: 60, satuan: "menit",
    bantu: "Layar terkunci bila tidak dipakai selama sekian menit, dan dibuka lagi dengan sandi pengguna. 1 sampai 60 menit." },
  { field: "stokMinus", kunci: "stok_minus", label: "Stok minus", bagian: "kasir", jenis: "pilihan",
    bantu: "Peringatan: barang tetap bisa dijual walau stok tidak cukup, dan penjualan itu dicatat sebagai stok minus. Blokir: penjualan ditolak bila stok tidak cukup." },
  { field: "ongkirCepat", kunci: "ongkir_cepat", label: "Tombol ongkir cepat", bagian: "kasir", jenis: "uang", maks: 100_000_000,
    bantu: "Jumlah yang diisi tombol ongkir satu ketuk di Kasir. 0 berarti tombol tidak muncul. Ongkir tetap diperiksa terhadap batas ongkir bebas. Paling banyak Rp 100.000.000." },
  { field: "transferAktif", kunci: "transfer_aktif", label: "Transfer", bagian: "kasir", jenis: "saklar", bantu: "Hidup: Transfer ditawarkan sebagai cara bayar di toko ini. Tunai selalu ada." },
  { field: "tempoAktif", kunci: "tempo_aktif", label: "Tempo", bagian: "kasir", jenis: "saklar", bantu: "Hidup: Tempo ditawarkan sebagai cara bayar di toko ini." },
  { field: "bayarCampurBoleh", kunci: "bayar_campur_boleh", label: "Bayar campur", bagian: "kasir", jenis: "saklar",
    bantu: "Hidup: satu nota boleh dibayar sebagian tunai dan sisanya transfer. Mati: satu cara bayar per nota." },
  { field: "batasDiskonBebas", kunci: "batas_diskon_bebas", label: "Diskon bebas sampai (rupiah)", bagian: "batas", jenis: "uang", maks: UANG_MAKS,
    bantu: "Diskon nota sampai jumlah ini tidak perlu persetujuan. Diskon juga bebas bila memenuhi batas persen di bawah; cukup salah satu dari keduanya. Bila keduanya 0, setiap diskon perlu persetujuan." },
  { field: "batasDiskonBebasPersen", kunci: "batas_diskon_bebas_persen", label: "Diskon bebas sampai (persen)", bagian: "batas", jenis: "bulat", min: 0, maks: 100, satuan: "%",
    bantu: "Diskon nota sampai persen ini dari subtotal barang (sebelum ongkir) tidak perlu persetujuan. 0 sampai 100." },
  { field: "batasOngkirBebas", kunci: "batas_ongkir_bebas", label: "Ongkir bebas sampai", bagian: "batas", jenis: "uang", maks: 100_000_000,
    bantu: "Ongkir yang diketik di atas jumlah ini perlu persetujuan. Paling banyak Rp 100.000.000." },
  { field: "batasKasKeluarBebas", kunci: "batas_kas_keluar_bebas", label: "Kas keluar bebas sampai", bagian: "batas", jenis: "uang", maks: UANG_MAKS,
    bantu: "Kas keluar dari laci di atas jumlah ini perlu persetujuan." },
  { field: "batasPersetujuanSenior", kunci: "batas_persetujuan_senior", label: "Batas persetujuan kasir senior", bagian: "batas", jenis: "uang", maks: UANG_MAKS,
    bantu: "Kasir senior tidak bisa menyetujui permintaan bernilai di atas jumlah ini; hanya pemilik yang bisa." },
  { field: "laporanPemilikSaja", kunci: "laporan_pemilik_saja", label: "Laporan hanya untuk pemilik", bagian: "wewenang", jenis: "saklar",
    bantu: "Hidup: hanya pemilik yang membuka laporan dan nilai stok toko ini. Mati: semua anggota toko ini juga bisa membuka laporan; konsultan bisa membuka daftar PPN masukan." },
  { field: "pembelianOlehSenior", kunci: "pembelian_oleh_senior", label: "Pembelian oleh kasir senior", bagian: "wewenang", jenis: "saklar",
    bantu: "Hidup: kasir senior boleh memasukkan pembelian, tagihan ongkir dan pembayaran supplier, tetapi setiap pembelian perlu persetujuan pemilik." },
  // [rev 3.47] (decision 329)
  { field: "adminPenuh", kunci: "admin_penuh", label: "Admin boleh mengurus pembelian, faktur pajak dan biaya toko ini", bagian: "wewenang", jenis: "saklar",
    bantu: "Hidup: admin toko ini boleh mencatat supplier, pembelian, tagihan ongkir, faktur pajak masukan dan pembayaran supplier dari rekening; setiap pembelian dan pembayaran perlu persetujuan pemilik. Mati: admin di toko ini hanya mengurus gaji." },
];

export const BAGIAN_TOKO: readonly { kunci: BagianToko; judul: string }[] = [
  { kunci: "identitas", judul: "Identitas" },
  { kunci: "kasir", judul: "Kasir" },
  { kunci: "batas", judul: "Batas tanpa persetujuan" },
  { kunci: "wewenang", judul: "Wewenang" },
];

export const PILIHAN_STOK_MINUS = [{ kunci: "peringatan", nama: "Peringatan" }, { kunci: "blokir", nama: "Blokir" }] as const;

/** What the form holds: text for the typed boxes (money as typed), a boolean for a switch, the chosen word for a choice. */
export type FormToko = Record<FieldToko, string | boolean>;
export type GalatToko = Partial<Record<FieldToko, string>>;

/** The form of the stored settings: money with thousands dots, empty text for none. */
export function formToko(t: PengaturanTokoBaris): FormToko {
  const f = {} as FormToko;
  for (const b of BIDANG_TOKO) {
    const v = t[b.field];
    f[b.field] = b.jenis === "uang" ? teksLimit(v as number) : b.jenis === "bulat" ? String(v) : b.jenis === "saklar" ? v === true : (v ?? "") as string;
  }
  return f;
}

type Baca = { ok: true; nilai: string | number | boolean | null } | { ok: false; galat: string };

/** The value of one box as it would be sent, or what is wrong with it. */
function bacaBidang(b: BidangToko, v: string | boolean): Baca {
  if (b.jenis === "saklar") return { ok: true, nilai: v === true };
  const teks = typeof v === "string" ? v : "";
  if (b.jenis === "pilihan") return PILIHAN_STOK_MINUS.some((p) => p.kunci === teks) ? { ok: true, nilai: teks } : { ok: false, galat: `${b.label}: pilih salah satu` };
  if (b.jenis === "teks" || b.jenis === "teksOpsi") {
    const t = rapi(teks);
    if (t === "") return b.jenis === "teks" ? { ok: false, galat: `${b.label} wajib diisi` } : { ok: true, nilai: null };
    if (panjang(t) > b.maks!) return { ok: false, galat: `${b.label} paling banyak ${b.maks} karakter` };
    if (b.field === "npwp" && !/^[0-9]{16}$/.test(t)) return { ok: false, galat: "NPWP harus 16 angka, tanpa titik atau tanda lain. Kosongkan bila tidak ada." };
    return { ok: true, nilai: t };
  }
  if (b.jenis === "uang") {
    const n = bacaLimit(teks);
    if (n === null) return { ok: false, galat: `${b.label} wajib diisi (isi 0 bila tidak ada)` };
    if (n === "salah") return { ok: false, galat: `${b.label}: rupiah bulat, angka saja (boleh dengan titik ribuan)` };
    if (n > b.maks!) return { ok: false, galat: `${b.label} paling banyak ${rupiah(b.maks!)}` };
    return { ok: true, nilai: n };
  }
  // bulat
  const t = rapi(teks);
  if (!/^[0-9]{1,3}$/.test(t)) return { ok: false, galat: `${b.label}: bilangan bulat ${b.min} sampai ${b.maks}` };
  const n = Number(t);
  if (n < b.min! || n > b.maks!) return { ok: false, galat: `${b.label}: harus ${b.min} sampai ${b.maks}` };
  return { ok: true, nilai: n };
}

/** The stored value in the form it is compared and sent in (text trimmed, empty optional text null). */
function nilaiTersimpan(b: BidangToko, t: PengaturanTokoBaris): string | number | boolean | null {
  const v = t[b.field];
  if (b.jenis === "teks") return rapi(v as string);
  if (b.jenis === "teksOpsi") return v === null ? null : rapi(v as string) || null;
  return v as string | number | boolean;
}

/** How a value reads in the confirmation: "Rp 500.000", "10%", "5 menit", "Hidup", "(kosong)". */
export function tampilNilai(b: BidangToko, v: string | number | boolean | null): string {
  if (v === null || v === "") return "(kosong)";
  if (b.jenis === "saklar") return v === true ? "Hidup" : "Mati";
  if (b.jenis === "uang") return rupiah(v as number);
  if (b.jenis === "bulat") return b.satuan === "%" ? `${v}%` : `${v} ${b.satuan}`;
  if (b.jenis === "pilihan") return PILIHAN_STOK_MINUS.find((p) => p.kunci === v)?.nama ?? String(v);
  return String(v);
}

export interface UbahToko {
  bidang: BidangToko;
  lama: string;
  baru: string;
  /** the value that is sent */
  nilai: string | number | boolean | null;
}

export interface AnalisisToko {
  /** a sentence per box that cannot be sent */
  galat: GalatToko;
  /** what differs from the stored settings (only the boxes that can be read) */
  ubah: UbahToko[];
  /** the simpan_toko payload with only the changed keys; null when something is wrong or nothing changed */
  muatan: M | null;
}

/** Checks the form against the stored settings. Never sends awalan_nota, mulai_jual, merek_cetak, pesan_nota or salinan_cetak. */
export function analisisToko(awal: PengaturanTokoBaris, f: FormToko): AnalisisToko {
  const galat: GalatToko = {};
  const ubah: UbahToko[] = [];
  for (const b of BIDANG_TOKO) {
    const h = bacaBidang(b, f[b.field]!);
    if (!h.ok) {
      galat[b.field] = h.galat;
      continue;
    }
    const lama = nilaiTersimpan(b, awal);
    if (h.nilai !== lama) ubah.push({ bidang: b, lama: tampilNilai(b, lama), baru: tampilNilai(b, h.nilai), nilai: h.nilai });
  }
  if (Object.keys(galat).length > 0 || ubah.length === 0) return { galat, ubah, muatan: null };
  const muatan: M = { versi: 1 };
  for (const u of ubah) muatan[u.bidang.kunci] = u.nilai;
  // the schema of the payload is the contract: a payload it would refuse never leaves the device
  return MuatanSimpanToko.safeParse(muatan).success ? { galat, ubah, muatan } : { galat, ubah, muatan: null };
}

/** The stored settings after the changes were saved (when the re-read could not be done). */
export function terapkanUbah(awal: PengaturanTokoBaris, ubah: readonly UbahToko[]): PengaturanTokoBaris {
  const baru = { ...awal } as Record<string, unknown>;
  for (const u of ubah) baru[u.bidang.field] = u.nilai;
  return baru as unknown as PengaturanTokoBaris;
}

// ================================================================= Pengaturan pajak

/** The database's defaults of a row with no other row in force (2.3.2, 3.1): PPN 12%, DPP 11/12. */
export const PAJAK_BAWAAN = { tarifPpnBp: 1200, dppPembilang: 11, dppPenyebut: 12, komisiDasarPersen: 50, komisiTarifBp: 500, komisiKodeObjek: null } as const;

const ms = (t: string): number => {
  const n = Date.parse(t);
  return Number.isNaN(n) ? 0 : n;
};

/**
 * The rows newest first, as _pengaturan_pajak_berlaku orders them: berlaku_mulai DESC, then dibuat_pada DESC. `daftar` is in the order PengaturanPajakToko
 * answers (berlaku_mulai, dibuat_pada, oldest first); two rows can never share both in the database, but a timestamp's microseconds are lost on the
 * device, so a tie goes to the row that comes later in that order.
 */
export function urutBaru(daftar: readonly PengaturanPajakBaris[]): PengaturanPajakBaris[] {
  return daftar.map((b, i) => ({ b, i }))
    .sort((x, y) => (x.b.berlakuMulai < y.b.berlakuMulai ? 1 : x.b.berlakuMulai > y.b.berlakuMulai ? -1 : 0) || ms(y.b.dibuatPada) - ms(x.b.dibuatPada) || y.i - x.i)
    .map((x) => x.b);
}

/** The row in force on a date: the newest one with berlaku_mulai <= date (null when there is none). */
export function barisBerlaku(daftar: readonly PengaturanPajakBaris[], tanggal: string): PengaturanPajakBaris | null {
  return urutBaru(daftar).find((b) => b.berlakuMulai <= tanggal) ?? null;
}

export type StatusPajak = "berlaku" | "akan" | "diganti" | "lalu";

export interface BarisPajakTampil {
  baris: PengaturanPajakBaris;
  /**
   * berlaku: in force today. akan: starts after today. diganti: never applies, a row made later has the same date. lalu: an earlier row that a
   * later date has taken over (it applied until then).
   */
  status: StatusPajak;
}

/** The list the screen shows, newest effective date first, with the status of each row on `hari` (the WIB date today). */
export function daftarPajak(daftar: readonly PengaturanPajakBaris[], hari: string): BarisPajakTampil[] {
  const baru = urutBaru(daftar);
  const sekarang = barisBerlaku(daftar, hari);
  const terbaruPerTanggal = new Map<string, PengaturanPajakBaris>();
  for (const b of baru) if (!terbaruPerTanggal.has(b.berlakuMulai)) terbaruPerTanggal.set(b.berlakuMulai, b);
  return baru.map((b) => ({
    baris: b,
    status: terbaruPerTanggal.get(b.berlakuMulai) !== b ? "diganti" : b.berlakuMulai > hari ? "akan" : b === sekarang ? "berlaku" : "lalu",
  }));
}

/** 1200 -> "12", 1150 -> "11,5", 825 -> "8,25" (basis points as a percentage). */
export function persenDariBp(bp: number): string {
  const utuh = Math.floor(bp / 100);
  const sisa = bp % 100;
  return sisa === 0 ? String(utuh) : `${utuh},${String(sisa).padStart(2, "0").replace(/0$/, "")}`;
}

/** "PPN 12% · DPP 11/12" from the stored numbers. */
export const teksPpn = (b: Pick<PengaturanPajakBaris, "tarifPpnBp" | "dppPembilang" | "dppPenyebut">): string =>
  `PPN ${persenDariBp(b.tarifPpnBp)}% · DPP ${b.dppPembilang}/${b.dppPenyebut}`;

export interface FormPajak {
  /** YYYY-MM-DD, "" while not chosen */
  berlakuMulai: string;
  /** null: nothing chosen yet */
  pkp: boolean | null;
  catatan: string;
  /**
   * [rev 3.52] (decision 387) the switch "Komisi dari selisih penuh". Absent: not touched, so it follows the row in force on the chosen date
   * (the date's row, or the one in force today while no date is chosen; false when there is none).
   */
  komisiSelisihPenuh?: boolean;
  /**
   * [rev 3.54] "Dasar PPh 21 komisi (%)", "Tarif PPh 21 komisi (%)" and "Kode objek pajak" as typed. Absent: not touched, so each follows the row in
   * force on the chosen date (as the switch above; the database's defaults 50 %, 5 % and no code when there is none).
   */
  komisiDasar?: string;
  komisiTarif?: string;
  komisiKode?: string;
}

/** The three PPh 21 boxes as the screen shows them. */
export function isianKomisiForm(daftar: readonly PengaturanPajakBaris[], f: FormPajak, hari: string): { dasar: string; tarif: string; kode: string } {
  const p = barisBerlaku(daftar, f.berlakuMulai !== "" ? f.berlakuMulai : hari) ?? PAJAK_BAWAAN;
  return { dasar: f.komisiDasar ?? String(p.komisiDasarPersen), tarif: f.komisiTarif ?? persenDariBp(p.komisiTarifBp), kode: f.komisiKode ?? p.komisiKodeObjek ?? "" };
}

/** "50" -> 50: a whole percentage 0..100; null otherwise. */
export const dasarDariTeks = (t: string): number | null => (/^\d{1,3}$/.test(rapi(t)) && Number(rapi(t)) <= 100 ? Number(rapi(t)) : null);
/** "2,5" -> 250: a percentage 0..100 with at most two decimals (comma or point), in basis points; null otherwise. */
export function bpDariTeks(t: string): number | null {
  const m = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(rapi(t));
  if (!m) return null;
  const bp = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return bp <= 10000 ? bp : null;
}

/** "PPh 21 komisi" of a stored row in the list and the confirmation. */
export const teksKomisiPph = (dasar: number, tarifBp: number, kode: string | null): string =>
  `Dasar ${dasar}% · Tarif ${persenDariBp(tarifBp)}%${kode ? ` · Kode ${kode}` : ""}`;

/** What these settings withhold, on an example commission. */
export function contohPph(dasar: number, tarifBp: number): string {
  const { pph21 } = potongKomisi(1_000_000, dasar, tarifBp);
  return pph21 === 0 ? "Komisi dibayar penuh, tanpa potongan PPh 21" : `Komisi ${rupiah(1_000_000)} dipotong PPh 21 ${rupiah(pph21)}`;
}

/** The value of the switch as the screen shows it and the payload sends it. */
export function selisihPenuhForm(daftar: readonly PengaturanPajakBaris[], f: FormPajak, hari: string): boolean {
  if (f.komisiSelisihPenuh !== undefined) return f.komisiSelisihPenuh;
  return barisBerlaku(daftar, f.berlakuMulai !== "" ? f.berlakuMulai : hari)?.komisiSelisihPenuh === true;
}

export const formPajakKosong = (): FormPajak => ({ berlakuMulai: "", pkp: null, catatan: "" });

const tanggalNyata = (t: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(t) && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;

export interface GalatPajak { berlakuMulai?: string; pkp?: string; catatan?: string; komisiDasar?: string; komisiTarif?: string; komisiKode?: string }

export function galatPajak(f: FormPajak, hari: string): GalatPajak {
  const g: GalatPajak = {};
  if (f.berlakuMulai === "") g.berlakuMulai = "Pilih tanggal berlaku";
  else if (!tanggalNyata(f.berlakuMulai)) g.berlakuMulai = "Tanggal tidak valid";
  else if (f.berlakuMulai < hari) g.berlakuMulai = `Tanggal berlaku tidak boleh sebelum hari ini (${tanggalTampil(hari)})`;
  if (f.pkp === null) g.pkp = "Pilih PKP atau Non-PKP";
  if (panjang(rapi(f.catatan)) > 200) g.catatan = "Catatan paling banyak 200 karakter";
  // an untouched box is the stored row's own value, so only what was typed can be wrong
  if (f.komisiDasar !== undefined && dasarDariTeks(f.komisiDasar) === null) g.komisiDasar = "Isi angka bulat 0 sampai 100";
  if (f.komisiTarif !== undefined && bpDariTeks(f.komisiTarif) === null) g.komisiTarif = "Isi 0 sampai 100, paling banyak 2 angka di belakang koma";
  if (f.komisiKode !== undefined && panjang(rapi(f.komisiKode)) > 20) g.komisiKode = "Kode objek paling banyak 20 karakter";
  return g;
}

export interface HasilPajak {
  /** the tambah_pengaturan_pajak payload; null when the form is wrong */
  muatan: M | null;
  galat: GalatPajak;
  /** the row in force on the chosen date (the one whose parameters are carried forward), null when there is none */
  berlaku: PengaturanPajakBaris | null;
}

/**
 * The payload of the form. The row in force on the chosen date (by the database's rule) gives every parameter unchanged; only pkp, berlaku_mulai and
 * catatan are the form's. With no row in force the parameters are left out and the database fills its defaults. harga_termasuk_ppn and berlaku_surut
 * are never sent.
 */
export function muatanPajak(daftar: readonly PengaturanPajakBaris[], f: FormPajak, hari: string): HasilPajak {
  const galat = galatPajak(f, hari);
  if (Object.keys(galat).length > 0 || f.pkp === null) return { muatan: null, galat, berlaku: null };
  const berlaku = barisBerlaku(daftar, f.berlakuMulai);
  const catatan = rapi(f.catatan) || null;
  const muatan: M = { versi: 1, berlaku_mulai: f.berlakuMulai, pkp: f.pkp };
  // sent on every row: a new row never resets it silently (and a database default of false is never relied on)
  muatan.komisi_selisih_penuh = selisihPenuhForm(daftar, f, hari);
  // what the three PPh 21 boxes show, on every row
  const k = isianKomisiForm(daftar, f, hari);
  const komisi = { komisi_dasar_persen: dasarDariTeks(k.dasar)!, komisi_tarif_bp: bpDariTeks(k.tarif)!, komisi_kode_objek: rapi(k.kode) || null };
  if (berlaku) {
    Object.assign(muatan, {
      tarif_ppn_bp: berlaku.tarifPpnBp, dpp_pembilang: berlaku.dppPembilang, dpp_penyebut: berlaku.dppPenyebut, aturan_pembulatan: berlaku.aturanPembulatan,
      dasar_ppn_faktur: berlaku.dasarPpnFaktur, dasar_ppn_eceran: berlaku.dasarPpnEceran, koreksi_bulan_lalu_kurangi_ppn: berlaku.koreksiBulanLaluKurangiPpn,
      ...komisi,
      kode_transaksi_default: berlaku.kodeTransaksiDefault, ppn_ongkir_dikreditkan: berlaku.ppnOngkirDikreditkan,
    });
  } else Object.assign(muatan, komisi);
  muatan.catatan = catatan;
  return { muatan, galat, berlaku };
}

/**
 * The lines of the confirmation: what will happen from the date, until when (a row that already exists with a later date still takes over on its
 * date), whether the status changes, and that the row cannot be removed. `daftar` is the store's rows as read.
 */
export function teksKonfirmasiPajak(namaToko: string, f: FormPajak, berlaku: PengaturanPajakBaris | null, daftar: readonly PengaturanPajakBaris[] = []): string[] {
  const p = berlaku ?? PAJAK_BAWAAN;
  const akibat = f.pkp
    ? `sebagai PKP dengan PPN ${persenDariBp(p.tarifPpnBp)}% (DPP ${p.dppPembilang}/${p.dppPenyebut})`
    : "tanpa PPN (Non-PKP)";
  // the next row by date after the chosen one (urutBaru: newest first, so the last match is the nearest date; of one date the newest-made row comes first)
  const nanti = urutBaru(daftar).filter((b) => b.berlakuMulai > f.berlakuMulai);
  const tanggalBerikut = nanti.length > 0 ? nanti[nanti.length - 1]!.berlakuMulai : null;
  const berikut = tanggalBerikut === null ? null : nanti.find((b) => b.berlakuMulai === tanggalBerikut)!;
  const baris = [`Mulai ${tanggalTampil(f.berlakuMulai)}, setiap nota baru ${namaToko} dihitung ${akibat}.`];
  const k = isianKomisiForm(daftar, f, f.berlakuMulai);
  const dasar = dasarDariTeks(k.dasar);
  const tarif = bpDariTeks(k.tarif);
  const pph = dasar !== null && tarif !== null ? teksKomisiPph(dasar, tarif, rapi(k.kode) || null) : null;
  const selisihPenuh = selisihPenuhForm(daftar, f, f.berlakuMulai);
  const teksSelisih = (ya: boolean) => (ya ? "dari selisih penuh" : "dari selisih dikurangi PPN");
  if (berikut) {
    // that row has its own PPh 21 too: said when it is another one than the form's, or the owner would think the new rate goes on
    const pphNanti = teksKomisiPph(berikut.komisiDasarPersen, berikut.komisiTarifBp, berikut.komisiKodeObjek);
    baris.push(`Tetapi mulai ${tanggalTampil(berikut.berlakuMulai)} berlaku pengaturan yang sudah ada (${berikut.pkp ? `PKP, ${teksPpn(berikut)}` : "Non-PKP"}${pph !== null && pph !== pphNanti ? `; PPh 21 komisi ${pphNanti}` : ""}${berikut.pkp && (berikut.komisiSelisihPenuh === true) !== selisihPenuh ? `; komisi dihitung ${teksSelisih(berikut.komisiSelisihPenuh === true)}` : ""}).`);
  }
  if (f.pkp) baris.push(`Komisi dihitung ${teksSelisih(selisihPenuh)}.`);
  if (pph !== null) baris.push(`PPh 21 komisi: ${pph}. ${contohPph(dasar!, tarif!)}.`);
  if (berlaku && berlaku.pkp === f.pkp) baris.push(`Status tidak berubah: pada tanggal itu ${namaToko} sudah ${berlaku.pkp ? "PKP" : "Non-PKP"}.`);
  baris.push("Pengaturan pajak tidak bisa dihapus atau diubah sesudahnya, dan nota yang sudah tersimpan tidak ikut berubah. Kalau salah, tambahkan pengaturan baru dengan tanggal yang sama: yang dibuat terakhir yang berlaku.");
  return baris;
}
