// Phase L1 of the financial statements (spec 8.6 (2)-(5), decisions 319, 320, 325; 0480_aksi_keuangan.sql and the
// catat_kas_masuk / catat_kas_keluar extensions of 0410): catat_uang_pemilik, simpan_aset_tetap, lepas_aset_tetap,
// simpan_pinjaman, simpan_saldo_awal_neraca. Each kind's sign and links, the refusals, the two stores apart, replay,
// and the old kas payloads unchanged. Every name here is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { CV, KASIR, KONSULTAN, PEMILIK, PLG1, SENIOR, TGL1, TOKO2, W1, aksi, aksiOk, hitungBaris, isiUji, kunciBaru } from "./isi-uji.ts";
import { bacaView } from "./saldo-bantu.ts";
import { isiPiutangAwal } from "./jual-bantu.ts";

let db: DbUji;
let k: pg.Client;
const o1 = { waktu: W1 };
/** TOKO2 sells from 2027-02-01: 2027-02-03 10:00 WIB. */
const W2 = "2027-02-03T03:00:00.000Z";
const o2 = { waktu: W2 };
let SESI = "";
let SESI2 = "";

beforeAll(async () => {
  db = await isiUji("keuangan_l1");
  k = db.klien;
  SESI = (await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 1000000 }, o1)).data.sesi_kas.id;
});
afterAll(async () => {
  await db?.tutup();
});

const baris = async (id: string) => (await k.query(`SELECT tempat, sesi_kas_id, jenis, jumlah::text, pinjaman_id, aset_tetap_id, jenis_pajak, masa,
  sumber, utang_lama, utang_supplier_lama, catatan FROM mutasi_uang WHERE id = $1`, [id])).rows[0];
const laci = async (sesi: string) => (await k.query("SELECT _uang_seharusnya_sesi($1)::text AS j", [sesi])).rows[0].j as string;
const pinjamanBaru = async (toko: string, p: Record<string, unknown>, o = o1) =>
  (await aksiOk(k, PEMILIK, toko, "simpan_pinjaman", { versi: 1, pinjaman: { id: null, ...p } }, o)).data.pinjaman;
const asetAwal = (o: Record<string, unknown> = {}) => ({ id: null, nama: "Mobil Boks Uji", tanggal_perolehan: "2026-06-01",
  harga_perolehan: 120000000, kelompok_fiskal: "2", umur_komersial_bulan: 96, metode_fiskal: "saldo_menurun",
  akumulasi_komersial_awal: 7500000, akumulasi_fiskal_awal: 15000000, ...o });
const asetBeli = (o: Record<string, unknown> = {}) => ({ id: null, nama: "Rak Besi Uji", tanggal_perolehan: TGL1,
  harga_perolehan: 4000000, kelompok_fiskal: "1", umur_komersial_bulan: 48, metode_fiskal: "garis_lurus", ...o });
/** Runs fn in a transaction that is rolled back, so the world the later cases share is left as it was. */
const laluBatal = async (fn: () => Promise<void>) => {
  await k.query("BEGIN");
  try {
    await fn();
  } finally {
    await k.query("ROLLBACK");
  }
};

describe("roles (decision 325: the pemilik only)", () => {
  const AKSI_BARU: [string, unknown][] = [
    ["catat_uang_pemilik", { versi: 1, jenis: "setoran_modal", tempat: "laci", jumlah: 1, catatan: "Uji" }],
    ["simpan_aset_tetap", { versi: 1, aset_tetap: asetAwal() }],
    ["lepas_aset_tetap", { versi: 1, aset_tetap_id: "00000000-0000-4000-8000-000000000999", harga_jual: 0, catatan: "Uji" }],
    ["simpan_pinjaman", { versi: 1, pinjaman: { id: null, pemberi: "Pemberi Uji", tanggal: TGL1 } }],
    ["simpan_saldo_awal_neraca", { versi: 1, saldo_bank: 0, baris: [] }],
  ];
  it.each(AKSI_BARU.flatMap(([a, m]) => [KASIR, SENIOR, KONSULTAN].map((u) => [a, u, m] as const)))("%s refused for %s", async (a, u, m) => {
    const n = await hitungBaris(k, "mutasi_uang");
    expect(await aksi(k, u, CV, a, m, o1)).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    expect(await hitungBaris(k, "mutasi_uang")).toBe(n);
  });
  it.each([KASIR, SENIOR])("catat_kas_masuk on rekening refused for %s (PERAN_TIDAK_BOLEH {kolom: 'tempat'})", async (u) => {
    expect(await aksi(k, u, CV, "catat_kas_masuk", { versi: 1, tempat: "rekening", jumlah: 1000, catatan: "Bunga uji" }, o1))
      .toMatchObject({ kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "tempat" } });
  });
});

