// Laporan penjualan through the emulator (spec 8.1, 8.4, 10.4; phase R2 of docs/PLAN.md): the three reads of
// baca.gql (LaporanPenjualan, PenjualanHarian: class laporan; PenjualanMargin: class pemilik) on both stores: who
// reads (the owner everywhere; every CV member the laporan reads while laporan_pemilik_saja is off) and who is refused
// (a stranger and a CV cashier on TOKO2 BUKAN_ANGGOTA, a non-owner the margin PERAN_TIDAK_BOLEH, a non-owner the
// laporan reads once the store's laporan_pemilik_saja is on); and one sale read back through each query against the
// database. posdb keeps its rows between runs: the sale is today's (a cash-out-free transfer nota with a run tag in
// its catatan) and laporan_pemilik_saja of the CV is put back off at the end.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BRG, CV, KASIR, KONSULTAN, LUAR, PEMILIK, SENIOR, SJ, TOKO2 } from "../../db/tests/isi-uji.ts";
import { isiStok, muatanNota } from "../../db/tests/jual-bantu.ts";
import { MUATAN, normalUuid } from "../../packages/kontrak/src/index.ts";
import { type Perangkat, galat, klienPosdb, kueri, masuk, mutasi, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
let pemilik: Perangkat;
let senior: Perangkat;
let kasir: Perangkat;
let konsultan: Perangkat;
let luar: Perangkat;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
let HARI = "";

const langsung = (p: Perangkat, aksi: string, muatan: unknown, toko = CV, kunci = randomUUID()) => {
  expect(MUATAN[aksi as keyof typeof MUATAN]?.safeParse(muatan).success, `zod ${aksi}`).toBe(true);
  return mutasi<{ hasil: { jawaban: J } }>(p.dc, "AksiLangsung", { aksi, toko, kunci, muatan }).then((d) => d.hasil.jawaban);
};
const setelLaporan = (nyala: boolean) => langsung(pemilik, "simpan_toko", { versi: 1, laporan_pemilik_saja: nyala });
const id = (x: string | null) => (x ? normalUuid(x) : x);

const BACA: [string, string, (toko: string) => J][] = [
  ["LaporanPenjualan", "vLaporanPenjualans", (toko) => ({ toko, dari: "2026-11-01", sampai: "2099-12-31", batas: 5000, lewati: 0 })],
  ["PenjualanHarian", "vPenjualanHarians", (toko) => ({ toko, dari: "2026-11-01", sampai: "2099-12-31", batas: 5000, lewati: 0 })],
  ["PenjualanMargin", "vPenjualanMargins", (toko) => ({ toko, dari: "2026-11-01", sampai: "2099-12-31", batas: 5000, lewati: 0 })],
];
const LAPORAN = BACA.slice(0, 2);

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [pemilik, senior, kasir, konsultan, luar] = await Promise.all([masuk(PEMILIK), masuk(SENIOR), masuk(KASIR), masuk(KONSULTAN), masuk(LUAR)]);
  HARI = (await k.query("SELECT tanggal_wib(now())::text AS t")).rows[0].t;
  if ((await k.query("SELECT 1 FROM batch_saldo_awal WHERE toko_id = $1 AND jenis = 'stok'", [CV])).rowCount === 0) {
    await isiStok(k, CV, BRG.trip, "10", 150_000);
  }
  expect((await setelLaporan(false)).ok).toBe(true);
}, 60_000);
afterAll(async () => {
  if (pemilik) await setelLaporan(false).catch(() => undefined);
  await Promise.all([pemilik, senior, kasir, konsultan, luar].map((p) => p?.tutup()));
  await k?.end();
});

