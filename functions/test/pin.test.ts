// The PIN function (spec 2.3.5, 7.4) with fake requests against a test database. The portal stands in for
// the server.gql operations: AksiLangsungServer is jalankan_aksi_server, AmbilHashPin the same SELECT.
// Times are the server's (jalankan_aksi_server reads now()); the lock is 15 minutes, longer than the run.
import { randomBytes } from "node:crypto";
import { logger } from "firebase-functions/logger";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { type DbUji } from "../../db/tests/hitung-bantu.ts";
import { CV, KASIR, KONSULTAN, LUAR, PEMILIK, SENIOR, TOKO2, aksiOk, isiUji, kunciBaru } from "../../db/tests/isi-uji.ts";
import { PembatasPin, type PermintaanPin, type PortalServer, cocokPin, hashPin, tanganiPin } from "../src/pin.ts";

let db: DbUji;
let k: pg.Client;
const PEPPER = randomBytes(32);
const UMUM_ID = "00000000-0000-4000-8000-000000000999";
let portal: PortalServer;
const panggilan: string[] = [];
beforeAll(async () => {
  db = await isiUji("fungsi_pin");
  k = db.klien;
  portal = {
    async aksiServer(aksi, uid, toko, kunci, muatan) {
      panggilan.push(`AksiLangsungServer ${aksi}`);
      const r = await k.query("SELECT jalankan_aksi_server($1, $2, $3::uuid, $4::uuid, $5::jsonb) AS j", [aksi, uid, toko, kunci, JSON.stringify(muatan)]);
      return r.rows[0].j;
    },
    async ambilHashPin(uid) {
      panggilan.push("AmbilHashPin");
      const r = await k.query(`SELECT pin_hash, salah_berturut, _iso(terkunci_sampai) AS terkunci_sampai FROM rahasia_pengguna
        WHERE pengguna_uid = $1::text`, [uid]);
      return r.rows[0] ?? null;
    },
  };
});
afterAll(async () => {
  await db?.tutup();
});

// auth_time: the password was just typed (method atur asks for a recent one, decision 294)
const ANGGOTA = (uid: string, masukDetik = Math.floor(Date.now() / 1000)) => ({ uid, token: { pos_anggota: true, auth_time: masukDetik } }) as unknown as PermintaanPin["auth"];
// the tests run many checks per uid: a throttle that never trips (the throttle has its own test)
const OPSI = { pembatas: new PembatasPin(1e9) };
const atur = (uid: string, pin: string, lain: Record<string, unknown> = {}) =>
  tanganiPin({ auth: ANGGOTA(uid), data: { metode: "atur", toko: CV, kunci: kunciBaru(), pin, ...lain } }, portal, PEPPER, OPSI);
const periksa = (uid: string, tujuan_uid: string, pin: string, kunci = kunciBaru(), toko = CV) =>
  tanganiPin({ auth: ANGGOTA(uid), data: { metode: "periksa", toko, kunci, pin, tujuan_uid } }, portal, PEPPER, OPSI);
const rahasia = async (uid: string) => (await k.query("SELECT * FROM rahasia_pengguna WHERE pengguna_uid = $1", [uid])).rows[0];

describe("the hash (2.3.5)", () => {
  it("is 'v1$' + 22 + '$' + 43 base64url characters, peppered: another pepper does not match", async () => {
    const h = await hashPin("123456", PEPPER, randomBytes(16));
    expect(h).toMatch(/^v1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/);
    expect(await cocokPin("123456", h, PEPPER)).toBe(true);
    expect(await cocokPin("123457", h, PEPPER)).toBe(false);
    expect(await cocokPin("123456", h, randomBytes(32))).toBe(false);
    expect(await cocokPin("123456", null, PEPPER)).toBe(false);
    expect(await cocokPin("123456", "v1$rusak", PEPPER)).toBe(false);
  });
});

