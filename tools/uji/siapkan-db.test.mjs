// The pipeline's setup step (spec 7.3, 4.1 item 3, decision 169; rev 3.8) on local PostgreSQL, with
// stand-ins for the Cloud SQL roles (cluster-wide, prefixed uji_rilis_, created here and dropped after):
//   uji_rilis_admin   NOLOGIN CREATEROLE              stands in for cloudsqlsuperuser
//   uji_rilis_pemilik NOLOGIN, member of the admin    stands in for firebaseowner_posdb_public
//   uji_rilis_deploy  LOGIN, member of the owner      stands in for github-deploy@<project>.iam
//   uji_rilis_fungsi  LOGIN                           stands in for pos-fungsi@<project>.iam
//   uji_rilis_grup    the group role the step creates (pos_peran_fungsi in the cloud)
// Then the smoke test's database checks on a fully migrated database with the real pos_peran_fungsi.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { bukaKlien, urlDb } from "../lib/koneksi.mjs";
import { asapDb, siapkanPeranFungsi } from "../lib/rilis.mjs";
import { PEMILIK_UJI, dbBaru, jalankanAlat, siapkanServer } from "./bantu.mjs";

const ADMIN = "uji_rilis_admin";
const PEMILIK = "uji_rilis_pemilik";
const DEPLOY = "uji_rilis_deploy";
const FUNGSI = "uji_rilis_fungsi";
const GRUP = "uji_rilis_grup";
const FUNGSI2 = "uji_rilis_fungsi_asap";

let db;
let su;
const sebagai = (url, pengguna) => {
  const u = new URL(url);
  u.username = pengguna;
  return u.toString();
};

async function hapusPeran() {
  for (const r of [GRUP, DEPLOY, FUNGSI, FUNGSI2, PEMILIK, ADMIN]) {
    await su.query(`DROP ROLE IF EXISTS ${r}`);
  }
}

before(async () => {
  await siapkanServer();
  su = await bukaKlien(urlDb("postgres"));
  await hapusPeran();
  await su.query(`CREATE ROLE ${ADMIN} NOLOGIN NOSUPERUSER CREATEROLE`);
  await su.query(`CREATE ROLE ${PEMILIK} NOLOGIN NOSUPERUSER`);
  await su.query(`CREATE ROLE ${DEPLOY} LOGIN NOSUPERUSER`);
  await su.query(`CREATE ROLE ${FUNGSI} LOGIN NOSUPERUSER`);
  await su.query(`GRANT ${ADMIN} TO ${PEMILIK}`);
  await su.query(`GRANT ${PEMILIK} TO ${DEPLOY}`);
  db = await dbBaru("siapkan");
});
after(async () => {
  await db?.hapus();
  if (su) {
    await hapusPeran();
    await su.end();
  }
});

const cli = (lain = []) =>
  jalankanAlat("tools/rilis.mjs", ["siapkan-db", "--url", sebagai(db.url, DEPLOY), "--login-fungsi", FUNGSI, "--peran-admin", ADMIN, "--grup", GRUP, ...lain]);

