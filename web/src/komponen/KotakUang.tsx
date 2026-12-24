// The one money text box of the app: shows the digits grouped by dots while the person types (the caret stays on the digit being typed;
// the rule is in data/uang-ketik.ts) and hands the formatted text up. Used by InputUang (amount as a number) and directly by the fields
// that keep the typed text themselves (price cells, limits, cost). Text the field's parser refuses is shown as typed. While an IME composes
// text nothing is reformatted and the caret is left alone (the text is formatted when the composition ends). [rev 3.56] Text with a comma stays
// as typed until the box is left (or Enter is pressed in a box whose screen acts on that key), then an amount gets its dots. Quantities, percentages, PINs, phone numbers and days do not use this box.
import { type InputHTMLAttributes, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ketikUang, rapikanUang, uangBelumSelesai } from "../data/uang-ketik.ts";
import { uangMasukan } from "../data/waktu.ts";

type Sifat = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "inputMode" | "type">;

/**
 * [rev 3.56] What a box without a `terima` of its own takes (harga manual, biaya per satuan): an amount as `uangMasukan` reads it, and nothing
 * else. A dot in the wrong place stays as typed and the box turns red ("50.5", "125000.00"): taking the dot away at once would show, and take,
 * 505 and 12.500.000. The screens of these boxes read the text with `uangMasukan` too, so what is refused here is never a price.
 */
const terimaBawaan = (t: string): boolean => uangMasukan(t) !== null;

/**
 * `onTeks` gets every change of the text; `dirapikan` is true when only the dots were put in at the end of typing (the amount is the same).
 */
export function KotakUang({ value, onTeks, longgar = false, terima = terimaBawaan, ...sifat }: Sifat & { value: string; onTeks: (teks: string, dirapikan?: boolean) => void; longgar?: boolean; terima?: (teks: string) => boolean }) {
  const kotak = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);
  const menyusun = useRef(false);
  const pilihan = useRef<{ awal: number; akhir: number } | null>(null);
  const [, tik] = useState(0);
  const tekan = useRef(sifat.onKeyDown);
  useLayoutEffect(() => { tekan.current = sifat.onKeyDown; });
  /** the box was left with this text: a half-typed amount ("50.00" on the way to "50.000") is red only from then on, as in InputUang */
  const [lepas, setLepas] = useState(false);
  const salah = terima === terimaBawaan && !longgar && !terima(value) && (lepas || !uangBelumSelesai(value));

  const rapikan = () => {
    const t = longgar || !terima(value) ? null : rapikanUang(value);
    if (t !== null) onTeks(t, true);
  };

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
    // everything was selected and replaced: the new text is judged by itself, not as an edit of the old one
    const semua = value !== "" && pilihan.current?.awal === 0 && pilihan.current.akhir === value.length;
    const h = ketikUang(el.value, el.selectionStart ?? el.value.length, semua && !arah ? "" : value, arah, longgar, terima, arah && pilihan.current ? pilihan.current : undefined);
    pilihan.current = null;
    caret.current = h.sah ? h.caret : null;
    setLepas(false);
    onTeks(h.teks);
    tik((x) => x + 1);   // a render even when the text did not change, so the caret is put back
  };

  return (
    <input
      aria-invalid={salah || undefined}
      {...sifat}
      className={`${sifat.className ?? ""}${salah ? " border-red-500!" : ""}`}
      ref={kotak}
      inputMode="numeric"
      value={value}
      onKeyDown={(e) => {
        catat(e.currentTarget);
        // a screen that acts on Enter reads the text it was handed: the finished text goes up first, and the handler that has seen it is called
        if (e.key === "Enter" && !e.nativeEvent.isComposing && sifat.onKeyDown) flushSync(rapikan);
        tekan.current?.(e);
      }}
      onBlur={(e) => { setLepas(true); rapikan(); sifat.onBlur?.(e); }}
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
