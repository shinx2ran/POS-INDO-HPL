// The count-link functions (spec 7.6; 10.3 tautan-hitung.test.ts): tanganiTautan (the public tautanHitung) and
// tanganiBuatTautan (the signed-in buatTautanHitung) with fake requests against a test database. The portals
// stand in for the server.gql operations: CariTautan, AjukanAksiTautan (a jalur H slip inserted by the writer
// role, as SQL Connect inserts it) and DaftarBarangTautan; BuatTautanServer (a jalur S slip) and TautanDariKunci
// (the same SELECT). Times are the database clock's (the slips' trigger reads now()). Every name is invented.
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { logger } from "firebase-functions/logger";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { type DbUji, PERAN_PENULIS_UJI } from "../../db/tests/hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, SJ, aksiOk, isiUji, kunciBaru } from "../../db/tests/isi-uji.ts";
import { rutin } from "../../db/tests/jual-bantu.ts";
import type { Jawaban } from "@pos/kontrak";
import { muatOk, muatanStok } from "../../db/tests/saldo-bantu.ts";
import { type PermintaanBuatTautan, type PortalBuatTautan, tanganiBuatTautan } from "../src/tautan-buat.ts";
import {
  type BarangTautan, PembatasTautan, type PermintaanTautan, type PortalTautan, hashTautan, ipKlien, tanganiTautan,
} from "../src/tautan-hitung.ts";

const AKAR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
let db: DbUji;
let k: pg.Client;
let penulis: pg.Client;
const PEPPER = randomBytes(32);
/** The project as the runtime gives it at request time ([rev 3.10] decision 240): its origins are
 *  https://pos-uji.web.app and https://pos-uji.firebaseapp.com. */
const ENV = { GCLOUD_PROJECT: "pos-uji" };
const ASAL = ["https://pos-uji.web.app", "https://pos-uji.firebaseapp.com"];
const panggilan: string[] = [];
let portal: PortalTautan;
let portalBuat: PortalBuatTautan;
let op = "";
/** The native SQL of CariTautan in server.gql. */
const SQL_CARI_TAUTAN = (() => {
  const gql = fs.readFileSync(path.join(AKAR, "dataconnect", "connector", "server.gql"), "utf8");
  const blok = gql.slice(gql.indexOf("query CariTautan("));
  const m = /sql:\s*"([^"]+)"/.exec(blok.slice(0, blok.indexOf("\n}")));
  if (!m) throw new Error("CariTautan in server.gql has no native SQL");
  return m[1]!;
})();

const slip = async (aksi: string, uid: string, toko: string, kunci: string, muatan: unknown, jalur: "H" | "S") =>
  (await penulis.query("INSERT INTO permintaan_aksi SELECT * FROM jsonb_populate_record(NULL::permintaan_aksi, $1::jsonb) RETURNING jawaban",
    [JSON.stringify({ id: kunciBaru(), kunci, aksi, toko_id: toko, uid_pemanggil: uid, jalur, muatan, dibuat_pada: "2000-01-01T00:00:00Z" })]))
    .rows[0].jawaban;

beforeAll(async () => {
  db = await isiUji("fungsi_tautan");
  k = db.klien;
  penulis = await db.bukaSebagai(PERAN_PENULIS_UJI);
  portal = {
    // [rev 3.10] (decision 244) the very SQL of server.gql CariTautan, its $1 and $2 as SQL Connect binds them
    async cariTautan(kodeHash, sekarang) {
      panggilan.push("CariTautan");
      const r = await k.query(SQL_CARI_TAUTAN, [kodeHash, sekarang]);
      return r.rows[0] ?? null;
    },
    async ajukanAksiTautan(aksi, uid, toko, kunci, muatan) {
      panggilan.push(`AjukanAksiTautan ${aksi}`);
      return slip(aksi, uid, toko, kunci, muatan, "H");
    },
    async daftarBarangTautan(toko) {
      panggilan.push("DaftarBarangTautan");
      const r = await k.query(`SELECT b.id AS barang_id, b.kode, b.nama, b.kategori,
          coalesce((SELECT json_agg(json_build_object('satuan_jual_id', s.id, 'satuan', s.satuan, 'isi', s.isi::float8) ORDER BY s.urutan)
            FROM satuan_jual s WHERE s.barang_id = b.id AND s.aktif), '[]') AS satuan
        FROM barang b WHERE b.toko_id = $1 AND b.aktif ORDER BY b.kategori, b.kode LIMIT 5000`, [toko]);
      return r.rows as BarangTautan[];
    },
  };
  portalBuat = {
    async buatTautanServer(uid, toko, kunci, muatan) {
      panggilan.push("BuatTautanServer");
      return slip("buat_tautan_hitung", uid, toko, kunci, muatan, "S");
    },
    async tautanDariKunci(uid, toko, kunci) {
      panggilan.push("TautanDariKunci");
      const r = await k.query(`SELECT t.id FROM tautan_hitung t JOIN permintaan_aksi p ON p.id = t.permintaan_aksi_id
        WHERE p.kunci = $3::uuid AND p.toko_id = $2::uuid AND p.uid_pemanggil = $1::text AND p.aksi = 'buat_tautan_hitung'`, [uid, toko, kunci]);
      return r.rows[0]?.id ?? null;
    },
  };
  await muatOk(k, CV, muatanStok([{ kode: "UJI-TRP9", qty: "20", biaya: 150000 }])); // a stock count needs the opening load
  op = (await aksiOk(k, PEMILIK, CV, "mulai_opname", { versi: 1, jenis: "stok", area: ["Gudang", "Toko"], judul: "Opname fungsi uji" },
    { jalur: "T" })).data.stok_opname.id;
});
afterAll(async () => {
  await db?.tutup();
});

