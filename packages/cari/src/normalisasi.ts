// Normalisation and tokenising (spec 8.5.3). The same rules apply to item fields and to what the
// cashier types, so both sides always meet in one form.
//
//   1. Each character is folded: NFKD, combining marks dropped, lower case ("Kréém" -> "kreem").
//   2. Words are runs of letters; numbers are runs of digits with one optional decimal part, where a
//      decimal comma becomes a point ("0,8" -> "0.8"), or a fraction ("1/2").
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

// Sizes first, then fractions ("1/2", hardware sizes in inches), then numbers, then letter runs (any
// script after folding).
const POLA_TOKEN = /\d+(?:[.,]\d+)?(?:\s*[x×*]\s*\d+(?:[.,]\d+)?)+|\d+\/\d+|\d+(?:[.,]\d+)?|\p{L}+/gu;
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

/**
 * A field's tokens joined without separators, with a mark at every token boundary: `tanda[p]` is 1
 * when a token starts at `p` of `teks`, and at `teks.length`. "TR K05 Polos" -> "trk05polos" with
 * marks at 0, 2, 3, 5, 10 (spec 8.5.3, a code typed joined).
 */
export function kompakBertanda(tokens: readonly Token[]): { teks: string; tanda: Uint8Array } {
  const teks = tokens.map((t) => t.teks).join("");
  const tanda = new Uint8Array(teks.length + 1);
  let p = 0;
  for (const t of tokens) {
    tanda[p] = 1;
    p += t.teks.length;
  }
  tanda[p] = 1;
  return { teks, tanda };
}

/**
 * The number without its leading zeros, for a whole number that has them and is not all zeros
 * ("048" -> "48", "0702" -> "702", "001" -> "1"); otherwise null. Indexed for names, not for codes,
 * and ranked below the same number written without zeros (spec 8.5.3, tiers `PERSIS_NOL` and
 * `AWALAN_NOL`).
 */
export function tanpaNolDepan(t: string): string | null {
  return /^0+[1-9]\d*$/.test(t) ? t.replace(/^0+/, "") : null;
}

/**
 * The tokens with every whole number's leading zeros dropped (`tanpaNolDepan`; "TK 001 AB" ->
 * "tk" "1" "ab"), each keeping the original positions of the digits it kept; `null` when no token
 * changes. Used for the zero-dropped joined form of names (spec 8.5.3, `PERSIS_NOL`/`AWALAN_NOL`).
 */
export function tokenTanpaNol(tokens: readonly Token[]): Token[] | null {
  let ubah = false;
  const hasil = tokens.map((t) => {
    const n = t.jenis === "angka" ? tanpaNolDepan(t.teks) : null;
    if (n === null) return t;
    ubah = true;
    const asal = t.asal.slice(t.teks.length - n.length);
    return { ...t, teks: n, asal };
  });
  return ubah ? hasil : null;
}

/** Whether a token is a size (numbers joined by x). */
export function adalahUkuran(t: string): boolean {
  return t.includes("x");
}

/**
 * The value-equal spelling of a number written with a point (spec 8.5.3 normalisation 6): an
 * Indonesian thousands point is read as thousands ("1.220" -> "1220", "1.000" -> "1000": 1-3 digits
 * not starting with 0, a point, exactly 3 digits), and trailing decimal zeros are dropped
 * ("1.50" -> "1.5", "1.0" -> "1"). Returns the forms that differ from `t`, thousands first.
 */
export function bentukAngka(t: string): string[] {
  const hasil: string[] = [];
  if (/^[1-9]\d{0,2}\.\d{3}$/.test(t)) hasil.push(t.replace(".", ""));
  const tanpaNol = buangNolDesimal(t);
  if (tanpaNol !== t && !hasil.includes(tanpaNol)) hasil.push(tanpaNol);
  return hasil;
}

/** "1.50" -> "1.5", "1.0" -> "1", "1.00" -> "1"; anything else unchanged. */
export function buangNolDesimal(t: string): string {
  if (!/^\d+\.\d+$/.test(t)) return t;
  return t.replace(/0+$/, "").replace(/\.$/, "");
}

/**
 * Index aliases of a plain number token (item side): `bentukAngka`, and, for a measurement (a number
 * followed by a unit word, `nolDepan`), the number without leading zeros ("09 mm" -> "9"). Codes
 * keep their zeros. The index ranks every zero-dropped form of a name number, this one included,
 * as `PERSIS_NOL`/`AWALAN_NOL` (rev 3.4 review): in "TK 014 G" the "G" reads as grams, and "14"
 * must not rank TK 014 G above TK 014 AB.
 */
