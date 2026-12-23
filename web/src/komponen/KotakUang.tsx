// The one money text box of the app: shows the digits grouped by dots while the person types (the caret stays on the digit being typed;
// the rule is in data/uang-ketik.ts) and hands the formatted text up. Used by InputUang (amount as a number) and directly by the fields
// that keep the typed text themselves (price cells, limits, cost). Text the field's parser refuses is shown as typed. While an IME composes
// text nothing is reformatted and the caret is left alone (the text is formatted when the composition ends). Quantities, percentages, PINs, phone numbers and days do not use this box.
import { type InputHTMLAttributes, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ketikUang } from "../data/uang-ketik.ts";
import { uangMasukan } from "../data/waktu.ts";

type Sifat = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "inputMode" | "type">;

/**
 * [rev 3.56] What a box without a `terima` of its own takes: an amount, but no comma at the end. Dropping that comma at once would turn a typed
 * "1,5" into 15, and the typed price per unit refuses "1,5"; "50,000" is still taken, at its last digit. (InputUang does drop it.)
 */
const terimaBawaan = (t: string): boolean => uangMasukan(t) !== null && !t.trimEnd().endsWith(",");

export function KotakUang({ value, onTeks, longgar = false, terima = terimaBawaan, ...sifat }: Sifat & { value: string; onTeks: (teks: string) => void; longgar?: boolean; terima?: (teks: string) => boolean }) {
  const kotak = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);
  const menyusun = useRef(false);
  const pilihan = useRef<{ awal: number; akhir: number } | null>(null);
  const [, tik] = useState(0);

  // the selection as it was just before a key changes the text (a native beforeinput comes before the change; keydown covers the rest)
  const catat = (el: HTMLInputElement) => { pilihan.current = { awal: el.selectionStart ?? 0, akhir: el.selectionEnd ?? 0 }; };
  useEffect(() => {
    const el = kotak.current;
    if (!el) return;
    const f = () => catat(el);
    el.addEventListener("beforeinput", f);
    return () => el.removeEventListener("beforeinput", f);
  }, []);

  // the caret goes where the typing was, after the new text is in the box
  useLayoutEffect(() => {
    const c = caret.current;
    caret.current = null;
    const el = kotak.current;
    if (c !== null && el && document.activeElement === el) el.setSelectionRange(c, c);
  });

  const olah = (el: HTMLInputElement, arah: "mundur" | "maju" | null) => {
    const h = ketikUang(el.value, el.selectionStart ?? el.value.length, value, arah, longgar, terima, arah && pilihan.current ? pilihan.current : undefined);
    pilihan.current = null;
    caret.current = h.sah ? h.caret : null;
    onTeks(h.teks);
    tik((x) => x + 1);   // a render even when the text did not change, so the caret is put back
  };

  return (
    <input
      {...sifat}
      ref={kotak}
      inputMode="numeric"
      value={value}
      onKeyDown={(e) => { catat(e.currentTarget); sifat.onKeyDown?.(e); }}
      onCompositionStart={() => { menyusun.current = true; }}
      onCompositionEnd={(e) => { menyusun.current = false; olah(e.currentTarget, null); }}
      onChange={(e) => {
        if (menyusun.current) { onTeks(e.currentTarget.value); return; }
        const jenis = (e.nativeEvent as InputEvent).inputType;
        olah(e.currentTarget, jenis === "deleteContentBackward" ? "mundur" : jenis === "deleteContentForward" ? "maju" : null);
      }}
    />
  );
}
