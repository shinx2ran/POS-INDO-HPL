// [rev 3.28] The twin link (spec 2.3.7 barang.kembaran_id, 4.5 simpan_barang / impor_barang, decision 300; 10.2
// kembaran.test.ts): an item of one store names the item of the other store that sells the same goods once its own
// stock is gone. Set, kept and removed by a pemilik of both stores; rules (a)-(d) and one twin per item; no answer
// tells a pemilik of one store whether a code exists in the other; the pair keeps its base unit and fraction switch;
// replay, audit, and the catalogue (VKatalog and the KatalogKasirSejak filter). Every name and code is invented.
import { readFileSync } from "node:fs";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type DbUji, PERAN_PENULIS_UJI } from "./hitung-bantu.ts";
import { CV, KASIR, PEMILIK, TOKO2, aksi, aksiOk, hitungBaris, isiUji, kunciBaru } from "./isi-uji.ts";
import { bacaView } from "./saldo-bantu.ts";

const VKATALOG = /type VKatalog @view\(sql: """([\s\S]*?)"""\)/.exec(
  readFileSync(new URL("../../dataconnect/schema/schema.gql", import.meta.url), "utf8"))![1]!;

let db: DbUji;
let k: pg.Client;
/** a pemilik of the CV only, and a pemilik of Toko kedua only */
const PEMILIK_CV = "uid-pemilik-cv-kmb", PEMILIK_T2 = "uid-pemilik-t2-kmb";
/** item ids by code */
const ID: Record<string, string> = {};

type Baris = Record<string, unknown>;
const baru = (kode: string, lain: Baris = {}, satuan: unknown[] = [{ satuan: "lembar", isi: "1" }, { satuan: "dus", isi: "10" }]) => ({
  versi: 1, barang: { id: null, kode, nama: `Barang Kembar ${kode}`, kategori: "Uji Kembar", satuan_dasar: "lembar", ...lain }, satuan,
});
const ubah = (kode: string, lain: Baris) => ({ versi: 1, barang: { id: ID[kode], ...lain } });
const simpan = (uid: string, toko: string, kode: string, lain: Baris, kunci?: string) =>
  aksi(k, uid, toko, "simpan_barang", ubah(kode, lain), kunci ? { kunci } : {});
const kembaranDari = async (kode: string): Promise<string | null> =>
  (await k.query("SELECT kembaran_id FROM barang WHERE id = $1", [ID[kode]])).rows[0].kembaran_id;

beforeAll(async () => {
  db = await isiUji("kembaran");
  k = db.klien;
  for (const [uid, nama] of [[PEMILIK_CV, "Pemilik CV Kembar"], [PEMILIK_T2, "Pemilik Dua Kembar"]]) {
    await aksiOk(k, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid, nama }, { jalur: "T" });
  }
  await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: PEMILIK_CV, peran: "pemilik" });
  await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: PEMILIK_T2, peran: "pemilik" });
  const barang: [string, string, Baris][] = [
    // the CV's items
    [CV, "KMB-1", {}], [CV, "KMB-2", {}], [CV, "KMB-6", {}], [CV, "KMB-7", {}], [CV, "KMB-8", {}], [CV, "KMB-C", {}],
    [CV, "KMB-M", { satuan_dasar: "meter" }], [CV, "KMB-L", { qty_pecahan_boleh: true }],
    // Toko kedua's (old stock)
    [TOKO2, "KMB-1-P", {}], [TOKO2, "KMB-2-P", {}], [TOKO2, "KMB-3-P", {}], [TOKO2, "KMB-7-P", {}], [TOKO2, "KMB-8-P", {}],
    [TOKO2, "KMB-T2", {}], [TOKO2, "KMB-T2B", {}],
  ];
  for (const [toko, kode, lain] of barang) {
    const satuan = lain.satuan_dasar === "meter" ? [{ satuan: "meter", isi: "1" }] : undefined;
    const j = await aksiOk(k, PEMILIK, toko, "simpan_barang", satuan ? baru(kode, lain, satuan) : baru(kode, lain));
    ID[kode] = j.data.barang.id;
  }
});
afterAll(async () => {
  await db?.tutup();
});

