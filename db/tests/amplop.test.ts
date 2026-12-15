// The envelope (spec 4.2, 4.3, 7.1, 7.2): the answer shape, the stored request record, the refusal log,
// the actions of later milestones, the entry points and route B's slip processing.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { PERAN_PENULIS_UJI } from "./hitung-bantu.ts";
import { dalamCoba } from "./dunia.ts";
import { CV, KASIR, PEMILIK, TOKO2, W1, aksi, hitungBaris, isiUji, kunciBaru } from "./isi-uji.ts";

let db: DbUji;
let k: pg.Client;
let penulis: pg.Client;
beforeAll(async () => {
  db = await isiUji("amplop");
  k = db.klien;
  penulis = await db.bukaSebagai(PERAN_PENULIS_UJI);
});
afterAll(async () => {
  await db?.tutup();
});

const KUNCI_JAWABAN = ["aksi", "data", "kode", "kunci", "ok", "peringatan", "pesan", "ref_galat", "rincian", "ulangan"];

describe("the answer (4.2)", () => {
  it("an ok answer has every key, kode OK, its data and warnings; the request record holds it", async () => {
    const kunci = kunciBaru();
    const j = await aksi(penulis, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 250000 }, { kunci });
    expect(Object.keys(j).sort().join()).toBe(KUNCI_JAWABAN.join());
    expect(j).toMatchObject({ ok: true, kode: "OK", pesan: "Berhasil disimpan", aksi: "buka_sesi_kas", kunci,
      ulangan: false, ref_galat: null, rincian: null });
    expect(j.data.sesi_kas).toMatchObject({ toko_id: CV, modal_awal: 250000, dibuka_oleh: KASIR });
    expect(j.peringatan).toEqual([{ kode: "MODAL_BERBEDA", pesan: expect.any(String), rincian: { bawaan: 300000 } }]);
    const r = await k.query("SELECT * FROM permintaan_aksi WHERE kunci = $1", [kunci]);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ hasil: "ok", kode: "OK", jalur: "A", aksi: "buka_sesi_kas", uid_pemanggil: KASIR,
      toko_id: CV, kunci_tetap: kunci, ref_galat: null });
    expect(r.rows[0].jawaban).toEqual(j);
    expect(r.rows[0].muatan).toEqual({ versi: 1, modal_awal: 250000 });
    // the audit row names the request
    expect(await hitungBaris(k, "log_audit", "permintaan_aksi_id = $1 AND tabel = 'sesi_kas'", [r.rows[0].id])).toBe(1);
  });

  it("a refusal: ok false, its code and rincian, ref_galat = the daftar_galat row; nothing of the action stays", async () => {
    const kunci = kunciBaru();
    const sesi = await hitungBaris(k, "sesi_kas");
    const j = await aksi(penulis, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 100000 }, { kunci });
    expect(j).toMatchObject({ ok: false, kode: "SESI_SUDAH_DIBUKA", data: null, ulangan: false, peringatan: [] });
    expect(j.rincian).toMatchObject({ dibuka_oleh: KASIR });
    expect(await hitungBaris(k, "sesi_kas")).toBe(sesi);
    const g = await k.query("SELECT * FROM daftar_galat WHERE id = $1", [j.ref_galat]);
    expect(g.rows[0]).toMatchObject({ kode: "SESI_SUDAH_DIBUKA", jenis: "penolakan", aksi: "buka_sesi_kas", jalur: "A",
      uid: KASIR, toko_id: CV, kunci });
    const p = await k.query("SELECT hasil, kode, kunci_tetap, ref_galat FROM permintaan_aksi WHERE kunci = $1", [kunci]);
    expect(p.rows[0]).toEqual({ hasil: "ditolak", kode: "SESI_SUDAH_DIBUKA", kunci_tetap: null, ref_galat: j.ref_galat });
  });

  it("[rev 3.49] the last two actions of the matrix without a body have one now (0470): the caller check, then the payload", async () => {
    // AKSI_BELUM_TERSEDIA stays the dispatch's answer for a matrix action with no body; since rev 3.49 there is none
    const j = await aksi(penulis, PEMILIK, CV, "tandai_kategori_biaya", { versi: 1 });
    expect(j).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "mutasi_uang_id" } });
    // the caller check comes first
    expect((await aksi(penulis, KASIR, CV, "simpan_kategori_biaya", { versi: 1 })).kode).toBe("PERAN_TIDAK_BOLEH");
    expect(await aksi(penulis, PEMILIK, CV, "simpan_kategori_biaya", { versi: 1 }))
      .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "kategori" } });
  });

  it.each([
    ["an unknown action", "hapus_semua", { versi: 1 }, "AKSI_TIDAK_DIKENAL"],
    ["a payload that is not an object", "buka_sesi_kas", [1, 2], "MUATAN_TIDAK_VALID"],
    ["another payload version", "buka_sesi_kas", { versi: 2, modal_awal: 1 }, "VERSI_MUATAN_TIDAK_DIDUKUNG"],
    ["no payload version", "buka_sesi_kas", { modal_awal: 1 }, "VERSI_MUATAN_TIDAK_DIDUKUNG"],
    ["a wrong JSON type", "buka_sesi_kas", { versi: 1, modal_awal: "1000" }, "MUATAN_TIDAK_VALID"],
  ])("%s gives %s", async (_n, nama, muatan, kode) => {
    const j = await aksi(penulis, PEMILIK, TOKO2, nama, muatan);
    expect(j.ok).toBe(false);
    expect(j.kode).toBe(kode);
    expect(j.ref_galat).toEqual(expect.any(String));
  });

  it("a null key, store or payload is MUATAN_TIDAK_VALID, logged with the nil key", async () => {
    const r = await penulis.query("SELECT jalankan_aksi('buka_sesi_kas', $1, $2, NULL, '{\"versi\":1}') AS j", [KASIR, CV]);
    expect(r.rows[0].j).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID" });
    const r2 = await penulis.query("SELECT jalankan_aksi('buka_sesi_kas', $1, NULL, $2, NULL) AS j", [KASIR, kunciBaru()]);
    expect(r2.rows[0].j).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID" });
  });

  it("VERSI_MUATAN_TIDAK_DIDUKUNG names the version sent and the one supported", async () => {
    const j = await aksi(penulis, PEMILIK, CV, "simpan_toko", { versi: 7 });
    expect(j.rincian).toEqual({ versi: 7, didukung: 1 });
  });
});

