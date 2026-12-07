// Route A through the emulator (spec 7.1, 10.4): AksiLangsung (SELECT form) and AksiLangsungDml (the
// slip written by native SQL, processed by the route B trigger, jalur B). One saved, one refused, a duplicate.
// [Builder decision] simpan_pelanggan stands in for the nota until the cashier core (as in rute-b).
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CV, KASIR, KONSULTAN, kunciBaru } from "../../db/tests/isi-uji.ts";
import { type Perangkat, klienPosdb, masuk, mutasi, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
let kasir: Perangkat;
let konsultan: Perangkat;
beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [kasir, konsultan] = await Promise.all([masuk(KASIR), masuk(KONSULTAN)]);
});
afterAll(async () => {
  await Promise.all([kasir, konsultan].map((p) => p?.tutup()));
  await k?.end();
});

const pelanggan = (kode: string) => ({ versi: 1, pelanggan: { id: null, kode, nama: `Pelanggan ${kode}`, jenis: "tukang", orang_badan: "orang_pribadi" } });
const unik = () => `EA-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4)}`;

describe.each([["AksiLangsung", "A"], ["AksiLangsungDml", "B"]])("%s", (op, jalur) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const kirim = (p: Perangkat, kunci: string, muatan: unknown) => mutasi<{ hasil: { jawaban: Record<string, any> } }>(p.dc, op,
    { aksi: "simpan_pelanggan", toko: CV, kunci, muatan }).then((d) => d.hasil.jawaban);
  it(`saves with the token's uid on jalur ${jalur}`, async () => {
    const kunci = kunciBaru();
    const kode = unik();
    const j = await kirim(kasir, kunci, pelanggan(kode));
    expect(j).toMatchObject({ ok: true, kunci, ulangan: false, data: { pelanggan: { kode, dibuat_oleh: KASIR } } });
    const r = await k.query("SELECT jalur, uid_pemanggil, hasil FROM permintaan_aksi WHERE kunci = $1", [kunci]);
    expect(r.rows).toEqual([{ jalur, uid_pemanggil: KASIR, hasil: "ok" }]);
  });
  it("a refusal: ok false, ref_galat, a daftar_galat row", async () => {
    const j = await kirim(konsultan, kunciBaru(), pelanggan(unik()));
    expect(j).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    expect((await k.query("SELECT count(*)::int AS n FROM daftar_galat WHERE id = $1", [j.ref_galat])).rows[0].n).toBe(1);
  });
  it("a duplicate replays with ulangan true and writes no second customer", async () => {
    const kunci = kunciBaru();
    const kode = unik();
    const a = await kirim(kasir, kunci, pelanggan(kode));
    expect(await kirim(kasir, kunci, pelanggan(kode))).toEqual({ ...a, ulangan: true });
    expect((await k.query("SELECT count(*)::int AS n FROM pelanggan WHERE kode = $1", [kode])).rows[0].n).toBe(1);
  });
});