describe("simpan_barang sets, keeps and removes the twin (pemilik of both stores)", () => {
  it("a code (without case) sets it, an absent key keeps it, the same code again writes nothing, null removes it; each change is the item's audit row", async () => {
    const j = await aksiOk(k, PEMILIK, TOKO2, "simpan_barang", ubah("KMB-1-P", { kembaran_kode: " kmb-1 " }));
    expect(j.data.barang).toMatchObject({ id: ID["KMB-1-P"], kembaran_id: ID["KMB-1"] });
    const audit = await k.query(`SELECT toko_id, tabel, rekaman_id, sebelum, sesudah FROM log_audit
      WHERE permintaan_aksi_id = (SELECT id FROM permintaan_aksi WHERE kunci = $1)`, [j.kunci]);
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0]).toMatchObject({ toko_id: TOKO2, tabel: "barang", rekaman_id: ID["KMB-1-P"] });
    expect(audit.rows[0].sebelum.kembaran_id).toBeNull();
    expect(audit.rows[0].sesudah.kembaran_id).toBe(ID["KMB-1"]);

    const n = await hitungBaris(k, "log_audit");
    await aksiOk(k, PEMILIK, TOKO2, "simpan_barang", ubah("KMB-1-P", { kembaran_kode: "KMB-1" }));
    expect(await hitungBaris(k, "log_audit")).toBe(n);
    const lain = await aksiOk(k, PEMILIK, TOKO2, "simpan_barang", ubah("KMB-1-P", { nama: "Barang Kembar Lama" }));
    expect(lain.data.barang).toMatchObject({ nama: "Barang Kembar Lama", kembaran_id: ID["KMB-1"] });

    const h = await aksiOk(k, PEMILIK, TOKO2, "simpan_barang", ubah("KMB-1-P", { kembaran_kode: null }));
    expect(h.data.barang.kembaran_id).toBeNull();
    const a2 = await k.query(`SELECT sebelum, sesudah FROM log_audit WHERE permintaan_aksi_id = (SELECT id FROM permintaan_aksi WHERE kunci = $1)`, [h.kunci]);
    expect(a2.rows.map((r) => [r.sebelum.kembaran_id, r.sesudah.kembaran_id])).toEqual([[ID["KMB-1"], null]]);
    // a blank code removes it too; then set it again for the tests below
    await aksiOk(k, PEMILIK, TOKO2, "simpan_barang", ubah("KMB-1-P", { kembaran_kode: "KMB-1" }));
    await aksiOk(k, PEMILIK, TOKO2, "simpan_barang", ubah("KMB-1-P", { kembaran_kode: "  " }));
    expect(await kembaranDari("KMB-1-P")).toBeNull();
    await aksiOk(k, PEMILIK, TOKO2, "simpan_barang", ubah("KMB-1-P", { kembaran_kode: "KMB-1" }));
    expect(await kembaranDari("KMB-1-P")).toBe(ID["KMB-1"]);
  });

  it("a new item names its twin in the same call; the link may also point from the CV to Toko kedua (any other store)", async () => {
    const j = await aksiOk(k, PEMILIK, TOKO2, "simpan_barang", baru("KMB-4-P", { kembaran_kode: "KMB-2" }));
    ID["KMB-4-P"] = j.data.barang.id;
    expect(j.data.barang).toMatchObject({ toko_id: TOKO2, kembaran_id: ID["KMB-2"] });
    const c = await aksiOk(k, PEMILIK, CV, "simpan_barang", ubah("KMB-C", { kembaran_kode: "KMB-T2" }));
    expect(c.data.barang.kembaran_id).toBe(ID["KMB-T2"]);
  });

  const tolak = (sebab: string) => ({ kode: "KEMBARAN_TIDAK_VALID", rincian: { kolom: "barang.kembaran_kode", sebab } });
  it.each([
    ["(a) the item itself", "KMB-3-P", "diri_sendiri"],
    ["(b) an item of the same store", "KMB-T2B", "toko_sama"],
    ["(c) another base unit", "KMB-M", "satuan"],
    ["(c) the same base unit, another fraction switch", "KMB-L", "satuan"],
    ["(d) a twin that names a twin of its own", "KMB-C", "berantai"],
    ["one twin per item: KMB-2 is already KMB-4-P's twin", "KMB-2", "sudah_dipakai"],
    ["a code that exists nowhere (the caller owns every store)", "KMB-TIDAK-ADA", "tidak_ditemukan"],
  ])("%s is KEMBARAN_TIDAK_VALID; nothing is written", async (_n, kode, sebab) => {
    const j = await simpan(PEMILIK, TOKO2, "KMB-3-P", { kembaran_kode: kode });
    expect(j).toMatchObject(tolak(sebab));
    expect(j.pesan).toBe("Barang kembaran tidak valid");
    expect(await kembaranDari("KMB-3-P")).toBeNull();
  });
  it("(d) an item that is somebody's twin names no twin itself (KMB-T2 is KMB-C's twin)", async () => {
    expect(await simpan(PEMILIK, TOKO2, "KMB-T2", { kembaran_kode: "KMB-6" })).toMatchObject(tolak("berantai"));
    // nor may the CV item named by KMB-1-P name one
    expect(await simpan(PEMILIK, CV, "KMB-1", { kembaran_kode: "KMB-3-P" })).toMatchObject(tolak("berantai"));
  });
  it("a code of the wrong shape is MUATAN_TIDAK_VALID", async () => {
    for (const kode of [5, "KMB 1", "X".repeat(21)]) {
      expect(await simpan(PEMILIK, TOKO2, "KMB-3-P", { kembaran_kode: kode })).toMatchObject(
        { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "barang.kembaran_kode" } });
    }
  });
});

