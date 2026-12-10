// Thousands dots while typing in a quantity box (KotakQty, data/qty-ketik.ts): the value after every key, the text handed to the page
// (canonical, no dots: the parsers read it as they always did), a dot typed by the person (left as typed), the caret, an IME composition.
// Every number is invented.
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { bacaQty } from "@pos/kontrak";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { isiMasukan } from "../src/data/barang-form.ts";
import { ketikQty, tampilQty } from "../src/data/qty-ketik.ts";
import { qtyMasukan } from "../src/data/waktu.ts";
import { KotakQty } from "../src/komponen/KotakQty.tsx";

let tersimpan = "";
function Kotak({ awal = "" }: { awal?: string }) {
  const [t, setT] = useState(awal);
  tersimpan = t;
  return <KotakQty aria-label="Qty uji" value={t} onTeks={setT} />;
}
const kotak = () => screen.getByLabelText("Qty uji") as HTMLInputElement;
/** Types the text key by key; the box's value after every key. */
async function ketikSatu(u: ReturnType<typeof userEvent.setup>, teks: string): Promise<string[]> {
  const nilai: string[] = [];
  for (const ch of teks) { await u.type(kotak(), ch); nilai.push(kotak().value); }
  return nilai;
}

describe("KotakQty: the dots show while typing", () => {
  it("1250000 typed digit by digit is grouped after every key; the page holds the digits only", async () => {
    const u = userEvent.setup();
    render(<Kotak />);
    expect(await ketikSatu(u, "1250000")).toEqual(["1", "12", "125", "1.250", "12.500", "125.000", "1.250.000"]);
    expect(tersimpan).toBe("1250000");
  });

  it("the decimal comma stays as typed (also a trailing one) and the decimals are not grouped", async () => {
    const u = userEvent.setup();
    render(<Kotak />);
    expect(await ketikSatu(u, "1250,5")).toEqual(["1", "12", "125", "1.250", "1.250,", "1.250,5"]);
    expect(tersimpan).toBe("1250,5");
    await u.type(kotak(), "25");
    expect(kotak().value).toBe("1.250,525");
    expect(tersimpan).toBe("1250,525");
  });

  it("a value set from outside is shown grouped, and zeros in front are dropped while typing", async () => {
    const u = userEvent.setup();
    render(<Kotak awal="12000,5" />);
    expect(kotak().value).toBe("12.000,5");
    await u.clear(kotak());
    expect(await ketikSatu(u, "007")).toEqual(["0", "0", "7"]);
    expect(tersimpan).toBe("7");
    await u.clear(kotak());
    expect(await ketikSatu(u, "0,5")).toEqual(["0", "0,", "0,5"]);
  });

  it("Backspace right after one of our dots takes the digit before it; Delete before a dot takes the one after", async () => {
    const u = userEvent.setup();
    render(<Kotak awal="1250" />);
    kotak().focus();
    kotak().setSelectionRange(2, 2);   // "1.|250"
    await u.keyboard("{Backspace}");
    expect(kotak().value).toBe("250");
    expect(tersimpan).toBe("250");
  });

  it("typing in the middle keeps the caret on the digit being typed", async () => {
    const u = userEvent.setup();
    render(<Kotak awal="1250" />);
    kotak().focus();
    kotak().setSelectionRange(1, 1);   // "1|.250"
    await u.keyboard("9");
    expect(kotak().value).toBe("19.250");
    expect(kotak().selectionStart).toBe(2);   // right after the typed 9: "19|.250"
    await u.keyboard("8");
    expect(kotak().value).toBe("198.250");
    expect(kotak().selectionStart).toBe(3);
  });
});

