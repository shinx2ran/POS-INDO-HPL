// Pelanggan (spec 2.3.11-2.3.12, 4.5): simpan_pelanggan and simpan_syarat_pelanggan. Names are invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { CV, KASIR, KONSULTAN, PEMILIK, PLG1, SENIOR, TOKO2, UMUM, aksi, aksiOk, isiUji } from "./isi-uji.ts";

let db: DbUji;
let k: pg.Client;
beforeAll(async () => {
  db = await isiUji("pelanggan");
  k = db.klien;
});
afterAll(async () => {
  await db?.tutup();
});

const baru = (kode: string, lain: Record<string, unknown> = {}) =>
  ({ versi: 1, pelanggan: { id: null, kode, nama: `Pelanggan ${kode}`, jenis: "langganan", orang_badan: "orang_pribadi", ...lain } });

describe("simpan_pelanggan", () => {
  it("any selling role creates a customer with the defaults; audited as a global row (toko_id NULL)", async () => {
    const j = await aksiOk(k, KASIR, CV, "simpan_pelanggan", baru("SP-1", { telepon: " 0813 0000 0001 " }));
    expect(j.data.pelanggan).toMatchObject({ kode: "SP-1", kode_kunci: "sp-1", telepon: "0813 0000 0001", jenis_nota_biasa: "eceran",
      terima_komisi: false, aktif: true, dibuat_oleh: KASIR });
    const a = await k.query("SELECT toko_id FROM log_audit WHERE tabel = 'pelanggan' AND rekaman_id = $1", [j.data.pelanggan.id]);
    expect(a.rows).toEqual([{ toko_id: null }]);
    expect((await aksi(k, KONSULTAN, CV, "simpan_pelanggan", baru("SP-K"))).kode).toBe("PERAN_TIDAK_BOLEH");
  });
  it("a faktur customer needs a 16-digit NPWP/NIK and an address (IDENTITAS_TIDAK_VALID, the 4.5 row's code)", async () => {
    expect(await aksi(k, KASIR, CV, "simpan_pelanggan", baru("SP-F1", { jenis_nota_biasa: "faktur_pajak", alamat: "Jl. Uji" })))
      .toMatchObject({ kode: "IDENTITAS_TIDAK_VALID", rincian: { kolom: "nomor_identitas", sebab: "faktur_pajak" } });
    expect(await aksi(k, KASIR, CV, "simpan_pelanggan", baru("SP-F2", { jenis_nota_biasa: "faktur_pajak", jenis_identitas: "npwp",
      nomor_identitas: "0123456789012345" })))
      .toMatchObject({ kode: "IDENTITAS_TIDAK_VALID", rincian: { kolom: "alamat", sebab: "faktur_pajak" } });
    expect((await aksi(k, KASIR, CV, "simpan_pelanggan", baru("SP-F3", { jenis_nota_biasa: "faktur_pajak", jenis_identitas: "npwp",
      nomor_identitas: "0123456789012345", alamat: "Jl. Uji 3" }))).ok).toBe(true);
  });
  it.each([
    [{ jenis_identitas: "nik", nomor_identitas: "123" }, "IDENTITAS_TIDAK_VALID"],
    [{ nomor_identitas: "0123456789012345" }, "IDENTITAS_TIDAK_VALID"],
    [{ jenis: "umum" }, "MUATAN_TIDAK_VALID"],
    [{ orang_badan: "lainnya" }, "MUATAN_TIDAK_VALID"],
    [{ nama: "" }, "MUATAN_TIDAK_VALID"],
    [{ kode: "pLg-uJi1" }, "KODE_SUDAH_DIPAKAI"],
    [{ kode: "UMUM" }, "KODE_SUDAH_DIPAKAI"],
  ])("%j gives %s", async (lain, kode) => {
    const m = baru("SP-X", lain);
    expect((await aksi(k, PEMILIK, CV, "simpan_pelanggan", m)).kode).toBe(kode);
  });
  it("only pemilik may change terima_komisi (UBAH_KHUSUS_PEMILIK); komisi needs a 16-digit ID", async () => {
    const ident = { jenis_identitas: "nik", nomor_identitas: "3171000000000001" };
    expect((await aksi(k, SENIOR, CV, "simpan_pelanggan", baru("SP-KM", { ...ident, terima_komisi: true }))).kode).toBe("UBAH_KHUSUS_PEMILIK");
    expect((await aksi(k, PEMILIK, CV, "simpan_pelanggan", baru("SP-KM", { terima_komisi: true }))).kode).toBe("IDENTITAS_TIDAK_VALID");
    const j = await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", baru("SP-KM", { ...ident, terima_komisi: true }));
    // a kasir may edit other fields, sending the stored komisi value back unchanged
    const id = j.data.pelanggan.id;
    expect((await aksi(k, KASIR, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id, telepon: "0811", terima_komisi: true } })).ok).toBe(true);
    expect((await aksi(k, KASIR, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id, terima_komisi: false } })).kode).toBe("UBAH_KHUSUS_PEMILIK");
  });
  it("edits by key presence; the code never changes; Umum is never edited; an unknown id is PELANGGAN_TIDAK_DITEMUKAN", async () => {
    const j = await aksiOk(k, KASIR, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: PLG1, catatan_kasir: "Ambil sendiri", telepon: null } });
    expect(j.data.pelanggan).toMatchObject({ kode: "PLG-UJI1", catatan_kasir: "Ambil sendiri", telepon: null, jenis: "tukang" });
    expect((await aksi(k, KASIR, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: PLG1, kode: "LAIN" } })).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await aksi(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: UMUM, nama: "X" } })).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await aksi(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: "00000000-0000-4000-8000-0000000000cc" } })).kode)
      .toBe("PELANGGAN_TIDAK_DITEMUKAN");
  });
});

