// Integer rules of 3.6 (spec 10.1 bulat.test.ts) and the bagiProporsional property tests.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
  GalatHitung,
  MAKS_UANG,
  bagiBulat,
  bagiProporsional,
  hitungNota,
  pecahPpn,
  qtyMilli,
  teksMilli,
} from "../src/index.ts";
import { bobotAcak, acakInt, mulberry32, pajakDasar, pajakNota } from "./acak.ts";

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");

function kodeGalat(f: () => unknown): string | undefined {
  try {
    f();
  } catch (e) {
    if (e instanceof GalatHitung) return e.kode;
    throw e;
  }
  return undefined;
}

describe("bagiBulat (3.2)", () => {
  it("negative halves round away from zero: −5/10 → −1, −15/10 → −2, −25/10 → −3 (the SQL results)", () => {
    expect(bagiBulat(-5n, 10n)).toBe(-1n);
    expect(bagiBulat(-15n, 10n)).toBe(-2n);
    expect(bagiBulat(-25n, 10n)).toBe(-3n);
    expect(bagiBulat(-5n, 2n)).toBe(-3n); // Math.round(-2.5) would be −2
  });
  it("positive halves up, zero, below half", () => {
    expect(bagiBulat(5n, 10n)).toBe(1n);
    expect(bagiBulat(15n, 10n)).toBe(2n);
    expect(bagiBulat(25n, 10n)).toBe(3n);
    expect(bagiBulat(0n, 7n)).toBe(0n);
    expect(bagiBulat(4n, 10n)).toBe(0n);
    expect(bagiBulat(-4n, 10n)).toBe(0n);
    expect(bagiBulat(14n, 10n)).toBe(1n);
  });
  it("symmetric and equal to the half-up definition on 100,000 seeded pairs (incl. huge values)", () => {
    const rng = mulberry32(1);
    for (let k = 0; k < 100_000; k++) {
      const a = BigInt(acakInt(rng, -1_000_000, 1_000_000)) * (k % 3 === 0 ? 10n ** 12n : 1n);
      const b = BigInt(acakInt(rng, 1, 100_000));
      const r = bagiBulat(a, b);
      expect(bagiBulat(-a, b)).toBe(-r);
      // |a|/b − 1/2 <= |r| < |a|/b + 1/2 ... exactly: 2|a| − b < 2b|r| + ... use the defining inequality
      const x = a < 0n ? -a : a;
      const q = r < 0n ? -r : r;
      expect(2n * b * q <= 2n * x + b && 2n * x + b < 2n * b * (q + 1n)).toBe(true);
    }
  });
  it("b <= 0 is refused", () => {
    expect(() => bagiBulat(1n, 0n)).toThrow(RangeError);
    expect(() => bagiBulat(1n, -3n)).toThrow(RangeError);
  });
  it("NaN, Infinity or any non-bigint is refused (TS side of the bagi_bulat NaN/Infinity finding)", () => {
    for (const [a, b] of [[Number.NaN, 5n], [5n, Number.NaN], [Number.POSITIVE_INFINITY, 5n], [5n, Number.POSITIVE_INFINITY], [null, 5n], [5n, undefined], [1.5, 2n]]) {
      expect(() => bagiBulat(a as bigint, b as bigint)).toThrow(TypeError);
    }
  });
});

describe("quantities as exact thousandths (3.6)", () => {
  it.each([
    ["0.001", 1n],
    ["1.005", 1005n],
    ["99999999999.999", 99_999_999_999_999n],
    ["2", 2000n],
    ["0.03423", undefined],
  ])("%s", (teks, harap) => {
    if (harap === undefined) expect(kodeGalat(() => qtyMilli(teks))).toBe("QTY_TIDAK_VALID");
    else expect(qtyMilli(teks)).toBe(harap);
  });
  it.each(["1.0005", "1e3", " 1", "1 ", "0", "0.000", "-1", "1.", ".5", "", "123456789012", "1,5", "0x10"])("refused: %j", (teks) => {
    expect(kodeGalat(() => qtyMilli(teks))).toBe("QTY_TIDAK_VALID");
  });
  it("a number is refused (never parsed through Number)", () => {
    expect(kodeGalat(() => qtyMilli(1))).toBe("QTY_TIDAK_VALID");
  });
  it("teksMilli formats numeric(14,3)", () => {
    expect(teksMilli(2000n)).toBe("2.000");
    expect(teksMilli(1n)).toBe("0.001");
    expect(teksMilli(99_999_999_999_999n)).toBe("99999999999.999");
  });
});

