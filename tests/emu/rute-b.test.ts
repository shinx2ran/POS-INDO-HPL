// Route B through the emulator (spec 7.2, 10.4; settles 12.3 #3 locally). Run first (file order).
// [Builder decision] Milestone 1b has no simpan_nota: the saved request is simpan_pelanggan (a new customer
// takes the nota's place: one saved row, one refusal with ref_galat and a daftar_galat row, a duplicate
// with hasil 'ulangan' and the same id, no second row). The nota-number assertions come with the cashier core.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CV, KASIR, KONSULTAN, PEMILIK, SENIOR, kunciBaru } from "../../db/tests/isi-uji.ts";
import { type Perangkat, klienPosdb, kueri, masuk, mutasi, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
let kasir: Perangkat;
let konsultan: Perangkat;
let senior: Perangkat;
let pemilik: Perangkat;
beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [kasir, konsultan, senior, pemilik] = await Promise.all([masuk(KASIR), masuk(KONSULTAN), masuk(SENIOR), masuk(PEMILIK)]);
});
afterAll(async () => {
  await Promise.all([kasir, konsultan, senior, pemilik].map((p) => p?.tutup()));
  await k?.end();
});

interface Slip { permintaanAksi: { id: string; hasil: string; kode: string; jawaban: Record<string, any>; dibuatPada: string } }
const ajukan = (p: Perangkat, kunci: string, muatan: unknown, aksi = "simpan_pelanggan") =>
  mutasi<{ query: Slip }>(p.dc, "AjukanAksi", { aksi, toko: CV, kunci, muatan }).then((d) => d.query.permintaanAksi);
const pelanggan = (kode: string) => ({ versi: 1, pelanggan: { id: null, kode, nama: `Pelanggan ${kode}`, jenis: "langganan", orang_badan: "badan" } });
const unik = () => `EB-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4)}`;

describe("AjukanAksi", () => {
  it("saves: the answer comes back in the same request, ok true, the uid is the token's, jalur B", async () => {
    const kunci = kunciBaru();
    const kode = unik();
    const s = await ajukan(kasir, kunci, pelanggan(kode));
    expect(s).toMatchObject({ hasil: "ok", kode: "OK" });
    expect(s.jawaban).toMatchObject({ ok: true, kunci, ulangan: false, data: { pelanggan: { kode, dibuat_oleh: KASIR } } });
    const r = await k.query("SELECT jalur, uid_pemanggil FROM permintaan_aksi WHERE id = $1", [s.id]);
    expect(r.rows).toEqual([{ jalur: "B", uid_pemanggil: KASIR }]);
  });
  it("a refusal: ok false with ref_galat and a daftar_galat row", async () => {
    const s = await ajukan(konsultan, kunciBaru(), pelanggan(unik()));
    expect(s.jawaban).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    const g = await k.query("SELECT kode, uid FROM daftar_galat WHERE id = $1", [s.jawaban.ref_galat]);
    expect(g.rows).toEqual([{ kode: "PERAN_TIDAK_BOLEH", uid: KONSULTAN }]);
  });
  it("a duplicate with the same key: hasil 'ulangan', the same id, no error and no second row", async () => {
    const kunci = kunciBaru();
    const kode = unik();
    const a = await ajukan(kasir, kunci, pelanggan(kode));
    const b = await ajukan(kasir, kunci, pelanggan(kode));
    expect(b.hasil).toBe("ulangan");
    expect(b.jawaban).toEqual({ ...a.jawaban, ulangan: true });
    expect((await k.query("SELECT count(*)::int AS n FROM pelanggan WHERE kode = $1", [kode])).rows[0].n).toBe(1);
  });
  it("JawabanAksi gives the caller's own answers, and [] to another user", async () => {
    const kunci = kunciBaru();
    await ajukan(kasir, kunci, pelanggan(unik()));
    const milik = await kueri<{ permintaanAksis: { hasil: string }[] }>(kasir.dc, "JawabanAksi", { toko: CV, kunci });
    expect(milik.permintaanAksis.map((x) => x.hasil)).toEqual(["ok"]);
    const lain = await kueri<{ permintaanAksis: unknown[] }>(senior.dc, "JawabanAksi", { toko: CV, kunci });
    expect(lain.permintaanAksis).toEqual([]);
  });
  it("[rev 3.49] the former last action without a body (tandai_kategori_biaya, 0470) answers through route B", async () => {
    // every action of the matrix has a body since rev 3.49, so none answers AKSI_BELUM_TERSEDIA any more
    const s = await ajukan(pemilik, kunciBaru(), { versi: 1 }, "tandai_kategori_biaya");
    expect(s.jawaban).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "mutasi_uang_id" } });
  });
});
