// Exact parsing of the numbers and dates the owner types into the files (spec 3.2, 4.5 "Opening load").
// Money is a whole number of rupiah (BigInt) and a quantity is a whole number of thousandths (BigInt): no
// floating point is ever used to hold a figure. A cell may arrive as a number (what Excel stores) or as text
// typed by the owner ("Rp 150.000"); every spelling of one amount gives the same integer.

/** Largest money figure the database readers accept (_m_uang). */
export const UANG_MAKS = 9_000_000_000_000n;
/** Largest quantity in thousandths: 99,999,999,999.999 (numeric(14,3) as _m_qty reads it). */
export const QTY_MAKS_MILLI = 99_999_999_999_999n;

/**
 * Money from a cell.
 * @param {string | number | null | undefined} sel
 * @returns {{ ok: true, nilai: bigint } | { ok: false, sebab: string }}
 */
export function parseRupiah(sel) {
  if (typeof sel === "number") {
    if (!Number.isFinite(sel)) return { ok: false, sebab: "bukan angka" };
    if (sel < 0) return { ok: false, sebab: "tidak boleh negatif" };
    if (!Number.isInteger(sel)) return { ok: false, sebab: "harus rupiah bulat (ada pecahan)" };
    if (!Number.isSafeInteger(sel)) return { ok: false, sebab: "terlalu besar" };
    return batasUang(BigInt(sel));
  }
  if (typeof sel !== "string") return { ok: false, sebab: "kosong" };
  let s = sel.replace(/ /g, " ").trim();
  s = s.replace(/^rp\.?\s*/i, "").replace(/,-$/, "").replace(/\s+/g, "");
  if (s === "") return { ok: false, sebab: "kosong" };
  if (s.startsWith("-")) return { ok: false, sebab: "tidak boleh negatif" };
  if (/^\d+$/.test(s)) return batasUang(BigInt(s));
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) return batasUang(BigInt(s.replaceAll(".", "")));
  const m = /^(\d+|\d{1,3}(?:\.\d{3})+),(\d+)$/.exec(s);
  if (m) {
    if (m[2].length === 3) return { ok: false, sebab: "tidak jelas (titik atau koma?): tulis tanpa pemisah" };
    if (/^0+$/.test(m[2])) return batasUang(BigInt(m[1].replaceAll(".", "")));
    return { ok: false, sebab: "harus rupiah bulat (ada pecahan)" };
  }
  if (/^\d+\.\d+$/.test(s)) return { ok: false, sebab: "harus rupiah bulat (ada pecahan)" };
  return { ok: false, sebab: "bukan angka" };
}

function batasUang(n) {
  return n > UANG_MAKS ? { ok: false, sebab: "terlalu besar" } : { ok: true, nilai: n };
}

/**
 * A quantity from a cell, in thousandths. At most 3 decimals; a decimal comma or point; no thousands signs.
 * @param {string | number | null | undefined} sel
 * @returns {{ ok: true, milli: bigint } | { ok: false, sebab: string }}
 */
export function parseQty(sel) {
  let s;
  if (typeof sel === "number") {
    if (!Number.isFinite(sel)) return { ok: false, sebab: "bukan angka" };
    if (sel < 0) return { ok: false, sebab: "tidak boleh negatif" };
    s = String(sel);
    if (/e/i.test(s)) return { ok: false, sebab: "bukan angka biasa" };
  } else if (typeof sel === "string") {
    s = sel.replace(/ /g, " ").trim();
    if (s === "") return { ok: false, sebab: "kosong" };
    if (s.startsWith("-")) return { ok: false, sebab: "tidak boleh negatif" };
    const m = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:([.,])(\d+))?$/.exec(s);
    if (!m) return { ok: false, sebab: "bukan angka" };
    // dot groups ("1.500") make the point a thousands sign: the decimal sign can then only be a comma
    if (m[1].includes(".") && m[2] === ".") return { ok: false, sebab: "titik dan koma tercampur: pakai koma untuk desimal (1.500,5)" };
    if (/^\d{1,3}(\.\d{3})+$/.test(s) && !/,/.test(s)) {
      return { ok: false, sebab: "tidak jelas (titik atau koma?): tulis tanpa pemisah" };
    }
    if (/^\d+[.,]\d{3}$/.test(s)) return { ok: false, sebab: "tidak jelas (titik atau koma?): tulis tanpa pemisah" };
    s = `${m[1].replaceAll(".", "")}${m[3] !== undefined ? `.${m[3]}` : ""}`;
  } else {
    return { ok: false, sebab: "kosong" };
  }
  const [i, d = ""] = s.split(".");
  if (d.length > 3) return { ok: false, sebab: "lebih dari 3 desimal" };
  const milli = BigInt(i) * 1000n + BigInt((d + "000").slice(0, 3));
  if (milli > QTY_MAKS_MILLI) return { ok: false, sebab: "terlalu besar" };
  return { ok: true, milli };
}

