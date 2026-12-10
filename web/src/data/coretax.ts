// The Coretax form (catat_coretax, 4.5) on the device: what is cleaned and checked before sending, and the sentence for every refusal.
// The database decides (same rules, decision 298); the device only keeps an obviously wrong entry from being sent.
import { PESAN_KODE } from "@pos/kontrak";
import { pesanJawaban } from "./kirim.ts";

/** Characters pasted text can carry that look like nothing: zero-width spaces and joiners, the word joiner, the byte order mark, the Mongolian vowel separator, NEL. */
const TAK_TERLIHAT = /[​‌‍⁠﻿᠎\u0085]/g;
const hitung = (s: string) => [...s].length;

/** The number as it is sent: invisible characters removed, spaces at both ends removed (inner spaces are kept, to be refused). */
export const bersihNomor = (t: string): string => t.replace(TAK_TERLIHAT, "").trim();
/** The status as it is sent. */
export const bersihStatus = (t: string): string => t.replace(TAK_TERLIHAT, "").trim();

export interface IsianCoretax { nomor: string; tanggal: string; status: string }
export type HasilPeriksaCoretax = { ok: true; muatan: { coretax_nomor: string; coretax_tanggal: string; coretax_status: string } } | { ok: false; kolom: "nomor" | "tanggal" | "status"; pesan: string };

/** Sentences of the checks, shared by the device's own checks and the database's refusals of the same rule. */
export const PESAN_CORETAX = {
  nomorKosong: "Nomor Coretax wajib diisi",
  nomorSpasi: "Nomor Coretax tidak boleh berisi spasi",
  nomorPanjang: "Nomor Coretax paling banyak 40 karakter",
  tanggalKosong: "Tanggal Coretax wajib diisi",
  tanggalSebelumNota: "Tanggal Coretax tidak boleh sebelum tanggal nota",
  tanggalMasaDepan: "Tanggal Coretax tidak boleh di masa depan",
  statusKosong: "Status Coretax wajib diisi",
  statusPanjang: "Status Coretax paling banyak 40 karakter",
} as const;

/** The form against what the device knows: the nota's date and today (WIB). Returns the exact payload fields, or the first problem. */
export function periksaCoretax(i: IsianCoretax, tanggalNota: string, hari: string): HasilPeriksaCoretax {
  const nomor = bersihNomor(i.nomor);
  const status = bersihStatus(i.status);
  if (nomor === "") return { ok: false, kolom: "nomor", pesan: PESAN_CORETAX.nomorKosong };
  if (/\s/.test(nomor)) return { ok: false, kolom: "nomor", pesan: PESAN_CORETAX.nomorSpasi };
  if (hitung(nomor) > 40) return { ok: false, kolom: "nomor", pesan: PESAN_CORETAX.nomorPanjang };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.tanggal)) return { ok: false, kolom: "tanggal", pesan: PESAN_CORETAX.tanggalKosong };
  if (i.tanggal < tanggalNota) return { ok: false, kolom: "tanggal", pesan: PESAN_CORETAX.tanggalSebelumNota };
  if (i.tanggal > hari) return { ok: false, kolom: "tanggal", pesan: PESAN_CORETAX.tanggalMasaDepan };
  if (status === "") return { ok: false, kolom: "status", pesan: PESAN_CORETAX.statusKosong };
  if (hitung(status) > 40) return { ok: false, kolom: "status", pesan: PESAN_CORETAX.statusPanjang };
  return { ok: true, muatan: { coretax_nomor: nomor, coretax_tanggal: i.tanggal, coretax_status: status } };
}

/** The sentence for a refusal of catat_coretax (each code and each `sebab` the action can give). */
export function pesanCatatCoretax(j: { kode: string; pesan?: string; rincian?: unknown }): string {
  const r = (j.rincian ?? {}) as { kolom?: string; sebab?: string };
  if (j.kode === "MUATAN_TIDAK_VALID") {
    if (r.kolom === "coretax_nomor") return r.sebab === "spasi" ? PESAN_CORETAX.nomorSpasi : "Nomor Coretax tidak valid";
    if (r.kolom === "coretax_tanggal") return r.sebab === "sebelum_nota" ? PESAN_CORETAX.tanggalSebelumNota : r.sebab === "masa_depan" ? PESAN_CORETAX.tanggalMasaDepan : "Tanggal Coretax tidak valid";
    if (r.kolom === "coretax_status") return "Status Coretax tidak valid";
  }
  if (j.kode === "NOTA_BUKAN_FAKTUR") return "Nota ini bukan faktur pajak, jadi tidak dicatat di Coretax";
  if (j.kode === "PERAN_TIDAK_BOLEH") return "Hanya pemilik yang boleh mencatat Coretax";
  return PESAN_KODE[j.kode] ?? pesanJawaban({ kode: j.kode, pesan: j.pesan ?? j.kode });
}

/** What a task asks the owner to do, in words, from the kind the database gave (never worked out here). */
export function kerjaanTugas(t: { jenisEfektif: "perlu_pengganti" | "perlu_pembatalan"; nomor: string; notaTujuanNomor: string | null }): string {
  return t.jenisEfektif === "perlu_pengganti"
    ? `Catat nota pengganti ${t.notaTujuanNomor ?? "?"} di Coretax`
    : `Batalkan faktur ${t.nomor} di Coretax, lalu catat statusnya dibatalkan`;
}
