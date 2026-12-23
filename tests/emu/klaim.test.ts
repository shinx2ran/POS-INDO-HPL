// The pos_anggota claim (spec 7.1, 10.4): a signed-in account without the claim is refused by every
// action and read operation (it can add no row to permintaan_aksi or daftar_galat, E7); with the claim
// and no membership, the action answers BUKAN_ANGGOTA. The server.gql operations refuse any device token.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CV, KASIR, LUAR, kunciBaru } from "../../db/tests/isi-uji.ts";
import { KLAIM_DICABUT, type Perangkat, TANPA_KLAIM, galat, klienPosdb, kueri, masuk, mutasi, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
let tanpa: Perangkat;
let dicabut: Perangkat;
let luar: Perangkat;
let kasir: Perangkat;
beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [tanpa, dicabut, luar, kasir] = await Promise.all([masuk(TANPA_KLAIM), masuk(KLAIM_DICABUT), masuk(LUAR), masuk(KASIR)]);
});
afterAll(async () => {
  await Promise.all([tanpa, dicabut, luar, kasir].map((p) => p?.tutup()));
  await k?.end();
});

const AKSI = { aksi: "simpan_toko", toko: CV, muatan: { versi: 1 } };
/** The emulator answers an @auth refusal with code "other" and "unauthorized" / PERMISSION_DENIED in the message. */
const DITOLAK = /unauthorized|permission[_ -]denied/i;
const hitung = async () => (await k.query(`SELECT (SELECT count(*) FROM permintaan_aksi)::int AS p,
  (SELECT count(*) FROM daftar_galat)::int AS g`)).rows[0];

describe("without the claim", () => {
  it.each([["AksiLangsung"], ["AksiLangsungDml"], ["AjukanAksi"]])("%s is refused and writes nothing", async (op) => {
    const sebelum = await hitung();
    const e = await galat(mutasi(tanpa.dc, op, { ...AKSI, kunci: kunciBaru() }));
    expect(`${e.code} ${e.message}`).toMatch(DITOLAK);
    expect(await hitung()).toEqual(sebelum);
  });
  it.each([["JawabanAksi", { toko: CV, kunci: kunciBaru() }], ["SiapaSaya", undefined]])("the read %s is refused", async (op, vars) => {
    const e = await galat(kueri(tanpa.dc, op, vars));
    expect(`${e.code} ${e.message}`).toMatch(DITOLAK);
  });
});

// [rev 3.56] tools/pengguna.mjs klaim --cabut stores pos_anggota: false (so the setup tools can tell a removal from a
// right that was never set): every check asks for exactly true, so false must shut the account out like no claim at all.
describe("with the claim taken away (pos_anggota: false)", () => {
  it.each([["AksiLangsung"], ["AksiLangsungDml"], ["AjukanAksi"]])("%s is refused and writes nothing", async (op) => {
    const sebelum = await hitung();
    const e = await galat(mutasi(dicabut.dc, op, { ...AKSI, kunci: kunciBaru() }));
    expect(`${e.code} ${e.message}`).toMatch(DITOLAK);
    expect(await hitung()).toEqual(sebelum);
  });
  it.each([["JawabanAksi", { toko: CV, kunci: kunciBaru() }], ["SiapaSaya", undefined]])("the read %s is refused", async (op, vars) => {
    const e = await galat(kueri(dicabut.dc, op, vars));
    expect(`${e.code} ${e.message}`).toMatch(DITOLAK);
  });
});

describe("with the claim", () => {
  it("and no membership: BUKAN_ANGGOTA from the routine", async () => {
    const d = await mutasi<{ hasil: { jawaban: { kode: string } } }>(luar.dc, "AksiLangsung", { ...AKSI, kunci: kunciBaru() });
    expect(d.hasil.jawaban.kode).toBe("BUKAN_ANGGOTA");
  });
  it("SiapaSaya returns the own user and active memberships with the store settings", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const d = await kueri<{ pengguna: any }>(kasir.dc, "SiapaSaya");
    expect(d.pengguna).toMatchObject({ uid: KASIR, aktif: true });
    expect(d.pengguna.keanggotaanTokos_on_pengguna).toEqual([
      expect.objectContaining({ peran: "kasir", toko: expect.objectContaining({ id: CV.replace(/-/g, ""), kode: "CV" }) }),
    ]);
  });
});

describe("server.gql (NO_ACCESS) refuses a device token, claim or not", () => {
  it.each([["AjukanAksiServer"], ["AksiLangsungServer"]])("%s", async (op) => {
    const sebelum = await hitung();
    const e = await galat(mutasi(kasir.dc, op, { ...AKSI, uid: KASIR, kunci: kunciBaru() }));
    expect(`${e.code} ${e.message}`).toMatch(DITOLAK);
    expect(await hitung()).toEqual(sebelum);
  });
  it("AmbilHashPin", async () => {
    const e = await galat(kueri(kasir.dc, "AmbilHashPin", { uid: KASIR }));
    expect(`${e.code} ${e.message}`).toMatch(DITOLAK);
  });
  // [rev 3] the count-link operations (7.6)
  it.each([["AjukanAksiTautan", { aksi: "buka_tautan_hitung", uid: "tautan:x" }], ["BuatTautanServer", { uid: KASIR }]])("%s",
    async (op, lain) => {
      const sebelum = await hitung();
      const { aksi: _a, ...tanpaAksi } = AKSI;
      const e = await galat(mutasi(kasir.dc, op, { ...(op === "BuatTautanServer" ? tanpaAksi : AKSI), ...lain, kunci: kunciBaru() }));
      expect(`${e.code} ${e.message}`).toMatch(DITOLAK);
      expect(await hitung()).toEqual(sebelum);
    });
  it.each([["CariTautan", { kodeHash: "a".repeat(64), sekarang: new Date().toISOString() }], ["TautanDariKunci", { uid: KASIR, toko: CV, kunci: kunciBaru() }],
    ["DaftarBarangTautan", { toko: CV }]])("%s", async (op, vars) => {
    const e = await galat(kueri(kasir.dc, op, vars));
    expect(`${e.code} ${e.message}`).toMatch(DITOLAK);
  });
});
