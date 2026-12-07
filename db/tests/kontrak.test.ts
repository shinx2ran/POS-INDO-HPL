// packages/kontrak against the database (spec 1.6, 10.2 kontrak.test.ts): PESAN_KODE = pesan_kode(),
// PERAN_AKSI = _peran_boleh(), JALUR_AKSI = _jalur_boleh(), and the zod schemas accept the payloads the
// routines accepted (every ok request of the seeded world and of a few extra calls), the Umum id included.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AKSI, AKSI_RUTE_C, Id, JALUR_AKSI, KODE_POLA, MUATAN, PERAN_AKSI, PESAN_KODE, normalUuid, permintaanRuteC } from "../../packages/kontrak/src/index.ts";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, PEMILIK, PLG1, SJ, UMUM, aksi, aksiOk, isiUji } from "./isi-uji.ts";

let db: DbUji;
let k: pg.Client;
beforeAll(async () => {
  db = await isiUji("kontrak");
  k = db.klien;
  // a few more accepted payloads, of the shapes the screens send
  await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, telepon: "021", alamat: null, tempo_aktif: true });
  await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: BRG.trip, tebal_mm: "9,5", stok_minimum: "3" },
    satuan: [{ id: SJ.trip_ikat, satuan: "ikat", isi: "10" }], kode_toqoo: ["TQ-K-1"] });
  await aksiOk(k, PEMILIK, CV, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: PLG1, limit_tempo: null, lama_tempo_hari: null });
  await aksiOk(k, PEMILIK, CV, "impor_barang", { versi: 1, batch_impor: "k", barang: [{ baris: 2, a: "K-1", b: "Barang K", d: "Uji", e: "CV", f: "lembar", g: 3 }],
    satuan_harga: [{ baris: 2, a: "K-1", b: "lembar", c: 1, d: 1000 }], toqoo: [{ baris: 2, kode_toqoo: "TQ-K-1", nama_toqoo: "x" }] });
  await aksiOk(k, PEMILIK, CV, "impor_pelanggan", { versi: 1, batch_impor: "p", pelanggan: [{ baris: 2, s: "KP-1", a: "Pelanggan K", d: "Tukang", e: "Badan", j: "Tukang" },
    { baris: 3, s: "KP-2", a: "Pelanggan T", d: "Tukang", e: "Badan", u: "Cek" }] });
  await aksiOk(k, PEMILIK, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000, catatan: null });
  await aksiOk(k, PEMILIK, CV, "catat_coba_pin", { versi: 1, berhasil: true, tujuan_uid: PEMILIK }, { jalur: "S" });
});
afterAll(async () => {
  await db?.tutup();
});

describe("the matrices", () => {
  it("AKSI is the SQL catalogue, in both directions", async () => {
    const r = await k.query("SELECT aksi FROM _matriks_aksi() ORDER BY 1");
    expect(r.rows.map((x) => x.aksi)).toEqual([...AKSI].sort());
  });
  it.each(AKSI.map((a) => [a]))("%s: PERAN_AKSI = _peran_boleh, JALUR_AKSI = _jalur_boleh", async (a) => {
    const r = await k.query("SELECT _peran_boleh($1) AS p, _jalur_boleh($1) AS j", [a]);
    expect([...r.rows[0].p].sort()).toEqual([...PERAN_AKSI[a]].sort());
    expect([...r.rows[0].j].sort()).toEqual([...JALUR_AKSI[a]].sort());
  });
  it("AKSI_RUTE_C is every action with jalur C", () => {
    expect([...AKSI_RUTE_C].sort()).toEqual(AKSI.filter((a) => JALUR_AKSI[a].includes("C")).sort());
    expect(AKSI_RUTE_C).not.toContain("simpan_pengguna");
    expect(AKSI_RUTE_C).toContain("simpan_nota");
  });
  it("PESAN_KODE = pesan_kode() for every code", async () => {
    const kode = Object.keys(PESAN_KODE);
    const r = await k.query("SELECT k, pesan_kode(k) AS p FROM unnest($1::text[]) k", [kode]);
    for (const x of r.rows) expect([x.k, x.p]).toEqual([x.k, PESAN_KODE[x.k]]);
  });
});

