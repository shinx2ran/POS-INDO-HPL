// The customer form of the Pelanggan screen (spec 2.3.11, 2.3.12, 4.5): what the form holds, the checks the device makes before anything is sent, and the
// exact payloads of simpan_pelanggan and simpan_syarat_pelanggan. [Builder decision] The database decides (it refuses what is wrong with a code);
// these checks only keep an obviously wrong request from leaving the device.
//   * simpan_pelanggan: a new customer sends every field it has; an existing one sends ONLY what changed (a key left out keeps the stored value;
//     null clears a text or the identity), and never its kode. [Builder decision] The read (VPelangganToko) shows only the last 4 digits of the
//     identity number, so an existing customer's number box starts empty: empty = "not changed", typed = the new number.
//   * simpan_syarat_pelanggan: the action stores the WHOLE row of the store (an absent key is standar / false / null / null), so all four keys go every time.
import { KODE_POLA } from "@pos/kontrak";
import type { PelangganToko, TingkatHarga } from "./jenis.ts";

type M = Record<string, unknown>;

export const JENIS_PELANGGAN = [
  { kunci: "langganan", nama: "Langganan" },
  { kunci: "tukang", nama: "Tukang" },
  { kunci: "kontraktor", nama: "Kontraktor" },
  { kunci: "internal", nama: "Internal" },
] as const;
export const ORANG_BADAN = [
  { kunci: "orang_pribadi", nama: "Orang pribadi" },
  { kunci: "badan", nama: "Badan" },
] as const;
export const JENIS_IDENTITAS = [
  { kunci: "npwp", nama: "NPWP" },
  { kunci: "nik", nama: "NIK" },
  { kunci: "paspor", nama: "Paspor" },
  { kunci: "lainnya", nama: "Lainnya" },
] as const;
export const TINGKAT_PELANGGAN: readonly { kunci: TingkatHarga; nama: string }[] = [
  { kunci: "standar", nama: "Standar" },
  { kunci: "tukang", nama: "Tukang" },
  { kunci: "langganan", nama: "Langganan" },
];
export const namaTingkat = (t: TingkatHarga | null): string => TINGKAT_PELANGGAN.find((x) => x.kunci === (t ?? "standar"))!.nama;

const rapiTeks = (s: string) => s.replace(/^[ \t\r\n ]+|[ \t\r\n ]+$/g, "");
const panjang = (s: string) => [...s].length;

// ---------------------------------------------------------------- the customer

/** The customer as loaded: what to compare with. */
export interface AwalPelanggan {
  nama: string;
  telepon: string;
  alamat: string;
  jenis: string;
  orangBadan: string;
  jenisIdentitas: string;
  jenisNotaBiasa: "eceran" | "faktur_pajak";
  terimaKomisi: boolean;
  catatan: string;
  aktif: boolean;
}

export interface FormPelanggan {
  /** null: a new customer */
  id: string | null;
  kode: string;
  nama: string;
  telepon: string;
  alamat: string;
  jenis: string;
  orangBadan: string;
  /** "" = none */
  jenisIdentitas: string;
  /** typed number; "" on an existing customer = not changed */
  nomorIdentitas: string;
  /** the last 4 digits of the stored number (display only), null when there is none */
  identitasAkhir: string | null;
  jenisNotaBiasa: "eceran" | "faktur_pajak";
  terimaKomisi: boolean;
  catatan: string;
  aktif: boolean;
  /** the customer as loaded; null for a new customer */
  awal: AwalPelanggan | null;
}

export function formBaru(): FormPelanggan {
  return {
    id: null, kode: "", nama: "", telepon: "", alamat: "", jenis: "langganan", orangBadan: "orang_pribadi", jenisIdentitas: "", nomorIdentitas: "", identitasAkhir: null,
    jenisNotaBiasa: "eceran", terimaKomisi: false, catatan: "", aktif: true, awal: null,
  };
}

/** The form of an existing customer, from its row of DaftarPelanggan. */
export function formDari(p: PelangganToko): FormPelanggan {
  const awal: AwalPelanggan = {
    nama: p.nama, telepon: p.telepon ?? "", alamat: p.alamat ?? "", jenis: p.jenis ?? "langganan", orangBadan: p.orangBadan ?? "orang_pribadi",
    jenisIdentitas: p.jenisIdentitas ?? "", jenisNotaBiasa: p.jenisNotaBiasa, terimaKomisi: p.terimaKomisi, catatan: p.catatanKasir ?? "", aktif: p.aktif,
  };
  return {
    id: p.pelangganId, kode: p.kode, nama: awal.nama, telepon: awal.telepon, alamat: awal.alamat, jenis: awal.jenis, orangBadan: awal.orangBadan,
    jenisIdentitas: awal.jenisIdentitas, nomorIdentitas: "", identitasAkhir: p.identitasAkhir, jenisNotaBiasa: awal.jenisNotaBiasa, terimaKomisi: awal.terimaKomisi,
    catatan: awal.catatan, aktif: awal.aktif, awal,
  };
}

