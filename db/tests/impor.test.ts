// Imports (spec 4.5 "Imports", templates notes; templat-barang v5, templat-pelanggan v4; 10.2 impor.test.ts).
// Every name is invented.
import type { DataImporBarang, DataImporPelanggan } from "../../packages/kontrak/src/index.ts";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, SENIOR, TOKO2, aksi, aksiOk, hitungBaris, isiUji, kunciBaru } from "./isi-uji.ts";

let db: DbUji;
let k: pg.Client;
beforeAll(async () => {
  db = await isiUji("impor");
  k = db.klien;
});
afterAll(async () => {
  await db?.tutup();
});

type Baris = Record<string, unknown>;
const imporBarang = (barang: Baris[], satuan_harga: Baris[] = [], toqoo: Baris[] = []) =>
  aksi(k, PEMILIK, CV, "impor_barang", { versi: 1, batch_impor: "uji-batch", barang, satuan_harga, toqoo });
const imporPelanggan = (pelanggan: Baris[], uid = PEMILIK) =>
  aksi(k, uid, CV, "impor_pelanggan", { versi: 1, batch_impor: "uji-plg", pelanggan });
const galat = (j: { kode: string; rincian: { baris?: { lembar: string; baris: number; kolom: string; kode: string }[] } }) =>
  (j.rincian?.baris ?? []).map((g) => `${g.lembar}:${g.baris}:${g.kolom}:${g.kode}`);
// every key of the kontrak report types, so an answer key added or dropped on one side fails here
const KUNCI_LAPORAN_BARANG = Object.keys({ barang_baru: 1, barang_diubah: 1, satuan_baru: 1, satuan_diubah: 1, harga_baru: 1, kode_toqoo_dipindah: 1,
  supplier_belum_cocok: 1, peringatan: 1 } satisfies Record<keyof DataImporBarang["laporan"] | "satuan_diubah", 1>).sort();
const KUNCI_LAPORAN_PELANGGAN = Object.keys({ pelanggan_baru: 1, pelanggan_diubah: 1, syarat_baru: 1, syarat_diubah: 1, diturunkan: 1,
  peringatan: 1 } satisfies Record<keyof DataImporPelanggan["laporan"], 1>).sort();
const brg = async (kode: string) => (await k.query("SELECT * FROM barang WHERE kode_kunci = lower($1)", [kode])).rows[0];

