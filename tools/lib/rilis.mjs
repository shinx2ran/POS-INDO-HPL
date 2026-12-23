// Shared, pure parts of the release pipeline (spec 1.5 "Production order", 11.1 `rilis.yml`, rev 3.8).
// Used by tools/rilis.mjs (the steps the workflow runs), tools/terapkan-sql.mjs and the tests in tools/uji/.
// Nothing here talks to Google; every name is derived from .firebaserc and the fixed names of spec 1.2.
import fs from "node:fs";
import path from "node:path";
import { AKAR } from "./koneksi.mjs";

/** The two cloud environments, in the order the pipeline deploys them: practice first (rev 3.8). */
export const LINGKUNGAN_AWAN = /** @type {const} */ (["latihan", "produksi"]);

/** Spec 1.2: the same names in both projects. */
export const WILAYAH = "asia-southeast2";
export const INSTANCE = "pos-instance";
export const DATABASE = "posdb";
export const LAYANAN_DC = "pos";

/** The deploy account (job 2, B7/C5) and the functions' runtime account (B8a/C6a, 7.3). */
export const AKUN_DEPLOY = "github-deploy";
export const AKUN_FUNGSI = "pos-fungsi";

/** Route C's NOLOGIN group role (4.1 item 3), created by the pipeline's setup step (7.3). */
export const GRUP_FUNGSI = "pos_peran_fungsi";

/** Cloud SQL's admin role: it holds CREATEROLE; firebase-tools grants it to the owner role (permissions.js). */
export const PERAN_ADMIN_CLOUDSQL = "cloudsqlsuperuser";

/** The function secrets `firebase deploy` checks before deploying (functions/src/index.ts defineSecret):
 *  the PIN pepper (7.4), [rev 3.10] the count-link pepper (7.6) and [rev 3.13 review] the count assistant's API key
 *  (decision 278: declared with defineSecret, so a missing secret fails the whole deploy; the owner creates it with
 *  the word "kosong" to leave the assistant off). */
export const RAHASIA_FUNGSI = /** @type {const} */ (["PEPPER_PIN", "PEPPER_TAUTAN", "ANTHROPIC_API_KEY"]);

/** The secrets whose value the emulator gets as the word "kosong", not a random one (tools/emu.mjs writes
 *  `ANTHROPIC_API_KEY=kosong`): the emulator must never call Claude, so the assistant answers ASISTEN_TIDAK_TERSEDIA there. */
export const RAHASIA_FUNGSI_KOSONG_EMU = /** @type {const} */ (["ANTHROPIC_API_KEY"]);

/** The deployed callable functions the smoke test knocks on without a sign-in (functions/src/index.ts). */
export const FUNGSI_CALLABLE = /** @type {const} */ (["aksiPos", "pinPos", "buatTautanHitung", "tautanHitung", "bacaBarisHitung"]);

/** [rev 3.10] What a callable answers the smoke test's empty call, when not the signed-in functions'
 *  UNAUTHENTICATED: the public count-link function needs no sign-in, so an empty body is its zod refusal
 *  (MUATAN_TIDAK_VALID), which it gives only after reading its secret and the project (7.6). The count assistant
 *  (bacaBarisHitung, [rev 3.13 review]) is public the same way and refuses an empty body with the same code, before
 *  it reads any key or touches the database. */
export const ASAP_HARAP = /** @type {Record<string, { http: number, status: string, pesan?: string }>} */ ({
  tautanHitung: { http: 400, status: "INVALID_ARGUMENT", pesan: "MUATAN_TIDAK_VALID" },
  bacaBarisHitung: { http: 400, status: "INVALID_ARGUMENT", pesan: "MUATAN_TIDAK_VALID" },
});

/** What `firebase deploy` deploys in step 3 (spec 1.5, rev 3.8 adds hosting for the cashier app). */
export const DEPLOY_HANYA = "dataconnect,functions,hosting";

/** The role `terapkan-sql --cloud` runs as (spec 1.5). */
export const PERAN_PEMILIK_AWAN = "firebaseowner_posdb_public";
export const PERAN_PENULIS_AWAN = "firebasewriter_posdb_public";