describe("who may set it", () => {
  const ringkas = (j: { ok: boolean; kode: string; pesan: string; rincian: unknown }) => ({ ok: j.ok, kode: j.kode, pesan: j.pesan, rincian: j.rincian });
  it("a pemilik of Toko kedua only: the CV's code and a code that exists nowhere get the very same answer", async () => {
    const ada = await simpan(PEMILIK_T2, TOKO2, "KMB-7-P", { kembaran_kode: "KMB-7" });
    const tiada = await simpan(PEMILIK_T2, TOKO2, "KMB-7-P", { kembaran_kode: "KMB-7X" });
    expect(ringkas(ada)).toEqual({ ok: false, kode: "PERAN_TIDAK_BOLEH", pesan: "Peran Anda tidak boleh melakukan ini",
      rincian: { kolom: "barang.kembaran_kode" } });
    expect(ringkas(tiada)).toEqual(ringkas(ada));
    expect(await kembaranDari("KMB-7-P")).toBeNull();
    // the caller's own store's item is answered by the rules (it tells nothing about the other store)
    expect(await simpan(PEMILIK_T2, TOKO2, "KMB-7-P", { kembaran_kode: "KMB-T2B" })).toMatchObject(tolak2("toko_sama"));
  });
  it("a pemilik of the CV only, from the CV: the same answer for Toko kedua's code and for an unknown one", async () => {
    const ada = await simpan(PEMILIK_CV, CV, "KMB-8", { kembaran_kode: "KMB-8-P" });
    const tiada = await simpan(PEMILIK_CV, CV, "KMB-8", { kembaran_kode: "KMB-8-Q" });
    expect(ringkas(ada)).toEqual({ ok: false, kode: "PERAN_TIDAK_BOLEH", pesan: "Peran Anda tidak boleh melakukan ini",
      rincian: { kolom: "barang.kembaran_kode" } });
    expect(ringkas(tiada)).toEqual(ringkas(ada));
    expect(await kembaranDari("KMB-8")).toBeNull();
  });
  it("a pemilik of one store may neither remove nor move a link to the other store's item; other fields still save", async () => {
    expect(ringkas(await simpan(PEMILIK_T2, TOKO2, "KMB-1-P", { kembaran_kode: null })))
      .toEqual({ ok: false, kode: "PERAN_TIDAK_BOLEH", pesan: "Peran Anda tidak boleh melakukan ini", rincian: { kolom: "barang.kembaran_kode" } });
    expect((await simpan(PEMILIK_T2, TOKO2, "KMB-1-P", { kembaran_kode: "KMB-T2B" })).kode).toBe("PERAN_TIDAK_BOLEH");
    expect(await kembaranDari("KMB-1-P")).toBe(ID["KMB-1"]);
    const j = await simpan(PEMILIK_T2, TOKO2, "KMB-1-P", { nama: "Barang Kembar Lama Dua" });
    expect(j.ok).toBe(true);
    expect(j.data.barang.kembaran_id).toBe(ID["KMB-1"]);
  });
  it("a kasir is refused (simpan_barang is the owner's)", async () => {
    const j = await aksi(k, KASIR, CV, "simpan_barang", ubah("KMB-6", { kembaran_kode: "KMB-3-P" }));
    expect(j.kode).toBe("PERAN_TIDAK_BOLEH");
    expect(await kembaranDari("KMB-6")).toBeNull();
  });
});
const tolak2 = (sebab: string) => ({ kode: "KEMBARAN_TIDAK_VALID", rincian: { kolom: "barang.kembaran_kode", sebab } });

