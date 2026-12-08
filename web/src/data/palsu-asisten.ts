// The fake backend's stand-in for the count assistant (decisions 277, 278): deterministic, no AI. It reads number
// words ("satu" to "sepuluh", and digits), the rack by its name, and the item by the words of its name, so the demo
// and the tests run without the function. Like the real function it proposes only codes of the link's list and areas
// of the link, reads the quantity with the page's own reader, and puts up to 5 candidates in a question when a line
// fits several items. It is NOT the authority: the page asks the counter to accept every proposal.
import { ASISTEN_KANDIDAT_MAKS, bacaQty, type HasilBarisAsisten } from "@pos/kontrak";
import type { BarangTautanHitung } from "./hitung.ts";

const ANGKA: Readonly<Record<string, string>> = {
  nol: "0", satu: "1", dua: "2", tiga: "3", empat: "4", lima: "5", enam: "6", tujuh: "7", delapan: "8", sembilan: "9", sepuluh: "10",
};
const kata = (t: string): string[] => t.toLowerCase().split(/[^a-z0-9,.]+/).filter((x) => x !== "");

export function bacaBarisPalsu(baris: readonly string[], area: readonly string[], barang: readonly BarangTautanHitung[]): HasilBarisAsisten[] {
  return baris.map((teks, i) => {
    const hasil: HasilBarisAsisten = { baris: i + 1, usulan: [], pertanyaan: null };
    const k = kata(teks);
    const rapat = teks.toLowerCase().replace(/\s+/g, "");
    const rak = [...area].sort((a, b) => b.length - a.length).find((a) => rapat.includes(a.toLowerCase().replace(/\s+/g, ""))) ?? null;
    const angka = k.map((x) => ANGKA[x] ?? (/^\d+(?:[.,]\d+)?$/.test(x) ? x : null)).find((x) => x !== null) ?? null;
    // an item scores one point for each word of its name that the line contains
    const nilai = barang.map((b) => ({ b, n: kata(b.nama).filter((w) => w.length >= 3 && !/^\d/.test(w) && k.includes(w)).length })).filter((x) => x.n > 0);
    if (nilai.length === 0) return hasil;
    const atas = Math.max(...nilai.map((x) => x.n));
    const calon = nilai.filter((x) => x.n === atas).map((x) => x.b);
    if (calon.length > 1) {
      hasil.pertanyaan = { teks: "Barang yang mana?", kandidat: calon.slice(0, ASISTEN_KANDIDAT_MAKS).map((b) => b.kode) };
      return hasil;
    }
    const b = calon[0]!;
    if (angka === null) return hasil;
    const q = bacaQty(angka, b.pecahan_boleh, b.satuan.find((s) => s.isi === 1)?.isi ?? b.satuan[0]?.isi ?? 1);
    if (q.jenis === "ok") hasil.usulan.push({ kode: b.kode, area: rak, qty: q.qty });
    return hasil;
  });
}
