// The quantity text box: shows thousands dots in the whole part while the person types ("1.250,5"), the decimal comma as typed, and hands
// the page the CANONICAL text (no dots: "1250,5"), which the field's parser always read. The rule is in data/qty-ketik.ts; this is the twin
// of KotakUang (an IME composition is left alone until it ends). `titikKoma`: a typed dot becomes the decimal comma (for fields whose parser reads a dot as a decimal point, so that a dot
// shown is always a thousands dot of the box's own); `bulat`: no dot and no comma at all. Without them a typed dot is left as typed. The caret stays on the digit being typed.
import { type InputHTMLAttributes, useLayoutEffect, useRef, useState } from "react";
import { ketikQty, tampilQty } from "../data/qty-ketik.ts";

type Sifat = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "inputMode" | "type">;

export function KotakQty({ value, onTeks, titikKoma = false, bulat = false, onSusun, ...sifat }: Sifat & { value: string; onTeks: (teks: string) => void; titikKoma?: boolean; bulat?: boolean; onSusun?: (sedang: boolean) => void }) {
  const kotak = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);
  const menyusun = useRef(false);
  /** the page's text when a composition began: what the composed text is compared with when it ends */
  const awalSusun = useRef("");
  const [, tik] = useState(0);
  /** the text as typed while a composition is open (shown as it is, so nothing is rewritten under the IME) */
  const [susun, setSusun] = useState<string | null>(null);
  const tampil = tampilQty(value);

  useLayoutEffect(() => {
    const c = caret.current;
    caret.current = null;
    const el = kotak.current;
    if (c !== null && el && document.activeElement === el) el.setSelectionRange(c, c);
  });

  const olah = (el: HTMLInputElement, arah: "mundur" | "maju" | null, dari: string) => {
    const h = ketikQty(el.value, el.selectionStart ?? el.value.length, dari, arah, { titikKoma, bulat });
    caret.current = h.caret;
    onTeks(h.kanonik);
    tik((x) => x + 1);   // a render even when the text did not change, so the caret is put back
  };

  return (
    <input
      {...sifat}
      ref={kotak}
      inputMode="decimal"
      value={susun ?? tampil}
      onCompositionStart={() => { menyusun.current = true; awalSusun.current = value; onSusun?.(true); }}
      onCompositionEnd={(e) => { menyusun.current = false; onSusun?.(false); setSusun(null); olah(e.currentTarget, null, awalSusun.current); }}
      onChange={(e) => {
        // while an IME composes nothing is rewritten under it (it may keep its own string and double digits); the text is formatted when it ends
        if (menyusun.current) {
          // the box shows what the IME holds, untouched; the page gets it WITHOUT the box's own dots (a composition begun on "1.000" that reads
          // "21.000" is 21000, not text with dots that would be taken for the person's)
          const el = e.currentTarget;
          setSusun(el.value);
          onTeks(ketikQty(el.value, el.selectionStart ?? el.value.length, awalSusun.current, null, { titikKoma, bulat }).kanonik);
          return;
        }
        const jenis = (e.nativeEvent as InputEvent).inputType;
        olah(e.currentTarget, jenis === "deleteContentBackward" ? "mundur" : jenis === "deleteContentForward" ? "maju" : null, value);
      }}
    />
  );
}
