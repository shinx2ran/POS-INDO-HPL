// The fake backend's owner money actions of phase L1 (spec 8.6 (2)-(5), decision 325), checked against the rules of
// db/migrations/0480_aksi_keuangan.sql and the catat_kas_masuk / catat_kas_keluar extensions of 0410: pemilik only, the loan balance, the asset
// money fields locked after payment, BELUM_MULAI_JUAL, release once, the drawer sums. Every name and number is invented.
import { describe, expect, it } from "vitest";
import { MUATAN } from "@pos/kontrak";
import { kunciBaru } from "../src/data/kirim.ts";
import { type AdapterPalsu } from "../src/data/palsu.ts";
import { kelompokJenisKas, labelJenisKas } from "../src/data/sesi-kas.ts";
import { muatanAset, muatanLepas, muatanPinjaman, muatanSaldoAwal, muatanUangPemilik, formAsetKosong, formUangPemilikKosong } from "../src/data/keuangan.ts";
import { CV, palsuMasuk, TOKO2 } from "./bantu.ts";

type M = Record<string, unknown>;
const aksi = (a: AdapterPalsu, toko: string, nama: string, muatan: M) => a.aksiSekali(nama, toko, kunciBaru(), { versi: 1, ...muatan });
const ok = async (a: AdapterPalsu, toko: string, nama: string, muatan: M) => {
  const j = await aksi(a, toko, nama, muatan);
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  return j.data as M;
};
const buka = (a: AdapterPalsu, toko = CV) => ok(a, toko, "buka_sesi_kas", { modal_awal: 100_000 });
const laci = async (a: AdapterPalsu, toko = CV) => (await a.sesiKasAktif(toko)).sesi!;
const pemilik = async () => palsuMasuk("pemilik@contoh.test");
const pinjamanBaru = async (a: AdapterPalsu, p: M = {}) =>
  ((await ok(a, CV, "simpan_pinjaman", { pinjaman: { id: null, pemberi: "Bank Contoh", tanggal: "2026-06-01", saldo_awal: 5_000_000, ...p } })).pinjaman as { id: string });
const asetAwal = (o: M = {}) => ({ id: null, nama: "Mobil Boks Uji", tanggal_perolehan: "2026-06-01", harga_perolehan: 120_000_000, kelompok_fiskal: "2", umur_komersial_bulan: 96,
  metode_fiskal: "saldo_menurun", akumulasi_komersial_awal: 7_500_000, akumulasi_fiskal_awal: 15_000_000, ...o });
const asetBeli = (o: M = {}) => ({ id: null, nama: "Rak Besi Uji", tanggal_perolehan: "2026-12-07", harga_perolehan: 4_000_000, kelompok_fiskal: "1", umur_komersial_bulan: 48, metode_fiskal: "garis_lurus", ...o });

describe("the pemilik only", () => {
  it.each(["kasir@contoh.test", "senior@contoh.test", "konsultan@contoh.test"])("refuses all five actions for %s", async (email) => {
    const a = await palsuMasuk(email);
    const isi: [string, M][] = [
      ["catat_uang_pemilik", { jenis: "setoran_modal", tempat: "rekening", jumlah: 1, catatan: "Uji" }],
      ["simpan_aset_tetap", { aset_tetap: asetAwal() }],
      ["lepas_aset_tetap", { aset_tetap_id: "00000000-0000-4000-8000-000000000999", harga_jual: 0, catatan: "Uji" }],
      ["simpan_pinjaman", { pinjaman: { id: null, pemberi: "Uji", tanggal: "2026-06-01" } }],
      ["simpan_saldo_awal_neraca", { saldo_bank: 0, baris: [] }],
    ];
    for (const [nama, m] of isi) expect((await aksi(a, CV, nama, m)).kode, nama).toBe("PERAN_TIDAK_BOLEH");
  });
  it("the three reads are the pemilik's", async () => {
    const a = await palsuMasuk("kasir@contoh.test");
    await expect(a.daftarAsetTetap(CV)).rejects.toThrow();
    await expect(a.daftarPinjaman(CV)).rejects.toThrow();
    await expect(a.saldoAwalNeraca(CV)).rejects.toThrow();
  });
});

