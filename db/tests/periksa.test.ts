// periksa_aturan (spec 2.5, 0990_periksa.sql) and tools/periksa.mjs, plus the function rights it checks
// (4.1 "Privileges", 0980_hak.sql): PUBLIC executes nothing, the writer exactly its allowlist.
import { spawnSync } from "node:child_process";
import path from "node:path";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AKAR } from "../../tools/lib/koneksi.mjs";
import { terapkanSql } from "../../tools/lib/migrasi.mjs";
import { dalamCoba, galat } from "./dunia.ts";
import { type DbUji, PERAN_PENULIS_UJI, siapkanDbUji } from "./hitung-bantu.ts";

const IZIN_PENULIS = [
  "jalankan_aksi", "jalankan_aksi_server", "tanggal_wib", "bagi_bulat", "_saldo_tempo", "_iso", "_sisa_utang",
  "_sisa_terbuka", "_stok_pada", "_biaya_terakhir", "_baris_hitung_berlaku", "_nilai_fifo_pratinjau", "_status_opname",
  "_kredit_ppn_efektif", "_selisih_faktur", "_saldo_kas", "_diterima_po_baris", "_status_po", "_status_slip", "_saldo_komisi",
  "_komisi_dibayar_nota",
];

let db: DbUji;
let penulis: pg.Client;
beforeAll(async () => {
  db = await siapkanDbUji("periksa");
  penulis = await db.bukaSebagai(PERAN_PENULIS_UJI);
});
afterAll(async () => {
  await db?.tutup();
});

async function periksa(lingkungan = "lokal"): Promise<{ ok: boolean; hilang: string[] }> {
  return (await db.klien.query("SELECT periksa_aturan($1) AS h", [lingkungan])).rows[0].h;
}
/** periksa_aturan after `sql`, rolled back. */
async function setelah(sql: string, lingkungan = "lokal") {
  return dalamCoba(db.klien, async () => {
    await db.klien.query(sql);
    return periksa(lingkungan);
  }, { rutin: false });
}

