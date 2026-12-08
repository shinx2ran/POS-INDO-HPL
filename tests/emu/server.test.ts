// Jalur S through the Admin SDK as admin, without impersonate (spec 7.4; 12.3 #13 settled locally):
// AjukanAksiServer and AksiLangsungServer run with the uid the function passes; with impersonate the
// NO_ACCESS @auth is evaluated and the call is refused. AmbilHashPin reads rahasia_pengguna.
import { randomBytes, randomUUID } from "node:crypto";
import { getDataConnect } from "firebase-admin/data-connect";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BRG, CV, KASIR, PEMILIK, SJ, kunciBaru } from "../../db/tests/isi-uji.ts";
import { EMU } from "../../tools/lib/koneksi.mjs";
import { KONEKTOR, PROYEK, adminApp, galat, klienPosdb, pastikanAkun, pastikanDunia } from "./bantu.ts";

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
  it("[rev 3.10] (decision 244) CariTautan (native SQL) binds the hash and the function's clock; an unknown hash gives null", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await dc().executeQuery<any, object>("CariTautan", { kodeHash: "c".repeat(64), sekarang: new Date().toISOString() });
    expect(r.data.tautan ?? null).toBeNull();
  });

  it("[rev 3.12] (decision 256) DaftarBarangTautan gives each item its fraction flag and its old Toqoo names", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await dc().executeQuery<any, object>("DaftarBarangTautan", { toko: CV });
    expect(r.data.barangs.length).toBeGreaterThan(0);
    for (const b of r.data.barangs) {
      expect(typeof b.qtyPecahanBoleh).toBe("boolean");
      expect(Array.isArray(b.barangToqoos_on_barang)).toBe(true);
    }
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

// [rev 3.10] (decision 237) kirim_hitung may carry 393,216 bytes; nothing in front of the envelope caps lower:
// SQL Connect's AjukanAksiTautan (as the function calls it) and the Functions emulator's HTTP body (32 MB).
describe("a 1,500-row count reaches the envelope", () => {
  const baris = () => Array.from({ length: 1500 }, () => ({ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1", area: "Gudang",
    diketik_pada: new Date().toISOString() }));
  const muatan = (tautan: string, lain: Record<string, unknown> = {}) => ({ versi: 1, tautan_hitung_id: tautan, perangkat_hash: "a".repeat(64),
    waktu_kirim_ponsel: new Date().toISOString(), baris: baris(), ...lain });
  const ajukan = (tautan: string, m: unknown) => dc().executeMutation<any, object>("AjukanAksiTautan", // eslint-disable-line @typescript-eslint/no-explicit-any
    { aksi: "kirim_hitung", uid: `tautan:${tautan}`, toko: CV, kunci: kunciBaru(), muatan: m }).then((r) => r.data.query.permintaanAksi.jawaban);
  it("AjukanAksiTautan carries a realistic 1,500-row payload (over 262,144 bytes) to the routine; 393,217 bytes is MUATAN_TERLALU_BESAR", async () => {
    const tautan = randomUUID();
    const m = muatan(tautan);
    expect(Buffer.byteLength(JSON.stringify(m))).toBeGreaterThan(262144);
    // an unknown link: the envelope let it through and _cek_tautan answered
    expect(await ajukan(tautan, m)).toMatchObject({ ok: false, kode: "TAUTAN_TIDAK_BERLAKU" });
    const n = (await k.query("SELECT octet_length($1::jsonb::text) AS n", [JSON.stringify(m)])).rows[0].n as number;
    expect(await ajukan(tautan, muatan(tautan, { zz: "x".repeat(393217 - n - 10) })))
      .toMatchObject({ ok: false, kode: "MUATAN_TERLALU_BESAR" });
  });
  it("tautanHitung (Functions emulator) takes a 1,500-row kirim body and answers from its handler", async () => {
    const r = await fetch(`http://${EMU.functions}/${PROYEK}/asia-southeast2/tautanHitung`, { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify({ data: { metode: "kirim", kode: randomBytes(32).toString("base64url"),
        perangkat: randomBytes(32).toString("base64url"), kunci: kunciBaru(), waktu_kirim_ponsel: new Date().toISOString(), baris: baris() } }) });
    const j = (await r.json()) as { result: { jawaban: unknown } };
    expect(r.status, JSON.stringify(j).slice(0, 300)).toBe(200);
    expect(j.result.jawaban).toMatchObject({ ok: false, kode: "TAUTAN_TIDAK_BERLAKU" });
  });
});