export interface HasilMuatan {
  /** the payload to send, null when there is nothing to send or something is wrong */
  muatan: M | null;
  /** a sentence for the user when `muatan` is null */
  masalah: string | null;
}

/**
 * The simpan_pelanggan payload of the form, or the sentence saying what is wrong. An existing customer sends only what changed (and says
 * "Tidak ada yang berubah" when nothing did); a new customer sends all it has.
 */
export function muatanPelanggan(f: FormPelanggan): HasilMuatan {
  const gagal = (masalah: string): HasilMuatan => ({ muatan: null, masalah });
  const baru = f.id === null;
  const kode = rapiTeks(f.kode);
  const nama = rapiTeks(f.nama);
  const telepon = rapiTeks(f.telepon);
  const alamat = rapiTeks(f.alamat);
  const nomor = rapiTeks(f.nomorIdentitas);
  const catatan = rapiTeks(f.catatan);
  if (baru && (kode === "" || !KODE_POLA.test(kode))) return gagal("Kode pelanggan wajib: 1 sampai 20 karakter, tanpa spasi");
  if (nama === "" || panjang(nama) > 100) return gagal("Nama pelanggan wajib, paling banyak 100 karakter");
  if (panjang(telepon) > 40) return gagal("Telepon paling banyak 40 karakter");
  if (panjang(alamat) > 250) return gagal("Alamat paling banyak 250 karakter");
  if (panjang(catatan) > 200) return gagal("Catatan kasir paling banyak 200 karakter");
  if (panjang(nomor) > 40) return gagal("Nomor identitas paling banyak 40 karakter");
  if (nomor !== "" && f.jenisIdentitas === "") return gagal("Pilih jenis identitas untuk nomor yang diisi");
  if (nomor !== "" && (f.jenisIdentitas === "npwp" || f.jenisIdentitas === "nik") && !/^[0-9]{16}$/.test(nomor)) return gagal("NPWP dan NIK: 16 angka, tanpa titik atau tanda lain");

  const p: M = { id: f.id };
  if (baru) {
    Object.assign(p, { kode, nama, jenis: f.jenis, orang_badan: f.orangBadan });
    if (telepon !== "") p.telepon = telepon;
    if (alamat !== "") p.alamat = alamat;
    if (f.jenisIdentitas !== "") p.jenis_identitas = f.jenisIdentitas;
    if (nomor !== "") p.nomor_identitas = nomor;
    if (f.jenisNotaBiasa !== "eceran") p.jenis_nota_biasa = f.jenisNotaBiasa;
    if (f.terimaKomisi) p.terima_komisi = true;
    if (catatan !== "") p.catatan_kasir = catatan;
    if (!f.aktif) p.aktif = false;
  } else {
    const a = f.awal!;
    if (nama !== a.nama) p.nama = nama;
    if (telepon !== a.telepon) p.telepon = telepon === "" ? null : telepon;
    if (alamat !== a.alamat) p.alamat = alamat === "" ? null : alamat;
    if (f.jenis !== a.jenis) p.jenis = f.jenis;
    if (f.orangBadan !== a.orangBadan) p.orang_badan = f.orangBadan;
    if (f.jenisIdentitas !== a.jenisIdentitas) {
      p.jenis_identitas = f.jenisIdentitas === "" ? null : f.jenisIdentitas;
      // no identity type means no identity number: both are cleared together
      if (f.jenisIdentitas === "") p.nomor_identitas = null;
    }
    if (nomor !== "") p.nomor_identitas = nomor;
    if (f.jenisNotaBiasa !== a.jenisNotaBiasa) p.jenis_nota_biasa = f.jenisNotaBiasa;
    if (f.terimaKomisi !== a.terimaKomisi) p.terima_komisi = f.terimaKomisi;
    if (catatan !== a.catatan) p.catatan_kasir = catatan === "" ? null : catatan;
    if (f.aktif !== a.aktif) p.aktif = f.aktif;
    if (Object.keys(p).length === 1) return gagal("Tidak ada yang berubah");
  }
  return { muatan: { versi: 1, pelanggan: p }, masalah: null };
}