describe("periksa_aturan", () => {
  it.each(["lokal", "latihan"])("is ok after apply (%s)", async (l) => {
    expect(await periksa(l)).toEqual({ ok: true, hilang: [] });
  });
  it("is ok on produksi once db/latihan's _jalankan_aksi_pada is gone (a production database never has it)", async () => {
    expect(await setelah("DROP FUNCTION _jalankan_aksi_pada(timestamptz, text, text, uuid, uuid, jsonb)", "produksi"))
      .toEqual({ ok: true, hilang: [] });
  });
  it("refuses an unknown environment", async () => {
    expect(await periksa("uji")).toEqual({ ok: false, hilang: ["lingkungan:uji"] });
  });
  it("dropping one trigger and one index gives ok false with both names (10.2)", async () => {
    expect(await setelah("DROP TRIGGER toko_cek ON toko; DROP INDEX nota_toko_tanggal_idx"))
      .toEqual({ ok: false, hilang: ["pemicu:toko_cek", "indeks:nota_toko_tanggal_idx"] });
  });
  it.each([
    ["a disabled guard", "ALTER TABLE nota DISABLE TRIGGER nota_penjaga", ["pemicu:nota_penjaga"]],
    ["a guard with another column list", `DROP TRIGGER barang_penjaga ON barang;
      CREATE TRIGGER barang_penjaga BEFORE INSERT OR UPDATE OR DELETE ON barang FOR EACH ROW EXECUTE FUNCTION _penjaga('ubah', 'nama')`,
      ["pemicu:barang_penjaga"]],
    ["a guard that misses DELETE", `DROP TRIGGER harga_penjaga ON harga;
      CREATE TRIGGER harga_penjaga BEFORE INSERT OR UPDATE ON harga FOR EACH ROW EXECUTE FUNCTION _penjaga('tambah', '')`,
      ["pemicu:harga_penjaga"]],
    ["a guard that never fires (WHEN false)", `DROP TRIGGER nota_penjaga ON nota;
      CREATE TRIGGER nota_penjaga BEFORE INSERT OR UPDATE OR DELETE ON nota FOR EACH ROW WHEN (false)
      EXECUTE FUNCTION _penjaga('ubah', 'status')`, ["pemicu:nota_penjaga"]],
    ["a guard narrowed to UPDATE OF one column", `DROP TRIGGER toko_penjaga ON toko;
      CREATE TRIGGER toko_penjaga BEFORE INSERT OR DELETE OR UPDATE OF nama ON toko FOR EACH ROW
      EXECUTE FUNCTION _penjaga('ubah', 'x')`, ["pemicu:toko_penjaga"]],
    ["a row rule made AFTER", `DROP TRIGGER harga_cek ON harga;
      CREATE TRIGGER harga_cek AFTER INSERT OR UPDATE ON harga FOR EACH ROW EXECUTE FUNCTION _cek_harga()`, ["pemicu:harga_cek"]],
    ["an extra trigger that could rewrite rows", `CREATE FUNCTION _uji_ubah() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RETURN NEW; END';
      CREATE TRIGGER a_ubah BEFORE INSERT ON nota FOR EACH ROW EXECUTE FUNCTION _uji_ubah()`, ["pemicu_lain:nota.a_ubah"]],
    ["a guard function emptied", `CREATE OR REPLACE FUNCTION _penjaga() RETURNS trigger LANGUAGE plpgsql
      SET search_path = public, pg_temp AS 'BEGIN RETURN COALESCE(NEW, OLD); END'`, ["fungsi_beda:_penjaga()"]],
    ["the TRUNCATE guard emptied and its search_path dropped", `CREATE OR REPLACE FUNCTION _tanpa_truncate() RETURNS trigger
      LANGUAGE plpgsql AS 'BEGIN RETURN NULL; END'; ALTER FUNCTION _tanpa_truncate() RESET search_path`,
      ["fungsi_beda:_tanpa_truncate()", "fungsi_search_path:_tanpa_truncate()"]],
    ["a row rule emptied, without its search_path", `CREATE OR REPLACE FUNCTION _cek_harga() RETURNS trigger LANGUAGE plpgsql
      AS 'BEGIN RETURN NEW; END'; ALTER FUNCTION _cek_harga() RESET search_path`,
      ["fungsi_beda:_cek_harga()", "fungsi_search_path:_cek_harga()"]],
    ["a missing TRUNCATE guard", "DROP TRIGGER log_audit_tanpa_truncate ON log_audit", ["pemicu:log_audit_tanpa_truncate"]],
    ["a missing table", "DROP TABLE rahasia_pengguna", ["tabel:rahasia_pengguna"]],
    ["a missing row-rule function (and so its trigger)", "DROP FUNCTION _cek_supplier() CASCADE",
      ["pemicu:supplier_cek", "fungsi:_cek_supplier()"]],
    ["a missing helper", "DROP FUNCTION _iso(timestamptz)", ["fungsi:_iso(timestamp with time zone)"]],
    ["a missing unique index", "DROP INDEX toko_kode_uidx", ["indeks:toko_kode_uidx"]],
    ["a unique index made non-unique", "DROP INDEX supplier_nama_kunci_uidx; CREATE INDEX supplier_nama_kunci_uidx ON supplier (nama_kunci)",
      ["indeks:supplier_nama_kunci_uidx"]],
    ["a 2.4 index with another definition", "DROP INDEX log_audit_toko_waktu_idx; CREATE INDEX log_audit_toko_waktu_idx ON log_audit (waktu)",
      ["indeks_beda:log_audit_toko_waktu_idx"]],
    ["no Umum row", `ALTER TABLE pelanggan DISABLE TRIGGER USER; DELETE FROM pelanggan WHERE jenis = 'umum';
      ALTER TABLE pelanggan ENABLE TRIGGER USER`, ["baris:pelanggan_umum"]],
    // the writer inherits what PUBLIC has, so both are named
    ["a function executable by PUBLIC", "GRANT EXECUTE ON FUNCTION hitung_nota(jsonb) TO PUBLIC",
      ["hak:PUBLIC:hitung_nota(jsonb)", `hak:${PERAN_PENULIS_UJI}:hitung_nota(jsonb)`, "hak:pos_peran_fungsi:hitung_nota(jsonb)"]],
    ["the writer granted a function beyond the allowlist", `GRANT EXECUTE ON FUNCTION _penjaga() TO ${PERAN_PENULIS_UJI}`,
      [`hak:${PERAN_PENULIS_UJI}:_penjaga()`]],
    ["the writer missing an allowlisted function", `REVOKE EXECUTE ON FUNCTION bagi_bulat(numeric, numeric) FROM ${PERAN_PENULIS_UJI}`,
      [`hak_kurang:${PERAN_PENULIS_UJI}:bagi_bulat(numeric,numeric)`]],
  ])("reports %s", async (_n, sql, hilang) => {
    expect(await setelah(sql)).toEqual({ ok: false, hilang });
  });
  it("with produksi, the time-shifted entry _jalankan_aksi_pada must be absent; with lokal / latihan present", async () => {
    expect(await periksa("produksi")).toEqual({ ok: false, hilang: ["lingkungan:produksi:_jalankan_aksi_pada"] });
    const hapus = "DROP FUNCTION _jalankan_aksi_pada(timestamptz, text, text, uuid, uuid, jsonb)";
    expect(await setelah(hapus, "lokal")).toEqual({ ok: false, hilang: ["lingkungan:lokal:_jalankan_aksi_pada"] });
    expect(await setelah(hapus, "latihan")).toEqual({ ok: false, hilang: ["lingkungan:latihan:_jalankan_aksi_pada"] });
    // any overload counts on produksi
    const buat = `${hapus}; CREATE FUNCTION _jalankan_aksi_pada(p_waktu timestamptz) RETURNS jsonb LANGUAGE sql AS 'SELECT NULL::jsonb'`;
    expect(await setelah(buat, "produksi")).toEqual({ ok: false, hilang: ["lingkungan:produksi:_jalankan_aksi_pada"] });
  });
  it("its owner-only right is checked: a grant to the writer is reported", async () => {
    expect(await setelah(`GRANT EXECUTE ON FUNCTION _jalankan_aksi_pada(timestamptz, text, text, uuid, uuid, jsonb) TO ${PERAN_PENULIS_UJI}`))
      .toEqual({ ok: false, hilang: [`hak:${PERAN_PENULIS_UJI}:_jalankan_aksi_pada(timestamp with time zone,text,text,uuid,uuid,jsonb)`] });
  });
  it("the route B trigger is known: dropped or changed, it is reported", async () => {
    expect(await setelah("DROP TRIGGER permintaan_aksi_a_proses ON permintaan_aksi"))
      .toEqual({ ok: false, hilang: ["pemicu:permintaan_aksi_a_proses"] });
    expect(await setelah("ALTER TABLE permintaan_aksi DISABLE TRIGGER permintaan_aksi_a_proses"))
      .toEqual({ ok: false, hilang: ["pemicu:permintaan_aksi_a_proses"] });
  });
});