export function aliasAngka(t: string, nolDepan = false): string[] {
  if (adalahUkuran(t) || t.includes("/")) return [];
  const hasil = bentukAngka(t);
  if (nolDepan && /^0\d/.test(t)) {
    const n = t.replace(/^0+(?=\d)/, "");
    if (!hasil.includes(n)) hasil.push(n);
  }
  return hasil;
}

/**
 * Extra index words for a size token: each of its parts ("1220x2440" -> "1220", "2440"), and the
 * same size in the other unit when every part is a whole 3-digit number (cm, "122x244" ->
 * "1220x2440") or a whole 4-digit number ending in 0 (mm, "1220x2440" -> "122x244").
 * Sheet sizes are written both ways in this trade; "4x8" (feet) has 1-digit parts and is left alone.
 * A size whose parts have another spelling (`bentukAngka`: "1.220x2.440", "6x1.50") also indexes
 * the size made of the value-equal parts ("1220x2440", "6x1.5") and that size's own aliases.
 */
export function aliasUkuran(t: string): string[] {
  if (!adalahUkuran(t)) return [];
  const bagian = t.split("x");
  const alias = new Set<string>();
  for (const b of bagian) if (b !== "") alias.add(b);
  const bulat = bagian.every((b) => /^\d+$/.test(b));
  if (bulat && bagian.every((b) => b.length === 3)) alias.add(bagian.map((b) => b + "0").join("x"));
  if (bulat && bagian.every((b) => b.length === 4 && b.endsWith("0"))) alias.add(bagian.map((b) => b.slice(0, 3)).join("x"));
  const kanonik = bagian.map((b) => bentukAngka(b)[0] ?? b).join("x");
  if (kanonik !== t) for (const a of [kanonik, ...aliasUkuran(kanonik)]) alias.add(a);
  alias.delete(t);
  return [...alias];
}

/**
 * Measurement units that may follow a number; such a query word is "soft" (spec 8.5.3). Includes the
 * counter's spoken forms: "mili" (mm), "senti" (cm), "dim" (inch, trade slang).
 */
export const SATUAN_UKUR: ReadonlySet<string> = new Set([
  "mm", "mili", "milli", "cm", "senti", "m", "meter", "mtr", "ml", "l", "lt", "ltr", "liter", "kg", "g", "gr", "gram", "ons",
  "inch", "in", "inc", "inci", "inchi", "dim",
]);

/**
 * A size written with units, "20cm x 4m" or "20 cm x 4 m": for the number token at `i`, the index
 * of its "x" token, of the second number and of the last token of the size (the second number's
 * unit, if any). `null` when the tokens at `i` are not such a size.
 */
export function ukuranBersatuan(tokens: readonly Token[], i: number): { x: number; b: number; akhir: number } | null {
  const a = tokens[i];
  if (a === undefined || a.jenis !== "angka" || adalahUkuran(a.teks)) return null;
  let j = i + 1;
  if (tokens[j]?.jenis === "kata" && SATUAN_UKUR.has(tokens[j]!.teks)) j++;
  if (tokens[j]?.teks !== "x") return null;
  const b = tokens[j + 1];
  if (b === undefined || b.jenis !== "angka" || adalahUkuran(b.teks)) return null;
  const sesudah = tokens[j + 2];
  const akhir = sesudah !== undefined && sesudah.jenis === "kata" && SATUAN_UKUR.has(sesudah.teks) ? j + 2 : j + 1;
  return { x: j, b: j + 1, akhir };
}

/**
 * The index words of each token of a field: the token itself first, then its aliases
 * (`aliasUkuran`, `aliasAngka`; `kode` for the kode field, which never drops zeros). A size written with
 * units, "20cm x 4m" or "20 cm x 4 m", also gives the first number the alias "20x4" (and that size's
 * other-unit aliases), so a cashier typing "20x4" finds it; the lone "x" of such a size gives no
 * index word (an empty list), so typing "x" alone does not find every such item.
 */
export function kataIndeks(tokens: readonly Token[], kode = false): string[][] {
  const satuanSesudah = (i: number): boolean => tokens[i + 1]?.jenis === "kata" && SATUAN_UKUR.has(tokens[i + 1]!.teks);
  const hasil = tokens.map((t, i) => [
    t.teks,
    ...(t.jenis === "angka" ? (adalahUkuran(t.teks) ? aliasUkuran(t.teks) : aliasAngka(t.teks, !kode && satuanSesudah(i))) : []),
  ]);
  for (let i = 0; i < tokens.length; i++) {
    const u = ukuranBersatuan(tokens, i);
    if (u === null) continue;
    hasil[u.x] = [];
    const ukuran = `${tokens[i]!.teks}x${tokens[u.b]!.teks}`;
    for (const w of [ukuran, ...aliasUkuran(ukuran)]) if (adalahUkuran(w) && !hasil[i]!.includes(w)) hasil[i]!.push(w);
  }
  return hasil;
}
