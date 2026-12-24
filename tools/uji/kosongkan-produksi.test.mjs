// tools/kosongkan-produksi.mjs (spec 11.2 "kosongkan-produksi guards"): the CLI as a child process against private
// copies of a seeded local database; the cloud route against the local server through POS_SQL_PALSU_URL, with a
// database built like production (no db/latihan) and one built like the practice copy. Invented data only.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { gantiDb, urlDb } from "../lib/koneksi.mjs";
import { TABEL_DIKOSONGKAN, TABEL_TETAP, kosongkan as kosongkanLib, tolakBukanJobManual, tolakKonfirmasi } from "../lib/kosongkan.mjs";
import { terapkanSql } from "../lib/migrasi.mjs";
import { PEMILIK_UJI, bukaKlien, dbBaru, jalankanAlat, jalankanAlatAsync, siapkanServer } from "./bantu.mjs";
import { TOKO_ID, UID, aksiPada, buatNotaNyata, dbDunia, salinDb, siapkanNotaNyata } from "./saldo-bantu.mjs";

const PROYEK_PRODUKSI = "kasir-toko-ih"; // .firebaserc alias produksi
// the IAM logins terapkan-sql --cloud would use on production and on the practice project
const ROLE_DEPLOY = ["github-deploy@kasir-toko-ih.iam", "github-deploy@indo-hpl-pos-latihan.iam"];
const GITHUB = { GITHUB_ACTIONS: "true", GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_RUN_ATTEMPT: "1" };
const LUAR_GITHUB = { GITHUB_ACTIONS: "", GITHUB_EVENT_NAME: "", GITHUB_RUN_ATTEMPT: "" };

let dasar;
let su;
const rolDibuat = [];
before(async () => {
  await siapkanServer();
  dasar = await dbDunia("kosong");
  su = await bukaKlien(urlDb("postgres"));
  for (const r of ROLE_DEPLOY) {
    const ada = await su.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [r]);
    if (ada.rowCount === 0) {
      await su.query(`CREATE ROLE ${su.escapeIdentifier(r)} LOGIN NOSUPERUSER`);
      rolDibuat.push(r);
    }
    await su.query(`GRANT ${PEMILIK_UJI} TO ${su.escapeIdentifier(r)}`);
  }
});
after(async () => {
  await dasar?.hapus();
  if (su) {
    // only the logins this file made are dropped; one that existed before is left as it was
    for (const r of rolDibuat) await su.query(`DROP ROLE IF EXISTS ${su.escapeIdentifier(r)}`).catch(() => {});
    await su.end();
  }
});

/** A private copy of the seeded database with a float batch, a stock-free session and a PIN row in it. */
async function salinan(nama, { nota = false } = {}) {
  const d = await salinDb(dasar, nama);
  const k = await bukaKlien(d.url);
  try {
    await k.query(`SET ROLE ${PEMILIK_UJI}`);
    await aksiPada(k, TOKO_ID.TOKO2, "muat_saldo_awal", { versi: 1, jenis: "modal_awal", nomor_batch: "KOS-MODAL", berkas_sha256: "cd".repeat(32),
      tanggal: "2026-11-25", jumlah_baris: 1, total_nilai: 250000, baris: [{ no: 1, jumlah: 250000 }] }, "2026-11-25T03:00:00.000Z");
    await aksiPada(k, TOKO_ID.CV, "simpan_pin", { versi: 1, pin_hash: `v1$${"A".repeat(22)}$${"B".repeat(43)}` });
    if (nota) await buatNotaNyata(k);
  } finally {
    await k.end();
  }
  return d;
}

