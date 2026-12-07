// Route C through the Functions emulator (spec 7.3, 10.4): httpsCallable('aksiPos'), one saved, one refused.
// The emulated function reaches posdb through POS_PG_URL as the local superuser, which jalankan_aksi never
// treats as route C (0300 [Builder decision]): the stored jalur is A here; the C label is proven in
// functions/test/aksi-pos.test.ts with a pos_peran_fungsi login.
import { httpsCallable } from "firebase/functions";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CV, KASIR, KONSULTAN, kunciBaru } from "../../db/tests/isi-uji.ts";
import { type Perangkat, TANPA_KLAIM, galat, klienPosdb, masuk, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
let kasir: Perangkat;
let konsultan: Perangkat;
let tanpa: Perangkat;
beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [kasir, konsultan, tanpa] = await Promise.all([masuk(KASIR), masuk(KONSULTAN), masuk(TANPA_KLAIM)]);
});
afterAll(async () => {
  await Promise.all([kasir, konsultan, tanpa].map((p) => p?.tutup()));
  await k?.end();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const aksiPos = (p: Perangkat, data: unknown) => httpsCallable<unknown, any>(p.fungsi, "aksiPos")(data).then((r) => r.data);
const pelanggan = (kode: string) => ({ versi: 1, pelanggan: { id: null, kode, nama: `Pelanggan ${kode}`, jenis: "langganan", orang_badan: "badan" } });
const unik = () => `EC-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4)}`;

describe("aksiPos", () => {
  it("saves with the token's uid", async () => {
    const kunci = kunciBaru();
    const kode = unik();
    const j = await aksiPos(kasir, { aksi: "simpan_pelanggan", toko: CV, kunci, muatan: pelanggan(kode) });
    expect(j).toMatchObject({ ok: true, kunci, data: { pelanggan: { kode, dibuat_oleh: KASIR } } });
    expect((await k.query("SELECT uid_pemanggil FROM permintaan_aksi WHERE kunci = $1", [kunci])).rows).toEqual([{ uid_pemanggil: KASIR }]);
  });
  it("a refusal is an answer with ok false", async () => {
    expect(await aksiPos(konsultan, { aksi: "simpan_pelanggan", toko: CV, kunci: kunciBaru(), muatan: pelanggan(unik()) }))
      .toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
  });
  it("without the claim: permission-denied; an action outside route C: invalid-argument", async () => {
    expect((await galat(aksiPos(tanpa, { aksi: "simpan_pelanggan", toko: CV, kunci: kunciBaru(), muatan: {} }))).code)
      .toBe("functions/permission-denied");
    expect((await galat(aksiPos(kasir, { aksi: "simpan_pengguna", toko: CV, kunci: kunciBaru(), muatan: {} }))).code)
      .toBe("functions/invalid-argument");
  });
});