describe("KotakQty: what the parsers get is what they always got", () => {
  it("the same intended number gives the same payload text as before: 1250,5 and 1250 (qtyMasukan and bacaQty)", async () => {
    const u = userEvent.setup();
    render(<Kotak />);
    await ketikSatu(u, "1250,5");
    expect(qtyMasukan(tersimpan)).toBe(qtyMasukan("1250,5"));
    expect(qtyMasukan(tersimpan)).toBe("1250.5");
    expect(bacaQty(tersimpan, true)).toEqual(bacaQty("1250,5", true));
    expect(bacaQty(tersimpan, true)).toEqual({ jenis: "ok", qty: "1250.5" });
    await u.clear(kotak());
    await ketikSatu(u, "1250");
    expect(qtyMasukan(tersimpan)).toBe("1250");
    expect(bacaQty(tersimpan, false)).toEqual({ jenis: "ok", qty: "1250" });
  });

  it("a dot the person types is never a thousands dot: the text is shown and handed up as typed, so each parser judges it as before", async () => {
    const u = userEvent.setup();
    render(<Kotak />);
    expect(await ketikSatu(u, "2.5")).toEqual(["2", "2.", "2.5"]);
    expect(tersimpan).toBe("2.5");
    expect(qtyMasukan(tersimpan)).toBe("2.5");                       // qtyMasukan: a dot is a decimal point
    expect(bacaQty(tersimpan, true)).toEqual({ jenis: "ok", qty: "2.5" });
    await u.clear(kotak());
    expect(await ketikSatu(u, "1.000")).toEqual(["1", "1.", "1.0", "1.00", "1.000"]);
    expect(tersimpan).toBe("1.000");
    expect(bacaQty(tersimpan, true)).toMatchObject({ jenis: "salah", kode: "TITIK_RIBUAN" });   // still refused as ambiguous, never read as 1000 or 1
    expect(qtyMasukan(tersimpan)).toBe("1");                         // (qtyMasukan's own old reading of "1.000", unchanged)
  });

  it("a pasted text with dots is left as typed; text with letters is left as typed", async () => {
    const u = userEvent.setup();
    render(<Kotak />);
    await u.click(kotak());
    await u.paste("1.250");
    expect(kotak().value).toBe("1.250");
    expect(tersimpan).toBe("1.250");
    await u.type(kotak(), "7");
    expect(tersimpan).toBe("1.2507");   // not mistaken for our own dots
    await u.clear(kotak());
    await u.type(kotak(), "12x");
    expect(kotak().value).toBe("12x");
  });

  it("after the typed dot is gone the digits are grouped again", async () => {
    const u = userEvent.setup();
    render(<Kotak />);
    await ketikSatu(u, "12.5");
    await u.type(kotak(), "{Backspace}{Backspace}");   // "12"
    await ketikSatu(u, "345");
    expect(kotak().value).toBe("12.345");
    expect(tersimpan).toBe("12345");
  });
});

describe("KotakQty: an IME composition", () => {
  it("nothing is rewritten while it is open; the text is grouped when it ends", () => {
    render(<Kotak />);
    const k = kotak();
    k.focus();
    fireEvent.compositionStart(k);
    for (const teks of ["1", "12", "1234", "12345"]) {
      fireEvent.change(k, { target: { value: teks } });
      expect(k.value).toBe(teks);
    }
    fireEvent.compositionEnd(k);
    expect(k.value).toBe("12.345");
    expect(tersimpan).toBe("12345");
  });
});

describe("KotakQty: the text handed up during a composition", () => {
  it("a composition begun on a grouped 1.000 that reads 21.000 hands up 21000, never text with the box's own dots", () => {
    render(<Kotak awal="1000" />);
    const k = kotak();
    expect(k.value).toBe("1.000");
    k.focus();
    fireEvent.compositionStart(k);
    fireEvent.change(k, { target: { value: "21.000" } });
    expect(tersimpan).toBe("21000");
    expect(k.value).toBe("21.000");   // the box itself is not rewritten under the IME
    fireEvent.compositionEnd(k);
    expect(k.value).toBe("21.000");
    expect(tersimpan).toBe("21000");
  });
});

describe("ketikQty (the rule)", () => {
  it("tampilQty groups only plain canonical text", () => {
    expect(tampilQty("1250000")).toBe("1.250.000");
    expect(tampilQty("1250,5")).toBe("1.250,5");
    expect(tampilQty("1250,")).toBe("1.250,");
    expect(tampilQty("2.5")).toBe("2.5");
    expect(tampilQty("abc")).toBe("abc");
    expect(tampilQty("")).toBe("");
  });
  it("a dot typed into tidy text turns the whole text into as-typed", () => {
    const h = ketikQty("1.250.", 6, "1250", null);
    expect(h).toMatchObject({ tampil: "1250.", kanonik: "1250." });
  });
});

// the fields whose parser reads a typed dot as a decimal point (Kasir, Pembelian, Penyesuaian, Barang Isi): a dot is never left in the box
let simpanKoma = "";
function KotakKoma({ bulat = false }: { bulat?: boolean }) {
  const [t, setT] = useState("");
  simpanKoma = t;
  return <KotakQty aria-label="Qty koma" value={t} onTeks={setT} titikKoma={!bulat} bulat={bulat} />;
}
const kotakKoma = () => screen.getByLabelText("Qty koma") as HTMLInputElement;

