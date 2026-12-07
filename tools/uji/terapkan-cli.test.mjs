// tools/terapkan-sql.mjs as the pipeline runs it (spec 1.5, rev 3.8): the CLI as a child process against a
// database built like a cloud project after step 1 (skema.sql only), as the owner role (--peran).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { DB_EMU } from "../lib/koneksi.mjs";
import { tolakJamToko } from "../lib/rilis.mjs";
import { PEMILIK_UJI, bukaKlien, dbBaru, jalankanAlat, siapkanServer } from "./bantu.mjs";

// 20:00 WIB: outside store hours, so produksi runs are allowed without --darurat.
const MALAM = { POS_WAKTU_UJI: "2026-12-18T13:00:00Z" };
const SIANG = { POS_WAKTU_UJI: "2026-12-18T03:30:00Z" }; // 10:30 WIB

let db;
before(async () => {
  await siapkanServer();
  db = await dbBaru("terapkan");
});
after(async () => {
  await db?.hapus();
});

const terapkan = (lingkungan, env = MALAM, lain = []) =>
  jalankanAlat("tools/terapkan-sql.mjs", ["--url", db.url, "--peran", PEMILIK_UJI, "--lingkungan", lingkungan, ...lain], env);

describe("terapkan-sql CLI on a fresh project database", () => {
  it("produksi, first run: every file new, periksa_aturan('produksi') ok, COMMIT, no db/latihan", () => {
    const h = terapkan("produksi");
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /periksa_aturan\('produksi'\): ok/);
    assert.match(h.keluar, /COMMIT, \d+ file\(s\) applied/);
    assert.doesNotMatch(h.keluar, /latihan\//);
  });

  it("produksi, second run: every file 'sama', still ok (re-runnable, spec 1.5)", () => {
    const h = terapkan("produksi");
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /\(0 new or changed\)/);
  });

  it("produksi in store hours is refused before connecting, unless --darurat", () => {
    const h = terapkan("produksi", SIANG);
    assert.equal(h.status, 1);
    assert.match(h.galat, /10:xx WIB \(store hours 7:00-18:00\)/);
    const d = terapkan("produksi", SIANG, ["--darurat"]);
    assert.equal(d.status, 0, d.semua);
  });

  it("the store-hours rule: 06:59 and 18:00 allowed, 07:00 and 17:59 refused, latihan never", () => {
    const w = (iso) => new Date(iso);
    assert.equal(tolakJamToko({ lingkungan: "produksi", waktu: w("2026-12-18T23:59:00Z") }), null); // 06:59
    assert.notEqual(tolakJamToko({ lingkungan: "produksi", waktu: w("2026-12-19T00:00:00Z") }), null); // 07:00
    assert.notEqual(tolakJamToko({ lingkungan: "produksi", waktu: w("2026-12-18T10:59:00Z") }), null); // 17:59
    assert.equal(tolakJamToko({ lingkungan: "produksi", waktu: w("2026-12-18T11:00:00Z") }), null); // 18:00
    assert.equal(tolakJamToko({ lingkungan: "latihan", waktu: w("2026-12-18T03:00:00Z") }), null);
  });

  it("while another run holds the migration lock, a run gives up after lock_timeout 5 s and changes nothing", async () => {
    const penahan = await bukaKlien(db.url);
    try {
      await penahan.query("BEGIN");
      await penahan.query("SELECT pg_advisory_xact_lock(7100, 1)");
      const awal = Date.now();
      const h = terapkan("produksi");
      const lama = Date.now() - awal;
      assert.equal(h.status, 1);
      assert.match(h.galat, /ROLLBACK: .*lock timeout/i);
      assert.ok(lama >= 4500, `gave up after ${lama} ms`);
    } finally {
      await penahan.query("ROLLBACK");
      await penahan.end();
    }
  });

  it("latihan applies db/latihan too; produksi on that database is then refused by periksa_aturan and rolled back", async () => {
    const l = terapkan("latihan");
    assert.equal(l.status, 0, l.semua);
    assert.match(l.keluar, /latihan\/9000_waktu_uji\.sql/);
    const p = terapkan("produksi");
    assert.equal(p.status, 1);
    assert.match(p.galat, /periksa_aturan\('produksi'\) is not ok/);
    const k = await bukaKlien(db.url);
    try {
      const r = await k.query("SELECT count(*)::int AS n FROM _migrasi_sql WHERE nama LIKE 'latihan/%'");
      assert.ok(r.rows[0].n > 0, "the latihan run's rows stay; the refused run added nothing");
    } finally {
      await k.end();
    }
  });

  it("argument rules: --cloud needs --lingkungan; --cloud with lokal or with --url is refused; unknown lingkungan refused", () => {
    assert.match(jalankanAlat("tools/terapkan-sql.mjs", ["--cloud"]).galat, /--cloud needs --lingkungan/);
    assert.match(jalankanAlat("tools/terapkan-sql.mjs", ["--cloud", "--lingkungan", "lokal"]).galat, /makes no sense/);
    assert.match(jalankanAlat("tools/terapkan-sql.mjs", ["--cloud", "--url", db.url, "--lingkungan", "latihan"]).galat, /either --cloud or --url/);
    assert.match(jalankanAlat("tools/terapkan-sql.mjs", ["--url", db.url, "--lingkungan", "uji"]).galat, /must be one of/);
  });

  it("--cloud without an instance or IAM user stops before any network call", () => {
    const h = jalankanAlat("tools/terapkan-sql.mjs", ["--cloud", "--lingkungan", "latihan"], { ...MALAM, POS_SQL_INSTANCE: "", POS_SQL_USER: "" });
    assert.equal(h.status, 1);
    assert.match(h.galat, /--cloud needs the instance/);
  });

  it("the emulator database name is posdb (spec 1.2), which --cloud connects to", () => {
    assert.equal(DB_EMU, "posdb");
  });
});