describe("entry points (4.1)", () => {
  it("jalankan_aksi_server and jalankan_aksi_pipa store jalur S and T; _jalankan_aksi_pada stores T at its time", async () => {
    for (const [jalur, opsi] of [["S", { jalur: "S" as const }], ["T", { jalur: "T" as const }], ["T", { waktu: W1 }]] as const) {
      const kunci = kunciBaru();
      const j = await aksi(k, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: `uid-jalur-${kunci.slice(-7)}`, nama: "Jalur Uji" },
        { ...opsi, kunci });
      expect([jalur, j.kode, j.rincian]).toEqual([jalur, "OK", null]);
      const r = await k.query("SELECT jalur, dibuat_pada FROM permintaan_aksi WHERE kunci = $1", [kunci]);
      expect(r.rows[0].jalur).toBe(jalur);
      if ("waktu" in opsi) expect(r.rows[0].dibuat_pada.toISOString()).toBe(W1);
    }
  });
  it("a jalur-SV action through jalankan_aksi (route A) is JALUR_TIDAK_BOLEH", async () => {
    expect((await aksi(penulis, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: "uid-x", nama: "X" })).kode).toBe("JALUR_TIDAK_BOLEH");
  });
  it("the per-action public entries run the same routine on route A (owner only)", async () => {
    const r = await k.query("SELECT simpan_pelanggan($1, $2, $3, $4::jsonb) AS j", [PEMILIK, CV, kunciBaru(),
      JSON.stringify({ versi: 1, pelanggan: { id: null, kode: "ENTRI-1", nama: "Lewat Entri", jenis: "langganan", orang_badan: "badan" } })]);
    expect(r.rows[0].j).toMatchObject({ ok: true, aksi: "simpan_pelanggan" });
  });
});