describe("atur", () => {
  it("stores the caller's own peppered hash; the PIN and the hash are nowhere else in the database or the log", async () => {
    const log = vi.spyOn(logger, "info");
    try {
      const j = await atur(KASIR, "481516");
      expect(j).toMatchObject({ ok: true, data: { pengguna_uid: KASIR } });
      const h = (await rahasia(KASIR)).pin_hash as string;
      expect(await cocokPin("481516", h, PEPPER)).toBe(true);
      const sisa = await k.query(`SELECT (SELECT string_agg(muatan::text || coalesce(jawaban::text, ''), ' ') FROM permintaan_aksi) AS p,
        (SELECT string_agg(coalesce(sebelum::text, '') || coalesce(sesudah::text, ''), ' ') FROM log_audit) AS a,
        (SELECT string_agg(coalesce(muatan::text, '') || coalesce(rincian::text, ''), ' ') FROM daftar_galat) AS g`);
      const semua = JSON.stringify(sisa.rows[0]) + JSON.stringify(log.mock.calls);
      expect(semua).not.toContain("481516");
      expect(semua).not.toContain(h.slice(4, 26));
    } finally {
      log.mockRestore();
    }
  });
  it("a resend with the same key and PIN replays; the same key with another PIN is KUNCI_SUDAH_DIPAKAI", async () => {
    const kunci = kunciBaru();
    const d = { metode: "atur", toko: CV, kunci, pin: "102938" };
    const a = await tanganiPin({ auth: ANGGOTA(SENIOR), data: d }, portal, PEPPER, OPSI);
    expect(a.ok).toBe(true);
    expect(await tanganiPin({ auth: ANGGOTA(SENIOR), data: d }, portal, PEPPER, OPSI)).toEqual({ ...a, ulangan: true });
    expect((await tanganiPin({ auth: ANGGOTA(SENIOR), data: { ...d, pin: "102939" } }, portal, PEPPER, OPSI)).kode).toBe("KUNCI_SUDAH_DIPAKAI");
    expect(await cocokPin("102938", (await rahasia(SENIOR)).pin_hash, PEPPER)).toBe(true);
  });
  it("another member's PIN only by a pemilik (the routine's rule)", async () => {
    expect((await atur(SENIOR, "111111", { pengguna_uid: KASIR })).kode).toBe("UBAH_KHUSUS_PEMILIK");
    expect((await atur(PEMILIK, "222222", { pengguna_uid: KONSULTAN })).ok).toBe(true);
    expect(await cocokPin("222222", (await rahasia(KONSULTAN)).pin_hash, PEPPER)).toBe(true);
    expect((await atur(PEMILIK, "222222", { pengguna_uid: LUAR })).kode).toBe("BUKAN_ANGGOTA");
  });
  it.each([["12345"], ["1234567"], ["12a456"], [123456]])("a PIN %j -> invalid-argument, no server operation", async (pin) => {
    const n = panggilan.length;
    await expect(atur(KASIR, pin as string)).rejects.toMatchObject({ code: "invalid-argument", message: "MUATAN_TIDAK_VALID" });
    expect(panggilan.length).toBe(n);
  });
  it("[decision 294] atur needs a recent sign-in: an old or missing auth_time is refused and nothing is filed", async () => {
    const data = { metode: "atur", toko: CV, kunci: kunciBaru(), pin: "482913" };
    const kini = Math.floor(Date.now() / 1000);
    const n = panggilan.length;
    for (const masuk of [kini - 301, kini - 86_400, undefined, "x"]) {
      const auth = { uid: KASIR, token: { pos_anggota: true, auth_time: masuk } } as unknown as PermintaanPin["auth"];
      await expect(tanganiPin({ auth, data }, portal, PEPPER, OPSI)).rejects.toMatchObject({ code: "failed-precondition", message: "SANDI_DULU" });
    }
    expect(panggilan.length).toBe(n);
    // four minutes old is still fine, and the other methods do not ask for it
    const j = await tanganiPin({ auth: ANGGOTA(KASIR, kini - 240), data }, portal, PEPPER, OPSI);
    expect(j.ok, j.kode).toBe(true);
    const lama = { uid: KASIR, token: { pos_anggota: true, auth_time: kini - 86_400 } } as unknown as PermintaanPin["auth"];
    const c = await tanganiPin({ auth: lama, data: { metode: "periksa", toko: CV, kunci: kunciBaru(), pin: "482913", tujuan_uid: KASIR } }, portal, PEPPER, OPSI);
    expect(c.aksi).toBe("catat_coba_pin");
  });
  it("no sign-in -> unauthenticated; no claim -> permission-denied", async () => {
    const data = { metode: "atur", toko: CV, kunci: kunciBaru(), pin: "123456" };
    await expect(tanganiPin({ auth: undefined, data }, portal, PEPPER, OPSI)).rejects.toMatchObject({ code: "unauthenticated" });
    await expect(tanganiPin({ auth: { uid: KASIR, token: {} } as unknown as PermintaanPin["auth"], data }, portal, PEPPER, OPSI))
      .rejects.toMatchObject({ code: "permission-denied" });
  });
});