// [rev 3.45] review: moving the first selling day would turn an opening asset or loan into a bought one (or
// back), so it is fixed once the store has any of the money of 8.6 (2)-(5). Run before the later cases write
// any, each in a transaction rolled back.
describe("[rev 3.45] simpan_toko: mulai_jual fixed once the store has an asset, a loan, an opening position or an owner money row", () => {
  const pindah = (toko: string, mulai_jual: string) => aksi(k, PEMILIK, toko, "simpan_toko", { versi: 1, mulai_jual }, o1);
  const mulai = async (toko: string) => (await k.query("SELECT mulai_jual::text AS m FROM toko WHERE id = $1", [toko])).rows[0].m as string;
  const TERKUNCI = { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "mulai_jual", sebab: "keuangan_sudah_ada" } };

  it("a store with none of these still moves either way (a kas row of 4.10 does not fix it)", async () => {
    await laluBatal(async () => {
      await aksiOk(k, PEMILIK, CV, "catat_kas_masuk", { versi: 1, tempat: "rekening", sumber: "bunga_bank", jumlah: 100, catatan: "Bunga uji" }, o1);
      expect((await pindah(CV, "2026-12-15")).ok).toBe(true);
      expect((await pindah(CV, "2026-11-01")).ok).toBe(true);
      expect((await pindah(TOKO2, "2027-02-10")).ok).toBe(true);
      expect(await mulai(TOKO2)).toBe("2027-02-10");
    });
  });

  it("an opening asset or an opening loan: an earlier move past it refused", async () => {
    await laluBatal(async () => {
      await aksiOk(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: asetAwal() }, o1);
      expect(await pindah(CV, "2026-05-01")).toMatchObject(TERKUNCI);
      expect(await pindah(CV, "2026-12-15")).toMatchObject(TERKUNCI);
      expect(await mulai(CV)).toBe("2026-12-01");
    });
    await laluBatal(async () => {
      await pinjamanBaru(CV, { pemberi: "Bank Uji Awal", tanggal: "2026-09-15", saldo_awal: 10000000 });
      expect(await pindah(CV, "2026-09-01")).toMatchObject(TERKUNCI);
    });
  });

  it("a bought asset: a later move past its beli_aset refused", async () => {
    await laluBatal(async () => {
      await aksiOk(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: asetBeli(),
        bayar: { tempat: "rekening", jumlah: 4000000, catatan: "Beli rak" } }, o1);
      expect(await pindah(CV, "2027-01-10")).toMatchObject(TERKUNCI);
      expect(await mulai(CV)).toBe("2026-12-01");
    });
  });

  it("an opening position or one owner money row alone fixes it too", async () => {
    await laluBatal(async () => {
      await aksiOk(k, PEMILIK, CV, "simpan_saldo_awal_neraca", { versi: 1, saldo_bank: 0, baris: [] }, o1);
      expect(await pindah(CV, "2026-11-01")).toMatchObject(TERKUNCI);
    });
    await laluBatal(async () => {
      await aksiOk(k, PEMILIK, CV, "catat_uang_pemilik", { versi: 1, jenis: "setoran_modal", tempat: "rekening", jumlah: 1, catatan: "Uji" }, o1);
      expect(await pindah(CV, "2026-11-01")).toMatchObject(TERKUNCI);
    });
  });

  // [rev 3.45] 8.6 (1): ledger rows count from mulai_jual, so it never moves later past any recorded money row
  // (any jenis, any tempat), as for a nota; up to the row's own day, or earlier, it still moves.
  it("[rev 3.45] any money row fixes a later move past it (MUATAN_TIDAK_VALID sebab 'uang_sudah_ada')", async () => {
    const UANG = { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "mulai_jual", sebab: "uang_sudah_ada" } };
    // the reviewer's case: bank interest on the CV's account on 5 Jan, then the first selling day moved to 10 Jan
    await laluBatal(async () => {
      await aksiOk(k, PEMILIK, CV, "catat_kas_masuk", { versi: 1, tempat: "rekening", sumber: "bunga_bank", jumlah: 777, catatan: "Bunga uji" }, o1);
      expect(await pindah(CV, "2027-01-10")).toMatchObject(UANG);
      expect(await mulai(CV)).toBe("2026-12-01");
      expect((await pindah(CV, "2027-01-05")).ok).toBe(true);
    });
    // practice use of TOKO2's drawer before its first selling day: taken, and it then fixes a later move
    await laluBatal(async () => {
      await aksiOk(k, PEMILIK, TOKO2, "buka_sesi_kas", { versi: 1, modal_awal: 0 }, o1);
      await aksiOk(k, PEMILIK, TOKO2, "catat_kas_keluar", { versi: 1, jenis: "biaya", jumlah: 1000, catatan: "Latihan" }, o1);
      expect(await pindah(TOKO2, "2027-02-10")).toMatchObject(UANG);
      expect(await mulai(TOKO2)).toBe("2027-02-01");
      expect((await pindah(TOKO2, "2027-01-05")).ok).toBe(true);
      expect((await pindah(TOKO2, "2026-12-20")).ok).toBe(true);
    });
  });
});

describe("catat_uang_pemilik", () => {
  it("setoran_modal: + into today's drawer or onto the bank account, with an audit row", async () => {
    const sebelum = BigInt(await laci(SESI));
    const a = await aksiOk(k, PEMILIK, CV, "catat_uang_pemilik", { versi: 1, jenis: "setoran_modal", tempat: "laci", jumlah: 2000000,
      catatan: "Tambah uang laci" }, o1);
    expect(await baris(a.data.mutasi_uang.id)).toMatchObject({ tempat: "laci", sesi_kas_id: SESI, jenis: "setoran_modal", jumlah: "2000000",
      pinjaman_id: null, aset_tetap_id: null, jenis_pajak: null, masa: null, sumber: null, utang_lama: false, catatan: "Tambah uang laci" });
    expect(BigInt(await laci(SESI))).toBe(sebelum + 2000000n);
    expect(a.data.pinjaman).toBeNull();
    const r = await aksiOk(k, PEMILIK, CV, "catat_uang_pemilik", { versi: 1, jenis: "setoran_modal", tempat: "rekening", jumlah: 50000000,
      catatan: "Modal masuk rekening" }, o1);
    expect(await baris(r.data.mutasi_uang.id)).toMatchObject({ tempat: "rekening", sesi_kas_id: null, jumlah: "50000000" });
    expect(await hitungBaris(k, "log_audit", "aksi = 'catat_uang_pemilik' AND tabel = 'mutasi_uang' AND rekaman_id = $1", [r.data.mutasi_uang.id])).toBe(1);
  });

  it("setor_pajak: −, with jenis_pajak and masa required; the fields of other kinds refused", async () => {
    const m = { versi: 1, jenis: "setor_pajak", tempat: "rekening", jumlah: 1250000, catatan: "PPN Desember", jenis_pajak: "ppn", masa: "2026-12" };
    const a = await aksiOk(k, PEMILIK, CV, "catat_uang_pemilik", m, o1);
    expect(await baris(a.data.mutasi_uang.id)).toMatchObject({ jenis: "setor_pajak", jumlah: "-1250000", jenis_pajak: "ppn", masa: "2026-12",
      pinjaman_id: null });
    const { masa: _m, ...tanpaMasa } = m;
    const { jenis_pajak: _p, ...tanpaJenis } = m;
    expect(await aksi(k, PEMILIK, CV, "catat_uang_pemilik", tanpaMasa, o1)).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "masa" } });
    expect(await aksi(k, PEMILIK, CV, "catat_uang_pemilik", tanpaJenis, o1)).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "jenis_pajak" } });
    for (const masa of ["2026-13", "2026-1", "26-12", "2026-00"]) {
      expect(await aksi(k, PEMILIK, CV, "catat_uang_pemilik", { ...m, masa }, o1)).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "masa" } });
    }
    expect(await aksi(k, PEMILIK, CV, "catat_uang_pemilik", { ...m, jenis_pajak: "pph99" }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "jenis_pajak" } });
    const modal = { versi: 1, jenis: "setoran_modal", tempat: "laci", jumlah: 1, catatan: "Uji" };
    expect(await aksi(k, PEMILIK, CV, "catat_uang_pemilik", { ...modal, masa: "2026-12" }, o1)).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "masa" } });
    expect(await aksi(k, PEMILIK, CV, "catat_uang_pemilik", { ...modal, jenis_pajak: "ppn" }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "jenis_pajak" } });
  });

  it("payload refusals: catatan and tempat required, jumlah > 0, the kinds of other actions JENIS_KAS_TIDAK_BOLEH", async () => {
    const m = { versi: 1, jenis: "setoran_modal", tempat: "laci", jumlah: 1000, catatan: "Uji" };
    expect(await aksi(k, PEMILIK, CV, "catat_uang_pemilik", { ...m, catatan: " " }, o1)).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "catatan" } });
    expect(await aksi(k, PEMILIK, CV, "catat_uang_pemilik", { ...m, tempat: undefined }, o1)).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "tempat" } });
    expect(await aksi(k, PEMILIK, CV, "catat_uang_pemilik", { ...m, jumlah: 0 }, o1)).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "jumlah" } });
    for (const jenis of ["beli_aset", "jual_aset", "prive", "kas_masuk_lain"]) {
      expect(await aksi(k, PEMILIK, CV, "catat_uang_pemilik", { ...m, jenis }, o1)).toMatchObject({ kode: "JENIS_KAS_TIDAK_BOLEH", rincian: { jenis } });
    }
    expect(await aksi(k, PEMILIK, CV, "catat_uang_pemilik", { ...m, jenis: "hadiah" }, o1)).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "jenis" } });
    expect(await aksi(k, PEMILIK, CV, "catat_uang_pemilik", { ...m, pinjaman_id: kunciBaru() }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pinjaman_id" } });
  });

  it("sessions and the first selling day: laci needs today's session; nothing before mulai_jual", async () => {
    // TOKO2 sells from 2027-02-01
    expect(await aksi(k, PEMILIK, TOKO2, "catat_uang_pemilik", { versi: 1, jenis: "setoran_modal", tempat: "rekening", jumlah: 1, catatan: "Uji" }, o1))
      .toMatchObject({ kode: "BELUM_MULAI_JUAL", rincian: { mulai_jual: "2027-02-01" } });
    expect((await aksi(k, PEMILIK, TOKO2, "catat_uang_pemilik", { versi: 1, jenis: "setoran_modal", tempat: "laci", jumlah: 1, catatan: "Uji" }, o2)).kode)
      .toBe("SESI_KAS_BELUM_DIBUKA");
    expect(await aksi(k, PEMILIK, CV, "catat_uang_pemilik", { versi: 1, jenis: "setoran_modal", tempat: "laci", jumlah: 1, catatan: "Uji" },
      { waktu: "2027-01-06T03:00:00.000Z" })).toMatchObject({ kode: "SESI_KAS_HARI_LALU" });
    SESI2 = (await aksiOk(k, PEMILIK, TOKO2, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, o2)).data.sesi_kas.id;
  });
});

