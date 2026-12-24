// Live thousands dots in a money box (pure part). `ketikUang` takes what the box holds after a keystroke and where the caret is, and
// gives the text to show and where the caret goes. The parser `uangMasukan` (waktu.ts) decides what is an amount: text it refuses is
// returned as it is (`sah: false`, the screen shows it red as before), text it accepts is shown as digits grouped by dots.
//
// [rev 3.56] Text with a comma is never rewritten while it is typed: dropping the comma of "50.000," would turn "50.000,00" into 5.000.000.
// It is read as a whole at every change, and `rapikanUang` gives it its dots when the person has finished (the box is left).
//
// Caret rule: count the digits left of the caret before reformatting, and put the caret right after the same number of digits in the
// new text (dots and "Rp" do not count; leading zeros that were dropped do not count). A deletion that removed only a dot (Backspace
// right after a dot, Delete right before one) removes the neighbouring digit instead, so the key always does something.
import { uangMasukan } from "./waktu.ts";

export interface HasilKetik {
  teks: string;
  caret: number;
  /** the text was an amount and has been formatted; false: shown as typed (not an amount, or it holds a comma) */
  sah: boolean;
}

/** "1250000" -> "1.250.000". */
export const kelompokRibuan = (digit: string): string => digit.replace(/\B(?=(\d{3})+(?!\d))/g, ".");

/** [rev 3.56] The finished text with a comma that is an amount ("50,000", "50.000,00") as the box shows amounts ("50.000"); every other text: null. */
export function rapikanUang(teks: string): string | null {
  const n = teks.includes(",") ? uangMasukan(teks) : null;
  return n === null ? null : kelompokRibuan(String(n));
}

/** [rev 3.56] Not an amount yet, but more keys can make it one ("50.00" on the way to "50.000"): no reason yet to show the box red. */
export const uangBelumSelesai = (teks: string): boolean =>
  uangMasukan(teks) === null && /^\s*(Rp\.?\s*)?\d{1,3}((\.\d{3})*\.\d{0,2}|(,\d{3})*,\d{0,2}|(,\d{3})+\.)$/i.test(teks);

/** Is `teks` digits and dots only, with the dots exactly where thousands dots go? (what this module itself writes) */
const rapi = (teks: string): boolean => /^[0-9.]*$/.test(teks) && teks === kelompokRibuan(teks.replace(/\D/g, ""));

/**
 * Would the field's parser take what the box holds now? Text this module wrote itself (`sebelum` is tidy) and then had only digits typed
 * into or taken out of is judged as its tidy form: a strict parser (limits, prices: dots only as thousands) must not refuse "1.0000"
 * just because a dot of ours is now one place too early. A dot typed by the person, or a paste, is judged as it stands.
 */
function diterima(raw: string, sebelum: string, terima?: (teks: string) => boolean): boolean {
  const ok = terima ?? ((t: string) => uangMasukan(t) !== null);
  if (rapi(sebelum)) {
    let p = 0;
    while (p < raw.length && p < sebelum.length && raw[p] === sebelum[p]) p++;
    let s = 0;
    while (s < raw.length - p && s < sebelum.length - p && raw[raw.length - 1 - s] === sebelum[sebelum.length - 1 - s]) s++;
    if (/^\d*$/.test(raw.slice(p, raw.length - s)) && /^[0-9.]*$/.test(raw)) return ok(kelompokRibuan(raw.replace(/\D/g, "")));
  }
  return ok(raw);
}

/**
 * @param raw     what the box holds now (after the keystroke)
 * @param caret   the caret in `raw`
 * @param sebelum what the box showed before the keystroke
 * @param hapus   "mundur" (Backspace) or "maju" (Delete) when the keystroke was a one-key deletion
 * @param longgar the field's own parser keeps every digit and drops everything else (no refusals): format whatever is typed
 * @param pilihan the selection in the box before the keystroke: a Backspace/Delete over a selection that covers only dots changes nothing
 *                (the neighbouring-digit rule is for a collapsed caret only)
 * @param terima  what the field's own parser accepts, when it is stricter than `uangMasukan` (limits and prices refuse "1.5" and leading
 *                zeros): text it refuses is left as typed, so the field still refuses it
 */
export function ketikUang(raw: string, caret: number, sebelum: string, hapus: "mundur" | "maju" | null = null, longgar = false, terima?: (teks: string) => boolean, pilihan?: { awal: number; akhir: number }): HasilKetik {
  // (only a tidy grouped number whose selection held nothing but dots: a selected comma, "Rp" or space is a normal deletion)
  if (hapus && pilihan && pilihan.awal !== pilihan.akhir && raw.length < sebelum.length && rapi(sebelum) && /\d/.test(sebelum)
    && /^\.+$/.test(sebelum.slice(pilihan.awal, pilihan.akhir)) && raw === sebelum.slice(0, pilihan.awal) + sebelum.slice(pilihan.akhir)) {
    return { teks: sebelum, caret: pilihan.akhir, sah: true };
  }
  if (!longgar && raw.includes(",")) return { teks: raw, caret, sah: false };
  // refused by the field's parser, or no digit at all ("Rp", ".", spaces: the screens judge these themselves): left exactly as typed
  if (!longgar && (!diterima(raw, sebelum, terima) || (raw !== "" && !/\d/.test(raw)))) return { teks: raw, caret, sah: false };
  let digit = raw.replace(/\D/g, "");
  let kiri = raw.slice(0, Math.max(0, caret)).replace(/\D/g, "").length;
  // only a dot went: take the neighbouring digit with it
  if (hapus && raw.length < sebelum.length && rapi(sebelum) && digit === sebelum.replace(/\D/g, "") && digit.length > 0) {
    const i = hapus === "mundur" ? kiri - 1 : kiri;
    if (i >= 0 && i < digit.length) {
      digit = digit.slice(0, i) + digit.slice(i + 1);
      if (hapus === "mundur") kiri -= 1;
    }
  }
  const tanpaNol = digit.replace(/^0+(?=\d)/, "");
  kiri = Math.min(Math.max(0, kiri - (digit.length - tanpaNol.length)), tanpaNol.length);
  const teks = kelompokRibuan(tanpaNol);
  if (kiri === 0) return { teks, caret: 0, sah: true };
  let n = 0;
  for (let i = 0; i < teks.length; i++) {
    if (/\d/.test(teks[i]!) && ++n === kiri) return { teks, caret: i + 1, sah: true };
  }
  return { teks, caret: teks.length, sah: true };
}