const ANGGOTA = (uid: string) => ({ uid, token: { pos_anggota: true } }) as unknown as PermintaanBuatTautan["auth"];
const rahasia = () => randomBytes(32).toString("base64url");
const buat = (uid: string, data: Record<string, unknown> = {}, kunci = kunciBaru()) =>
  tanganiBuatTautan({ auth: ANGGOTA(uid), data: { toko: CV, kunci, stok_opname_id: op, nama_penghitung: "Penghitung Fungsi",
    area: ["Gudang"], hitung_ulang: true, ...data } }, portalBuat, PEPPER, { env: ENV });
/** A new link through the function: its code, read back from the link. */
const tautanBaru = async () => {
  const h = await buat(PEMILIK);
  expect(h.jawaban.ok, h.jawaban.kode).toBe(true);
  return { id: (h.jawaban.data as { tautan_hitung: { id: string } }).tautan_hitung.id, kode: h.tautan!.split("#k=")[1]! };
};
const longgar = () => new PembatasTautan(1e9, 1e9, 1e9);
const minta = (data: Record<string, unknown>, opsi: { pembatas?: PembatasTautan; ip?: string; xff?: string; sekarang?: () => number } = {}) =>
  tanganiTautan({ data, rawRequest: { ip: opsi.ip ?? "203.0.113.1", ...(opsi.xff ? { headers: { "x-forwarded-for": opsi.xff } } : {}) } } as
    PermintaanTautan, portal, PEPPER, { pembatas: opsi.pembatas ?? longgar(), env: ENV, ...(opsi.sekarang ? { sekarang: opsi.sekarang } : {}) });
const baris = (qty = "3", area = "Gudang") => ({ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty, area, diketik_pada: new Date().toISOString() });
const jejak = async () => (await k.query(`SELECT (SELECT count(*) FROM permintaan_aksi)::int AS p, (SELECT count(*) FROM daftar_galat)::int AS g,
  (SELECT count(*) FROM baris_hitung)::int AS b`)).rows[0];

