// Performance budget and the size of the device copy (spec 8.5.6, 8.5.1, 10.5).
//
// Method: every query below is "typed" one character at a time, and every prefix is one search,
// as on the counter (no debounce); the highlights of every returned row are read inside the timing. Each pass builds a fresh index (not timed), so the per-word
// cache starts empty, then types all queries with 10 favourites, 30 recents and 100 use counts.
// One warm-up pass, then 3 measured passes; per-keystroke times from performance.now().
// The budget asserted here is generous for CI (p95 < 15 ms); the numbers are printed.
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { buatIndeks, cari } from "../src/index.ts";
import { barisKatalog, katalogSintetis, mulberry32 } from "./katalog-sintetis.ts";

const KUERI = [
  "hpl putih doff", "putih hpl", "hpl ptih", "hpl hitam glossy 0,8", "hpl walnut", "hpl marmer putih", "hpl abu muda doff",
  "hpl coklat tua texture", "ply 9", "plywood 18mm", "triplek 9 mm", "multiplek 12", "blockboard 18", "mdf 9mm",
  "1220x2440", "122 x 244", "pvc board 5 mm putih", "pvc 3mm", "wall panel jati 20", "panel pvc marmer", "plafon pvc putih 20x4",
  "plafon 25 cm", "edging 22 putih", "edging hitam 1 mm", "lis jati", "lem kun", "lem kuning 1 kg", "lem kontak", "lem silikon",
  "engsel sendok", "rel laci 45", "handle 128 hitam", "sekrup gypsum 6x1", "paku tembak f30", "siku l 3", "HPL-0001", "ply-0009",
  "hpl0001x", "plywod", "multipelk", "sengon 9", "hpl arsa krem", "x", "9",
];

interface Ukur {
  p50: number;
  p95: number;
  maks: number;
  n: number;
}

function ukur(jumlah: number): { cari: Ukur; indeksMs: number; kosakata: number } {
  const items = katalogSintetis(jumlah);
  const rng = mulberry32(5);
  const pilih = (k: number): string[] => Array.from({ length: k }, () => items[Math.floor(rng() * items.length)]!.id);
  const favorit = pilih(10);
  const terbaru = pilih(30);
  const frekuensi = Object.fromEntries(pilih(100).map((id, i) => [id, 100 - i]));
  const waktu: number[] = [];
  const waktuIndeks: number[] = [];
  let kosakata = 0;
  for (let lintas = 0; lintas < 4; lintas++) {
    const t0 = performance.now();
    const ix = buatIndeks(items);
    waktuIndeks.push(performance.now() - t0);
    kosakata = ix.kosakata.length;
    for (const q of KUERI) {
      for (let n = 1; n <= q.length; n++) {
        const teks = q.slice(0, n);
        const a = performance.now();
        const r = cari(ix, teks, { favorit, terbaru, frekuensi, batas: 30 });
        // The screen draws every returned row with its highlights (computed on first read).
        let bagian = 0;
        for (const h of r.hasil) bagian += h.sorot.length;
        const b = performance.now();
        if (bagian < 0) throw new Error("unreachable");
        if (lintas > 0) waktu.push(b - a);
      }
    }
  }
  waktu.sort((x, y) => x - y);
  const q = (p: number): number => waktu[Math.min(waktu.length - 1, Math.floor(p * waktu.length))]!;
  waktuIndeks.sort((x, y) => x - y);
  return { cari: { p50: q(0.5), p95: q(0.95), maks: waktu[waktu.length - 1]!, n: waktu.length }, indeksMs: waktuIndeks[1]!, kosakata };
}

const f = (x: number): string => x.toFixed(2);

describe("performance budget (spec 8.5.6)", () => {
  for (const jumlah of [1200, 5000]) {
    it(`${jumlah} items: p95 per keystroke < 15 ms`, () => {
      const u = ukur(jumlah);
      console.log(
        `[cari] ${jumlah} items, ${u.kosakata} words: per keystroke p50 ${f(u.cari.p50)} ms, p95 ${f(u.cari.p95)} ms, max ${f(u.cari.maks)} ms ` +
          `(${u.cari.n} keystrokes); x4 slower device: p95 ~${f(u.cari.p95 * 4)} ms; buatIndeks ${f(u.indeksMs)} ms`,
      );
      expect(u.cari.p95).toBeLessThan(15);
      expect(u.indeksMs).toBeLessThan(2000);
    });
  }
});

// rev 3.4: when nothing matches a text of letters and digits, every item's name, code and old
// names are tried for one letter slip (the code fallback, 8.5.3). These texts match nothing in the
// synthetic catalogue, so each one pays for the whole fallback; digits common in the catalogue
// ("1", "12", "0001", and a lone "0" in every zero-padded code: rev 3.4 review) make it try the
// most token starts.
const KOSONG = ["tk001as", "qq0q", "zz0zz", "qqq0", "wq0w0", "qq1q", "zx12zz", "hpq0001x", "kq08q", "khh123wp", "gkd127ss", "fw38", "xz9mmq", "plq122x244q"];

describe("zero-result fallback (spec 8.5.3, 8.5.6)", () => {
  it("5000 items: a text that matches nothing, fallback included, p95 < 15 ms", () => {
    const ix = buatIndeks(katalogSintetis(5000));
    const waktu: number[] = [];
    for (let lintas = 0; lintas < 21; lintas++)
      for (const q of KOSONG) {
        const a = performance.now();
        const r = cari(ix, q);
        for (const h of r.hasil) void h.sorot;
        const b = performance.now();
        if (lintas > 0) waktu.push(b - a);
        if (r.hasil.length > 0) expect(r.perkiraan, q).toBe(true);
      }
    waktu.sort((x, y) => x - y);
    const p = (f: number): number => waktu[Math.min(waktu.length - 1, Math.floor(f * waktu.length))]!;
    console.log(`[cari] zero-result fallback, 5000 items: p50 ${f(p(0.5))} ms, p95 ${f(p(0.95))} ms, max ${f(waktu[waktu.length - 1]!)} ms (${waktu.length} searches)`);
    expect(p(0.95)).toBeLessThan(15);
  });
});

describe("size of the device copy (spec 8.5.1)", () => {
  it("KatalogKasir rows for 1,200 items: raw and gzip bytes", () => {
    const items = katalogSintetis(1200);
    const rows = barisKatalog(items);
    const json = JSON.stringify({ data: { vKatalogs: rows } });
    const mentah = Buffer.byteLength(json);
    const gz = gzipSync(json).length;
    console.log(
      `[cari] KatalogKasir: ${items.length} items, ${rows.length} selling-unit rows, ${(mentah / 1024).toFixed(0)} KB raw JSON, ` +
        `${(gz / 1024).toFixed(0)} KB gzip; ${(mentah / rows.length).toFixed(0)} bytes per row`,
    );
    expect(rows.length).toBeGreaterThan(1200);
    expect(mentah / rows.length).toBeLessThan(600);
  });
});
