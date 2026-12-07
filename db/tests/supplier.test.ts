// Suppliers (spec 4.6 simpan_supplier, simpan_syarat_supplier, impor_supplier; 2.3.29, 2.3.30): the name key,
// the "mirip" warning, NPWP rules, the Barang K link, store terms, and the import on the templates' rules
// (CONTOH rows, NBSP near-duplicates, NPWP as text, empty cells keep stored values, a second run changes
// nothing). Every refusal code of these actions, replay, and the roles. Every name here is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, SENIOR, TOKO2, W0, aksi, aksiOk, hitungBaris, isiUji, kunciBaru } from "./isi-uji.ts";
import { rutin } from "./jual-bantu.ts";
import { zodMenerima } from "./beli-bantu.ts";

let db: DbUji;
let k: pg.Client;
const o = { waktu: W0 };

beforeAll(async () => {
  db = await isiUji("supplier");
  k = db.klien;
});
afterAll(async () => {
  await db?.tutup();
});

const supplier = async (id: string) => (await k.query("SELECT * FROM supplier WHERE id = $1", [id])).rows[0];
const simpan = (s: Record<string, unknown>, uid = PEMILIK, toko = CV, opsi: Record<string, unknown> = o) =>
  aksi(k, uid, toko, "simpan_supplier", { versi: 1, supplier: s }, opsi);

