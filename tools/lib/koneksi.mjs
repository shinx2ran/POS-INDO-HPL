// Shared constants and connection helpers for the tools and the tests (spec 1.5).
// Plain ESM JavaScript so it runs on Node 22 and Node 24 without a build step.
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

/** Repository root (absolute). */
export const AKAR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Git-ignored folder for local state: PostgreSQL data, emulator pid and log. */
export const FOLDER_LOKAL = path.join(AKAR, ".lokal");

/** PostgreSQL 16 binaries (override with PG_BIN). */
export const PG_BIN = process.env.PG_BIN || "/usr/lib/postgresql/16/bin";
export const PG_HOST = "127.0.0.1";
export const PG_PORT = 54329;

/** Databases on the local server. */
export const DB_EMU = "posdb"; // the SQL Connect emulator's database (dataconnect.yaml: database "posdb")
export const DB_TEMPLAT = "pos_templat"; // test template (spec 10.2)
export const DB_SKEMA = "pos_skema"; // throwaway database for `emu.mjs skema`

/** The emulator project id (spec 1.3: always demo-pos; a demo- id never reaches real services). */
export const PROYEK_EMU = "demo-pos";

/** Role names, identical in both cloud projects (spec 1.2 builder decision). */
export const PERAN_PEMILIK = "firebaseowner_posdb_public";
export const PERAN_PENULIS = "firebasewriter_posdb_public";

/** Emulator hosts (must match firebase.json). */
export const EMU = {
  dataconnect: "127.0.0.1:9399",
  auth: "127.0.0.1:9099",
  functions: "127.0.0.1:5001",
  hub: "127.0.0.1:4400",
};

/**
 * Connection string for a database on the local throwaway server (trust auth on 127.0.0.1 only).
 * @param {string} [db]
 */
export function urlLokal(db = DB_EMU) {
  return `postgresql://postgres@${PG_HOST}:${PG_PORT}/${db}?sslmode=disable`;
}

/** True when POS_PG_URL points at a server managed elsewhere (for example a CI service container). */
export function pakaiServerLuar() {
  return Boolean(process.env.POS_PG_URL);
}

/**
 * The same server as `url`, another database.
 * @param {string} url
 * @param {string} db
 */
export function gantiDb(url, db) {
  const u = new URL(url);
  u.pathname = "/" + encodeURIComponent(db);
  return u.toString();
}

/**
 * Connection string for database `db`: on the POS_PG_URL server when it is set, else on the local server.
 * @param {string} [db]
 */
export function urlDb(db = DB_EMU) {
  return process.env.POS_PG_URL ? gantiDb(process.env.POS_PG_URL, db) : urlLokal(db);
}

/**
 * The URL with any password hidden, for printing.
 * @param {string} url
 */
export function samarkan(url) {
  try {
    const u = new URL(url);
    if (u.password) u.password = "***";
    return u.toString();
  } catch {
    return "<url tidak valid>";
  }
}

/**
 * Opens one pg client. The caller ends it.
 * @param {string} url
 * @returns {Promise<pg.Client>}
 */
export async function bukaKlien(url) {
  const klien = new pg.Client({ connectionString: url, application_name: "pos-alat" });
  await klien.connect();
  return klien;
}

/**
 * Creates each database that is missing, through the server's `postgres` database.
 * @param {string} urlServer any URL on the target server
 * @param {string[]} daftarDb
 * @returns {Promise<string[]>} the databases that were created
 */
export async function pastikanDatabase(urlServer, daftarDb) {
  const klien = await bukaKlien(gantiDb(urlServer, "postgres"));
  const dibuat = [];
  try {
    for (const db of daftarDb) {
      const ada = await klien.query("SELECT 1 FROM pg_database WHERE datname = $1", [db]);
      if (ada.rowCount === 0) {
        await klien.query(`CREATE DATABASE ${klien.escapeIdentifier(db)}`);
        dibuat.push(db);
      }
    }
  } finally {
    await klien.end();
  }
  return dibuat;
}

/**
 * Drops (forcing other sessions off) and re-creates a database.
 * @param {string} urlServer
 * @param {string} db
 * @param {{ template?: string }} [opsi]
 */
