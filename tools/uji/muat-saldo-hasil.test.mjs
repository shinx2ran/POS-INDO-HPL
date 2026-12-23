// tools/muat-saldo-awal.mjs [rev 3.56]: what the tool says when the connection is lost at or after the COMMIT of a real load
// (exit codes 4 and 5), and the real cash float refused in production before 1 January 2027. The CLI as a child process
// against a local test database; the lost answer is made by a module preloaded into it. Invented data only.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import * as saldo from "../lib/saldo-awal.mjs";
import { AKAR, PEMILIK_UJI, bukaKlien, folderSementara, jalankanAlat, siapkanServer } from "./bantu.mjs";
import { berkasBarang, berkasHitung, dbDunia, tulisBerkas } from "./saldo-bantu.mjs";

let db;
let k;
let dir;
before(async () => {
  await siapkanServer();
  db = await dbDunia("saldo_hasil");
  k = await bukaKlien(db.url);
  dir = folderSementara("saldo-hasil");
});
after(async () => {
  await k?.end();
  await db?.hapus();
});

/** Preloads a pg whose client does `saatCommit` (code; `q` is the real query, `this` the client) when it is sent a COMMIT. */
function pra(nama, saatCommit) {
  const f = tulisBerkas(dir, `${nama}.mjs`, `import pg from ${JSON.stringify(pathToFileURL(path.join(AKAR, "node_modules/pg/lib/index.js")).href)};
const q = pg.Client.prototype.query;
pg.Client.prototype.query = async function (...a) { if (a[0] === "COMMIT") { ${saatCommit} } return q.apply(this, a); };`);
  return { NODE_OPTIONS: `--import ${pathToFileURL(f).href}` };
}
const muat = (args, env) => jalankanAlat("tools/muat-saldo-awal.mjs", [...args, "--url", db.url, "--peran", PEMILIK_UJI, "--lingkungan", "lokal"], env);
const batch = async (nomor) => (await k.query("SELECT count(*)::int AS n FROM batch_saldo_awal WHERE nomor_batch = $1", [nomor])).rows[0].n;
const laporan = (nama) => path.join(dir, `${nama}.txt`);
const baris = (t) => t.split("\n");

describe("[rev 3.56] the connection is lost at the COMMIT", () => {
  it("the load is in the books but its answer is lost: exit 4, and the report says that it is not known", async () => {
    // the real thing: the server commits, then the socket breaks while an answer is still awaited
    const env = pra("putus", `await q.apply(this, a); const p = q.call(this, "SELECT pg_sleep(60)"); this.connection.stream.destroy(); return p;`);
    const h = muat(["modal_awal", "--toko", "TOKO2", "--jumlah", "300000", "--nomor-batch", "H-1", "--muat", "--laporan", laporan("l1")], env);
    assert.equal(await batch("H-1"), 1);
    assert.equal(h.status, 4, `the load was done, but the tool ends with exit ${h.status}\n${h.semua}`);
    assert.ok(baris(h.keluar).includes(saldo.TANDA_TIDAK_DIKETAHUI), h.semua);
    assert.ok(baris(fs.readFileSync(laporan("l1"), "utf8")).includes(saldo.TANDA_TIDAK_DIKETAHUI));
    assert.doesNotMatch(h.keluar, /SELESAI/);
  });

  it("the COMMIT never reached the server: the same exit 4, since the tool cannot tell", async () => {
    const h = muat(["stok", "--toko", "CV", "--stok-nol", "--nomor-batch", "H-2", "--muat"], pra("tak-sampai", `throw new Error("Connection terminated unexpectedly");`));
    assert.equal(await batch("H-2"), 0);
    assert.equal(h.status, 4, h.semua);
    assert.ok(baris(h.keluar).includes(saldo.TANDA_TIDAK_DIKETAHUI), h.semua);
  });

  it("a failure before the COMMIT is exit 1: nothing was loaded", async () => {
    const f = tulisBerkas(dir, "sebelum.mjs", `import pg from ${JSON.stringify(pathToFileURL(path.join(AKAR, "node_modules/pg/lib/index.js")).href)};
const q = pg.Client.prototype.query;
pg.Client.prototype.query = async function (...a) { if (String(a[0]).includes("jalankan_aksi_pipa")) { await q.apply(this, a); this.connection.stream.destroy(); throw new Error("Connection terminated unexpectedly"); } return q.apply(this, a); };`);
    const h = muat(["stok", "--toko", "CV", "--stok-nol", "--nomor-batch", "H-3", "--muat"], { NODE_OPTIONS: `--import ${pathToFileURL(f).href}` });
    assert.equal(h.status, 1, h.semua);
    assert.equal(await batch("H-3"), 0);
    assert.ok(!h.semua.includes(saldo.TANDA_TIDAK_DIKETAHUI) && !h.semua.includes(saldo.TANDA_SUDAH_DIMUAT), h.semua);
  });

  it("a refusal of the database whose COMMIT is lost stays a refusal: nothing was loaded", () => {
    const h = muat(["modal_awal", "--toko", "TOKO2", "--jumlah", "300000", "--nomor-batch", "H-1", "--muat"], pra("tolak", `throw new Error("Connection terminated unexpectedly");`));
    assert.equal(h.status, 1, h.semua);
    assert.match(h.keluar, /DITOLAK database: BATCH_SUDAH_DIMUAT/);
  });
});

