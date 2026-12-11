// [rev 3.38] (owner, 11 Dec 2026, decision 310) A drawer session left open from an earlier day is closed
// automatically by the next buka_sesi_kas of its store, recorded as NOT counted (tutup_otomatis true, uang_dihitung
// and selisih NULL, never 0). Checked here: every column of the closed row, uang_seharusnya equal to what a manual
// close computes (one shared formula, _uang_seharusnya_sesi), the audit row, no print request, the answer's
// sesi_ditutup_otomatis, a same-day open session still SESI_SUDAH_DIBUKA, cash on the stale session still
// SESI_KAS_HARI_LALU, replay, the other store untouched, a late manual close still working, and the readers
// (VSesiKas, _ringkasan_sesi, a ringkasan_kas reprint) with a not-counted session. The race of two openings
// after a stale day is in samaan.test.ts. Every name and figure is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, SENIOR, SJ, TOKO2, aksi, aksiOk, hitungBaris, isiUji, kunciBaru } from "./isi-uji.ts";
import { isiStok, simpanNota } from "./jual-bantu.ts";
import { bacaView } from "./saldo-bantu.ts";

let db: DbUji;
let k: pg.Client;
// WIB days in February 2027 (both stores sell by then): 10:00 and 16:00 WIB of the 3rd, 09:00 of the 4th, 09:00 of the 5th
const H1 = "2027-02-03T03:00:00.000Z";
const H1_SORE = "2027-02-03T09:00:00.000Z";
const H2 = "2027-02-04T02:00:00.000Z";
const H2_SIANG = "2027-02-04T05:00:00.000Z";
const H3 = "2027-02-05T02:00:00.000Z";
let S1 = ""; // the CV's session of the 3rd, left open
let T1 = ""; // store 2's session of the 3rd, left open
let S2 = ""; // the CV's session of the 4th
let SEHARUSNYA = 0;

const sesi = async (id: string) => (await k.query(`SELECT toko_terbuka, ditutup_oleh, ditutup_pada, uang_seharusnya::int,
  uang_dihitung::int, selisih::int, catatan_tutup, tutup_otomatis, tanggal::text FROM sesi_kas WHERE id = $1`, [id])).rows[0];
const auditTutup = (id: string) => k.query(`SELECT aksi, uid, sebelum, sesudah, waktu FROM log_audit
  WHERE tabel = 'sesi_kas' AND rekaman_id = $1 AND sebelum IS NOT NULL ORDER BY waktu`, [id]);

beforeAll(async () => {
  db = await isiUji("kas_otomatis");
  k = db.klien;
  await isiStok(k, CV, BRG.trip, "50", 80000);
});
afterAll(async () => {
  await db?.tutup();
});

