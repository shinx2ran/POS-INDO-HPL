// Time (spec section 9), the part milestone 1b can prove; all through _jalankan_aksi_pada. The nota-number
// rows of the 9 table need simpan_nota (cashier core): here the same boundaries are proven on
// buka_sesi_kas's business date, on the number helper _nomor_nota_berikut (keyed by the WIB date) and on
// the tax setting in force.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dalamCoba } from "./dunia.ts";
import type { DbUji } from "./hitung-bantu.ts";
import { CV, KASIR, PEMILIK, TOKO2, aksi, aksiOk, isiUji } from "./isi-uji.ts";

let db: DbUji;
let k: pg.Client;
beforeAll(async () => {
  db = await isiUji("waktu");
  k = db.klien;
  await aksiOk(k, PEMILIK, CV, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2027-01-01", pkp: true, catatan: "tahun baru" },
    { waktu: "2026-12-20T03:00:00Z" });
});
afterAll(async () => {
  await db?.tutup();
});

async function tutupSesi() {
  await dalamCommit(async () => {
    await k.query(`UPDATE sesi_kas SET toko_terbuka = NULL, ditutup_oleh = $1, ditutup_pada = dibuka_pada + interval '1 minute',
      uang_seharusnya = modal_awal, uang_dihitung = modal_awal, selisih = 0 WHERE toko_terbuka IS NOT NULL`, [PEMILIK]);
  });
}
async function dalamCommit(fn: () => Promise<void>) {
  await k.query("BEGIN");
  await k.query("SELECT set_config('pos.rutin', 'uji', true)");
  await fn();
  await k.query("COMMIT");
}

describe.each([
  ["2026-12-31T16:30:00.000Z", "2026-12-31", "CV-261231-001"],
  ["2026-12-31T17:30:00.000Z", "2027-01-01", "CV-270101-001"],
  ["2027-01-31T16:30:00.000Z", "2027-01-31", "CV-270131-001"],
  ["2027-01-31T17:30:00.000Z", "2027-02-01", "CV-270201-001"],
  ["2027-02-28T16:30:00.000Z", "2027-02-28", "CV-270228-001"],
  ["2027-02-28T17:30:00.000Z", "2027-03-01", "CV-270301-001"],
  ["2028-02-29T16:59:59.000Z", "2028-02-29", "CV-280229-001"],
  ["2028-02-29T17:00:00.000Z", "2028-03-01", "CV-280301-001"],
])("at %s", (waktu, tanggal, nomor) => {
  it(`the business date is the WIB date ${tanggal}; the stored instant is the given one`, async () => {
    const j = await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000, tanggal: "1999-01-01", waktu: "1999-01-01T00:00:00Z" },
      { waktu });
    expect(j.data.sesi_kas).toMatchObject({ tanggal, dibuka_pada: waktu });
    const p = await k.query("SELECT dibuat_pada FROM permintaan_aksi WHERE kunci = $1", [j.kunci]);
    expect(p.rows[0].dibuat_pada.toISOString()).toBe(waktu);
    await tutupSesi();
  });
  it(`the number counter is keyed by the WIB date: ${nomor}`, async () => {
    const n = await dalamCoba(k, async () => {
      const r = await k.query("SELECT _nomor_nota_berikut($1, tanggal_wib($2::timestamptz), 'CV', $2::timestamptz) AS h", [CV, waktu]);
      const c = await k.query("SELECT tanggal::text FROM penghitung_nota WHERE toko_id = $1", [CV]);
      return { h: r.rows[0].h, c: c.rows.map((x) => x.tanggal) };
    });
    expect(n.h).toEqual({ nomor, nomor_urut: 1 });
    expect(n.c).toEqual([tanggal]);
  });
});

describe("tax settings follow the WIB date", () => {
  it("31 Dec 23:30 WIB uses the 2026-12-01 row; 1 Jan 00:30 WIB the 2027-01-01 row", async () => {
    const r = await k.query(`SELECT (_pengaturan_pajak_berlaku($1, tanggal_wib('2026-12-31T16:30:00Z'))).berlaku_mulai::text AS a,
      (_pengaturan_pajak_berlaku($1, tanggal_wib('2026-12-31T17:30:00Z'))).catatan AS b`, [CV]);
    expect(r.rows[0]).toEqual({ a: "2026-12-01", b: "tahun baru" });
  });
  it("TOKO2 has no setting before 2027-02-01 and pkp false from it", async () => {
    const r = await k.query(`SELECT (_pengaturan_pajak_berlaku($1, '2027-01-31')).id AS a, (_pengaturan_pajak_berlaku($1, '2027-02-01')).pkp AS b`, [TOKO2]);
    expect(r.rows[0]).toEqual({ a: null, b: false });
  });
  it("TANGGAL_BERLAKU_LAMPAU is judged on the WIB date: at 1 Jan 00:30 WIB a row from 31 Dec is refused", async () => {
    const j = await aksi(k, PEMILIK, TOKO2, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2026-12-31", pkp: false },
      { waktu: "2026-12-31T17:30:00.000Z" });
    expect(j.kode).toBe("TANGGAL_BERLAKU_LAMPAU");
  });
});

describe("no production path lets a device set the time", () => {
  it("the public entries and jalankan_aksi take no time argument", async () => {
    const r = await k.query(`SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS a FROM pg_proc p
      WHERE p.pronamespace = 'public'::regnamespace AND (p.proname IN ('jalankan_aksi', 'jalankan_aksi_server', 'jalankan_aksi_pipa')
        OR p.oid IN (SELECT ('public.' || m.aksi)::regproc FROM _matriks_aksi() m WHERE to_regproc('public.' || m.aksi) IS NOT NULL))`);
    expect(r.rows.length).toBeGreaterThan(10);
    for (const x of r.rows) expect([x.proname, x.a]).not.toEqual([x.proname, expect.stringContaining("timestamp")]);
  });
  it("the session TimeZone does not move the business date", async () => {
    await k.query("SET TimeZone = 'America/Los_Angeles'");
    try {
      const j = await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, { waktu: "2027-01-10T17:30:00.000Z" });
      expect(j.data.sesi_kas).toMatchObject({ tanggal: "2027-01-11", dibuka_pada: "2027-01-10T17:30:00.000Z" });
    } finally {
      await k.query("RESET TimeZone");
      await tutupSesi();
    }
  });
});
