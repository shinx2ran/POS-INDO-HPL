// The grouping of the commission payments report (data/bayar-komisi-laporan.ts) and the two totals of the balances. Every name and number is invented.
import { describe, expect, it } from "vitest";
import { bayarSah, kelompokBayar, ringkasBayar, ringkasSaldo } from "../src/data/bayar-komisi-laporan.ts";
import type { BarisBayarKomisi, BarisSaldoKomisi } from "../src/data/jenis-laporan.ts";

const A = "a0000000-0000-4000-8000-000000000001";
const B = "a0000000-0000-4000-8000-000000000002";
let n = 0;
function bayar(tanggal: string, bruto: bigint, o: Partial<BarisBayarKomisi> = {}): BarisBayarKomisi {
  n += 1;
  const pph21 = bruto / 40n;   // 2,5 %
  return {
    tokoId: "t", bayarKomisiId: `p${n}`, tanggal, dibuatPada: `${tanggal}T03:00:00Z`, penerimaId: A, penerimaNama: "Pak Andi Contoh", jenisIdentitas: "nik", nomorIdentitas: "3201010101010001",
    bruto, dasarPersen: 50, tarifBp: 500, kodeObjek: null, pph21, neto: bruto - pph21, tempat: "rekening", sesiKasId: null, notaId: null, notaNomor: null, status: "dibayar",
    dibatalkanPada: null, alasanBatal: null, dibatalkanOleh: null, catatan: null, dibuatOleh: "u", dibuatOlehNama: "Pemilik Contoh",
    notaStatus: null, orangBadan: "orang_pribadi", dibatalkanOlehNama: null, ...o,
  };
}
const saldo = (nama: string, s: bigint): BarisSaldoKomisi => ({ tokoId: "t", penerimaId: nama, nama, terimaKomisi: true, identitasLengkap: true, akrual: 0n, dibayar: 0n, pph21: 0n, saldo: s, terakhirBayarPada: null, terakhirBayarBruto: null });

describe("the payments that count", () => {
  const baris = [bayar("2027-02-02", 100_000n), bayar("2027-02-03", 40_000n, { status: "dibatalkan", alasanBatal: "Salah" }), bayar("2027-02-10", 20_000n, { penerimaId: B, penerimaNama: "CV Contoh" })];
  it("a cancelled payment is in no total", () => {
    expect(bayarSah(baris)).toHaveLength(2);
    expect(ringkasBayar(baris)).toEqual({ bruto: 120_000n, pph21: 3_000n, neto: 117_000n });
    expect(ringkasBayar([])).toEqual({ bruto: 0n, pph21: 0n, neto: 0n });
  });
  it("the period views leave it out: a day with only a cancelled payment has no row", () => {
    expect(kelompokBayar(baris, "hari", "tanpa").map((r) => [r.kunciPeriode, r.jumlahBayar, r.bruto])).toEqual([["2027-02-02", 1, 100_000n], ["2027-02-10", 1, 20_000n]]);
    expect(kelompokBayar(baris, "bulan", "tanpa")).toEqual([{ kunciPeriode: "2027-02", periode: "Februari 2027", tukang: null, jumlahBayar: 2, bruto: 120_000n, pph21: 3_000n, neto: 117_000n }]);
    expect(kelompokBayar(baris, "rincian", "tanpa")).toEqual([]);
  });
  it("per tukang: one row per period and tukang, in time order and then by name", () => {
    expect(kelompokBayar(baris, "tahun", "tukang").map((r) => [r.periode, r.tukang, r.bruto])).toEqual([["2027", "CV Contoh", 20_000n], ["2027", "Pak Andi Contoh", 100_000n]]);
  });
  it("the week runs Monday to Sunday across a year end", () => {
    const r = kelompokBayar([bayar("2026-12-31", 10_000n), bayar("2027-01-03", 10_000n), bayar("2027-01-04", 10_000n)], "minggu", "tanpa");
    expect(r.map((x) => [x.periode, x.jumlahBayar])).toEqual([["28/12 – 03/01/2027", 2], ["04/01 – 10/01/2027", 1]]);
  });
});

describe("the totals of the balances", () => {
  it("the positive balances and the over-payments (as a positive amount) apart; a zero balance is neither", () => {
    expect(ringkasSaldo([saldo("a", 200_000n), saldo("b", -50_000n), saldo("c", 0n), saldo("d", 10_000n), saldo("e", -5_000n)])).toEqual({ saldo: 210_000n, lebihBayar: 55_000n });
    expect(ringkasSaldo([])).toEqual({ saldo: 0n, lebihBayar: 0n });
  });
});
