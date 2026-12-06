// Normalisation and tokenising (spec 8.5.3). The same rules apply to item fields and to what the
// cashier types, so both sides always meet in one form.
//
//   1. Each character is folded: NFKD, combining marks dropped, lower case ("Kréém" -> "kreem").
//   2. Words are runs of letters; numbers are runs of digits with one optional decimal part, where a
//      decimal comma becomes a point ("0,8" -> "0.8").
//   3. A size is numbers joined by x, X, the multiplication sign or *, with or without spaces:
//      "1220x2440", "122 X 244", "122 × 244" all become one token "1220x2440" / "122x244".
//   4. A number and a letter run are separate tokens: "9mm" -> "9" "mm", "PLY009" -> "ply" "009".
//   5. Everything else (punctuation, dashes, brackets, repeated spaces) only separates tokens.

/** One token of a text, with where it came from in the original string (for highlighting). */
export interface Token {
  /** The normalised token text. */
  readonly teks: string;
  /** For each character of `teks`, its index in the original string. */
  readonly asal: readonly number[];
  /** Index in the original string of the first character (inclusive). */
  readonly mulai: number;
  /** Index in the original string just after the last character (exclusive). */
  readonly akhir: number;
  /** "angka" for numbers and sizes, "kata" for letter runs. */
  readonly jenis: "angka" | "kata";
}

// Sizes first, then numbers, then letter runs (any script after folding).
const POLA_TOKEN = /\d+(?:[.,]\d+)?(?:\s*[x×*]\s*\d+(?:[.,]\d+)?)+|\d+(?:[.,]\d+)?|\p{L}+/gu;
const TANDA = /\p{M}/gu;

function lipatHuruf(ch: string): string {
  const k = ch.charCodeAt(0);
  if (k < 128) return k >= 65 && k <= 90 ? String.fromCharCode(k + 32) : ch;
  return ch.normalize("NFKD").replace(TANDA, "").toLowerCase();
}

/** Folds a whole string, keeping for each folded character the index of its original character. */
export function lipat(s: string): { teks: string; asal: number[] } {
  let teks = "";
  const asal: number[] = [];
  for (let i = 0; i < s.length; ) {
    const cp = s.codePointAt(i)!;
    const ch = String.fromCodePoint(cp);
    const f = lipatHuruf(ch);
    for (let j = 0; j < f.length; j++) asal.push(i);
    teks += f;
    i += ch.length;
  }
  return { teks, asal };
}

/** Splits a string into normalised tokens with their original positions. */
export function tokenkan(s: string): Token[] {
  const { teks, asal } = lipat(s);
  const hasil: Token[] = [];
  POLA_TOKEN.lastIndex = 0;
  for (let m = POLA_TOKEN.exec(teks); m !== null; m = POLA_TOKEN.exec(teks)) {
    const mentah = m[0];
    const awal = m.index;
    const angka = mentah.charCodeAt(0) >= 48 && mentah.charCodeAt(0) <= 57;
    let t = "";
    const a: number[] = [];
    for (let j = 0; j < mentah.length; j++) {
      let c = mentah[j]!;
      if (angka) {
        if (c === " " || c === "\t" || /\s/.test(c)) continue;
        if (c === "×" || c === "*") c = "x";
        else if (c === ",") c = ".";
      }
      t += c;
      a.push(asal[awal + j]!);
    }
    hasil.push({ teks: t, asal: a, mulai: a[0]!, akhir: a[a.length - 1]! + 1, jenis: angka ? "angka" : "kata" });
  }
  return hasil;
}

/** The normalised form of a text: its tokens joined by one space. */
export function normalisasi(s: string): string {
  return tokenkan(s)
    .map((t) => t.teks)
    .join(" ");
}

/** A code without separators, for "whole code typed" matching: "HPL-0001" -> "hpl0001". */
export function kompak(s: string): string {
  return tokenkan(s)
    .map((t) => t.teks)
    .join("");
}

/** Whether a token is a size (numbers joined by x). */
export function adalahUkuran(t: string): boolean {
  return t.includes("x");
}

/**
 * Extra index words for a size token: each of its parts ("1220x2440" -> "1220", "2440"), and the
 * same size in the other unit when every part is a whole 3-digit number (cm, "122x244" ->
 * "1220x2440") or a whole 4-digit number ending in 0 (mm, "1220x2440" -> "122x244").
 * Sheet sizes are written both ways in this trade; "4x8" (feet) has 1-digit parts and is left alone.
 */
export function aliasUkuran(t: string): string[] {
  if (!adalahUkuran(t)) return [];
  const bagian = t.split("x");
  const alias = new Set<string>();
  for (const b of bagian) if (b !== "") alias.add(b);
  const bulat = bagian.every((b) => /^\d+$/.test(b));
  if (bulat && bagian.every((b) => b.length === 3)) alias.add(bagian.map((b) => b + "0").join("x"));
  if (bulat && bagian.every((b) => b.length === 4 && b.endsWith("0"))) alias.add(bagian.map((b) => b.slice(0, 3)).join("x"));
  alias.delete(t);
  return [...alias];
}

/** Measurement units that may follow a number; such a query word is "soft" (spec 8.5.3). */
export const SATUAN_UKUR: ReadonlySet<string> = new Set([
  "mm", "cm", "m", "meter", "mtr", "ml", "l", "lt", "ltr", "liter", "kg", "g", "gr", "gram", "ons", "inch", "in", "inci",
]);

/**
 * The index words of each token of a field: the token itself first, then its aliases. Besides
 * `aliasUkuran`, a size written with units, "20cm x 4m" or "20 cm x 4 m", also gives the first
 * number the alias "20x4" (and that size's own aliases), so a cashier typing "20x4" finds it.
 */
export function kataIndeks(tokens: readonly Token[]): string[][] {
  const hasil = tokens.map((t) => [t.teks, ...aliasUkuran(t.teks)]);
  for (let i = 0; i < tokens.length; i++) {
    const a = tokens[i]!;
    if (a.jenis !== "angka" || adalahUkuran(a.teks)) continue;
    let j = i + 1;
    if (tokens[j]?.jenis === "kata" && SATUAN_UKUR.has(tokens[j]!.teks)) j++;
    if (tokens[j]?.teks !== "x") continue;
    const b = tokens[j + 1];
    if (b === undefined || b.jenis !== "angka" || adalahUkuran(b.teks)) continue;
    const ukuran = `${a.teks}x${b.teks}`;
    for (const w of [ukuran, ...aliasUkuran(ukuran)]) if (!hasil[i]!.includes(w)) hasil[i]!.push(w);
  }
  return hasil;
}
