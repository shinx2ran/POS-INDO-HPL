// Pengaturan (spec 4.5): simpan_toko and tambah_pengaturan_pajak; users and membership: ubah_keanggotaan,
// simpan_pengguna; the bootstrap pasang_awal.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { CV, KASIR, PEMILIK, SENIOR, TOKO2, W0, W1, aksi, aksiOk, hitungBaris, isiUji } from "./isi-uji.ts";

let db: DbUji;
let k: pg.Client;
beforeAll(async () => {
  db = await isiUji("pengaturan");
  k = db.klien;
});
afterAll(async () => {
  await db?.tutup();
});

const toko = async (id: string) => (await k.query("SELECT * FROM toko WHERE id = $1", [id])).rows[0];

describe("pasang_awal", () => {
  it("made the owner, both stores with the 2.3.1 defaults, pemilik memberships and one audit row per store", async () => {
    const cv = await toko(CV);
    expect(cv).toMatchObject({ kode: "CV", awalan_nota: "CV", modal_awal_default: "300000", batas_diskon_bebas_persen: 10,
      batas_ongkir_bebas: "500000", ongkir_cepat: "30000", stok_minus: "peringatan", salinan_cetak: 1, kunci_layar_menit: 5,
      bayar_campur_boleh: false, transfer_aktif: true, tempo_aktif: true, laporan_pemilik_saja: false, aktif: true });
    expect((await toko(TOKO2)).laporan_pemilik_saja).toBe(true);
    expect(await hitungBaris(k, "keanggotaan_toko", "pengguna_uid = $1 AND peran = 'pemilik'", [PEMILIK])).toBe(2);
    expect(await hitungBaris(k, "log_audit", "aksi = 'pasang_awal' AND jalur = 'T'")).toBe(2);
  });
  it("refuses a second run", async () => {
    await expect(k.query("SELECT pasang_awal('uid-lain', 'Lain', '[{\"kode\":\"X1\"}]')")).rejects.toThrow("ATURAN:pasang_awal:sudah_dipasang");
  });
});