describe("setup step: the route C group role and its member", () => {
  it("refuses while route C's login does not exist (gcloud sql users create comes first)", async () => {
    const k = await bukaKlien(sebagai(db.url, DEPLOY));
    try {
      await assert.rejects(siapkanPeranFungsi(k, { loginFungsi: "uji_rilis_tidak_ada", peranAdmin: ADMIN, grup: GRUP, cetak: () => {} }), /does not exist/);
      const r = await su.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [GRUP]);
      assert.equal(r.rowCount, 0, "nothing created");
    } finally {
      await k.end();
    }
  });

  it("first run (as the deploy login, through the admin role): creates the NOLOGIN group and an inheriting membership", async () => {
    const h = cli();
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /created role uji_rilis_grup \(NOLOGIN\)/);
    assert.match(h.keluar, /granted uji_rilis_grup to uji_rilis_fungsi \(inherit\)/);
    const r = await su.query(
      `SELECT r.rolcanlogin, pg_has_role($1, $2, 'USAGE') AS fungsi, pg_has_role($3, $2, 'USAGE') AS deploy
         FROM pg_roles r WHERE r.rolname = $2`,
      [FUNGSI, GRUP, DEPLOY],
    );
    assert.deepEqual(r.rows[0], { rolcanlogin: false, fungsi: true, deploy: false });
  });

  it("the admin role may not alter a login it does not administer: a warning, not a failure (8.2 settings)", () => {
    const h = cli();
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /WARNING: ALTER ROLE uji_rilis_fungsi SET statement_timeout refused/);
  });

  it("second run changes nothing and says so", () => {
    const h = cli();
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /role uji_rilis_grup exists/);
    assert.match(h.keluar, /already inherits uji_rilis_grup/);
  });

  it("as a superuser (local, emulator) the 8.2 role settings are written to the login", async () => {
    const k = await bukaKlien(db.url);
    try {
      const h = await siapkanPeranFungsi(k, { loginFungsi: FUNGSI, grup: GRUP, cetak: () => {} });
      assert.deepEqual(h.peringatan, []);
      const r = await su.query(
        `SELECT s.setconfig FROM pg_db_role_setting s JOIN pg_roles r ON r.oid = s.setrole WHERE r.rolname = $1 AND s.setdatabase = 0`,
        [FUNGSI],
      );
      assert.deepEqual(r.rows[0].setconfig.sort(), ["idle_in_transaction_session_timeout=60s", "statement_timeout=120s"]);
    } finally {
      await k.end();
    }
  });

  it("decision 169: refused when the setup login itself inherits the group (its actions would be labelled C)", async () => {
    await su.query(`GRANT ${GRUP} TO ${DEPLOY}`);
    try {
      const h = cli();
      assert.equal(h.status, 1);
      assert.match(h.galat, /the setup login inherits uji_rilis_grup/);
    } finally {
      await su.query(`REVOKE ${GRUP} FROM ${DEPLOY}`);
    }
  });

  it("decision 169: refused when createrole_self_grant includes inherit", async () => {
    const k = await bukaKlien(sebagai(db.url, DEPLOY));
    try {
      await k.query("SET createrole_self_grant = 'set, inherit'");
      await assert.rejects(siapkanPeranFungsi(k, { loginFungsi: FUNGSI, peranAdmin: ADMIN, grup: GRUP, cetak: () => {} }), /createrole_self_grant/);
    } finally {
      await k.end();
    }
  });

  it("--url without --login-fungsi is refused", () => {
    const h = jalankanAlat("tools/rilis.mjs", ["siapkan-db", "--url", db.url]);
    assert.equal(h.status, 1);
    assert.match(h.galat, /--login-fungsi/);
  });
});

describe("smoke test, database half (asapDb), on a migrated database", () => {
  it("passes after setup + terapkan; reports a login outside the group, and db/latihan on produksi", async () => {
    await su.query(`CREATE ROLE ${FUNGSI2} LOGIN NOSUPERUSER`);
    const k = await bukaKlien(db.url);
    try {
      // the setup step with the real group name, as the local superuser (pos_peran_fungsi exists from test:db or is created)
      await siapkanPeranFungsi(k, { loginFungsi: FUNGSI2, cetak: () => {} });
      const t = jalankanAlat("tools/terapkan-sql.mjs", ["--url", db.url, "--peran", PEMILIK_UJI, "--lingkungan", "produksi", "--darurat"]);
      assert.equal(t.status, 0, t.semua);
      assert.deepEqual(await asapDb(k, { lingkungan: "produksi", loginFungsi: FUNGSI2 }), []);
      const bukan = await asapDb(k, { lingkungan: "produksi", loginFungsi: FUNGSI });
      assert.deepEqual(bukan, [`${FUNGSI} does not inherit pos_peran_fungsi`, `${FUNGSI} cannot execute jalankan_aksi`]);
      const l = jalankanAlat("tools/terapkan-sql.mjs", ["--url", db.url, "--peran", PEMILIK_UJI, "--lingkungan", "latihan"]);
      assert.equal(l.status, 0, l.semua);
      assert.deepEqual(await asapDb(k, { lingkungan: "latihan", loginFungsi: FUNGSI2 }), []);
      const p = await asapDb(k, { lingkungan: "produksi", loginFungsi: FUNGSI2 });
      assert.ok(p.some((x) => /periksa_aturan\('produksi'\) not ok/.test(x)), JSON.stringify(p));
      assert.ok(p.includes("_jalankan_aksi_pada exists on produksi"));
      assert.ok(p.includes("db/latihan files are recorded in _migrasi_sql on produksi"));
    } finally {
      await k.query(`REVOKE pos_peran_fungsi FROM ${FUNGSI2}`).catch(() => {});
      await k.end();
    }
  });
});