describe("simpan_supplier", () => {
  it("creates a supplier with the name trimmed and its runs of spaces made one; replay writes nothing again", async () => {
    const kunci = kunciBaru();
    const m = { versi: 1, supplier: { id: null, nama: "  PT  Sinar   Uji Abadi ", npwp: "01.234.567.8-901.234", pkp: true,
      harga_termasuk_ppn: true, tempo_hari: 30, alamat: "Jl. Uji 2", telepon: "0215550000" } };
    const j = await aksiOk(k, PEMILIK, CV, "simpan_supplier", m, { ...o, kunci });
    expect(j.data.supplier).toMatchObject({ nama: "PT Sinar Uji Abadi", nama_kunci: "pt sinar uji abadi", npwp: "012345678901234",
      pkp: true, tempo_hari: 30, ekspedisi: false, aktif: true });
    expect(j.peringatan.map((p) => p.kode)).toEqual(["NPWP_15_DIGIT"]);
    const n = await hitungBaris(k, "supplier");
    const r = await aksi(k, PEMILIK, CV, "simpan_supplier", m, { ...o, kunci });
    expect(r.ulangan).toBe(true);
    expect(r.data).toEqual(j.data);
    expect(await hitungBaris(k, "supplier")).toBe(n);
    expect(await hitungBaris(k, "log_audit", "tabel = 'supplier' AND rekaman_id = $1", [j.data.supplier.id])).toBe(1);
  });

  it("NAMA_SUPPLIER_SUDAH_ADA for the same key (case, outer and doubled spaces); NAMA_SUPPLIER_MIRIP is only a warning", async () => {
    const a = await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama: "Toko Mirip Uji", pkp: false,
      harga_termasuk_ppn: false } }, o);
    expect(await simpan({ id: null, nama: "toko  MIRIP uji ", pkp: false, harga_termasuk_ppn: false }))
      .toMatchObject({ kode: "NAMA_SUPPLIER_SUDAH_ADA", rincian: { supplier_id: a.data.supplier.id } });
    const b = await simpan({ id: null, nama: "Toko\u00a0Mirip Uji", pkp: false, harga_termasuk_ppn: false });
    expect(b.ok).toBe(true);
    expect(b.data.supplier.nama).toBe("Toko\u00a0Mirip Uji");
    expect(b.peringatan).toEqual([expect.objectContaining({ kode: "NAMA_SUPPLIER_MIRIP",
      rincian: { supplier_id: a.data.supplier.id, nama: "Toko Mirip Uji" } })]);
    // renaming onto another's key is refused too
    expect((await simpan({ id: b.data.supplier.id, nama: "TOKO MIRIP UJI" })).kode).toBe("NAMA_SUPPLIER_SUDAH_ADA");
  });

  it("an update keeps every absent key; null clears npwp, pkp and the texts; a 16-digit NPWP gives no warning", async () => {
    const j = await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama: "UD Ubah Uji", npwp: "1234567890123456",
      pkp: true, harga_termasuk_ppn: false, tempo_hari: 45, ekspedisi: true, catatan: "Catatan uji" } }, o);
    expect(j.peringatan).toEqual([]);
    const id = j.data.supplier.id;
    const u = await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id, telepon: "0811000000" } }, o);
    expect(u.data.supplier).toMatchObject({ nama: "UD Ubah Uji", npwp: "1234567890123456", pkp: true, tempo_hari: 45, ekspedisi: true,
      catatan: "Catatan uji", telepon: "0811000000", harga_termasuk_ppn: false });
    const c = await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id, npwp: null, pkp: null, catatan: null, aktif: false } }, o);
    expect(c.data.supplier).toMatchObject({ npwp: null, pkp: null, catatan: null, aktif: false, tempo_hari: 45 });
  });

  it("refusals: NPWP_TIDAK_VALID, SUPPLIER_TIDAK_DITEMUKAN, MUATAN_TIDAK_VALID, the roles; nothing written", async () => {
    const n = await hitungBaris(k, "supplier");
    expect(await simpan({ id: null, nama: "PT Npwp Uji", npwp: "12345", pkp: true, harga_termasuk_ppn: true }))
      .toMatchObject({ kode: "NPWP_TIDAK_VALID", rincian: { kolom: "supplier.npwp" } });
    expect((await simpan({ id: null, nama: "PT Npwp Uji", npwp: 123456789012345, pkp: true, harga_termasuk_ppn: true })).kode).toBe("NPWP_TIDAK_VALID");
    expect((await simpan({ id: null, nama: "PT Npwp Uji", npwp: "12345678901234567", pkp: true, harga_termasuk_ppn: true })).kode).toBe("NPWP_TIDAK_VALID");
    expect(await simpan({ id: "00000000-0000-4000-8000-00000000dead", nama: "X" }))
      .toMatchObject({ kode: "SUPPLIER_TIDAK_DITEMUKAN" });
    expect(await simpan({ id: null, pkp: true })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "supplier.nama" } });
    expect(await simpan({ id: null, nama: " ", pkp: true })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "supplier.nama" } });
    expect(await simpan({ id: null, nama: "x".repeat(101) })).toMatchObject({ kode: "MUATAN_TIDAK_VALID" });
    expect(await simpan({ id: null, nama: "PT Pkp Uji", pkp: "ya" })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "supplier.pkp" } });
    expect(await simpan({ id: null, nama: "PT Tempo Uji", tempo_hari: 366 })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "supplier.tempo_hari" } });
    expect((await aksi(k, PEMILIK, CV, "simpan_supplier", { versi: 1 }, o))).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "supplier" } });
    for (const uid of [KASIR, SENIOR]) {
      expect((await simpan({ id: null, nama: "PT Peran Uji" }, uid)).kode).toBe("PERAN_TIDAK_BOLEH");
    }
    expect(await hitungBaris(k, "supplier")).toBe(n);
  });

  it("links the Barang K items of both stores waiting for this name (a reference only), and only those", async () => {
    await rutin(k, async () => {
      await k.query("UPDATE barang SET supplier_utama_tertunda = 'CV  Tautan Uji ' WHERE id = ANY($1)", [[BRG.trip, BRG.cat]]);
      await k.query("UPDATE barang SET supplier_utama_tertunda = 'Nama Lain Uji' WHERE id = $1", [BRG.kabel]);
    });
    const n = await hitungBaris(k, "mutasi_stok");
    const j = await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama: "cv tautan uji", pkp: false,
      harga_termasuk_ppn: false } }, o);
    expect(j.data.barang_ditautkan).toBe(2);
    const r = await k.query("SELECT id, supplier_utama_id, supplier_utama_tertunda FROM barang WHERE id = ANY($1) ORDER BY kode", [[BRG.trip, BRG.cat, BRG.kabel]]);
    const per = Object.fromEntries(r.rows.map((x) => [x.id, x]));
    expect(per[BRG.trip]).toMatchObject({ supplier_utama_id: j.data.supplier.id, supplier_utama_tertunda: null });
    expect(per[BRG.cat]).toMatchObject({ supplier_utama_id: j.data.supplier.id, supplier_utama_tertunda: null });
    expect(per[BRG.kabel]).toMatchObject({ supplier_utama_id: null, supplier_utama_tertunda: "Nama Lain Uji" });
    expect(await hitungBaris(k, "mutasi_stok")).toBe(n);
  });
});