describe("catat_uang_pemilik", () => {
  it("setoran_modal on the drawer adds to Kas masuk and the expected cash; on the bank account it does not touch the drawer", async () => {
    const a = await pemilik();
    await buka(a);
    const d = await ok(a, CV, "catat_uang_pemilik", { jenis: "setoran_modal", tempat: "laci", jumlah: 2_000_000, catatan: "Tambah modal" });
    expect(d.mutasi_uang).toMatchObject({ jenis: "setoran_modal", jumlah: 2_000_000, tempat: "laci" });
    expect(d.pinjaman).toBeNull();
    expect(await laci(a)).toMatchObject({ kasMasuk: 2_000_000, uangSeharusnya: 2_100_000 });
    await ok(a, CV, "catat_uang_pemilik", { jenis: "setoran_modal", tempat: "rekening", jumlah: 50_000_000, catatan: "Modal ke bank" });
    expect(await laci(a)).toMatchObject({ kasMasuk: 2_000_000, uangSeharusnya: 2_100_000 });
  });
  it("the drawer's Kas masuk counts the three money-in kinds and Kas keluar the three money-out kinds", async () => {
    const a = await pemilik();
    await buka(a);
    const p = await pinjamanBaru(a);
    await ok(a, CV, "catat_uang_pemilik", { jenis: "setoran_modal", tempat: "laci", jumlah: 100, catatan: "Uji" });
    await ok(a, CV, "catat_uang_pemilik", { jenis: "terima_pinjaman", tempat: "laci", jumlah: 200, catatan: "Uji", pinjaman_id: p.id });
    const as = (await ok(a, CV, "simpan_aset_tetap", { aset_tetap: asetBeli({ harga_perolehan: 1000 }), bayar: { tempat: "laci", jumlah: 1000, catatan: "Beli rak" } })).aset_tetap as { id: string };
    await ok(a, CV, "lepas_aset_tetap", { aset_tetap_id: as.id, harga_jual: 400, tempat: "laci", catatan: "Dijual" });
    await ok(a, CV, "catat_uang_pemilik", { jenis: "bayar_pinjaman", tempat: "laci", jumlah: 30, catatan: "Cicil", pinjaman_id: p.id });
    await ok(a, CV, "catat_uang_pemilik", { jenis: "setor_pajak", tempat: "laci", jumlah: 7, catatan: "PPN", jenis_pajak: "ppn", masa: "2026-11" });
    const s = await laci(a);
    expect(s.kasMasuk).toBe(100 + 200 + 400);
    expect(s.kasKeluar).toBe(-(1000 + 30 + 7));
    expect(s.uangSeharusnya).toBe(100_000 + s.kasMasuk + s.kasKeluar);
  });
  it("the loan balance: repaid up to it, never above; a closed loan does not move; the answer names the balance", async () => {
    const a = await pemilik();
    await buka(a);
    const p = await pinjamanBaru(a, { saldo_awal: 1000 });
    const bayar = (jumlah: number) => aksi(a, CV, "catat_uang_pemilik", { jenis: "bayar_pinjaman", tempat: "rekening", jumlah, catatan: "Cicil", pinjaman_id: p.id });
    const lebih = await bayar(1001);
    expect(lebih).toMatchObject({ kode: "PINJAMAN_LEBIH_BAYAR", rincian: { sisa: 1000 } });
    const j = await bayar(400);
    expect((j.data as { pinjaman: M }).pinjaman).toEqual({ id: p.id, sisa_sesudah: 600 });
    expect((await a.daftarPinjaman(CV))[0]!.sisa).toBe(600);
    expect((await aksi(a, CV, "simpan_pinjaman", { pinjaman: { id: p.id, lunas: true } })).kode).toBe("PINJAMAN_BELUM_LUNAS");
    await bayar(600);
    expect((await ok(a, CV, "simpan_pinjaman", { pinjaman: { id: p.id, lunas: true } })).pinjaman).toMatchObject({ lunas: true, sisa: 0 });
    expect((await bayar(1)).kode).toBe("PINJAMAN_SUDAH_LUNAS");
    expect((await aksi(a, CV, "catat_uang_pemilik", { jenis: "terima_pinjaman", tempat: "rekening", jumlah: 5, catatan: "Lagi", pinjaman_id: p.id })).kode).toBe("PINJAMAN_SUDAH_LUNAS");
  });
  it("refuses a field that does not belong to the kind, a kind of another action, and an unknown loan", async () => {
    const a = await pemilik();
    await buka(a);
    const dasar = { tempat: "laci", jumlah: 10, catatan: "Uji" };
    expect(await aksi(a, CV, "catat_uang_pemilik", { ...dasar, jenis: "setoran_modal", jenis_pajak: "ppn" })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "jenis_pajak" } });
    expect(await aksi(a, CV, "catat_uang_pemilik", { ...dasar, jenis: "setor_pajak", jenis_pajak: "ppn", masa: "2026-13" })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "masa" } });
    expect(await aksi(a, CV, "catat_uang_pemilik", { ...dasar, jenis: "setor_pajak", jenis_pajak: "ppn" })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "masa" } });
    expect(await aksi(a, CV, "catat_uang_pemilik", { ...dasar, jenis: "bayar_pinjaman" })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pinjaman_id" } });
    expect(await aksi(a, CV, "catat_uang_pemilik", { ...dasar, jenis: "beli_aset" })).toMatchObject({ kode: "JENIS_KAS_TIDAK_BOLEH", rincian: { jenis: "beli_aset" } });
    expect((await aksi(a, CV, "catat_uang_pemilik", { ...dasar, jenis: "bayar_pinjaman", pinjaman_id: "00000000-0000-4000-8000-000000000999" })).kode).toBe("PINJAMAN_TIDAK_DITEMUKAN");
    expect((await aksi(a, CV, "catat_kas_keluar", { jenis: "setor_pajak", jumlah: 10, catatan: "Uji" })).kode).toBe("JENIS_KAS_TIDAK_BOLEH");
  });
  it("laci needs today's open drawer; before mulai_jual nothing is written (BELUM_MULAI_JUAL)", async () => {
    const a = await pemilik();
    expect((await aksi(a, CV, "catat_uang_pemilik", { jenis: "setoran_modal", tempat: "laci", jumlah: 10, catatan: "Uji" })).kode).toBe("SESI_KAS_BELUM_DIBUKA");
    await ok(a, CV, "catat_uang_pemilik", { jenis: "setoran_modal", tempat: "rekening", jumlah: 10, catatan: "Uji" });
    // Toko Dua sells from 2027-02-01: today (2026-12-07) is before it
    expect(await aksi(a, TOKO2, "catat_uang_pemilik", { jenis: "setoran_modal", tempat: "rekening", jumlah: 10, catatan: "Uji" })).toMatchObject({ kode: "BELUM_MULAI_JUAL", rincian: { mulai_jual: "2027-02-01" } });
  });
  it("a loan or an asset of the other store is not found", async () => {
    const a = await pemilik();
    const p = await pinjamanBaru(a);
    expect((await aksi(a, TOKO2, "catat_uang_pemilik", { jenis: "bayar_pinjaman", tempat: "rekening", jumlah: 1, catatan: "Uji", pinjaman_id: p.id })).kode).toBe("BELUM_MULAI_JUAL");   // the store's first day comes before the loan is looked up
    expect(await aksi(a, TOKO2, "simpan_pinjaman", { pinjaman: { id: p.id, pemberi: "Bank Lain" } })).toMatchObject({ kode: "PINJAMAN_TIDAK_DITEMUKAN" });
    expect(await a.daftarPinjaman(TOKO2)).toEqual([]);
  });
});

