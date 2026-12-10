// [rev 3.19] (decision 289) BiayaTerakhirBarang through the emulator (spec 8.1 class pemilik, 8.2): the owner reads each
// item's latest layer cost on both stores, as the database's _biaya_terakhir gives it, and only the store's own items; a
// stranger and a CV cashier on TOKO2 are BUKAN_ANGGOTA; a kasir, a kasir_senior and a konsultan are PERAN_TIDAK_BOLEH.
// The catalogue reads carry merek. The arithmetic (newest layer, freight, reversed purchases) is db/tests/merek-biaya.test.ts.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BRG, CV, KASIR, KONSULTAN, LUAR, PEMILIK, SENIOR, TOKO2 } from "../../db/tests/isi-uji.ts";
import { isiStok } from "../../db/tests/jual-bantu.ts";
import { normalUuid } from "../../packages/kontrak/src/index.ts";
import { type Perangkat, galat, klienPosdb, kueri, masuk, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
let pemilik: Perangkat;
let senior: Perangkat;
let kasir: Perangkat;
let konsultan: Perangkat;
let luar: Perangkat;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
const id = (x: string) => normalUuid(x);
const v = (toko: string) => ({ toko, batas: 5000, lewati: 0 });

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [pemilik, senior, kasir, konsultan, luar] = await Promise.all([masuk(PEMILIK), masuk(SENIOR), masuk(KASIR), masuk(KONSULTAN), masuk(LUAR)]);
  // the CV's opening stock, once on posdb (as laporan-stok.test.ts)
  if ((await k.query("SELECT 1 FROM batch_saldo_awal WHERE toko_id = $1 AND jenis = 'stok'", [CV])).rowCount === 0) {
    await isiStok(k, CV, BRG.trip, "10", 150_000);
  }
}, 60_000);
afterAll(async () => {
  await Promise.all([pemilik, senior, kasir, konsultan, luar].map((p) => p?.tutup()));
  await k?.end();
});

describe("BiayaTerakhirBarang", () => {
  it("the owner reads the CV item's latest cost and layer date as the database has them; no item of the other store", async () => {
    const r = (await kueri<J>(pemilik.dc, "BiayaTerakhirBarang", v(CV))).vBiayaTerakhirBarangs as J[];
    const x = r.find((y) => id(y.barangId) === BRG.trip)!;
    const db = (await k.query(`SELECT _biaya_terakhir($1)::bigint AS b, (SELECT to_char(l.tanggal_masuk, 'YYYY-MM-DD') FROM lapisan_stok l
        WHERE l.barang_id = $1 ORDER BY l.tanggal_masuk DESC, l.dibuat_pada DESC, l.biaya_satuan + l.biaya_tambahan DESC, l.id DESC LIMIT 1) AS t`, [BRG.trip])).rows[0];
    expect(Number(x.biayaTerakhir)).toBe(Number(db.b));
    expect(Number(x.biayaSatuan) + Number(x.biayaTambahan)).toBe(Number(x.biayaTerakhir));
    expect(x.tanggalMasuk).toBe(db.t);
    expect(Object.keys(x).sort()).toEqual(["barangId", "biayaSatuan", "biayaTambahan", "biayaTerakhir", "tanggalMasuk"]);
    expect(r.some((y) => id(y.barangId) === BRG.cat)).toBe(false);
    const t2 = (await kueri<J>(pemilik.dc, "BiayaTerakhirBarang", v(TOKO2))).vBiayaTerakhirBarangs as J[];
    expect(t2.some((y) => id(y.barangId) === BRG.trip)).toBe(false);
  });

  it("a stranger is BUKAN_ANGGOTA on both stores; a CV cashier on TOKO2 BUKAN_ANGGOTA", async () => {
    for (const toko of [CV, TOKO2]) expect((await galat(kueri(luar.dc, "BiayaTerakhirBarang", v(toko)))).message).toContain("BUKAN_ANGGOTA");
    expect((await galat(kueri(kasir.dc, "BiayaTerakhirBarang", v(TOKO2)))).message).toContain("BUKAN_ANGGOTA");
  });

  it("a kasir, a kasir_senior and a konsultan of the CV are PERAN_TIDAK_BOLEH", async () => {
    for (const p of [kasir, senior, konsultan]) {
      expect((await galat(kueri(p.dc, "BiayaTerakhirBarang", v(CV)))).message).toContain("PERAN_TIDAK_BOLEH");
    }
  });
});

describe("merek in the catalogue reads", () => {
  it("KatalogKasir and LembarHitung carry the item's merek", async () => {
    const r = (await kueri<J>(kasir.dc, "KatalogKasir", { toko: CV, batas: 1000, lewati: 0 })).vKatalogs as J[];
    const merek = (await k.query("SELECT merek FROM barang WHERE id = $1", [BRG.trip])).rows[0].merek;
    expect(r.filter((x) => id(x.barangId) === BRG.trip).every((x) => "merek" in x && x.merek === merek)).toBe(true);
    const h = (await kueri<J>(kasir.dc, "LembarHitung", { toko: CV })).barangs as J[];
    expect(h.find((x) => x.kode === "UJI-TRP9")).toHaveProperty("merek", merek);
  });
});