describe("KotakQty titikKoma: what is shown is what is read", () => {
  it.each([["2.5", "2,5"], ["1.250", "1,250"], ["0.125", "0,125"], ["10.5", "10,5"], [".5", ",5"]])("typing %s: the box shows %s and the parsers read it as they read the dotted text before", async (diketik, harus) => {
    const u = userEvent.setup();
    render(<KotakKoma />);
    await u.type(kotakKoma(), diketik);
    expect(kotakKoma().value).toBe(harus);
    expect(simpanKoma).toBe(harus);
    expect(qtyMasukan(simpanKoma)).toBe(qtyMasukan(diketik));   // 2.5 -> 2.5, 1.250 -> 1.25, 0.125 -> 0.125, 10.5 -> 10.5, .5 -> null (both)
    expect(isiMasukan(simpanKoma)).toBe(isiMasukan(diketik));
  });

  it("1250 then a typed dot then 5: grouped digits, the dot becomes the decimal comma", async () => {
    const u = userEvent.setup();
    render(<KotakKoma />);
    const nilai: string[] = [];
    for (const ch of "1250.5") { await u.type(kotakKoma(), ch); nilai.push(kotakKoma().value); }
    expect(nilai).toEqual(["1", "12", "125", "1.250", "1.250,", "1.250,5"]);
    expect(qtyMasukan(simpanKoma)).toBe("1250.5");
    await u.type(kotakKoma(), ".");   // a second decimal mark: dropped
    expect(kotakKoma().value).toBe("1.250,5");
  });

  it("a pasted text: dots and a comma together are thousands; dots alone are one decimal mark and the rest go", async () => {
    const u = userEvent.setup();
    render(<KotakKoma />);
    await u.click(kotakKoma());
    await u.paste("1.250,5");
    expect(kotakKoma().value).toBe("1.250,5");
    expect(simpanKoma).toBe("1250,5");
    expect(qtyMasukan(simpanKoma)).toBe("1250.5");
    await u.clear(kotakKoma());
    await u.paste("1.2.3");
    expect(simpanKoma).toBe("1.2.3");   // left as typed: the parser refuses it, as before (never read as 1,23)
    expect(kotakKoma().value).toBe("1.2.3");
    expect(qtyMasukan(simpanKoma)).toBeNull();
  });

  it("whole-number box: neither a dot nor a comma is accepted", async () => {
    const u = userEvent.setup();
    render(<KotakKoma bulat />);
    for (const ch of "1.2,50") await u.type(kotakKoma(), ch);
    expect(kotakKoma().value).toBe("1.250");
    expect(simpanKoma).toBe("1250");
  });
});

describe("KotakQty: a dot of the person's is read from the text, not remembered", () => {
  it("a box drawn again from a stored text with a dot keeps judging that dot as the person's: 1.250 then 0 is 1.2500, never 12.500", async () => {
    const u = userEvent.setup();
    render(<Kotak awal="1.250" />);
    expect(kotak().value).toBe("1.250");
    await u.type(kotak(), "0");
    expect(kotak().value).toBe("1.2500");
    expect(tersimpan).toBe("1.2500");
    expect(bacaQty(tersimpan, true)).toMatchObject({ jenis: "salah", kode: "TITIK_RIBUAN" });
  });

  it("the box's own dots and a typed dot never share a text: 1234 . Backspace x3 hands up 1234. then 1234, 123, 12", async () => {
    const u = userEvent.setup();
    render(<Kotak />);
    await u.type(kotak(), "1234");
    expect(kotak().value).toBe("1.234");
    const teks: string[] = [];
    await u.type(kotak(), ".");
    teks.push(tersimpan);
    for (let i = 0; i < 3; i++) { await u.keyboard("{Backspace}"); teks.push(tersimpan); }
    expect(teks).toEqual(["1234.", "1234", "123", "12"]);
  });
});

// ---- the property: random key sequences against a model of the box ----
type Mode = { nama: string; opsi: { titikKoma?: boolean; bulat?: boolean } };
function acak(benih: number) { let x = benih >>> 0; return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 2 ** 32; }; }
const digit = (t: string) => (t.match(/\d/g) ?? []).length;
const AWAL = ["1.5", "12,5", "1.250", "3,", "1,2,3", "0,5", "007", "1.2.3", ",5", "12."];   // stored texts that already hold a typed dot or a comma

