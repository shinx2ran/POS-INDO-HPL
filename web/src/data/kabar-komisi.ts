// [rev 3.54] (PLAN.md R2g, findings 45, 46, 56) News of a commission payment whose own screen is gone. A payment is sent from the panel after the
// sale or from the dialog of "Saldo" / "Belum dibayar"; both may be left while it is on its way. Its request and a late ok are kept by `useNiat`
// (sessionStorage, per user and store); a late refusal is kept here, in memory, until one place has told it. `bunyikan` says that something
// changed, so the place that is on screen looks again.
import type { Jawaban } from "@pos/kontrak";
import { useSyncExternalStore } from "react";

/** The storage names (useNiat) of the payments sent from the panel after the sale (intent `bayar:<nota>`) and from a balance (`bayar:<person>`). */
export const NIAT_PANEL = "bayar-komisi";
export const NIAT_SALDO = "saldo-komisi";

/** The copy kept with a payment: enough to name it when its screen or its row is gone. */
export interface TampilBayarKomisi { nama: string; label: string; penerimaId?: string; bruto?: number }
/** The copy read back (any JSON may be in the storage): the person's name, or "Tukang" when it cannot be told. */
export const tampilBayar = (x: unknown): TampilBayarKomisi => {
  const t = (x && typeof x === "object" ? x : {}) as Partial<TampilBayarKomisi>;
  return { nama: typeof t.nama === "string" && t.nama ? t.nama : "Tukang", label: typeof t.label === "string" ? t.label : "", penerimaId: t.penerimaId, bruto: typeof t.bruto === "number" ? t.bruto : undefined };
};

/**
 * [rev 3.54] (decision 410) A warning of a sale, a Koreksi or a Batalkan as the till and Riwayat say it: the house owner may be standing there, so
 * the one about a commission goes without the word and the amount (the owner reads it in "Proyek & Komisi", tab Saldo). Every other one as it is.
 */
export function teksPeringatan(p: Jawaban["peringatan"][number]): string {
  if (!p.kode.startsWith("KOMISI_")) return p.pesan;
  const nama = (p.rincian as { nama?: unknown } | null)?.nama;
  return `Pembayaran untuk ${typeof nama === "string" && nama ? nama : "tukang"} perlu dicek Pemilik di menu Proyek & Komisi.`;
}

/** Refused because somebody else paid him since: nothing may be said about what is still owed (decisions 413, 414). */
export const SUDAH_BERUBAH: ReadonlySet<string> = new Set(["KOMISI_SALDO_BERUBAH", "KOMISI_MELEBIHI_SALDO"]);

/** After a Koreksi: part of his commission may be paid already, or none is left, so nothing is claimed; only where to look. */
export const teksCekPembayaran = (nama: string): string => `Cek pembayaran untuk ${nama} di menu Proyek & Komisi.`;

export interface TolakTerlambat { uid: string; toko: string; simpan: string; nama: string; tukang: string; penerimaId: string; jawaban: Jawaban }
let tolakan: TolakTerlambat[] = [];
let versi = 0;
const pendengar = new Set<() => void>();

/** Something about a payment whose screen was left has changed (an ok or a refusal landed, or its outcome stays unknown). */
export function bunyikan(): void {
  versi++;
  for (const f of [...pendengar]) f();
}
/** A refusal that landed after its dialog or panel was gone: kept until it is told. */
export function titipTolak(x: TolakTerlambat): void {
  tolakan = [...tolakan.filter((y) => !(y.uid === x.uid && y.toko === x.toko && y.simpan === x.simpan && y.nama === x.nama)), x];
  bunyikan();
}
/** Takes the refusals of a user's payments in a store (of one storage name, and one payment when it is named). */
export function ambilTolak(uid: string, toko: string, simpan: string, nama?: string): TolakTerlambat[] {
  const milik = (x: TolakTerlambat) => x.uid === uid && x.toko === toko && x.simpan === simpan && (nama === undefined || x.nama === nama);
  const hasil = tolakan.filter(milik);
  if (hasil.length) tolakan = tolakan.filter((x) => !milik(x));
  return hasil;
}
/**
 * The payments recorded from this tab (memory only), each with its place in the order of what happened here. A sale's panel, a refusal and a "belum
 * dibayar" sentence take their own place (`urutKini`) when they are made: a payment after it means that they are no longer true. Without this the
 * same commission could be paid from the list and again from the panel of the nota that was left open.
 */
let urut = 0;
let bayaran: { toko: string; penerimaId: string; notaId: string | null; urut: number }[] = [];
export const urutKini = (): number => ++urut;
/** When each payment request was sent first, by its key: one that is confirmed late belongs before the sales made meanwhile. */
const pertamaKirim = new Map<string, number>();
export function mulaiBayar(kunci: string): void {
  if (!pertamaKirim.has(kunci)) pertamaKirim.set(kunci, ++urut);
}
/** `ulangan`: the answer is that of a request recorded before; it takes the place of its first send (unknown after a reload: now). */
export function catatBayaran({ kunci, ulangan, ...x }: { toko: string; penerimaId: string; notaId: string | null; kunci: string; ulangan: boolean }): void {
  bayaran = [...bayaran.slice(-199), { ...x, urut: (ulangan ? pertamaKirim.get(kunci) : undefined) ?? ++urut }];
  bunyikan();
}
/** Whether the person was paid in the store after `sejak`; `tanpaNota`: only a payment from his balance (one that names no nota) counts. */
export const dibayarSejak = (toko: string, penerimaId: string, sejak: number, tanpaNota = false): boolean =>
  bayaran.some((b) => b.toko === toko && b.penerimaId === penerimaId && b.urut > sejak && (!tanpaNota || b.notaId === null));

/** Changes with every `bunyikan`. */
export const useVersiKabar = (): number => useSyncExternalStore((f) => { pendengar.add(f); return () => { pendengar.delete(f); }; }, () => versi);