describe("simpan_aset_tetap and lepas_aset_tetap", () => {
  it("an asset owned before the first selling day has no money row; one bought now is paid in full in the same action", async () => {
    const a = await pemilik();
    await buka(a);
    const awal = await ok(a, CV, "simpan_aset_tetap", { aset_tetap: asetAwal() });
    expect(awal.mutasi_uang).toBeNull();
    expect((await laci(a)).uangSeharusnya).toBe(100_000);
    expect((await aksi(a, CV, "simpan_aset_tetap", { aset_tetap: asetBeli() })).rincian).toMatchObject({ kolom: "bayar" });
    expect((await aksi(a, CV, "simpan_aset_tetap", { aset_tetap: asetBeli(), bayar: { tempat: "laci", jumlah: 3_999_999, catatan: "Uji" } })).rincian).toMatchObject({ kolom: "bayar.jumlah" });
    expect((await aksi(a, CV, "simpan_aset_tetap", { aset_tetap: asetAwal(), bayar: { tempat: "laci", jumlah: 1, catatan: "Uji" } })).rincian).toMatchObject({ kolom: "bayar" });
    expect((await aksi(a, CV, "simpan_aset_tetap", { aset_tetap: asetBeli({ akumulasi_komersial_awal: 1 }), bayar: { tempat: "laci", jumlah: 4_000_000, catatan: "Uji" } })).rincian).toMatchObject({ kolom: "aset_tetap.akumulasi_komersial_awal" });
    const beli = await ok(a, CV, "simpan_aset_tetap", { aset_tetap: asetBeli(), bayar: { tempat: "rekening", jumlah: 4_000_000, catatan: "Transfer rak" } });
    expect(beli.mutasi_uang).toMatchObject({ jenis: "beli_aset", jumlah: -4_000_000, tempat: "rekening" });
    expect((await laci(a)).uangSeharusnya).toBe(100_000);          // paid from the bank account: the drawer is untouched
    const daftar = await a.daftarAsetTetap(CV);
    expect(daftar.map((x) => x.nama).sort()).toEqual(["Mobil Boks Uji", "Rak Besi Uji"]);
  });
  it("the money fields are locked once the asset has a payment or is released; the name is not", async () => {
    const a = await pemilik();
    await buka(a);
    const dibeli = (await ok(a, CV, "simpan_aset_tetap", { aset_tetap: asetBeli(), bayar: { tempat: "laci", jumlah: 4_000_000, catatan: "Rak" } })).aset_tetap as { id: string };
    expect(await aksi(a, CV, "simpan_aset_tetap", { aset_tetap: { id: dibeli.id, harga_perolehan: 5_000_000 } })).toMatchObject({ kode: "ASET_SUDAH_DIBAYAR", rincian: { kolom: "aset_tetap.harga_perolehan" } });
    expect((await ok(a, CV, "simpan_aset_tetap", { aset_tetap: { id: dibeli.id, nama: "Rak Besi Baru", harga_perolehan: 4_000_000 } })).aset_tetap).toMatchObject({ nama: "Rak Besi Baru" });
    const awal = (await ok(a, CV, "simpan_aset_tetap", { aset_tetap: asetAwal() })).aset_tetap as { id: string };
    expect((await ok(a, CV, "simpan_aset_tetap", { aset_tetap: { id: awal.id, akumulasi_komersial_awal: 9_000_000 } })).aset_tetap).toMatchObject({ akumulasi_komersial_awal: 9_000_000 });
    await ok(a, CV, "lepas_aset_tetap", { aset_tetap_id: awal.id, harga_jual: 0, catatan: "Rusak" });
    expect((await aksi(a, CV, "simpan_aset_tetap", { aset_tetap: { id: awal.id, akumulasi_komersial_awal: 9_500_000 } })).kode).toBe("ASET_SUDAH_DIBAYAR");
    expect((await aksi(a, CV, "simpan_aset_tetap", { aset_tetap: { id: "00000000-0000-4000-8000-000000000999", nama: "Hantu" } })).kode).toBe("ASET_TIDAK_DITEMUKAN");
  });
  it("bad values and a building's method are MUATAN_TIDAK_VALID with the column", async () => {
    const a = await pemilik();
    const kolom = async (o: M) => (await aksi(a, CV, "simpan_aset_tetap", { aset_tetap: asetAwal(o) })).rincian;
    expect(await kolom({ kelompok_fiskal: "bangunan_permanen", metode_fiskal: "saldo_menurun" })).toMatchObject({ kolom: "aset_tetap.metode_fiskal" });
    expect(await kolom({ akumulasi_fiskal_awal: 120_000_001 })).toMatchObject({ kolom: "aset_tetap.akumulasi_fiskal_awal" });
    expect(await kolom({ umur_komersial_bulan: 0 })).toMatchObject({ kolom: "aset_tetap.umur_komersial_bulan" });
    expect(await kolom({ tanggal_perolehan: "2026-12-08" })).toMatchObject({ kolom: "aset_tetap.tanggal_perolehan" });
    expect(await kolom({ tanggal_perolehan: "2026-02-30" })).toMatchObject({ kolom: "aset_tetap.tanggal_perolehan" });
  });
  it("lepas: once; a sale writes a jual_aset row and needs tempat; a write-off at 0 writes no money", async () => {
    const a = await pemilik();
    await buka(a);
    const as = (await ok(a, CV, "simpan_aset_tetap", { aset_tetap: asetAwal() })).aset_tetap as { id: string };
    expect((await aksi(a, CV, "lepas_aset_tetap", { aset_tetap_id: as.id, harga_jual: 1000, catatan: "Dijual" })).rincian).toMatchObject({ kolom: "tempat" });
    expect((await aksi(a, CV, "lepas_aset_tetap", { aset_tetap_id: as.id, harga_jual: 0, tempat: "laci", catatan: "Rusak" })).rincian).toMatchObject({ kolom: "tempat" });
    const j = await ok(a, CV, "lepas_aset_tetap", { aset_tetap_id: as.id, harga_jual: 1000, tempat: "laci", catatan: "Dijual" });
    expect(j.mutasi_uang).toMatchObject({ jenis: "jual_aset", jumlah: 1000, aset_tetap_id: as.id });
    expect(j.aset_tetap).toMatchObject({ tanggal_dilepas: "2026-12-07", harga_jual: 1000 });
    expect((await laci(a)).uangSeharusnya).toBe(101_000);
    expect(await aksi(a, CV, "lepas_aset_tetap", { aset_tetap_id: as.id, harga_jual: 0, catatan: "Lagi" })).toMatchObject({ kode: "ASET_SUDAH_DILEPAS", rincian: { tanggal_dilepas: "2026-12-07" } });
  });
  it("an asset of one store is not found in the other", async () => {
    const a = await pemilik();
    const as = (await ok(a, CV, "simpan_aset_tetap", { aset_tetap: asetAwal() })).aset_tetap as { id: string };
    expect((await aksi(a, TOKO2, "lepas_aset_tetap", { aset_tetap_id: as.id, harga_jual: 0, catatan: "Uji" })).kode).toBe("ASET_TIDAK_DITEMUKAN");
    expect(await a.daftarAsetTetap(TOKO2)).toEqual([]);
  });
});

