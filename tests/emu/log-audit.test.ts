// LogAudit (baca.gql, class pemilik): the owner's "Riwayat perubahan" read through the emulator (spec 4.3, 8.1, 10.4).
// The owner of a store gets that store's rows and the rows of no store, never the other store's; a cashier is
// refused PERAN_TIDAK_BOLEH, a non-member BUKAN_ANGGOTA, an account without the claim and a call without login are
// refused; the $tabel list filters; $batas / $lewati page through newest first (waktu DESC, id DESC) without
// duplicates or gaps. posdb keeps its rows between runs, so this file writes its own rows at the real clock
// (simpan_toko in both stores, catat_coba_pin as global rows) and reads the time window of this run.
// Every name here is invented.
import { randomInt } from "node:crypto";
import { deleteApp, initializeApp } from "firebase/app";
import { connectDataConnectEmulator, executeQuery, getDataConnect, queryRef } from "firebase/data-connect";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { normalUuid } from "../../packages/kontrak/src/index.ts";
import { CV, KASIR, LUAR, PEMILIK, TOKO2, kunciBaru } from "../../db/tests/isi-uji.ts";
import { KONEKTOR, PROYEK, type Perangkat, TANPA_KLAIM, galat, klienPosdb, kueri, masuk, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
let pemilik: Perangkat;
let kasir: Perangkat;
let luar: Perangkat;
let tanpa: Perangkat;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
interface Baris { id: string; waktu: string; uid: string; aksi: string; tabel: string; rekamanId: string; sebelum: unknown; sesudah: unknown;
  jalur: string; tokoId: string | null }

const DITOLAK = /unauthorized|permission[_ -]denied/i;
const TABEL = ["toko", "rahasia_pengguna"];
/** The window of this run: from just before the first write to just after the last. */
let dari = "", sampai = "";
/** The ids of the rows this file wrote, per store (null: no store). */
const DITULIS: { cv: string[]; toko2: string[]; global: string[] } = { cv: [], toko2: [], global: [] };

const baca = (p: Perangkat, v: J) =>
  kueri<{ logAudits: Baris[] }>(p.dc, "LogAudit", { toko: CV, dari, sampai, tabel: TABEL, batas: 100, lewati: 0, ...v }).then((d) => d.logAudits);
const uuid = (x: string | null) => (x === null ? null : normalUuid(x));

/** One action at the database clock (route A, or S for the jalur-SV catat_coba_pin); the ids of the audit rows it wrote. */
async function tulis(fn: "jalankan_aksi" | "jalankan_aksi_server", aksi: string, uid: string, toko: string, muatan: J): Promise<string[]> {
  const kunci = kunciBaru();
  const r = await k.query(`SELECT ${fn}($1, $2, $3::uuid, $4::uuid, $5::jsonb) AS j`, [aksi, uid, toko, kunci, JSON.stringify(muatan)]);
  expect(r.rows[0].j.ok, JSON.stringify(r.rows[0].j)).toBe(true);
  const a = await k.query("SELECT id FROM log_audit WHERE kunci = $1", [kunci]);
  expect(a.rows.length).toBeGreaterThan(0);
  return a.rows.map((x) => x.id as string);
}

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [pemilik, kasir, luar, tanpa] = await Promise.all([masuk(PEMILIK), masuk(KASIR), masuk(LUAR), masuk(TANPA_KLAIM)]);
  dari = new Date((await k.query("SELECT now() AS t")).rows[0].t.getTime() - 1000).toISOString();
  const telepon = () => `021${randomInt(10_000_000, 99_999_999)}`;
  for (let i = 0; i < 3; i++) DITULIS.cv.push(...await tulis("jalankan_aksi", "simpan_toko", PEMILIK, CV, { versi: 1, telepon: telepon() }));
  DITULIS.toko2.push(...await tulis("jalankan_aksi", "simpan_toko", PEMILIK, TOKO2, { versi: 1, telepon: telepon() }));
  for (let i = 0; i < 2; i++) {
    DITULIS.global.push(...await tulis("jalankan_aksi_server", "catat_coba_pin", PEMILIK, CV, { versi: 1, berhasil: true, tujuan_uid: PEMILIK }));
  }
  sampai = new Date((await k.query("SELECT now() AS t")).rows[0].t.getTime() + 1000).toISOString();
}, 120_000);
afterAll(async () => {
  await Promise.all([pemilik, kasir, luar, tanpa].map((p) => p?.tutup()));
  await k?.end();
});