describe("loans: simpan_pinjaman and the two loan kinds", () => {
  it("a new loan received and repaid; never more than its balance; lunas only at 0, then closed", async () => {
    const p = await pinjamanBaru(CV, { pemberi: "Koperasi Uji", tanggal: TGL1, catatan: "Pinjaman modal kerja" });
    expect(p).toMatchObject({ saldo_awal: 0, lunas: false, sisa: 0, toko_id: CV });
    const m = { versi: 1, tempat: "rekening", catatan: "Pinjaman uji", pinjaman_id: p.id };
    expect(await aksi(k, PEMILIK, CV, "catat_uang_pemilik", { ...m, jenis: "terima_pinjaman", pinjaman_id: undefined, jumlah: 1 }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pinjaman_id" } });
    const t = await aksiOk(k, PEMILIK, CV, "catat_uang_pemilik", { ...m, jenis: "terima_pinjaman", jumlah: 5000000 }, o1);
    expect(await baris(t.data.mutasi_uang.id)).toMatchObject({ jenis: "terima_pinjaman", jumlah: "5000000", pinjaman_id: p.id, tempat: "rekening" });
    expect(t.data.pinjaman).toEqual({ id: p.id, sisa_sesudah: 5000000 });
    const b = await aksiOk(k, PEMILIK, CV, "catat_uang_pemilik", { ...m, jenis: "bayar_pinjaman", tempat: "laci", jumlah: 2000000 }, o1);
    expect(await baris(b.data.mutasi_uang.id)).toMatchObject({ jenis: "bayar_pinjaman", jumlah: "-2000000", tempat: "laci", sesi_kas_id: SESI });
    expect(b.data.pinjaman.sisa_sesudah).toBe(3000000);
    const n = await hitungBaris(k, "mutasi_uang");
    expect(await aksi(k, PEMILIK, CV, "catat_uang_pemilik", { ...m, jenis: "bayar_pinjaman", jumlah: 3000001 }, o1))
      .toMatchObject({ kode: "PINJAMAN_LEBIH_BAYAR", rincian: { pinjaman_id: p.id, sisa: 3000000 } });
    expect(await hitungBaris(k, "mutasi_uang")).toBe(n);
    expect(await aksi(k, PEMILIK, CV, "simpan_pinjaman", { versi: 1, pinjaman: { id: p.id, lunas: true } }, o1))
      .toMatchObject({ kode: "PINJAMAN_BELUM_LUNAS", rincian: { sisa: 3000000 } });
    await aksiOk(k, PEMILIK, CV, "catat_uang_pemilik", { ...m, jenis: "bayar_pinjaman", jumlah: 3000000 }, o1);
    const l = await aksiOk(k, PEMILIK, CV, "simpan_pinjaman", { versi: 1, pinjaman: { id: p.id, lunas: true } }, o1);
    expect(l.data.pinjaman).toMatchObject({ lunas: true, sisa: 0, catatan: "Pinjaman modal kerja", pemberi: "Koperasi Uji" });
    for (const jenis of ["bayar_pinjaman", "terima_pinjaman"]) {
      expect(await aksi(k, PEMILIK, CV, "catat_uang_pemilik", { ...m, jenis, jumlah: 1 }, o1))
        .toMatchObject({ kode: "PINJAMAN_SUDAH_LUNAS", rincian: { pinjaman_id: p.id } });
    }
    expect(await hitungBaris(k, "log_audit", "tabel = 'pinjaman' AND rekaman_id = $1", [p.id])).toBe(2);
  });

  it("an opening loan carries saldo_awal; a later one may not; a correction never leaves the balance below 0", async () => {
    const p = await pinjamanBaru(CV, { pemberi: "Bank Uji Sejahtera", tanggal: "2026-09-15", saldo_awal: 10000000 });
    expect(p).toMatchObject({ saldo_awal: 10000000, sisa: 10000000, tanggal: "2026-09-15" });
    expect(await aksi(k, PEMILIK, CV, "simpan_pinjaman", { versi: 1, pinjaman: { id: null, pemberi: "Uji", tanggal: TGL1, saldo_awal: 1 } }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pinjaman.saldo_awal" } });
    expect(await aksi(k, PEMILIK, CV, "simpan_pinjaman", { versi: 1, pinjaman: { id: p.id, tanggal: "2026-12-01" } }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pinjaman.saldo_awal" } });
    expect(await aksi(k, PEMILIK, CV, "simpan_pinjaman", { versi: 1, pinjaman: { id: null, pemberi: "Uji", tanggal: "2027-01-06" } }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pinjaman.tanggal" } });
    expect(await aksi(k, PEMILIK, CV, "simpan_pinjaman", { versi: 1, pinjaman: { id: null, tanggal: TGL1 } }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pinjaman.pemberi" } });
    await aksiOk(k, PEMILIK, CV, "catat_uang_pemilik", { versi: 1, jenis: "bayar_pinjaman", tempat: "rekening", jumlah: 4000000,
      catatan: "Angsuran uji", pinjaman_id: p.id }, o1);
    expect(await aksi(k, PEMILIK, CV, "simpan_pinjaman", { versi: 1, pinjaman: { id: p.id, saldo_awal: 3999999 } }, o1))
      .toMatchObject({ kode: "PINJAMAN_LEBIH_BAYAR", rincian: { sisa: -1 } });
    const e = await aksiOk(k, PEMILIK, CV, "simpan_pinjaman", { versi: 1, pinjaman: { id: p.id, saldo_awal: 9000000, catatan: "Dikoreksi" } }, o1);
    expect(e.data.pinjaman).toMatchObject({ saldo_awal: 9000000, sisa: 5000000, catatan: "Dikoreksi", pemberi: "Bank Uji Sejahtera" });
    const c = await aksiOk(k, PEMILIK, CV, "simpan_pinjaman", { versi: 1, pinjaman: { id: p.id, catatan: null } }, o1);
    expect(c.data.pinjaman.catatan).toBeNull();
  });

  it("[rev 3.45] a loan with a money row: its tanggal never crosses mulai_jual, its saldo_awal never goes from 0 to above 0", async () => {
    const sisa = async (id: string) => (await k.query("SELECT _sisa_pinjaman(id)::text AS sisa, tanggal::text, saldo_awal::text FROM pinjaman WHERE id = $1",
      [id])).rows[0];
    // the reviewer's case: received after mulai_jual, then re-dated as an opening loan carrying the same amount
    const p = await pinjamanBaru(CV, { pemberi: "Kerabat Uji", tanggal: TGL1 });
    await aksiOk(k, PEMILIK, CV, "catat_uang_pemilik", { versi: 1, jenis: "terima_pinjaman", tempat: "rekening", jumlah: 5000000,
      catatan: "Pinjaman kerabat", pinjaman_id: p.id }, o1);
    expect(await aksi(k, PEMILIK, CV, "simpan_pinjaman", { versi: 1, pinjaman: { id: p.id, tanggal: "2026-11-01", saldo_awal: 5000000 } }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pinjaman.tanggal" } });
    expect(await aksi(k, PEMILIK, CV, "simpan_pinjaman", { versi: 1, pinjaman: { id: p.id, tanggal: "2026-11-01" } }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pinjaman.tanggal" } });
    expect(await sisa(p.id)).toEqual({ sisa: "5000000", tanggal: TGL1, saldo_awal: "0" });
    // on its own side of mulai_jual it may still move
    expect((await aksiOk(k, PEMILIK, CV, "simpan_pinjaman", { versi: 1, pinjaman: { id: p.id, tanggal: "2026-12-01" } }, o1)).data.pinjaman)
      .toMatchObject({ tanggal: "2026-12-01", sisa: 5000000 });
    // an opening loan at 0 that has received money: no saldo_awal now, and not re-dated after mulai_jual
    const q = await pinjamanBaru(CV, { pemberi: "Arisan Uji", tanggal: "2026-10-01" });
    await aksiOk(k, PEMILIK, CV, "catat_uang_pemilik", { versi: 1, jenis: "terima_pinjaman", tempat: "rekening", jumlah: 1000000,
      catatan: "Pinjaman arisan", pinjaman_id: q.id }, o1);
    expect(await aksi(k, PEMILIK, CV, "simpan_pinjaman", { versi: 1, pinjaman: { id: q.id, saldo_awal: 2000000 } }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pinjaman.saldo_awal" } });
    expect(await aksi(k, PEMILIK, CV, "simpan_pinjaman", { versi: 1, pinjaman: { id: q.id, tanggal: TGL1 } }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pinjaman.tanggal" } });
    expect(await sisa(q.id)).toEqual({ sisa: "1000000", tanggal: "2026-10-01", saldo_awal: "0" });
    await aksiOk(k, PEMILIK, CV, "simpan_pinjaman", { versi: 1, pinjaman: { id: q.id, tanggal: "2026-10-15" } }, o1);
  });

  it("two stores apart: another store's loan is not found, as a link and as an edit", async () => {
    const p2 = await pinjamanBaru(TOKO2, { pemberi: "Saudara Uji", tanggal: "2027-02-02" }, o2);
    expect(p2.toko_id).toBe(TOKO2);
    expect(await aksi(k, PEMILIK, CV, "catat_uang_pemilik", { versi: 1, jenis: "terima_pinjaman", tempat: "rekening", jumlah: 1000,
      catatan: "Uji", pinjaman_id: p2.id }, o1)).toMatchObject({ kode: "PINJAMAN_TIDAK_DITEMUKAN", rincian: { pinjaman_id: p2.id } });
    expect(await aksi(k, PEMILIK, CV, "simpan_pinjaman", { versi: 1, pinjaman: { id: p2.id, pemberi: "Lain" } }, o1))
      .toMatchObject({ kode: "PINJAMAN_TIDAK_DITEMUKAN" });
    const t = await aksiOk(k, PEMILIK, TOKO2, "catat_uang_pemilik", { versi: 1, jenis: "terima_pinjaman", tempat: "laci", jumlah: 700000,
      catatan: "Pinjam saudara", pinjaman_id: p2.id }, o2);
    expect(await baris(t.data.mutasi_uang.id)).toMatchObject({ sesi_kas_id: SESI2, pinjaman_id: p2.id });
  });
});

describe("fixed assets: simpan_aset_tetap and lepas_aset_tetap", () => {
  it("an opening asset: no money row; editable while it has none", async () => {
    const n = await hitungBaris(k, "mutasi_uang");
    const a = await aksiOk(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: asetAwal() }, o1);
    expect(a.data.mutasi_uang).toBeNull();
    expect(a.data.aset_tetap).toMatchObject({ toko_id: CV, harga_perolehan: 120000000, akumulasi_komersial_awal: 7500000,
      akumulasi_fiskal_awal: 15000000, tanggal_dilepas: null, harga_jual: null });
    expect(await hitungBaris(k, "mutasi_uang")).toBe(n);
    const e = await aksiOk(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: { id: a.data.aset_tetap.id, harga_perolehan: 118000000,
      tanggal_perolehan: "2026-05-20" } }, o1);
    expect(e.data.aset_tetap).toMatchObject({ harga_perolehan: 118000000, tanggal_perolehan: "2026-05-20", nama: "Mobil Boks Uji" });
    expect(await aksi(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: { id: a.data.aset_tetap.id, tanggal_perolehan: "2026-12-01" } }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "aset_tetap.tanggal_perolehan" } });
    expect(await aksi(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: asetAwal(),
      bayar: { tempat: "rekening", jumlah: 120000000, catatan: "Uji" } }, o1)).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "bayar" } });
    expect(await hitungBaris(k, "log_audit", "tabel = 'aset_tetap' AND rekaman_id = $1", [a.data.aset_tetap.id])).toBe(2);
  });

  it("a bought asset: its beli_aset row (− the cost) in the same action; then only nama may change", async () => {
    const sebelum = BigInt(await laci(SESI));
    const a = await aksiOk(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: asetBeli(),
      bayar: { tempat: "laci", jumlah: 4000000, catatan: "Beli rak gudang" } }, o1);
    const id = a.data.aset_tetap.id;
    expect(await baris(a.data.mutasi_uang.id)).toMatchObject({ jenis: "beli_aset", jumlah: "-4000000", aset_tetap_id: id, tempat: "laci",
      sesi_kas_id: SESI, catatan: "Beli rak gudang" });
    expect(BigInt(await laci(SESI))).toBe(sebelum - 4000000n);
    expect(await aksi(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: { id, harga_perolehan: 3900000 } }, o1))
      .toMatchObject({ kode: "ASET_SUDAH_DIBAYAR", rincian: { aset_tetap_id: id, kolom: "aset_tetap.harga_perolehan" } });
    expect(await aksi(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: { id, umur_komersial_bulan: 60 } }, o1))
      .toMatchObject({ kode: "ASET_SUDAH_DIBAYAR", rincian: { kolom: "aset_tetap.umur_komersial_bulan" } });
    // the same values sent again with a new name are no change of the money fields
    const e = await aksiOk(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: { ...asetBeli(), id, nama: "Rak Besi Gudang Uji" } }, o1);
    expect(e.data).toMatchObject({ aset_tetap: { nama: "Rak Besi Gudang Uji", harga_perolehan: 4000000 }, mutasi_uang: null });
  });

  it("bought-asset refusals: bayar required, jumlah = harga, no opening depreciation, harga > 0, no future date, buildings straight line", async () => {
    const n = await hitungBaris(k, "aset_tetap");
    const bayar = { tempat: "rekening", jumlah: 4000000, catatan: "Uji" };
    expect(await aksi(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: asetBeli() }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "bayar" } });
    expect(await aksi(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: asetBeli(), bayar: { ...bayar, jumlah: 3999999 } }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "bayar.jumlah" } });
    expect(await aksi(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: asetBeli(), bayar: { ...bayar, catatan: null } }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "bayar.catatan" } });
    expect(await aksi(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: asetBeli({ akumulasi_fiskal_awal: 1 }), bayar }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "aset_tetap.akumulasi_fiskal_awal" } });
    expect(await aksi(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: asetBeli({ harga_perolehan: 0 }), bayar }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "aset_tetap.harga_perolehan" } });
    expect(await aksi(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: asetBeli({ tanggal_perolehan: "2027-01-06" }), bayar }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "aset_tetap.tanggal_perolehan" } });
    expect(await aksi(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1,
      aset_tetap: asetBeli({ kelompok_fiskal: "bangunan_permanen", metode_fiskal: "saldo_menurun" }), bayar }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "aset_tetap.metode_fiskal" } });
    expect(await aksi(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: asetAwal({ akumulasi_komersial_awal: 120000001 }) }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "aset_tetap.akumulasi_komersial_awal" } });
    expect(await aksi(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: asetAwal({ umur_komersial_bulan: 0 }) }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "aset_tetap.umur_komersial_bulan" } });
    expect(await aksi(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: asetAwal({ kelompok_fiskal: "5" }) }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "aset_tetap.kelompok_fiskal" } });
    expect(await hitungBaris(k, "aset_tetap")).toBe(n);
  });

  it("lepas: sold for money writes jual_aset (+); once only; a write-off at 0 writes no money; then the money fields are locked", async () => {
    const beli = await aksiOk(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: asetBeli({ nama: "Genset Uji" }),
      bayar: { tempat: "rekening", jumlah: 4000000, catatan: "Beli genset" } }, o1);
    const id = beli.data.aset_tetap.id;
    expect(await aksi(k, PEMILIK, CV, "lepas_aset_tetap", { versi: 1, aset_tetap_id: id, harga_jual: 1500000, catatan: "Dijual" }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "tempat" } });
    expect(await aksi(k, PEMILIK, CV, "lepas_aset_tetap", { versi: 1, aset_tetap_id: id, harga_jual: 1500000, tempat: "rekening" }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "catatan" } });
    const j = await aksiOk(k, PEMILIK, CV, "lepas_aset_tetap", { versi: 1, aset_tetap_id: id, harga_jual: 1500000, tempat: "rekening",
      catatan: "Dijual ke tetangga" }, o1);
    expect(j.data.aset_tetap).toMatchObject({ tanggal_dilepas: TGL1, harga_jual: 1500000 });
    expect(await baris(j.data.mutasi_uang.id)).toMatchObject({ jenis: "jual_aset", jumlah: "1500000", aset_tetap_id: id, tempat: "rekening" });
    expect(await aksi(k, PEMILIK, CV, "lepas_aset_tetap", { versi: 1, aset_tetap_id: id, harga_jual: 0, catatan: "Lagi" }, o1))
      .toMatchObject({ kode: "ASET_SUDAH_DILEPAS", rincian: { tanggal_dilepas: TGL1 } });

    const awal = await aksiOk(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: asetAwal({ nama: "Mesin Potong Uji" }) }, o1);
    const ida = awal.data.aset_tetap.id;
    expect(await aksi(k, PEMILIK, CV, "lepas_aset_tetap", { versi: 1, aset_tetap_id: ida, harga_jual: 0, tempat: "laci", catatan: "Rusak" }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "tempat" } });
    const n = await hitungBaris(k, "mutasi_uang");
    const h = await aksiOk(k, PEMILIK, CV, "lepas_aset_tetap", { versi: 1, aset_tetap_id: ida, harga_jual: 0, catatan: "Rusak total" }, o1);
    expect(h.data).toMatchObject({ aset_tetap: { tanggal_dilepas: TGL1, harga_jual: 0 }, mutasi_uang: null });
    expect(await hitungBaris(k, "mutasi_uang")).toBe(n);
    expect(await aksi(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: { id: ida, harga_perolehan: 1 } }, o1))
      .toMatchObject({ kode: "ASET_SUDAH_DIBAYAR", rincian: { kolom: "aset_tetap.harga_perolehan" } });
    const nm = await aksiOk(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: { id: ida, nama: "Mesin Potong Lama Uji" } }, o1);
    expect(nm.data.aset_tetap).toMatchObject({ nama: "Mesin Potong Lama Uji", tanggal_dilepas: TGL1 });
  });

  it("two stores apart: another store's asset is not found for an edit or a lepas; each store's beli_aset stays in its own drawer", async () => {
    const a2 = await aksiOk(k, PEMILIK, TOKO2, "simpan_aset_tetap", { versi: 1, aset_tetap: asetBeli({ nama: "Etalase Uji", tanggal_perolehan: "2027-02-03",
      harga_perolehan: 2500000 }), bayar: { tempat: "laci", jumlah: 2500000, catatan: "Beli etalase" } }, o2);
    expect(await baris(a2.data.mutasi_uang.id)).toMatchObject({ sesi_kas_id: SESI2, jumlah: "-2500000" });
    const id = a2.data.aset_tetap.id;
    expect(await aksi(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: { id, nama: "Lain" } }, o1))
      .toMatchObject({ kode: "ASET_TIDAK_DITEMUKAN", rincian: { aset_tetap_id: id } });
    expect(await aksi(k, PEMILIK, CV, "lepas_aset_tetap", { versi: 1, aset_tetap_id: id, harga_jual: 0, catatan: "Uji" }, o1))
      .toMatchObject({ kode: "ASET_TIDAK_DITEMUKAN" });
    // TOKO2 before its first selling day: an asset dated before 2027-02-01 is an opening one, so no payment is taken
    expect(await aksi(k, PEMILIK, TOKO2, "simpan_aset_tetap", { versi: 1, aset_tetap: asetBeli({ tanggal_perolehan: TGL1 }),
      bayar: { tempat: "rekening", jumlah: 4000000, catatan: "Uji" } }, o1)).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "bayar" } });
    await aksiOk(k, PEMILIK, TOKO2, "simpan_aset_tetap", { versi: 1, aset_tetap: asetAwal({ tanggal_perolehan: TGL1 }) }, o1);
  });
});