describe("the 9e12 cap (3.6): refused before any product", () => {
  const p = pajakDasar("urutan_coretax");
  it("pecahPpn: ±9e12 accepted, beyond refused, non-integers refused", () => {
    const s = pecahPpn(9_000_000_000_000, p);
    expect(s.harga_jual + s.ppn + s.pembulatan).toBe(9_000_000_000_000);
    expect(pecahPpn(-9_000_000_000_000, p).harga_jual).toBe(-s.harga_jual);
    expect(kodeGalat(() => pecahPpn(9_000_000_000_001, p))).toBe("TOTAL_TIDAK_VALID");
    expect(kodeGalat(() => pecahPpn(-9_000_000_000_001, p))).toBe("TOTAL_TIDAK_VALID");
    expect(kodeGalat(() => pecahPpn(1.5, p))).toBe("TOTAL_TIDAK_VALID");
    expect(kodeGalat(() => pecahPpn(Number.MAX_SAFE_INTEGER + 2, p))).toBe("TOTAL_TIDAK_VALID");
  });
  it("hitungNota: price above 9e12, a line above 9e12, a subtotal above 9e12", () => {
    const pajak = pajakNota("urutan_coretax");
    const nota = (baris: { qty: string; harga_satuan: number }[], diskon = 0, ongkir = 0) =>
      kodeGalat(() => hitungNota({ pajak, jenis_nota: "eceran", baris, diskon, ongkir }));
    expect(nota([{ qty: "1", harga_satuan: 9_000_000_000_001 }])).toBe("HARGA_TIDAK_VALID");
    expect(nota([{ qty: "1", harga_satuan: 9_000_000_000_000 }])).toBeUndefined();
    expect(nota([{ qty: "2", harga_satuan: 9_000_000_000_000 }])).toBe("TOTAL_TIDAK_VALID");
    expect(nota([{ qty: "99999999999.999", harga_satuan: 9_000_000_000_000 }])).toBe("TOTAL_TIDAK_VALID");
    expect(nota([{ qty: "1", harga_satuan: 5_000_000_000_000 }, { qty: "1", harga_satuan: 5_000_000_000_000 }])).toBe("TOTAL_TIDAK_VALID");
    expect(nota([{ qty: "1", harga_satuan: 9_000_000_000_000 }], 0, 1)).toBe("TOTAL_TIDAK_VALID");
    expect(nota([{ qty: "1", harga_satuan: 1 }], 9_000_000_000_001)).toBe("DISKON_TIDAK_VALID");
    expect(nota([{ qty: "1", harga_satuan: 1 }], 0, 9_000_000_000_001)).toBe("ONGKIR_TIDAK_VALID");
  });
  it("MAKS_UANG is 9e12 and products of two capped factors stay exact in bigint", () => {
    expect(MAKS_UANG).toBe(9_000_000_000_000n);
    expect(MAKS_UANG * MAKS_UANG).toBe(81_000_000_000_000_000_000_000_000n);
  });
});

