// The quantity text box: shows thousands dots in the whole part while the person types ("1.250,5"), the decimal comma as typed, and hands
// the page the CANONICAL text (no dots: "1250,5"), which the field's parser always read. The rule is in data/qty-ketik.ts; this is the twin
// of KotakUang. `titikKoma`: a typed dot becomes the decimal comma (for fields whose parser reads a dot as a decimal point, so that a dot
// shown is always a thousands dot of the box's own); `bulat`: no dot and no comma at all. Without them a typed dot is left as typed. (caret kept on the digit being typed, an IME composition of digits is formatted too).
import { type InputHTMLAttributes, useEffect, useLayoutEffect, useRef, useState } from "react";
import { hanyaAngka, ketikQty, tampilQty } from "../data/qty-ketik.ts";

type Sifat = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "inputMode" | "type">;

export function KotakQty({ value, onTeks, titikKoma = false, bulat = false, ...sifat }: Sifat & { value: string; onTeks: (teks: string) => void; titikKoma?: boolean; bulat?: boolean }) {
  const kotak = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);
  const menyusun = useRef(false);
  const asing = useRef(false);
  const [, tik] = useState(0);
  const tampil = tampilQty(value);

  useLayoutEffect(() => {
    const c = caret.current;
    caret.current = null;
    const el = kotak.current;
    if (c !== null && el && document.activeElement === el) el.setSelectionRange(c, c);
  });
  // a text set from outside (a reset, another row) is not the person's typing
  useEffect(() => { if (!value.includes(".")) asing.current = false; }, [value]);

  const olah = (el: HTMLInputElement, arah: "mundur" | "maju" | null) => {
    const h = ketikQty(el.value, el.selectionStart ?? el.value.length, tampil, arah, asing.current, { titikKoma, bulat });
    asing.current = h.asing;
    caret.current = h.caret;
    onTeks(h.kanonik);
    tik((x) => x + 1);   // a render even when the text did not change, so the caret is put back
  };

  return (
    <input
      {...sifat}
      ref={kotak}
      inputMode="decimal"
      value={tampil}
      onCompositionStart={() => { menyusun.current = true; }}
      onCompositionEnd={(e) => { menyusun.current = false; olah(e.currentTarget, null); }}
      onChange={(e) => {
        // an IME that keeps a composition open for digits until the field is left: digits never need it, so they are formatted at once
        if (menyusun.current && !hanyaAngka(e.currentTarget.value)) { onTeks(e.currentTarget.value); return; }
        const jenis = (e.nativeEvent as InputEvent).inputType;
        olah(e.currentTarget, jenis === "deleteContentBackward" ? "mundur" : jenis === "deleteContentForward" ? "maju" : null);
      }}
    />
  );
}