describe("simpan_saldo_awal_neraca", () => {
  it("versions per store, the lines numbered; refusals per line", async () => {
    const v1 = await aksiOk(k, PEMILIK, CV, "simpan_saldo_awal_neraca", { versi: 1, saldo_bank: 25000000, baris: [
      { jenis: "utang_lain", nama: "Utang ke saudara", jumlah: 5000000 }, { jenis: "piutang_lain", nama: "Pinjaman karyawan", jumlah: 750000 }] }, o1);
    expect(v1.data.saldo_awal_neraca).toMatchObject({ versi: 1, saldo_bank: 25000000, toko_id: CV, baris: [
      { no_baris: 1, jenis: "utang_lain", nama: "Utang ke saudara", jumlah: 5000000 }, { no_baris: 2, jenis: "piutang_lain", jumlah: 750000 }] });
    const r = await k.query("SELECT no_baris, jenis, jumlah::text FROM posisi_awal_lain WHERE saldo_awal_neraca_id = $1 ORDER BY no_baris", [v1.data.saldo_awal_neraca.id]);
    expect(r.rows).toEqual([{ no_baris: 1, jenis: "utang_lain", jumlah: "5000000" }, { no_baris: 2, jenis: "piutang_lain", jumlah: "750000" }]);
    const v2 = await aksiOk(k, PEMILIK, CV, "simpan_saldo_awal_neraca", { versi: 1, saldo_bank: 26000000, baris: [] }, o1);
    expect(v2.data.saldo_awal_neraca).toMatchObject({ versi: 2, baris: [] });
    const t2 = await aksiOk(k, PEMILIK, TOKO2, "simpan_saldo_awal_neraca", { versi: 1, saldo_bank: 0,
      baris: [{ jenis: "utang_pajak", nama: "PPh terutang", jumlah: 120000 }] }, o2);
    expect(t2.data.saldo_awal_neraca).toMatchObject({ versi: 1, toko_id: TOKO2 });
    const m = { versi: 1, saldo_bank: 1 };
    expect(await aksi(k, PEMILIK, CV, "simpan_saldo_awal_neraca", { ...m, baris: [{ jenis: "modal", nama: "X", jumlah: 1 }] }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "baris[1].jenis" } });
    expect(await aksi(k, PEMILIK, CV, "simpan_saldo_awal_neraca", { ...m, baris: [{ jenis: "uang_muka", nama: "X", jumlah: 1 },
      { jenis: "uang_muka", nama: "Y", jumlah: 0 }] }, o1)).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "baris[2].jumlah" } });
    expect(await aksi(k, PEMILIK, CV, "simpan_saldo_awal_neraca", { ...m, baris: [{ jenis: "uang_muka", nama: " ", jumlah: 1 }] }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "baris[1].nama" } });
    expect(await aksi(k, PEMILIK, CV, "simpan_saldo_awal_neraca", { versi: 1, saldo_bank: -1, baris: [] }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "saldo_bank" } });
    expect(await aksi(k, PEMILIK, CV, "simpan_saldo_awal_neraca", { versi: 1, saldo_bank: 1 }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "baris" } });
    expect(await hitungBaris(k, "saldo_awal_neraca", "toko_id = $1", [CV])).toBe(2);
  });
});

