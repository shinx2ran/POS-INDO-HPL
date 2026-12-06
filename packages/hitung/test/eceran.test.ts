// Eceran on the total (spec 3.3 steps 3–6, 10.1 eceran.test.ts).
import { describe, expect, it } from "vitest";
import { GalatHitung, hitungNota, pecahPadaTotal, pecahPpn, pecahPpnBig, periksaPajak } from "../src/index.ts";
import { acakInt, mulberry32, pajakDasar, pajakNota } from "./acak.ts";

function kodeGalat(f: () => unknown): string | undefined {
  try {
    f();
  } catch (e) {
    if (e instanceof GalatHitung) return e.kode;
    throw e;
  }
  return undefined;
}

const nLembar = (n: number, harga: number) => Array.from({ length: n }, () => ({ qty: "1", harga_satuan: harga }));

describe("Eceran on the total", () => {
  it("one line of Rp 5,000 (Coretax order) saves with P = −1 and no refusal", () => {
    const h = hitungNota({ pajak: pajakNota("urutan_coretax"), jenis_nota: "eceran", baris: nLembar(1, 5000), diskon: 0, ongkir: 0 });
    expect(h.baris[0]).toMatchObject({ harga_jual: 4505, dpp_nilai_lain: 4130, ppn: 496, pembulatan: -1 });
    expect(h.pembulatan).toBe(-1);
  });

  it("7 lines of Rp 16, brief order -> PECAHAN_NEGATIF", () => {
    expect(kodeGalat(() => hitungNota({ pajak: pajakNota("urutan_brief"), jenis_nota: "eceran", baris: nLembar(7, 16), diskon: 0, ongkir: 0 }))).toBe("PECAHAN_NEGATIF");
  });

  it("40 lines of Rp 16, Coretax order -> PECAHAN_NEGATIF (the refusal names line 1)", () => {
    let galat: GalatHitung | undefined;
    try {
      hitungNota({ pajak: pajakNota("urutan_coretax"), jenis_nota: "eceran", baris: nLembar(40, 16), diskon: 0, ongkir: 0 });
    } catch (e) {
      galat = e as GalatHitung;
    }
    expect(galat?.kode).toBe("PECAHAN_NEGATIF");
    expect(galat?.rincian).toMatchObject({ no_baris: 1, ppn: -15 });
  });

  it("the same small lines per line (Faktur pajak, per_baris) never refuse", () => {
    const h = hitungNota({ pajak: pajakNota("urutan_coretax"), jenis_nota: "faktur_pajak", baris: nLembar(40, 16), diskon: 0, ongkir: 0 });
    expect(h.total).toBe(640);
  });

  it("the ongkir line counts as a line: it is the largest line and takes the differences", () => {
    const pajak = pajakNota("urutan_brief");
    const h = hitungNota({ pajak, jenis_nota: "eceran", baris: nLembar(6, 5000), diskon: 0, ongkir: 200_000 });
    expect(h.baris[6]).toMatchObject({ no_baris: 7, jenis_baris: "ongkir", qty: "1.000", harga_satuan: 200_000, diskon_bagian: 0, jumlah: 200_000 });
    for (let i = 0; i < 6; i++) expect(h.baris[i]!.ppn).toBe(495); // goods lines keep their own split
    expect(h.ppn).toBe(pecahPpn(230_000, pajak).ppn); // 22,793 on the total
    expect(h.ppn).toBe(22_793);
    expect(h.baris[6]!.ppn).toBe(22_793 - 6 * 495); // 19,823 = its own 19,820 + 3
  });

  it("six lines of Rp 5,000 (proposal 6 point 2, brief order): 2,970 per line against 2,973 on the total", () => {
    const pajak = pajakNota("urutan_brief");
    const perBaris = hitungNota({ pajak, jenis_nota: "faktur_pajak", baris: nLembar(6, 5000), diskon: 0, ongkir: 0 });
    const total = hitungNota({ pajak, jenis_nota: "eceran", baris: nLembar(6, 5000), diskon: 0, ongkir: 0 });
    expect(perBaris.ppn).toBe(2_970);
    expect(total.ppn).toBe(2_973);
    expect(total.baris[0]!.ppn).toBe(495 + 3); // ties: lowest no_baris takes the difference
  });

  it("200,000 seeded carts, n <= 150, largest line >= Rp 1,000: never negative; differences sum to 0; 3.3 bounds", { timeout: 300_000 }, () => {
    const rng = mulberry32(20261208);
    const urutan = [periksaPajak(pajakDasar("urutan_coretax")), periksaPajak(pajakDasar("urutan_brief"))];
    let negatif = 0;
    let gagal = 0;
    let maks = { hj: 0n, dpp: 0n, ppn: 0n };
    for (let k = 0; k < 200_000; k++) {
      const p = urutan[k % 2]!;
      const n = acakInt(rng, 1, 150);
      const kecil = rng() < 0.5;
      const jumlah = Array.from({ length: n }, () => BigInt(kecil ? acakInt(rng, 0, 999) : acakInt(rng, 0, 5_000_000)));
      const iBesar = acakInt(rng, 0, n - 1);
      if (jumlah[iBesar]! < 1000n) jumlah[iBesar] = BigInt(acakInt(rng, 1000, kecil ? 20_000 : 5_000_000));
      const pecah = (t: bigint) => pecahPpnBig(t, p);
      const per = jumlah.map(pecah);
      let hasil;
      try {
        hasil = pecahPadaTotal(jumlah, pecah);
      } catch (e) {
        if (e instanceof GalatHitung && e.kode === "PECAHAN_NEGATIF") {
          negatif++;
          continue;
        }
        throw e;
      }
      let dHj = 0n, dPpn = 0n, dPb = 0n, dDpp = 0n;
      for (let i = 0; i < n; i++) {
        const a = hasil[i]!, b = per[i]!;
        if (a.harga_jual + a.ppn + a.pembulatan !== jumlah[i]) gagal++;
        dHj += a.harga_jual - b.harga_jual;
        dPpn += a.ppn - b.ppn;
        dPb += a.pembulatan - b.pembulatan;
        dDpp += a.dpp_nilai_lain - b.dpp_nilai_lain;
      }
      if (dHj + dPpn + dPb !== 0n) gagal++;
      const abs = (x: bigint) => (x < 0n ? -x : x);
      // 3.3 step 6: |ΔHJ| <= (n+1)/2, |ΔDPP| < 0.96(n+1), |ΔPPN| < 0.62(n+1) (Coretax) or <= (n+1)/2 (brief).
      const n1 = BigInt(n + 1);
      if (!(2n * abs(dHj) <= n1)) gagal++;
      if (!(100n * abs(dDpp) < 96n * n1)) gagal++;
      if (!(p.aturan === "urutan_coretax" ? 100n * abs(dPpn) < 62n * n1 : 2n * abs(dPpn) <= n1)) gagal++;
      if (abs(dHj) > maks.hj) maks.hj = abs(dHj);
      if (abs(dDpp) > maks.dpp) maks.dpp = abs(dDpp);
      if (abs(dPpn) > maks.ppn) maks.ppn = abs(dPpn);
    }
    expect(negatif).toBe(0);
    expect(gagal).toBe(0);
    expect(maks.hj).toBeLessThanOrEqual(75n);
    expect(maks.dpp).toBeLessThanOrEqual(144n);
    expect(maks.ppn).toBeLessThanOrEqual(93n);
  });
});