describe("simpan_toko", () => {
  it("changes only the keys sent, clears a nullable field sent as null, audits the whole row", async () => {
    const j = await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, telepon: "021-555-0101", rekening_bank: "Bank Uji 123",
      batas_diskon_bebas_persen: 5, ongkir_cepat: 25000, batas_ongkir_bebas: 400000, alamat: null, tempo_aktif: false });
    expect(j.data.toko).toMatchObject({ telepon: "021-555-0101", alamat: null, batas_diskon_bebas_persen: 5,
      ongkir_cepat: 25000, batas_ongkir_bebas: 400000, tempo_aktif: false, nama: "CV Uji Sentosa" });
    expect(j.data.toko.diubah_pada).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    const a = await k.query("SELECT sebelum, sesudah FROM log_audit WHERE tabel = 'toko' AND aksi = 'simpan_toko' ORDER BY waktu DESC LIMIT 1");
    expect(a.rows[0].sebelum.alamat).toBe("Jl. Uji Raya 1");
    expect(a.rows[0].sesudah.alamat).toBeNull();
  });
  it("an identical second call changes nothing (no audit row, diubah_pada kept)", async () => {
    const m = { versi: 1, telepon: "021-555-0101" };
    await aksiOk(k, PEMILIK, CV, "simpan_toko", m);
    const sebelum = (await toko(CV)).diubah_pada;
    const audit = await hitungBaris(k, "log_audit", "tabel = 'toko'");
    await aksiOk(k, PEMILIK, CV, "simpan_toko", m);
    expect((await toko(CV)).diubah_pada).toEqual(sebelum);
    expect(await hitungBaris(k, "log_audit", "tabel = 'toko'")).toBe(audit);
  });
  it.each([
    [{ awalan_nota: "TD" }, "AWALAN_SUDAH_DIPAKAI"],
    [{ awalan_nota: "cv" }, "MUATAN_TIDAK_VALID"],
    [{ npwp: "12.345" }, "MUATAN_TIDAK_VALID"],
    [{ nama: null }, "MUATAN_TIDAK_VALID"],
    [{ batas_diskon_bebas_persen: 101 }, "MUATAN_TIDAK_VALID"],
    [{ stok_minus: "bebas" }, "MUATAN_TIDAK_VALID"],
    [{ salinan_cetak: 0 }, "MUATAN_TIDAK_VALID"],
    [{ bayar_campur_boleh: "ya" }, "MUATAN_TIDAK_VALID"],
    [{ mulai_jual: "2027-13-01" }, "MUATAN_TIDAK_VALID"],
  ])("%j gives %s", async (ubah, kode) => {
    expect((await aksi(k, PEMILIK, CV, "simpan_toko", { versi: 1, ...ubah })).kode).toBe(kode);
  });
  it("[rev 3.17] bayar_campur_boleh switches on and off (decision 287), with an audit row; absent keeps it", async () => {
    await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, bayar_campur_boleh: true });
    expect((await toko(CV)).bayar_campur_boleh).toBe(true);
    const a = await k.query("SELECT sebelum, sesudah FROM log_audit WHERE tabel = 'toko' AND aksi = 'simpan_toko' ORDER BY waktu DESC LIMIT 1");
    expect([a.rows[0].sebelum.bayar_campur_boleh, a.rows[0].sesudah.bayar_campur_boleh]).toEqual([false, true]);
    await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, telepon: "021-555-0102" });
    expect((await toko(CV)).bayar_campur_boleh).toBe(true);
    // the other store keeps its own setting
    expect((await toko(TOKO2)).bayar_campur_boleh).toBe(false);
    await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, bayar_campur_boleh: false });
    expect((await toko(CV)).bayar_campur_boleh).toBe(false);
    expect((await aksi(k, KASIR, CV, "simpan_toko", { versi: 1, bayar_campur_boleh: true })).kode).toBe("PERAN_TIDAK_BOLEH");
    expect((await aksi(k, SENIOR, CV, "simpan_toko", { versi: 1, bayar_campur_boleh: true })).kode).toBe("PERAN_TIDAK_BOLEH");
    expect((await toko(CV)).bayar_campur_boleh).toBe(false);
  });
  it("kode and aktif are not taken from the payload", async () => {
    await aksiOk(k, PEMILIK, TOKO2, "simpan_toko", { versi: 1, kode: "LAIN", aktif: false });
    expect(await toko(TOKO2)).toMatchObject({ kode: "TOKO2", aktif: true });
  });
  it("a kasir may not (PERAN_TIDAK_BOLEH)", async () => {
    expect((await aksi(k, KASIR, CV, "simpan_toko", { versi: 1, telepon: "1" })).kode).toBe("PERAN_TIDAK_BOLEH");
  });
});

describe("tambah_pengaturan_pajak", () => {
  it("adds a row with the 3.1 defaults from today on", async () => {
    const j = await aksiOk(k, PEMILIK, CV, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2027-01-05", pkp: true,
      catatan: "Uji tarif" }, { waktu: W1 });
    expect(j.data.pengaturan_pajak).toMatchObject({ toko_id: CV, berlaku_mulai: "2027-01-05", pkp: true, tarif_ppn_bp: 1200,
      dpp_pembilang: 11, dpp_penyebut: 12, harga_termasuk_ppn: true, aturan_pembulatan: "urutan_coretax",
      dasar_ppn_faktur: "per_baris", dasar_ppn_eceran: "total", koreksi_bulan_lalu_kurangi_ppn: false,
      komisi_dasar_persen: 50, komisi_tarif_bp: 500, kode_transaksi_default: "04", ppn_ongkir_dikreditkan: false,
      berlaku_surut: false, dibuat_oleh: PEMILIK });
    expect(j.data.pengaturan_pajak.dibuat_pada).toBe(W1);
  });
  it.each([
    [{ berlaku_mulai: "2027-01-04", pkp: true }, "TANGGAL_BERLAKU_LAMPAU"],
    [{ berlaku_mulai: "2027-02-01", pkp: true, harga_termasuk_ppn: false }, "PENGATURAN_PAJAK_TIDAK_DIDUKUNG"],
    [{ berlaku_mulai: "2027-01-01", pkp: true, berlaku_surut: true }, "PERSETUJUAN_BELUM_DIDUKUNG"],
    [{ berlaku_mulai: "2027-02-01" }, "MUATAN_TIDAK_VALID"],
    [{ berlaku_mulai: "2027-02-01", pkp: null }, "MUATAN_TIDAK_VALID"],
    [{ berlaku_mulai: "2027-02-01", pkp: true, kode_transaksi_default: "4" }, "MUATAN_TIDAK_VALID"],
    [{ berlaku_mulai: "2027-02-01", pkp: true, dasar_ppn_faktur: "lain" }, "MUATAN_TIDAK_VALID"],
  ])("%j gives %s", async (m, kode) => {
    expect((await aksi(k, PEMILIK, CV, "tambah_pengaturan_pajak", { versi: 1, ...m }, { waktu: W1 })).kode).toBe(kode);
  });
  it("the WIB date decides 'today': 2027-01-04 23:30 WIB still accepts 2027-01-04", async () => {
    const j = await aksi(k, PEMILIK, TOKO2, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2027-01-04", pkp: false },
      { waktu: "2027-01-04T16:30:00.000Z" });
    expect(j.ok).toBe(true);
  });
});