describe("buatTautanHitung (tautan-buat.ts)", () => {
  it("without req.auth -> unauthenticated; without the claim -> permission-denied; a bad body -> invalid-argument", async () => {
    const data = { toko: CV, kunci: kunciBaru(), stok_opname_id: op, nama_penghitung: "X", area: ["Gudang"] };
    await expect(tanganiBuatTautan({ auth: undefined, data }, portalBuat, PEPPER, { env: ENV })).rejects.toMatchObject({ code: "unauthenticated" });
    await expect(tanganiBuatTautan({ auth: { uid: PEMILIK, token: {} } as unknown as PermintaanBuatTautan["auth"], data }, portalBuat, PEPPER,
      { env: ENV })).rejects.toMatchObject({ code: "permission-denied" });
    await expect(buat(PEMILIK, { kode_hash: "a".repeat(64), area: [] })).rejects.toMatchObject({ code: "invalid-argument" });
  });
  it("by a kasir -> the routine's PERAN_TIDAK_BOLEH, and no code", async () => {
    const h = await buat(KASIR);
    expect(h).toEqual({ jawaban: expect.objectContaining({ ok: false, kode: "PERAN_TIDAK_BOLEH" }) });
  });
  it("by the owner: a 43-character base64url code once, in the link on the app's origin; only its hash is stored", async () => {
    const h = await tanganiBuatTautan({ auth: ANGGOTA(PEMILIK), data: { toko: CV, kunci: kunciBaru(), stok_opname_id: op,
      nama_penghitung: "Penghitung Asal", area: ["Toko"], hitung_ulang: true }, rawRequest: { headers: { origin: ASAL[1] } } },
    portalBuat, PEPPER, { env: ENV });
    expect(h.tautan).toMatch(/^https:\/\/pos-uji\.firebaseapp\.com\/hitung#k=[A-Za-z0-9_-]{43}$/);
    const kode = h.tautan!.split("#k=")[1]!;
    const id = (h.jawaban.data as { tautan_hitung: { id: string } }).tautan_hitung.id;
    const t = await k.query("SELECT kode_hash FROM tautan_hitung WHERE id = $1", [id]);
    expect(t.rows[0].kode_hash).toBe(hashTautan(PEPPER, kode));
    const semua = await k.query(`SELECT (SELECT string_agg(muatan::text || coalesce(jawaban::text, ''), ' ') FROM permintaan_aksi) AS p,
      (SELECT string_agg(coalesce(sebelum::text, '') || coalesce(sesudah::text, ''), ' ') FROM log_audit) AS a`);
    expect(JSON.stringify(semua.rows[0])).not.toContain(kode);
    // no Origin header (not a browser): the project's Hosting site
    const tanpa = await tanganiBuatTautan({ auth: ANGGOTA(PEMILIK), data: { toko: CV, kunci: kunciBaru(), stok_opname_id: op,
      nama_penghitung: "Penghitung Lain", area: ["Toko"], hitung_ulang: true } }, portalBuat, PEPPER, { env: ENV });
    expect(tanpa.tautan).toMatch(/^https:\/\/pos-uji\.web\.app\/hitung#k=/);
  });
  it("a resend with the same key (lost answer) -> {tautan_hitung_id, kode_hilang: true} and no code (R-E15)", async () => {
    const kunci = kunciBaru();
    const a = await buat(PEMILIK, {}, kunci);
    expect(a.tautan).toBeDefined();
    const b = await buat(PEMILIK, {}, kunci);
    expect(b).toEqual({ jawaban: expect.objectContaining({ kode: "KUNCI_SUDAH_DIPAKAI" }), kode_hilang: true,
      tautan_hitung_id: (a.jawaban.data as { tautan_hitung: { id: string } }).tautan_hitung.id });
    // the same key from another user finds nothing
    expect(await buat(KASIR, {}, kunci)).toEqual({ jawaban: expect.objectContaining({ ok: false }) });
  });
});

describe("tautanHitung (tautan-hitung.ts)", () => {
  it("buka with a wrong code -> TAUTAN_TIDAK_BERLAKU, no database row", async () => {
    const j0 = await jejak();
    const h = await minta({ metode: "buka", kode: rahasia(), perangkat: rahasia() });
    expect(h).toEqual({ jawaban: expect.objectContaining({ ok: false, kode: "TAUTAN_TIDAK_BERLAKU", rincian: null, aksi: "buka_tautan_hitung" }) });
    expect(await jejak()).toEqual(j0);
  });
  it("buka returns the link and the items of its store only, without price, cost or stock", async () => {
    const t = await tautanBaru();
    const h = await minta({ metode: "buka", kode: t.kode, perangkat: rahasia() });
    expect(h.jawaban).toMatchObject({ ok: true, ulangan: false, data: { tautan: { id: t.id, area: ["Gudang"] } } });
    const cv = (await k.query("SELECT id FROM barang WHERE toko_id = $1 AND aktif ORDER BY id", [CV])).rows.map((x) => x.id);
    expect(h.barang!.map((b) => b.barang_id).sort()).toEqual(cv);
    expect(h.barang!.some((b) => b.barang_id === BRG.cat)).toBe(false); // a TOKO2 item
    for (const b of h.barang!) {
      expect(Object.keys(b).sort()).toEqual(["barang_id", "kategori", "kode", "nama", "satuan"]);
      for (const s of b.satuan) expect(Object.keys(s).sort()).toEqual(["isi", "satuan", "satuan_jual_id"]);
    }
    // a second open of an unused, unbound link works again (a fresh key each time, so _cek_tautan decides)
    expect((await minta({ metode: "buka", kode: t.kode, perangkat: rahasia() })).barang).toBeDefined();
  });
  it("kirim twice with the same key -> one set of rows, the second answer ulangan; a new key -> TAUTAN_SUDAH_DIPAKAI", async () => {
    const t = await tautanBaru();
    const perangkat = rahasia();
    const kunci = kunciBaru();
    const d = { metode: "kirim", kode: t.kode, perangkat, kunci, waktu_kirim_ponsel: new Date().toISOString(), baris: [baris("4"), baris("1")] };
    const a = await minta(d);
    expect(a.jawaban).toMatchObject({ ok: true, data: { jumlah_baris: 2 } });
    const b = await minta(d);
    expect(b.jawaban).toEqual({ ...a.jawaban, ulangan: true });
    expect((await k.query("SELECT count(*)::int AS n FROM baris_hitung WHERE tautan_hitung_id = $1", [t.id])).rows[0].n).toBe(2);
    expect((await minta({ ...d, kunci: kunciBaru() })).jawaban.kode).toBe("TAUTAN_SUDAH_DIPAKAI");
    // the device is stored as its hash only
    const r = await k.query("SELECT perangkat_hash, perangkat_kirim_hash FROM tautan_hitung WHERE id = $1", [t.id]);
    expect(r.rows[0]).toEqual({ perangkat_hash: hashTautan(PEPPER, perangkat), perangkat_kirim_hash: hashTautan(PEPPER, perangkat) });
  });
  it("[rev 3.56] buka answers the server's time as it returns (waktu_server); a refused open has none", async () => {
    const t = await tautanBaru();
    const mulai = Date.now();
    let jam = mulai;
    const sebelum = portal.daftarBarangTautan;
    // the item list takes 40 s: the time answered is the time of the answer, not of the request
    portal.daftarBarangTautan = async (toko) => { jam += 40_000; return sebelum(toko); };
    try {
      const h = await minta({ metode: "buka", kode: t.kode, perangkat: rahasia() }, { sekarang: () => jam });
      expect(h.waktu_server).toBe(new Date(mulai + 40_000).toISOString());
    } finally {
      portal.daftarBarangTautan = sebelum;
    }
    expect(await minta({ metode: "buka", kode: rahasia(), perangkat: rahasia() })).not.toHaveProperty("waktu_server");
  });
  it("[rev 3.56] kirim passes selisih_jam_ms on: the rows are shifted by it, not by the delay; absent stays absent; a bad one is invalid-argument", async () => {
    const t = await tautanBaru();
    const tunda = new Date(Date.now() - 30 * 60_000).toISOString();     // the first press, 30 minutes before this arrival
    const ketik = new Date(Date.now() - 1_000).toISOString();
    const d = { metode: "kirim", kode: t.kode, perangkat: rahasia(), kunci: kunciBaru(), waktu_kirim_ponsel: tunda, selisih_jam_ms: -150_000,
      baris: [{ ...baris("4"), diketik_pada: ketik }] };
    const n = panggilan.length;
    for (const salah of [1.5, "0", 86_400_001]) await expect(minta({ ...d, selisih_jam_ms: salah })).rejects.toMatchObject({ code: "invalid-argument" });
    expect(panggilan.length).toBe(n);
    expect((await minta(d)).jawaban).toMatchObject({ ok: true, peringatan: [] });
    const p = (await k.query("SELECT muatan FROM permintaan_aksi WHERE kunci = $1", [d.kunci])).rows[0].muatan;
    expect(p).toMatchObject({ waktu_kirim_ponsel: tunda, selisih_jam_ms: -150_000 });
    const r = (await k.query("SELECT diketik_pada FROM baris_hitung WHERE tautan_hitung_id = $1", [t.id])).rows[0];
    expect(r.diketik_pada).toEqual(new Date(Date.parse(ketik) - 150_000));
    const t2 = await tautanBaru();
    const { selisih_jam_ms: _s, ...lama } = { ...d, kode: t2.kode, kunci: kunciBaru(), waktu_kirim_ponsel: new Date().toISOString() };
    expect((await minta(lama)).jawaban.ok).toBe(true);
    expect((await k.query("SELECT muatan FROM permintaan_aksi WHERE kunci = $1", [lama.kunci])).rows[0].muatan).not.toHaveProperty("selisih_jam_ms");
  });
  it("has no buat method, and a bad body is invalid-argument with no server operation", async () => {
    const n = panggilan.length;
    await expect(minta({ metode: "buat", kode: rahasia(), perangkat: rahasia() })).rejects.toMatchObject({ code: "invalid-argument" });
    await expect(minta({ metode: "buka", kode: "pendek", perangkat: rahasia() })).rejects.toMatchObject({ code: "invalid-argument" });
    await expect(minta({ metode: "kirim", kode: rahasia(), perangkat: rahasia(), kunci: kunciBaru(), waktu_kirim_ponsel: new Date().toISOString(),
      baris: Array.from({ length: 1501 }, () => baris()) })).rejects.toMatchObject({ code: "invalid-argument" });
    expect(panggilan.length).toBe(n);
  });
  it("11 refusals for one link id -> resource-exhausted for that link (the 11th call), other links still answer (R-E8)", async () => {
    const pembatas = new PembatasTautan(1e9);
    const t = await tautanBaru();
    const perangkat = rahasia();
    const d = { metode: "kirim", kode: t.kode, perangkat, waktu_kirim_ponsel: new Date().toISOString(), baris: [baris("1", "Toko")] };
    for (let i = 0; i < 10; i++) {
      expect((await minta({ ...d, kunci: kunciBaru() }, { pembatas })).jawaban.kode).toBe("BARIS_HITUNG_AREA_LAIN");
    }
    const j0 = await jejak();
    await expect(minta({ ...d, kunci: kunciBaru() }, { pembatas })).rejects.toMatchObject({ code: "resource-exhausted", message: "SIBUK" });
    expect(await jejak()).toEqual(j0);
    const lain = await tautanBaru();
    expect((await minta({ metode: "buka", kode: lain.kode, perangkat }, { pembatas })).jawaban.ok).toBe(true);
  });
  it("6 distinct perangkat on one link -> resource-exhausted (R-E8)", async () => {
    const pembatas = new PembatasTautan(1e9, 1e9);
    const t = await tautanBaru();
    for (let i = 0; i < 5; i++) expect((await minta({ metode: "buka", kode: t.kode, perangkat: rahasia() }, { pembatas })).jawaban.ok).toBe(true);
    await expect(minta({ metode: "buka", kode: t.kode, perangkat: rahasia() }, { pembatas })).rejects.toMatchObject({ code: "resource-exhausted" });
  });
  it("21 failures from one IP in 10 minutes -> resource-exhausted (the 21st call); another IP still answers", async () => {
    const pembatas = new PembatasTautan();
    for (let i = 0; i < 20; i++) {
      expect((await minta({ metode: "buka", kode: rahasia(), perangkat: rahasia() }, { pembatas, ip: "198.51.100.7" })).jawaban.kode)
        .toBe("TAUTAN_TIDAK_BERLAKU");
    }
    await expect(minta({ metode: "buka", kode: rahasia(), perangkat: rahasia() }, { pembatas, ip: "198.51.100.7" }))
      .rejects.toMatchObject({ code: "resource-exhausted" });
    expect((await minta({ metode: "buka", kode: rahasia(), perangkat: rahasia() }, { pembatas, ip: "198.51.100.8" })).jawaban.kode)
      .toBe("TAUTAN_TIDAK_BERLAKU");
    // 15 minutes later the IP answers again
    const jam = Date.now() + 16 * 60_000;
    expect((await tanganiTautan({ data: { metode: "buka", kode: rahasia(), perangkat: rahasia() }, rawRequest: { ip: "198.51.100.7" } } as PermintaanTautan,
      portal, PEPPER, { pembatas, sekarang: () => jam, env: ENV })).jawaban.kode).toBe("TAUTAN_TIDAK_BERLAKU");
  });
  it("[rev 3.10] (decision 244) a withdrawn link is not found: answered like an unknown code, no database row, no items", async () => {
    const t = await tautanBaru();
    await aksiOk(k, PEMILIK, CV, "tarik_tautan_hitung", { versi: 1, tautan_hitung_id: t.id });
    const j0 = await jejak();
    const n = panggilan.length;
    const h = await minta({ metode: "buka", kode: t.kode, perangkat: rahasia() });
    expect(h).toEqual(await minta({ metode: "buka", kode: rahasia(), perangkat: rahasia() }));
    expect(h).toEqual({ jawaban: expect.objectContaining({ ok: false, kode: "TAUTAN_TIDAK_BERLAKU", rincian: null }) });
    expect(panggilan.slice(n)).toEqual(["CariTautan", "CariTautan"]);
    expect(await jejak()).toEqual(j0);
  });
  it("[rev 3.10] (decision 244) a link past its expiry is not found: no database row; before it, found", async () => {
    const t = await tautanBaru();
    const j0 = await jejak();
    const lusa = Date.now() + 2 * 86_400_000;
    const d = { metode: "kirim", kode: t.kode, perangkat: rahasia(), kunci: kunciBaru(), waktu_kirim_ponsel: new Date().toISOString(), baris: [baris("2")] };
    expect(await minta(d, { sekarang: () => lusa })).toEqual({ jawaban: expect.objectContaining({ ok: false, kode: "TAUTAN_TIDAK_BERLAKU",
      rincian: null, kunci: d.kunci }) });
    expect(await jejak()).toEqual(j0);
    expect((await minta({ metode: "buka", kode: t.kode, perangkat: rahasia() })).jawaban.ok).toBe(true);
  });
});

describe("[rev 3.10] (decision 248) CariTautan agrees with _cek_tautan: a dead unused link is an unknown code; a used one replays", () => {
  const tutupOp = (bukaLagi: boolean) => aksiOk(k, PEMILIK, CV, "tutup_hitung_opname", { versi: 1, stok_opname_id: op, buka_lagi: bukaLagi },
    { jalur: "T" });
  const asing = () => minta({ metode: "buka", kode: rahasia(), perangkat: rahasia() });
  it("closed, and after reopening (a 'ditutup' after the link was made): answered like an unknown code, no row; a used link's send replays", async () => {
    const pakai = await tautanBaru();
    const perangkat = rahasia();
    const d = { metode: "kirim", kode: pakai.kode, perangkat, kunci: kunciBaru(), waktu_kirim_ponsel: new Date().toISOString(), baris: [baris("2")] };
    const a = await minta(d);
    expect(a.jawaban.ok, a.jawaban.kode).toBe(true);
    const t = await tautanBaru();
    await tutupOp(false);
    try {
      const j0 = await jejak();
      expect(await minta({ metode: "buka", kode: t.kode, perangkat: rahasia() })).toEqual(await asing());
      expect(await jejak()).toEqual(j0);
      // the used link's lost answer still replays while the count is closed
      expect((await minta(d)).jawaban).toEqual({ ...a.jawaban, ulangan: true });
    } finally {
      await tutupOp(true);
    }
    const j1 = await jejak();
    expect(await minta({ metode: "buka", kode: t.kode, perangkat: rahasia() })).toEqual(await asing());
    expect(await jejak()).toEqual(j1);
    // a link made after the reopening works
    expect((await minta({ metode: "buka", kode: (await tautanBaru()).kode, perangkat: rahasia() })).jawaban.ok).toBe(true);
  });
  it("a store switched off: an unused link is answered like an unknown code, no row", async () => {
    const t = await tautanBaru();
    await rutin(k, () => k.query("UPDATE toko SET aktif = false WHERE id = $1", [CV]));
    try {
      const j0 = await jejak();
      expect(await minta({ metode: "buka", kode: t.kode, perangkat: rahasia() })).toEqual(await asing());
      expect(await jejak()).toEqual(j0);
    } finally {
      await rutin(k, () => k.query("UPDATE toko SET aktif = true WHERE id = $1", [CV]));
    }
  });
  it("a used link's send replays 1 s after the link expired", async () => {
    const t = await tautanBaru();
    const d = { metode: "kirim", kode: t.kode, perangkat: rahasia(), kunci: kunciBaru(), waktu_kirim_ponsel: new Date().toISOString(), baris: [baris("3")] };
    const a = await minta(d);
    expect(a.jawaban.ok, a.jawaban.kode).toBe(true);
    const habis = (await k.query("SELECT kedaluwarsa_pada FROM tautan_hitung WHERE id = $1", [t.id])).rows[0].kedaluwarsa_pada as Date;
    expect((await minta(d, { sekarang: () => habis.getTime() + 1000 })).jawaban).toEqual({ ...a.jawaban, ulangan: true });
  });
});

describe("[rev 3.10] (decision 240) the app's origins, read at request time; fail closed", () => {
  const dataBuat = () => ({ toko: CV, kunci: kunciBaru(), stok_opname_id: op, nama_penghitung: "Penghitung Asal", area: ["Toko"],
    hitung_ulang: true });
  it("without a project (no GCLOUD_PROJECT, no FIREBASE_CONFIG) both functions refuse: failed-precondition, no server operation", async () => {
    const n = panggilan.length;
    await expect(tanganiBuatTautan({ auth: ANGGOTA(PEMILIK), data: dataBuat() }, portalBuat, PEPPER, { env: {} }))
      .rejects.toMatchObject({ code: "failed-precondition" });
    await expect(tanganiTautan({ data: { metode: "buka", kode: rahasia(), perangkat: rahasia() } } as PermintaanTautan, portal, PEPPER,
      { pembatas: longgar(), env: { FIREBASE_CONFIG: "{}" } })).rejects.toMatchObject({ code: "failed-precondition" });
    expect(panggilan.length).toBe(n);
  });
  it("FIREBASE_CONFIG's projectId stands in for GCLOUD_PROJECT", async () => {
    const h = await tanganiBuatTautan({ auth: ANGGOTA(PEMILIK), data: dataBuat(), rawRequest: { headers: { origin: "https://pos-lain.web.app" } } },
      portalBuat, PEPPER, { env: { FIREBASE_CONFIG: JSON.stringify({ projectId: "pos-lain" }) } });
    expect(h.tautan).toMatch(/^https:\/\/pos-lain\.web\.app\/hitung#k=[A-Za-z0-9_-]{43}$/);
  });
  it("a browser Origin that is not the app's is refused by both: permission-denied, no server operation", async () => {
    const n = panggilan.length;
    const jahat = { headers: { origin: "https://jahat.example" } };
    await expect(tanganiBuatTautan({ auth: ANGGOTA(PEMILIK), data: dataBuat(), rawRequest: jahat }, portalBuat, PEPPER, { env: ENV }))
      .rejects.toMatchObject({ code: "permission-denied" });
    await expect(tanganiTautan({ data: { metode: "buka", kode: rahasia(), perangkat: rahasia() }, rawRequest: { ip: "203.0.113.9", ...jahat } } as
      PermintaanTautan, portal, PEPPER, { pembatas: longgar(), env: ENV })).rejects.toMatchObject({ code: "permission-denied" });
    expect(panggilan.length).toBe(n);
    // the app's own origin passes
    expect((await tanganiTautan({ data: { metode: "buka", kode: rahasia(), perangkat: rahasia() },
      rawRequest: { ip: "203.0.113.9", headers: { origin: ASAL[0] } } } as PermintaanTautan, portal, PEPPER, { pembatas: longgar(), env: ENV }))
      .jawaban.kode).toBe("TAUTAN_TIDAK_BERLAKU");
  });
});

describe("what the functions log and reference", () => {
  it("the log lines never contain the code, the device secret or req.data", async () => {
    const tangkap = [vi.spyOn(logger, "info"), vi.spyOn(logger, "warn"), vi.spyOn(logger, "error")];
    try {
      const h = await buat(PEMILIK, { nama_penghitung: "Nama Rahasia Log" });
      const kode = h.tautan!.split("#k=")[1]!;
      const perangkat = rahasia();
      await minta({ metode: "buka", kode, perangkat });
      await minta({ metode: "kirim", kode, perangkat, kunci: kunciBaru(), waktu_kirim_ponsel: new Date().toISOString(), baris: [baris("7")] });
      await minta({ metode: "buka", kode: rahasia(), perangkat });
      const teks = JSON.stringify(tangkap.map((s) => s.mock.calls));
      expect(teks).toContain("\"metode\":\"kirim\"");
      for (const rahasiaTeks of [kode, perangkat, hashTautan(PEPPER, kode), hashTautan(PEPPER, perangkat), "Nama Rahasia Log", BRG.trip]) {
        expect(teks).not.toContain(rahasiaTeks);
      }
    } finally {
      for (const s of tangkap) s.mockRestore();
    }
  });
  // 7.4, 7.6 (review R-E7): each file references only its own server operations
  const OPERASI = fs.readdirSync(path.join(AKAR, "dataconnect", "connector")).filter((f) => f.endsWith(".gql"))
    .flatMap((f) => [...fs.readFileSync(path.join(AKAR, "dataconnect", "connector", f), "utf8").matchAll(/^(?:query|mutation)\s+(\w+)/gm)].map((m) => m[1]!));
  const SRC = path.join(AKAR, "functions", "src");
  const dipakai = (berkas: string) => OPERASI.filter((o) => new RegExp(`\\b${o}\\b`).test(fs.readFileSync(path.join(SRC, berkas), "utf8"))).sort();
  it("tautan-hitung.ts references no operation but CariTautan, AjukanAksiTautan and DaftarBarangTautan", () => {
    expect(OPERASI.length).toBeGreaterThan(40);
    expect(dipakai("tautan-hitung.ts")).toEqual(["AjukanAksiTautan", "CariTautan", "DaftarBarangTautan"]);
  });
  it("tautan-buat.ts references no operation but BuatTautanServer and TautanDariKunci", () => {
    expect(dipakai("tautan-buat.ts")).toEqual(["BuatTautanServer", "TautanDariKunci"]);
  });
  it("AjukanAksiTautan is called from no other file; AjukanAksiServer and AksiLangsungServer from no count-link file", () => {
    const berkas = fs.readdirSync(SRC).filter((f) => f.endsWith(".ts"));
    expect(berkas.filter((f) => /\bAjukanAksiTautan\b/.test(fs.readFileSync(path.join(SRC, f), "utf8")))).toEqual(["tautan-hitung.ts"]);
    expect(berkas.filter((f) => /\b(AjukanAksiServer|AksiLangsungServer)\b/.test(fs.readFileSync(path.join(SRC, f), "utf8")))).toEqual(["pin.ts"]);
  });
});

describe("[rev 3.10] the throttle (decision 243), the client IP (decision 246) and links of an ended count (decision 244)", () => {
  const salah = () => ({ metode: "buka", kode: rahasia(), perangkat: rahasia() });
  const hitung = (nama: string, dari: number) => panggilan.slice(dari).filter((p) => p === nama).length;
  it("200 parallel failing calls from one IP reach the database at most 20 times (the IP's limit); the rest are SIBUK", async () => {
    const pembatas = new PembatasTautan();
    const n = panggilan.length;
    const h = await Promise.allSettled(Array.from({ length: 200 }, () => minta(salah(), { pembatas, ip: "198.51.100.60" })));
    expect(hitung("CariTautan", n)).toBeLessThanOrEqual(20);
    expect(h.filter((x) => x.status === "fulfilled").length).toBeLessThanOrEqual(20);
    expect(h.filter((x) => x.status === "rejected").every((x) => (x as PromiseRejectedResult).reason.message === "SIBUK")).toBe(true);
    await expect(minta(salah(), { pembatas, ip: "198.51.100.60" })).rejects.toMatchObject({ message: "SIBUK" });
  });
  it("200 parallel failing sends on one link from 200 IPs reach the action at most 10 times (the link's limit), at most 2 at a time", async () => {
    const pembatas = new PembatasTautan();
    const t = await tautanBaru();
    const perangkat = rahasia();
    const d = { metode: "kirim", kode: t.kode, perangkat, waktu_kirim_ponsel: new Date().toISOString(), baris: [baris("1", "Toko")] };
    let jalan = 0, puncak = 0;
    const asli = portal.ajukanAksiTautan;
    portal.ajukanAksiTautan = async (...a) => {
      puncak = Math.max(puncak, ++jalan);
      try { return await asli(...a); } finally { jalan--; }
    };
    try {
      const n = panggilan.length;
      const j0 = await jejak();
      await Promise.allSettled(Array.from({ length: 200 }, (_x, i) => minta({ ...d, kunci: kunciBaru() }, { pembatas, ip: `198.51.101.${i}` })));
      expect(hitung("AjukanAksiTautan kirim_hitung", n)).toBeLessThanOrEqual(10);
      expect(puncak).toBeLessThanOrEqual(2);
      expect((await jejak()).p - j0.p).toBeLessThanOrEqual(10);
    } finally {
      portal.ajukanAksiTautan = asli;
    }
  });
  it("after 10,000 other IPs, one IP failing 20 times is still blocked (the throttle map never drops the key it just made)", async () => {
    const pembatas = new PembatasTautan();
    const jam = Date.now();
    for (let i = 0; i < 10_000; i++) pembatas.gagalIp(`10.${i >> 16 & 255}.${i >> 8 & 255}.${i & 255}`, jam);
    for (let i = 0; i < 20; i++) {
      expect((await minta(salah(), { pembatas, ip: "198.51.100.61", sekarang: () => jam })).jawaban.kode).toBe("TAUTAN_TIDAK_BERLAKU");
    }
    await expect(minta(salah(), { pembatas, ip: "198.51.100.61", sekarang: () => jam })).rejects.toMatchObject({ message: "SIBUK" });
  });
  it("successful calls are capped per link: 30 opens, then SIBUK; 10 sends (replays too), then SIBUK", async () => {
    const pembatas = new PembatasTautan();
    const t = await tautanBaru();
    const perangkat = rahasia();
    for (let i = 0; i < 30; i++) expect((await minta({ metode: "buka", kode: t.kode, perangkat }, { pembatas })).jawaban.ok).toBe(true);
    const n = panggilan.length;
    await expect(minta({ metode: "buka", kode: t.kode, perangkat }, { pembatas })).rejects.toMatchObject({ message: "SIBUK" });
    expect(hitung("AjukanAksiTautan buka_tautan_hitung", n)).toBe(0);
    const t2 = await tautanBaru();
    const d = { metode: "kirim", kode: t2.kode, perangkat, kunci: kunciBaru(), waktu_kirim_ponsel: new Date().toISOString(), baris: [baris("5")] };
    for (let i = 0; i < 10; i++) expect((await minta(d, { pembatas })).jawaban.ok).toBe(true);
    await expect(minta(d, { pembatas })).rejects.toMatchObject({ message: "SIBUK" });
  });
  it("the client IP is the rightmost X-Forwarded-For entry: a spoofed leftmost entry does not change the throttle key", async () => {
    const pembatas = new PembatasTautan();
    for (let i = 0; i < 20; i++) {
      const palsu = `192.0.2.${i}`; // a different made-up leftmost entry each time (and the ip Express would take from it)
      expect((await minta(salah(), { pembatas, ip: palsu, xff: `${palsu}, 198.51.100.62` })).jawaban.kode).toBe("TAUTAN_TIDAK_BERLAKU");
    }
    await expect(minta(salah(), { pembatas, ip: "192.0.2.99", xff: "192.0.2.99, 198.51.100.62" })).rejects.toMatchObject({ message: "SIBUK" });
    expect(ipKlien({ ip: "203.0.113.5" })).toBe("203.0.113.5");
    expect(ipKlien({ ip: "1.2.3.4", headers: { "x-forwarded-for": "1.2.3.4, 198.51.100.62" } })).toBe("198.51.100.62");
    expect(ipKlien({ headers: { "x-forwarded-for": ["9.9.9.9", "198.51.100.62"] } })).toBe("198.51.100.62");
    expect(ipKlien(undefined)).toBe("?");
  });
  it("(decision 249) a blocked IP is never dropped from a full map: blocked after 10,000 other IPs fail once", () => {
    const pembatas = new PembatasTautan();
    const jam = Date.now();
    for (let i = 0; i < 20; i++) pembatas.gagalIp("198.51.100.70", jam);
    expect(pembatas.ipDiblok("198.51.100.70", jam)).toBe(true);
    for (let i = 0; i < 10_000; i++) pembatas.gagalIp(`10.${i >> 16 & 255}.${i >> 8 & 255}.${i & 255}`, jam);
    expect(pembatas.ipDiblok("198.51.100.70", jam)).toBe(true);
  });
  it("(decision 249) keys in flight are never dropped; when every key is blocked or in flight a new one is refused (SIBUK, no lookup)", async () => {
    const pembatas = new PembatasTautan(20, 10, 5, 10 * 60_000, 15 * 60_000, 3);
    const jam = Date.now();
    const a = pembatas.masukIp("192.0.2.1", jam);
    expect(a).not.toBeNull();
    for (let i = 0; i < 20; i++) pembatas.gagalIp("192.0.2.2", jam);
    for (let i = 0; i < 20; i++) pembatas.gagalIp("192.0.2.3", jam);
    expect(pembatas.masukIp("192.0.2.4", jam)).toBeNull();
    const n = panggilan.length;
    await expect(minta(salah(), { pembatas, ip: "192.0.2.5", sekarang: () => jam })).rejects.toMatchObject({ message: "SIBUK" });
    expect(panggilan.length).toBe(n);
    // the key in flight was kept: released, it is let in again
    pembatas.keluar(a);
    expect(pembatas.masukIp("192.0.2.1", jam)).not.toBeNull();
  });
  it("(decision 249) a server operation that never answers: GALAT_SISTEM after the timeout, and the link's slots are free again", async () => {
    const pembatas = new PembatasTautan();
    const t = await tautanBaru();
    const perangkat = rahasia();
    const asli = portal.ajukanAksiTautan;
    let masuk = 0;
    let lepas: (j: Jawaban) => void = () => {};
    const gantung = new Promise<Jawaban>((r) => { lepas = r; });
    portal.ajukanAksiTautan = async () => { masuk++; return gantung; };
    const panggil = () => tanganiTautan({ data: { metode: "buka", kode: t.kode, perangkat }, rawRequest: { ip: "198.51.100.80" } } as PermintaanTautan,
      portal, PEPPER, { pembatas, env: ENV, tenggatMs: 50 });
    try {
      const h = await Promise.allSettled([panggil(), panggil()]);
      expect(h.map((x) => x.status === "rejected" && (x.reason as { code: string; message: string }))).toEqual([
        expect.objectContaining({ code: "unavailable", message: "GALAT_SISTEM" }), expect.objectContaining({ code: "unavailable", message: "GALAT_SISTEM" })]);
      // the late answers change nothing: no second release
      lepas({ ok: true, kode: "OK" } as Jawaban);
      await new Promise((r) => setTimeout(r, 10));
      // two hanging calls hold the link's two slots again; a third is SIBUK (the count did not go below zero)
      masuk = 0;
      const tak = new Promise<Jawaban>(() => {});
      portal.ajukanAksiTautan = async () => { masuk++; return tak; };
      const c = Promise.allSettled([panggil(), panggil()]);
      while (masuk < 2) await new Promise((r) => setTimeout(r, 2));
      await expect(panggil()).rejects.toMatchObject({ message: "SIBUK" });
      expect((await c).every((x) => x.status === "rejected")).toBe(true);
    } finally {
      portal.ajukanAksiTautan = asli;
    }
    // freed: the real portal answers
    expect((await tanganiTautan({ data: { metode: "buka", kode: t.kode, perangkat }, rawRequest: { ip: "198.51.100.80" } } as PermintaanTautan,
      portal, PEPPER, { pembatas, env: ENV })).jawaban.ok).toBe(true);
  }, 3000);
  it("(decision 249) an IPv6 client is keyed by its /64: 20 failures over 20 addresses of one /64 block it; another /64 still answers", async () => {
    const pembatas = new PembatasTautan();
    for (let i = 1; i <= 20; i++) {
      expect((await minta(salah(), { pembatas, ip: `2001:db8:aa:1::${i.toString(16)}` })).jawaban.kode).toBe("TAUTAN_TIDAK_BERLAKU");
    }
    await expect(minta(salah(), { pembatas, ip: "2001:db8:aa:1:ffff:1:2:3" })).rejects.toMatchObject({ message: "SIBUK" });
    expect((await minta(salah(), { pembatas, ip: "2001:db8:aa:2::1" })).jawaban.kode).toBe("TAUTAN_TIDAK_BERLAKU");
  });
  it("(decision 249) the key: IPv6 normalised to its /64, IPv4-mapped as IPv4, IPv4 whole, anything else as sent", () => {
    expect(ipKlien({ ip: "2001:DB8:0:1::5" })).toBe("2001:db8:0:1::/64");
    expect(ipKlien({ ip: "2001:db8:0000:0001:0:0:0:9" })).toBe("2001:db8:0:1::/64");
    expect(ipKlien({ ip: "2001:db8::1" })).toBe("2001:db8:0:0::/64");
    expect(ipKlien({ ip: "::" })).toBe("0:0:0:0::/64");
    expect(ipKlien({ headers: { "x-forwarded-for": "9.9.9.9, 2001:db8:5:6:7::8" } })).toBe("2001:db8:5:6::/64");
    expect(ipKlien({ ip: "::ffff:198.51.100.9" })).toBe("198.51.100.9");
    expect(ipKlien({ ip: "::FFFF:198.51.100.9" })).toBe(ipKlien({ ip: "198.51.100.9" }));
    expect(ipKlien({ ip: "198.51.100.9" })).toBe("198.51.100.9");
    for (const x of ["2001:db8::1::2", "2001:db8:zz::1", "1:2:3:4:5:6:7:8:9", "bukan-alamat", "::ffff:300.1.1.1"]) expect(ipKlien({ ip: x })).toBe(x);
  });
  // last: it ends this file's count
  it("a link of an ended count is not found: no database row", async () => {
    const t = await tautanBaru();
    expect((await minta({ metode: "buka", kode: t.kode, perangkat: rahasia() })).jawaban.ok).toBe(true);
    await aksiOk(k, PEMILIK, CV, "batalkan_opname", { versi: 1, stok_opname_id: op, alasan: "Selesai uji fungsi" }, { jalur: "T" });
    const j0 = await jejak();
    expect(await minta({ metode: "buka", kode: t.kode, perangkat: rahasia() }))
      .toEqual({ jawaban: expect.objectContaining({ ok: false, kode: "TAUTAN_TIDAK_BERLAKU", rincian: null }) });
    expect(await jejak()).toEqual(j0);
  });
});
