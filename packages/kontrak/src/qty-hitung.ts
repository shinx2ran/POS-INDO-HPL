// The count-link quantity entry rule (spec 2.1 rule 7, 4.9 step 7, decision 259), shared by the phone page and the
// count assistant function so that a quantity the page refuses is refused on the server too.
export type HasilQty =
  | { jenis: "kosong" }
  | { jenis: "ok"; qty: string }
  /** `pesan` is set when the text is the page's own (TITIK_RIBUAN names what to type instead) */
  | { jenis: "salah"; kode: "QTY_HARUS_BULAT" | "QTY_PECAHAN_TIDAK_VALID" | "QTY_TIDAK_VALID" | "KETIKAN_SALAH" | "TITIK_RIBUAN"; pesan?: string };

/**
 * Reads what the counter typed ([rev 3.12] decision 259):
 *   * a comma is the decimal mark; a dot followed by 1 or 2 digits at the end is one too (a phone with an English
 *     keypad has no comma); a dot followed by 3 or more digits ("1.000", "2.500", "1.0000") is refused as ambiguous
 *     (a thousands dot or decimals?) and the counter is told what to type (the digits without the dot; no example
 *     when that reads 0); a dot and a comma together, or two marks, are refused; inner spaces are refused ("1 2");
 *   * at most one decimal (rule 7.2), and a whole number when the item does not take decimals (rule 7.1:
 *     `pecahanBoleh` false, or the base quantity `qty * isi` not whole). `pecahanBoleh` undefined means the page
 *     does not know: one decimal is accepted and the server decides.
 * The answer is the text the function takes ("12.5", "0", "7").
 */
export function bacaQty(teks: string, pecahanBoleh: boolean | undefined, isi = 1): HasilQty {
  const t = teks.trim();
  if (t === "") return { jenis: "kosong" };
  const salah = (kode: "KETIKAN_SALAH" | "QTY_TIDAK_VALID" | "QTY_HARUS_BULAT" | "QTY_PECAHAN_TIDAK_VALID"): HasilQty => ({ jenis: "salah", kode });
  if (/\s/.test(t) || (t.includes(",") && t.includes("."))) return salah("KETIKAN_SALAH");
  const m = /^(\d*)(?:[.,](\d*))?$/.exec(t);
  if (!m || (m[1] === "" && !m[2])) return salah("KETIKAN_SALAH");
  const bulat = m[1]!.replace(/^0+(?=\d)/, "") || "0";
  const mentah = m[2] ?? "";
  if (t.includes(".") && mentah.length >= 3) {
    // "1.000", "1.0000": a thousands dot or decimals; the page does not guess
    const sisa = mentah.replace(/0+$/, "");
    const bacaanDesimal = pecahanBoleh !== false && sisa.length === 1 ? `, atau ${bulat},${sisa}` : "";
    const tanpaTitik = BigInt(bulat + mentah);
    const contoh = tanpaTitik === 0n ? "" : `, misalnya ${tanpaTitik}${bacaanDesimal}`;
    return { jenis: "salah", kode: "TITIK_RIBUAN", pesan: `Tulis tanpa titik ribuan${contoh}` };
  }
  const pecahan = mentah.replace(/0+$/, "");
  if (bulat.length > 11) return salah("QTY_TIDAK_VALID");
  if (pecahan.length > 1) return salah("QTY_PECAHAN_TIDAK_VALID");
  if (pecahanBoleh === false) {
    if (pecahan !== "") return salah("QTY_HARUS_BULAT");
    // the base quantity too (decision 151): qty * isi in thousandths of a unit must be whole
    const isiMili = BigInt(Math.round(isi * 1000));
    if ((BigInt(bulat) * isiMili) % 1000n !== 0n) return salah("QTY_HARUS_BULAT");
  }
  return { jenis: "ok", qty: pecahan ? `${bulat}.${pecahan}` : bulat };
}

