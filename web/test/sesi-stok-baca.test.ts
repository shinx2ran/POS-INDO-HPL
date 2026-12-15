// The reads behind "Sesi kas" and "Kartu stok" (decisions 296 and 297): the mapping of the answers (money as strings or numbers,
// quantity as whole thousandths, no floats) and the pure figures the two screens show. Every name and number is invented.
import { describe, expect, it } from "vitest";
import { keKartuStok, labelJenisStok, milliKeTeks, qtyKeMilli, saldoMundur } from "../src/data/kartu-stok.ts";
import type { MutasiSesiKasBaris, SesiKasTutup } from "../src/data/jenis.ts";
import { jumlahSesi, keMutasiSesiKas, keSesiKasTutup, labelJenisKas, periksaSesi, selisihTampil } from "../src/data/sesi-kas.ts";
import { rupiah } from "../src/data/waktu.ts";

const SESI = "0c0f0000-0000-4000-8000-0000000000a1";

describe("keSesiKasTutup", () => {
  it("maps Int64 strings and numbers to whole rupiah, keeps the signs as stored and the nulls as null", () => {
    const s = keSesiKasTutup({
      sesiKasId: SESI, tanggal: "2026-12-03", dibukaOleh: "uid-pemilik-1", dibukaPada: "2026-12-03T01:00:00Z", modalAwal: "500000", uangSeharusnya: "575000",
      penjualanTunai: 185000, pelunasan: "0", kasMasuk: "20000", kasKeluar: "-30000", setorBank: "-100000", ditutupPada: "2026-12-03T10:00:00Z",
      ditutupOleh: "uid-pemilik-1", uangDihitung: "570000", selisih: "-5000", catatanTutup: "uang receh kurang",
    });
    expect(s).toEqual({
      sesiKasId: SESI, tanggal: "2026-12-03", dibukaOleh: "uid-pemilik-1", dibukaPada: "2026-12-03T01:00:00Z", modalAwal: 500_000, uangSeharusnya: 575_000,
      penjualanTunai: 185_000, pelunasan: 0, kasMasuk: 20_000, kasKeluar: -30_000, setorBank: -100_000, pindah: 0, ditutupPada: "2026-12-03T10:00:00Z",
      ditutupOleh: "uid-pemilik-1", uangDihitung: 570_000, selisih: -5_000, catatanTutup: "uang receh kurang", tutupOtomatis: false,
    });
    const t = keSesiKasTutup({ sesiKasId: SESI, tanggal: "2026-12-03", modalAwal: 0, uangSeharusnya: 0, penjualanTunai: 0, pelunasan: 0, kasMasuk: 0, kasKeluar: 0, setorBank: 0, selisih: 0, uangDihitung: 0 });
    expect(t).toMatchObject({ selisih: 0, uangDihitung: 0, catatanTutup: null, ditutupOleh: null, ditutupPada: null, dibukaOleh: "" });
  });
});

describe("keMutasiSesiKas", () => {
  it("takes the nota id and number from the nested nota, and null when there is none", () => {
    expect(keMutasiSesiKas({ id: "m1", jenis: "penjualan", jumlah: "185000", catatan: null, waktu: "2026-12-03T02:00:00Z", dibuatOleh: "u1", nota: { id: "n1", nomor: "INV-261203-001" } }))
      .toEqual({ id: "m1", jenis: "penjualan", jumlah: 185_000, catatan: null, waktu: "2026-12-03T02:00:00Z", dibuatOleh: "u1", notaId: "n1", notaNomor: "INV-261203-001" });
    expect(keMutasiSesiKas({ id: "m2", jenis: "kas_keluar_lain", jumlah: -30000, catatan: "lakban", waktu: "2026-12-03T03:00:00Z", dibuatOleh: "u1", nota: null }))
      .toMatchObject({ jumlah: -30_000, catatan: "lakban", notaId: null, notaNomor: null });
  });
});

