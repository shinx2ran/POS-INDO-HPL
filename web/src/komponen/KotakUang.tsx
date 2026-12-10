// The one money text box of the app: shows the digits grouped by dots while the person types (the caret stays on the digit being typed;
// the rule is in data/uang-ketik.ts) and hands the formatted text up. Used by InputUang (amount as a number) and directly by the fields
// that keep the typed text themselves (price cells, limits, cost). Text the field's parser refuses is shown as typed. While an IME composes
// text nothing is reformatted and the caret is left alone. Quantities, percentages, PINs, phone numbers and days do not use this box.
import { type InputHTMLAttributes, useLayoutEffect, useRef, useState } from "react";
import { ketikUang } from "../data/uang-ketik.ts";

type Sifat = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "inputMode" | "type">;

export function KotakUang({ value, onTeks, longgar = false, terima, ...sifat }: Sifat & { value: string; onTeks: (teks: string) => void; longgar?: boolean; terima?: (teks: string) => boolean }) {
  const kotak = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);
  const menyusun = useRef(false);
  const [, tik] = useState(0);

  // the caret goes where the typing was, after the new text is in the box
  useLayoutEffect(() => {
    const c = caret.current;
    caret.current = null;
    const el = kotak.current;
    if (c !== null && el && document.activeElement === el) el.setSelectionRange(c, c);
  });

  const olah = (el: HTMLInputElement, arah: "mundur" | "maju" | null) => {
    const h = ketikUang(el.value, el.selectionStart ?? el.value.length, value, arah, longgar, terima);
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