describe("function rights (0980_hak.sql)", () => {
  it("no function of ours is executable by PUBLIC; the writer executes exactly the allowlist", async () => {
    const r = await db.klien.query(`SELECT p.proname, p.oid::regprocedure::text AS sig,
        has_function_privilege('public', p.oid, 'EXECUTE') AS umum, has_function_privilege($1, p.oid, 'EXECUTE') AS penulis
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')`,
    [PERAN_PENULIS_UJI]);
    expect(r.rows.length).toBeGreaterThan(60);
    expect(r.rows.filter((x) => x.umum).map((x) => x.sig)).toEqual([]);
    expect(r.rows.filter((x) => x.penulis).map((x) => x.sig).sort())
      .toEqual(r.rows.filter((x) => IZIN_PENULIS.includes(x.proname)).map((x) => x.sig).sort());
    expect(r.rows.filter((x) => x.penulis).map((x) => x.proname).sort()).toEqual(
      ["_baris_hitung_berlaku", "_biaya_terakhir", "_diterima_po_baris", "_iso", "_komisi_dibayar_nota", "_kredit_ppn_efektif", "_nilai_fifo_pratinjau", "_saldo_kas", "_saldo_komisi",
        "_saldo_tempo", "_selisih_faktur", "_sisa_terbuka", "_sisa_utang", "_status_opname", "_status_po", "_status_slip", "_stok_pada", "bagi_bulat", "jalankan_aksi",
        "jalankan_aksi_server", "tanggal_wib"]);
  });
  it("extension functions keep their rights: the writer can still insert a row whose id defaults to uuid_generate_v4()", async () => {
    const r = await penulis.query("SELECT has_function_privilege('uuid_generate_v4()', 'EXECUTE') AS h");
    expect(r.rows[0].h).toBe(true);
  });
  it.each([
    ["pesan_kode", "SELECT pesan_kode('OK')"],
    ["_tolak", "SELECT _tolak('X', NULL, NULL)"],
    ["hitung_nota", "SELECT hitung_nota('{}'::jsonb)"],
    ["_kode_dari_sqlstate", "SELECT _kode_dari_sqlstate('PT422')"],
    ["_nama_kunci", "SELECT _nama_kunci('a')"],
    ["periksa_aturan", "SELECT periksa_aturan('lokal')"],
    ["_daftar_penjaga", "SELECT * FROM _daftar_penjaga()"],
  ])("the writer may not execute %s (42501)", async (_n, sql) => {
    expect(await galat(() => penulis.query(sql))).toMatch(/^42501:permission denied for function/);
  });
  it.each([
    ["bagi_bulat", "SELECT bagi_bulat(5, 2) AS h", "3"],
    ["tanggal_wib", "SELECT tanggal_wib('2027-01-05T17:30:00Z')::text AS h", "2027-01-06"],
    ["_iso", "SELECT _iso('2027-01-05T03:00:00Z') AS h", "2027-01-05T03:00:00.000Z"],
  ])("the writer executes the allowlisted %s", async (_n, sql, nilai) => {
    expect((await penulis.query(sql)).rows[0].h).toBe(nilai);
  });
});

describe("tools/periksa.mjs", () => {
  const jalankanAlat = () => spawnSync(process.execPath, [path.join(AKAR, "tools", "periksa.mjs"), "--url", db.url], { encoding: "utf8" });
  it("prints the JSON and exits 0 when ok, 1 with the missing names when not; terapkan-sql repairs it", async () => {
    const ok = jalankanAlat();
    expect(ok.status).toBe(0);
    expect(JSON.parse(ok.stdout)).toEqual({ ok: true, hilang: [] });

    await db.klien.query("DROP TRIGGER pengguna_penjaga ON pengguna");
    const rusak = jalankanAlat();
    expect(rusak.status).toBe(1);
    expect(JSON.parse(rusak.stdout)).toEqual({ ok: false, hilang: ["pemicu:pengguna_penjaga"] });

    await terapkanSql(db.klien, { lingkungan: "lokal", cetak: () => {} });
    expect(jalankanAlat().status).toBe(0);
  });
});
