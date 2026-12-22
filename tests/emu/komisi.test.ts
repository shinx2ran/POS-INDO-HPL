// Projects and commissions through the emulator (spec 8.1, 8.3; [rev 3.52] decision 385, [rev 3.53] decisions 389-396):
// who reads the till's reads DaftarProyek and PajakKasir (class jual: every member but an admin) and the owner's reads
// KomisiNota, BayarKomisi and SaldoKomisi (class pemilik), on both stores; a stranger and a CV cashier on TOKO2 are
// BUKAN_ANGGOTA. PajakKasir read back against the database. Nothing is written.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CV, KASIR, KONSULTAN, LUAR, PEMILIK, SENIOR, TOKO2 } from "../../db/tests/isi-uji.ts";
import { type Perangkat, galat, klienPosdb, kueri, masuk, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
let pemilik: Perangkat;
let senior: Perangkat;
let kasir: Perangkat;
let konsultan: Perangkat;
let admin: Perangkat;
let luar: Perangkat;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

const RENTANG = (toko: string) => ({ toko, dari: "2026-11-01", sampai: "2099-12-31", batas: 100, lewati: 0 });
const JUAL: [string, string, (toko: string) => J][] = [
  ["DaftarProyek", "vProyeks", (toko) => ({ toko, cari: "", batas: 100, lewati: 0 })],
  ["PajakKasir", "vPajakKasirs", (toko) => ({ toko })],
];
const PEMILIK_SAJA: [string, string, (toko: string) => J][] = [
  ["KomisiNota", "vKomisiNotas", RENTANG],
  ["BayarKomisi", "vBayarKomisis", RENTANG],
  ["SaldoKomisi", "vSaldoKomisis", (toko) => ({ toko, batas: 100, lewati: 0 })],
];

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [pemilik, senior, kasir, konsultan, admin, luar] = await Promise.all([masuk(PEMILIK), masuk(SENIOR), masuk(KASIR), masuk(KONSULTAN),
    masuk(ADMIN), masuk(LUAR)]);
}, 60_000);
afterAll(async () => {
  await Promise.all([pemilik, senior, kasir, konsultan, admin, luar].map((p) => p?.tutup()));
  await k?.end();
});

describe("class jual: DaftarProyek and PajakKasir", () => {
  it.each(JUAL)("%s: the owner on both stores, the kasir and the kasir_senior on the CV; admin and konsultan PERAN_TIDAK_BOLEH", async (nama, daftar, v) => {
    for (const toko of [CV, TOKO2]) {
      expect(Array.isArray((await kueri<J>(pemilik.dc, nama, v(toko)))[daftar]), `${nama} ${toko}`).toBe(true);
      expect((await galat(kueri(luar.dc, nama, v(toko)))).message).toContain("BUKAN_ANGGOTA");
    }
    for (const p of [kasir, senior]) expect(Array.isArray((await kueri<J>(p.dc, nama, v(CV)))[daftar])).toBe(true);
    expect((await galat(kueri(kasir.dc, nama, v(TOKO2)))).message).toContain("BUKAN_ANGGOTA");
    expect((await galat(kueri(admin.dc, nama, v(CV)))).message).toContain("PERAN_TIDAK_BOLEH");
  });

  it("PajakKasir: a kasir reads every tax settings row of the CV in order, with only the till's columns", async () => {
    const r = (await kueri<J>(kasir.dc, "PajakKasir", { toko: CV })).vPajakKasirs as J[];
    const db = await k.query(`SELECT berlaku_mulai::text AS b, komisi_tarif_bp AS t, komisi_dasar_persen AS d, pkp FROM pengaturan_pajak
      WHERE toko_id = $1 ORDER BY berlaku_mulai, dibuat_pada`, [CV]);
    expect(r.map((x) => [x.berlakuMulai, x.komisiTarifBp, x.komisiDasarPersen, x.pkp])).toEqual(db.rows.map((x) => [x.b, x.t, x.d, x.pkp]));
    expect(Object.keys(r[0]!).sort()).toEqual(["aturanPembulatan", "berlakuMulai", "dibuatPada", "dppPembilang", "dppPenyebut",
      "komisiDasarPersen", "komisiSelisihPenuh", "komisiTarifBp", "pkp", "tarifPpnBp"]);
  });
});

describe("class pemilik: KomisiNota, BayarKomisi and SaldoKomisi", () => {
  it.each(PEMILIK_SAJA)("%s: the owner on both stores; kasir, kasir_senior, konsultan and admin PERAN_TIDAK_BOLEH; strangers BUKAN_ANGGOTA", async (nama, daftar, v) => {
    for (const toko of [CV, TOKO2]) {
      expect(Array.isArray((await kueri<J>(pemilik.dc, nama, v(toko)))[daftar]), `${nama} ${toko}`).toBe(true);
      expect((await galat(kueri(luar.dc, nama, v(toko)))).message).toContain("BUKAN_ANGGOTA");
    }
    for (const p of [kasir, senior, konsultan, admin]) {
      expect((await galat(kueri(p.dc, nama, v(CV)))).message, nama).toContain("PERAN_TIDAK_BOLEH");
    }
    expect((await galat(kueri(kasir.dc, nama, v(TOKO2)))).message).toContain("BUKAN_ANGGOTA");
  });

  it("the optional filters narrow the owner's reads (an unknown recipient: no rows)", async () => {
    const asing = randomUUID();
    expect((await kueri<J>(pemilik.dc, "BayarKomisi", { ...RENTANG(CV), penerima: asing, status: "dibayar" })).vBayarKomisis).toEqual([]);
    expect((await kueri<J>(pemilik.dc, "SaldoKomisi", { toko: CV, penerima: asing, batas: 100, lewati: 0 })).vSaldoKomisis).toEqual([]);
  });
});
