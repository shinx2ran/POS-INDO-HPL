// packages/kontrak against the database (spec 1.6, 10.2 kontrak.test.ts): PESAN_KODE = pesan_kode(),
// PERAN_AKSI = _peran_boleh(), JALUR_AKSI = _jalur_boleh(), and the zod schemas accept the payloads the
// routines accepted (every ok request of the seeded world and of a few extra calls), the Umum id included.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AKSI, AKSI_RUTE_C, Id, JALUR_AKSI, MUATAN, PERAN_AKSI, PESAN_KODE, normalUuid, permintaanRuteC } from "../../packages/kontrak/src/index.ts";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, PEMILIK, PLG1, SJ, UMUM, aksiOk, isiUji } from "./isi-uji.ts";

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
  it("ignore unknown keys as the SQL does (4.3), a Cek column; refuse the keys the SQL refuses (10.2): Pelanggan t, Satuan & Harga g", () => {
    const p = MUATAN.impor_pelanggan!.safeParse({ versi: 1, batch_impor: "b", pelanggan: [{ baris: 2, s: "X", u: "Cek" }] });
    expect(p.success).toBe(true);
    expect((p.data as { pelanggan: object[] }).pelanggan[0]).toEqual({ baris: 2, s: "X" });
    expect(MUATAN.impor_pelanggan!.safeParse({ versi: 1, batch_impor: "b", pelanggan: [{ baris: 2, s: "X", t: "x" }] }).success).toBe(false);
    expect(MUATAN.impor_barang!.safeParse({ versi: 1, batch_impor: "b", satuan_harga: [{ baris: 2, a: "X", g: 1 }] }).success).toBe(false);
    expect(MUATAN.impor_barang!.safeParse({ versi: 1, batch_impor: "b", barang: [{ baris: 2, a: "X", n: "OK" }] }).success).toBe(true);
  });
});