// ---------------------------------------------------------------- the terms of the store

const MAKS_LIMIT = 9_000_000_000_000;
/** An amount as typed: digits only, or dot-separated thousands (the first group 1-3 digits, every later group exactly 3); no leading zero; "Rp" in front is allowed. */
const POLA_UANG = /^(?:rp\.?\s*)?(0|[1-9][0-9]*|[1-9][0-9]{0,2}(?:\.[0-9]{3})+)$/i;

/**
 * What is in the limit box: a whole-rupiah amount ("5000000", "5.000.000", with an optional "Rp" in front; 0 is allowed), null when empty (no limit),
 * or "salah" for anything else (commas, decimals, a minus, letters, "Rp" or "." alone, grouping that is not thousands, a leading zero, more than
 * Rp 9.000.000.000.000). The number returned is the one that is sent (a safe integer, as the payload's `Uang`).
 */
export function bacaLimit(teks: string): number | null | "salah" {
  const t = teks.trim();
  if (t === "") return null;
  const m = POLA_UANG.exec(t);
  if (!m) return "salah";
  const digit = m[1]!.replace(/\./g, "");
  if (digit.length > 13) return "salah";
  const n = Number(digit);
  return n > MAKS_LIMIT ? "salah" : n;
}

/** What is in the days box: a whole number 1 to 365, null when empty, or "salah". */
export function bacaHari(teks: string): number | null | "salah" {
  const t = teks.trim();
  if (t === "") return null;
  if (!/^[1-9][0-9]{0,2}$/.test(t)) return "salah";
  const n = Number(t);
  return n > 365 ? "salah" : n;
}

/** The text a limit box starts with: thousands dots, "" for none. */
export const teksLimit = (n: number | null): string => (n === null ? "" : n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, "."));

export interface FormSyarat {
  pelangganId: string;
  tingkat: TingkatHarga;
  tempoBoleh: boolean;
  limit: string;
  hari: string;
  /** the terms as loaded (what to compare with) */
  awal: { tingkat: TingkatHarga; tempoBoleh: boolean; limit: number | null; hari: number | null };
}

/**
 * The terms of a customer in the active store, from its row of DaftarPelanggan. [Builder decision] The read has `tempoAktif` = the customer's
 * tempo_boleh AND the store's tempo switch (8.3); it is the only form of tempo_boleh the device can read.
 */
export function formSyaratDari(p: PelangganToko): FormSyarat {
  const awal = { tingkat: p.tingkatHarga ?? "standar", tempoBoleh: p.tempoAktif, limit: p.limitTempo, hari: p.lamaTempoHari };
  return { pelangganId: p.pelangganId, tingkat: awal.tingkat, tempoBoleh: awal.tempoBoleh, limit: teksLimit(awal.limit), hari: awal.hari === null ? "" : String(awal.hari), awal };
}

/** The simpan_syarat_pelanggan payload (the whole row), or the sentence saying what is wrong; "Tidak ada yang berubah" when nothing differs. */
export function muatanSyarat(f: FormSyarat): HasilMuatan {
  const limit = bacaLimit(f.limit);
  if (limit === "salah") return { muatan: null, masalah: "Limit tempo: rupiah bulat, angka saja (paling banyak Rp 9.000.000.000.000). Kosongkan bila tanpa limit." };
  const hari = bacaHari(f.hari);
  if (hari === "salah") return { muatan: null, masalah: "Lama tempo: bilangan bulat 1 sampai 365 hari. Kosongkan bila tidak ada." };
  const a = f.awal;
  if (f.tingkat === a.tingkat && f.tempoBoleh === a.tempoBoleh && limit === a.limit && hari === a.hari) return { muatan: null, masalah: "Tidak ada yang berubah" };
  return { muatan: { versi: 1, pelanggan_id: f.pelangganId, tingkat_harga: f.tingkat, tempo_boleh: f.tempoBoleh, limit_tempo: limit, lama_tempo_hari: hari }, masalah: null };
}

// ---------------------------------------------------------------- what is unsaved, and the form after a confirmed save