describe("impor_barang", () => {
  const B = (baris: number, a: string, lain: Baris = {}) =>
    ({ baris, a, b: `Barang ${a}`, d: "Impor", e: "CV", f: "lembar", ...lain });
  const S = (baris: number, a: string, lain: Baris = {}) => ({ baris, a, b: "lembar", c: "1", d: "10000", ...lain });

  it("loads new items with units and prices; skips blank rows; satuan in lower case; first kategori spelling wins", async () => {
    const j = await imporBarang([
      B(2, "IB-1", { d: "Kayu Impor", f: "Lembar", g: "9", h: "122x244", j: "5" }),
      { baris: 3, a: "", b: " ", m: null },
      B(4, "IB-2", { d: "KAYU IMPOR", f: "meter" }),
    ], [S(2, "IB-1", { b: "LEMBAR", e: "9500", f: "9000" }), S(3, "IB-1", { b: "ikat", c: "10", d: "95000" }), S(4, "ib-2", { b: "meter" })]);
    expect(j.ok).toBe(true);
    expect(j.data.laporan).toMatchObject({ barang_baru: 2, barang_diubah: 0, satuan_baru: 3, harga_baru: 5 });
    expect(Object.keys(j.data.laporan).sort()).toEqual(KUNCI_LAPORAN_BARANG);
    expect(await brg("IB-1")).toMatchObject({ toko_id: CV, kategori: "Kayu Impor", satuan_dasar: "lembar", tebal_mm: "9.00",
      stok_minimum: "5.000", aktif: true, qty_pecahan_boleh: false });
    expect(await brg("IB-2")).toMatchObject({ kategori: "Kayu Impor", qty_pecahan_boleh: true });
    const h = await k.query("SELECT DISTINCT sumber, batch_impor FROM harga WHERE barang_id = (SELECT id FROM barang WHERE kode = 'IB-1')");
    expect(h.rows).toEqual([{ sumber: "impor", batch_impor: "uji-batch" }]);
  });

  it("a second identical run changes nothing", async () => {
    const isi = [B(2, "IB-1", { d: "Kayu Impor", f: "Lembar", g: "9", h: "122x244", j: "5" }), B(4, "IB-2", { d: "KAYU IMPOR", f: "meter" })];
    const sh = [S(2, "IB-1", { e: "9500", f: "9000" }), S(3, "IB-1", { b: "ikat", c: "10", d: "95000" }), S(4, "IB-2", { b: "meter" })];
    const jumlah = async () => [await hitungBaris(k, "barang"), await hitungBaris(k, "satuan_jual"), await hitungBaris(k, "harga"),
      await hitungBaris(k, "log_audit")];
    const sebelum = await jumlah();
    const j = await imporBarang(isi, sh);
    expect(j.data.laporan).toMatchObject({ barang_baru: 0, barang_diubah: 0, satuan_baru: 0, harga_baru: 0 });
    // IB-2 is a meter item stored true with M empty: no PECAHAN_KOSONG_TETAP
    expect(j.peringatan).toEqual([]);
    expect(await jumlah()).toEqual(sebelum);
  });

  it("an empty price keeps the price, an unchanged one adds no row; an empty optional cell keeps the stored value", async () => {
    const n = await hitungBaris(k, "harga");
    const j = await imporBarang([{ baris: 2, a: "IB-1" }], [S(2, "IB-1", { d: "10500" }), S(3, "IB-1", { b: "ikat", c: "10", d: "" })]);
    expect(j.data.laporan).toMatchObject({ barang_diubah: 0, harga_baru: 1 });
    expect(await hitungBaris(k, "harga")).toBe(n + 1);
    expect(await brg("IB-1")).toMatchObject({ tebal_mm: "9.00", ukuran_lembar: "122x244", kategori: "Kayu Impor" });
  });

  it("a unit missing from the file is reported, not deleted; aktif is untouched on a re-run", async () => {
    await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: (await brg("IB-1")).id, aktif: false } });
    const j = await imporBarang([B(2, "IB-1", { b: "Barang IB-1 Baru", d: "Kayu Impor", g: "9", h: "122x244", j: "5" })], [S(2, "IB-1", { d: "10500" })]);
    expect(j.data.laporan.barang_diubah).toBe(1);
    expect(j.data.laporan.peringatan).toEqual([expect.objectContaining({ pesan: expect.stringContaining('"ikat"') })]);
    expect(await hitungBaris(k, "satuan_jual", "barang_id = $1", [(await brg("IB-1")).id])).toBe(2);
    expect((await brg("IB-1")).aktif).toBe(false);
  });

  it("Boleh dijual pecahan (M): ya / TIDAK accepted; empty on a re-run keeps; 0,5 is a row error", async () => {
    await imporBarang([B(2, "IB-3", { f: "meter", m: "TIDAK" }), B(3, "IB-4", { m: " ya " })], [S(2, "IB-3", { b: "meter" }), S(3, "IB-4")]);
    expect((await brg("IB-3")).qty_pecahan_boleh).toBe(false);
    expect((await brg("IB-4")).qty_pecahan_boleh).toBe(true);
    const j = await imporBarang([B(2, "IB-3", { f: "meter" })]);
    expect((await brg("IB-3")).qty_pecahan_boleh).toBe(false);
    expect(j.peringatan).toEqual([expect.objectContaining({ kode: "PECAHAN_KOSONG_TETAP", rincian: { baris: 2, kode: "IB-3" } })]);
    expect(galat(await imporBarang([B(2, "IB-3", { f: "meter", m: "0,5" })]))).toEqual(["Barang:2:M:BARIS_TIDAK_VALID"]);
    // M 'Ya' on the re-run sets it, without a warning
    const ya = await imporBarang([B(2, "IB-3", { f: "meter", m: "Ya" })]);
    expect(ya.peringatan).toEqual([]);
    expect((await brg("IB-3")).qty_pecahan_boleh).toBe(true);
    // 'METER ' (another case, a trailing space) with M empty on insert: true, no warning
    const mt = await imporBarang([B(2, "IB-5", { f: "METER " })], [S(2, "IB-5", { b: "meter" })]);
    expect(mt.ok).toBe(true);
    expect(mt.peringatan).toEqual([]);
    expect(await brg("IB-5")).toMatchObject({ satuan_dasar: "meter", qty_pecahan_boleh: true });
  });

  it("whole-number cells refuse a '.' or ',' in text (a thousands separator is never read as a decimal one)", async () => {
    const j = await imporBarang([B(2, "IB-R1", { j: "1.000" }), B(3, "IB-R2"), B(4, "IB-R3")], [
      S(2, "IB-R1", { d: "350,000", e: "325.000" }), S(3, "IB-R2", { d: "1.500.000", f: "9.500" }),
      S(4, "IB-R3", { d: "10.000" }), S(5, "IB-R3", { b: "ikat", c: "1.500", d: "15000" })]);
    expect(galat(j)).toEqual(["Barang:2:J:BARIS_TIDAK_VALID",
      "Satuan & Harga:2:D:HARGA_TIDAK_VALID", "Satuan & Harga:2:E:HARGA_TIDAK_VALID",
      "Satuan & Harga:3:D:HARGA_TIDAK_VALID", "Satuan & Harga:3:F:HARGA_TIDAK_VALID",
      "Satuan & Harga:4:D:HARGA_TIDAK_VALID", "Satuan & Harga:5:C:BARIS_TIDAK_VALID"]);
    expect(await brg("IB-R1")).toBeUndefined();
    // digits only, a JSON number, and a decimal Isi ('2,5') are accepted
    const ok = await imporBarang([B(2, "IB-R1", { j: "1000" })], [S(2, "IB-R1", { d: "350000", e: 325000 }),
      S(3, "IB-R1", { b: "ikat", c: "2,5", d: "875000" })]);
    expect(ok.ok).toBe(true);
    const h = await k.query(`SELECT s.satuan, s.isi, h.tingkat, h.harga FROM harga h JOIN satuan_jual s ON s.id = h.satuan_jual_id
      WHERE h.barang_id = (SELECT id FROM barang WHERE kode = 'IB-R1') ORDER BY 1, 3`);
    expect(h.rows).toEqual([{ satuan: "ikat", isi: "2.500", tingkat: "standar", harga: "875000" },
      { satuan: "lembar", isi: "1.000", tingkat: "standar", harga: "350000" }, { satuan: "lembar", isi: "1.000", tingkat: "tukang", harga: "325000" }]);
    expect((await brg("IB-R1")).stok_minimum).toBe("1000.000");
  });

  it("a code with an invisible character (U+00A0, U+200B, soft hyphen, bidi isolate, variation selector, filler) is a row error", async () => {
    expect(galat(await imporBarang([B(2, "AB\u00a0CD"), B(3, "AB\u200bCD")], [S(2, "AB\u00a0CD"), S(3, "AB\u200bCD")])))
      .toEqual(["Barang:2:A:BARIS_TIDAK_VALID", "Barang:3:A:BARIS_TIDAK_VALID",
        "Satuan & Harga:2:A:BARANG_TIDAK_DITEMUKAN", "Satuan & Harga:3:A:BARANG_TIDAK_DITEMUKAN"]);
    const aneh = ["PL\u00ad2", "PL\u20662", "PL\ufe0f2", "PL\u31642", "PL\u034f2", "PL\u{e0020}2", "PL\u28002"];
    expect(galat(await imporBarang(aneh.map((a, i) => B(2 + i, a)), aneh.map((a, i) => S(2 + i, a)))))
      .toEqual([...aneh.map((_a, i) => `Barang:${2 + i}:A:BARIS_TIDAK_VALID`), ...aneh.map((_a, i) => `Satuan & Harga:${2 + i}:A:BARANG_TIDAK_DITEMUKAN`)]);
    // Latin letters with diacritics and ASCII signs stay codes
    const ok = await imporBarang([B(2, "IB-É/ñ#1")], [S(2, "IB-É/ñ#1")]);
    expect(ok.ok).toBe(true);
  });

  it("the store locks come before every check: a second import of one new code waits and then sees it (TOKO_TIDAK_BOLEH_BERUBAH)", async () => {
    const b = await db.bukaLagi();
    try {
      await b.query("BEGIN");
      const pertama = await b.query("SELECT jalankan_aksi('impor_barang', $1, $2, $3, $4::jsonb) AS j", [PEMILIK, CV, kunciBaru(),
        JSON.stringify({ versi: 1, batch_impor: "b1", barang: [B(2, "IB-L1")], satuan_harga: [S(2, "IB-L1")] })]);
      expect(pertama.rows[0].j.ok).toBe(true);
      const kedua = imporBarang([B(2, "IB-L1", { e: "Toko kedua", f: "kaleng" })], [S(2, "IB-L1", { b: "kaleng" })]);
      await new Promise((r) => setTimeout(r, 300));
      await b.query("COMMIT");
      expect(galat(await kedua)).toEqual(["Barang:2:E:TOKO_TIDAK_BOLEH_BERUBAH"]);
      expect((await brg("IB-L1")).toko_id).toBe(CV);
    } finally {
      await b.end();
    }
  });

  it("the store lock of EVERY store is taken, whatever the caller's role there: a pemilik of the CV only waits on TOKO2's", async () => {
    await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: SENIOR, peran: "pemilik" });
    const b = await db.bukaLagi();
    try {
      await b.query("BEGIN");
      await b.query("SELECT pg_advisory_xact_lock(7102, hashtext($1))", [TOKO2]);
      let selesai = false;
      const imp = aksi(k, SENIOR, CV, "impor_barang", { versi: 1, batch_impor: "s1", barang: [B(2, "IB-SL1")], satuan_harga: [S(2, "IB-SL1")] })
        .finally(() => { selesai = true; });
      await new Promise((r) => setTimeout(r, 400));
      expect(selesai).toBe(false);
      await b.query("COMMIT");
      expect((await imp).ok).toBe(true);
    } finally {
      await b.end();
      await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: SENIOR, peran: "kasir_senior" });
    }
  });

  it("a new code cannot appear on the other store while a one-store owner imports it: simpan_barang on TOKO2 waits, then KODE_SUDAH_DIPAKAI", async () => {
    await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: SENIOR, peran: "pemilik" });
    const b = await db.bukaLagi();
    try {
      await b.query("BEGIN");
      const imp = await aksi(b, SENIOR, CV, "impor_barang", { versi: 1, batch_impor: "s2", barang: [B(2, "IB-VF1", { b: "Nama dari senior" })],
        satuan_harga: [S(2, "IB-VF1", { d: "77777" })] });
      expect(imp.ok).toBe(true);
      let selesai = false;
      const lain = aksi(k, PEMILIK, TOKO2, "simpan_barang", { versi: 1, barang: { id: null, kode: "IB-VF1", nama: "Nama toko dua",
        kategori: "Cat", satuan_dasar: "kaleng" }, satuan: [{ id: null, satuan: "kaleng", isi: "1" }] }).finally(() => { selesai = true; });
      await new Promise((r) => setTimeout(r, 400));
      expect(selesai).toBe(false);
      await b.query("COMMIT");
      expect((await lain).kode).toBe("KODE_SUDAH_DIPAKAI");
      expect(await brg("IB-VF1")).toMatchObject({ toko_id: CV, nama: "Nama dari senior", diubah_oleh: SENIOR });
    } finally {
      await b.end();
      await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: SENIOR, peran: "kasir_senior" });
    }
  });

  it("backstop: an item that appears between the checks and the apply loop (a write without the store lock) refuses the import", async () => {
    await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: SENIOR, peran: "pemilik" });
    const tahan = await db.bukaLagi();
    const sisip = await db.bukaLagi();
    try {
      // a row lock on a CV item makes the import pause in its apply loop, after every check
      await tahan.query("BEGIN");
      await tahan.query("SELECT 1 FROM barang WHERE kode_kunci = 'uji-trp9' FOR UPDATE");
      const imp = aksi(k, SENIOR, CV, "impor_barang", { versi: 1, batch_impor: "s3",
        barang: [{ baris: 2, a: "UJI-TRP9", b: "Triplek Uji 9 mm Ganti" }, B(3, "IB-VF2", { b: "Nama dari senior" })],
        satuan_harga: [S(2, "IB-VF2", { d: "77777" })] });
      await new Promise((r) => setTimeout(r, 400));
      // meanwhile the code is written on TOKO2 by a path that takes no store lock (a hand-written routine)
      await sisip.query("BEGIN");
      await sisip.query("SELECT set_config('pos.rutin', 'uji', true)");
      await sisip.query(`INSERT INTO barang (id, toko_id, kode, kode_kunci, nama, kategori, satuan_dasar, qty_pecahan_boleh, aktif,
        dibuat_pada, dibuat_oleh, diubah_pada, diubah_oleh) VALUES (gen_random_uuid(), $1, 'IB-VF2', 'ib-vf2', 'Nama toko dua', 'Cat',
        'kaleng', false, true, now(), $2, now(), $2)`, [TOKO2, PEMILIK]);
      await sisip.query("COMMIT");
      await tahan.query("COMMIT");
      const j = await imp;
      expect(galat(j)).toEqual(["Barang:3:E:TOKO_TIDAK_BOLEH_BERUBAH"]);
      expect(j.rincian.baris[0].pesan).toContain("berubah selama impor");   // the apply loop's backstop, not a check
      expect(await brg("IB-VF2")).toMatchObject({ toko_id: TOKO2, nama: "Nama toko dua", diubah_oleh: PEMILIK });
      expect(await brg("UJI-TRP9")).toMatchObject({ nama: "Triplek Uji 9 mm" });
      expect(await hitungBaris(k, "harga", "barang_id = (SELECT id FROM barang WHERE kode_kunci = 'ib-vf2')")).toBe(0);
    } finally {
      await tahan.end();
      await sisip.end();
      await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: SENIOR, peran: "kasir_senior" });
    }
  });

  it("every price row added is in the audit log, one row per store (tabel harga), as ubah_harga logs it", async () => {
    const j = await imporBarang([B(2, "IB-AU1"), B(3, "IB-AU2", { e: "Toko kedua", f: "kaleng" })],
      [S(2, "IB-AU1", { d: "1000", e: "900" }), S(3, "IB-AU2", { b: "kaleng", d: "5000" })]);
    expect(j.data.laporan.harga_baru).toBe(3);
    const ubah = await imporBarang([], [S(2, "IB-AU1", { d: "1", e: "900", f: "800" })]);
    expect(ubah.data.laporan.harga_baru).toBe(2);
    const a = async (kunci: string) => (await k.query(`SELECT a.toko_id, a.rekaman_id, a.sebelum, a.sesudah FROM log_audit a
      JOIN permintaan_aksi p ON p.id = a.permintaan_aksi_id WHERE p.kunci = $1 AND a.tabel = 'harga' ORDER BY a.toko_id`, [kunci])).rows;
    const pertama = await a(j.kunci);
    expect(pertama.map((x) => [x.toko_id, x.sebelum, x.sesudah.length])).toEqual([[CV, null, 2], [TOKO2, null, 1]]);
    expect(pertama[1].sesudah[0]).toMatchObject({ tingkat: "standar", harga: 5000, harga_lama: null,
      barang_id: (await brg("IB-AU2")).id });
    const kedua = await a(ubah.kunci);
    expect(kedua).toHaveLength(1);
    expect(kedua[0].sesudah.map((x: { tingkat: string; harga: number; harga_lama: number | null }) => [x.tingkat, x.harga, x.harga_lama]))
      .toEqual([["standar", 1, 1000], ["langganan", 800, null]]);
    const ids = await k.query("SELECT id FROM harga WHERE batch_impor = 'uji-batch' AND barang_id = $1 AND harga IN (1, 800)", [(await brg("IB-AU1")).id]);
    expect(kedua[0].sesudah.map((x: { id: string }) => x.id).sort()).toEqual(ids.rows.map((x) => x.id).sort());
  });

  it("the global supplier lock (7103, 0) is taken: held elsewhere, the import waits and answers SIBUK", async () => {
    const b = await db.bukaLagi();
    try {
      await b.query("SELECT pg_advisory_lock(7103, 0)");
      expect((await imporBarang([B(2, "IB-L2")], [S(2, "IB-L2")])).kode).toBe("SIBUK");
    } finally {
      await b.end();
    }
    expect(await brg("IB-L2")).toBeUndefined();
  }, 15_000);

  it("each CONTOH form is refused BARIS_CONTOH; a note 'minta contoh warna' is accepted", async () => {
    const j = await imporBarang([
      B(2, "CONTOH-01"), B(3, "IB-C1", { b: "contoh triplek" }), B(4, "IB-C2", { l: "CONTOH - hapus baris ini" }),
      B(5, "IB-C3", { l: "minta contoh warna" }),
    ], [S(2, "IB-C3"), S(3, "IB-C3", { b: "ikat", c: "5", h: "CONTOH - hapus" })]);
    expect(j.kode).toBe("IMPOR_ADA_GALAT");
    expect(galat(j)).toEqual(["Barang:2:A:BARIS_CONTOH", "Barang:3:B:BARIS_CONTOH", "Barang:4:L:BARIS_CONTOH",
      "Satuan & Harga:3:H:BARIS_CONTOH"]);
    expect(await brg("IB-C3")).toBeUndefined();   // nothing is saved
  });

  it("collects every row error: a code twice, a Toqoo ID twice, a bad store label, missing columns, a new item without units", async () => {
    const j = await imporBarang([
      B(2, "IB-D1", { c: "TQ-X1, TQ-X2" }), B(3, "ib-d1"), B(4, "IB-D2", { c: "tq-x1" }), B(5, "IB-D3", { e: "Toko ketiga" }),
      { baris: 6, a: "IB-D4", b: "Tanpa Kategori", e: "CV", f: "lembar" }, B(7, "IB-D5", { g: "abc", i: "0" }),
    ], [S(2, "IB-D1"), S(3, "IB-TIDAK-ADA"), S(4, "IB-D1", { b: "ikat", c: "0" }), S(5, "IB-D2", { b: "lembar", c: "2" }),
      S(6, "IB-D3", { d: "12.5" })]);
    expect(galat(j)).toEqual([
      "Barang:3:A:KODE_SUDAH_DIPAKAI", "Barang:4:C:KODE_TOQOO_GANDA", "Barang:5:E:BARIS_TIDAK_VALID", "Barang:6:A:BARIS_TIDAK_VALID",
      "Barang:6:D:BARIS_TIDAK_VALID", "Barang:7:A:BARIS_TIDAK_VALID", "Barang:7:G:BARIS_TIDAK_VALID", "Barang:7:I:BARIS_TIDAK_VALID",
      "Satuan & Harga:3:A:BARANG_TIDAK_DITEMUKAN", "Satuan & Harga:4:C:BARIS_TIDAK_VALID", "Satuan & Harga:5:C:SATUAN_DASAR_WAJIB_ISI_1",
      "Satuan & Harga:6:D:HARGA_TIDAK_VALID"]);
  });

  it("an item's store never changes (TOKO_TIDAK_BOLEH_BERUBAH); a new unit needs Standar (HARGA_STANDAR_WAJIB)", async () => {
    expect(galat(await imporBarang([B(2, "UJI-TRP9", { e: "Toko kedua" })]))).toEqual(["Barang:2:E:TOKO_TIDAK_BOLEH_BERUBAH"]);
    expect(galat(await imporBarang([], [S(2, "UJI-TRP9", { b: "kodi", c: "20", d: "" })]))).toEqual(["Satuan & Harga:2:D:HARGA_STANDAR_WAJIB"]);
  });

  it("a store the caller does not own is PERAN_TIDAK_BOLEH per row; TOKO2 items load for its owner", async () => {
    const j = await imporBarang([B(2, "IB-T2", { e: "toko KEDUA", f: "kaleng" })], [S(2, "IB-T2", { b: "kaleng", d: "50000" })]);
    expect(j.ok).toBe(true);
    expect((await brg("IB-T2")).toko_id).toBe(TOKO2);
    await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: SENIOR, peran: "kasir" });
    await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: SENIOR, peran: "pemilik" });
    const s = await aksi(k, SENIOR, CV, "impor_barang", { versi: 1, batch_impor: "b", barang: [B(2, "IB-T3", { e: "Toko kedua" })],
      satuan_harga: [S(2, "IB-T3")] });
    expect(galat(s)).toEqual(["Barang:2:E:PERAN_TIDAK_BOLEH"]);
    await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: SENIOR, peran: "kasir_senior" });
  });

  it("a satuan_harga row with key g (Harga modal) refuses the whole call MUATAN_TIDAK_VALID", async () => {
    const j = await imporBarang([B(2, "IB-G")], [S(2, "IB-G", { g: "8000" })]);
    expect(j).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "satuan_harga.g" } });
  });

  it("Supplier utama (K): an unknown name is kept as pending and listed in laporan.supplier_belum_cocok (4.6)", async () => {
    const j = await imporBarang([B(2, "IB-K", { k: "  PT  Pemasok   Uji " })], [S(2, "IB-K")]);
    expect((await brg("IB-K")).supplier_utama_tertunda).toBe("PT Pemasok Uji");
    expect(j.data.laporan.supplier_belum_cocok).toEqual([{ baris: 2, kode: "IB-K", nama: "PT Pemasok Uji" }]);
    expect(j.data.laporan.peringatan).toEqual([]);
  });

  it("a Toqoo ID on an item of a store the caller does not own: C is BARANG_TOKO_LAIN, a name row is skipped", async () => {
    await aksiOk(k, PEMILIK, TOKO2, "simpan_barang", { versi: 1, barang: { id: BRG.cat }, kode_toqoo: ["TQ-T2-CAT"] });
    await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: SENIOR, peran: "pemilik" });
    try {
      const imp = (barang: Baris[], sh: Baris[], toqoo: Baris[] = []) =>
        aksi(k, SENIOR, CV, "impor_barang", { versi: 1, batch_impor: "s", barang, satuan_harga: sh, toqoo });
      expect(galat(await imp([B(2, "IB-X1", { c: "tq-t2-cat" })], [S(2, "IB-X1")]))).toEqual(["Barang:2:C:BARANG_TOKO_LAIN"]);
      const n = await imp([], [], [{ baris: 2, kode_toqoo: "TQ-T2-CAT", nama_toqoo: "Nama dari toko lain" }]);
      expect(n.ok).toBe(true);
      expect(n.data.laporan.peringatan).toEqual([expect.objectContaining({ lembar: "Toqoo", baris: 2 })]);
      const t = await k.query("SELECT barang_id, nama_toqoo FROM barang_toqoo WHERE kode_kunci = 'tq-t2-cat'");
      expect(t.rows[0]).toEqual({ barang_id: BRG.cat, nama_toqoo: null });
    } finally {
      await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: SENIOR, peran: "kasir_senior" });
    }
  });

  it("Toqoo IDs in C are moved from another item and reported; Toqoo name rows set names, warn, never refuse", async () => {
    const j = await imporBarang([B(2, "IB-1", { c: "TQ-UJI-001 , TQ-IB-1" })], [S(2, "IB-1")], [
      { baris: 2, kode_toqoo: "tq-ib-1", nama_toqoo: "Triplek IB nama toqoo" },
      { baris: 3, kode_toqoo: "TQ-TIDAK-ADA", nama_toqoo: "Tidak ada" },
      { baris: 4, kode_toqoo: "TQ-UJI-001", nama_toqoo: "N".repeat(120) },
    ]);
    expect(j.ok).toBe(true);
    expect(j.data.laporan.kode_toqoo_dipindah).toEqual([expect.objectContaining({ kode_toqoo: "TQ-UJI-001", dari_barang: "UJI-TRP9", baris: 2 })]);
    const t = await k.query("SELECT kode_kunci, nama_toqoo, barang_id FROM barang_toqoo WHERE kode_kunci IN ('tq-ib-1', 'tq-uji-001') ORDER BY 1");
    expect(t.rows.map((x) => [x.kode_kunci, x.nama_toqoo?.length])).toEqual([["tq-ib-1", 21], ["tq-uji-001", 100]]);
    expect(t.rows[1].barang_id).not.toBe(BRG.trip);
    expect(j.data.laporan.peringatan.map((p: { pesan: string }) => p.pesan).join("|")).toMatch(/TQ-TIDAK-ADA.*\|.*dipotong/);
    // a call with only toqoo rows is accepted
    expect((await imporBarang([], [], [{ baris: 2, kode_toqoo: "TQ-IB-1", nama_toqoo: "Nama baru" }])).ok).toBe(true);
  });
});