describe("periksa: counted against the asker", () => {
  it("a right PIN -> cocok true; a wrong one -> cocok false and the asker's count goes up, not the owner's", async () => {
    await atur(PEMILIK, "777777");
    expect((await periksa(KASIR, PEMILIK, "777777")).data).toMatchObject({ cocok: true, salah_berturut: 0, terkunci: false });
    expect((await periksa(KASIR, PEMILIK, "000000")).data).toMatchObject({ cocok: false, salah_berturut: 1 });
    expect(await rahasia(KASIR)).toMatchObject({ salah_berturut: 1 });
    expect(await rahasia(PEMILIK)).toMatchObject({ salah_berturut: 0, terkunci_sampai: null });
    expect((await periksa(KASIR, PEMILIK, "777777")).data).toMatchObject({ cocok: true, salah_berturut: 0 });
  });
  it("a user without a PIN never matches", async () => {
    // LUAR becomes an approver of the CV without a PIN, then leaves again
    await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: LUAR, peran: "kasir_senior" });
    try {
      expect((await periksa(KASIR, LUAR, "000000")).data).toMatchObject({ cocok: false });
    } finally {
      await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: LUAR, aktif: false });
    }
  });
  it("the 5th wrong try locks the asker: an ok answer with terkunci and no verdict, and while locked no scrypt runs", async () => {
    for (let i = 0; i < 4; i++) expect((await periksa(SENIOR, PEMILIK, "999999")).data).toMatchObject({ cocok: false, terkunci: false });
    const j = await periksa(SENIOR, PEMILIK, "999999");
    expect(j).toMatchObject({ ok: true, ulangan: false, data: { terkunci: true } });
    expect(j.data).not.toHaveProperty("cocok");
    const sampai = (j.data as { terkunci_sampai: string }).terkunci_sampai;
    expect(new Date(sampai).getTime()).toBeGreaterThan(Date.now() + 14 * 60_000);
    const n = panggilan.length;
    const benar = await periksa(SENIOR, PEMILIK, "777777");
    expect(benar.data).toMatchObject({ terkunci: true });
    expect(benar.data).not.toHaveProperty("cocok");
    // only the asker's own row was read: the owner's hash was not fetched and no scrypt ran
    expect(panggilan.slice(n)).toEqual(["AmbilHashPin", "AksiLangsungServer catat_coba_pin"]);
    // another asker is not locked
    expect((await periksa(KASIR, PEMILIK, "777777")).data).toMatchObject({ cocok: true });
  });
  it("one device key with many wrong PINs: every guess is counted and the asker is locked; the key gives no replayed verdict", async () => {
    // KASIR's earlier wrong try was on LUAR's PIN, so a right try on the owner's does not clear it (one run, two targets)
    expect((await periksa(KASIR, PEMILIK, "777777")).data).toMatchObject({ cocok: true, salah_berturut: 1 });
    const kunci = kunciBaru();
    const hasil = [];
    for (let i = 0; i < 8; i++) hasil.push(await periksa(KASIR, PEMILIK, `00000${i}`, kunci));
    expect(hasil.every((j) => j.ok && j.ulangan === false)).toBe(true);
    expect(hasil.slice(0, 3).map((j) => (j.data as { salah_berturut: number }).salah_berturut)).toEqual([2, 3, 4]);
    expect(hasil[3].data).toMatchObject({ terkunci: true });
    for (const j of hasil.slice(3)) expect(j.data).not.toHaveProperty("cocok");
    // the right PIN under the same key while locked: still no verdict, never KUNCI_SUDAH_DIPAKAI
    const benar = await periksa(KASIR, PEMILIK, "777777", kunci);
    expect(benar).toMatchObject({ ok: true, kode: "OK", data: { terkunci: true } });
    expect(benar.data).not.toHaveProperty("cocok");
    expect(await rahasia(KASIR)).toMatchObject({ salah_berturut: 0 });
    expect((await rahasia(KASIR)).terkunci_sampai).not.toBeNull();
  });
  it("the PIN of a user who is not an approver of the envelope store gets no verdict (BUKAN_ANGGOTA)", async () => {
    await k.query("SELECT jalankan_aksi_pipa('simpan_pengguna', $1, $2, $3, $4::jsonb)",
      [PEMILIK, CV, kunciBaru(), JSON.stringify({ versi: 1, uid: "uid-t2-senior", nama: "Senior Toko Dua Uji" })]);
    await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: "uid-t2-senior", peran: "kasir_senior" });
    expect((await tanganiPin({ auth: ANGGOTA("uid-t2-senior"), data: { metode: "atur", toko: TOKO2, kunci: kunciBaru(), pin: "246802" } },
      portal, PEPPER, OPSI)).ok).toBe(true);
    const j = await periksa(PEMILIK, "uid-t2-senior", "246802");
    expect(j).toMatchObject({ ok: false, kode: "BUKAN_ANGGOTA", rincian: { pengguna_uid: "uid-t2-senior" } });
    expect(JSON.stringify(j)).not.toContain("cocok");
    // a kasir is not an approver either
    expect((await periksa(PEMILIK, KASIR, "481516")).kode).toBe("BUKAN_ANGGOTA");
    // on its own store it is checked
    expect((await periksa(PEMILIK, "uid-t2-senior", "246802", kunciBaru(), TOKO2)).data).toMatchObject({ cocok: true });
  });
  it("a refusal of the routine comes back as the answer (a non-member asker)", async () => {
    expect(await periksa(LUAR, PEMILIK, "777777")).toMatchObject({ ok: false, kode: "BUKAN_ANGGOTA" });
  });
  it("more than the throttle's calls of one uid are refused resource-exhausted SIBUK, without a server operation", async () => {
    const pembatas = new PembatasPin(2, 60_000, 300_000);
    let jam = 1_000_000;
    const coba = () => tanganiPin({ auth: ANGGOTA(PEMILIK), data: { metode: "periksa", toko: CV, kunci: kunciBaru(), pin: "000000",
      tujuan_uid: PEMILIK } }, portal, PEPPER, { pembatas, sekarang: () => jam });
    await coba();
    await coba();
    const n = panggilan.length;
    await expect(coba()).rejects.toMatchObject({ code: "resource-exhausted", message: "SIBUK" });
    jam += 200_000;
    await expect(coba()).rejects.toMatchObject({ code: "resource-exhausted", message: "SIBUK" });
    expect(panggilan.length).toBe(n);
    jam += 101_000;
    expect((await coba()).ok).toBe(true);
  });
});

