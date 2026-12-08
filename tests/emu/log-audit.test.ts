// LogAudit (baca.gql, class pemilik): the owner's "Riwayat perubahan" read through the emulator (spec 4.3, 8.1, 10.4).
// The owner of a store gets that store's rows and the rows of no store, never the other store's; a cashier, a senior
// cashier and a consultant are refused PERAN_TIDAK_BOLEH, a non-member and a switched-off member BUKAN_ANGGOTA, an
// account without the claim and a call without login are refused; the $tabel list filters; $batas / $lewati page
// through newest first (waktu DESC, id DESC) without duplicates or gaps. [rev 3.15, decision 285] Rows are read by
// VLogAudit's toko_lihat: a user edit, PIN change or PIN try (toko_id NULL, the store in sesudah.toko_id) shows only
// to the owner of the store where it happened, proved with an owner of TOKO2 only; customer rows show to both.
// posdb keeps its rows between runs, so this file writes its own rows at the real clock (simpan_toko in both stores,
// users, PINs, PIN tries and a customer edit) and reads the time window of this run; the users it needs are made
// once through the actions. Every name here is invented.
import { randomInt, randomUUID } from "node:crypto";
import { deleteApp, initializeApp } from "firebase/app";
import { connectDataConnectEmulator, executeQuery, getDataConnect, queryRef } from "firebase/data-connect";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { normalUuid } from "../../packages/kontrak/src/index.ts";
import { CV, KASIR, KONSULTAN, LUAR, PEMILIK, SENIOR, TOKO2, W0, aksiOk, kunciBaru } from "../../db/tests/isi-uji.ts";
import { KONEKTOR, PROYEK, type Perangkat, TANPA_KLAIM, galat, klienPosdb, kueri, masuk, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
let pemilik: Perangkat;
let kasir: Perangkat;
let luar: Perangkat;
let tanpa: Perangkat;
let senior: Perangkat;
let konsultan: Perangkat;
let dua: Perangkat;
let nonaktif: Perangkat;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
interface Baris { id: string; waktu: string; uid: string; aksi: string; tabel: string; rekamanId: string; sebelum: unknown; sesudah: unknown;
  jalur: string; tokoId: string | null; tokoLihat: string | null }

const DITOLAK = /unauthorized|permission[_ -]denied/i;
const TABEL = ["toko", "rahasia_pengguna"];
/** Every table this file writes rows of. */
const TABEL_SEMUA = ["toko", "rahasia_pengguna", "pengguna", "pelanggan"];
/** The owner of TOKO2 only; a cashier of the CV only (whose user row and PIN the CV's owner changes); a CV owner
 *  whose membership is switched off; the customer this file edits (shared by both stores). */
const DUA = "uid-pemilik-dua-log", KASIR_LOG = "uid-kasir-cv-log", NONAKTIF = "uid-pemilik-nonaktif-log", KODE_PLG = "PLG-LOG-UJI";
/** A PIN hash as the server function makes it (invented): 'v1$' + 22-char salt + '$' + 43-char hash. */
const HASH_PIN = (c: string) => `v1$${c.repeat(22)}$${c.repeat(43)}`;
/** The window of this run: from just before the first write to just after the last. */
let dari = "", sampai = "";
/** The ids of the rows this file wrote, per store (null: no store). global: PIN tries in the CV (toko_id NULL);
 *  cvPengguna / duaPengguna: user edits, PIN changes and PIN tries made in the CV / in TOKO2 (toko_id NULL, the
 *  store in sesudah.toko_id); pelanggan: customer edits (no store anywhere). */
const DITULIS: { cv: string[]; toko2: string[]; global: string[]; cvPengguna: string[]; duaPengguna: string[]; pelanggan: string[] } =
  { cv: [], toko2: [], global: [], cvPengguna: [], duaPengguna: [], pelanggan: [] };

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

/** Setup through the actions at the seeding time (jalur T), as keranjang.test.ts does. */
const siapkan = (uid: string, toko: string, aksi: string, muatan: unknown) => aksiOk(k, uid, toko, aksi, muatan, { waktu: W0, kunci: randomUUID() });
/** The user `uid` exists and holds exactly (peran, aktif) in `toko`; made once on posdb by the CV / TOKO2 owner. */
async function pastikanAnggota(uid: string, nama: string, toko: string, peran: string, aktif: boolean): Promise<void> {
  if ((await k.query("SELECT 1 FROM pengguna WHERE uid = $1", [uid])).rowCount === 0) {
    await siapkan(PEMILIK, toko, "simpan_pengguna", { versi: 1, uid, nama });
  }
  const a = await k.query("SELECT peran, aktif FROM keanggotaan_toko WHERE pengguna_uid = $1 AND toko_id = $2", [uid, toko]);
  if (a.rows[0]?.peran !== peran || a.rows[0]?.aktif !== aktif) {
    await siapkan(PEMILIK, toko, "ubah_keanggotaan", { versi: 1, pengguna_uid: uid, peran, aktif });
  }
}

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAnggota(DUA, "Pemilik Dua Log Uji", TOKO2, "pemilik", true);
  await pastikanAnggota(KASIR_LOG, "Kasir Log Uji", CV, "kasir", true);
  await pastikanAnggota(NONAKTIF, "Pemilik Nonaktif Log Uji", CV, "pemilik", false);
  // the one-store owner and the cashier are members of one store only
  expect((await k.query("SELECT toko_id FROM keanggotaan_toko WHERE pengguna_uid = $1", [DUA])).rows.map((x) => x.toko_id)).toEqual([TOKO2]);
  expect((await k.query("SELECT toko_id FROM keanggotaan_toko WHERE pengguna_uid = $1", [KASIR_LOG])).rows.map((x) => x.toko_id)).toEqual([CV]);
  let plg = (await k.query("SELECT id FROM pelanggan WHERE kode = $1", [KODE_PLG])).rows[0]?.id as string | undefined;
  if (!plg) {
    plg = (await siapkan(PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode: KODE_PLG, nama: "Toko Bangunan Log Uji",
      jenis: "tukang", orang_badan: "orang_pribadi", telepon: "081200000077" } })).data.pelanggan.id as string;
  }
  await pastikanAkun([DUA, KASIR_LOG, NONAKTIF]);
  [pemilik, kasir, luar, tanpa, senior, konsultan, dua, nonaktif] = await Promise.all([masuk(PEMILIK), masuk(KASIR), masuk(LUAR),
    masuk(TANPA_KLAIM), masuk(SENIOR), masuk(KONSULTAN), masuk(DUA), masuk(NONAKTIF)]);
  dari = new Date((await k.query("SELECT now() AS t")).rows[0].t.getTime() - 1000).toISOString();
  const telepon = () => `021${randomInt(10_000_000, 99_999_999)}`;
  const nama = (dasar: string) => `${dasar} ${randomInt(1000, 9999)}`;
  for (let i = 0; i < 3; i++) DITULIS.cv.push(...await tulis("jalankan_aksi", "simpan_toko", PEMILIK, CV, { versi: 1, telepon: telepon() }));
  DITULIS.toko2.push(...await tulis("jalankan_aksi", "simpan_toko", PEMILIK, TOKO2, { versi: 1, telepon: telepon() }));
  for (let i = 0; i < 2; i++) {
    DITULIS.global.push(...await tulis("jalankan_aksi_server", "catat_coba_pin", PEMILIK, CV, { versi: 1, berhasil: true, tujuan_uid: PEMILIK }));
  }
  // in the CV: its owner renames the CV cashier and sets the cashier's PIN; the cashier tries the owner's PIN
  DITULIS.cvPengguna.push(...await tulis("jalankan_aksi_server", "simpan_pengguna", PEMILIK, CV, { versi: 1, uid: KASIR_LOG, nama: nama("Kasir Log Uji") }));
  DITULIS.cvPengguna.push(...await tulis("jalankan_aksi_server", "simpan_pin", PEMILIK, CV, { versi: 1, pin_hash: HASH_PIN("k"), pengguna_uid: KASIR_LOG }));
  DITULIS.cvPengguna.push(...await tulis("jalankan_aksi_server", "catat_coba_pin", KASIR_LOG, CV, { versi: 1, berhasil: true, tujuan_uid: PEMILIK }));
  // in TOKO2: its own owner renames themself, sets their PIN and tries it
  DITULIS.duaPengguna.push(...await tulis("jalankan_aksi_server", "simpan_pengguna", DUA, TOKO2, { versi: 1, uid: DUA, nama: nama("Pemilik Dua Log Uji") }));
  DITULIS.duaPengguna.push(...await tulis("jalankan_aksi_server", "simpan_pin", DUA, TOKO2, { versi: 1, pin_hash: HASH_PIN("d") }));
  DITULIS.duaPengguna.push(...await tulis("jalankan_aksi_server", "catat_coba_pin", DUA, TOKO2, { versi: 1, berhasil: true, tujuan_uid: DUA }));
  // a customer edit, sent in the CV: the customer master is shared, the row names no store
  DITULIS.pelanggan.push(...await tulis("jalankan_aksi", "simpan_pelanggan", PEMILIK, CV, { versi: 1, pelanggan: { id: plg, alamat: `Jl. Log Uji ${randomInt(1, 999)}` } }));
  sampai = new Date((await k.query("SELECT now() AS t")).rows[0].t.getTime() + 1000).toISOString();
}, 120_000);
afterAll(async () => {
  await Promise.all([pemilik, kasir, luar, tanpa, senior, konsultan, dua, nonaktif].map((p) => p?.tutup()));
  await k?.end();
});

