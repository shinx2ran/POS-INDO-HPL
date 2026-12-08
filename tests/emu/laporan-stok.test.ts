// Laporan stok through the emulator (spec 8.1, 8.4, 10.4; phase R1 of docs/PLAN.md): the four reads of baca.gql
// (LaporanStok, StokAkhirBulan: class laporan; LaporanStokNilai, StokAkhirBulanNilai: class pemilik) on both stores:
// who reads (the owner everywhere; every CV member the laporan reads while laporan_pemilik_saja is off) and who is
// refused (a stranger BUKAN_ANGGOTA, a CV cashier on TOKO2 BUKAN_ANGGOTA, a non-owner the ...Nilai reads
// PERAN_TIDAK_BOLEH, and a non-owner the laporan reads once the store's laporan_pemilik_saja is on). The answers
// against the database (stock and value of the seeded item) and the optional filters (left out: every row).
// posdb keeps its rows between runs: laporan_pemilik_saja of the CV is put back off at the end.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BRG, CV, KASIR, KONSULTAN, LUAR, PEMILIK, SENIOR, TOKO2 } from "../../db/tests/isi-uji.ts";
import { isiStok } from "../../db/tests/jual-bantu.ts";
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

/** An action through route A (AksiLangsung); the answer envelope. The payload is checked by its zod schema first. */
const langsung = (p: Perangkat, aksi: string, muatan: unknown, toko = CV) => {
  expect(MUATAN[aksi as keyof typeof MUATAN]?.safeParse(muatan).success, `zod ${aksi}`).toBe(true);
  return mutasi<{ hasil: { jawaban: J } }>(p.dc, "AksiLangsung", { aksi, toko, kunci: randomUUID(), muatan }).then((d) => d.hasil.jawaban);
};
const setelLaporan = (nyala: boolean) => langsung(pemilik, "simpan_toko", { versi: 1, laporan_pemilik_saja: nyala });
const id = (x: string) => normalUuid(x);

const BACA: [string, string, (toko: string) => J][] = [
  ["LaporanStok", "vLaporanStoks", (toko) => ({ toko, batas: 5000, lewati: 0 })],
  ["StokAkhirBulan", "vStokAkhirBulans", (toko) => ({ toko, dari: "2026-11-01", sampai: "2027-12-31", batas: 5000, lewati: 0 })],
  ["LaporanStokNilai", "vLaporanStokNilais", (toko) => ({ toko, batas: 5000, lewati: 0 })],
  ["StokAkhirBulanNilai", "vStokAkhirBulanNilais", (toko) => ({ toko, dari: "2026-11-01", sampai: "2027-12-31", batas: 5000, lewati: 0 })],
];
const LAPORAN = BACA.slice(0, 2);
const NILAI = BACA.slice(2);

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [pemilik, senior, kasir, konsultan, luar] = await Promise.all([masuk(PEMILIK), masuk(SENIOR), masuk(KASIR), masuk(KONSULTAN), masuk(LUAR)]);
  // the CV has started: its opening stock, once on posdb (as pembelian.test.ts)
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

