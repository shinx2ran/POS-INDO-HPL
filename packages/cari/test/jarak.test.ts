// Typo distance (spec 8.5.3, 10.5).
import { describe, expect, it } from "vitest";
import { batasSuntingan, jarakAwalan, jarakAwalanUjung } from "../src/index.ts";

describe("batasSuntingan", () => {
  it("0 below 4 letters, 1 from 4 to 7, 2 from 8", () => {
    expect([1, 2, 3, 4, 7, 8, 12].map(batasSuntingan)).toEqual([0, 0, 0, 1, 1, 2, 2]);
  });
});

describe("jarakAwalan (OSA against the best prefix)", () => {
  it.each([
    ["putih", "putih", 0],
    ["puti", "putih", 0],
    ["ptih", "putih", 1],
    ["pitih", "putih", 1],
    ["puith", "putih", 1],
    ["plywod", "plywood", 1],
    ["plyowod", "plywood", 1],
    ["kunig", "kuning", 1],
    ["multipelk", "multiplek", 1],
    ["mutliplek", "multiplek", 1],
    ["mltplek", "multiplek", 2],
  ])("%s ~ %s = %i", (q, w, d) => {
    expect(jarakAwalan(q, w, 2)).toBe(d);
  });

  it("stops early and returns batas + 1", () => {
    expect(jarakAwalan("hitam", "kuning", 1)).toBe(2);
    expect(jarakAwalan("abcdefgh", "a", 2)).toBe(3);
  });

  it("long words grow the buffers", () => {
    const w = "a".repeat(100);
    expect(jarakAwalan("aaab", w, 1)).toBe(1);
  });

  it("agrees with a plain full-matrix OSA on random words", () => {
    let s = 12345;
    const rnd = (): number => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const kata = (): string => Array.from({ length: 1 + Math.floor(rnd() * 9) }, () => "abcde"[Math.floor(rnd() * 5)]).join("");
    for (let n = 0; n < 2000; n++) {
      const q = kata();
      const w = kata();
      const penuh = osaAwalan(q, w);
      expect(jarakAwalan(q, w, 2)).toBe(Math.min(penuh, 3));
    }
  });
});

describe("jarakAwalan with a start offset and letter-only edits (rev 3.4, the code fallback)", () => {
  it("reads w from mulai, as a slice would", () => {
    expect(jarakAwalan("k05", "trk05polos", 0, 2)).toBe(0);
    expect(jarakAwalan("kO5", "trk05polos", 1, 2)).toBe(1);
    expect(jarakAwalan("abc", "xx", 1, 5)).toBe(2); // start past the end
  });
  it("letters may be edited, digits never", () => {
    expect(jarakAwalan("tk001as", "tk001ab", 1, 0, true)).toBe(1);
    expect(jarakAwalan("fw38", "relfr38", 1, 3, true)).toBe(1);
    expect(jarakAwalan("gkd127ss", "fkd127ss", 1, 0, true)).toBe(1);
    expect(jarakAwalan("khh123wp", "kh123wp", 1, 0, true)).toBe(1);
    expect(jarakAwalan("tk002ab", "tk001ab", 1, 0, true)).toBe(2); // a changed digit
    expect(jarakAwalan("tk01ab", "tk001ab", 1, 0, true)).toBe(2); // a dropped digit
    expect(jarakAwalan("tk0001ab", "tk001ab", 1, 0, true)).toBe(2); // an added digit
    expect(jarakAwalan("tk010ab", "tk001ab", 1, 0, true)).toBe(2); // swapped digits
    expect(jarakAwalan("tk001ab", "tk002ab", 1)).toBe(1); // without the option a digit is a character like any other
  });
  it("jarakAwalanUjung: where the best prefix ends, a token end first (rev 3.4 review)", () => {
    const ujung = (j: number): boolean => [2, 3, 5, 10].includes(j); // token ends of "trk05polos"
    expect(jarakAwalanUjung("ttrk05", "trk05polos", 1, 0, true, ujung)).toEqual({ jarak: 1, ujung: 5 }); // a letter added
    expect(jarakAwalanUjung("trk05p", "trk05polos", 1, 0, true, ujung)).toEqual({ jarak: 0, ujung: 6 });
    expect(jarakAwalanUjung("kh123p", "kh123wp", 1, 0, true, (j) => j === 7)).toEqual({ jarak: 1, ujung: 7 }); // a letter dropped
    expect(jarakAwalanUjung("tk001as", "tk001ab", 1, 0, true, (j) => j === 7)).toEqual({ jarak: 1, ujung: 7 }); // changed
    expect(jarakAwalanUjung("kO5", "trk05polos", 1, 2).jarak).toBe(1);
    expect(jarakAwalanUjung("ab", "xyz", 1).jarak).toBe(2);
  });
  it("agrees with slicing on random words, with and without the option", () => {
    let s = 777;
    const rnd = (): number => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const kata = (): string => Array.from({ length: 1 + Math.floor(rnd() * 9) }, () => "ab01"[Math.floor(rnd() * 4)]).join("");
    for (let n = 0; n < 2000; n++) {
      const q = kata();
      const w = kata();
      const p = Math.floor(rnd() * w.length);
      expect(jarakAwalan(q, w, 1, p)).toBe(jarakAwalan(q, w.slice(p), 1));
      expect(jarakAwalan(q, w, 1, p, true)).toBe(Math.min(2, osaAwalan(q, w.slice(p), true)));
    }
  });
});

function osaAwalan(q: string, w: string, hurufSaja = false): number {
  if (hurufSaja) return osaHuruf(q, w);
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

/** Full-matrix OSA against the best prefix where an edit may not touch a digit. */
function osaHuruf(q: string, w: string): number {
  const D = (c: string): boolean => c >= "0" && c <= "9";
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