describe("the owner reads the log of the store", () => {
  it("the CV's rows and the rows of no store, never TOKO2's, with the fields the screen shows", async () => {
    const r = await baca(pemilik, {});
    const id = r.map((x) => uuid(x.id));
    for (const x of [...DITULIS.cv, ...DITULIS.global]) expect(id).toContain(x);
    for (const x of DITULIS.toko2) expect(id).not.toContain(x);
    for (const x of r) expect([CV, null]).toContain(uuid(x.tokoId));
    const satu = r.find((x) => uuid(x.id) === DITULIS.cv[0])!;
    expect(satu).toMatchObject({ uid: PEMILIK, aksi: "simpan_toko", tabel: "toko", jalur: "A" });
    expect(uuid(satu.rekamanId)).toBe(CV);
    expect(satu.sebelum).toEqual(expect.objectContaining({ telepon: expect.any(String) }));
    expect(satu.sesudah).toEqual(expect.objectContaining({ telepon: expect.any(String) }));
    const g = r.find((x) => uuid(x.id) === DITULIS.global[0])!;
    expect(g).toMatchObject({ uid: PEMILIK, aksi: "catat_coba_pin", tabel: "rahasia_pengguna", jalur: "S", tokoId: null });
  });

  it("over the whole log too, the CV's read holds no TOKO2 row, and TOKO2's read no CV row", async () => {
    const semua = { dari: "2000-01-01T00:00:00Z", sampai: "2100-01-01T00:00:00Z", tabel: ["toko", "rahasia_pengguna", "pengguna", "harga", "barang"],
      batas: 1000 };
    for (const x of await baca(pemilik, semua)) expect([CV, null]).toContain(uuid(x.tokoId));
    const t2 = await baca(pemilik, { ...semua, toko: TOKO2 });
    for (const x of t2) expect([TOKO2, null]).toContain(uuid(x.tokoId));
    expect(t2.map((x) => uuid(x.id))).toEqual(expect.arrayContaining(DITULIS.toko2));
  });

  it("$tabel filters: only the tables named; an empty list reads nothing", async () => {
    const r = await baca(pemilik, { tabel: ["rahasia_pengguna"] });
    expect(r.length).toBeGreaterThanOrEqual(DITULIS.global.length);
    expect(new Set(r.map((x) => x.tabel))).toEqual(new Set(["rahasia_pengguna"]));
    expect(await baca(pemilik, { tabel: [] })).toEqual([]);
  });

  it("$batas / $lewati page through newest first (waktu DESC, id DESC) with no duplicate and no gap", async () => {
    const utuh = await baca(pemilik, {});
    expect(utuh.length).toBeGreaterThanOrEqual(5);
    for (let i = 1; i < utuh.length; i++) {
      const [a, b] = [utuh[i - 1]!, utuh[i]!];
      const ta = Date.parse(a.waktu), tb = Date.parse(b.waktu);
      expect(ta > tb || (ta === tb && uuid(a.id)! > uuid(b.id)!), `${a.waktu} ${a.id} / ${b.waktu} ${b.id}`).toBe(true);
    }
    const halaman: Baris[] = [];
    for (let lewati = 0; ; lewati += 2) {
      const h = await baca(pemilik, { batas: 2, lewati });
      expect(h.length).toBeLessThanOrEqual(2);
      halaman.push(...h);
      if (h.length < 2) break;
    }
    expect(halaman.map((x) => x.id)).toEqual(utuh.map((x) => x.id));
    expect(new Set(halaman.map((x) => x.id)).size).toBe(halaman.length);
  });
});

describe("who may read it", () => {
  it("a cashier of the store: PERAN_TIDAK_BOLEH", async () => {
    const e = await galat(baca(kasir, {}));
    expect(`${e.code} ${e.message}`).toMatch(DITOLAK);
    expect(e.message).toMatch(/PERAN_TIDAK_BOLEH/);
  });
  it("a non-member (no membership at all; or a CV cashier asking for TOKO2): BUKAN_ANGGOTA", async () => {
    for (const [p, toko] of [[luar, CV], [kasir, TOKO2]] as const) {
      const e = await galat(baca(p, { toko }));
      expect(`${e.code} ${e.message}`).toMatch(DITOLAK);
      expect(e.message).toMatch(/BUKAN_ANGGOTA/);
    }
  });
  it("an account without the pos_anggota claim is refused", async () => {
    const e = await galat(baca(tanpa, {}));
    expect(`${e.code} ${e.message}`).toMatch(DITOLAK);
  });
  it("a call without login is refused", async () => {
    const app = initializeApp({ projectId: PROYEK, apiKey: "demo-key", appId: "demo-app" }, `uji-tanpa-login-${Math.random()}`);
    try {
      const dc = getDataConnect(app, KONEKTOR);
      const [host, port] = (process.env.DATA_CONNECT_EMULATOR_HOST ?? "127.0.0.1:9399").split(":");
      connectDataConnectEmulator(dc, host!, Number(port));
      const e = await galat(executeQuery(queryRef(dc, "LogAudit", { toko: CV, dari, sampai, tabel: TABEL, batas: 10, lewati: 0 }),
        { fetchPolicy: "SERVER_ONLY" }));
      expect(`${e.code} ${e.message}`).toMatch(/unauthorized|unauthenticated|permission[_ -]denied/i);
    } finally {
      await deleteApp(app);
    }
  });
});