describe("simpan_pinjaman and simpan_saldo_awal_neraca", () => {
  it("a loan: saldo_awal only before mulai_jual, the balance in the answer, edit keeps what is left out", async () => {
    const a = await pemilik();
    expect(await aksi(a, CV, "simpan_pinjaman", { pinjaman: { id: null, pemberi: "Uji", tanggal: "2026-12-07", saldo_awal: 5 } })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pinjaman.saldo_awal" } });
    const p = (await ok(a, CV, "simpan_pinjaman", { pinjaman: { id: null, pemberi: "Bank Contoh", tanggal: "2026-06-01", saldo_awal: 900, catatan: "KUR" } })).pinjaman as M;
    expect(p).toMatchObject({ saldo_awal: 900, sisa: 900, lunas: false, catatan: "KUR" });
    const e = (await ok(a, CV, "simpan_pinjaman", { pinjaman: { id: p.id, pemberi: "Bank Lain" } })).pinjaman as M;
    expect(e).toMatchObject({ pemberi: "Bank Lain", saldo_awal: 900, catatan: "KUR" });
    expect(((await ok(a, CV, "simpan_pinjaman", { pinjaman: { id: p.id, catatan: null } })).pinjaman as M).catatan).toBeNull();
    expect((await aksi(a, CV, "simpan_pinjaman", { pinjaman: { id: "00000000-0000-4000-8000-000000000999", pemberi: "X" } })).kode).toBe("PINJAMAN_TIDAK_DITEMUKAN");
    expect(await aksi(a, CV, "simpan_pinjaman", { pinjaman: { id: null, pemberi: "Uji", tanggal: "2026-12-08" } })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pinjaman.tanggal" } });
  });
  it("the opening position: a new version each time, the latest read, none at first, one store's apart from the other's", async () => {
    const a = await pemilik();
    expect(await a.saldoAwalNeraca(CV)).toBeNull();
    const v1 = (await ok(a, CV, "simpan_saldo_awal_neraca", { saldo_bank: 5_000_000, baris: [{ jenis: "utang_lain", nama: "Utang listrik", jumlah: 250_000 }] })).saldo_awal_neraca as M;
    expect(v1).toMatchObject({ versi: 1, saldo_bank: 5_000_000 });
    const v2 = (await ok(a, CV, "simpan_saldo_awal_neraca", { saldo_bank: 6_000_000, baris: [] })).saldo_awal_neraca as M;
    expect(v2.versi).toBe(2);
    expect(await a.saldoAwalNeraca(CV)).toMatchObject({ versi: 2, saldoBank: 6_000_000, baris: [] });
    expect(await a.saldoAwalNeraca(TOKO2)).toBeNull();
    expect(await aksi(a, CV, "simpan_saldo_awal_neraca", { saldo_bank: 0, baris: [{ jenis: "uang_muka", nama: "Uji", jumlah: 0 }] })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "baris[1].jumlah" } });
    expect(await aksi(a, CV, "simpan_saldo_awal_neraca", { saldo_bank: 0, baris: [{ jenis: "piutang", nama: "Uji", jumlah: 1 }] })).toMatchObject({ rincian: { kolom: "baris[1].jenis" } });
    expect((await a.saldoAwalNeraca(CV))!.versi).toBe(2);
  });
});