describe("bagiProporsional (3.6) properties", () => {
  it("fixture 4 and small cases: floor, leftover to the largest weight, ties to the lowest index", () => {
    expect(bagiProporsional(4_921_500, ["3.57200", "3.42300"])).toEqual([2_513_167, 2_408_333]);
    expect(bagiProporsional(10, ["1", "1", "1"])).toEqual([4, 3, 3]);
    expect(bagiProporsional(2, ["1", "1", "1"])).toEqual([2, 0, 0]);
    expect(bagiProporsional(100, ["0", "0.00001"])).toEqual([0, 100]);
    expect(bagiProporsional(0, ["0", "0"])).toEqual([0, 0]);
    expect(bagiProporsional(0, ["5", "3"])).toEqual([0, 0]);
    expect(bagiProporsional(9_000_000_000_000, ["1", "2"])).toEqual([3_000_000_000_000, 6_000_000_000_000]);
    expect(bagiProporsional(7, ["1", "2", "2"])).toEqual([1, 4, 2]); // floor 1.4, 2.8, 2.8 -> 1, 2, 2; leftover 2 to index 1
  });
  it("refusals: empty, negative, more than 8 decimals, all zero with an amount, amount < 0 or > 9e12", () => {
    expect(kodeGalat(() => bagiProporsional(1, []))).toBe("MUATAN_TIDAK_VALID");
    expect(kodeGalat(() => bagiProporsional(1, ["-1"]))).toBe("MUATAN_TIDAK_VALID");
    expect(kodeGalat(() => bagiProporsional(1, ["0.000000001"]))).toBe("MUATAN_TIDAK_VALID");
    expect(kodeGalat(() => bagiProporsional(1, ["0", "0"]))).toBe("MUATAN_TIDAK_VALID");
    expect(kodeGalat(() => bagiProporsional(-1, ["1"]))).toBe("MUATAN_TIDAK_VALID");
    expect(kodeGalat(() => bagiProporsional(9_000_000_000_001, ["1"]))).toBe("MUATAN_TIDAK_VALID");
    expect(kodeGalat(() => bagiProporsional(1, ["1e3"]))).toBe("MUATAN_TIDAK_VALID");
    expect(kodeGalat(() => bagiProporsional(1, ["0.00000000100"]))).toBe("MUATAN_TIDAK_VALID"); // a 9th real decimal
    for (const w of [".5", "1.", " 1", "+1", "-0"]) expect(kodeGalat(() => bagiProporsional(1, [w]))).toBe("MUATAN_TIDAK_VALID"); // outside the text contract
  });
  it("trailing zeros past the 8th decimal are accepted, as SQL reads the value (review finding)", () => {
    expect(bagiProporsional(3, ["1.000000"])).toEqual([3]);
    expect(bagiProporsional(4_921_500, ["3.57200000", "3.42300000"])).toEqual([2_513_167, 2_408_333]);
    expect(bagiProporsional(7, ["0.00001000", "2"])).toEqual(bagiProporsional(7, ["0.00001", "2"]));
    expect(bagiProporsional(7, ["0.0000000100", "2"])).toEqual(bagiProporsional(7, ["0.00000001", "2"]));
  });
  it("8 decimals (fractional qty × volume, rev 3.4): 0.549195 and 0.00000001 split exactly", () => {
    expect(bagiProporsional(1000, ["0.549195", "0.03423"])).toEqual([942, 58]);
    expect(bagiProporsional(3, ["0.00000001", "0.00000002"])).toEqual([1, 2]);
  });
  it("20,000 seeded splits: Σ exact; each share within 1 of the exact proportion; the leftover line within n", () => {
    const rng = mulberry32(20261209);
    let gagal = 0;
    for (let k = 0; k < 20_000; k++) {
      const bobot = bobotAcak(rng);
      const jumlah = rng() < 0.1 ? acakInt(rng, 0, 10) : acakInt(rng, 0, 9_000_000_000_000);
      const hasil = bagiProporsional(jumlah, bobot);
      const w = bobot.map((b) => {
        const [u, p = ""] = b.split(".");
        return BigInt(u!) * 100_000_000n + BigInt(p.padEnd(8, "0") || "0");
      });
      const total = w.reduce((a, b) => a + b, 0n);
      let iMaks = 0;
      w.forEach((x, i) => { if (x > w[iMaks]!) iMaks = i; });
      if (BigInt(hasil.reduce((a, b) => a + b, 0)) !== BigInt(jumlah)) gagal++;
      const n = BigInt(w.length);
      hasil.forEach((h, i) => {
        // exact share e = jumlah·w/total; check |h − e| < 1 (or < n for the leftover line), in integers
        const d = BigInt(h) * total - BigInt(jumlah) * w[i]!;
        const batas = (i === iMaks ? n : 1n) * total;
        if (!(d > -batas && d < batas)) gagal++;
        if (h < 0) gagal++;
      });
    }
    expect(gagal).toBe(0);
  });
});

describe("lint: no floating point in packages/hitung/src (3.6)", () => {
  const berkas = fs.readdirSync(SRC).filter((n) => n.endsWith(".ts")).map((n) => path.join(SRC, n));
  it("no Math.*, parseFloat, parseInt, toFixed or Number.parseFloat anywhere in src", () => {
    for (const f of berkas) {
      const teks = fs.readFileSync(f, "utf8").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
      expect(teks, f).not.toMatch(/\bMath\s*\.|\bparseFloat\b|\bparseInt\b|\.toFixed\b|\.toPrecision\b/);
    }
  });
  it("every division and remainder in src has bigint operands (TypeScript type check)", () => {
    const program = ts.createProgram(berkas, {
      target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext,
      allowImportingTsExtensions: true, noEmit: true, strict: true, types: [],
    });
    const checker = program.getTypeChecker();
    const pelanggaran: string[] = [];
    let diperiksa = 0;
    const operator = new Set([ts.SyntaxKind.SlashToken, ts.SyntaxKind.SlashEqualsToken, ts.SyntaxKind.PercentToken, ts.SyntaxKind.PercentEqualsToken]);
    for (const sf of program.getSourceFiles()) {
      if (!berkas.includes(path.normalize(sf.fileName))) continue;
      const kunjungi = (node: ts.Node): void => {
        if (ts.isBinaryExpression(node) && operator.has(node.operatorToken.kind)) {
          diperiksa++;
          for (const sisi of [node.left, node.right]) {
            const t = checker.getTypeAtLocation(sisi);
            if (!(t.flags & ts.TypeFlags.BigIntLike)) {
              const { line } = sf.getLineAndCharacterOfPosition(node.getStart());
              pelanggaran.push(`${path.basename(sf.fileName)}:${line + 1}: ${node.getText()}`);
            }
          }
        }
        ts.forEachChild(node, kunjungi);
      };
      kunjungi(sf);
    }
    expect(diperiksa).toBeGreaterThanOrEqual(8); // the scan really saw the divisions of bagi.ts, pembelian.ts
    expect(pelanggaran).toEqual([]);
  });
});