describe("the answers", () => {
  it("LaporanStok and LaporanStokNilai give the item's stock and ledger value as the database sums them", async () => {
    const r = await k.query(`SELECT coalesce(sum(qty), 0)::numeric(14,3)::text AS stok,
        (coalesce(sum(nilai), 0) + coalesce((SELECT sum(nilai_stok) FROM penyelesaian_stok WHERE barang_id = $1), 0))::bigint AS nilai
      FROM mutasi_stok WHERE barang_id = $1`, [BRG.trip]);
    const s = (await kueri<J>(kasir.dc, "LaporanStok", { toko: CV, batas: 5000, lewati: 0 })).vLaporanStoks as J[];
    const x = s.find((y) => id(y.barangId) === BRG.trip)!;
    expect(x).toMatchObject({ kode: "UJI-TRP9", stok: r.rows[0].stok, aktif: true });
    expect(Object.keys(x).some((kunci) => /^(nilai|biaya)/.test(kunci))).toBe(false);
    const n = (await kueri<J>(pemilik.dc, "LaporanStokNilai", { toko: CV, batas: 5000, lewati: 0 })).vLaporanStokNilais as J[];
    const y = n.find((z) => id(z.barangId) === BRG.trip)!;
    expect([y.stok, Number(y.nilaiStok)]).toEqual([r.rows[0].stok, Number(r.rows[0].nilai)]);
    expect(Number(y.nilaiStok)).toBe(Number(y.nilaiLapisan) - Number(y.nilaiTerbukaSementara));
    // no TOKO2 item under the CV
    expect(s.some((z) => id(z.barangId) === BRG.cat)).toBe(false);
  });

  it("an optional filter left out reads every row; given, it narrows the rows", async () => {
    const semua = (await kueri<J>(kasir.dc, "LaporanStok", { toko: CV, batas: 5000, lewati: 0 })).vLaporanStoks as J[];
    const n = Number((await k.query("SELECT count(*)::int AS n FROM barang WHERE toko_id = $1", [CV])).rows[0].n);
    expect(semua.length).toBe(n);
    const triplek = (await kueri<J>(kasir.dc, "LaporanStok", { toko: CV, kategori: "Triplek", batas: 5000, lewati: 0 })).vLaporanStoks as J[];
    expect(triplek.length).toBeGreaterThan(0);
    expect(triplek.every((x) => x.kategori === "Triplek")).toBe(true);
    expect(triplek.length).toBeLessThan(semua.length);
    const minus = (await kueri<J>(kasir.dc, "LaporanStok", { toko: CV, adaStokMinus: true, batas: 5000, lewati: 0 })).vLaporanStoks as J[];
    expect(minus.every((x) => x.adaStokMinus === true)).toBe(true);
  });

  it("StokAkhirBulan: one row per item and month end in the range; the Nilai twin carries nilaiAkhir", async () => {
    const v = { toko: CV, dari: "2026-01-01", sampai: "2035-12-31", batas: 5000, lewati: 0 };
    const r = (await kueri<J>(kasir.dc, "StokAkhirBulan", v)).vStokAkhirBulans as J[];
    const trip = r.filter((x) => id(x.barangId) === BRG.trip);
    // the months the view owes this item: from its first movement to the later of the current WIB month and the
    // store's newest stock row (decision 255). Read from the ledger, so the test holds on a database of any age
    // (a fresh one on GitHub has no earlier month; a long-lived local one has several).
    const harap = (await k.query(`SELECT to_char(g + interval '1 month' - interval '1 day', 'YYYY-MM-DD') AS akhir
        FROM generate_series(
          (SELECT date_trunc('month', min(tanggal)::timestamp) FROM mutasi_stok WHERE barang_id = $2),
          greatest(date_trunc('month', tanggal_wib(now())::timestamp),
            (SELECT date_trunc('month', max(t)::timestamp) FROM (SELECT max(tanggal) AS t FROM mutasi_stok WHERE toko_id = $1
               UNION ALL SELECT max(tanggal) FROM penyelesaian_stok WHERE toko_id = $1) x)),
          interval '1 month') g ORDER BY 1`, [CV, BRG.trip])).rows.map((x) => x.akhir as string);
    expect(harap.length).toBeGreaterThan(0);
    expect(trip.map((x) => x.akhirBulan)).toEqual(harap);
    const n = (await kueri<J>(pemilik.dc, "StokAkhirBulanNilai", v)).vStokAkhirBulanNilais as J[];
    expect(n.length).toBe(r.length);
    expect(n.every((x) => x.nilaiAkhir !== undefined)).toBe(true);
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

  it.each(NILAI)("%s (pemilik): a kasir, a kasir_senior and a konsultan are PERAN_TIDAK_BOLEH", async (nama, _d, v) => {
    for (const p of [kasir, senior, konsultan]) expect((await galat(kueri(p.dc, nama, v(CV)))).message).toContain("PERAN_TIDAK_BOLEH");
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