/** Thousandths to the shortest exact decimal text: 12500n -> "12.5", 3000n -> "3". */
export function teksQty(milli) {
  const i = milli / 1000n;
  const d = (milli % 1000n).toString().padStart(3, "0").replace(/0+$/, "");
  return d ? `${i}.${d}` : `${i}`;
}

/** Thousandths to Indonesian display text (decimal comma): 12500n -> "12,5". */
export function tampilQty(milli) {
  return teksQty(milli).replace(".", ",");
}

/** Whole rupiah with dots: 1234567n -> "Rp 1.234.567". */
export function tampilRupiah(n) {
  return `Rp ${n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
}

/** bagi_bulat(a, b) of the SQL for a >= 0, b > 0: the quotient rounded half up (spec 3.2). */
export function bagiBulat(a, b) {
  if (b <= 0n || a < 0n) throw new RangeError("bagiBulat: a >= 0 and b > 0 only");
  return (2n * a + b) / (2n * b);
}

/** Cost per base unit: bb(Harga modal x 1000, isi in thousandths) (spec 4.5, decision 136). */
export function biayaSatuan(hargaModal, isiMilli) {
  return bagiBulat(hargaModal * 1000n, isiMilli);
}

/** Value of a stock row: bb(qty in thousandths x cost per base unit, 1000) (the SQL's control total). */
export function nilaiBaris(qtyMilli, biaya) {
  return bagiBulat(qtyMilli * biaya, 1000n);
}

/** `numeric(14,3)` text ("12.500") to thousandths. */
export function milliDariTeks(t) {
  const [i, d = ""] = String(t).split(".");
  return BigInt(i) * 1000n + BigInt((d + "000").slice(0, 3));
}

const HARI = 86_400_000;
const pad = (n, l = 2) => String(n).padStart(l, "0");
export const isoDariUtc = (d) => `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** Today's date in WIB (UTC+7) as YYYY-MM-DD. */
export function hariIniWib(waktu = new Date()) {
  return isoDariUtc(new Date(waktu.getTime() + 7 * 3_600_000));
}

/** Adds days to an ISO date. */
export function tambahHari(iso, n) {
  const [y, m, d] = iso.split("-").map(Number);
  return isoDariUtc(new Date(Date.UTC(y, m - 1, d) + n * HARI));
}

/** True when `iso` is a real calendar date written YYYY-MM-DD. */
export function tanggalSah(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return isoDariUtc(d) === iso;
}

/**
 * A date from a cell: an Excel date serial (a number; the 1900 system, or 1904 with `date1904`) or text
 * YYYY-MM-DD. Text such as "3 Jan 2027" is refused (the sheet's own check refuses a date typed as text).
 * @param {string | number | null | undefined} sel
 * @param {boolean} [date1904]
 * @returns {{ ok: true, iso: string } | { ok: false, sebab: string }}
 */
export function parseTanggal(sel, date1904 = false) {
  if (typeof sel === "number") {
    if (!Number.isFinite(sel) || sel < 1) return { ok: false, sebab: "bukan tanggal" };
    const hari = Math.floor(sel);
    const asal = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
    const iso = isoDariUtc(new Date(asal + hari * HARI));
    if (iso < "2000-01-01" || iso > "2100-12-31") return { ok: false, sebab: "bukan tanggal yang masuk akal" };
    return { ok: true, iso };
  }
  if (typeof sel === "string") {
    const s = sel.trim();
    if (tanggalSah(s)) return { ok: true, iso: s };
  }
  return { ok: false, sebab: "bukan tanggal (ketik sebagai tanggal, bukan teks)" };
}