describe("catat_kas_masuk and catat_kas_keluar extensions", () => {
  it("kas masuk: an old payload still works; sumber is checked; rekening is the pemilik's and needs the first selling day", async () => {
    const a = await pemilik();
    await buka(a);
    await ok(a, CV, "catat_kas_masuk", { jenis: "kas_masuk_lain", jumlah: 1000, catatan: "Lama" });
    expect(await aksi(a, CV, "catat_kas_masuk", { jumlah: 1000, catatan: "Uji", sumber: "hadiah" })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "sumber" } });
    await ok(a, CV, "catat_kas_masuk", { jumlah: 500, catatan: "Bunga", sumber: "bunga_bank", tempat: "rekening" });
    expect((await laci(a)).kasMasuk).toBe(1000);
    expect(await aksi(a, TOKO2, "catat_kas_masuk", { jumlah: 500, catatan: "Bunga", sumber: "bunga_bank", tempat: "rekening" })).toMatchObject({ kode: "BELUM_MULAI_JUAL" });
    const k = await palsuMasuk("kasir@contoh.test");
    await buka(k);
    expect(await aksi(k, CV, "catat_kas_masuk", { jumlah: 500, catatan: "Bunga", tempat: "rekening" })).toMatchObject({ kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "tempat" } });
    await ok(k, CV, "catat_kas_masuk", { jumlah: 500, catatan: "Klaim", sumber: "klaim" });
  });
  it("kas keluar: utang_lama only with kas_keluar_lain and a note of 5 characters; the old payload still works", async () => {
    const a = await pemilik();
    await buka(a);
    await ok(a, CV, "catat_kas_keluar", { jenis: "biaya", jumlah: 1000, catatan: "Parkir" });
    expect(await aksi(a, CV, "catat_kas_keluar", { jenis: "biaya", jumlah: 1000, catatan: "Parkir lama", utang_lama: true })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "utang_lama" } });
    expect(await aksi(a, CV, "catat_kas_keluar", { jenis: "kas_keluar_lain", jumlah: 1000, catatan: "Lama", utang_lama: true })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "catatan" } });
    expect(await aksi(a, CV, "catat_kas_keluar", { jenis: "kas_keluar_lain", jumlah: 1000, catatan: "Utang lama", utang_lama: true, utang_supplier_lama: true })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "utang_lama" } });
    await ok(a, CV, "catat_kas_keluar", { jenis: "kas_keluar_lain", jumlah: 1000, catatan: "Bayar utang listrik", utang_lama: true });
    expect((await laci(a)).kasKeluar).toBe(-2000);
  });
  it("kas keluar on the rekening before the store's first selling day is BELUM_MULAI_JUAL, as the SQL (0410), like kas masuk", async () => {
    const a = await pemilik();
    expect(await aksi(a, TOKO2, "catat_kas_keluar", { jenis: "biaya", tempat: "rekening", jumlah: 1000, catatan: "Uji" })).toMatchObject({ kode: "BELUM_MULAI_JUAL" });
  });
  it("the utang_lama note counts characters as char_length(btrim()): three emoji are too short in zod and in the fake, five are enough", async () => {
    const muatan = (catatan: string) => ({ versi: 1, jenis: "kas_keluar_lain", jumlah: 1000, catatan, utang_lama: true });
    expect(MUATAN.catat_kas_keluar!.safeParse(muatan("\u{1F600}\u{1F600}\u{1F600}")).success).toBe(false);
    expect(MUATAN.catat_kas_keluar!.safeParse(muatan("  \u{1F600}\u{1F600}\u{1F600}  ")).success).toBe(false);
    expect(MUATAN.catat_kas_keluar!.safeParse(muatan("\u{1F600}".repeat(5))).success).toBe(true);
    const a = await pemilik();
    await buka(a);
    expect(await aksi(a, CV, "catat_kas_keluar", muatan("\u{1F600}\u{1F600}\u{1F600}"))).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "catatan" } });
    await ok(a, CV, "catat_kas_keluar", muatan("\u{1F600}".repeat(5)));
  });
});