/** Whether the customer part of the dialog differs from what is saved (a new customer: from the empty form). */
export function formBerubah(f: FormPelanggan): boolean {
  const a = f.awal ?? { nama: "", telepon: "", alamat: "", jenis: "langganan", orangBadan: "orang_pribadi", jenisIdentitas: "", jenisNotaBiasa: "eceran" as const, terimaKomisi: false, catatan: "", aktif: true };
  return (f.id === null && rapiTeks(f.kode) !== "") || rapiTeks(f.nama) !== a.nama || rapiTeks(f.telepon) !== a.telepon || rapiTeks(f.alamat) !== a.alamat || f.jenis !== a.jenis
    || f.orangBadan !== a.orangBadan || f.jenisIdentitas !== a.jenisIdentitas || rapiTeks(f.nomorIdentitas) !== "" || f.jenisNotaBiasa !== a.jenisNotaBiasa
    || f.terimaKomisi !== a.terimaKomisi || rapiTeks(f.catatan) !== a.catatan || f.aktif !== a.aktif;
}

/** Whether the terms part differs from what is saved (a box that cannot be read counts as changed). */
export function syaratBerubah(s: FormSyarat): boolean {
  const limit = bacaLimit(s.limit);
  const hari = bacaHari(s.hari);
  return s.tingkat !== s.awal.tingkat || s.tempoBoleh !== s.awal.tempoBoleh || limit === "salah" || limit !== s.awal.limit || hari === "salah" || hari !== s.awal.hari;
}

/** The customer part after its save was confirmed: what was sent is now the stored state (a typed identity number is not readable again, only its last 4 digits). */
export function setelahSimpanPelanggan(f: FormPelanggan, id: string): FormPelanggan {
  const nomor = rapiTeks(f.nomorIdentitas);
  const awal: AwalPelanggan = {
    nama: rapiTeks(f.nama), telepon: rapiTeks(f.telepon), alamat: rapiTeks(f.alamat), jenis: f.jenis, orangBadan: f.orangBadan, jenisIdentitas: f.jenisIdentitas,
    jenisNotaBiasa: f.jenisNotaBiasa, terimaKomisi: f.terimaKomisi, catatan: rapiTeks(f.catatan), aktif: f.aktif,
  };
  const akhir = f.jenisIdentitas === "" ? null : nomor !== "" ? nomor.slice(-4) : f.identitasAkhir;
  return { ...f, id, kode: rapiTeks(f.kode), nama: awal.nama, telepon: awal.telepon, alamat: awal.alamat, catatan: awal.catatan, nomorIdentitas: "", identitasAkhir: akhir, awal };
}

/** The terms part after its save was confirmed. */
export function setelahSimpanSyarat(s: FormSyarat): FormSyarat {
  const limit = bacaLimit(s.limit);
  const hari = bacaHari(s.hari);
  return { ...s, awal: { tingkat: s.tingkat, tempoBoleh: s.tempoBoleh, limit: limit === "salah" ? s.awal.limit : limit, hari: hari === "salah" ? s.awal.hari : hari } };
}

/** The terms of a customer that has none in this store yet: Standar and no tempo. */
export const syaratKosong = (pelangganId: string): FormSyarat => ({ pelangganId, tingkat: "standar", tempoBoleh: false, limit: "", hari: "", awal: { tingkat: "standar", tempoBoleh: false, limit: null, hari: null } });

/** An existing customer whose tax identity and faktur status only the owner may change for a non-owner (0420: komisi or faktur_pajak, stored). */
export const dikunciPemilik = (f: FormPelanggan, pemilik: boolean): boolean => !pemilik && f.awal !== null && (f.awal.terimaKomisi || f.awal.jenisNotaBiasa === "faktur_pajak");

/**
 * [rev 3.54] (decision 402) The words of UBAH_KHUSUS_PEMILIK on the customer form. The read does not say that somebody was paid commission, so
 * `dikunciPemilik` cannot lock his boxes beforehand: the refusal explains it. undefined for any other answer.
 */
export function pesanKhususPemilik(j: { kode: string; rincian?: unknown } | null): string | undefined {
  if (j?.kode !== "UBAH_KHUSUS_PEMILIK") return undefined;
  const kolom = (j.rincian as { kolom?: unknown } | null | undefined)?.kolom;
  if (kolom === "terima_komisi") return "Hanya Pemilik yang bisa mengubah Tukang komisi tetap.";
  if (kolom === "jenis_nota_biasa") return "Hanya Pemilik yang bisa mengubah pelanggan faktur pajak menjadi eceran.";
  return "Nama, NIK/NPWP, dan pilihan orang atau badan pelanggan ini hanya bisa diubah Pemilik, karena ia pelanggan faktur pajak atau tukang yang sudah menerima komisi.";
}
