// Seeded random queries checked against a plain reference matcher (spec 8.5.7, 10.5): the index,
// the per-word cache and the early exits must not change which items match.
import { describe, expect, it } from "vitest";
import { TINGKAT, batasSuntingan, buatIndeks, cari, kataIndeks, kataKueri, tokenkan, type ItemCari } from "../src/index.ts";
import { katalogSintetis, mulberry32 } from "./katalog-sintetis.ts";

function osa(q: string, w: string): number {
  // Full-matrix OSA against the best prefix of w.
  const m = q.length;
  const n = w.length;
  const d: number[][] = Array.from({ length: m + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++) {
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (q[i - 1] === w[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && q[i - 1] === w[j - 2] && q[i - 2] === w[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
    }
  return Math.min(...d[m]!);
}

function kerangkaRef(w: string): string {
  return w.replace(/[aiueo]/g, "").replace(/(.)\1+/g, "$1");
}

function tierRef(t: string, angka: boolean, w: string): number {
  if (w === t) return !angka && t.length === 1 ? TINGKAT.AWALAN : TINGKAT.PERSIS;
  if (w.startsWith(t)) return TINGKAT.AWALAN;
  if (angka && /^0\d$/.test(t) && w.startsWith(`0.${t[1]}`)) return w === `0.${t[1]}` ? TINGKAT.PERSIS : TINGKAT.AWALAN;
  if (angka || /^\d/.test(w)) return 0;
  if (t.length >= 3 && w.includes(t)) return TINGKAT.SEBAGIAN;
  const k = batasSuntingan(t.length);
  // A typo keeps the first letter, or swaps the first two (which uses one edit).
  if (k > 0 && w[0] === t[0] && osa(t, w) <= k) return TINGKAT.MIRIP;
  if (k > 0 && t[0] !== t[1] && w[0] === t[1] && osa(t[1]! + t[0]! + t.slice(2), w) <= k - 1) return TINGKAT.MIRIP;
  // A word without vowels starts the consonant skeleton of a word with the same first letter.
  if (t.length >= 2 && !/[aiueo]/.test(t) && w[0] === t[0] && kerangkaRef(w).startsWith(t)) return TINGKAT.MIRIP;
  return 0;
}

/** The ids that match, with each one's weakest tier, by brute force (no synonyms). */
function rujukan(items: readonly ItemCari[], q: string): Map<string, number> {
  const kata = kataKueri(q).map((k) => ({ t: k.teks, angka: k.angka, lunak: k.lunak }));
  const hasil = new Map<string, number>();
  if (kata.length === 0) return hasil;
  for (const x of items) {
    const kataItem: { w: string; kode: boolean }[] = [];
    const tambah = (s: string, kode: boolean): void => {
      for (const kata of kataIndeks(tokenkan(s), kode)) for (const w of kata) kataItem.push({ w, kode });
    };
    tambah(x.nama, false);
    tambah(x.kode, true);
    for (const s of x.namaLain ?? []) tambah(s, false);
    for (const s of x.kodeLain ?? []) tambah(s, true);
    if (x.teksTambahan !== undefined) tambah(x.teksTambahan, false);
    let min = 9;
    let gagal = false;
    for (const k of kata) {
      let best = 0;
      for (const { w, kode } of kataItem) {
        let t = tierRef(k.t, k.angka, w);
        if (kode && t > TINGKAT.SEBAGIAN) t = TINGKAT.SEBAGIAN;
        best = Math.max(best, t);
      }
      if (best === 0 && !k.lunak) gagal = true;
      if (!k.lunak && best > 0) min = Math.min(min, best);
    }
    if (!gagal && min < 9) hasil.set(x.id, min);
  }
  return hasil;
}

const items = katalogSintetis(1200, 99);
const ix = buatIndeks(items, { sinonim: [] });

function ubah(rng: () => number, w: string): string {
  const r = rng();
  const p = Math.floor(rng() * w.length);
  if (r < 0.25 && w.length > 2) return w.slice(0, Math.max(1, Math.floor(w.length * rng()))); // cut short
  if (r < 0.4 && w.length > 3) return w.slice(0, p) + w.slice(p + 1); // drop a letter
  if (r < 0.55 && w.length > 3 && p < w.length - 1) return w.slice(0, p) + w[p + 1] + w[p] + w.slice(p + 2); // swap
  if (r < 0.65) return w.slice(0, p) + "aeiouk"[Math.floor(rng() * 6)] + w.slice(p + 1); // change a letter
  if (r < 0.75 && w.length > 4) return w.slice(1, -1); // inside
  return w;
}

describe("random queries agree with the brute-force reference", () => {
  const rng = mulberry32(424242);
  const kosakata = ix.kosakata;
  const kueri: string[] = [];
  for (let n = 0; n < 400; n++) {
    const jumlah = 1 + Math.floor(rng() * 3);
    kueri.push(Array.from({ length: jumlah }, () => ubah(rng, kosakata[Math.floor(rng() * kosakata.length)]!)).join(" "));
  }
  it("400 queries: same matched set; results ordered by code match, then weakest tier", () => {
    for (const q of kueri) {
      const ref = rujukan(items, q);
      const r = cari(ix, q, { batas: Number.POSITIVE_INFINITY });
      expect(r.jumlahCocok, q).toBe(ref.size);
      expect(new Set(r.hasil.map((h) => h.item.id)), q).toEqual(new Set(ref.keys()));
      let sebelum = 99;
      for (const h of r.hasil) {
        const t = h.tingkat === "kode" ? 99 : ref.get(h.item.id)!;
        expect(t, q).toBeLessThanOrEqual(sebelum);
        sebelum = t;
      }
    }
  });
  it("a name's own words, shuffled and with the last one cut short, always find that item", () => {
    for (let n = 0; n < 300; n++) {
      const x = items[Math.floor(rng() * items.length)]!;
      // A lone "x" ("20cm x 4m") is left out: moved after a number it would join it as a size.
      const w = tokenkan(x.nama).map((t) => t.teks).filter((t) => t !== "x");
      for (let i = w.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [w[i], w[j]] = [w[j]!, w[i]!];
      }
      const pakai = w.slice(0, 1 + Math.floor(rng() * w.length));
      const akhir = pakai.length - 1;
      pakai[akhir] = pakai[akhir]!.slice(0, Math.max(1, Math.ceil(pakai[akhir]!.length * rng())));
      const q = pakai.join(" ");
      const r = cari(ix, q, { batas: Number.POSITIVE_INFINITY });
      expect(r.hasil.map((h) => h.item.id), q).toContain(x.id);
    }
  });
});