describe("simpan_syarat_pelanggan", () => {
  it("upserts the terms of the envelope store; the same call twice changes nothing", async () => {
    const m = { versi: 1, pelanggan_id: PLG1, tingkat_harga: "langganan", tempo_boleh: true, limit_tempo: 7500000, lama_tempo_hari: 45 };
    const j = await aksiOk(k, PEMILIK, CV, "simpan_syarat_pelanggan", m);
    expect(j.data.syarat).toMatchObject({ pelanggan_id: PLG1, toko_id: CV, tingkat_harga: "langganan", limit_tempo: 7500000, lama_tempo_hari: 45 });
    const t2 = await aksiOk(k, PEMILIK, TOKO2, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: PLG1 });
    expect(t2.data.syarat).toMatchObject({ toko_id: TOKO2, tingkat_harga: "standar", tempo_boleh: false, limit_tempo: null });
    const sebelum = (await k.query("SELECT diubah_pada FROM syarat_pelanggan_toko WHERE pelanggan_id = $1 AND toko_id = $2", [PLG1, CV])).rows[0];
    await aksiOk(k, PEMILIK, CV, "simpan_syarat_pelanggan", m);
    expect((await k.query("SELECT diubah_pada FROM syarat_pelanggan_toko WHERE pelanggan_id = $1 AND toko_id = $2", [PLG1, CV])).rows[0]).toEqual(sebelum);
  });
  it.each([
    [{ pelanggan_id: UMUM }, "PELANGGAN_TIDAK_DITEMUKAN"],
    [{ pelanggan_id: "00000000-0000-4000-8000-0000000000cd" }, "PELANGGAN_TIDAK_DITEMUKAN"],
    [{ pelanggan_id: PLG1, lama_tempo_hari: 366 }, "MUATAN_TIDAK_VALID"],
    [{ pelanggan_id: PLG1, tingkat_harga: "grosir" }, "MUATAN_TIDAK_VALID"],
    [{ pelanggan_id: "bukan-uuid" }, "MUATAN_TIDAK_VALID"],
  ])("%j gives %s", async (m, kode) => {
    expect((await aksi(k, PEMILIK, CV, "simpan_syarat_pelanggan", { versi: 1, ...m })).kode).toBe(kode);
  });
});