/** Role settings of spec 8.2 (rev 3.2 review fix): applied at login, so set on the login roles (rev 3.8). */
export const SETELAN_PERAN = /** @type {const} */ ([
  ["statement_timeout", "120s"],
  ["idle_in_transaction_session_timeout", "60s"],
]);

/**
 * The project id of a cloud environment, from .firebaserc (the single place the ids are written).
 * @param {string} lingkungan latihan | produksi
 * @param {string} [akar]
 */
export function idProyek(lingkungan, akar = AKAR) {
  if (!LINGKUNGAN_AWAN.includes(/** @type {any} */ (lingkungan))) {
    throw new Error(`--lingkungan must be one of ${LINGKUNGAN_AWAN.join(", ")} (got ${JSON.stringify(lingkungan)})`);
  }
  const rc = JSON.parse(fs.readFileSync(path.join(akar, ".firebaserc"), "utf8"));
  const id = rc?.projects?.[lingkungan];
  if (typeof id !== "string" || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(id)) {
    throw new Error(`.firebaserc has no valid project id for alias '${lingkungan}'`);
  }
  if (id.startsWith("demo-")) throw new Error(`.firebaserc alias '${lingkungan}' is a demo- project`);
  return id;
}

/**
 * Every name the pipeline uses for one project.
 * @param {string} proyek project id
 */
export function nama(proyek) {
  return {
    proyek,
    instance: `${proyek}:${WILAYAH}:${INSTANCE}`,
    emailDeploy: `${AKUN_DEPLOY}@${proyek}.iam.gserviceaccount.com`,
    emailFungsi: `${AKUN_FUNGSI}@${proyek}.iam.gserviceaccount.com`,
    // Cloud SQL IAM database user names drop ".gserviceaccount.com" (firebase-tools toDatabaseUser).
    dbDeploy: `${AKUN_DEPLOY}@${proyek}.iam`,
    dbFungsi: `${AKUN_FUNGSI}@${proyek}.iam`,
    urlFungsi: (/** @type {string} */ f) => `https://${WILAYAH}-${proyek}.cloudfunctions.net/${f}`,
    urlHosting: `https://${proyek}.web.app`,
  };
}

/** The disk of the production database grows by itself up to this size (GB). */
export const BATAS_DISK_GB = 50;

/**
 * Which safety settings the production database lacks (docs/proposal-phase0.md section 4, "Backups" and "Other
 * settings"), with the `gcloud sql instances patch` flags that switch each on. A stronger setting the owner chose
 * (more backups, more days, a larger disk limit) is not missing. All hours are UTC, as Google wants them:
 * 18:00-22:00 is 01:00-05:00 WIB, and early Sunday in WIB is still Saturday (day 6) in UTC.
 * `tahap` is the patch it goes into, so that one refusal by Google cannot take the backups with it: 1 the backups and
 * the deletion protection, 2 point-in-time recovery (it restarts the instance), 3 the disk limit (its flag exists only
 * in `gcloud beta sql instances patch`; it limits the bill and protects no data, so it may fail).
 * @param {any} ins the instance as `gcloud sql instances describe --format=json` gives it
 * @returns {{ nama: string, flag: string[], tahap: 1 | 2 | 3 }[]}
 */