describe("simpan_syarat_supplier", () => {
  it("stores per-store terms (upsert), the other store is untouched; SUPPLIER_TIDAK_DITEMUKAN; owner of that store only", async () => {
    const s = (await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama: "PT Syarat Uji", pkp: true,
      harga_termasuk_ppn: true, tempo_hari: 30 } }, o)).data.supplier.id;
    const a = await aksiOk(k, PEMILIK, CV, "simpan_syarat_supplier", { versi: 1, supplier_id: s, tempo_hari: 7, catatan: "CV cepat" }, o);
    expect(a.data.syarat_supplier_toko).toMatchObject({ supplier_id: s, toko_id: CV, tempo_hari: 7, catatan: "CV cepat" });
    const b = await aksiOk(k, PEMILIK, CV, "simpan_syarat_supplier", { versi: 1, supplier_id: s, tempo_hari: 10 }, o);
    expect(b.data.syarat_supplier_toko).toMatchObject({ tempo_hari: 10, catatan: null });
    expect(await hitungBaris(k, "syarat_supplier_toko", "supplier_id = $1", [s])).toBe(1);
    expect((await supplier(s)).tempo_hari).toBe(30);
    expect(await aksi(k, PEMILIK, CV, "simpan_syarat_supplier", { versi: 1, supplier_id: "00000000-0000-4000-8000-00000000beef", tempo_hari: 1 }, o))
      .toMatchObject({ kode: "SUPPLIER_TIDAK_DITEMUKAN" });
    expect((await aksi(k, PEMILIK, CV, "simpan_syarat_supplier", { versi: 1, supplier_id: s, tempo_hari: -1 }, o)).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await aksi(k, SENIOR, CV, "simpan_syarat_supplier", { versi: 1, supplier_id: s, tempo_hari: 1 }, o)).kode).toBe("PERAN_TIDAK_BOLEH");
    expect((await aksi(k, SENIOR, TOKO2, "simpan_syarat_supplier", { versi: 1, supplier_id: s, tempo_hari: 1 }, o)).kode).toBe("BUKAN_ANGGOTA");
  });
});