describe("putuskan: an approval decided through the function (4.5 putuskan_persetujuan, jalur S)", () => {
  // KASIR and SENIOR were locked above; the device here is PEMILIK's, the approver at the counter is SENIOR (PIN 102938)
  const minta = async (jumlah = 50000) => (await aksiOk(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "kas_keluar",
    alasan: "Beli bensin uji", rincian: { jumlah } })).data.permintaan_persetujuan.id as string;
  const putus = (auth: string, data: Record<string, unknown>) =>
    tanganiPin({ auth: ANGGOTA(auth), data: { metode: "putuskan", toko: CV, kunci: kunciBaru(), keputusan: "disetujui", ...data } }, portal, PEPPER, OPSI);
  const baris = async (id: string) => (await k.query(`SELECT keputusan, diputuskan_oleh, cara, catatan FROM permintaan_persetujuan
    WHERE jenis_baris = 'putusan' AND permintaan_id = $1`, [id])).rows;

  it("ponsel: the signed-in approver decides as themself", async () => {
    const id = await minta();
    const j = await putus(PEMILIK, { permintaan_id: id, cara: "ponsel", catatan: "Boleh" });
    expect(j).toMatchObject({ ok: true, aksi: "putuskan_persetujuan", data: { putusan: { permintaan_id: id, keputusan: "disetujui", sendiri: false } } });
    expect(await baris(id)).toEqual([{ keputusan: "disetujui", diputuskan_oleh: PEMILIK, cara: "ponsel", catatan: "Boleh" }]);
  });
  it("pin_di_kasir with the right PIN: decided as the approver, not the device's user; a resend replays", async () => {
    const id = await minta();
    const kunci = kunciBaru();
    const d = { metode: "putuskan", toko: CV, kunci, permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir", penyetuju_uid: SENIOR, pin: "102938" };
    const j = await tanganiPin({ auth: ANGGOTA(PEMILIK), data: d }, portal, PEPPER, OPSI);
    expect(j).toMatchObject({ ok: true, aksi: "putuskan_persetujuan", data: { putusan: { keputusan: "disetujui" } } });
    expect(await baris(id)).toEqual([{ keputusan: "disetujui", diputuskan_oleh: SENIOR, cara: "pin_di_kasir", catatan: null }]);
    const lagi = await tanganiPin({ auth: ANGGOTA(PEMILIK), data: d }, portal, PEPPER, OPSI);
    expect(lagi).toMatchObject({ ok: true, ulangan: true, data: j.data });
    expect(await baris(id)).toHaveLength(1);
    // a second decision under a new key is refused by the routine
    expect((await putus(PEMILIK, { permintaan_id: id, cara: "ponsel" })).kode).toBe("PERSETUJUAN_SUDAH_DIPUTUSKAN");
  });
  it("a wrong PIN decides nothing: the answer is the try (aksi catat_coba_pin, cocok false), counted against the device's user", async () => {
    const id = await minta();
    const sebelum = (await rahasia(PEMILIK)).salah_berturut as number; // the throttle test above left wrong tries
    expect(sebelum).toBeLessThan(4);
    const j = await putus(PEMILIK, { permintaan_id: id, cara: "pin_di_kasir", penyetuju_uid: SENIOR, pin: "000001" });
    expect(j).toMatchObject({ ok: true, aksi: "catat_coba_pin", data: { cocok: false, salah_berturut: sebelum + 1 } });
    expect(await baris(id)).toEqual([]);
    expect(await rahasia(SENIOR)).toMatchObject({ pin_hash: expect.any(String) });
    // the right PIN afterwards decides it
    expect((await putus(PEMILIK, { permintaan_id: id, cara: "pin_di_kasir", penyetuju_uid: SENIOR, pin: "102938" })).ok).toBe(true);
    expect(await baris(id)).toHaveLength(1);
  });
  it("the routine's rules apply to the approver: a senior above the limit, a non-approver's PIN", async () => {
    const besar = await minta(3_500_000);
    expect(await putus(PEMILIK, { permintaan_id: besar, cara: "pin_di_kasir", penyetuju_uid: SENIOR, pin: "102938" }))
      .toMatchObject({ ok: false, kode: "BATAS_PERSETUJUAN_LEWAT" });
    expect((await putus(PEMILIK, { permintaan_id: besar, cara: "pin_di_kasir", penyetuju_uid: KASIR, pin: "481516" })).kode).toBe("BUKAN_ANGGOTA");
    expect(await baris(besar)).toEqual([]);
  });
  it.each([
    [{ cara: "ponsel", penyetuju_uid: SENIOR }], [{ cara: "ponsel", pin: "102938" }], [{ cara: "pin_di_kasir", pin: "102938" }],
    [{ cara: "pin_di_kasir", penyetuju_uid: SENIOR }], [{ cara: "sms" }], [{ cara: "ponsel", keputusan: "tunda" }],
  ])("%j -> invalid-argument, no server operation", async (lain) => {
    const n = panggilan.length;
    await expect(putus(PEMILIK, { permintaan_id: UMUM_ID, ...lain })).rejects.toMatchObject({ code: "invalid-argument", message: "MUATAN_TIDAK_VALID" });
    expect(panggilan.length).toBe(n);
  });
});

describe("files", () => {
  it("the PIN function uses only AksiLangsungServer and AmbilHashPin", async () => {
    const fs = await import("node:fs");
    const teks = fs.readFileSync(new URL("../src/pin.ts", import.meta.url), "utf8");
    const ops = [...teks.matchAll(/execute(?:Query|Mutation)<[^>]*>\("(\w+)"/g)].map((m) => m[1]).sort();
    expect(ops).toEqual(["AksiLangsungServer", "AmbilHashPin"]);
    // no other source file calls a server.gql operation
    for (const f of fs.readdirSync(new URL("../src/", import.meta.url))) {
      if (f === "pin.ts") continue;
      const t = fs.readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
      expect(t, f).not.toMatch(/AjukanAksiServer|AksiLangsungServer|AmbilHashPin/);
    }
  });
});