describe("a linked pair keeps its base unit and fraction switch", () => {
  it.each([
    ["the CV item's base unit", CV, "KMB-1", { satuan_dasar: "pcs" }, "barang.satuan_dasar"],
    ["the CV item's fraction switch", CV, "KMB-1", { qty_pecahan_boleh: true }, "barang.qty_pecahan_boleh"],
    ["the Toko kedua item's base unit", TOKO2, "KMB-1-P", { satuan_dasar: "pcs" }, "barang.satuan_dasar"],
    ["the Toko kedua item's fraction switch", TOKO2, "KMB-1-P", { qty_pecahan_boleh: true }, "barang.qty_pecahan_boleh"],
  ])("%s may not change while linked", async (_n, toko, kode, lain, kolom) => {
    expect(await simpan(PEMILIK, toko, kode, lain)).toMatchObject({ kode: "KEMBARAN_TIDAK_VALID", rincian: { kolom, sebab: "satuan" } });
  });
  it("removing the link in the same call lets the unit change; the pair can then not be linked again until they match", async () => {
    const j = await aksiOk(k, PEMILIK, TOKO2, "simpan_barang", ubah("KMB-2-P", { satuan_dasar: "pcs" }));
    expect(j.data.barang.satuan_dasar).toBe("pcs"); // not linked: free to change
    expect(await simpan(PEMILIK, TOKO2, "KMB-2-P", { kembaran_kode: "KMB-6" })).toMatchObject(tolak2("satuan"));
    // KMB-4-P -> KMB-2: removing and changing in one call
    const h = await aksiOk(k, PEMILIK, TOKO2, "simpan_barang", ubah("KMB-4-P", { kembaran_kode: null, qty_pecahan_boleh: true }));
    expect(h.data.barang).toMatchObject({ kembaran_id: null, qty_pecahan_boleh: true });
    const c = await aksiOk(k, PEMILIK, CV, "simpan_barang", ubah("KMB-2", { qty_pecahan_boleh: true })); // KMB-2 is free again
    expect(c.data.barang.qty_pecahan_boleh).toBe(true);
    const lagi = await aksiOk(k, PEMILIK, TOKO2, "simpan_barang", ubah("KMB-4-P", { kembaran_kode: "KMB-2" }));
    expect(lagi.data.barang.kembaran_id).toBe(ID["KMB-2"]);
  });
});

describe("replay", () => {
  it("the same request key and payload gives the same answer, marked ulangan, and changes no item or audit row", async () => {
    const kunci = kunciBaru();
    const m = ubah("KMB-3-P", { kembaran_kode: "KMB-6" });
    const a = await aksi(k, PEMILIK, TOKO2, "simpan_barang", m, { kunci });
    expect(a.ok).toBe(true);
    expect(a.data.barang.kembaran_id).toBe(ID["KMB-6"]);
    const n = [await hitungBaris(k, "log_audit"), (await k.query("SELECT diubah_pada::text AS t FROM barang WHERE id = $1", [ID["KMB-3-P"]])).rows[0].t];
    const b = await aksi(k, PEMILIK, TOKO2, "simpan_barang", m, { kunci });
    expect(b).toMatchObject({ ok: true, ulangan: true, kunci });
    expect(b.data).toEqual(a.data);
    expect([await hitungBaris(k, "log_audit"), (await k.query("SELECT diubah_pada::text AS t FROM barang WHERE id = $1", [ID["KMB-3-P"]])).rows[0].t]).toEqual(n);
    // the same key with another payload is KUNCI_SUDAH_DIPAKAI
    expect((await aksi(k, PEMILIK, TOKO2, "simpan_barang", ubah("KMB-3-P", { kembaran_kode: null }), { kunci })).kode).toBe("KUNCI_SUDAH_DIPAKAI");
    expect(await kembaranDari("KMB-3-P")).toBe(ID["KMB-6"]);
  });
});