export async function buatUlangDatabase(urlServer, db, opsi = {}) {
  const klien = await bukaKlien(gantiDb(urlServer, "postgres"));
  try {
    await klien.query(`DROP DATABASE IF EXISTS ${klien.escapeIdentifier(db)} WITH (FORCE)`);
    const templat = opsi.template ? ` TEMPLATE ${klien.escapeIdentifier(opsi.template)}` : "";
    await klien.query(`CREATE DATABASE ${klien.escapeIdentifier(db)}${templat}`);
  } finally {
    await klien.end();
  }
}

/**
 * Drops a database if it exists (forcing other sessions off).
 * @param {string} urlServer
 * @param {string} db
 */
export async function hapusDatabase(urlServer, db) {
  const klien = await bukaKlien(gantiDb(urlServer, "postgres"));
  try {
    await klien.query(`DROP DATABASE IF EXISTS ${klien.escapeIdentifier(db)} WITH (FORCE)`);
  } finally {
    await klien.end();
  }
}

/**
 * True when `import.meta.url` of the calling module is the script Node was started with.
 * (import.meta.main only exists from Node 24.2; this also works on Node 22.)
 * @param {string} metaUrl
 */
export function adalahSkripUtama(metaUrl) {
  return Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(metaUrl);
}

/**
 * Opens one pg client to Cloud SQL through the Cloud SQL Node.js Connector with IAM database
 * authentication (no password). Used by terapkan-sql and periksa with --cloud.
 * @param {{ instance?: string, pengguna?: string, db?: string, ipType?: string }} opsi
 *   instance: "<project>:asia-southeast2:pos-instance" (default POS_SQL_INSTANCE)
 *   pengguna: the IAM database user, e.g. "sa-name@project.iam" (default POS_SQL_USER)
 * @returns {Promise<{ klien: pg.Client, tutup: () => Promise<void>, label: string }>}
 */
export async function bukaKlienCloud(opsi = {}) {
  const instance = opsi.instance || process.env.POS_SQL_INSTANCE;
  const pengguna = opsi.pengguna || process.env.POS_SQL_USER;
  const db = opsi.db || DB_EMU;
  if (!instance) throw new Error("--cloud needs the instance (--instance or POS_SQL_INSTANCE, '<project>:asia-southeast2:pos-instance')");
  if (!pengguna) throw new Error("--cloud needs the IAM database user (--pengguna or POS_SQL_USER)");
  const palsu = process.env.POS_SQL_PALSU_URL;
  if (palsu) {
    // [Builder decision] Test hook for tools/uji (rev 3.8): the --cloud path against the LOCAL server, logged in
    // as a local role named like the IAM user. Only 127.0.0.1 / localhost are accepted, so it can never
    // send anything elsewhere.
    const u = new URL(palsu);
    if (!["127.0.0.1", "localhost"].includes(u.hostname)) throw new Error("POS_SQL_PALSU_URL must point at 127.0.0.1");
    u.username = encodeURIComponent(pengguna);
    u.pathname = "/" + encodeURIComponent(process.env.POS_SQL_PALSU_DB || db);
    const klien = new pg.Client({ connectionString: u.toString(), application_name: "pos-alat" });
    await klien.connect();
    return { klien, label: `palsu (local) ${instance}/${db} as ${pengguna}`, tutup: () => klien.end() };
  }
  const { Connector } = await import("@google-cloud/cloud-sql-connector");
  const connector = new Connector();
  const opsiKlien = await connector.getOptions({
    instanceConnectionName: instance,
    authType: /** @type {any} */ ("IAM"),
    ipType: /** @type {any} */ (opsi.ipType || process.env.POS_SQL_IP_TYPE || "PUBLIC"),
  });
  const klien = new pg.Client({ ...opsiKlien, user: pengguna, database: db, application_name: "pos-alat" });
  await klien.connect();
  return {
    klien,
    label: `cloud ${instance}/${db} as ${pengguna}`,
    tutup: async () => {
      await klien.end();
      connector.close();
    },
  };
}