export function setelanKurang(ins) {
  const s = ins?.settings ?? {};
  const b = s.backupConfiguration ?? {};
  const rawat = s.maintenanceWindow ?? {};
  const jamRawat = rawat.hour ?? 0;
  const batas = Number(s.storageAutoResizeLimit ?? 0); // 0 = no limit
  const daftar = [
    { ada: b.enabled === true && b.startTime >= "18:00" && b.startTime <= "22:00", nama: "daily backup between 01:00 and 05:00 WIB", flag: ["--backup-start-time=18:00"], tahap: 1 },
    { ada: b.location === WILAYAH, nama: "backups stored in Jakarta", flag: [`--backup-location=${WILAYAH}`], tahap: 1 },
    { ada: b.backupRetentionSettings?.retainedBackups >= 7, nama: "7 backups kept", flag: ["--retained-backups-count=7"], tahap: 1 },
    { ada: b.pointInTimeRecoveryEnabled === true, nama: "point-in-time recovery", flag: ["--enable-point-in-time-recovery"], tahap: 2 },
    { ada: b.transactionLogRetentionDays >= 7, nama: "7 days of recovery logs", flag: ["--retained-transaction-log-days=7"], tahap: 2 },
    { ada: s.deletionProtectionEnabled === true, nama: "deletion protection", flag: ["--deletion-protection"], tahap: 1 },
    { ada: s.retainBackupsOnDelete === true, nama: "backups kept after a deletion", flag: ["--retain-backups-on-delete"], tahap: 1 },
    { ada: s.finalBackupConfig?.enabled === true, nama: "final backup at a deletion", flag: ["--final-backup"], tahap: 1 },
    { ada: s.finalBackupConfig?.retentionDays >= 30, nama: "final backup kept 30 days", flag: ["--final-backup-retention-days=30"], tahap: 1 },
    { ada: s.storageAutoResize === true, nama: "disk grows by itself", flag: ["--storage-auto-increase"], tahap: 1 },
    // no limit on a disk that is already this large: setting one would stop it growing, so it is left as it is
    { ada: batas >= BATAS_DISK_GB || (batas === 0 && Number(s.dataDiskSizeGb ?? 0) >= BATAS_DISK_GB), nama: `disk limit ${BATAS_DISK_GB} GB`, flag: [`--storage-auto-increase-limit=${BATAS_DISK_GB}`], tahap: 3 },
    { ada: rawat.day === 6 && jamRawat >= 17 && jamRawat <= 22, nama: "maintenance early on Sunday WIB", flag: ["--maintenance-window-day=SAT", "--maintenance-window-hour=20"], tahap: 1 },
  ];
  return daftar.filter((d) => !d.ada).map(({ ada: _, ...d }) => d);
}

/** The Data Connect service agent's database user (firebase-tools getDataConnectP4SA + toDatabaseUser). */
export function dbAgenDataConnect(nomorProyek) {
  return `service-${nomorProyek}@gcp-sa-firebasedataconnect.iam`;
}

/** The build account that needs roles/cloudbuild.builds.builder (docs/notes/gcp-organization-plan.md). */
export function akunBuild(nomorProyek) {
  return `${nomorProyek}-compute@developer.gserviceaccount.com`;
}

/** Hour of day in WIB (UTC+7, no daylight saving). */
export function jamWib(t = new Date()) {
  return (t.getUTCHours() + 7) % 24;
}

/** Store hours in WIB during which production migrations are refused without --darurat (spec 1.5). */
export const JAM_BUKA = 7;
export const JAM_TUTUP = 18;

/**
 * Spec 1.5: on production, terapkan-sql runs only outside store hours (before 07:00 or from 18:00 WIB),
 * unless --darurat. Returns null when allowed, else the refusal text.
 * @param {{ lingkungan: string, darurat?: boolean, waktu?: Date }} a
 */
export function tolakJamToko(a) {
  if (a.lingkungan !== "produksi" || a.darurat) return null;
  const jam = jamWib(a.waktu ?? new Date());
  if (jam >= JAM_BUKA && jam < JAM_TUTUP) {
    return `it is ${String(jam).padStart(2, "0")}:xx WIB (store hours ${JAM_BUKA}:00-${JAM_TUTUP}:00); production migrations run outside store hours, or with --darurat`;
  }
  return null;
}

/**
 * The time used by the tools: POS_WAKTU_UJI (an ISO instant) in the tests, else now.
 * [Builder decision] Only the tests set it; it moves no database clock (it only feeds tolakJamToko).
 */
export function waktuSekarang() {
  const t = process.env.POS_WAKTU_UJI;
  if (t) {
    const d = new Date(t);
    if (Number.isNaN(d.getTime())) throw new Error(`POS_WAKTU_UJI is not a valid instant: ${t}`);
    return d;
  }
  return new Date();
}

/**
 * Step 3's command line (spec 1.5): never --force, always non-interactive, the alias from .firebaserc.
 * @param {string} lingkungan
 */
export function argsDeploy(lingkungan) {
  return ["deploy", "--only", DEPLOY_HANYA, "--project", lingkungan, "--non-interactive"];
}

/** Step 1's command line (spec 1.5: `firebase dataconnect:sql:migrate --project produksi`, never --force). */
export function argsMigrasi(lingkungan) {
  return ["dataconnect:sql:migrate", "--project", lingkungan, "--non-interactive"];
}