describe("the catalogue (8.3 VKatalog, 8.5.2 KatalogKasirSejak)", () => {
  // KatalogKasirSejak's filter (8.2: tokoId, diubahTerakhir > $sejak) on the view's SQL; times as text, so microseconds survive
  const sejakFilter = async (toko: string, sejak: string) =>
    (await bacaView(k, "VKatalog", "toko_id = $1 AND diubah_terakhir > $2::timestamptz", [toko, sejak])).map((r) => `${r.kode}/${r.satuan}`).sort();
  const terbaru = async (toko: string): Promise<string> =>
    (await k.query(`SELECT max(v.diubah_terakhir)::text AS t FROM (${VKATALOG}) v WHERE v.toko_id = $1`, [toko])).rows[0].t;
  it("every unit row of a linked item carries the twin's id; an unlinked item carries null", async () => {
    const r = await bacaView(k, "VKatalog", "barang_id = ANY($1::uuid[])", [[ID["KMB-1-P"], ID["KMB-T2B"]]]);
    expect(r.map((x) => [x.kode, x.satuan, x.kembaran_id]).sort()).toEqual([
      ["KMB-1-P", "dus", ID["KMB-1"]], ["KMB-1-P", "lembar", ID["KMB-1"]], ["KMB-T2B", "dus", null], ["KMB-T2B", "lembar", null]]);
  });
  it("setting and removing a link brings exactly that item's rows back in the 'since' read", async () => {
    const t0 = await terbaru(TOKO2);
    await aksiOk(k, PEMILIK, TOKO2, "simpan_barang", ubah("KMB-8-P", { kembaran_kode: "KMB-8" }));
    expect(await sejakFilter(TOKO2, t0)).toEqual(["KMB-8-P/dus", "KMB-8-P/lembar"]);
    const v = await bacaView(k, "VKatalog", "barang_id = $1", [ID["KMB-8-P"]]);
    expect(v.map((x) => x.kembaran_id)).toEqual([ID["KMB-8"], ID["KMB-8"]]);
    const t1 = await terbaru(TOKO2);
    await aksiOk(k, PEMILIK, TOKO2, "simpan_barang", ubah("KMB-8-P", { kembaran_kode: null }));
    expect(await sejakFilter(TOKO2, t1)).toEqual(["KMB-8-P/dus", "KMB-8-P/lembar"]);
    expect((await bacaView(k, "VKatalog", "barang_id = $1", [ID["KMB-8-P"]])).map((x) => x.kembaran_id)).toEqual([null, null]);
  });
});

