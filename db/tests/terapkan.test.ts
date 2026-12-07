// terapkan-sql re-applies every file on every run (spec 1.5). Proven here on a fresh database built
// like production (skema.sql, then the migrations as the owner role):
//   * a second (and third) run succeeds, every file reports "sama", periksa_aturan stays ok, and the
//     catalogue (triggers, functions and their bodies and rights, indexes, default privileges, the
//     Umum row) is byte-for-byte the same as after the first run; a seed row already present is fine;
//   * emulator-reconcile / deploy survival: when something removes or changes hand-written objects
//     (a trigger, an index, the function rights a Firebase CLI deploy grants the writer), periksa_aturan
//     reports it, and the next run puts everything back to the same catalogue;
//   * an index whose definition changes under the same name is refused (IF NOT EXISTS would keep it).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { terapkanSql } from "../../tools/lib/migrasi.mjs";
import { bangunDunia } from "./dunia.ts";
import { type DbUji, PERAN_PENULIS_UJI, siapkanDbUji } from "./hitung-bantu.ts";

let db: DbUji;
beforeAll(async () => {
  db = await siapkanDbUji("terapkan");
});
afterAll(async () => {
  await db?.tutup();
});

const terapkan = (lingkungan = "lokal") => terapkanSql(db.klien, { lingkungan, cetak: () => {} });

/** Everything the migrations own, as one comparable value. */
async function potret(): Promise<unknown> {
  const r = await db.klien.query(`SELECT jsonb_build_object(
    'pemicu', (SELECT jsonb_agg(jsonb_build_array(c.relname, t.tgname, t.tgtype, t.tgenabled, encode(t.tgargs, 'escape'), p.proname)
                 ORDER BY c.relname, t.tgname)
                 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_proc p ON p.oid = t.tgfoid WHERE NOT t.tgisinternal),
    'fungsi', (SELECT jsonb_agg(jsonb_build_array(p.oid::regprocedure::text, md5(p.prosrc), p.proacl::text, p.provolatile,
                 p.prosecdef, p.proconfig::text) ORDER BY p.oid::regprocedure::text)
                 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                  -- extension functions (uuid-ossp) are not ours: 0980 leaves their rights alone
                  AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')),
    'indeks', (SELECT jsonb_agg(jsonb_build_array(indexname, indexdef) ORDER BY indexname) FROM pg_indexes WHERE schemaname = 'public'),
    'tabel',  (SELECT jsonb_agg(jsonb_build_array(table_name, column_name, data_type, is_nullable, column_default)
                 ORDER BY table_name, ordinal_position) FROM information_schema.columns WHERE table_schema = 'public'),
    'hak_tabel', (SELECT jsonb_agg(jsonb_build_array(c.relname, c.relacl::text) ORDER BY c.relname)
                 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'),
    'hak_bawaan', (SELECT jsonb_agg(d.defaclacl::text ORDER BY d.defaclacl::text) FROM pg_default_acl d),
    'umum', (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM pelanggan p WHERE p.jenis = 'umum')
  ) AS h`);
  return r.rows[0].h;
}

let awal: unknown;

describe("re-running every file", () => {
  it("the first run (in siapkanDbUji) left periksa_aturan ok and the Umum row in place", async () => {
    awal = await potret();
    const p = await db.klien.query("SELECT periksa_aturan('lokal') AS h");
    expect(p.rows[0].h).toEqual({ ok: true, hilang: [] });
    expect((awal as { umum: unknown[] }).umum).toHaveLength(1);
  });

  it("a second run: every file 'sama', kali 2, periksa ok, the same catalogue", async () => {
    const hasil = await terapkan();
    expect(hasil.periksa).toEqual({ ok: true, hilang: [] });
    expect(hasil.berkas.every((b) => b.status === "sama" && b.kali === 2)).toBe(true);
    expect(hasil.berkas.map((b) => b.nama)).toContain("migrations/0990_periksa.sql");
    expect(await potret()).toEqual(awal);
  });

  it("a third run with data in every table (the seed row present, rows the guards protect) changes nothing", async () => {
    await bangunDunia(db.klien);
    const sebelum = await db.klien.query("SELECT count(*)::int AS n FROM nota");
    const hasil = await terapkan();
    expect(hasil.periksa).toEqual({ ok: true, hilang: [] });
    expect(hasil.berkas.every((b) => b.kali === 3)).toBe(true);
    expect(await potret()).toEqual(awal);
    expect((await db.klien.query("SELECT count(*)::int AS n FROM nota")).rows[0].n).toBe(sebelum.rows[0].n);
  });

  it("lingkungan produksi applies db/migrations only and passes periksa_aturan('produksi')", async () => {
    // a production database never had db/latihan: without _jalankan_aksi_pada it passes; with it, it is refused
    await expect(terapkan("produksi")).rejects.toThrow(/lingkungan:produksi:_jalankan_aksi_pada/);
    await db.klien.query("DROP FUNCTION _jalankan_aksi_pada(timestamptz, text, text, uuid, uuid, jsonb)");
    const hasil = await terapkan("produksi");
    expect(hasil.berkas.every((b) => b.nama.startsWith("migrations/"))).toBe(true);
    expect(hasil.periksa).toEqual({ ok: true, hilang: [] });
    // lokal puts db/latihan back: the same catalogue as the first run
    expect((await terapkan("lokal")).periksa).toEqual({ ok: true, hilang: [] });
    expect(await potret()).toEqual(awal);
  });
});

describe("reconcile / deploy survival", () => {
  it("what a reconcile or a CLI deploy may undo is reported, and the next run restores the same catalogue", async () => {
    await db.klien.query(`DROP TRIGGER nota_penjaga ON nota;
      DROP TRIGGER barang_cek ON barang;
      ALTER TABLE harga DISABLE TRIGGER harga_tanpa_truncate;
      DROP INDEX mutasi_stok_barang_qty_idx;
      GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO ${PERAN_PENULIS_UJI};
      GRANT EXECUTE ON FUNCTION pesan_kode(text) TO PUBLIC`);
    const p = await db.klien.query("SELECT periksa_aturan('lokal') AS h");
    expect(p.rows[0].h.ok).toBe(false);
    expect(p.rows[0].h.hilang).toEqual(expect.arrayContaining([
      "pemicu:nota_penjaga", "pemicu:barang_cek", "pemicu:harga_tanpa_truncate", "indeks:mutasi_stok_barang_qty_idx",
      `hak:${PERAN_PENULIS_UJI}:_tolak(text,jsonb,text)`, "hak:PUBLIC:pesan_kode(text)",
    ]));
    const hasil = await terapkan();
    expect(hasil.periksa).toEqual({ ok: true, hilang: [] });
    expect(await potret()).toEqual(awal);
  });

  it("an index changed under the same name is refused: the run rolls back and names it", async () => {
    await db.klien.query("DROP INDEX nota_toko_tanggal_idx; CREATE INDEX nota_toko_tanggal_idx ON nota (tanggal)");
    await expect(terapkan()).rejects.toThrow(/indeks_beda:nota_toko_tanggal_idx/);
    // the rollback left the database as it was before that run
    const r = await db.klien.query("SELECT indexdef FROM pg_indexes WHERE indexname = 'nota_toko_tanggal_idx'");
    expect(r.rows[0].indexdef).toBe("CREATE INDEX nota_toko_tanggal_idx ON public.nota USING btree (tanggal)");
    await db.klien.query("DROP INDEX nota_toko_tanggal_idx");
    const hasil = await terapkan();
    expect(hasil.periksa).toEqual({ ok: true, hilang: [] });
    expect(await potret()).toEqual(awal);
  });
});