describe("[rev 3.56] something fails after the COMMIT", () => {
  it("the report cannot be written: exit 5, and the tool says that the load is recorded", async () => {
    // UJI-PLF 5 x Rp 20.000 = Rp 100.000 for the CV
    const args = ["stok", "--toko", "CV", "--hitung", tulisBerkas(dir, "h.xlsx", berkasHitung([{ nama: "Hitung", baris: [["UJI-PLF", 5]] }])),
      "--barang", tulisBerkas(dir, "b.xlsx", berkasBarang([["UJI-PLF", "batang", 1, 20000]])), "--nomor-batch", "H-5", "--laporan", path.join(dir, "tidak-ada", "l.txt")];
    const coba = muat(args); // nothing was loaded: the same failure in a dry run is a plain 1
    assert.equal(coba.status, 1, coba.semua);
    assert.ok(!coba.semua.includes(saldo.TANDA_SUDAH_DIMUAT));
    const h = muat([...args, "--muat"]);
    assert.equal(await batch("H-5"), 1);
    assert.equal(h.status, 5, `the load was done, but the tool ends with exit ${h.status}\n${h.semua}`);
    assert.ok(baris(h.keluar).includes(saldo.TANDA_SUDAH_DIMUAT), h.semua);
    assert.match(h.keluar, /SELESAI: batch H-5 dimuat/); // the report text itself still reaches the output
  });

  it("the connection drops right after the COMMIT was confirmed: the load is done and the report is written, exit 0", async () => {
    const env = pra("sesudah", `const r = await q.apply(this, a); this.connection.stream.destroy(); return r;`);
    const h = muat(["modal_awal", "--toko", "CV", "--jumlah", "300000", "--nomor-batch", "H-6", "--muat", "--laporan", laporan("l6")], env);
    assert.equal(await batch("H-6"), 1);
    assert.equal(h.status, 0, h.semua);
    assert.match(fs.readFileSync(laporan("l6"), "utf8"), /SELESAI: batch H-6 dimuat/);
  });
});

describe("[rev 3.56] production: the real cash float is not loaded before 1 January 2027 (WIB)", () => {
  let asli;
  before(async () => {
    // production never has the practice entry point; without it this database passes the tool's own check
    asli = await dbDunia("saldo_hasil_prod");
    const a = await bukaKlien(asli.url);
    await a.query("DROP FUNCTION _jalankan_aksi_pada(timestamptz, text, text, uuid, uuid, jsonb)");
    await a.end();
  });
  after(() => asli?.hapus());
  /** The float for the CV in production, the run's clock at `waktu`; the batch date is in the past (the database's own clock is). */
  const modal = (waktu, ...lain) => jalankanAlat("tools/muat-saldo-awal.mjs", ["modal_awal", "--toko", "CV", "--jumlah", "300000", "--tanggal", "2026-12-20",
    "--cloud", "--lingkungan", "produksi", "--pengguna", "postgres", "--peran", PEMILIK_UJI, ...lain], { POS_SQL_PALSU_URL: asli.url, POS_SQL_PALSU_DB: asli.db, POS_WAKTU_UJI: waktu });

  it("31 December 23:59 WIB: refused with the fixed sentence, dry run and real; nothing is written", async () => {
    for (const lain of [[], ["--muat"], ["--muat", "--nomor-batch", "CV-GLADI-1"]]) {
      const h = modal("2026-12-31T23:59:59+07:00", ...lain);
      const a = await bukaKlien(asli.url);
      const n = (await a.query("SELECT count(*)::int AS n FROM sesi_kas")).rows[0].n;
      await a.end();
      assert.equal(n, 0, "a drawer session dated in December was opened");
      assert.equal(h.status, 1, h.semua);
      assert.equal(h.galat.trim(), `muat-saldo-awal: ${saldo.TOLAK_MODAL_TERLALU_AWAL}`);
    }
  });

  it("1 January 00:00 WIB is allowed, and so is the rehearsal's float (batch number starting with GLADI) before it", () => {
    for (const h of [modal("2027-01-01T00:00:00+07:00"), modal("2026-12-28T09:00:00+07:00", "--nomor-batch", "GLADI-1"), modal("2026-12-28T09:00:00+07:00", "--nomor-batch", "gladi-modal")]) {
      assert.equal(h.status, 0, h.semua);
      assert.match(h.keluar, /akan menerima batch/);
    }
  });

  it("the practice copy is not affected", () => {
    const h = jalankanAlat("tools/muat-saldo-awal.mjs", ["modal_awal", "--toko", "CV", "--jumlah", "1", "--url", db.url, "--peran", PEMILIK_UJI, "--lingkungan", "latihan"], { POS_WAKTU_UJI: "2026-12-23T09:00:00+07:00" });
    assert.ok(!h.semua.includes(saldo.TOLAK_MODAL_TERLALU_AWAL), h.semua);
  });
});