describe("impor_barang column O (Kembaran)", () => {
  const B = (baris: number, a: string, e: string, lain: Baris = {}) => ({ baris, a, b: `Barang Kembar ${a}`, d: "Uji Kembar", e, f: "lembar", ...lain });
  const S = (baris: number, a: string) => ({ baris, a, b: "lembar", c: "1", d: "10000" });
  const impor = (uid: string, barang: Baris[], satuan_harga: Baris[] = []) =>
    aksi(k, uid, uid === PEMILIK_T2 ? TOKO2 : CV, "impor_barang", { versi: 1, batch_impor: "uji-kembar", barang, satuan_harga });
  const galat = (j: { rincian: { baris?: { lembar: string; baris: number; kolom: string; kode: string; pesan: string }[] } }) =>
    (j.rincian?.baris ?? []).map((g) => `${g.baris}:${g.kolom}:${g.kode}`);

  it("links a new Toko kedua item to a new CV item of the same file; an empty O keeps the link", async () => {
    const j = await impor(PEMILIK, [B(2, "KMB-I1-P", "Toko kedua", { o: "kmb-i1" }), B(3, "KMB-I1", "CV")], [S(2, "KMB-I1-P"), S(3, "KMB-I1")]);
    expect(j.ok).toBe(true);
    expect(j.data.laporan).toMatchObject({ barang_baru: 2, barang_diubah: 0 });
    const r = await k.query("SELECT kode, id, kembaran_id FROM barang WHERE kode IN ('KMB-I1', 'KMB-I1-P')");
    const id = Object.fromEntries(r.rows.map((x) => [x.kode, x]));
    expect(id["KMB-I1-P"].kembaran_id).toBe(id["KMB-I1"].id);
    ID["KMB-I1"] = id["KMB-I1"].id; ID["KMB-I1-P"] = id["KMB-I1-P"].id;
    const lagi = await impor(PEMILIK, [B(2, "KMB-I1-P", "Toko kedua", { o: "" })]);
    expect(lagi.ok).toBe(true);
    expect(lagi.data.laporan.barang_diubah).toBe(0);
    expect(await kembaranDari("KMB-I1-P")).toBe(ID["KMB-I1"]);
  });
  it("an existing item linked by the import counts as changed once and has the item's audit row", async () => {
    const j = await impor(PEMILIK, [B(2, "KMB-T2B", "Toko kedua", { o: "KMB-7" })]);
    expect(j.ok).toBe(true);
    expect(j.data.laporan.barang_diubah).toBe(1);
    expect(await kembaranDari("KMB-T2B")).toBe(ID["KMB-7"]);
    const a = await k.query(`SELECT sebelum, sesudah FROM log_audit WHERE tabel = 'barang' AND rekaman_id = $1
      AND permintaan_aksi_id = (SELECT id FROM permintaan_aksi WHERE kunci = $2)`, [ID["KMB-T2B"], j.kunci]);
    expect(a.rows.map((x) => [x.sebelum.kembaran_id, x.sesudah.kembaran_id])).toEqual([[null, ID["KMB-7"]]]);
  });
  it("the rules are row errors of column O; nothing is saved", async () => {
    const n = await hitungBaris(k, "log_audit");
    const j = await impor(PEMILIK, [
      B(2, "KMB-6", "CV", { o: "KMB-1" }), // (b) same store
      B(3, "KMB-T2", "Toko kedua", { o: "KMB-6" }), // (d) KMB-T2 is KMB-C's twin
      B(4, "KMB-J1-P", "Toko kedua", { o: "KMB-M" }), // (c) meter
      B(5, "KMB-J2-P", "Toko kedua", { o: "KMB 1" }), // not a code
      B(6, "KMB-J3-P", "Toko kedua", { o: "KMB-TIADA" }), // unknown
    ], [S(4, "KMB-J1-P"), S(5, "KMB-J2-P"), S(6, "KMB-J3-P")]);
    expect(j.kode).toBe("IMPOR_ADA_GALAT");
    expect(galat(j)).toEqual(["5:O:BARIS_TIDAK_VALID"]); // the shape first; the links are judged once the rest is clean
    const j2 = await impor(PEMILIK, [
      B(2, "KMB-6", "CV", { o: "KMB-1" }), B(3, "KMB-T2", "Toko kedua", { o: "KMB-6" }), B(4, "KMB-J1-P", "Toko kedua", { o: "KMB-M" }),
      B(6, "KMB-J3-P", "Toko kedua", { o: "KMB-TIADA" }),
    ], [S(4, "KMB-J1-P"), S(6, "KMB-J3-P")]);
    expect(galat(j2)).toEqual(["2:O:KEMBARAN_TIDAK_VALID", "3:O:KEMBARAN_TIDAK_VALID", "4:O:KEMBARAN_TIDAK_VALID", "6:O:KEMBARAN_TIDAK_VALID"]);
    expect(j2.rincian.baris[0].pesan).toBe("Barang kembaran tidak valid (kembaran harus barang toko lain)");
    expect(await hitungBaris(k, "log_audit")).toBe(n);
    expect((await k.query("SELECT count(*)::int AS n FROM barang WHERE kode LIKE 'KMB-J%'")).rows[0].n).toBe(0);
  });
  it("a pemilik of Toko kedua only: the CV's code and an unknown code are the same row error", async () => {
    const j = await impor(PEMILIK_T2, [B(2, "KMB-T2B2", "Toko kedua", { o: "KMB-6" }), B(3, "KMB-T2B3", "Toko kedua", { o: "KMB-6X" })],
      [S(2, "KMB-T2B2"), S(3, "KMB-T2B3")]);
    expect(j.kode).toBe("IMPOR_ADA_GALAT");
    const g = j.rincian.baris as { baris: number; kolom: string; kode: string; pesan: string }[];
    expect(g.map((x) => ({ ...x, baris: 0 }))).toEqual([
      { lembar: "Barang", baris: 0, kolom: "O", kode: "PERAN_TIDAK_BOLEH", pesan: "Peran Anda tidak boleh melakukan ini" },
      { lembar: "Barang", baris: 0, kolom: "O", kode: "PERAN_TIDAK_BOLEH", pesan: "Peran Anda tidak boleh melakukan ini" }]);
  });
  it("a changed F or M of a linked item is a row error of that column", async () => {
    const j = await impor(PEMILIK, [B(2, "KMB-I1", "CV", { f: "pcs" }), B(3, "KMB-I1-P", "Toko kedua", { m: "Ya" })]);
    expect(galat(j)).toEqual(["2:F:KEMBARAN_TIDAK_VALID", "3:M:KEMBARAN_TIDAK_VALID"]);
    // the same values as stored are no change
    expect((await impor(PEMILIK, [B(2, "KMB-I1", "CV", { f: "Lembar", m: "Tidak" })])).ok).toBe(true);
  });

  // Regressions from the K1 review: one file must not build what two separate calls could not.
  const pesanDari = (j: { rincian: { baris?: { baris: number; kolom: string; pesan: string }[] } }) =>
    (j.rincian?.baris ?? []).map((g) => `${g.baris}:${g.kolom}:${g.pesan}`);
  const tanpaJejak = async (kode: string[]) => (await k.query(
    "SELECT kode, kembaran_id, satuan_dasar FROM barang WHERE kode = ANY($1) ORDER BY kode", [kode])).rows;
  it("two existing items of one file that name each other: the second row is refused (berantai), nothing is saved", async () => {
    for (const [toko, kode] of [[CV, "KMB-X1"], [TOKO2, "KMB-X1-P"]] as const) {
      ID[kode] = (await aksiOk(k, PEMILIK, toko, "simpan_barang", baru(kode))).data.barang.id;
    }
    const n = await hitungBaris(k, "log_audit");
    const j = await impor(PEMILIK, [B(2, "KMB-X1", "CV", { o: "KMB-X1-P" }), B(3, "KMB-X1-P", "Toko kedua", { o: "KMB-X1" })]);
    expect(j.kode).toBe("IMPOR_ADA_GALAT");
    expect(pesanDari(j)).toEqual(["3:O:Barang kembaran tidak valid (salah satu sudah berkembaran)"]);
    expect(await hitungBaris(k, "log_audit")).toBe(n);
    expect((await tanpaJejak(["KMB-X1", "KMB-X1-P"])).map((r) => r.kembaran_id)).toEqual([null, null]);
  });
  it("two new items of one file that name each other: refused, neither item is saved", async () => {
    const j = await impor(PEMILIK, [B(2, "KMB-N1", "CV", { o: "KMB-N1-P" }), B(3, "KMB-N1-P", "Toko kedua", { o: "KMB-N1" })],
      [S(2, "KMB-N1"), S(3, "KMB-N1-P")]);
    expect(j.kode).toBe("IMPOR_ADA_GALAT");
    expect(pesanDari(j)).toEqual(["3:O:Barang kembaran tidak valid (salah satu sudah berkembaran)"]);
    expect(await tanpaJejak(["KMB-N1", "KMB-N1-P"])).toEqual([]);
  });
  it("two rows of one file naming the same twin: the later row is refused (sudah dipakai), nothing is saved", async () => {
    ID["KMB-S"] = (await aksiOk(k, PEMILIK, CV, "simpan_barang", baru("KMB-S"))).data.barang.id;
    const n = await hitungBaris(k, "log_audit");
    const j = await impor(PEMILIK, [B(2, "KMB-S1-P", "Toko kedua", { o: "KMB-S" }), B(3, "KMB-S2-P", "Toko kedua", { o: "kmb-s" })],
      [S(2, "KMB-S1-P"), S(3, "KMB-S2-P")]);
    expect(j.kode).toBe("IMPOR_ADA_GALAT");
    expect(pesanDari(j)).toEqual(["3:O:Barang kembaran tidak valid (sudah menjadi kembaran barang lain)"]);
    expect(await hitungBaris(k, "log_audit")).toBe(n);
    expect(await tanpaJejak(["KMB-S1-P", "KMB-S2-P"])).toEqual([]);
    expect((await k.query("SELECT count(*)::int AS n FROM barang WHERE kembaran_id = $1", [ID["KMB-S"]])).rows[0].n).toBe(0);
  });
  it("one file that links X to Y and changes Y's base unit: refused for the unit, nothing is saved", async () => {
    for (const [toko, kode] of [[CV, "KMB-Y"], [TOKO2, "KMB-Y-P"]] as const) {
      ID[kode] = (await aksiOk(k, PEMILIK, toko, "simpan_barang", baru(kode))).data.barang.id;
    }
    const n = await hitungBaris(k, "log_audit");
    const j = await impor(PEMILIK, [B(2, "KMB-Y-P", "Toko kedua", { o: "KMB-Y" }), B(3, "KMB-Y", "CV", { f: "pcs" })], [S(4, "KMB-Y"), { ...S(5, "KMB-Y"), b: "dus", c: "10" }]);
    expect(j.kode).toBe("IMPOR_ADA_GALAT");
    expect(pesanDari(j)).toEqual(["2:O:Barang kembaran tidak valid (satuan dasar atau Boleh dijual pecahan berbeda)"]);
    expect(await hitungBaris(k, "log_audit")).toBe(n);
    expect(await tanpaJejak(["KMB-Y", "KMB-Y-P"])).toEqual([
      { kode: "KMB-Y", kembaran_id: null, satuan_dasar: "lembar" }, { kode: "KMB-Y-P", kembaran_id: null, satuan_dasar: "lembar" }]);
  });
});

