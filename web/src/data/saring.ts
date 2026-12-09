// Search and filter of the rows a list screen has already loaded (display only, on the device). Pure functions: the
// typed text is split into words; a row matches when EVERY word appears in at least one of its searchable fields.
import { angka, rupiah, tanggalTampil } from "./waktu.ts";

/** One searchable value of a row: text, an amount in whole rupiah, or nothing. */
export type Bidang = string | number | bigint | null | undefined;

/** Lower case, one space between words, no outer spaces. */
export const rapikan = (s: string): string => s.toLowerCase().replace(/\s+/g, " ").trim();

/** The text without thousand dots, dashes and slashes: "185.000" -> "185000", "INV-261207-001" -> "inv261207001". */
const padat = (s: string): string => s.replace(/[.\-/]/g, "");

/** The words of what was typed (lower case, no empty ones). */
export const kataDari = (teks: string): string[] => rapikan(teks).split(" ").filter(Boolean);

/** The strings one field stands for: an amount is also searchable as "185.000" and "Rp 185.000". */
function teksBidang(b: Bidang): string[] {
  if (b === null || b === undefined || b === "") return [];
  if (typeof b === "string") return [b];
  if (typeof b === "bigint") return [b.toString()];
  if (!Number.isFinite(b)) return [];
  return Number.isInteger(b) ? [String(b), angka(b), rupiah(b)] : [String(b)];
}

/** An ISO date as the screens show it, so "2026-12-07", "07-12-2026" and "20261207" all find it. */
export const bidangTanggal = (t: string | null | undefined): string[] => (t ? [t, tanggalTampil(t)] : []);

/**
 * Does the row match what was typed? Case does not matter and extra spaces are ignored. A word that has a digit also
 * matches without dots and dashes on both sides: 185000 and 185.000 find Rp 185.000; "inv261207001" finds INV-261207-001.
 * Nothing typed matches every row.
 */
export function cocok(teks: string, bidang: readonly Bidang[]): boolean {
  const kata = kataDari(teks);
  if (!kata.length) return true;
  const penuh = bidang.flatMap(teksBidang).map(rapikan);
  const rapat = penuh.map(padat);
  return kata.every((k) => {
    if (penuh.some((p) => p.includes(k))) return true;
    const kk = padat(k);
    return /\d/.test(k) && kk !== "" && rapat.some((p) => p.includes(kk));
  });
}

/** The rows that match (all of them when nothing is typed). */
export function saring<T>(baris: readonly T[], teks: string, bidang: (r: T) => readonly Bidang[]): T[] {
  return kataDari(teks).length ? baris.filter((r) => cocok(teks, bidang(r))) : [...baris];
}

/**
 * Does the text look like one complete nota number, so that a look in every date is worth offering? One word with a
 * digit and at least one dash or slash, like INV-261207-001, INV-261207-001-K or a paper number such as KW/12/0042.
 */
export function miripNomorNota(teks: string): boolean {
  const t = teks.trim();
  return t.length >= 5 && !/\s/.test(t) && /\d/.test(t) && /[-/]/.test(t) && /^[A-Za-z0-9][A-Za-z0-9\-/.]*[A-Za-z0-9]$/.test(t);
}

/** The date range of a quick button, from today's WIB date ("2026-12-07"): today, the last 7 days, or this month so far. */
export function rentangCepat(jenis: "hari" | "tujuh" | "bulan", hari: string): { dari: string; sampai: string } {
  if (jenis === "bulan") return { dari: `${hari.slice(0, 8)}01`, sampai: hari };
  if (jenis === "hari") return { dari: hari, sampai: hari };
  const d = new Date(`${hari}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 6);
  return { dari: d.toISOString().slice(0, 10), sampai: hari };
}
