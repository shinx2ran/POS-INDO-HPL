// Live thousands dots in a quantity box (pure part, the twin of uang-ketik.ts). The page keeps the CANONICAL text of the box (digits and at
// most one decimal comma, no dots: "1250,5"), which is exactly what the field's own parser (`qtyMasukan`, `bacaQty`) read before this
// existed; the box SHOWS it with dots in the whole part ("1.250,5"). So the number a parser gets for the same typing does not change.
//
// A dot that the person types or pastes is never taken for a thousands dot: the text is then left exactly as typed and handed up as typed
// (`asing`), so the field's parser judges it as it always did ("2.5" is 2,5 in `qtyMasukan`; "1.000" is refused as ambiguous by `bacaQty`).
// Only dots this module wrote itself are taken out again. Caret: counted in characters other than dots.

export interface HasilQty {
  /** the text the box shows */
  tampil: string;
  /** the text handed to the page (and its parser): no dots of ours */
  kanonik: string;
  caret: number;
}

const KELOMPOK = /\B(?=(\d{3})+(?!\d))/g;
const BERSIH = /^\d*(,\d*)?$/;

/** What a stored canonical text looks like in the box: "1250,5" -> "1.250,5". Text with a dot or any other character is shown as it is. */
export function tampilQty(kanonik: string): string {
  const m = /^(\d+)(,\d*)?$/.exec(kanonik);
  return m ? m[1]!.replace(KELOMPOK, ".") + (m[2] ?? "") : kanonik;
}

export interface OpsiQty {
  /** a typed or pasted dot becomes the decimal comma (or goes, when a comma is there): what is shown is what the field's parser reads */
  titikKoma?: boolean;
  /** a whole-number field: neither a dot nor a comma is accepted */
  bulat?: boolean;
}

/**
 * @param raw   what the box holds now (after the keystroke)
 * @param caret the caret in `raw`
 * @param value the canonical text the page held before the keystroke. Whether a dot in it is the person's is read from it: the text
 *              handed to the page never holds the box's own dots, so any dot in `value` is one the person typed or pasted (nothing
 *              is remembered between keystrokes: a box drawn again from a stored text judges it the same way)
 * @param hapus "mundur" (Backspace) or "maju" (Delete) when the keystroke was a one-key deletion
 */
export function ketikQty(raw: string, caret: number, value: string, hapus: "mundur" | "maju" | null, opsi: OpsiQty = {}): HasilQty {
  const sebelum = tampilQty(value);
  const asing = value.includes(".");
  if (opsi.bulat && raw.includes(",")) {
    // a whole-number field takes no decimal mark: the comma is not accepted
    caret -= (raw.slice(0, Math.max(0, caret)).match(/,/g) ?? []).length;
    raw = raw.replace(/,/g, "");
  }
  // what the keystroke put in: between the common beginning and the common end of the text before and after
  let p = 0;
  while (p < raw.length && p < sebelum.length && raw[p] === sebelum[p]) p++;
  let e = 0;
  while (e < raw.length - p && e < sebelum.length - p && raw[raw.length - 1 - e] === sebelum[sebelum.length - 1 - e]) e++;
  const mulaiAkhir = raw.length - e;
  // the dots outside it are the box's own (unless the page already held a dot of the person's: then all are theirs): they go, so the
  // two kinds of dot never share a text
  let pre = "";
  let suf = "";
  let c = caret;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    if (ch === "." && !asing && (i < p || i >= mulaiAkhir)) { if (i < caret) c--; continue; }
    if (i < p) pre += ch; else if (i >= mulaiAkhir) suf += ch;
  }
  let mid = raw.slice(p, mulaiAkhir);
  if (mid.includes(".") && (opsi.titikKoma || opsi.bulat)) {
    const lain = pre + suf;
    let baru: string;
    if (opsi.bulat) baru = mid.replace(/\./g, "");
    else if (lain.includes(",") || mid.includes(",")) baru = mid.replace(/\./g, "");   // "1.250,5": the dots are thousands
    else if ((mid.match(/\./g) ?? []).length === 1) baru = mid.replace(".", ",");      // one dot: the decimal mark
    else baru = mid;                                                                     // "1.2.3": left as typed, the parser refuses it
    c -= mid.length - baru.length;
    mid = baru;
  }
  let t = pre + mid + suf;
  if (opsi.bulat) t = t.replace(/\./g, "");
  else if (opsi.titikKoma && !t.includes(",") && (t.match(/\./g) ?? []).length === 1) t = t.replace(".", ",");
  // a dot of the person's is in the text: shown and handed up exactly as typed, nothing is grouped
  if (t.includes(".") || !BERSIH.test(t)) return { tampil: t, kanonik: t, caret: Math.max(0, Math.min(c, t.length)) };
  let k = Math.max(0, Math.min(c, t.length));
  let s = t;
  // only one of the box's own dots went: the key takes the neighbouring digit with it, so it always does something
  if (hapus && !asing && raw.length < sebelum.length && s === sebelum.replace(/\./g, "") && s.length > 0) {
    const i = hapus === "mundur" ? k - 1 : k;
    if (i >= 0 && i < s.length && s[i] !== ",") {
      s = s.slice(0, i) + s.slice(i + 1);
      if (hapus === "mundur") k -= 1;
    }
  }
  const [bulatMentah, ...sisa] = s.split(",");
  const bulat = bulatMentah!.replace(/^0+(?=\d)/, "");
  k = Math.min(Math.max(0, k - (bulatMentah!.length - bulat.length)), bulat.length + (sisa.length ? sisa[0]!.length + 1 : 0));
  const kanonik = bulat + (sisa.length ? `,${sisa[0]}` : "");
  const tampil = tampilQty(kanonik);
  let n = 0;
  let pos = 0;
  if (k > 0) {
    for (let i = 0; i < tampil.length; i++) {
      if (tampil[i] !== "." && ++n === k) { pos = i + 1; break; }
      pos = i + 1;
    }
  }
  return { tampil, kanonik, caret: pos };
}