// Regression from the K1 review: two link calls in flight at once, each from its own store, that together would
// form a chain (A1 -> B1 sent to the CV, B1 -> A2 sent to Toko kedua). A call that sends a code locks every store
// its caller owns, in ascending order, so the two run one after the other: no deadlock, the second sees the first.
describe("two link calls at once", () => {
  it("one succeeds, the other is KEMBARAN_TIDAK_VALID 'berantai'; exactly one link exists", async () => {
    for (const [toko, kode] of [[CV, "KMB-R-A1"], [CV, "KMB-R-A2"], [TOKO2, "KMB-R-B1"]] as const) {
      ID[kode] = (await aksiOk(k, PEMILIK, toko, "simpan_barang", baru(kode))).data.barang.id;
    }
    const a = await db.bukaSebagai(PERAN_PENULIS_UJI);
    const b = await db.bukaSebagai(PERAN_PENULIS_UJI);
    const su = await db.bukaSebagai("postgres");
    // hold both store locks, so both calls are surely in flight before either can run
    await k.query("BEGIN");
    for (const t of [CV, TOKO2]) await k.query("SELECT pg_advisory_xact_lock(7102, hashtext($1))", [t]);
    let jawaban: Awaited<ReturnType<typeof aksi>>[];
    try {
      const p = Promise.all([
        aksi(a, PEMILIK, CV, "simpan_barang", ubah("KMB-R-A1", { kembaran_kode: "KMB-R-B1" })),
        aksi(b, PEMILIK, TOKO2, "simpan_barang", ubah("KMB-R-B1", { kembaran_kode: "KMB-R-A2" })),
      ]);
      for (let i = 0; ; i++) {
        const r = await su.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'");
        if (r.rows[0].n >= 2) break;
        if (i > 500) throw new Error("the two calls never both waited on a lock");
        await new Promise((s) => setTimeout(s, 10));
      }
      await k.query("COMMIT");
      jawaban = await p;
    } catch (e) {
      await k.query("ROLLBACK").catch(() => {});
      throw e;
    }
    expect(jawaban.filter((j) => j.ok)).toHaveLength(1);
    const tolak = jawaban.filter((j) => !j.ok);
    expect(tolak.map((j) => ({ kode: j.kode, rincian: j.rincian }))).toEqual(
      [{ kode: "KEMBARAN_TIDAK_VALID", rincian: { kolom: "barang.kembaran_kode", sebab: "berantai" } }]);
    const r = await k.query("SELECT kode FROM barang WHERE id = ANY($1::uuid[]) AND kembaran_id IS NOT NULL",
      [[ID["KMB-R-A1"], ID["KMB-R-A2"], ID["KMB-R-B1"]]]);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].kode).toBe(jawaban[0]!.ok ? "KMB-R-A1" : "KMB-R-B1");
  });
});