describe("ketikQty: random key sequences (fixed seed)", () => {
  const MODE: Mode[] = [{ nama: "Hitung (dot stays as typed)", opsi: {} }, { nama: "titikKoma", opsi: { titikKoma: true } }, { nama: "bulat", opsi: { bulat: true } }];
  it.each(MODE)("$nama: the page text is the shown text without the box's own dots, no box dot is handed up, digits are conserved", ({ opsi }) => {
    const r = acak(20261210);
    for (let urutan = 0; urutan < 500; urutan++) {
      const dariTersimpan = urutan % 2 === 1;   // half the sequences start from a stored text with a typed dot or a comma
      let value = dariTersimpan ? AWAL[Math.floor(r() * AWAL.length)]! : "";
      let caret = tampilQty(value).length; let sel = caret;
      let diketikTitik = dariTersimpan && value.includes(".") ? 1 : 0;
      for (let langkah = 0; langkah < 14; langkah++) {
        const tampil = tampilQty(value);
        const a = Math.min(caret, sel); const b = Math.max(caret, sel);
        const pilih = r();
        let raw: string; let hapus: "mundur" | "maju" | null = null; let kiri: number; let tombolDigit = false;
        const masuk = (t: string) => { raw = tampil.slice(0, a) + t + tampil.slice(b); kiri = a + t.length; };
        if (pilih < 0.4) { masuk(String(Math.floor(r() * 10))); tombolDigit = true; }
        else if (pilih < 0.48) { masuk("."); diketikTitik++; }
        else if (pilih < 0.55) { masuk(","); }
        else if (pilih < 0.65) { // Backspace
          if (a !== b) masuk(""); else if (a > 0) { raw = tampil.slice(0, a - 1) + tampil.slice(a); kiri = a - 1; hapus = "mundur"; } else continue;
        } else if (pilih < 0.72) { // Delete
          if (a !== b) masuk(""); else if (a < tampil.length) { raw = tampil.slice(0, a) + tampil.slice(a + 1); kiri = a; hapus = "maju"; } else continue;
        } else if (pilih < 0.8) { const n = 1 + Math.floor(r() * 5); masuk(String(Math.floor(r() * 10 ** n)).padStart(n, "1")); }   // a paste of digits
        else if (pilih < 0.88) { // a paste with dots and commas among the digits
          let t = ""; const n = 1 + Math.floor(r() * 7);
          for (let i = 0; i < n; i++) t += "0123456789.,"[Math.floor(r() * 12)];
          if (t.includes(".")) diketikTitik++;
          masuk(t);
        }
        else if (pilih < 0.94) { caret = sel = Math.floor(r() * (tampil.length + 1)); continue; }   // the caret moves
        else { caret = 0; sel = tampil.length; continue; }   // select all
        const h = ketikQty(raw!, kiri!, value, hapus, opsi);
        const awalAdaTitik = value.includes(".");
        value = h.kanonik; caret = sel = h.caret;
        const ditampil = tampilQty(value);
        expect(h.tampil).toBe(ditampil);
        if (value.includes(".")) {
          expect(ditampil, `${urutan}: a text with a person's dot is shown as it is`).toBe(value);
          expect(opsi.bulat, "a whole-number field keeps no dot").toBeFalsy();
          if (opsi.titikKoma) expect((value.match(/\./g) ?? []).length >= 2 || value.includes(","), `${urutan}: a lone dot became the comma: ${value}`).toBe(true);
          expect(diketikTitik > 0 || awalAdaTitik, "a dot only where one was typed").toBe(true);
        } else {
          // only the box's own dots differ: taking them out of what is shown gives what the page holds
          expect(ditampil.replace(/\./g, ""), `${urutan}`).toBe(value);
        }
        if (opsi.bulat) expect(value).toMatch(/^\d*$/);
        // digits are conserved, except for the stated rules: leading zeros of the whole part are dropped, and a key that removed only one of
        // the box's own dots takes the neighbouring digit with it
        const dr = digit(raw!);
        const sansTitik = raw!.replace(/\./g, "");
        const bersih = !value.includes(".") && /^\d*(,\d*)?$/.test(sansTitik) && !(opsi.bulat && sansTitik.includes(","));
        if (bersih) {
          const bulatMentah = sansTitik.split(",")[0]!;
          const nolHilang = bulatMentah.length - bulatMentah.replace(/^0+(?=\d)/, "").length;
          const hanyaTitik = hapus !== null && !awalAdaTitik && raw!.length < tampil.length && sansTitik === tampil.replace(/\./g, "");
          expect(dr - digit(value), `${urutan}: digits of ${JSON.stringify(raw!)} -> ${JSON.stringify(value)}`).toBe(nolHilang + (hanyaTitik && value.length < sansTitik.length ? 1 : 0));
        } else if (!opsi.bulat) {
          expect(digit(value), `${urutan}: as typed ${JSON.stringify(raw!)} -> ${JSON.stringify(value)}`).toBe(dr);
        }
        if (tombolDigit) expect(dr, "a typed digit adds exactly one digit to what the selection left").toBe(digit(tampil) - digit(tampil.slice(a, b)) + 1);
        expect(caret).toBeGreaterThanOrEqual(0);
        expect(caret).toBeLessThanOrEqual(ditampil.length);
      }
    }
  });
});