describe("the owner reads the log of the store", () => {
  it("the CV's rows and the rows of no store, never TOKO2's, with the fields the screen shows", async () => {
    const r = await baca(pemilik, {});
    const id = r.map((x) => uuid(x.id));
    for (const x of [...DITULIS.cv, ...DITULIS.global]) expect(id).toContain(x);
    for (const x of DITULIS.toko2) expect(id).not.toContain(x);
    for (const x of r) expect([CV, null]).toContain(uuid(x.tokoId));
    for (const x of r) expect([CV, null]).toContain(uuid(x.tokoLihat));
    const satu = r.find((x) => uuid(x.id) === DITULIS.cv[0])!;
    expect(satu).toMatchObject({ uid: PEMILIK, aksi: "simpan_toko", tabel: "toko", jalur: "A" });
    expect(uuid(satu.rekamanId)).toBe(CV);
    expect(satu.sebelum).toEqual(expect.objectContaining({ telepon: expect.any(String) }));
    expect(satu.sesudah).toEqual(expect.objectContaining({ telepon: expect.any(String) }));
    const g = r.find((x) => uuid(x.id) === DITULIS.global[0])!;
    expect(g).toMatchObject({ uid: PEMILIK, aksi: "catat_coba_pin", tabel: "rahasia_pengguna", jalur: "S", tokoId: null });
    expect(uuid(g.tokoLihat)).toBe(CV);
  });

  it("over the whole log too, the CV's read holds no TOKO2 row, and TOKO2's read no CV row", async () => {
    const semua = { dari: "2000-01-01T00:00:00Z", sampai: "2100-01-01T00:00:00Z", tabel: ["toko", "rahasia_pengguna", "pengguna", "harga", "barang"],
      batas: 1000 };
    /** A row read for `toko`: of that store or of none, and a row with a store is seen by that store. */
    const milik = (x: Baris, toko: string) => {
      expect([toko, null]).toContain(uuid(x.tokoId));
      expect([toko, null]).toContain(uuid(x.tokoLihat));
      if (x.tokoId !== null) expect(uuid(x.tokoLihat)).toBe(uuid(x.tokoId));
    };
    for (const x of await baca(pemilik, semua)) milik(x, CV);
    const t2 = await baca(pemilik, { ...semua, toko: TOKO2 });
    for (const x of t2) milik(x, TOKO2);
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

describe("[rev 3.15] an owner of one store only (decision 285)", () => {
  /** The rows of this run the TOKO2-only owner reads for TOKO2, every table this file writes. */
  const bacaDua = () => baca(dua, { toko: TOKO2, tabel: TABEL_SEMUA, batas: 1000 });

  it("the setup wrote one row per call where expected", () => {
    expect([DITULIS.cvPengguna.length, DITULIS.duaPengguna.length, DITULIS.pelanggan.length]).toEqual([3, 3, 1]);
  });

  it("does not get the CV's user edit, PIN change or PIN tries; gets TOKO2's own and its store's rows", async () => {
    const r = await bacaDua();
    const id = r.map((x) => uuid(x.id));
    for (const x of [...DITULIS.cvPengguna, ...DITULIS.global, ...DITULIS.cv]) expect(id).not.toContain(x);
    for (const x of [...DITULIS.duaPengguna, ...DITULIS.toko2]) expect(id).toContain(x);
    for (const x of r) expect([TOKO2, null]).toContain(uuid(x.tokoLihat));
    // the user and PIN rows are global (toko_id NULL); the store they show to is the one inside the JSON
    for (const x of r.filter((y) => DITULIS.duaPengguna.includes(String(uuid(y.id))))) {
      expect([x.tokoId, uuid(x.tokoLihat), uuid((x.sesudah as J).toko_id)]).toEqual([null, TOKO2, TOKO2]);
    }
    expect(new Set(r.filter((y) => DITULIS.duaPengguna.includes(String(uuid(y.id)))).map((y) => y.aksi)))
      .toEqual(new Set(["simpan_pengguna", "simpan_pin", "catat_coba_pin"]));
  });

  it("gets the customer rows (the master both stores share), as the CV's owner does", async () => {
    const r = await bacaDua();
    const p = r.find((x) => uuid(x.id) === DITULIS.pelanggan[0])!;
    expect(p).toMatchObject({ aksi: "simpan_pelanggan", tabel: "pelanggan", tokoId: null, tokoLihat: null });
    const cv = await baca(pemilik, { tabel: TABEL_SEMUA, batas: 1000 });
    expect(cv.map((x) => uuid(x.id))).toContain(DITULIS.pelanggan[0]);
  });

  it("the CV's owner does not get TOKO2's user edit, PIN change or PIN tries, and gets the CV's", async () => {
    const id = (await baca(pemilik, { tabel: TABEL_SEMUA, batas: 1000 })).map((x) => uuid(x.id));
    for (const x of DITULIS.duaPengguna) expect(id).not.toContain(x);
    for (const x of DITULIS.cvPengguna) expect(id).toContain(x);
  });

  it("asking for the CV, where they are no member: BUKAN_ANGGOTA", async () => {
    const e = await galat(baca(dua, { toko: CV, tabel: TABEL_SEMUA }));
    expect(`${e.code} ${e.message}`).toMatch(DITOLAK);
    expect(e.message).toMatch(/BUKAN_ANGGOTA/);
  });
});

describe("who may read it", () => {
  it.each([["a senior cashier", () => senior], ["a consultant", () => konsultan]] as const)("%s of the store: PERAN_TIDAK_BOLEH", async (_n, p) => {
    const e = await galat(baca(p(), {}));
    expect(`${e.code} ${e.message}`).toMatch(DITOLAK);
    expect(e.message).toMatch(/PERAN_TIDAK_BOLEH/);
  });
  it("an owner whose membership is switched off: BUKAN_ANGGOTA", async () => {
    const e = await galat(baca(nonaktif, {}));
    expect(`${e.code} ${e.message}`).toMatch(DITOLAK);
    expect(e.message).toMatch(/BUKAN_ANGGOTA/);
  });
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
