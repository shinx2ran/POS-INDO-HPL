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
  /** a dot typed or pasted by the person is in the text: shown and handed up as typed, nothing is regrouped until it is gone */
  asing: boolean;
}

const KELOMPOK = /\B(?=(\d{3})+(?!\d))/g;
const BERSIH = /^\d*(,\d*)?$/;

/** What a stored canonical text looks like in the box: "1250,5" -> "1.250,5". Text with a dot or any other character is shown as it is. */
export function tampilQty(kanonik: string): string {
  const m = /^(\d+)(,\d*)?$/.exec(kanonik);
  return m ? m[1]!.replace(KELOMPOK, ".") + (m[2] ?? "") : kanonik;
}

/** Does the text hold no character that is not a digit, a dot or a comma (what a keyboard of digits can make, even inside an IME composition)? */
export const hanyaAngka = (teks: string): boolean => /^[\d.,]*$/.test(teks);

/**
 * @param raw     what the box holds now (after the keystroke)
 * @param caret   the caret in `raw`
 * @param sebelum what the box showed before the keystroke
 * @param hapus   "mundur" (Backspace) or "maju" (Delete) when the keystroke was a one-key deletion
 * @param asing   the box already holds a typed or pasted dot (see above)
 */
export function ketikQty(raw: string, caret: number, sebelum: string, hapus: "mundur" | "maju" | null, asing: boolean): HasilQty {
  const apaAdanya = (): HasilQty => ({ tampil: raw, kanonik: raw, caret, asing: raw.includes(".") });
  if (raw.includes(".")) {
    if (asing) return apaAdanya();
    // what the keystroke put in (the part between the common beginning and the common end): a dot in it is the person's
    let p = 0;
    while (p < raw.length && p < sebelum.length && raw[p] === sebelum[p]) p++;
    let s = 0;
    while (s < raw.length - p && s < sebelum.length - p && raw[raw.length - 1 - s] === sebelum[sebelum.length - 1 - s]) s++;
    if (raw.slice(p, raw.length - s).includes(".")) return { tampil: raw, kanonik: raw, caret, asing: true };
    // our dots only: they must be where ours go, else this is somebody else's text
    if (!/^\d{1,3}(\.\d{3})*(,\d*)?$/.test(sebelum) && sebelum.includes(".")) return { tampil: raw, kanonik: raw, caret, asing: true };
  }
  const bersih = raw.replace(/\./g, "");
  if (!BERSIH.test(bersih)) return { tampil: raw, kanonik: raw, caret, asing: false };
  let c = raw.slice(0, Math.max(0, caret)).replace(/\./g, "").length;
  let s = bersih;
  // only one of our dots went: the key takes the neighbouring digit with it, so it always does something
  if (hapus && !asing && raw.length < sebelum.length && s === sebelum.replace(/\./g, "") && s.length > 0) {
    const i = hapus === "mundur" ? c - 1 : c;
    if (i >= 0 && i < s.length && s[i] !== ",") {
      s = s.slice(0, i) + s.slice(i + 1);
      if (hapus === "mundur") c -= 1;
    }
  }
  const [bulatMentah, ...sisa] = s.split(",");
  const bulat = bulatMentah!.replace(/^0+(?=\d)/, "");
  c = Math.min(Math.max(0, c - (bulatMentah!.length - bulat.length)), bulat.length + (sisa.length ? sisa[0]!.length + 1 : 0));
  const kanonik = bulat + (sisa.length ? `,${sisa[0]}` : "");
  const tampil = tampilQty(kanonik);
  let n = 0;
  let pos = 0;
  if (c > 0) {
    for (let i = 0; i < tampil.length; i++) {
      if (tampil[i] !== "." && ++n === c) { pos = i + 1; break; }
      pos = i + 1;
    }
  }
  return { tampil, kanonik, caret: pos, asing: false };
}