describe("qtyKeMilli and milliKeTeks", () => {
  it("reads text and numbers as exact thousandths, with the sign", () => {
    expect(qtyKeMilli("2.500")).toBe(2500n);
    expect(qtyKeMilli("-0.125")).toBe(-125n);
    expect(qtyKeMilli(0.125)).toBe(125n);
    expect(qtyKeMilli(-3)).toBe(-3000n);
    expect(qtyKeMilli("12")).toBe(12_000n);
    expect(qtyKeMilli("0.1")).toBe(100n);
    expect(qtyKeMilli(null)).toBe(0n);
    // numeric(14,3) as a double: 0.1 + 0.2 style noise is cut at three decimals, never summed as floats
    expect(qtyKeMilli(100000000000.125)).toBe(100_000_000_000_125n);
  });
  it("refuses what is not a quantity, and more than three decimals", () => {
    expect(() => qtyKeMilli("abc")).toThrow();
    expect(() => qtyKeMilli("1.2345")).toThrow();
    expect(() => qtyKeMilli(Number.NaN)).toThrow();
    expect(qtyKeMilli("1.2000")).toBe(1200n);
  });
  it("writes thousandths back as a plain decimal", () => {
    expect(milliKeTeks(2500n)).toBe("2.5");
    expect(milliKeTeks(-125n)).toBe("-0.125");
    expect(milliKeTeks(0n)).toBe("0");
    expect(milliKeTeks(-3000n)).toBe("-3");
  });
});

describe("keKartuStok", () => {
  it("maps one movement: the quantity in thousandths, money as numbers, the flags and the nota", () => {
    const b = keKartuStok({
      id: "s1", tanggal: "2026-12-03", waktu: "2026-12-03T02:00:00Z", jenis: "penjualan", qty: -2.5, biayaSatuan: "140000", nilai: "-350000", terbuka: false,
      biayaSementara: true, alasan: null, returToqoo: false, dibuatOleh: "uid-kasir-1", nota: { id: "n1", nomor: "INV-261203-001" },
    });
    expect(b).toEqual({
      id: "s1", tanggal: "2026-12-03", waktu: "2026-12-03T02:00:00Z", jenis: "penjualan", qtyMilli: -2500n, biayaSatuan: 140_000, nilai: -350_000, terbuka: false,
      biayaSementara: true, alasan: null, returToqoo: false, dibuatOleh: "uid-kasir-1", notaId: "n1", notaNomor: "INV-261203-001",
    });
    expect(keKartuStok({ id: "s2", tanggal: "2026-12-03", waktu: "x", jenis: "opname", qty: "0.125", biayaSatuan: 0, nilai: 0, terbuka: true, returToqoo: true, dibuatOleh: "u" }))
      .toMatchObject({ qtyMilli: 125n, terbuka: true, returToqoo: true, notaNomor: null, alasan: null });
  });
});

describe("labels", () => {
  it("names every kind of movement in Indonesian, and a drawer kind as Kas harian does", () => {
    expect(["penjualan", "koreksi", "pembatalan", "saldo_awal", "penyesuaian", "pembelian", "balik_pembelian", "opname", "pindah_lapisan"].map(labelJenisStok)).toEqual([
      "Penjualan", "Koreksi nota", "Pembatalan nota", "Saldo awal", "Penyesuaian stok", "Pembelian", "Pembelian dibalik", "Stok opname", "Pindah lapisan",
    ]);
    expect(labelJenisStok("jenis_baru")).toBe("jenis baru");
    expect(labelJenisKas("bayar_supplier")).toBe("Bayar supplier");
    expect(labelJenisKas("kas_keluar_lain")).toBe("kas keluar lain");
  });
});