describe("catat_kas_masuk and catat_kas_keluar: the new fields, and the old payloads unchanged", () => {
  it("catat_kas_masuk: an old payload goes to the drawer as sumber 'lain'; the owner may book bank interest on rekening", async () => {
    const lama = await aksiOk(k, KASIR, CV, "catat_kas_masuk", { versi: 1, jenis: "kas_masuk_lain", jumlah: 25000, catatan: "Titipan uji" }, o1);
    expect(lama.data.mutasi_uang).toEqual({ id: expect.any(String), jumlah: 25000 });
    expect(await baris(lama.data.mutasi_uang.id)).toMatchObject({ tempat: "laci", sesi_kas_id: SESI, sumber: "lain", utang_lama: false });
    const bunga = await aksiOk(k, PEMILIK, CV, "catat_kas_masuk", { versi: 1, tempat: "rekening", sumber: "bunga_bank", jumlah: 12345,
      catatan: "Bunga Januari" }, o1);
    expect(await baris(bunga.data.mutasi_uang.id)).toMatchObject({ tempat: "rekening", sesi_kas_id: null, jenis: "kas_masuk_lain", jumlah: "12345",
      sumber: "bunga_bank" });
    const s = await aksiOk(k, SENIOR, CV, "catat_kas_masuk", { versi: 1, sumber: "klaim", jumlah: 5000, catatan: "Klaim uji" }, o1);
    expect(await baris(s.data.mutasi_uang.id)).toMatchObject({ tempat: "laci", sumber: "klaim" });
    expect(await aksi(k, PEMILIK, CV, "catat_kas_masuk", { versi: 1, sumber: "hadiah", jumlah: 1, catatan: "Uji" }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "sumber" } });
    // no drawer is needed on the bank account
    expect((await aksi(k, PEMILIK, TOKO2, "catat_kas_masuk", { versi: 1, tempat: "rekening", jumlah: 1, catatan: "Uji" },
      { waktu: "2027-02-04T03:00:00.000Z" })).ok).toBe(true);
  });

  it("[rev 3.45] catat_kas_masuk on rekening before the store's mulai_jual: BELUM_MULAI_JUAL, as catat_uang_pemilik", async () => {
    const n = await hitungBaris(k, "mutasi_uang");
    expect(await aksi(k, PEMILIK, TOKO2, "catat_kas_masuk", { versi: 1, tempat: "rekening", sumber: "bunga_bank", jumlah: 1, catatan: "Uji" }, o1))
      .toMatchObject({ kode: "BELUM_MULAI_JUAL", rincian: { mulai_jual: "2027-02-01" } });
    expect(await hitungBaris(k, "mutasi_uang")).toBe(n);
  });

  it("[rev 3.45] an opening receivable is not paid before the store's mulai_jual (transfer or cash): BELUM_MULAI_JUAL", async () => {
    await laluBatal(async () => {
      const awal = await isiPiutangAwal(k, TOKO2, PLG1, 50000, "2027-03-01", "AWAL-UJI-L1");   // TOKO2 starts on 2027-02-01
      const n = await hitungBaris(k, "mutasi_uang");
      for (const metode of ["transfer", "tunai"]) {
        expect(await aksi(k, PEMILIK, TOKO2, "terima_pembayaran_tempo", { versi: 1, piutang_awal_id: awal, metode, jumlah: 1 }, o1))
          .toMatchObject({ kode: "BELUM_MULAI_JUAL", rincian: { mulai_jual: "2027-02-01" } });
      }
      expect(await hitungBaris(k, "mutasi_uang")).toBe(n);
    });
  });

  it("[rev 3.45] catat_kas_keluar and bayar_supplier on rekening before the store's mulai_jual: BELUM_MULAI_JUAL", async () => {
    const n = await hitungBaris(k, "mutasi_uang");
    expect(await aksi(k, PEMILIK, TOKO2, "catat_kas_keluar", { versi: 1, jenis: "biaya", tempat: "rekening", jumlah: 1000, catatan: "Uji" }, o1))
      .toMatchObject({ kode: "BELUM_MULAI_JUAL", rincian: { mulai_jual: "2027-02-01" } });
    expect(await aksi(k, PEMILIK, TOKO2, "bayar_supplier", { versi: 1, supplier_id: kunciBaru(), tempat: "rekening", jumlah: 1000,
      alokasi: [{ pembelian_id: kunciBaru(), jumlah: 1000 }] }, o1))
      .toMatchObject({ kode: "BELUM_MULAI_JUAL", rincian: { mulai_jual: "2027-02-01" } });
    expect(await hitungBaris(k, "mutasi_uang")).toBe(n);
  });

  it("catat_kas_keluar: utang_lama only on kas_keluar_lain, never with utang_supplier_lama; the owner kinds refused; old payloads as before", async () => {
    const u = await aksiOk(k, PEMILIK, CV, "catat_kas_keluar", { versi: 1, jenis: "kas_keluar_lain", tempat: "rekening", utang_lama: true,
      jumlah: 300000, catatan: "Bayar utang saudara" }, o1);
    expect(u.data.mutasi_uang).toMatchObject({ jenis: "kas_keluar_lain", jumlah: -300000, utang_lama: true, utang_supplier_lama: false });
    expect(await aksi(k, PEMILIK, CV, "catat_kas_keluar", { versi: 1, jenis: "biaya", utang_lama: true, jumlah: 1, catatan: "Uji lama" }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "utang_lama" } });
    expect(await aksi(k, PEMILIK, CV, "catat_kas_keluar", { versi: 1, jenis: "kas_keluar_lain", utang_lama: true, utang_supplier_lama: true,
      jumlah: 1, catatan: "Uji lama" }, o1)).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "utang_lama" } });
    expect(await aksi(k, PEMILIK, CV, "catat_kas_keluar", { versi: 1, jenis: "kas_keluar_lain", utang_lama: true, jumlah: 1, catatan: "Uji" }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "catatan" } });
    expect(await aksi(k, PEMILIK, CV, "catat_kas_keluar", { versi: 1, jenis: "kas_keluar_lain", utang_lama: "ya", jumlah: 1, catatan: "Uji lama" }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "utang_lama" } });
    for (const jenis of ["setor_pajak", "bayar_pinjaman", "beli_aset", "setoran_modal"]) {
      expect(await aksi(k, PEMILIK, CV, "catat_kas_keluar", { versi: 1, jenis, jumlah: 1, catatan: "Uji" }, o1))
        .toMatchObject({ kode: "JENIS_KAS_TIDAK_BOLEH", rincian: { jenis } });
    }
    const lama = await aksiOk(k, KASIR, CV, "catat_kas_keluar", { versi: 1, jenis: "biaya", jumlah: 10000, catatan: "Air minum" }, o1);
    expect(lama.data.mutasi_uang).toMatchObject({ jenis: "biaya", jumlah: -10000, tempat: "laci", sesi_kas_id: SESI, utang_lama: false,
      utang_supplier_lama: false, sumber: null, pinjaman_id: null, aset_tetap_id: null, jenis_pajak: null, masa: null });
    const usl = await aksiOk(k, PEMILIK, CV, "catat_kas_keluar", { versi: 1, jenis: "kas_keluar_lain", tempat: "rekening", utang_supplier_lama: true,
      jumlah: 20000, catatan: "Tagihan lama supplier" }, o1);
    expect(usl.data.mutasi_uang).toMatchObject({ utang_supplier_lama: true, utang_lama: false });
  });
});

