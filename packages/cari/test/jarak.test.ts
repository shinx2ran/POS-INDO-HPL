// Typo distance (spec 8.5.3, 10.5).
import { describe, expect, it } from "vitest";
import { batasSuntingan, jarakAwalan } from "../src/index.ts";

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

function osaAwalan(q: string, w: string): number {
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