describe("buka_sesi_kas closes a session of an earlier day automatically, not counted", () => {
  it("the day before: a sale, kas masuk, kas keluar and a deposit on the CV's drawer; store 2's drawer also left open", async () => {
    S1 = (await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 1000000 }, { waktu: H1 })).data.sesi_kas.id;
    T1 = (await aksiOk(k, PEMILIK, TOKO2, "buka_sesi_kas", { versi: 1, modal_awal: 400000 }, { waktu: H1 })).data.sesi_kas.id;
    const n = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "2" }] }, { waktu: H1 });
    expect(n.ok, JSON.stringify(n)).toBe(true);
    expect(n.data.nota.total).toBe(240000);
    await aksiOk(k, KASIR, CV, "catat_kas_masuk", { versi: 1, jenis: "kas_masuk_lain", jumlah: 50000, catatan: "Titipan uji" }, { waktu: H1 });
    await aksiOk(k, KASIR, CV, "catat_kas_keluar", { versi: 1, jenis: "biaya", jumlah: 200000, catatan: "Bensin uji" }, { waktu: H1 });
    await aksiOk(k, KASIR, CV, "setor_bank", { versi: 1, jumlah: 300000, referensi: "SETOR-OTO-1" }, { waktu: H1 });
    // Worked by hand: modal 1,000,000 + cash sale 2 x 120,000 = 240,000 + kas masuk 50,000 - kas keluar 200,000
    // - setor_bank 300,000 = 790,000 expected in the drawer.
    SEHARUSNYA = 1000000 + 240000 + 50000 - 200000 - 300000;
    expect(SEHARUSNYA).toBe(790000);
    // What a manual close would compute that evening (rolled back): the same 790,000
    await k.query("BEGIN");
    try {
      const t = await aksiOk(k, KASIR, CV, "tutup_sesi_kas", { versi: 1, sesi_kas_id: S1, uang_dihitung: 0 }, { waktu: H1_SORE });
      expect(t.data.sesi_kas).toMatchObject({ uang_seharusnya: SEHARUSNYA, uang_dihitung: 0, selisih: -SEHARUSNYA, tutup_otomatis: false });
    } finally {
      await k.query("ROLLBACK");
    }
    expect((await sesi(S1)).toko_terbuka).toBe(CV);
  });

  it("cash on the stale session the next day is still SESI_KAS_HARI_LALU (nothing changes there)", async () => {
    expect(await aksi(k, KASIR, CV, "catat_kas_masuk", { versi: 1, jumlah: 1, catatan: "Uji" }, { waktu: H2 }))
      .toMatchObject({ kode: "SESI_KAS_HARI_LALU", rincian: { tanggal: "2027-02-03", sesi_kas_id: S1 } });
  });

  it("the next day's opening closes it (every column as decided), opens today's and says so; replay closes nothing twice", async () => {
    const sesiSebelum = await hitungBaris(k, "sesi_kas");
    const cetakSebelum = await hitungBaris(k, "antrian_cetak");
    const kunci = kunciBaru();
    const j = await aksiOk(k, SENIOR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 500000 }, { waktu: H2, kunci });
    S2 = j.data.sesi_kas.id;
    expect(j.data.sesi_kas).toMatchObject({ toko_id: CV, tanggal: "2027-02-04", modal_awal: 500000, dibuka_oleh: SENIOR });
    expect(j.data.sesi_ditutup_otomatis).toEqual({ id: S1, tanggal: "2027-02-03" });
    const s = await sesi(S1);
    expect({ ...s, ditutup_pada: s.ditutup_pada.toISOString() }).toEqual({ toko_terbuka: null, ditutup_oleh: SENIOR, ditutup_pada: H2,
      uang_seharusnya: 790000, uang_dihitung: null, selisih: null, catatan_tutup: null, tutup_otomatis: true, tanggal: "2027-02-03" });
    expect(await sesi(S2)).toMatchObject({ toko_terbuka: CV, ditutup_pada: null, tutup_otomatis: false, tanggal: "2027-02-04" });
    expect(await hitungBaris(k, "sesi_kas")).toBe(sesiSebelum + 1);
    // no print request for the automatic close
    expect(await hitungBaris(k, "antrian_cetak")).toBe(cetakSebelum);
    // its own audit row, told apart by sesudah.tutup_otomatis
    const a = await auditTutup(S1);
    expect(a.rows).toHaveLength(1);
    expect(a.rows[0]).toMatchObject({ aksi: "buka_sesi_kas", uid: SENIOR, sebelum: { ditutup_pada: null },
      sesudah: { tutup_otomatis: true, tanggal: "2027-02-03", uang_seharusnya: 790000, uang_dihitung: null, selisih: null } });
    // replay: the first answer again, nothing written
    const ulang = await aksi(k, SENIOR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 500000 }, { waktu: H2, kunci });
    expect(ulang).toEqual({ ...j, ulangan: true });
    expect(await hitungBaris(k, "sesi_kas")).toBe(sesiSebelum + 1);
    expect((await auditTutup(S1)).rows).toHaveLength(1);
    // the auto-closed session cannot be closed again by hand
    expect((await aksi(k, KASIR, CV, "tutup_sesi_kas", { versi: 1, sesi_kas_id: S1, uang_dihitung: 790000 }, { waktu: H2 })).kode)
      .toBe("SESI_SUDAH_DITUTUP");
  });

  it("store 2's stale session is not touched by the CV's opening", async () => {
    expect(await sesi(T1)).toMatchObject({ toko_terbuka: TOKO2, ditutup_pada: null, uang_seharusnya: null, tutup_otomatis: false });
  });

  it("an open session of the same date is still SESI_SUDAH_DIBUKA, and closes nothing", async () => {
    const j = await aksi(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 500000 }, { waktu: H2_SIANG });
    expect(j).toMatchObject({ kode: "SESI_SUDAH_DIBUKA", rincian: { sesi_kas_id: S2, tanggal: "2027-02-04", dibuka_oleh: SENIOR } });
    expect(await sesi(S2)).toMatchObject({ toko_terbuka: CV, ditutup_pada: null });
    // and today's drawer takes cash
    await aksiOk(k, KASIR, CV, "catat_kas_masuk", { versi: 1, jenis: "kas_masuk_lain", jumlah: 10000, catatan: "Uji hari ini" }, { waktu: H2_SIANG });
  });

  it("a late manual close of a stale session still works (counted), then the opening is a plain one", async () => {
    const t = await aksiOk(k, PEMILIK, TOKO2, "tutup_sesi_kas", { versi: 1, sesi_kas_id: T1, uang_dihitung: 399000, catatan: "Hitung telat" },
      { waktu: H2 });
    expect(t.data.sesi_kas).toMatchObject({ uang_seharusnya: 400000, uang_dihitung: 399000, selisih: -1000, tutup_otomatis: false });
    const j = await aksiOk(k, PEMILIK, TOKO2, "buka_sesi_kas", { versi: 1, modal_awal: 400000 }, { waktu: H2 });
    expect(j.data).not.toHaveProperty("sesi_ditutup_otomatis");
    expect(await sesi(T1)).toMatchObject({ uang_dihitung: 399000, selisih: -1000, tutup_otomatis: false });
  });

  it("a manually closed session is never auto-closed: the next day's opening closes only the open one", async () => {
    const j = await aksiOk(k, PEMILIK, TOKO2, "buka_sesi_kas", { versi: 1, modal_awal: 400000 }, { waktu: H3 });
    expect(j.data.sesi_ditutup_otomatis.id).not.toBe(T1);
    expect(await sesi(T1)).toMatchObject({ uang_dihitung: 399000, selisih: -1000, catatan_tutup: "Hitung telat", tutup_otomatis: false });
    expect((await auditTutup(T1)).rows).toHaveLength(1); // the manual close only
    expect(await sesi(j.data.sesi_ditutup_otomatis.id)).toMatchObject({ uang_seharusnya: 400000, uang_dihitung: null, selisih: null,
      tutup_otomatis: true });
  });
});