describe("replay: the same key answers the same and writes nothing again", () => {
  let PJ = "";
  let AS = "";
  beforeAll(async () => {
    PJ = (await pinjamanBaru(CV, { pemberi: "Ulang Uji", tanggal: "2026-08-01", saldo_awal: 1000000 })).id;
    AS = (await aksiOk(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: asetAwal({ nama: "Ulang Aset Uji" }) }, o1)).data.aset_tetap.id;
  });
  const KASUS: [string, string, () => unknown][] = [
    ["catat_uang_pemilik", PEMILIK, () => ({ versi: 1, jenis: "bayar_pinjaman", tempat: "laci", jumlah: 100000, catatan: "Ulang", pinjaman_id: PJ })],
    ["simpan_aset_tetap", PEMILIK, () => ({ versi: 1, aset_tetap: asetBeli({ nama: "Ulang Beli Uji" }),
      bayar: { tempat: "rekening", jumlah: 4000000, catatan: "Ulang" } })],
    ["lepas_aset_tetap", PEMILIK, () => ({ versi: 1, aset_tetap_id: AS, harga_jual: 500000, tempat: "laci", catatan: "Ulang" })],
    ["simpan_pinjaman", PEMILIK, () => ({ versi: 1, pinjaman: { id: null, pemberi: "Ulang Baru Uji", tanggal: TGL1 } })],
    ["simpan_saldo_awal_neraca", PEMILIK, () => ({ versi: 1, saldo_bank: 1, baris: [{ jenis: "uang_muka", nama: "Ulang", jumlah: 1 }] })],
    ["catat_kas_masuk", PEMILIK, () => ({ versi: 1, tempat: "rekening", sumber: "pembulatan", jumlah: 7, catatan: "Ulang" })],
    ["catat_kas_keluar", PEMILIK, () => ({ versi: 1, jenis: "kas_keluar_lain", utang_lama: true, jumlah: 7, catatan: "Ulang lama" })],
  ];
  it.each(KASUS)("%s", async (nama, uid, muatan) => {
    const kunci = kunciBaru();
    const m = muatan();
    const hitung = async () => Promise.all(["mutasi_uang", "aset_tetap", "pinjaman", "saldo_awal_neraca", "posisi_awal_lain", "log_audit"]
      .map((t) => hitungBaris(k, t)));
    const a = await aksiOk(k, uid, CV, nama, m, { ...o1, kunci });
    const n = await hitung();
    const b = await aksi(k, uid, CV, nama, m, { ...o1, kunci });
    expect(b).toMatchObject({ ok: true, ulangan: true, data: a.data });
    expect(await hitung()).toEqual(n);
    expect((await aksi(k, uid, CV, nama, { ...(m as object), versi: 1, catatan: "Lain" }, { ...o1, kunci })).kode).toBe("KUNCI_SUDAH_DIPAKAI");
  });
});

