// [rev 3.50] (decision 357) terbilang (packages/kontrak): a whole rupiah amount in Indonesian words for the A4 PO print. The "se-" forms
// (sepuluh, sebelas, seratus, seribu), the teens, the tens, and the groups ribu, juta, miliar, triliun, with empty groups skipped.
import { terbilang } from "@pos/kontrak";
import { describe, expect, it } from "vitest";

const KASUS: [bigint, string][] = [
  [0n, "nol"],
  [1n, "satu"],
  [2n, "dua"],
  [9n, "sembilan"],
  [10n, "sepuluh"],
  [11n, "sebelas"],
  [12n, "dua belas"],
  [15n, "lima belas"],
  [19n, "sembilan belas"],
  [20n, "dua puluh"],
  [21n, "dua puluh satu"],
  [99n, "sembilan puluh sembilan"],
  [100n, "seratus"],
  [101n, "seratus satu"],
  [110n, "seratus sepuluh"],
  [111n, "seratus sebelas"],
  [115n, "seratus lima belas"],
  [200n, "dua ratus"],
  [999n, "sembilan ratus sembilan puluh sembilan"],
  [1_000n, "seribu"],
  [1_001n, "seribu satu"],
  [1_100n, "seribu seratus"],
  [1_111n, "seribu seratus sebelas"],
  [2_000n, "dua ribu"],
  [10_000n, "sepuluh ribu"],
  [11_000n, "sebelas ribu"],
  [12_500n, "dua belas ribu lima ratus"],
  [21_000n, "dua puluh satu ribu"],
  [100_000n, "seratus ribu"],
  [101_000n, "seratus satu ribu"],
  [111_111n, "seratus sebelas ribu seratus sebelas"],
  [999_999n, "sembilan ratus sembilan puluh sembilan ribu sembilan ratus sembilan puluh sembilan"],
  [1_000_000n, "satu juta"],
  [1_000_001n, "satu juta satu"],
  [1_001_000n, "satu juta seribu"],
  [1_420_800n, "satu juta empat ratus dua puluh ribu delapan ratus"],
  [2_500_000n, "dua juta lima ratus ribu"],
  [11_000_000n, "sebelas juta"],
  [34_820_000n, "tiga puluh empat juta delapan ratus dua puluh ribu"],
  [100_000_000n, "seratus juta"],
  [1_000_000_000n, "satu miliar"],
  [1_000_000_100n, "satu miliar seratus"],
  [2_005_000_000n, "dua miliar lima juta"],
  [12_345_678_901n, "dua belas miliar tiga ratus empat puluh lima juta enam ratus tujuh puluh delapan ribu sembilan ratus satu"],
  [1_000_000_000_000n, "satu triliun"],
  [1_000_001_000_000n, "satu triliun satu juta"],
  [9_000_000_000_000n, "sembilan triliun"],
  [999_999_999_999_999n, "sembilan ratus sembilan puluh sembilan triliun sembilan ratus sembilan puluh sembilan miliar sembilan ratus sembilan puluh sembilan juta sembilan ratus sembilan puluh sembilan ribu sembilan ratus sembilan puluh sembilan"],
  [-1_500n, "minus seribu lima ratus"],
];

describe("terbilang", () => {
  it.each(KASUS)("%s", (n, kata) => {
    expect(terbilang(n)).toBe(kata);
  });
  it("never doubles or leaves a space", () => {
    for (let n = 0n; n <= 2_100n; n += 7n) {
      const t = terbilang(n);
      expect(t).not.toMatch(/ {2}|^ | $/);
      expect(t).not.toMatch(/satu (ratus|ribu|belas|puluh)/);
    }
  });
  it("refuses a thousand triliun or more", () => {
    expect(() => terbilang(1_000_000_000_000_000n)).toThrow(RangeError);
  });
});