describe("the readers with a not-counted session", () => {
  it("VSesiKas: closed, uang_seharusnya as stored, uang_dihitung and selisih NULL (not 0), tutup_otomatis true", async () => {
    const r = await bacaView(k, "VSesiKas", "sesi_kas_id = $1", [S1]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ terbuka: false, uang_seharusnya: "790000", penjualan_tunai: "240000", kas_masuk: "50000",
      kas_keluar: "-200000", setor_bank: "-300000", uang_dihitung: null, selisih: null, catatan_tutup: null, tutup_otomatis: true });
    const lain = await bacaView(k, "VSesiKas", "sesi_kas_id = $1", [T1]);
    expect(lain[0]).toMatchObject({ uang_dihitung: "399000", selisih: "-1000", tutup_otomatis: false });
  });

  it("the closing summary of the session and a ringkasan_kas print request work for it", async () => {
    const r = (await k.query("SELECT _ringkasan_sesi($1) AS r", [S1])).rows[0].r;
    expect(r.per_jenis).toEqual({ penjualan: 240000, kas_masuk_lain: 50000, biaya: -200000, setor_bank: -300000 });
    expect(r.jumlah_nota).toBe(1);
    const c = await aksiOk(k, KASIR, CV, "minta_cetak", { versi: 1, jenis_dokumen: "ringkasan_kas", sesi_kas_id: S1 }, { waktu: H2_SIANG });
    expect(c.ok).toBe(true);
  });
});
