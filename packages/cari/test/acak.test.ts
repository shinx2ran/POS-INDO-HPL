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

/** A whole number with leading zeros, not all zeros. */
const NOL = /^0+[1-9]\d*$/;

function tierRef(t: string, angka: boolean, w: string): number {
  if (w === t) return !angka && t.length === 1 ? TINGKAT.AWALAN : TINGKAT.PERSIS;
  if (w.startsWith(t)) return TINGKAT.AWALAN;
  if (angka && /^0\d$/.test(t) && w.startsWith(`0.${t[1]}`)) return w === `0.${t[1]}` ? TINGKAT.PERSIS : TINGKAT.AWALAN;
  // A typed number with leading zeros and a name number with leading zeros, both without them.
  if (angka && NOL.test(t) && NOL.test(w)) {
    const a = t.replace(/^0+/, "");
    const b = w.replace(/^0+/, "");
    if (b === a) return TINGKAT.PERSIS_NOL;
  }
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

/**
 * A field read without spaces, and the set of token starts in it (its end included); with `nol`,
 * every number's leading zeros dropped first (null when no number has them).
 */
const simpanRapat = new Map<string, { teks: string; batas: Set<number> } | null>();
function rapat(s: string, nol = false): { teks: string; batas: Set<number> } | null {
  const kunci = (nol ? "0" : "1") + s;
  const ada = simpanRapat.get(kunci);
  if (ada !== undefined) return ada;
  const tok = tokenkan(s);
  const t = tok.map((x) => (nol && x.jenis === "angka" && NOL.test(x.teks) ? x.teks.replace(/^0+/, "") : x.teks));
  const batas = new Set<number>([0]);
  let p = 0;
  for (const w of t) batas.add((p += w.length));
  const hasil = nol && t.every((w, i) => w === tok[i]!.teks) ? null : { teks: t.join(""), batas };
  simpanRapat.set(kunci, hasil);
  return hasil;
}

/** OSA of q against every prefix of w where an edit may not touch a digit, full matrix. */
function osaHuruf(q: string, w: string): number {
  const D = (c: string): boolean => /\d/.test(c);
  const INF = 99;
  const d: number[][] = Array.from({ length: q.length + 1 }, () => Array<number>(w.length + 1).fill(INF));
  d[0]![0] = 0;
  for (let i = 0; i <= q.length; i++)
    for (let j = 0; j <= w.length; j++) {
      if (i === 0 && j === 0) continue;
      let v = INF;
      if (i > 0 && !D(q[i - 1]!)) v = Math.min(v, d[i - 1]![j]! + 1);
      if (j > 0 && !D(w[j - 1]!)) v = Math.min(v, d[i]![j - 1]! + 1);
      if (i > 0 && j > 0) v = Math.min(v, d[i - 1]![j - 1]! + (q[i - 1] === w[j - 1] ? 0 : D(q[i - 1]!) || D(w[j - 1]!) ? INF : 1));
      if (i > 1 && j > 1 && q[i - 1] === w[j - 2] && q[i - 2] === w[j - 1] && !D(q[i - 1]!) && !D(q[i - 2]!)) v = Math.min(v, d[i - 2]![j - 2]! + 1);
      d[i]![j] = v;
    }
  return Math.min(...d[q.length]!);
}

/**
 * The ids that match, with each one's weakest tier, by brute force (no synonyms), and whether the
 * list is a guess. Encodes rev 3.4: a name number without its leading zeros (PERSIS_NOL,
 * AWALAN_NOL, measurement aliases included; a typed "01" against a name's "001"), a code typed
 * joined (PERSIS / AWALAN from a token start of the name or an old name read without spaces, the
 * _NOL tiers against the zero-dropped form, a run from one number into the next only to a token
 * end), and the guesses when nothing else matched: such runs that stop inside the next number, else
 * one letter edit (never a digit) from a token start of the name, code or an old name.
 */
function rujukan(items: readonly ItemCari[], q: string): { tier: Map<string, number>; perkiraan: boolean } {
  const kata = kataKueri(q).map((k) => ({ t: k.teks, angka: k.angka, lunak: k.lunak }));
  const hasil = new Map<string, number>();
  if (kata.length === 0) return { tier: hasil, perkiraan: false };
  const tq = tokenkan(q);
  const kodeKetik = tq.some((t) => t.jenis === "angka") && tq.some((t) => t.jenis === "kata" && t.teks !== "x");
  const kq = tq.map((t) => t.teks).join("");
  let kqNol = "";
  const nolUjung: number[] = [];
  for (const t of tq) {
    const z = t.jenis === "angka" && NOL.test(t.teks);
    kqNol += z ? t.teks.replace(/^0+/, "") : t.teks;
    if (z) nolUjung.push(kqNol.length);
  }
  const tebakan = new Set<string>();
  for (const x of items) {
    const kataItem: { w: string; kode: boolean; nol: boolean }[] = [];
    const tambah = (s: string, kode: boolean): void => {
      const tok = tokenkan(s);
      kataIndeks(tok, kode).forEach((kata, i) => {
        const t = tok[i]!.teks;
        // Every zero-dropped form of a name number is _NOL, a measurement alias ("09 mm" -> "9") too.
        const n = !kode && tok[i]!.jenis === "angka" && NOL.test(t) ? t.replace(/^0+/, "") : null;
        for (const w of kata) kataItem.push({ w, kode, nol: w === n });
        if (n !== null && !kata.includes(n)) kataItem.push({ w: n, kode, nol: true });
      });
    };
    tambah(x.nama, false);
    tambah(x.kode, true);
    for (const s of x.namaLain ?? []) tambah(s, false);
    if (x.teksTambahan !== undefined) tambah(x.teksTambahan, false);
    let min = 9;
    let gagal = false;
    for (const k of kata) {
      let best = 0;
      for (const { w, kode, nol } of kataItem) {
        let t = tierRef(k.t, k.angka, w);
        if (kode && t > TINGKAT.SEBAGIAN) t = TINGKAT.SEBAGIAN;
        if (nol) t = t === TINGKAT.PERSIS ? TINGKAT.PERSIS_NOL : t === TINGKAT.AWALAN ? TINGKAT.AWALAN_NOL : t;
        best = Math.max(best, t);
      }
      if (best === 0 && !k.lunak) gagal = true;
      if (!k.lunak && best > 0) min = Math.min(min, best);
    }
    let tier = !gagal && min < 9 ? min : 0;
    if (kodeKetik && kq.length >= 3 && tier < TINGKAT.PERSIS) {
      // Joined: from a token start; running from one number into the next only to a token end
      // (then PERSIS_NOL), else a guess; the zero-dropped form gives the _NOL tiers.
      let gabung = 0;
      let tebak = false;
      for (const s of [x.nama, ...(x.namaLain ?? [])])
        for (const nol of [false, true]) {
          const r = rapat(s, nol);
          if (r === null) continue;
          const q2 = nol ? kqNol : kq;
          for (const p of r.batas) {
            if (!r.teks.startsWith(q2, p) || (nol && nolUjung.some((u) => !r.batas.has(p + u)))) continue;
            const ujung = r.batas.has(p + q2.length);
            const silang = [...r.batas].some((b) => b > p && b < p + q2.length && /\d/.test(r.teks[b - 1]!) && /\d/.test(r.teks[b]!));
            if (silang && !ujung) tebak = true;
            else gabung = Math.max(gabung, silang || nol ? (ujung ? TINGKAT.PERSIS_NOL : TINGKAT.AWALAN_NOL) : ujung ? TINGKAT.PERSIS : TINGKAT.AWALAN);
          }
        }
      if (tier === 0 && gabung === 0 && tebak) tebakan.add(x.id);
      tier = Math.max(tier, gabung);
    }
    if (tier > 0) hasil.set(x.id, tier);
  }
  if (hasil.size === 0 && tebakan.size > 0) return { tier: new Map([...tebakan].map((id) => [id, TINGKAT.MIRIP])), perkiraan: true };
  if (hasil.size > 0 || !kodeKetik || kq.length < 4) return { tier: hasil, perkiraan: false };
  // Digits are never edited, so a prefix within reach has exactly the typed digits, in order; a
  // slice whose digits do not start with them is skipped before the full matrix.
  const angka = (s: string): string => s.replace(/\D/g, "");
  const aq = angka(kq);
  for (const x of items)
    for (const s of [x.nama, x.kode, ...(x.namaLain ?? [])]) {
      const { teks, batas } = rapat(s)!;
      // A prefix longer than the text plus one is more than one edit away.
      const cocok = (p: number): boolean => {
        const potong = teks.slice(p, p + kq.length + 1);
        return angka(potong).startsWith(aq) && osaHuruf(kq, potong) <= 1;
      };
      if ([...batas].some((p) => p < teks.length && cocok(p))) hasil.set(x.id, TINGKAT.MIRIP);
    }
  return { tier: hasil, perkiraan: hasil.size > 0 };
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

/** The index agrees with the reference on the matched set, the order of tiers and `perkiraan`. */
function sama(q: string): { jumlah: number; perkiraan: boolean } {
  const ref = rujukan(items, q);
  const r = cari(ix, q, { batas: Number.POSITIVE_INFINITY });
  expect(r.jumlahCocok, q).toBe(ref.tier.size);
  expect(new Set(r.hasil.map((h) => h.item.id)), q).toEqual(new Set(ref.tier.keys()));
  expect(r.perkiraan, q).toBe(ref.perkiraan);
  let sebelum = 99;
  for (const h of r.hasil) {
    expect(h.perkiraan, q).toBe(ref.perkiraan);
    const t = h.tingkat === "kode" ? 99 : ref.tier.get(h.item.id)!;
    expect(t, q).toBeLessThanOrEqual(sebelum);
    sebelum = t;
  }
  return { jumlah: r.jumlahCocok, perkiraan: r.perkiraan };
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
    for (const q of kueri) sama(q);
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
  it("300 codes typed as cashiers do (joined, zeros dropped, one letter slipped) agree too (rev 3.4)", () => {
    const huruf = "abcdefghijklmnopqrstuvwxyz";
    let gabung = 0;
    let tebakan = 0;
    for (let n = 0; n < 300; n++) {
      const x = items[Math.floor(rng() * items.length)]!;
      const sumber = rng() < 0.2 ? x.kode : x.nama;
      const tok = tokenkan(sumber).map((t) => t.teks);
      const dari = Math.floor(rng() * tok.length);
      const ambil = tok.slice(dari, dari + 1 + Math.floor(rng() * 3)).map((w) => (/^0+[1-9]/.test(w) && rng() < 0.3 ? w.replace(/^0+/, "") : w));
      let q = ambil.join(rng() < 0.7 ? "" : " ");
      if (rng() < 0.3) q = q.slice(0, Math.max(2, Math.ceil(q.length * rng())));
      if (rng() < 0.5) {
        const p = Math.floor(rng() * q.length);
        if (/[a-z]/.test(q[p] ?? "")) q = q.slice(0, p) + huruf[Math.floor(rng() * 26)] + q.slice(p + 1);
      }
      if (!/\d/.test(q)) q += String(Math.floor(rng() * 20));
      const { jumlah, perkiraan } = sama(q);
      if (jumlah > 0 && !q.includes(" ")) gabung++;
      if (perkiraan) tebakan++;
    }
    // The generator must reach both new paths, or this test proves little.
    expect(gabung).toBeGreaterThan(100);
    expect(tebakan).toBeGreaterThan(5);
  });
});