describe("ubah_keanggotaan and simpan_pengguna", () => {
  it("adds and changes a membership; an unknown user is PENGGUNA_TIDAK_DIKENAL {pengguna_uid}", async () => {
    const j = await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: SENIOR, peran: "kasir" });
    expect(j.data.keanggotaan).toMatchObject({ pengguna_uid: SENIOR, toko_id: TOKO2, peran: "kasir", aktif: true });
    expect((await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: SENIOR, aktif: false }))
      .data.keanggotaan).toMatchObject({ peran: "kasir", aktif: false });
    expect(await aksi(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: "uid-hantu", peran: "kasir" }))
      .toMatchObject({ kode: "PENGGUNA_TIDAK_DIKENAL", rincian: { pengguna_uid: "uid-hantu" } });
    expect((await aksi(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: KASIR })).kode).toBe("MUATAN_TIDAK_VALID");
  });
  it("the last active pemilik of a store cannot be removed or switched off (PEMILIK_TERAKHIR)", async () => {
    expect((await aksi(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: PEMILIK, peran: "kasir" })).kode).toBe("PEMILIK_TERAKHIR");
    expect((await aksi(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: PEMILIK, aktif: false })).kode).toBe("PEMILIK_TERAKHIR");
    expect((await aksi(k, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: PEMILIK, aktif: false }, { jalur: "T" })).kode).toBe("PEMILIK_TERAKHIR");
  });
  it("simpan_pengguna creates and renames a user (audit without a store, the envelope store inside); a uid with ':' is refused", async () => {
    const j = await aksiOk(k, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: "uid-baru", nama: "  Kasir Baru  " }, { jalur: "S" });
    expect(j.data.pengguna).toMatchObject({ uid: "uid-baru", nama: "Kasir Baru", aktif: true });
    // an existing user is changed only by a pemilik of a store where they are a member (pengguna.test.ts)
    expect((await aksi(k, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: "uid-baru", nama: "Kasir Ganti" }, { jalur: "S" })).kode)
      .toBe("BUKAN_ANGGOTA");
    await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: "uid-baru", peran: "kasir" });
    await aksiOk(k, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: "uid-baru", nama: "Kasir Ganti" }, { jalur: "S" });
    const a = await k.query("SELECT toko_id, sesudah FROM log_audit WHERE tabel = 'pengguna' AND rekaman_id = 'uid-baru' ORDER BY waktu, sesudah ->> 'nama'");
    expect(a.rows.map((x) => [x.toko_id, x.sesudah.toko_id])).toEqual([[null, CV], [null, CV]]);
    for (const uid of ["tautan:abc", "TAUTAN:abc", "a:b", "tautan2:x"]) {
      expect(await aksi(k, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid, nama: "X" }, { jalur: "S" }))
        .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "uid" } });
    }
    expect(await k.query("SELECT 1 FROM pengguna WHERE uid LIKE '%:%'")).toMatchObject({ rowCount: 0 });
    expect((await aksi(k, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: "uid-tanpa-nama" }, { jalur: "S" })).kode)
      .toBe("MUATAN_TIDAK_VALID");
  });
  it("the seeding time stays the time of the rows written through _jalankan_aksi_pada", async () => {
    const r = await k.query("SELECT dibuat_pada FROM pengguna WHERE uid = $1", [KASIR]);
    expect(r.rows[0].dibuat_pada.toISOString()).toBe(W0);
  });
});