describe("saldoMundur", () => {
  const baris = (...q: bigint[]) => q.map((qtyMilli, i) => keKartuStok({ id: `s${i}`, tanggal: "2026-12-03", waktu: "x", jenis: "penjualan", qty: milliKeTeks(qtyMilli), biayaSatuan: 0, nilai: 0, terbuka: false, dibuatOleh: "u" }));
  it("works the balance back from the stock now: newest first, each older balance = the newer balance minus the newer quantity", () => {
    // stock now 10.375; newest first: adjustment -0.125, purchase +10, sale -2.5, opening +3 (balance before: 0)
    // after adjustment 10.375; after purchase 10.375 + 0.125 = 10.5; after sale 10.5 - 10 = 0.5; after opening 0.5 + 2.5 = 3
    const b = baris(-125n, 10_000n, -2_500n, 3_000n);
    const { saldo, sisa } = saldoMundur(b, 10_375n);
    expect(saldo).toEqual([10_375n, 10_500n, 500n, 3_000n]);
    expect(saldo.map(milliKeTeks)).toEqual(["10.375", "10.5", "0.5", "3"]);
    // the balance before the oldest row is 3 - 3 = 0: the history is complete and agrees with the stock
    expect(sisa).toBe(0n);
  });
  it("returns the balance before the oldest loaded row: not 0 when the stock and the rows were read at different moments", () => {
    // a sale of 1 landed between the two reads: it is in the rows (-1 first) but not in the stock 10,375 that was read before it
    const b = baris(-1_000n, -125n, -2_500n, 10_000n, 3_000n);
    expect(saldoMundur(b, 10_375n).sisa).toBe(1_000n);
    // stock read after the sale: 9,375
    expect(saldoMundur(b, 9_375n).sisa).toBe(0n);
    expect(saldoMundur(b, 9_375n).saldo.map(milliKeTeks)).toEqual(["9.375", "10.375", "10.5", "13", "3"]);
  });
  it("keeps the exact thousandths where floats would drift", () => {
    const b = baris(...Array.from({ length: 10 }, () => -100n));
    expect(saldoMundur(b, 0n).saldo.at(-1)).toBe(900n);   // 0.9, not 0.8999999999999999
  });
  it("gives nothing for no rows, and the whole stock as the balance before", () => { expect(saldoMundur([], 5n)).toEqual({ saldo: [], sisa: 5n }); });
});

describe("sesi kas figures", () => {
  const s = (selisih: number | null): SesiKasTutup => ({
    sesiKasId: String(selisih), tanggal: "2026-12-03", dibukaOleh: "", dibukaPada: "", modalAwal: 0, uangSeharusnya: 0, penjualanTunai: 0, pelunasan: 0, kasMasuk: 0,
    kasKeluar: 0, setorBank: 0, pindah: 0, ditutupPada: "", ditutupOleh: "", uangDihitung: 0, selisih, catatanTutup: null, tutupOtomatis: false,
  });
  it("words a difference: zero plain, a shortage and a surplus each with its word", () => {
    expect(selisihTampil(0, rupiah)).toEqual({ jenis: "pas", teks: "Rp 0" });
    expect(selisihTampil(-5000, rupiah)).toEqual({ jenis: "kurang", teks: "Kurang Rp 5.000" });
    expect(selisihTampil(2000, rupiah)).toEqual({ jenis: "lebih", teks: "Lebih Rp 2.000" });
    expect(selisihTampil(null, rupiah)).toEqual({ jenis: "tidak_ada", teks: "-" });
  });
  it("adds shortages and surpluses apart, never netted: -5.000, +2.000, 0, -1.000, +500 -> 5 sessions, shortage 6.000, surplus 2.500", () => {
    expect(jumlahSesi([s(-5000), s(2000), s(0), s(-1000), s(500)])).toEqual({ sesi: 5, kurang: 6000, lebih: 2500 });
    expect(jumlahSesi([])).toEqual({ sesi: 0, kurang: 0, lebih: 0 });
  });
  it("checks float + rows against the stored expected amount", () => {
    const m = (jumlah: number): MutasiSesiKasBaris => ({ id: String(jumlah), jenis: "x", jumlah, catatan: null, waktu: "", dibuatOleh: "", notaId: null, notaNomor: null });
    // 500.000 + 185.000 + 20.000 - 30.000 - 100.000 = 575.000
    expect(periksaSesi(500_000, 575_000, [m(185_000), m(20_000), m(-30_000), m(-100_000)])).toEqual({ dihitung: 575_000, cocok: true, beda: 0 });
    expect(periksaSesi(500_000, 575_000, [m(185_000), m(20_000), m(-30_000)])).toEqual({ dihitung: 675_000, cocok: false, beda: 100_000 });
  });
});