describe("the zod schemas", () => {
  it("ids: the seeded Umum id passes, a 32-hex SQL Connect id is normalised, z.uuid's version bits are not required", () => {
    expect(Id.parse(UMUM)).toBe(UMUM);
    expect(Id.parse("0123456789ABCDEF0123456789ABCDEF")).toBe("01234567-89ab-cdef-0123-456789abcdef");
    expect(normalUuid(UMUM.replace(/-/g, ""))).toBe(UMUM);
    expect(Id.safeParse("bukan-uuid").success).toBe(false);
    const c = permintaanRuteC(AKSI_RUTE_C);
    expect(c.safeParse({ aksi: "simpan_pelanggan", toko: CV, kunci: UMUM, muatan: { versi: 1 } }).success).toBe(true);
    expect(c.safeParse({ aksi: "simpan_pengguna", toko: CV, kunci: UMUM, muatan: { versi: 1 } }).success).toBe(false);
  });
  it("accept every payload the routines accepted (permintaan_aksi hasil ok), secret stubs aside", async () => {
    const r = await k.query("SELECT aksi, muatan FROM permintaan_aksi WHERE hasil = 'ok' AND aksi <> 'simpan_pin' ORDER BY dibuat_pada");
    expect(r.rows.length).toBeGreaterThan(15);
    const ditolak: string[] = [];
    for (const x of r.rows) {
      const skema = MUATAN[x.aksi as keyof typeof MUATAN];
      expect(skema, x.aksi).toBeDefined();
      const h = skema!.safeParse(x.muatan);
      if (!h.success) ditolak.push(`${x.aksi}: ${JSON.stringify(x.muatan)} ${h.error.message}`);
    }
    expect(ditolak).toEqual([]);
  });
  it("refuse what the readers refuse in the same way: a satuan_harga key g, a quantity as a number, a Toqoo row past 1,000,000", () => {
    expect(MUATAN.impor_barang!.safeParse({ versi: 1, batch_impor: "b", satuan_harga: [{ baris: 2, a: "X", g: "1" }] }).success).toBe(false);
    expect(MUATAN.impor_barang!.safeParse({ versi: 1, batch_impor: "b", satuan_harga: [{ baris: 2, a: "X", g: null }] }).success).toBe(false);
    expect(MUATAN.impor_barang!.safeParse({ versi: 1, batch_impor: "b", toqoo: [{ baris: 1_000_001, kode_toqoo: "X" }] }).success).toBe(false);
    const barang = (b: Record<string, unknown>, isi: unknown = "1") =>
      MUATAN.simpan_barang!.safeParse({ versi: 1, barang: { id: null, ...b }, satuan: [{ satuan: "lembar", isi }] }).success;
    expect(barang({}, 1)).toBe(false);
    expect(barang({}, "2,5")).toBe(false);
    expect(barang({ stok_minimum: 5 })).toBe(false);
    expect(barang({ stok_minimum: "5" })).toBe(true);
    expect(MUATAN.catat_coba_pin!.safeParse({ versi: 1, berhasil: true, tujuan_uid: null }).success).toBe(false);
    expect(MUATAN.buka_sesi_kas!.safeParse({ versi: 2, modal_awal: 1 }).success).toBe(false);
    expect(MUATAN.simpan_pin!.safeParse({ versi: 1, pin_hash: "1234" }).success).toBe(false);
  });
  it("a quantity above 0 only, as _m_qty: isi '0' and '0.000' are refused by both", async () => {
    for (const isi of ["0", "0.000", "0.001"]) {
      const m = { versi: 1, barang: { id: null, kode: `KQ-${isi}`, nama: "Barang Q", kategori: "Uji", satuan_dasar: "lembar" },
        satuan: [{ satuan: "lembar", isi: "1" }, { satuan: "ikat", isi }] };
      const sql = await aksi(k, PEMILIK, CV, "simpan_barang", m);
      expect([isi, MUATAN.simpan_barang!.safeParse(m).success, sql.ok]).toEqual([isi, isi === "0.001", isi === "0.001"]);
      if (!sql.ok) expect(sql).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "satuan.isi" } });
    }
  });
  it("a uid holding ':' is refused by both (4.9: a link is never a user)", async () => {
    for (const [uid, boleh] of [["tautan:abc", false], ["TAUTAN:abc", false], ["a:b", false], ["uid-kontrak-ok", true]] as const) {
      const m = { versi: 1, uid, nama: "Uji Kontrak" };
      const sql = await aksi(k, PEMILIK, CV, "simpan_pengguna", m, { jalur: "S" });
      expect([uid, MUATAN.simpan_pengguna!.safeParse(m).success, sql.ok]).toEqual([uid, boleh, boleh]);
    }
  });
  it("a code is an allowlist, the same in zod (KODE_POLA, the form schemas) and SQL (_kode_sah), over every code point", async () => {
    // the code points SQL accepts as a one-character code, as ranges
    const r = await k.query(`SELECT array_agg(c ORDER BY c) AS c FROM generate_series(1, 1114111) c
      WHERE (c < 55296 OR c > 57343) AND _kode_sah(chr(c))`);
    const sql: number[] = r.rows[0].c;
    const zod: number[] = [];
    for (let c = 1; c <= 0x10ffff; c++) if ((c < 0xd800 || c > 0xdfff) && KODE_POLA.test(String.fromCodePoint(c))) zod.push(c);
    expect(sql.length).toBe(zod.length);
    expect(sql).toEqual(zod);
    // the review's examples and the old gaps: soft hyphen, bidi isolate, variation selector, U+200B, fillers, braille blank
    const aneh = ["PL\u00ad2", "PL\u20662", "PL\ufe0f2", "R2\u200bZ", "PL\u00a02", "PL\u31642", "PL\uffa02", "PL\u115f2", "PL\u034f2",
      "PL\u061c2", "PL\u180b2", "PL\u{1d173}2", "PL\u00852", "PL\u28002", "PL\u{e0020}2", "PL 2", "PL\t2"];
    const hasil = await k.query("SELECT x, _kode_sah(x) AS ok FROM unnest($1::text[]) x", [aneh]);
    expect(hasil.rows.filter((x) => x.ok)).toEqual([]);
    for (const a of aneh) {
      expect([a, MUATAN.simpan_pelanggan!.safeParse({ versi: 1, pelanggan: { id: null, kode: a } }).success]).toEqual([a, false]);
      expect([a, MUATAN.simpan_barang!.safeParse({ versi: 1, barang: { id: null, kode: a } }).success]).toEqual([a, false]);
    }
    // through the actions: refused by SQL as by zod; a code with spaces around it is trimmed by both
    expect(await aksi(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode: "PL\u00ad2", nama: "X",
      jenis: "tukang", orang_badan: "badan" } })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pelanggan.kode" } });
    const sp = { versi: 1, pelanggan: { id: null, kode: "  KP-SPASI ", nama: "Pelanggan Spasi", jenis: "tukang", orang_badan: "badan" } };
    expect(MUATAN.simpan_pelanggan!.safeParse(sp).success).toBe(true);
    expect((await aksi(k, PEMILIK, CV, "simpan_pelanggan", sp)).data.pelanggan.kode).toBe("KP-SPASI");
    expect(KODE_POLA.test("UJI-É/ñ#9")).toBe(true);
    expect(KODE_POLA.test("A".repeat(21))).toBe(false);
  });
  it("ignore unknown keys as the SQL does (4.3), a Cek column; refuse the keys the SQL refuses (10.2): Pelanggan t, Satuan & Harga g", () => {
    const p = MUATAN.impor_pelanggan!.safeParse({ versi: 1, batch_impor: "b", pelanggan: [{ baris: 2, s: "X", u: "Cek" }] });
    expect(p.success).toBe(true);
    expect((p.data as { pelanggan: object[] }).pelanggan[0]).toEqual({ baris: 2, s: "X" });
    expect(MUATAN.impor_pelanggan!.safeParse({ versi: 1, batch_impor: "b", pelanggan: [{ baris: 2, s: "X", t: "x" }] }).success).toBe(false);
    expect(MUATAN.impor_barang!.safeParse({ versi: 1, batch_impor: "b", satuan_harga: [{ baris: 2, a: "X", g: 1 }] }).success).toBe(false);
    expect(MUATAN.impor_barang!.safeParse({ versi: 1, batch_impor: "b", barang: [{ baris: 2, a: "X", n: "OK" }] }).success).toBe(true);
  });
  it("an unknown key holding an object or an array is ignored by both sides; a known cell holding one is refused by both", async () => {
    const plg = (lain: Record<string, unknown>, s = "KN-1") =>
      ({ versi: 1, batch_impor: "kn", pelanggan: [{ baris: 2, s, a: "Pelanggan KN", d: "Tukang", e: "Badan", ...lain }] });
    const brg = (lain: Record<string, unknown>, a = "KN-B1") => ({ versi: 1, batch_impor: "kn",
      barang: [{ baris: 2, a, b: "Barang KN", d: "Uji", e: "CV", f: "lembar", ...lain }], satuan_harga: [{ baris: 2, a, b: "lembar", c: "1", d: "1000" }] });
    for (const [aksiNama, m, boleh] of [
      ["impor_pelanggan", plg({ u: { x: 1 } }), true], ["impor_pelanggan", plg({ u: [1] }, "KN-2"), true],
      ["impor_barang", brg({ n: { cek: 1 } }), true], ["impor_barang", brg({ z: [1, 2] }, "KN-B2"), true],
      ["impor_pelanggan", plg({ b: { x: 1 } }, "KN-3"), false], ["impor_barang", brg({ g: [9] }, "KN-B3"), false],
      ["impor_pelanggan", plg({ t: { x: 1 } }, "KN-4"), false],
    ] as const) {
      const sql = await aksi(k, PEMILIK, CV, aksiNama, m);
      expect([aksiNama, JSON.stringify(m), MUATAN[aksiNama]!.safeParse(m).success, sql.ok]).toEqual([aksiNama, JSON.stringify(m), boleh, boleh]);
      if (!boleh) expect(sql.kode).toBe("MUATAN_TIDAK_VALID");
    }
    // a toqoo row's unknown key is ignored too
    const tq = { versi: 1, batch_impor: "kn", toqoo: [{ baris: 2, kode_toqoo: "TQ-K-1", nama_toqoo: "y", lain: { a: 1 } }] };
    expect([MUATAN.impor_barang!.safeParse(tq).success, (await aksi(k, PEMILIK, CV, "impor_barang", tq)).ok]).toEqual([true, true]);
  });
});