/**
 * The setup step of spec 7.3 / 4.1 item 3, as checks and statements for one pg client:
 * creates the NOLOGIN group role (as Cloud SQL's admin role, which holds CREATEROLE), makes route C's IAM
 * login an inheriting member, sets the role settings of 8.2 on the login roles, and verifies decision 169
 * (the setup login itself must NOT be an inheriting member).
 * @param {import("pg").Client} klien an open client (the deploy login); no transaction is open
 * @param {{ loginFungsi: string, grup?: string, peranAdmin?: string | null, loginLain?: string[],
 *           cetak?: (b: string) => void }} o
 *   loginFungsi: route C's database login (cloud: "pos-fungsi@<project>.iam")
 *   peranAdmin: role to SET ROLE to for CREATE ROLE / GRANT (cloud: cloudsqlsuperuser; null: the session user)
 *   loginLain: other login roles that get the 8.2 settings when they exist (the writer role, SQL Connect's agent)
 * @returns {Promise<{ dibuat: boolean, peringatan: string[] }>}
 */
export async function siapkanPeranFungsi(klien, o) {
  const grup = o.grup ?? GRUP_FUNGSI;
  const cetak = o.cetak ?? ((b) => console.log(b));
  const id = (/** @type {string} */ s) => klien.escapeIdentifier(s);
  const lit = (/** @type {string} */ s) => klien.escapeLiteral(s);
  const peringatan = [];
  let dibuat = false;

  const self = await klien.query(`SELECT current_setting('createrole_self_grant', true) AS s`);
  if (/inherit/i.test(String(self.rows[0].s ?? ""))) {
    throw new Error(`createrole_self_grant is '${self.rows[0].s}': it must not include inherit (decision 169)`);
  }

  await klien.query("BEGIN");
  try {
    await klien.query("SET LOCAL lock_timeout = '5s'");
    const ada = async (/** @type {string} */ r) =>
      (await klien.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [r])).rowCount === 1;
    if (!(await ada(o.loginFungsi))) {
      throw new Error(`database login ${JSON.stringify(o.loginFungsi)} does not exist (the step creates it with gcloud sql users create first)`);
    }
    if (o.peranAdmin) await klien.query(`SET LOCAL ROLE ${id(o.peranAdmin)}`);
    if (!(await ada(grup))) {
      await klien.query(`CREATE ROLE ${id(grup)} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE`);
      dibuat = true;
      cetak(`  created role ${grup} (NOLOGIN)`);
    } else {
      cetak(`  role ${grup} exists`);
    }
    const sudah = await klien.query("SELECT pg_has_role($1, $2, 'USAGE') AS h", [o.loginFungsi, grup]);
    if (!sudah.rows[0].h) {
      await klien.query(`GRANT ${id(grup)} TO ${id(o.loginFungsi)} WITH INHERIT TRUE`);
      cetak(`  granted ${grup} to ${o.loginFungsi} (inherit)`);
    } else {
      cetak(`  ${o.loginFungsi} already inherits ${grup}`);
    }
    // 8.2: the settings apply when a session logs in as the role, so they go on the login roles.
    // [Not checked on Cloud SQL] whether its admin role may ALTER a login it did not create: a refusal is
    // a warning (savepoint), not a failed release; the fallback of 8.2 (SET LOCAL in _proses_aksi) stays open.
    for (const login of [o.loginFungsi, ...(o.loginLain ?? [])]) {
      if (!(await ada(login))) continue;
      for (const [k, v] of SETELAN_PERAN) {
        await klien.query("SAVEPOINT setelan");
        try {
          await klien.query(`ALTER ROLE ${id(login)} SET ${k} = ${lit(v)}`);
          await klien.query("RELEASE SAVEPOINT setelan");
        } catch (err) {
          await klien.query("ROLLBACK TO SAVEPOINT setelan");
          const p = `ALTER ROLE ${login} SET ${k} refused: ${/** @type {Error} */ (err).message}`;
          peringatan.push(p);
          cetak(`  WARNING: ${p}`);
        }
      }
    }
    if (o.peranAdmin) await klien.query("RESET ROLE");
    const cek = await klien.query(
      `SELECT pg_has_role($1, $2, 'USAGE') AS fungsi,
              (SELECT rolsuper FROM pg_roles WHERE rolname = session_user) AS super,
              pg_has_role(session_user, $2, 'USAGE') AS sesi`,
      [o.loginFungsi, grup],
    );
    const c = cek.rows[0];
    if (!c.fungsi) throw new Error(`${o.loginFungsi} does not inherit ${grup} after the grant`);
    if (!c.super && c.sesi) {
      throw new Error(`the setup login inherits ${grup}: its actions would be labelled route C (decision 169)`);
    }
    await klien.query("COMMIT");
  } catch (err) {
    await klien.query("ROLLBACK").catch(() => {});
    throw err;
  }
  return { dibuat, peringatan };
}