describe("route B (7.2): a slip insert is processed in place", () => {
  const slip = (kunci: string, muatan: unknown, jalur = "B") => ({ id: kunciBaru(), kunci, aksi: "simpan_pelanggan", toko_id: CV,
    uid_pemanggil: PEMILIK, jalur, muatan, dibuat_pada: "2000-01-01T00:00:00Z", hasil: "ok", kode: "OK", jawaban: { palsu: true } });
  const sisipSlip = (b: Record<string, unknown>) => penulis.query(
    "INSERT INTO permintaan_aksi SELECT * FROM jsonb_populate_record(NULL::permintaan_aksi, $1::jsonb) RETURNING hasil, kode, jawaban, dibuat_pada, jalur",
    [JSON.stringify(b)]);
  it("the writer's slip runs the routine; the stored row holds the routine's answer, not what the client filled", async () => {
    const kunci = kunciBaru();
    const m = { versi: 1, pelanggan: { id: null, kode: "SLIP-1", nama: "Lewat Slip", jenis: "langganan", orang_badan: "badan" } };
    const r = await sisipSlip(slip(kunci, m));
    expect(r.rows[0]).toMatchObject({ hasil: "ok", kode: "OK", jalur: "B" });
    expect(r.rows[0].jawaban).toMatchObject({ ok: true, aksi: "simpan_pelanggan", kunci, data: { pelanggan: { kode: "SLIP-1" } } });
    expect(r.rows[0].dibuat_pada.getUTCFullYear()).toBeGreaterThan(2020); // the server's time, not the client's
    // a duplicate slip: 'ulangan' with the same answer
    const r2 = await sisipSlip(slip(kunci, m));
    expect(r2.rows[0].hasil).toBe("ulangan");
    expect(r2.rows[0].jawaban).toEqual({ ...r.rows[0].jawaban, ulangan: true });
    expect(await hitungBaris(k, "pelanggan", "kode = 'SLIP-1'")).toBe(1);
  });
  it("a refused slip is stored with its refusal; jalur A, C or T slips are refused outright", async () => {
    const r = await sisipSlip(slip(kunciBaru(), { versi: 1, pelanggan: { id: null, kode: "UMUM", nama: "X", jenis: "langganan", orang_badan: "badan" } }));
    expect(r.rows[0]).toMatchObject({ hasil: "ditolak", kode: "KODE_SUDAH_DIPAKAI" });
    for (const j of ["A", "C", "T"]) {
      await expect(sisipSlip(slip(kunciBaru(), { versi: 1 }, j))).rejects.toThrow(`JALUR_TIDAK_BOLEH: ${j}`);
    }
  });
});

describe("a body error is logged as galat and undoes the action's writes", () => {
  it("an unexpected error: ok false, GALAT_SISTEM, no rincian in the answer, the log row and the request record survive", async () => {
    // a body replaced, in a rolled-back transaction, by one that writes and then fails
    const hasil = await dalamCoba(k, async () => {
      await k.query(`CREATE OR REPLACE FUNCTION _aksi_simpan_toko(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
        BEGIN PERFORM _cek_pemanggil(ctx); UPDATE toko SET nama = 'Rusak' WHERE id = (ctx->>'toko_id')::uuid;
        RETURN jsonb_build_object('data', 1 / 0); END $$`);
      const kunci = kunciBaru();
      const j = await aksi(k, PEMILIK, CV, "simpan_toko", { versi: 1 }, { kunci });
      const p = await k.query("SELECT hasil, kode FROM permintaan_aksi WHERE kunci = $1", [kunci]);
      const g = await k.query("SELECT jenis, kode, sqlstate, rincian FROM daftar_galat WHERE id = $1", [j.ref_galat]);
      const t = await k.query("SELECT nama FROM toko WHERE id = $1", [CV]);
      return { j, p: p.rows[0], g: g.rows[0], nama: t.rows[0].nama };
    }, { rutin: false });
    expect(hasil.j).toMatchObject({ ok: false, kode: "GALAT_SISTEM", rincian: null, data: null });
    expect(hasil.p).toEqual({ hasil: "galat", kode: "GALAT_SISTEM" });
    expect(hasil.g).toMatchObject({ jenis: "galat", kode: "GALAT_SISTEM", sqlstate: "22012" });
    expect(hasil.g.rincian).toMatchObject({ sqlstate: "22012" });
    expect(hasil.nama).toBe("CV Uji Sentosa");
  });
});