describe("impor_supplier", () => {
  const impor = (baris: Record<string, unknown>[], opsi: Record<string, unknown> = o) =>
    aksi(k, PEMILIK, CV, "impor_supplier", { versi: 1, batch_impor: "uji-supplier", supplier: baris }, opsi);

  it("refuses the whole file on any row error, with every row listed; nothing is written", async () => {
    const n = await hitungBaris(k, "supplier");
    const j = await impor([
      { baris: 2, a: "CONTOH Supplier", b: "0123456789012345", c: "Ya" },
      { baris: 3, a: "PT Benar Uji", i: "nanti CONTOH - hapus ini" },
      { baris: 4, a: "PT Ganda Uji" }, { baris: 5, a: "pt  ganda uji" },
      { baris: 6, a: "PT Angka Uji", b: 123456789012345 },
      { baris: 7, a: "PT Pendek Uji", b: "12.345" },
      { baris: 8, a: "PT Pilihan Uji", c: "Mungkin", g: "ya", h: "x" },
      { baris: 9, a: "PT Tempo Uji", f: "400" },
      { baris: 10, a: "" , d: "alamat tanpa nama" },
      { baris: 11, a: "PT Alamat Uji", d: "x".repeat(201), e: "y".repeat(41) },
    ]);
    expect(j.kode).toBe("IMPOR_ADA_GALAT");
    const g = j.rincian.baris.map((x: { baris: number; kolom: string; kode: string }) => `${x.baris}${x.kolom}:${x.kode}`);
    expect(g).toEqual(["2A:BARIS_CONTOH", "3I:BARIS_CONTOH", "5A:NAMA_SUPPLIER_GANDA", "6B:NPWP_SEBAGAI_ANGKA", "7B:NPWP_TIDAK_VALID",
      "8C:BARIS_TIDAK_VALID", "8H:BARIS_TIDAK_VALID", "9F:BARIS_TIDAK_VALID", "10A:BARIS_TIDAK_VALID", "11D:BARIS_TIDAK_VALID",
      "11E:BARIS_TIDAK_VALID"]);
    expect(await hitungBaris(k, "supplier")).toBe(n);
    expect((await impor([{ baris: 2, a: "PT Cek Uji", j: "OK" }])).rincian).toEqual({ kolom: "supplier.j" });
    expect((await impor([{ baris: 2, a: { x: 1 } }])).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await aksi(k, KASIR, CV, "impor_supplier", { versi: 1, batch_impor: "x", supplier: [] }, o)).kode).toBe("PERAN_TIDAK_BOLEH");
  });

  it("loads on the templates' rules, then a re-run with empty cells keeps stored values and changes nothing", async () => {
    await rutin(k, async () => {
      await k.query("UPDATE barang SET supplier_utama_id = NULL, supplier_utama_tertunda = 'PT Impor Kayu Uji' WHERE id = $1", [BRG.kabel]);
      await k.query("UPDATE barang SET supplier_utama_id = NULL, supplier_utama_tertunda = 'Belum Ada Uji' WHERE id = $1", [BRG.cat]);
    });
    const baris = [
      { baris: 1 }, // blank row skipped
      { baris: 2, a: "PT Impor Kayu Uji", b: "01.234.567.8-901.000", c: " Ya ", d: "Jl. Impor 1", e: 81234567, f: "30", g: "Ya", h: "Tidak",
        i: "contoh warna putih" },
      { baris: 3, a: "Toko Impor Uji", c: "Tidak", g: "Tidak" },
      { baris: 4, a: "Toko Impor Uji", c: "tidak", g: "TIDAK", h: "Ya" },
      { baris: 5, a: "PT Pkp Kosong Uji" },
    ];
    const j = await aksiOk(k, PEMILIK, CV, "impor_supplier", { versi: 1, batch_impor: "uji-1", supplier: baris }, o);
    const l = j.data.laporan;
    expect(l).toMatchObject({ supplier_baru: 4, supplier_diubah: 0, barang_ditautkan: 1,
      npwp_15: [{ baris: 2, nama: "PT Impor Kayu Uji", npwp: "012345678901000" }],
      telepon_angka: [{ baris: 2, nama: "PT Impor Kayu Uji", telepon: "81234567" }], barang_belum_cocok: ["Belum Ada Uji"] });
    expect(l.mirip.map((x: { baris: number }) => x.baris).sort()).toEqual([3, 4]);
    expect(l.tidak_ada_di_berkas.length).toBeGreaterThan(0);
    const r = await k.query("SELECT nama, npwp, pkp, tempo_hari, harga_termasuk_ppn, ekspedisi, aktif, telepon, catatan FROM supplier WHERE nama_kunci = ANY($1) ORDER BY nama",
      [["pt impor kayu uji", "toko impor uji", "toko impor uji", "pt pkp kosong uji"]]);
    expect(r.rows).toEqual([
      { nama: "PT Impor Kayu Uji", npwp: "012345678901000", pkp: true, tempo_hari: 30, harga_termasuk_ppn: true, ekspedisi: false, aktif: true,
        telepon: "81234567", catatan: null },
      { nama: "PT Pkp Kosong Uji", npwp: null, pkp: null, tempo_hari: 0, harga_termasuk_ppn: null, ekspedisi: false, aktif: true, telepon: null, catatan: null },
      { nama: "Toko Impor Uji", npwp: null, pkp: false, tempo_hari: 0, harga_termasuk_ppn: false, ekspedisi: true, aktif: true, telepon: null, catatan: null },
      { nama: "Toko Impor Uji", npwp: null, pkp: false, tempo_hari: 0, harga_termasuk_ppn: false, ekspedisi: false, aktif: true, telepon: null, catatan: null },
    ]);
    expect((await k.query("SELECT supplier_utama_id FROM barang WHERE id = $1", [BRG.kabel])).rows[0].supplier_utama_id).not.toBeNull();
    // the owner switches one off; a re-run with empty cells keeps everything and leaves aktif alone
    const id = (await k.query("SELECT id FROM supplier WHERE nama_kunci = 'pt impor kayu uji'")).rows[0].id;
    await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id, aktif: false } }, o);
    const sebelum = await k.query("SELECT * FROM supplier ORDER BY id");
    const audit = await hitungBaris(k, "log_audit", "tabel = 'supplier'");
    const j2 = await aksiOk(k, PEMILIK, CV, "impor_supplier", { versi: 1, batch_impor: "uji-2", supplier: [
      { baris: 2, a: "PT Impor Kayu Uji" }, { baris: 3, a: "Toko Impor Uji" }, { baris: 4, a: "Toko Impor Uji" }, { baris: 5, a: "PT Pkp Kosong Uji" }] }, o);
    expect(j2.data.laporan).toMatchObject({ supplier_baru: 0, supplier_diubah: 0, barang_ditautkan: 0 });
    expect((await k.query("SELECT * FROM supplier ORDER BY id")).rows).toEqual(sebelum.rows);
    expect(await hitungBaris(k, "log_audit", "tabel = 'supplier'")).toBe(audit);
    // a missing supplier is reported, not switched off
    expect(j2.data.laporan.tidak_ada_di_berkas.map((x: { nama: string }) => x.nama)).toContain("PT Sinar Uji Abadi");
    expect((await k.query("SELECT aktif FROM supplier WHERE nama_kunci = 'pt sinar uji abadi'")).rows[0].aktif).toBe(true);
    // a filled cell on a re-run changes that column only; column I is never stored
    const j3 = await aksiOk(k, PEMILIK, CV, "impor_supplier", { versi: 1, batch_impor: "uji-3", supplier: [
      { baris: 2, a: "PT Pkp Kosong Uji", c: "Ya", i: "dicek uji" }] }, o);
    expect(j3.data.laporan.supplier_diubah).toBe(1);
    expect((await k.query("SELECT pkp, catatan FROM supplier WHERE nama_kunci = 'pt pkp kosong uji'")).rows[0]).toEqual({ pkp: true, catatan: null });
  });
});

describe("packages/kontrak", () => {
  it("the zod schemas accept every payload the routines accepted in this file", async () => {
    const { ditolak, aksi: dilihat } = await zodMenerima(k);
    expect(ditolak).toEqual([]);
    for (const a of ["simpan_supplier", "simpan_syarat_supplier", "impor_supplier"]) expect(dilihat).toContain(a);
  });
});