describe("impor_pelanggan", () => {
  const P = (baris: number, s: string, lain: Baris = {}) =>
    ({ baris, s, a: `Pelanggan ${s}`, d: "Langganan", e: "Badan", ...lain });
  const plg = async (kode: string) => (await k.query("SELECT * FROM pelanggan WHERE kode_kunci = lower($1)", [kode])).rows[0];

  it("loads customers with list values in any case and terms only for filled stores", async () => {
    const j = await imporPelanggan([
      P(2, "IP-1", { d: "tukang", e: "orang pribadi", b: "0812-0000-0001", j: "TUKANG", k: "ya", l: "2000000", m: "30" }),
      P(3, "IP-2", { f: "NPWP", g: "0123456789012345", h: "Faktur pajak", c: "Jl. Uji 2", i: "Ya", n: "Langganan" }),
      { baris: 4 },
    ]);
    expect(j.ok).toBe(true);
    expect(j.data.laporan).toMatchObject({ pelanggan_baru: 2, pelanggan_diubah: 0, syarat_baru: 2, syarat_diubah: 0, diturunkan: [] });
    expect(Object.keys(j.data.laporan).sort()).toEqual(KUNCI_LAPORAN_PELANGGAN);
    expect(await plg("IP-1")).toMatchObject({ jenis: "tukang", orang_badan: "orang_pribadi", jenis_nota_biasa: "eceran", terima_komisi: false });
    expect(await plg("IP-2")).toMatchObject({ jenis_identitas: "npwp", jenis_nota_biasa: "faktur_pajak", terima_komisi: true });
    const s = await k.query("SELECT p.kode, s.toko_id, s.tingkat_harga, s.tempo_boleh, s.limit_tempo, s.lama_tempo_hari FROM syarat_pelanggan_toko s JOIN pelanggan p ON p.id = s.pelanggan_id WHERE p.kode LIKE 'IP-%' ORDER BY 1");
    expect(s.rows).toEqual([
      { kode: "IP-1", toko_id: CV, tingkat_harga: "tukang", tempo_boleh: true, limit_tempo: "2000000", lama_tempo_hari: 30 },
      { kode: "IP-2", toko_id: TOKO2, tingkat_harga: "langganan", tempo_boleh: false, limit_tempo: null, lama_tempo_hari: null }]);
  });

  it("a faktur or komisi customer without a 16-digit ID is downgraded and listed; a full-copy re-run restores it", async () => {
    const tanpa = P(3, "IP-2", { f: "NPWP", c: "Jl. Uji 2", h: "Faktur pajak", i: "Ya", n: "Langganan" });
    // the identity-free copy: G is empty, so the stored number is kept and nothing is downgraded
    expect((await imporPelanggan([tanpa])).data.laporan.diturunkan).toEqual([]);
    const j = await imporPelanggan([P(5, "IP-3", { h: "Faktur pajak", i: "Ya", c: "Jl. Uji 3" })]);
    expect(j.data.laporan.diturunkan).toEqual([
      { baris: 5, kode: "IP-3", kolom: "H", dari: "faktur_pajak", ke: "eceran" },
      { baris: 5, kode: "IP-3", kolom: "I", dari: true, ke: false }]);
    expect(await plg("IP-3")).toMatchObject({ jenis_nota_biasa: "eceran", terima_komisi: false });
    const r = await imporPelanggan([P(5, "IP-3", { h: "Faktur pajak", i: "Ya", c: "Jl. Uji 3", f: "NIK", g: "3171000000000003" })]);
    expect(r.data.laporan).toMatchObject({ pelanggan_diubah: 1, diturunkan: [] });
    expect(await plg("IP-3")).toMatchObject({ jenis_nota_biasa: "faktur_pajak", terima_komisi: true, jenis_identitas: "nik" });
  });

  it("an empty cell keeps the stored value; aktif untouched; a second identical run changes nothing", async () => {
    await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: (await plg("IP-1")).id, aktif: false } });
    const isi = [P(2, "IP-1", { d: "", e: "", a: "" })];
    const j = await imporPelanggan(isi);
    expect(j.data.laporan.pelanggan_diubah).toBe(0);
    expect(await plg("IP-1")).toMatchObject({ jenis: "tukang", aktif: false, telepon: "0812-0000-0001" });
    const n = await hitungBaris(k, "log_audit");
    expect((await imporPelanggan(isi)).data.laporan).toMatchObject({ pelanggan_baru: 0, pelanggan_diubah: 0, syarat_baru: 0, syarat_diubah: 0 });
    expect(await hitungBaris(k, "log_audit")).toBe(n);
  });

  it("row errors: CONTOH, a code twice, a number typed as a number, bad lists, a 15-digit NIK, a number without its type", async () => {
    const j = await imporPelanggan([
      P(2, "CONTOH-P1"), P(3, "IP-E1", { r: "CONTOH - hapus" }), P(4, "IP-E2", { a: "Contoh Pelanggan" }),
      P(5, "IP-E3", { r: "minta contoh warna" }), P(6, "ip-e3"),
      P(7, "IP-E4", { b: 81200000002 }), P(8, "IP-E5", { g: 3171000000000005, f: "NIK" }), P(9, "IP-E6", { f: "NIK", g: "317100000000000" }),
      P(10, "IP-E7", { d: "Grosir", e: "Perusahaan" }), P(11, "IP-E8", { g: "A123" }), P(12, "UMUM"),
      { baris: 13, a: "Tanpa Kode", d: "Tukang", e: "Badan" }, P(14, "IP-E9", { m: "400", l: "-5", k: "mungkin" }),
    ]);
    expect(galat(j)).toEqual([
      "Pelanggan:2:S:BARIS_CONTOH", "Pelanggan:3:R:BARIS_CONTOH", "Pelanggan:4:A:BARIS_CONTOH", "Pelanggan:6:S:KODE_SUDAH_DIPAKAI",
      "Pelanggan:7:B:BARIS_TIDAK_VALID", "Pelanggan:8:G:IDENTITAS_TIDAK_VALID", "Pelanggan:9:G:IDENTITAS_TIDAK_VALID",
      "Pelanggan:10:D:BARIS_TIDAK_VALID", "Pelanggan:10:E:BARIS_TIDAK_VALID", "Pelanggan:11:G:IDENTITAS_TIDAK_VALID",
      "Pelanggan:12:S:BARIS_TIDAK_VALID", "Pelanggan:13:S:BARIS_TIDAK_VALID", "Pelanggan:14:K:BARIS_TIDAK_VALID",
      "Pelanggan:14:L:BARIS_TIDAK_VALID", "Pelanggan:14:M:BARIS_TIDAK_VALID"]);
    expect(await plg("IP-E3")).toBeUndefined();
  });

  it("a row with key t (Nama di Toqoo of an older file) refuses the whole call MUATAN_TIDAK_VALID (10.2); other unknown keys are ignored", async () => {
    const j = await imporPelanggan([P(2, "IP-T"), P(3, "IP-T2", { t: "Nama Toqoo" })]);
    expect(j).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pelanggan.t" } });
    expect(await plg("IP-T")).toBeUndefined();
    expect((await imporPelanggan([P(2, "IP-T", { u: "Cek" })])).ok).toBe(true);
  });

  it("whole-number Limit (L, P) and Lama tempo (M, Q) refuse a '.' or ','; a code with U+200B or U+00A0 is refused", async () => {
    const j = await imporPelanggan([P(2, "IP-L1", { k: "Ya", l: "5.000", m: "30" }), P(3, "IP-L2", { o: "Ya", p: "1.500.000", q: "30,0" }),
      P(4, "PL\u200b2"), P(5, "PL\u00a01")]);
    expect(galat(j)).toEqual(["Pelanggan:2:L:BARIS_TIDAK_VALID", "Pelanggan:3:P:BARIS_TIDAK_VALID", "Pelanggan:3:Q:BARIS_TIDAK_VALID",
      "Pelanggan:4:S:BARIS_TIDAK_VALID", "Pelanggan:5:S:BARIS_TIDAK_VALID"]);
    expect(await plg("IP-L1")).toBeUndefined();
  });

  it("an edit committed while the import waits keeps its cells: the file row is merged onto the locked row (no lost update)", async () => {
    await imporPelanggan([P(2, "IP-LU1", { r: "lama" })]);
    const id = (await plg("IP-LU1")).id;
    const b = await db.bukaLagi();
    try {
      await b.query("BEGIN");
      expect((await aksi(b, KASIR, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id, catatan_kasir: "JANGAN KASIH TEMPO", telepon: "0811" } })).ok)
        .toBe(true);
      let selesai = false;
      const imp = imporPelanggan([{ baris: 2, s: "IP-LU1", a: "Nama Baru Uji" }]).finally(() => { selesai = true; });
      await new Promise((r) => setTimeout(r, 400));
      expect(selesai).toBe(false);                  // waits on the customer's row lock
      await b.query("COMMIT");
      expect((await imp).data.laporan.pelanggan_diubah).toBe(1);
    } finally {
      await b.end();
    }
    expect(await plg("IP-LU1")).toMatchObject({ nama: "Nama Baru Uji", telepon: "0811", catatan_kasir: "JANGAN KASIH TEMPO" });
    const a = await k.query("SELECT sebelum ->> 'catatan_kasir' AS s, sesudah ->> 'catatan_kasir' AS t FROM log_audit WHERE aksi = 'impor_pelanggan' AND rekaman_id = $1 ORDER BY waktu DESC LIMIT 1", [id]);
    expect(a.rows[0]).toEqual({ s: "JANGAN KASIH TEMPO", t: "JANGAN KASIH TEMPO" });
  });

  it("the downgrade is worked out on the locked row: an identity removed while the import waits downgrades a faktur row", async () => {
    await imporPelanggan([P(2, "IP-LU2", { f: "NPWP", g: "0123456789012300", c: "Jl. Uji LU2", h: "Faktur pajak" })]);
    const id = (await plg("IP-LU2")).id;
    const b = await db.bukaLagi();
    try {
      await b.query("BEGIN");
      expect((await aksi(b, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id, jenis_nota_biasa: "eceran",
        jenis_identitas: null, nomor_identitas: null } })).ok).toBe(true);
      const imp = imporPelanggan([{ baris: 2, s: "IP-LU2", h: "Faktur pajak" }]);
      await new Promise((r) => setTimeout(r, 300));
      await b.query("COMMIT");
      expect((await imp).data.laporan.diturunkan).toEqual([{ baris: 2, kode: "IP-LU2", kolom: "H", dari: "faktur_pajak", ke: "eceran" }]);
    } finally {
      await b.end();
    }
    expect(await plg("IP-LU2")).toMatchObject({ jenis_nota_biasa: "eceran", nomor_identitas: null });
  });

  it("terms for a store the caller does not own are a row error", async () => {
    await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: SENIOR, peran: "pemilik" });
    const j = await imporPelanggan([P(2, "IP-S1", { n: "Tukang" })], SENIOR);
    expect(galat(j)).toEqual(["Pelanggan:2:N:PERAN_TIDAK_BOLEH"]);
    expect((await imporPelanggan([P(2, "IP-S1", { j: "Tukang" })], SENIOR)).ok).toBe(true);
    await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: SENIOR, peran: "kasir_senior" });
  });
});