/**
 * The database half of the smoke test (step 5): periksa_aturan ok, route C's login set up, no time-shifted
 * entry on production. Returns the list of failures (empty = pass).
 * @param {import("pg").Client} klien
 * @param {{ lingkungan: string, loginFungsi: string | null, grup?: string }} o
 */
export async function asapDb(klien, o) {
  const gagal = [];
  const grup = o.grup ?? GRUP_FUNGSI;
  const ada = await klien.query("SELECT to_regprocedure('periksa_aturan(text)') IS NOT NULL AS ada");
  if (!ada.rows[0].ada) return ["periksa_aturan(text) does not exist"];
  const p = await klien.query("SELECT periksa_aturan($1) AS h", [o.lingkungan]);
  if (p.rows[0].h?.ok !== true) gagal.push(`periksa_aturan('${o.lingkungan}') not ok: ${JSON.stringify(p.rows[0].h?.hilang)}`);
  const adaPada = (await klien.query("SELECT count(*)::int AS n FROM pg_proc WHERE proname = '_jalankan_aksi_pada'")).rows[0].n > 0;
  if (o.lingkungan === "produksi" && adaPada) gagal.push("_jalankan_aksi_pada exists on produksi");
  const m = await klien.query("SELECT count(*)::int AS n FROM _migrasi_sql WHERE nama LIKE 'latihan/%'");
  if (o.lingkungan === "produksi" && m.rows[0].n > 0) gagal.push("db/latihan files are recorded in _migrasi_sql on produksi");
  if (o.loginFungsi) {
    const r = await klien.query(
      `SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = $2) AS grup,
              EXISTS (SELECT 1 FROM pg_roles WHERE rolname = $1) AS login`,
      [o.loginFungsi, grup],
    );
    if (!r.rows[0].grup) gagal.push(`role ${grup} does not exist`);
    else if (!r.rows[0].login) gagal.push(`login ${o.loginFungsi} does not exist`);
    else {
      const h = await klien.query(
        `SELECT pg_has_role($1, $2, 'USAGE') AS anggota,
                has_function_privilege($1, 'jalankan_aksi(text, text, uuid, uuid, jsonb)', 'EXECUTE') AS boleh`,
        [o.loginFungsi, grup],
      );
      if (!h.rows[0].anggota) gagal.push(`${o.loginFungsi} does not inherit ${grup}`);
      if (!h.rows[0].boleh) gagal.push(`${o.loginFungsi} cannot execute jalankan_aksi`);
    }
  }
  return gagal;
}

/**
 * The HTTP half of the smoke test: a callable function called WITHOUT a sign-in must answer the
 * callable protocol's UNAUTHENTICATED (our handler's MASUK_DULU), which proves it is deployed, public to
 * call (as a callable must be) and running our code. A function named in ASAP_HARAP (by the URL's last part)
 * must give that answer instead. Returns null on pass, else the reason.
 * @param {string} url
 * @param {typeof fetch} [ambil]
 */