describe("the screens' words and payloads", () => {
  it("the six kinds: three in, three out, each with a readable label", () => {
    for (const j of ["setoran_modal", "terima_pinjaman", "jual_aset", "kas_masuk_lain"]) expect(kelompokJenisKas(j), j).toBe("masuk");
    for (const j of ["bayar_pinjaman", "beli_aset", "setor_pajak", "biaya", "prive", "kas_keluar_lain"]) expect(kelompokJenisKas(j), j).toBe("keluar");
    expect(kelompokJenisKas("penjualan")).toBe("penjualan");
    expect(kelompokJenisKas("pelunasan_tempo")).toBe("pelunasan");
    expect(kelompokJenisKas("setor_bank")).toBe("setor");
    expect(["setoran_modal", "terima_pinjaman", "bayar_pinjaman", "beli_aset", "jual_aset", "setor_pajak"].map(labelJenisKas))
      .toEqual(["Setoran modal", "Terima pinjaman", "Bayar pinjaman", "Beli aset", "Jual aset", "Setor pajak"]);
    expect(labelJenisKas("kas_keluar_lain")).toBe("kas keluar lain");
  });
  it("catat_uang_pemilik payload: only the fields of the kind", () => {
    const f = { ...formUangPemilikKosong("setoran_modal"), jumlah: 100, catatan: " Modal " };
    expect(muatanUangPemilik(f)).toEqual({ ok: true, muatan: { jenis: "setoran_modal", tempat: "laci", jumlah: 100, catatan: "Modal" } });
    expect(muatanUangPemilik({ ...f, jenis: "bayar_pinjaman", pinjamanId: "p1", masa: "2027-01", jenisPajak: "ppn", tempat: "rekening" })).toEqual({
      ok: true, muatan: { jenis: "bayar_pinjaman", tempat: "rekening", jumlah: 100, catatan: "Modal", pinjaman_id: "p1" } });
    expect(muatanUangPemilik({ ...f, jenis: "setor_pajak", jenisPajak: "pph25", masa: "2027-01" })).toEqual({
      ok: true, muatan: { jenis: "setor_pajak", tempat: "laci", jumlah: 100, catatan: "Modal", jenis_pajak: "pph25", masa: "2027-01" } });
    expect(muatanUangPemilik({ ...f, jenis: "setor_pajak", masa: "2027-13" }).ok).toBe(false);
    expect(muatanUangPemilik({ ...f, jenis: "terima_pinjaman" }).ok).toBe(false);
    expect(muatanUangPemilik({ ...f, jumlah: 0 }).ok).toBe(false);
    expect(muatanUangPemilik({ ...f, catatan: "  " }).ok).toBe(false);
  });
  it("asset payload: an opening asset carries its depreciation, a bought one carries the payment, a locked one only the name", () => {
    const f = { ...formAsetKosong(), nama: " Mobil ", hargaPerolehan: 1000, umurKomersialBulan: "96", kelompokFiskal: "2" };
    expect(muatanAset({ ...f, tanggalPerolehan: "2026-06-01", akumulasiKomersialAwal: 100, akumulasiFiskalAwal: 200 }, "2026-12-01", false)).toEqual({ ok: true, muatan: { aset_tetap: {
      id: null, nama: "Mobil", tanggal_perolehan: "2026-06-01", harga_perolehan: 1000, kelompok_fiskal: "2", umur_komersial_bulan: 96, metode_fiskal: "garis_lurus",
      akumulasi_komersial_awal: 100, akumulasi_fiskal_awal: 200 } } });
    const beli = muatanAset({ ...f, tanggalPerolehan: "2026-12-07", bayarTempat: "rekening", bayarCatatan: "Transfer" }, "2026-12-01", false);
    expect(beli).toMatchObject({ ok: true, muatan: { bayar: { tempat: "rekening", jumlah: 1000, catatan: "Transfer" } } });
    expect((beli as unknown as { muatan: { aset_tetap: M } }).muatan.aset_tetap).not.toHaveProperty("akumulasi_komersial_awal");
    expect(muatanAset({ ...f, tanggalPerolehan: "2026-12-07" }, "2026-12-01", false).ok).toBe(false);                 // no payment note
    expect(muatanAset({ ...f, id: "a1", nama: "Baru" }, "2026-12-01", true)).toEqual({ ok: true, muatan: { aset_tetap: { id: "a1", nama: "Baru" } } });
    expect(muatanAset({ ...f, kelompokFiskal: "bangunan_permanen", metodeFiskal: "saldo_menurun", tanggalPerolehan: "2026-06-01" }, "2026-12-01", false).ok).toBe(false);
    expect(muatanAset({ ...f, tanggalPerolehan: "2026-06-01", akumulasiFiskalAwal: 1001 }, "2026-12-01", false).ok).toBe(false);
  });
  it("lepas, loan and opening-position payloads", () => {
    expect(muatanLepas({ asetId: "a1", hargaJual: 0, tempat: "rekening", catatan: "Rusak" })).toEqual({ ok: true, muatan: { aset_tetap_id: "a1", harga_jual: 0, catatan: "Rusak" } });
    expect(muatanLepas({ asetId: "a1", hargaJual: 5, tempat: "rekening", catatan: "Jual" })).toEqual({ ok: true, muatan: { aset_tetap_id: "a1", harga_jual: 5, tempat: "rekening", catatan: "Jual" } });
    expect(muatanPinjaman({ id: "", pemberi: " Bank ", tanggal: "2026-06-01", saldoAwal: 9, catatan: " " })).toEqual({ ok: true, muatan: { pinjaman: { id: null, pemberi: "Bank", tanggal: "2026-06-01", saldo_awal: 9, catatan: null } } });
    expect(muatanSaldoAwal({ saldoBank: 5, baris: [{ jenis: "utang_pajak", nama: " PPN ", jumlah: 3 }] })).toEqual({ ok: true, muatan: { saldo_bank: 5, baris: [{ jenis: "utang_pajak", nama: "PPN", jumlah: 3 }] } });
    expect(muatanSaldoAwal({ saldoBank: 5, baris: [{ jenis: "utang_pajak", nama: "", jumlah: 3 }] }).ok).toBe(false);
  });
});