// [rev 3.45] review: the drawer's per-kind sums (VSesiKas) add up to uang_seharusnya again with the owner kinds in
// them, and the closing summary lists every drawer money-out. A fresh session on 7 Jan, rolled back.
describe("[rev 3.45] the owner kinds in the drawer: VSesiKas columns and the closing summary's kas_keluar", () => {
  const o3 = { waktu: "2027-01-07T03:00:00.000Z" };
  const KOLOM = ["modal_awal", "penjualan_tunai", "pelunasan", "kas_masuk", "kas_keluar", "setor_bank"];
  const vSesi = async (sesi: string) => (await bacaView(k, "VSesiKas", "sesi_kas_id = $1", [sesi]))[0]!;
  const jumlahKolom = (v: Record<string, unknown>) => KOLOM.reduce((a, c) => a + BigInt(v[c] as string), 0n);
  const uang = (m: Record<string, unknown>) =>
    aksiOk(k, PEMILIK, CV, "catat_uang_pemilik", { versi: 1, tempat: "laci", catatan: "Uji laci", ...m }, o3);
  /** Opens the 7 Jan drawer with 1,000,000 and records setor_pajak 300,000 and setoran_modal 500,000 into it. */
  const sesiDua = async () => {
    const sesi = (await aksiOk(k, PEMILIK, CV, "buka_sesi_kas", { versi: 1, modal_awal: 1000000 }, o3)).data.sesi_kas.id as string;
    await uang({ jenis: "setor_pajak", jumlah: 300000, jenis_pajak: "ppn", masa: "2026-12" });
    await uang({ jenis: "setoran_modal", jumlah: 500000 });
    return sesi;
  };
  /** The other four kinds into the same drawer: terima 400,000, bayar 150,000, beli_aset 250,000, jual_aset 100,000. */
  const empatLagi = async () => {
    const p = await pinjamanBaru(CV, { pemberi: "Laci Uji", tanggal: TGL1 }, o3);
    await uang({ jenis: "terima_pinjaman", jumlah: 400000, pinjaman_id: p.id });
    await uang({ jenis: "bayar_pinjaman", jumlah: 150000, pinjaman_id: p.id });
    const a = await aksiOk(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: asetBeli({ nama: "Kursi Uji", harga_perolehan: 250000 }),
      bayar: { tempat: "laci", jumlah: 250000, catatan: "Beli kursi" } }, o3);
    await aksiOk(k, PEMILIK, CV, "lepas_aset_tetap", { versi: 1, aset_tetap_id: a.data.aset_tetap.id, harga_jual: 100000, tempat: "laci",
      catatan: "Jual kursi" }, o3);
  };

  it("VSesiKas: modal + the columns = uang_seharusnya (1,200,000, then 1,300,000 with one of each six kinds)", async () => {
    await laluBatal(async () => {
      const sesi = await sesiDua();
      const v = await vSesi(sesi);
      expect(v).toMatchObject({ uang_seharusnya: "1200000", kas_masuk: "500000", kas_keluar: "-300000" });
      expect(jumlahKolom(v)).toBe(1200000n);
      await empatLagi();
      const w = await vSesi(sesi);
      // in 500,000 + 400,000 + 100,000; out 300,000 + 150,000 + 250,000
      expect(w).toMatchObject({ uang_seharusnya: "1300000", kas_masuk: "1000000", kas_keluar: "-700000" });
      expect(jumlahKolom(w)).toBe(1300000n);
      expect(BigInt(await laci(sesi))).toBe(1300000n);
    });
  });

  it("_ringkasan_sesi: kas_keluar lists setor_pajak, bayar_pinjaman and beli_aset; the money-in kinds are not in it", async () => {
    await laluBatal(async () => {
      const sesi = await sesiDua();
      await empatLagi();
      const r = (await k.query("SELECT _ringkasan_sesi($1) AS r", [sesi])).rows[0].r;
      const keluar = (r.kas_keluar as { jenis: string; jumlah: number }[]).map((x) => `${x.jenis} ${x.jumlah}`).sort();
      expect(keluar).toEqual(["bayar_pinjaman 150000", "beli_aset 250000", "setor_pajak 300000"]);
    });
  });
});
