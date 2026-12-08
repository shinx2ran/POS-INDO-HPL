// tools/beban.mjs (load check): isi is deterministic, ukur finds the views from schema.gql, the budget marks a slow result FAIL.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { AKAR, hapusDatabase, urlDb } from "../lib/koneksi.mjs";
import { acak, jalankanSkrip, kodeKeluar, kueriLayar, nilaiAnggaran, temukanView } from "../beban.mjs";
import { siapkanServer } from "./bantu.mjs";

const SKEMA = fs.readFileSync(path.join(AKAR, "dataconnect", "schema", "schema.gql"), "utf8");
const DB1 = `uji_alat_beban1_${process.pid}`;
const DB2 = `uji_alat_beban2_${process.pid}`;

describe("beban.mjs", () => {
  before(siapkanServer);
  after(async () => {
    for (const db of [DB1, DB2]) await hapusDatabase(urlDb("postgres"), db);
  });

  it("the seeded PRNG repeats and differs by seed", () => {
    const a = acak(7), b = acak(7), c = acak(8);
    const x = [a(), a(), a()];
    assert.deepEqual(x, [b(), b(), b()]);
    assert.notDeepEqual(x, [c(), c(), c()]);
    assert.ok(x.every((v) => v >= 0 && v < 1));
    assert.ok(!fs.readFileSync(path.join(AKAR, "tools", "beban.mjs"), "utf8").includes("Math" + ".random"));
  });

  it("isi --hari 2 --skala 0.01 works and is deterministic", () => {
    const jalan = (db) => {
      const r = jalankanSkrip(["isi", "--hari", "2", "--skala", "0.01", "--db", db, "--json"]);
      assert.equal(r.status, 0, r.stderr + r.stdout);
      return JSON.parse(r.stdout.trim().split("\n").pop());
    };
    const a = jalan(DB1), b = jalan(DB2);
    assert.ok(a.sidik_jari.nota >= 2 && a.sidik_jari.pembelian >= 2 && a.sidik_jari.mutasi_stok > 0, JSON.stringify(a));
    assert.deepEqual(a.ditolak, { nota: 0, pembelian: 0 });
    assert.deepEqual(a.sidik_jari, b.sidik_jari);
  });

  it("ukur finds the report views in schema.gql and times each", () => {
    const nama = temukanView(SKEMA).map((v) => v.nama);
    for (const harap of ["VTagihanTerbuka", "VUtangSupplier", "VSaldoSupplier", "VLaporanStok", "VStokAkhirBulan"]) {
      assert.ok(nama.includes(harap), `${harap} not found in ${nama}`);
    }
    assert.ok(!nama.includes("VKatalog"));
    // a view added later is found by its prefix
    const baru = temukanView(`type VLaporanBaru @view(sql: """
  SELECT 1 AS toko_id, now()::date AS tanggal
""") {
  tokoId: UUID  tanggal: Date
}
`);
    assert.equal(baru.length, 1);
    assert.match(kueriLayar(baru[0], "t1", "2027-01-01", "2027-01-30"), /toko_id = 't1' AND tanggal >= '2027-01-01'::date .* LIMIT 200$/);

    const r = jalankanSkrip(["ukur", "--db", DB1, "--json"]);
    assert.equal(r.status, 0, r.stderr + r.stdout);
    const j = JSON.parse(r.stdout);
    assert.deepEqual(j.hasil.map((x) => x.view), nama);
    for (const x of j.hasil) {
      assert.equal(x.status, "PASS", JSON.stringify(x));
      // a view the small seed leaves empty (e.g. VLaporanOngkir: no freight bills) may read no buffer at all
      assert.ok(x.ms >= 0 && Number.isInteger(x.buffer) && x.buffer >= 0 && (x.baris === 0 || x.buffer > 0), JSON.stringify(x));
    }
    const teks = jalankanSkrip(["ukur", "--db", DB1]);
    assert.match(teks.stdout, /VTagihanTerbuka\s+[\d.]+\s+\d+\s+\d+\s+PASS/);
  });

  it("isi refuses to drop a database that is not a load-test one", () => {
    const r = jalankanSkrip(["isi", "--hari", "1", "--skala", "0.01", "--db", "postgres"]);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr + r.stdout, /--db harus diawali pos_beban/);
  });

  it("the budget check marks a slow fake result FAIL and exits 1", () => {
    const hasil = nilaiAnggaran([{ view: "VCepat", ms: 12.5 }, { view: "VLambat", ms: 2500 }, { view: "VBatas", ms: 2000 },
      { view: "VGalat", ms: Infinity, galat: "x" }]);
    assert.deepEqual(hasil.map((x) => x.status), ["PASS", "FAIL", "PASS", "FAIL"]);
    assert.equal(kodeKeluar(hasil), 1);
    assert.equal(kodeKeluar(hasil.slice(0, 1)), 0);
    assert.equal(kodeKeluar([]), 1);
    // through the CLI: a budget no view can meet fails the run
    const r = jalankanSkrip(["ukur", "--db", DB1, "--anggaran", "-1"]);
    assert.equal(r.status, 1, r.stderr + r.stdout);
    assert.match(r.stdout, /FAIL/);
  });
});
