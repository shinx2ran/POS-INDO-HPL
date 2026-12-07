// Jalur S through the Admin SDK as admin, without impersonate (spec 7.4; 12.3 #13 settled locally):
// AjukanAksiServer and AksiLangsungServer run with the uid the function passes; with impersonate the
// NO_ACCESS @auth is evaluated and the call is refused. AmbilHashPin reads rahasia_pengguna.
import { getDataConnect } from "firebase-admin/data-connect";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CV, KASIR, PEMILIK, kunciBaru } from "../../db/tests/isi-uji.ts";
import { KONEKTOR, adminApp, galat, klienPosdb, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
});
afterAll(async () => {
  await k?.end();
});

const dc = () => getDataConnect({ location: KONEKTOR.location, serviceId: KONEKTOR.service, connector: KONEKTOR.connector }, adminApp());
const HASH = `v1$${"e".repeat(22)}$${"m".repeat(43)}`;

describe("as admin, without impersonate", () => {
  it("AjukanAksiServer stores a jalur S slip with the given uid and runs the routine", async () => {
    const kunci = kunciBaru();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await dc().executeMutation<any, object>("AjukanAksiServer", { aksi: "simpan_pin", uid: KASIR, toko: CV, kunci,
      muatan: { versi: 1, pin_hash: HASH } });
    expect(r.data.query.permintaanAksi).toMatchObject({ hasil: "ok", jawaban: { ok: true, data: { pengguna_uid: KASIR } } });
    const p = await k.query("SELECT jalur, uid_pemanggil, muatan::text AS m FROM permintaan_aksi WHERE kunci = $1", [kunci]);
    expect(p.rows[0]).toMatchObject({ jalur: "S", uid_pemanggil: KASIR });
    expect(p.rows[0].m).not.toContain("mmmm"); // the secret payload is kept as a stub
  });
  it("AksiLangsungServer runs jalankan_aksi_server (jalur S)", async () => {
    const kunci = kunciBaru();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await dc().executeMutation<any, object>("AksiLangsungServer", { aksi: "catat_coba_pin", uid: KASIR, toko: CV, kunci,
      muatan: { versi: 1, berhasil: true, tujuan_uid: PEMILIK } });
    expect(r.data.hasil.jawaban).toMatchObject({ ok: true, data: { terkunci: false, salah_berturut: 0 } });
    expect((await k.query("SELECT jalur FROM permintaan_aksi WHERE kunci = $1", [kunci])).rows).toEqual([{ jalur: "S" }]);
  });
  it("AmbilHashPin reads the hash and counters; an unknown uid gives null", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await dc().executeQuery<any, object>("AmbilHashPin", { uid: KASIR });
    expect(r.data.rahasia).toMatchObject({ pin_hash: HASH, salah_berturut: 0 });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const t = await dc().executeQuery<any, object>("AmbilHashPin", { uid: "uid-tidak-ada" });
    expect(t.data.rahasia ?? null).toBeNull();
  });
});

describe("with impersonate the NO_ACCESS @auth is evaluated", () => {
  it("a signed-in member's claims are refused", async () => {
    const e = await galat(dc().executeMutation("AksiLangsungServer", { aksi: "catat_coba_pin", uid: KASIR, toko: CV, kunci: kunciBaru(),
      muatan: { versi: 1, berhasil: true } }, { impersonate: { authClaims: { sub: KASIR, pos_anggota: true } } }));
    expect(e.code + e.message).toMatch(/permission|unauthor/i);
  });
});
