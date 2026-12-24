// Display helpers. The device clock is used only to show things (the age of the catalogue copy, the
// default date range of a list); a nota's date and time always come from the database (section 9).

/** The WIB calendar date of an instant (UTC+7, no daylight saving), as YYYY-MM-DD. */
export function tanggalWib(d: Date): string {
  return new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
}

/** "Rp 1.250.000" (Indonesian thousands dots); negative with a minus sign. */
export function rupiah(n: number | null | undefined): string {
  if (n === null || n === undefined) return "-";
  const neg = n < 0;
  const s = Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${neg ? "-" : ""}Rp ${s}`;
}

/** 1250000 -> "1.250.000" (no prefix, for narrow columns). */
export function angka(n: number): string {
  const neg = n < 0;
  return `${neg ? "-" : ""}${Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
}

/** A quantity text "2.500" -> "2,5" (Indonesian decimal comma, no trailing zeros). */
export function qtyTampil(q: string | null | undefined): string {
  if (!q) return "";
  const [u, p = ""] = q.split(".");
  const pp = p.replace(/0+$/, "");
  return pp ? `${u},${pp}` : u!;
}

/** What the cashier typed ("2,5", "2.5", " 3 ") -> the payload form "2.5", or null when not a quantity. */
export function qtyMasukan(s: string): string | null {
  const t = s.trim().replace(",", ".");
  if (!/^[0-9]{1,11}(\.[0-9]{1,3})?$/.test(t)) return null;
  const [u, p = ""] = t.split(".");
  const uu = u!.replace(/^0+(?=\d)/, "");
  const pp = p.replace(/0+$/, "");
  const hasil = pp ? `${uu}.${pp}` : uu;
  return Number(hasil) > 0 ? hasil : null;
}

/** A non-negative decimal text ("12", "2,5", "0.0004") as whole digits and the count of decimals; null when it is not one. */
function desimalUtuh(s: string): { n: bigint; skala: number } | null {
  const m = /^([0-9]{1,11})(?:\.([0-9]{1,6}))?$/.exec(s.trim().replace(",", "."));
  if (!m) return null;
  const p = m[2] ?? "";
  return { n: BigInt(m[1]! + p), skala: p.length };
}

/**
 * A quantity times a unit's `isi` (base units per unit), exactly, in decimal (no floats): "2" x "12" -> "24".
 * Null when either is not a plain decimal, the product is 0, or it has more than 3 decimals (a quantity's limit).
 */
export function qtyKaliIsi(qty: string, isi: string): string | null {
  const a = desimalUtuh(qty);
  const b = desimalUtuh(isi);
  if (!a || !b) return null;
  const skala = a.skala + b.skala;
  const p = a.n * b.n;
  if (p === 0n) return null;
  const d = p.toString().padStart(skala + 1, "0");
  const u = d.slice(0, d.length - skala).replace(/^0+(?=\d)/, "");
  const f = d.slice(d.length - skala).replace(/0+$/, "");
  if (f.length > 3 || u.length > 11) return null;
  return f ? `${u}.${f}` : u;
}

/** The readable forms of `uangMasukan`, whole rupiah only. The optional comma at the end: the person is still typing. */
const BENTUK_UANG: readonly RegExp[] = [
  /^(\d+|\d{1,3}(\.\d{3})+),?$/,         // 50000   50.000   "2,"   "50.000,"
  /^\d{1,3}(,\d{3})+,?$/,                // 50,000   "2,000,"
  /^\d{1,3}( \d{3})+$/,                  // 1 250 000
  /^(\d{4,}|\d{1,3}(\.\d{3})+),0{1,2}$/, // 50.000,00   50000,00 (the whole part cannot be the start of 50,000)
  /^\d{1,3}(,\d{3})+\.0{1,2}$/,          // 50,000.00
];

/**
 * What the FINAL text of a money box means: "1.250.000", "Rp 50000" -> the amount; empty -> 0; anything else -> null.
 * [rev 3.56] A comma, a dot or a space is a thousands mark only in strict groups of three; decimals are taken only when they are zeros behind an
 * amount that is certain (BENTUK_UANG). What could be read in two ways is refused: "50,00", "250,0", "1,5", "2.000,000", "50.5", "1.25.000".
 */
export function uangMasukan(s: string): number | null {
  const u = s.replace(/^\s*Rp\.?\s*/i, "").trim();
  if (u === "") return 0;
  if (!BENTUK_UANG.some((b) => b.test(u))) return null;
  const digit = u.replace(/[.,]0{1,2}$/, "").replace(/\D/g, "");
  return digit.length <= 13 ? Number(digit) : null;
}

/** "07 Des 2026 14:05" in WIB, from an ISO instant. */
export function waktuTampil(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(new Date(iso).getTime() + 7 * 3600_000);
  const bulan = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"][d.getUTCMonth()];
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())} ${bulan} ${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/** "14:05" in WIB, from an ISO instant. */
export const jamTampil = (iso: string): string => new Date(new Date(iso).getTime() + 7 * 3600_000).toISOString().slice(11, 16);

/** "2026-12-07" -> "07-12-2026". */
export function tanggalTampil(t: string | null | undefined): string {
  if (!t) return "";
  const [y, m, d] = t.split("-");
  return `${d}-${m}-${y}`;
}

/** The same as `angka`, for an exact bigint amount (the report screens). */
export function angkaBesar(n: bigint): string {
  const neg = n < 0n;
  return `${neg ? "-" : ""}${(neg ? -n : n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
}

/** The same as `rupiah`, for an exact bigint amount: "Rp 1.250.000", negative with a minus sign. */
export function rupiahBesar(n: bigint | null | undefined): string {
  if (n === null || n === undefined) return "-";
  const a = angkaBesar(n);
  return a.startsWith("-") ? `-Rp ${a.slice(1)}` : `Rp ${a}`;
}