async function hitung(url) {
  const k = await bukaKlien(url);
  try {
    const hasil = {};
    for (const t of TABEL_DIKOSONGKAN) hasil[t] = (await k.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n;
    hasil.rahasia_pengguna = (await k.query("SELECT count(*)::int AS n FROM rahasia_pengguna")).rows[0].n;
    hasil._migrasi_sql = (await k.query("SELECT count(*)::int AS n FROM _migrasi_sql")).rows[0].n;
    hasil.kunci_urut = (await k.query("SELECT kelas, kunci, urut::int AS urut FROM kunci_urut ORDER BY 1, 2")).rows; // [rev 3.56] the counters themselves
    return hasil;
  } finally {
    await k.end();
  }
}

const kosongkan = (url, db, args = [], env = LUAR_GITHUB) =>
  jalankanAlat("tools/kosongkan-produksi.mjs", ["--lingkungan", "lokal", "--url", url, "--peran", PEMILIK_UJI, ...args], { POS_PG_URL: "", ...env });

describe("the guards, as pure rules", () => {
  it("production runs only from the manual workflow, a first attempt", () => {
    assert.match(tolakBukanJobManual({}), /manual rilis\.yml job/);
    assert.match(tolakBukanJobManual({ GITHUB_ACTIONS: "true", GITHUB_EVENT_NAME: "push" }), /manual rilis\.yml job/);
    assert.match(tolakBukanJobManual({ ...GITHUB, GITHUB_RUN_ATTEMPT: "2" }), /re-run/);
    assert.equal(tolakBukanJobManual(GITHUB), null);
  });
  it("the typed project id and the word must both match exactly", () => {
    const h = { proyek: PROYEK_PRODUKSI };
    assert.equal(tolakKonfirmasi({ proyek: PROYEK_PRODUKSI, kata: "KOSONGKAN" }, h), null);
    assert.match(tolakKonfirmasi({ proyek: "indo-hpl-pos-latihan", kata: "KOSONGKAN" }, h), /does not match/);
    assert.match(tolakKonfirmasi({ proyek: PROYEK_PRODUKSI, kata: "kosongkan" }, h), /KOSONGKAN/);
    assert.match(tolakKonfirmasi({ proyek: "", kata: "" }, h), /does not match/);
  });
  it("the list is the 59 tables of schema.gql, without rahasia_pengguna, _migrasi_sql and kunci_urut", () => {
    assert.equal(TABEL_DIKOSONGKAN.length, 59);
    assert.equal(new Set(TABEL_DIKOSONGKAN).size, 59);
    for (const t of ["rahasia_pengguna", "_migrasi_sql", "kunci_urut"]) assert.ok(!TABEL_DIKOSONGKAN.includes(t) && TABEL_TETAP.includes(t), t);
  });
});

describe("kosongkan-produksi against a local database", () => {
  it("the list of tables equals the database's tables (nothing missed, nothing extra)", async () => {
    const k = await bukaKlien(dasar.url);
    try {
      const r = await k.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('rahasia_pengguna', '_migrasi_sql', 'kunci_urut')");
      assert.deepEqual(r.rows.map((x) => x.tablename).sort(), [...TABEL_DIKOSONGKAN].sort());
    } finally {
      await k.end();
    }
  });

  it("--coba shows what would go, checks the guards, needs no typed words and removes nothing", async () => {
    const d = await salinan("kos_coba");
    try {
      const awal = await hitung(d.url);
      const h = kosongkan(d.url, d.db, ["--coba"]);
      assert.equal(h.status, 0, h.semua);
      assert.match(h.keluar, /59 tables, \d+ rows would be removed; rahasia_pengguna \(1 PIN rows\), _migrasi_sql and kunci_urut stay/);
      assert.match(h.keluar, /guard: no nota dated 2027-01-01 or later/);
      assert.match(h.keluar, /--coba done, nothing removed/);
      assert.match(h.keluar, /put back in the same step: 2 stores with their settings, 1 users, 2 memberships/);
      assert.match(kosongkan(d.url, d.db, ["--coba", "--tanpa-pulih"]).keluar, /NOT put back: stores, users and memberships/);
      assert.deepEqual(await hitung(d.url), awal);
    } finally {
      await d.hapus();
    }
  });

  it("without the typed project id and word nothing is removed (no terminal to ask on); a wrong id or word is refused", async () => {
    const d = await salinan("kos_ketik");
    try {
      const awal = await hitung(d.url);
      const a = kosongkan(d.url, d.db);
      assert.equal(a.status, 1);
      assert.match(a.galat, /not confirmed: the typed project id does not match/);
      const b = kosongkan(d.url, d.db, ["--ketik-proyek", "bukan-ini", "--ketik-kata", "KOSONGKAN"]);
      assert.equal(b.status, 1);
      assert.match(b.galat, /typed project id does not match/);
      const c = kosongkan(d.url, d.db, ["--ketik-proyek", d.db, "--ketik-kata", "ya"]);
      assert.equal(c.status, 1);
      assert.match(c.galat, /typed word must be KOSONGKAN/);
      assert.deepEqual(await hitung(d.url), awal);
    } finally {
      await d.hapus();
    }
  });

  it("with the right words and --tanpa-pulih it only empties the 59 tables, in one transaction; PIN rows, the migration ledger and the lock counters stay; the rules are intact; the load can start again", async () => {
    const d = await salinan("kos_ok");
    try {
      const awal = await hitung(d.url);
      assert.ok(awal.toko > 0 && awal.batch_saldo_awal > 0 && awal.barang > 0 && awal.log_audit > 0);
      const h = kosongkan(d.url, d.db, ["--ketik-proyek", d.db, "--ketik-kata", "KOSONGKAN", "--tanpa-pulih"]);
      assert.equal(h.status, 0, h.semua);
      assert.match(h.keluar, /NOT put back: stores, users and memberships \(--tanpa-pulih\)/);
      assert.match(h.keluar, /COMMIT, 59 tables emptied, periksa_aturan\('lokal'\): ok/);
      const sesudah = await hitung(d.url);
      for (const t of TABEL_DIKOSONGKAN) assert.equal(sesudah[t], t === "pelanggan" ? 1 : 0, t); // pelanggan: the built-in Umum, put back
      assert.equal(sesudah.rahasia_pengguna, awal.rahasia_pengguna);
      assert.equal(sesudah._migrasi_sql, awal._migrasi_sql);
      assert.ok(awal.kunci_urut.length > 0, "the opening loads took the store lock");
      assert.deepEqual(sesudah.kunci_urut, awal.kunci_urut, "the lock counters stay as they were");
      const k = await bukaKlien(d.url);
      try {
        const umum = await k.query("SELECT kode, jenis FROM pelanggan");
        assert.deepEqual(umum.rows, [{ kode: "UMUM", jenis: "umum" }]);
        const mati = await k.query(`SELECT count(*)::int AS n FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
          WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal AND t.tgenabled <> 'O'`);
        assert.equal(mati.rows[0].n, 0, "every trigger is enabled again");
        // the guard is back: a delete is refused, and the pipeline's pasang_awal runs again (11.2 step 3)
        await k.query(`SET ROLE ${PEMILIK_UJI}`);
        await k.query("SELECT pasang_awal($1, 'Pemilik Uji', $2::jsonb)", [UID, JSON.stringify([{ id: TOKO_ID.CV, kode: "CV", nama: "CV Baru", nama_nota: "CV BARU", awalan_nota: "CV", mulai_jual: "2027-01-01" }])]);
        await assert.rejects(k.query("DELETE FROM toko"), /HAPUS_DITOLAK/);
      } finally {
        await k.end();
      }
    } finally {
      await d.hapus();
    }
  });

  it("it refuses once a real nota (dated 2027-01-01 or later) exists, even with the right words, and removes nothing", async () => {
    const d = await salinan("kos_nota", { nota: true });
    try {
      const awal = await hitung(d.url);
      assert.equal(awal.nota, 1);
      for (const args of [[], ["--coba"], ["--ketik-proyek", d.db, "--ketik-kata", "KOSONGKAN"]]) {
        const h = kosongkan(d.url, d.db, args);
        assert.equal(h.status, 1, h.semua);
        assert.match(h.galat, /refusing: 1 nota dated 2027-01-01 or later exist \(e\.g\. CV-270105-001\)/);
      }
      assert.deepEqual(await hitung(d.url), awal);
    } finally {
      await d.hapus();
    }
  });
});

describe("kosongkan (the library): the options of the practice reset", () => {
  /** Runs `kosongkanLib` on a private copy as the owner role and returns what it did plus the nota and store counts after. */
  async function jalankan(nama, opsi, { nota = true } = {}) {
    const d = await salinan(nama, { nota });
    const k = await bukaKlien(d.url);
    try {
      await k.query(`SET ROLE ${PEMILIK_UJI}`);
      const awal = await hitung(d.url);
      let hasil;
      let galat = null;
      try {
        hasil = await kosongkanLib(k, opsi);
      } catch (e) {
        galat = e;
      }
      return { hasil, galat, awal, sesudah: await hitung(d.url) };
    } finally {
      await k.end();
      await d.hapus();
    }
  }

  it("without abaikanNotaNyata a nota dated 2027-01-01 or later still stops it, and nothing is removed", async () => {
    const r = await jalankan("kos_lib_nota", { lingkungan: "latihan" });
    assert.match(String(r.galat?.message), /refusing: 1 nota dated 2027-01-01 or later exist/);
    assert.equal(r.awal.nota, 1);
    assert.deepEqual(r.sesudah, r.awal);
  });

  it("with abaikanNotaNyata on a practice or local database it empties everything, nota included", async () => {
    for (const lingkungan of ["latihan", "lokal"]) {
      const r = await jalankan(`kos_lib_abai_${lingkungan}`, { lingkungan, abaikanNotaNyata: true });
      assert.equal(r.galat, null, String(r.galat?.message));
      assert.equal(r.hasil.ok, true);
      assert.equal(r.awal.nota, 1);
      assert.equal(r.sesudah.nota, 0);
      assert.equal(r.sesudah.toko, 0);
      assert.equal(r.sesudah.rahasia_pengguna, 1, "the PIN hashes stay");
    }
  });

  it("abaikanNotaNyata with lingkungan produksi is refused before anything is touched, with or without a nota", async () => {
    for (const nota of [true, false]) {
      const r = await jalankan(`kos_lib_prod_${nota}`, { lingkungan: "produksi", abaikanNotaNyata: true }, { nota });
      assert.match(String(r.galat?.message), /abaikanNotaNyata is never allowed for production/);
      assert.deepEqual(r.sesudah, r.awal);
    }
  });

  it("sebelumCommit runs after periksa_aturan inside the transaction; its throw rolls the emptying back; its work is committed with it", async () => {
    const lihat = async (k) => ({ toko: (await k.query("SELECT count(*)::int AS n FROM toko")).rows[0].n, barang: (await k.query("SELECT count(*)::int AS n FROM barang")).rows[0].n });
    const d = await salinan("kos_lib_sebelum", { nota: false });
    const k = await bukaKlien(d.url);
    try {
      await k.query(`SET ROLE ${PEMILIK_UJI}`);
      const awal = await lihat(k);
      assert.ok(awal.toko > 0 && awal.barang > 0);
      await assert.rejects(kosongkanLib(k, { lingkungan: "lokal", sebelumCommit: async () => { throw new Error("gagal sebelum COMMIT"); } }), /gagal sebelum COMMIT/);
      assert.deepEqual(await lihat(k), awal);
      let melihat = null;
      await kosongkanLib(k, { lingkungan: "lokal", sebelumCommit: async (kk) => { melihat = await lihat(kk); } });
      assert.deepEqual(melihat, { toko: 0, barang: 0 }, "the callback sees the emptied tables, in the same transaction");
      assert.deepEqual(await lihat(k), { toko: 0, barang: 0 });
    } finally {
      await k.end();
      await d.hapus();
    }
  });
});

describe("a sale that commits while kosongkan waits for its locks", () => {
  it("is never wiped: kosongkan takes every table's lock first, then looks for notas, and refuses (the nota stays)", async () => {
    const d = await salinan("kos_balap");
    const b = await bukaKlien(d.url);
    try {
      await b.query(`SET ROLE ${PEMILIK_UJI}`);
      const simpan = await siapkanNotaNyata(b); // the tax row, price and float are committed; the nota itself is not yet
      await b.query("BEGIN");
      await simpan(b); // a real nota, written in an open transaction: the cashier's save is in flight
      const awal = await hitung(d.url); // B's nota is invisible here
      assert.equal(awal.nota, 0);
      const jalan = jalankanAlatAsync("tools/kosongkan-produksi.mjs", ["--lingkungan", "lokal", "--url", d.url, "--peran", PEMILIK_UJI,
        "--ketik-proyek", d.db, "--ketik-kata", "KOSONGKAN"], { POS_PG_URL: "", ...LUAR_GITHUB });
      await new Promise((r) => setTimeout(r, 2500)); // kosongkan is now waiting for its locks
      await b.query("COMMIT");
      const h = await jalan;
      assert.equal(h.status, 1, h.semua);
      assert.match(h.galat, /refusing: 1 nota dated 2027-01-01 or later exist|lock timeout/i);
      const sesudah = await hitung(d.url);
      assert.equal(sesudah.nota, 1, "the cashier's nota is still there");
      assert.ok(sesudah.toko > 0 && sesudah.barang > 0);
    } finally {
      await b.query("ROLLBACK").catch(() => {});
      await b.end();
      await d.hapus();
    }
  });
});

describe("the environment is never guessed or crossed", () => {
  it("--lingkungan is required; produksi and latihan never go through --url; --cloud with lokal or with --url is refused", async () => {
    const url = dasar.url;
    const j = (args, env = LUAR_GITHUB) => jalankanAlat("tools/kosongkan-produksi.mjs", args, env);
    assert.match(j(["--url", url]).galat, /--lingkungan is needed/);
    assert.match(j(["--lingkungan", "produksi", "--url", url, "--ketik-proyek", PROYEK_PRODUKSI, "--ketik-kata", "KOSONGKAN"], GITHUB).galat, /produksi needs --cloud/);
    assert.match(j(["--lingkungan", "latihan", "--url", url]).galat, /latihan needs --cloud/);
    assert.match(j(["--cloud", "--lingkungan", "lokal"]).galat, /makes no sense/);
    assert.match(j(["--cloud", "--url", url, "--lingkungan", "latihan"]).galat, /either --cloud or --url/);
    assert.match(j(["--cloud"]).galat, /--lingkungan is needed/);
    assert.match(j(["--lingkungan", "lokal", "--url", "postgresql://u@db.example.com/x"]).galat, /must point at this machine/);
  });

  it("production from a terminal (not the manual job) is refused before connecting; the practice instance cannot be named for production", () => {
    const j = (args, env) => jalankanAlat("tools/kosongkan-produksi.mjs", ["--cloud", "--lingkungan", "produksi", ...args], env);
    const a = j(["--ketik-proyek", PROYEK_PRODUKSI, "--ketik-kata", "KOSONGKAN"], LUAR_GITHUB);
    assert.match(a.galat, /only from the manual rilis\.yml job/);
    const b = j(["--ketik-proyek", PROYEK_PRODUKSI, "--ketik-kata", "KOSONGKAN"], { ...GITHUB, GITHUB_EVENT_NAME: "push" });
    assert.match(b.galat, /only from the manual rilis\.yml job/);
    const c = j(["--instance", "indo-hpl-pos-latihan:asia-southeast2:pos-instance", "--ketik-proyek", PROYEK_PRODUKSI, "--ketik-kata", "KOSONGKAN"], GITHUB);
    assert.match(c.galat, /not in the produksi project kasir-toko-ih/);
  });

  describe("the cloud route against the local server (a database of the other kind is refused)", () => {
    let prod;
    before(async () => {
      // built like production: no db/latihan, then the owner and one store
      prod = await dbBaru("kos_prod");
      const k = await bukaKlien(prod.url);
      try {
        await k.query(`SET ROLE ${PEMILIK_UJI}`);
        await terapkanSql(k, { lingkungan: "produksi", cetak: () => {} });
        await k.query("SELECT pasang_awal($1, 'Pemilik Uji', $2::jsonb)", [UID, JSON.stringify([{ id: TOKO_ID.CV, kode: "CV", nama: "CV Uji", nama_nota: "CV UJI", awalan_nota: "CV", mulai_jual: "2027-01-01" }])]);
      } finally {
        await k.end();
      }
    });
    after(async () => prod?.hapus());

    const awan = (lingkungan, dbTarget, urlServer, args, env) =>
      jalankanAlat("tools/kosongkan-produksi.mjs", ["--cloud", "--lingkungan", lingkungan, "--peran", PEMILIK_UJI, ...args],
        { POS_SQL_PALSU_URL: gantiDb(urlServer, "postgres"), POS_SQL_PALSU_DB: dbTarget, ...env });
    const ketik = (id) => ["--ketik-proyek", id, "--ketik-kata", "KOSONGKAN"];

    it("a local run on a database built like production (no _jalankan_aksi_pada) is refused too: lokal must be a practice-kind database", async () => {
      const awal = await hitung(prod.url);
      const h = kosongkan(prod.url, prod.db, ["--ketik-proyek", prod.db, "--ketik-kata", "KOSONGKAN"]);
      assert.equal(h.status, 1, h.semua);
      assert.match(h.galat, /has no _jalankan_aksi_pada/);
      assert.deepEqual(await hitung(prod.url), awal);
    });

    it("production names a practice or local database (it has _jalankan_aksi_pada): refused, nothing removed", async () => {
      const awal = await hitung(dasar.url);
      const h = awan("produksi", dasar.db, dasar.url, ketik(PROYEK_PRODUKSI), GITHUB);
      assert.equal(h.status, 1);
      assert.match(h.galat, /practice or local database, not production/);
      assert.deepEqual(await hitung(dasar.url), awal);
    });

    it("the practice project names a production-like database (no _jalankan_aksi_pada): refused", async () => {
      const awal = await hitung(prod.url);
      const h = awan("latihan", prod.db, prod.url, ketik("indo-hpl-pos-latihan"), LUAR_GITHUB);
      assert.equal(h.status, 1);
      assert.match(h.galat, /not the practice database/);
      assert.deepEqual(await hitung(prod.url), awal);
    });

    it("production with the typed id of the PRACTICE project is refused", async () => {
      const awal = await hitung(prod.url);
      const h = awan("produksi", prod.db, prod.url, ketik("indo-hpl-pos-latihan"), GITHUB);
      assert.equal(h.status, 1);
      assert.match(h.galat, /typed project id does not match \(expected kasir-toko-ih\)/);
      assert.deepEqual(await hitung(prod.url), awal);
    });

    it("production, from the manual job, with the project id and KOSONGKAN, on a production-like database: emptied, the store and the owner put back, periksa_aturan('produksi') ok", async () => {
      const awal = await hitung(prod.url);
      assert.equal(awal.toko, 1);
      const h = awan("produksi", prod.db, prod.url, ketik(PROYEK_PRODUKSI), GITHUB);
      assert.equal(h.status, 0, h.semua);
      assert.match(h.keluar, /periksa_aturan\('produksi'\): ok/);
      const sesudah = await hitung(prod.url);
      assert.deepEqual([sesudah.toko, sesudah.pengguna, sesudah.keanggotaan_toko, sesudah.pengaturan_pajak], [1, 1, 1, 1]);
      assert.equal(sesudah.pelanggan, 1);
      assert.equal(sesudah._migrasi_sql, awal._migrasi_sql);
    });
  });
});