describe("a sale read back", () => {
  it("a transfer nota of today: its line in LaporanPenjualan, the day's transfer in PenjualanHarian, its HPP in PenjualanMargin", async () => {
    const kunci = randomUUID();
    const baris = [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1" }];
    const coba = await langsung(kasir, "simpan_nota", muatanNota({ baris, bayar: "transfer", catatan: `Emu laporan ${kunci.slice(0, 8)}` }, 1),
      CV, kunci);
    expect(coba.kode, JSON.stringify(coba)).toBe("HARGA_BERUBAH");
    const total = coba.rincian.total as number;
    const j = await langsung(kasir, "simpan_nota", muatanNota({ baris, bayar: "transfer", catatan: `Emu laporan ${kunci.slice(0, 8)}` }, total),
      CV, kunci);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const nota = j.data.nota.id as string;
    const v = { toko: CV, dari: HARI, sampai: HARI, batas: 5000, lewati: 0 };
    const p = ((await kueri<J>(kasir.dc, "LaporanPenjualan", { ...v, metode: "transfer" })).vLaporanPenjualans as J[])
      .filter((x) => id(x.notaId) === nota);
    const bn = (await k.query("SELECT jumlah::bigint AS j, harga_jual::bigint AS h, ppn::bigint AS p FROM baris_nota WHERE nota_id = $1", [nota])).rows[0];
    expect(p.map((x) => [x.arah, x.tanggal, Number(x.jumlah), Number(x.hargaJual), Number(x.ppn), x.metode, x.qty])).toEqual([
      ["jual", HARI, Number(bn.j), Number(bn.h), Number(bn.p), "transfer", "1.000"]]);
    expect(Object.keys(p[0]!).some((a) => /^(hpp|margin|nilai|biaya)/.test(a))).toBe(false);
    const h = ((await kueri<J>(kasir.dc, "PenjualanHarian", { ...v, metode: "transfer" })).vPenjualanHarians as J[]);
    const uang = (await k.query(`SELECT coalesce(sum(CASE WHEN jenis = 'pengembalian' THEN -jumlah WHEN jenis = 'pada_nota'
      THEN jumlah ELSE 0 END), 0)::bigint AS j FROM pembayaran WHERE toko_id = $1 AND tanggal = $2 AND metode = 'transfer'`, [CV, HARI])).rows[0].j;
    expect(h.map((x) => [x.tanggal, x.metode, Number(x.jumlah), Number(x.pindahan)])).toEqual([[HARI, "transfer", Number(uang), 0]]);
    const m = ((await kueri<J>(pemilik.dc, "PenjualanMargin", { ...v, barang: BRG.trip })).vPenjualanMargins as J[])
      .filter((x) => id(x.notaId) === nota);
    const hpp = (await k.query("SELECT (-sum(nilai))::bigint AS h FROM mutasi_stok WHERE nota_id = $1", [nota])).rows[0].h;
    expect(m.map((x) => [x.arah, Number(x.hpp), Number(x.margin)])).toEqual([["jual", Number(hpp), Number(bn.h) - Number(hpp)]]);
    // an optional filter left out reads every row of the range; given, it narrows them
    const semua = (await kueri<J>(kasir.dc, "LaporanPenjualan", v)).vLaporanPenjualans as J[];
    expect(semua.length).toBeGreaterThanOrEqual(p.length);
    expect(semua.some((x) => id(x.notaId) === nota)).toBe(true);
    const lain = (await kueri<J>(kasir.dc, "LaporanPenjualan", { ...v, barang: randomUUID() })).vLaporanPenjualans as J[];
    expect(lain).toEqual([]);
  });
});

describe("8.1 classes on both stores", () => {
  it.each(BACA)("%s: the owner reads on both stores; a stranger BUKAN_ANGGOTA; a CV cashier on TOKO2 BUKAN_ANGGOTA", async (nama, daftar, v) => {
    for (const toko of [CV, TOKO2]) {
      expect(Array.isArray((await kueri<J>(pemilik.dc, nama, v(toko)))[daftar]), `${nama} ${toko}`).toBe(true);
      expect((await galat(kueri(luar.dc, nama, v(toko)))).message).toContain("BUKAN_ANGGOTA");
    }
    expect((await galat(kueri(kasir.dc, nama, v(TOKO2)))).message).toContain("BUKAN_ANGGOTA");
  });

  it.each(LAPORAN)("%s (laporan): every CV member reads while laporan_pemilik_saja is off", async (nama, daftar, v) => {
    for (const p of [kasir, senior, konsultan]) expect(Array.isArray((await kueri<J>(p.dc, nama, v(CV)))[daftar])).toBe(true);
  });

  it("PenjualanMargin (pemilik): a kasir, a kasir_senior and a konsultan are PERAN_TIDAK_BOLEH", async () => {
    for (const p of [kasir, senior, konsultan]) {
      expect((await galat(kueri(p.dc, "PenjualanMargin", BACA[2]![2](CV)))).message).toContain("PERAN_TIDAK_BOLEH");
    }
  });

  it("laporan_pemilik_saja on: the laporan reads are the owner's only; off again: the members read", async () => {
    expect((await setelLaporan(true)).ok).toBe(true);
    for (const [nama, daftar, v] of LAPORAN) {
      for (const p of [kasir, senior, konsultan]) {
        expect((await galat(kueri(p.dc, nama, v(CV)))).message, nama).toContain("PERAN_TIDAK_BOLEH");
      }
      expect(Array.isArray((await kueri<J>(pemilik.dc, nama, v(CV)))[daftar])).toBe(true);
    }
    expect((await setelLaporan(false)).ok).toBe(true);
    for (const [nama, daftar, v] of LAPORAN) expect(Array.isArray((await kueri<J>(kasir.dc, nama, v(CV)))[daftar])).toBe(true);
  });
});