export async function asapCallable(url, ambil = fetch) {
  const harap = ASAP_HARAP[url.split("/").pop() ?? ""] ?? { http: 401, status: "UNAUTHENTICATED" };
  let r;
  try {
    r = await ambil(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ data: {} }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (err) {
    return `no answer from ${url}: ${/** @type {Error} */ (err).message}`;
  }
  const teks = await r.text();
  let j = null;
  try {
    j = JSON.parse(teks);
  } catch {
    /* not JSON */
  }
  const status = j?.error?.status;
  if (r.status === harap.http && status === harap.status && (harap.pesan === undefined || j?.error?.message === harap.pesan)) return null;
  if (r.status === 403 && !j) return `${url}: HTTP 403 from Google before our code ran (the function is not public to call; organization rule iam.allowedPolicyMemberDomains?)`;
  return `${url}: expected HTTP ${harap.http} ${harap.status}${harap.pesan ? ` ${harap.pesan}` : ""}, got HTTP ${r.status} ${status ?? teks.slice(0, 120).replace(/\s+/g, " ")}`;
}

/**
 * The hosting half of the smoke test: the app page and its manifest are served.
 * @param {string} urlDasar e.g. https://<project>.web.app
 * @param {typeof fetch} [ambil]
 */
export async function asapHosting(urlDasar, ambil = fetch) {
  const gagal = [];
  for (const [jalan, tanda] of [["/", '<div id="root">'], ["/manifest.webmanifest", '"POS Kasir"'], ["/hitung", '<div id="root">']]) {
    try {
      const r = await ambil(urlDasar + jalan, { signal: AbortSignal.timeout(30_000) });
      const t = await r.text();
      if (r.status !== 200 || !t.includes(tanda)) gagal.push(`${urlDasar}${jalan}: HTTP ${r.status}, ${t.includes(tanda) ? "" : `no ${tanda}`}`);
    } catch (err) {
      gagal.push(`${urlDasar}${jalan}: ${/** @type {Error} */ (err).message}`);
    }
  }
  return gagal;
}

/**
 * Non-secret environment file for the functions at deploy (firebase-functions reads functions/.env.<alias>):
 * the Cloud SQL instance and route C's IAM database user (functions/src/db.ts).
 * @param {string} proyek
 */
export function isiEnvFungsi(proyek) {
  const n = nama(proyek);
  return [
    "# Written by tools/rilis.mjs siapkan-fungsi during a release. Not confidential; never commit (.env.* is git-ignored).",
    `POS_SQL_INSTANCE=${n.instance}`,
    `POS_SQL_USER=${n.dbFungsi}`,
    `POS_SQL_DB=${DATABASE}`,
    "",
  ].join("\n");
}

/**
 * Picks the web app "kasir" (job 2 A5) from `firebase apps:list WEB --json` output.
 * @param {unknown} jawaban parsed JSON
 */
export function pilihAppWeb(jawaban) {
  const daftar = /** @type {any} */ (jawaban)?.result;
  if (!Array.isArray(daftar)) throw new Error("apps:list gave no result list");
  const kasir = daftar.filter((a) => a?.displayName === "kasir" && a?.platform === "WEB");
  if (kasir.length !== 1) throw new Error(`expected exactly one WEB app named "kasir", found ${kasir.length} (job 2 step A5)`);
  return String(kasir[0].appId);
}

/**
 * The VITE_ variables of the production web build from `firebase apps:sdkconfig WEB <appId> --json`.
 * The web config is not a secret (it ships in every page), but it is still never printed by the tools.
 * @param {unknown} jawaban parsed JSON
 * @param {string} proyek expected project id
 * @param {string} rute 7.5 route: B (preferred), A, A_DML or C
 */
export function varWeb(jawaban, proyek, rute) {
  const k = /** @type {any} */ (jawaban)?.result?.sdkConfig;
  if (!k || typeof k !== "object") throw new Error("apps:sdkconfig gave no sdkConfig");
  if (k.projectId !== proyek) throw new Error(`apps:sdkconfig is for project ${k.projectId}, not ${proyek}`);
  for (const f of ["apiKey", "appId", "authDomain"]) {
    if (typeof k[f] !== "string" || !k[f]) throw new Error(`apps:sdkconfig has no ${f}`);
  }
  if (!["A", "A_DML", "B", "C"].includes(rute)) throw new Error(`--rute must be A, A_DML, B or C (got ${rute})`);
  return {
    VITE_FIREBASE_API_KEY: k.apiKey,
    VITE_FIREBASE_AUTH_DOMAIN: k.authDomain,
    VITE_FIREBASE_PROJECT_ID: k.projectId,
    VITE_FIREBASE_APP_ID: k.appId,
    VITE_RUTE: rute,
    // [rev 3.56] Always the real backend: these values go on top of the machine's environment, so a VITE_ADAPTER=palsu
    // left there (the fake backend of demos and of `npm run uji:web`) can never reach a released build.
    VITE_ADAPTER: "firebase",
  };
}
