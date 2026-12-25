// tools/rilis.mjs, the release steps (spec 1.5, 7.3, 11.1; rev 3.8), with fake gcloud and firebase
// (tools/uji/palsu) and, for the SQL steps' --cloud path, the local server through POS_SQL_PALSU_URL with
// local roles named like the cloud ones. Nothing reaches Google. Invented data only.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { bukaKlien, gantiDb, hapusDatabase, urlDb } from "../lib/koneksi.mjs";
import {
  argsDeploy,
  argsMigrasi,
  asapCallable,
  asapHosting,
  FUNGSI_CALLABLE,
  idProyek,
  isiEnvFungsi,
  nama,
  pilihAppWeb,
  setelanKurang,
  varWeb,
} from "../lib/rilis.mjs";
import { periksaBuildWeb, tolakMulaiRilis } from "../rilis.mjs";
import { pastikanPepperEmu } from "../emu.mjs";
import { AKAR, folderSementara, jalankanAlat, siapkanServer } from "./bantu.mjs";

const PALSU = path.join(AKAR, "tools", "uji", "palsu");
const LAT = idProyek("latihan");
const PROD = idProyek("produksi");
const N = nama(LAT);

let kerja;
before(() => {
  kerja = folderSementara("rilis");
});
after(() => {
  fs.rmSync(kerja, { recursive: true, force: true });
});

let nomorSkenario = 0;
/**
 * Runs one step with the fakes answering by the given rules; returns the result and the calls made.
 * @param {string[]} args
 * @param {{ nama: string, cocok: string, jawaban: { keluar?: string, galat?: string, status?: number }[] }[]} aturan
 * @param {NodeJS.ProcessEnv} [env]
 */
function langkah(args, aturan, env = {}) {
  const skenario = path.join(kerja, `skenario-${++nomorSkenario}.json`);
  const log = path.join(kerja, `log-${nomorSkenario}.txt`);
  fs.writeFileSync(skenario, JSON.stringify(aturan));
  fs.writeFileSync(log, "");
  const h = jalankanAlat("tools/rilis.mjs", args, {
    POS_FIREBASE_BIN: path.join(PALSU, "firebase"),
    POS_GCLOUD_BIN: path.join(PALSU, "gcloud"),
    FAKE_SKENARIO: skenario,
    FAKE_LOG: log,
    GITHUB_ACTIONS: "",
    GITHUB_STEP_SUMMARY: "",
    POS_TUNGGU_SKEMA_DETIK: "0",
    ...env,
  });
  const panggilan = fs.readFileSync(log, "utf8").split("\n").filter(Boolean);
  return { ...h, panggilan };
}

const g = (cocok, ...jawaban) => ({ nama: "gcloud", cocok, jawaban: jawaban.length ? jawaban : [{}] });
const f = (cocok, ...jawaban) => ({ nama: "firebase", cocok, jawaban: jawaban.length ? jawaban : [{}] });
const NOMOR = g("^projects describe .*--format=value\\(projectNumber\\)", { keluar: "438077257381\n" });
const ikatan = (peran, anggota) => ({ role: peran, members: [anggota] });

describe("names (spec 1.2) and fixed command lines (spec 1.5)", () => {
  it("project ids come from .firebaserc; the cloud names follow them", () => {
    assert.equal(LAT, "indo-hpl-pos-latihan");
    assert.equal(PROD, "kasir-toko-ih");
    assert.equal(N.instance, "indo-hpl-pos-latihan:asia-southeast2:pos-instance");
    assert.equal(N.dbDeploy, "github-deploy@indo-hpl-pos-latihan.iam");
    assert.equal(N.dbFungsi, "pos-fungsi@indo-hpl-pos-latihan.iam");
    assert.equal(N.urlFungsi("aksiPos"), "https://asia-southeast2-indo-hpl-pos-latihan.cloudfunctions.net/aksiPos");
    assert.throws(() => idProyek("lokal"), /must be one of/);
  });

  it("step 1 and step 3 never carry --force, and are non-interactive", () => {
    assert.deepEqual(argsMigrasi("produksi"), ["dataconnect:sql:migrate", "--project", "produksi", "--non-interactive"]);
    assert.deepEqual(argsDeploy("produksi"), ["deploy", "--only", "dataconnect,functions,hosting", "--project", "produksi", "--non-interactive"]);
  });

  it("the functions' environment file holds the instance and route C's IAM user, nothing secret", () => {
    const t = isiEnvFungsi(LAT);
    assert.match(t, /^POS_SQL_INSTANCE=indo-hpl-pos-latihan:asia-southeast2:pos-instance$/m);
    assert.match(t, /^POS_SQL_USER=pos-fungsi@indo-hpl-pos-latihan\.iam$/m);
    assert.match(t, /^POS_SQL_DB=posdb$/m);
    assert.doesNotMatch(t, /PEPPER|KEY|PASSWORD|SECRET/i);
  });
});

describe("cek-jam: production starts before 06:00 or from 18:00 WIB", () => {
  const w = (iso) => new Date(iso);
  it("05:59 allowed, 06:00 and 17:59 refused, 18:00 allowed; darurat and latihan always allowed", () => {
    assert.equal(tolakMulaiRilis({ lingkungan: "produksi", darurat: false, waktu: w("2026-12-17T22:59:00Z") }), null);
    assert.match(tolakMulaiRilis({ lingkungan: "produksi", darurat: false, waktu: w("2026-12-17T23:00:00Z") }), /06:xx WIB/);
    assert.match(tolakMulaiRilis({ lingkungan: "produksi", darurat: false, waktu: w("2026-12-18T10:59:00Z") }), /17:xx WIB/);
    assert.equal(tolakMulaiRilis({ lingkungan: "produksi", darurat: false, waktu: w("2026-12-18T11:00:00Z") }), null);
    assert.equal(tolakMulaiRilis({ lingkungan: "produksi", darurat: true, waktu: w("2026-12-18T05:00:00Z") }), null);
    assert.equal(tolakMulaiRilis({ lingkungan: "latihan", darurat: false, waktu: w("2026-12-18T05:00:00Z") }), null);
  });

  it("the CLI step refuses at 10:00 WIB and allows with --darurat; it calls nothing", () => {
    const siang = { POS_WAKTU_UJI: "2026-12-18T03:00:00Z" };
    const a = langkah(["cek-jam", "--lingkungan", "produksi"], [], siang);
    assert.equal(a.status, 1);
    assert.match(a.galat, /10:xx WIB/);
    const b = langkah(["cek-jam", "--lingkungan", "produksi", "--darurat"], [], siang);
    assert.equal(b.status, 0, b.semua);
    assert.deepEqual([...a.panggilan, ...b.panggilan], []);
  });

  it("an unknown lingkungan is refused before anything runs", () => {
    const h = langkah(["migrasi", "--lingkungan", "lokal"], []);
    assert.equal(h.status, 1);
    assert.match(h.galat, /must be one of latihan, produksi/);
    assert.deepEqual(h.panggilan, []);
  });
});

describe("prasyarat: the owner's one-time grants", () => {
  const kebijakanLengkap = JSON.stringify({
    bindings: [
      ikatan("roles/cloudsql.client", `serviceAccount:${N.emailFungsi}`),
      ikatan("roles/cloudsql.instanceUser", `serviceAccount:${N.emailFungsi}`),
      ikatan("roles/firebasedataconnect.dataAdmin", `serviceAccount:${N.emailFungsi}`),
      ikatan("roles/cloudbuild.builds.builder", "serviceAccount:438077257381-compute@developer.gserviceaccount.com"),
    ],
  });
  const rahasiaBoleh = JSON.stringify({ bindings: [ikatan("roles/secretmanager.secretAccessor", `serviceAccount:${N.emailFungsi}`)] });

  it("all in place: passes, and only reads (describe, versions describe, get-iam-policy)", () => {
    const h = langkah(["prasyarat", "--lingkungan", "latihan"], [
      NOMOR,
      g("^iam service-accounts describe pos-fungsi@indo-hpl-pos-latihan", { keluar: `${N.emailFungsi}\n` }),
      g("^secrets describe PEPPER_PIN", { keluar: "projects/1/secrets/PEPPER_PIN\n" }),
      g("^secrets versions describe latest --secret=PEPPER_PIN", { keluar: "ENABLED\n" }),
      g("^secrets get-iam-policy PEPPER_PIN", { keluar: rahasiaBoleh }),
      g("^secrets describe PEPPER_TAUTAN", { keluar: "projects/1/secrets/PEPPER_TAUTAN\n" }),
      g("^secrets versions describe latest --secret=PEPPER_TAUTAN", { keluar: "ENABLED\n" }),
      g("^secrets get-iam-policy PEPPER_TAUTAN", { keluar: rahasiaBoleh }),
      g("^secrets describe ANTHROPIC_API_KEY", { keluar: "projects/1/secrets/ANTHROPIC_API_KEY\n" }),
      g("^secrets versions describe latest --secret=ANTHROPIC_API_KEY", { keluar: "ENABLED\n" }),
      g("^secrets get-iam-policy ANTHROPIC_API_KEY", { keluar: rahasiaBoleh }),
      g("^projects get-iam-policy indo-hpl-pos-latihan", { keluar: kebijakanLengkap }),
    ]);
    assert.equal(h.status, 0, h.semua);
    for (const p of h.panggilan) assert.match(p, /^gcloud\t(projects describe|iam service-accounts describe|secrets describe|secrets versions describe|secrets get-iam-policy|projects get-iam-policy) .* --quiet$/);
  });

  it("missing account, unreadable secret and a missing build role: fails listing each with the guide's block", () => {
    const h = langkah(["prasyarat", "--lingkungan", "latihan"], [
      NOMOR,
      g("^iam service-accounts describe", { status: 1, galat: "NOT_FOUND" }),
      g("^secrets describe PEPPER_PIN", { status: 1, galat: "PERMISSION_DENIED" }),
      g("^secrets describe PEPPER_TAUTAN", { status: 1, galat: "NOT_FOUND" }),
      g("^secrets describe ANTHROPIC_API_KEY", { status: 1, galat: "NOT_FOUND" }),
      g("^projects get-iam-policy", { keluar: JSON.stringify({ bindings: [] }) }),
    ]);
    assert.equal(h.status, 1);
    assert.match(h.galat, /pos-fungsi@indo-hpl-pos-latihan\.iam\.gserviceaccount\.com does not exist .*block 1/);
    assert.match(h.galat, /secret PEPPER_PIN does not exist, or github-deploy cannot see it/);
    assert.match(h.galat, /secret PEPPER_TAUTAN does not exist, or github-deploy cannot see it/);
    assert.match(h.galat, /secret ANTHROPIC_API_KEY does not exist, or github-deploy cannot see it/);
    assert.match(h.galat, /lacks roles\/cloudsql\.client/);
    assert.match(h.galat, /lacks roles\/cloudbuild\.builds\.builder .*block 2/);
  });

  it("a secret pos-fungsi may not read is reported (block 4)", () => {
    const h = langkah(["prasyarat", "--lingkungan", "latihan"], [
      NOMOR,
      g("^iam service-accounts describe", { keluar: "x\n" }),
      g("^secrets describe PEPPER_PIN", { keluar: "x\n" }),
      g("^secrets versions describe latest --secret=PEPPER_PIN", { keluar: "ENABLED\n" }),
      g("^secrets get-iam-policy PEPPER_PIN", { keluar: "{}" }),
      g("^secrets describe PEPPER_TAUTAN", { keluar: "x\n" }),
      g("^secrets versions describe latest --secret=PEPPER_TAUTAN", { keluar: "ENABLED\n" }),
      g("^secrets get-iam-policy PEPPER_TAUTAN", { keluar: rahasiaBoleh }),
      g("^secrets describe ANTHROPIC_API_KEY", { keluar: "x\n" }),
      g("^secrets versions describe latest --secret=ANTHROPIC_API_KEY", { keluar: "ENABLED\n" }),
      g("^secrets get-iam-policy ANTHROPIC_API_KEY", { keluar: rahasiaBoleh }),
      g("^projects get-iam-policy", { keluar: kebijakanLengkap }),
    ]);
    assert.equal(h.status, 1);
    assert.match(h.galat, /may not read secret PEPPER_PIN .*block 4/);
    assert.doesNotMatch(h.galat, /PEPPER_TAUTAN|ANTHROPIC_API_KEY/);
  });

  it("[rev 3.13 review] the count assistant's key must exist too: without it `firebase deploy` would fail for every function", () => {
    const h = langkah(["prasyarat", "--lingkungan", "latihan"], [
      NOMOR,
      g("^iam service-accounts describe", { keluar: "x\n" }),
      g("^secrets describe PEPPER_PIN", { keluar: "x\n" }),
      g("^secrets versions describe latest --secret=PEPPER_PIN", { keluar: "ENABLED\n" }),
      g("^secrets get-iam-policy PEPPER_PIN", { keluar: rahasiaBoleh }),
      g("^secrets describe PEPPER_TAUTAN", { keluar: "x\n" }),
      g("^secrets versions describe latest --secret=PEPPER_TAUTAN", { keluar: "ENABLED\n" }),
      g("^secrets get-iam-policy PEPPER_TAUTAN", { keluar: rahasiaBoleh }),
      g("^secrets describe ANTHROPIC_API_KEY", { status: 1, galat: "NOT_FOUND" }),
      g("^projects get-iam-policy", { keluar: kebijakanLengkap }),
    ]);
    assert.equal(h.status, 1);
    assert.match(h.galat, /secret ANTHROPIC_API_KEY does not exist, or github-deploy cannot see it/);
    assert.doesNotMatch(h.galat, /PEPPER/);
  });
  it("[rev 3.13 review] a secret that exists but has no version, or whose latest is not ENABLED, is reported: `firebase deploy` would fail", () => {
    const h = langkah(["prasyarat", "--lingkungan", "latihan"], [
      NOMOR,
      g("^iam service-accounts describe", { keluar: "x\n" }),
      g("^secrets describe PEPPER_PIN", { keluar: "x\n" }),
      g("^secrets versions describe latest --secret=PEPPER_PIN", { keluar: "ENABLED\n" }),
      g("^secrets get-iam-policy PEPPER_PIN", { keluar: rahasiaBoleh }),
      g("^secrets describe PEPPER_TAUTAN", { keluar: "x\n" }),
      g("^secrets versions describe latest --secret=PEPPER_TAUTAN", { keluar: "DISABLED\n" }),
      g("^secrets get-iam-policy PEPPER_TAUTAN", { keluar: rahasiaBoleh }),
      g("^secrets describe ANTHROPIC_API_KEY", { keluar: "x\n" }),
      g("^secrets versions describe latest --secret=ANTHROPIC_API_KEY", { status: 1, galat: "NOT_FOUND: Secret [x] has no versions" }),
      g("^secrets get-iam-policy ANTHROPIC_API_KEY", { keluar: rahasiaBoleh }),
      g("^projects get-iam-policy", { keluar: kebijakanLengkap }),
    ]);
    assert.equal(h.status, 1);
    assert.match(h.galat, /latest version of secret PEPPER_TAUTAN is DISABLED, not ENABLED .*block 4\)/);
    assert.match(h.galat, /secret ANTHROPIC_API_KEY has no readable version.*block 4b\)/);
    assert.doesNotMatch(h.galat, /PEPPER_PIN/);
  });

  it("[rev 3.13 review] the key's problems point to block 4b, not 3 or 4", () => {
    const h = langkah(["prasyarat", "--lingkungan", "latihan"], [
      NOMOR,
      g("^iam service-accounts describe", { keluar: "x\n" }),
      g("^secrets describe PEPPER_PIN", { keluar: "x\n" }),
      g("^secrets versions describe latest --secret=PEPPER_PIN", { keluar: "ENABLED\n" }),
      g("^secrets get-iam-policy PEPPER_PIN", { keluar: rahasiaBoleh }),
      g("^secrets describe PEPPER_TAUTAN", { keluar: "x\n" }),
      g("^secrets versions describe latest --secret=PEPPER_TAUTAN", { keluar: "ENABLED\n" }),
      g("^secrets get-iam-policy PEPPER_TAUTAN", { keluar: rahasiaBoleh }),
      g("^secrets describe ANTHROPIC_API_KEY", { status: 1, galat: "NOT_FOUND" }),
      g("^projects get-iam-policy", { keluar: kebijakanLengkap }),
    ]);
    assert.equal(h.status, 1);
    assert.match(h.galat, /secret ANTHROPIC_API_KEY does not exist, or github-deploy cannot see it .*blocks 3 and 4b\)/);
    const k = langkah(["prasyarat", "--lingkungan", "latihan"], [
      NOMOR,
      g("^iam service-accounts describe", { keluar: "x\n" }),
      g("^secrets describe PEPPER_PIN", { keluar: "x\n" }),
      g("^secrets versions describe latest --secret=PEPPER_PIN", { keluar: "ENABLED\n" }),
      g("^secrets get-iam-policy PEPPER_PIN", { keluar: rahasiaBoleh }),
      g("^secrets describe PEPPER_TAUTAN", { keluar: "x\n" }),
      g("^secrets versions describe latest --secret=PEPPER_TAUTAN", { keluar: "ENABLED\n" }),
      g("^secrets get-iam-policy PEPPER_TAUTAN", { keluar: rahasiaBoleh }),
      g("^secrets describe ANTHROPIC_API_KEY", { keluar: "x\n" }),
      g("^secrets versions describe latest --secret=ANTHROPIC_API_KEY", { keluar: "ENABLED\n" }),
      g("^secrets get-iam-policy ANTHROPIC_API_KEY", { keluar: "{}" }),
      g("^projects get-iam-policy", { keluar: kebijakanLengkap }),
    ]);
    assert.equal(k.status, 1);
    assert.match(k.galat, /may not read secret ANTHROPIC_API_KEY .*block 4b\)/);
  });
});

/** Settings as Google returns them (numbers of int64 type are strings). BARU: right after firebase-tools creates the instance. */
const BARU = { tier: "db-f1-micro", edition: "ENTERPRISE", dataDiskSizeGb: "10", storageAutoResize: false, backupConfiguration: { enabled: false, startTime: "03:00" } };
const LENGKAP = {
  ...BARU,
  storageAutoResize: true,
  storageAutoResizeLimit: "50",
  deletionProtectionEnabled: true,
  retainBackupsOnDelete: true,
  finalBackupConfig: { enabled: true, retentionDays: 30 },
  maintenanceWindow: { day: 6, hour: 20 },
  backupConfiguration: {
    enabled: true,
    startTime: "18:00",
    location: "asia-southeast2",
    pointInTimeRecoveryEnabled: true,
    transactionLogRetentionDays: 7,
    backupRetentionSettings: { retainedBackups: 7, retentionUnit: "COUNT" },
  },
};
const setelan = (settings) => ({ keluar: JSON.stringify({ state: "RUNNABLE", region: "asia-southeast2", settings }) });

describe("pastikan-instance: the production database is never used without backups", () => {
  const RUNNABLE = g("^sql instances list", { keluar: JSON.stringify([{ name: "pos-instance", state: "RUNNABLE", region: "asia-southeast2", databaseVersion: "POSTGRES_18" }]) });
  const PATCH = "^(beta )?sql instances patch";
  const jalan = (lingkungan, ...aturan) => {
    const berkas = path.join(kerja, `ringkasan-${nomorSkenario + 1}.md`);
    fs.writeFileSync(berkas, "");
    const h = langkah(["pastikan-instance", "--lingkungan", lingkungan], [RUNNABLE, ...aturan], { POS_TUNGGU_JEDA_DETIK: "0", GITHUB_STEP_SUMMARY: berkas });
    return { ...h, patch: h.panggilan.filter((p) => / patch /.test(p)), ringkasan: fs.readFileSync(berkas, "utf8") };
  };

  const TAHAP1 = { ...LENGKAP, storageAutoResizeLimit: "0", backupConfiguration: { ...LENGKAP.backupConfiguration, pointInTimeRecoveryEnabled: false, transactionLogRetentionDays: 0 } };
  const TAHAP2 = { ...LENGKAP, storageAutoResizeLimit: "0" };
  const PATCH1 = "gcloud\tsql instances patch pos-instance --project=kasir-toko-ih"
    + " --backup-start-time=18:00 --backup-location=asia-southeast2 --retained-backups-count=7 --deletion-protection --retain-backups-on-delete"
    + " --final-backup --final-backup-retention-days=30 --storage-auto-increase --maintenance-window-day=SAT --maintenance-window-hour=20 --quiet";
  const PATCH2 = "gcloud\tsql instances patch pos-instance --project=kasir-toko-ih --enable-point-in-time-recovery --retained-transaction-log-days=7 --quiet";
  const PATCH3 = "gcloud\tbeta sql instances patch pos-instance --project=kasir-toko-ih --storage-auto-increase-limit=50 --quiet";

  it("a new instance: the backups first, then point-in-time recovery, then the disk limit; each read back", () => {
    const h = jalan("produksi", g("^sql instances describe pos-instance", setelan(BARU), setelan(TAHAP1), setelan(TAHAP2), setelan(LENGKAP)), g(PATCH));
    assert.equal(h.status, 0, h.semua);
    // hours are UTC (18:00 = 01:00 WIB; Saturday 20:00 = Sunday 03:00 WIB)
    assert.deepEqual(h.patch, [PATCH1, PATCH2, PATCH3]);
    const urut = h.panggilan.map((p) => p.match(/list|describe|patch/)[0]);
    assert.deepEqual(urut, ["list", "describe", ...["patch", "list", "describe"], ...["patch", "list", "describe"], ...["patch", "list", "describe"]]);
    assert.match(h.ringkasan, /read back: daily backup[^]*read back: point-in-time recovery[^]*read back: disk limit/);
  });

  it("Google refuses point-in-time recovery: the backups are on all the same, and the release stops", () => {
    const h = jalan("produksi", g("^sql instances describe", setelan(BARU), setelan(TAHAP1)), g("patch .*--enable-point-in-time-recovery", { status: 1, galat: "HTTPError 400: not supported for this tier" }), g(PATCH));
    assert.equal(h.status, 1);
    assert.deepEqual(h.patch, [PATCH1, PATCH2]);
    assert.match(h.galat, /not supported for this tier/);
    assert.match(h.ringkasan, /STOPPED[^]*daily backups and the deletion protection ARE on/);
  });

  it("the disk limit cannot be set (no beta command on the runner): said in the summary, the release goes on", () => {
    const h = jalan("produksi", g("^sql instances describe", setelan(TAHAP2)), g("^beta ", { status: 1, galat: "gcloud components: beta is not installed" }), g(PATCH));
    assert.equal(h.status, 0, h.semua);
    assert.deepEqual(h.patch, [PATCH3]);
    assert.match(h.ringkasan, /NOT set: disk limit 50 GB/);
    assert.doesNotMatch(h.ringkasan, /STOPPED/);
  });

  it("another operation is running (the nightly backup): asks again until Google accepts", () => {
    const sibuk = { status: 1, galat: "ERROR: (gcloud.sql.instances.patch) HTTPError 409: Operation failed because another operation was already in progress." };
    const h = jalan("produksi", g("^sql instances describe", setelan({ ...LENGKAP, deletionProtectionEnabled: false }), setelan(LENGKAP)), g(PATCH, sibuk, sibuk, {}));
    assert.equal(h.status, 0, h.semua);
    assert.equal(h.patch.length, 3);
    assert.doesNotMatch(h.ringkasan, /STOPPED/);
  });

  it("gcloud stops watching a slow change after 10 minutes: its operation is waited for, nothing is sent twice", () => {
    const lama = { status: 1, galat: "ERROR: (gcloud.sql.instances.patch) Operation https://sqladmin.googleapis.com/sql/v1beta4/projects/kasir-toko-ih/operations/ab-12 is taking longer than expected. You can continue waiting" };
    const h = jalan("produksi", g("^sql instances describe", setelan({ ...LENGKAP, deletionProtectionEnabled: false }), setelan(LENGKAP)), g(PATCH, lama), g("^sql operations wait ab-12 ", {}));
    assert.equal(h.status, 0, h.semua);
    assert.equal(h.patch.length, 1);
    const gagal = jalan("produksi", g("^sql instances describe", setelan({ ...LENGKAP, deletionProtectionEnabled: false })), g(PATCH, lama), g("^sql operations wait ab-12 ", { status: 1, galat: "failed" }));
    assert.notEqual(gagal.status, 0);
    assert.match(gagal.ringkasan, /STOPPED/);
  });

  it("gcloud shows no settings: the release stops and nothing is sent", () => {
    for (const jawab of [{ keluar: "" }, { keluar: "{}" }]) {
      const h = jalan("produksi", g("^sql instances describe", jawab), g(PATCH));
      assert.equal(h.status, 1);
      if (jawab.keluar) assert.match(h.galat, /did not show the settings/);
      assert.deepEqual(h.patch, []);
    }
  });

  it("everything on: no patch, because point-in-time recovery restarts the instance", () => {
    const h = jalan("produksi", g("^sql instances describe", setelan(LENGKAP)));
    assert.equal(h.status, 0, h.semua);
    assert.deepEqual(h.patch, []);
    assert.match(h.ringkasan, /produksi: .*nothing changed/);
  });

  it("only what is missing is sent", () => {
    const h = jalan("produksi", g("^sql instances describe", setelan({ ...LENGKAP, deletionProtectionEnabled: false }), setelan(LENGKAP)), g(PATCH));
    assert.equal(h.status, 0, h.semua);
    assert.deepEqual(h.patch, ["gcloud\tsql instances patch pos-instance --project=kasir-toko-ih --deletion-protection --quiet"]);
  });

  it("the patch is accepted but a setting is still off on the read-back: the release stops and names it", () => {
    const tanpa = { ...LENGKAP, backupConfiguration: { ...LENGKAP.backupConfiguration, pointInTimeRecoveryEnabled: false } };
    const h = jalan("produksi", g("^sql instances describe", setelan(tanpa)), g(PATCH));
    assert.equal(h.status, 1);
    assert.match(h.galat, /still off.*point-in-time recovery/s);
    assert.doesNotMatch(h.galat, /deletion protection/);
    assert.equal(h.patch.length, 1);
    assert.match(h.ringkasan, /STOPPED/);
  });

  it("Google refuses the patch: the release stops with Google's reason", () => {
    const h = jalan("produksi", g("^sql instances describe", setelan(BARU)), g(PATCH, { status: 1, galat: "HTTPError 400: not supported for this tier" }));
    assert.equal(h.status, 1);
    assert.match(h.galat, /not supported for this tier/);
    assert.match(h.ringkasan, /STOPPED/);
  });

  it("latihan: no patch is ever sent, whatever its settings (backups would end the free trial)", () => {
    for (const s of [BARU, LENGKAP]) {
      const h = jalan("latihan", g("^sql instances describe", setelan(s)), g(PATCH));
      assert.equal(h.status, 0, h.semua);
      assert.deepEqual(h.patch, []);
    }
  });

  it("stronger settings the owner chose are kept", () => {
    const kuat = {
      ...LENGKAP,
      storageAutoResizeLimit: "100",
      finalBackupConfig: { enabled: true, retentionDays: 90 },
      maintenanceWindow: { day: 6, hour: 21 },
      backupConfiguration: { ...LENGKAP.backupConfiguration, startTime: "20:30", transactionLogRetentionDays: 14, backupRetentionSettings: { retainedBackups: 30 } },
    };
    assert.deepEqual(setelanKurang({ settings: kuat }), []);
    const h = jalan("produksi", g("^sql instances describe", setelan({ ...kuat, retainBackupsOnDelete: false }), setelan(kuat)), g(PATCH));
    assert.equal(h.status, 0, h.semua);
    assert.deepEqual(h.patch, ["gcloud\tsql instances patch pos-instance --project=kasir-toko-ih --retain-backups-on-delete --quiet"]);
  });

  it("setelanKurang at the edges: quiet hour, maintenance day, disk limit", () => {
    const flag = (ubah) => setelanKurang({ settings: { ...LENGKAP, ...ubah } }).flatMap((k) => k.flag);
    const jam = (startTime) => flag({ backupConfiguration: { ...LENGKAP.backupConfiguration, startTime } });
    assert.deepEqual([jam("17:59"), jam("18:00"), jam("22:00"), jam("22:01")].map((x) => x.length), [1, 0, 0, 1]);
    assert.deepEqual(flag({ maintenanceWindow: { day: 7, hour: 20 } }), ["--maintenance-window-day=SAT", "--maintenance-window-hour=20"], "Sunday 20:00 UTC is Monday in Jakarta");
    assert.deepEqual(flag({ storageAutoResizeLimit: "0" }), ["--storage-auto-increase-limit=50"], "0 = no limit");
    assert.deepEqual(flag({ storageAutoResizeLimit: "0", dataDiskSizeGb: "50" }), [], "a limit at or under the disk's size would stop it growing");
    assert.equal(setelanKurang({}).length, 12);
  });
});

describe("pastikan-instance and migrasi", () => {
  const daftar = (state, region = "asia-southeast2") => ({ keluar: JSON.stringify([{ name: "pos-instance", state, region, databaseVersion: "POSTGRES_18" }]) });

  it("first run: no instance -> deploy --only dataconnect creates it -> waits until RUNNABLE", () => {
    const h = langkah(["pastikan-instance", "--lingkungan", "latihan"], [
      g("^sql instances list --project=indo-hpl-pos-latihan --filter=name=pos-instance", { keluar: "[]" }, daftar("PENDING_CREATE"), daftar("PENDING_CREATE"), daftar("RUNNABLE")),
      f("^deploy --only dataconnect --project latihan --non-interactive$"),
    ], { POS_TUNGGU_JEDA_DETIK: "0", POS_TUNGGU_SKEMA_DETIK: "0" });
    assert.equal(h.status, 0, h.semua);
    assert.deepEqual(h.panggilan.filter((p) => p.startsWith("firebase")), ["firebase\tdeploy --only dataconnect --project latihan --non-interactive"]);
    assert.match(h.keluar, /RUNNABLE in asia-southeast2 \(POSTGRES_18\)/);
    assert.match(h.keluar, /NOTE: the first dataconnect deploy passed while pos-instance is PENDING_CREATE/);
    assert.doesNotMatch(h.keluar, /exited with/);
    // Google works on the tables by itself on this way: the step waits before anything else touches the instance
    assert.match(h.keluar, /RUNNABLE in asia-southeast2[^]*waiting 0 minutes before anything else touches pos-instance/);
  });

  it("first run on production, the deploy passed while the instance was being created: the wait comes before the settings are touched", () => {
    const awal = Date.now();
    const h = langkah(["pastikan-instance", "--lingkungan", "produksi"], [
      g("^sql instances list --project=kasir-toko-ih --filter=name=pos-instance", { keluar: "[]" }, daftar("PENDING_CREATE"), daftar("RUNNABLE")),
      f("^deploy --only dataconnect --project produksi --non-interactive$"),
      g("^sql instances describe pos-instance --project=kasir-toko-ih", setelan(LENGKAP)),
    ], { POS_TUNGGU_JEDA_DETIK: "0", POS_TUNGGU_SKEMA_DETIK: "2" });
    assert.equal(h.status, 0, h.semua);
    assert.ok(Date.now() - awal >= 2000, "the wait is real");
    assert.ok(h.keluar.indexOf("before anything else touches pos-instance") < h.keluar.indexOf("sql instances describe pos-instance"), h.keluar);
  });

  // A deploy that ran longer than Google took to make the instance ends with the instance RUNNABLE, and may still
  // have left the tables to Google: the wait does not depend on the state seen at the first look.
  it("an instance that was RUNNABLE at the first look after the first deploy: the wait still comes, before the settings are touched", () => {
    const awal = Date.now();
    const berkas = path.join(kerja, `ringkasan-${nomorSkenario + 1}.md`);
    fs.writeFileSync(berkas, "");
    const h = langkah(["pastikan-instance", "--lingkungan", "produksi"], [
      g("^sql instances list --project=kasir-toko-ih --filter=name=pos-instance", { keluar: "[]" }, daftar("RUNNABLE")),
      f("^deploy --only dataconnect --project produksi --non-interactive$"),
      g("^sql instances describe pos-instance --project=kasir-toko-ih", setelan(LENGKAP)),
    ], { POS_TUNGGU_JEDA_DETIK: "0", POS_TUNGGU_SKEMA_DETIK: "2", GITHUB_STEP_SUMMARY: berkas });
    assert.equal(h.status, 0, h.semua);
    assert.ok(Date.now() - awal >= 2000, "the wait is real");
    const tunggu = h.keluar.indexOf("before anything else touches pos-instance");
    assert.ok(tunggu >= 0, h.keluar);
    assert.ok(tunggu < h.keluar.indexOf("sql instances describe pos-instance"), h.keluar);
    assert.doesNotMatch(h.keluar, /NOTE: the first dataconnect deploy passed while/);
    assert.match(fs.readFileSync(berkas, "utf8"), /deploy passed and pos-instance was RUNNABLE at the next look\. That deploy may still have left the tables to Google, so the step waited/);
  });

  it("an instance that exists before the step: no deploy and no wait", () => {
    const h = langkah(["pastikan-instance", "--lingkungan", "latihan"], [
      g("^sql instances list", daftar("PENDING_CREATE"), daftar("RUNNABLE")),
    ], { POS_TUNGGU_JEDA_DETIK: "0", POS_TUNGGU_SKEMA_DETIK: "900" });
    assert.equal(h.status, 0, h.semua);
    assert.equal(h.panggilan.filter((p) => p.startsWith("firebase")).length, 0);
    assert.doesNotMatch(h.keluar, /before anything else touches/);
  });

  // Practice project, first run ever (8 Dec 2026, run 48101322952): the deploy made the service, started the instance and
  // then ended with this error; the next run, 16 minutes later, found the instance and built the tables.
  const TAK_SAH = { status: 1, galat: "Error: Request to https://firebasedataconnect.googleapis.com/v1/projects/x/locations/asia-southeast2/services/pos/schemas/main?allowMissing=true&validateOnly=false had HTTP Error: 400, The request was invalid: Could not validate the Cloud SQL instance: generic::permission_denied: Caller does not have required permission to use project\n" };

  it("first run: the creating deploy ends with an error AFTER it started the instance -> goes on, the deploy is not repeated", () => {
    const berkas = path.join(kerja, `ringkasan-${nomorSkenario + 1}.md`);
    fs.writeFileSync(berkas, "");
    const h = langkah(["pastikan-instance", "--lingkungan", "latihan"], [
      g("^sql instances list --project=indo-hpl-pos-latihan --filter=name=pos-instance", { keluar: "[]" }, daftar("PENDING_CREATE"), daftar("PENDING_CREATE"), daftar("RUNNABLE")),
      f("^deploy --only dataconnect --project latihan --non-interactive$", TAK_SAH),
    ], { POS_TUNGGU_JEDA_DETIK: "0", GITHUB_STEP_SUMMARY: berkas });
    assert.equal(h.status, 0, h.semua);
    assert.deepEqual(h.panggilan.filter((p) => p.startsWith("firebase")), ["firebase\tdeploy --only dataconnect --project latihan --non-interactive"]);
    assert.match(h.keluar, /the first dataconnect deploy exited with 1, but pos-instance exists \(PENDING_CREATE\): going on/);
    assert.match(h.keluar, /RUNNABLE in asia-southeast2 \(POSTGRES_18\)/);
    assert.match(fs.readFileSync(berkas, "utf8"), /pos-instance created by the first SQL Connect deploy\. That deploy then ended with an error \(exit 1;/);
  });

  it("first run: after such an error the new instance is listed only at the third look -> still goes on", () => {
    const h = langkah(["pastikan-instance", "--lingkungan", "latihan"], [
      g("^sql instances list --project=indo-hpl-pos-latihan --filter=name=pos-instance", { keluar: "[]" }, { keluar: "[]" }, { keluar: "[]" }, daftar("PENDING_CREATE"), daftar("RUNNABLE")),
      f("^deploy --only dataconnect --project latihan --non-interactive$", TAK_SAH),
    ], { POS_TUNGGU_JEDA_DETIK: "0" });
    assert.equal(h.status, 0, h.semua);
    assert.equal(h.panggilan.filter((p) => p.startsWith("firebase")).length, 1);
    assert.match(h.keluar, /but pos-instance exists \(PENDING_CREATE\): going on/);
    assert.match(h.keluar, /RUNNABLE in asia-southeast2/);
  });

  it("first run on production: after such an error the safety settings are still checked before anything else", () => {
    const h = langkah(["pastikan-instance", "--lingkungan", "produksi"], [
      g("^sql instances list --project=kasir-toko-ih --filter=name=pos-instance", { keluar: "[]" }, daftar("PENDING_CREATE"), daftar("RUNNABLE")),
      f("^deploy --only dataconnect --project produksi --non-interactive$", TAK_SAH),
      g("^sql instances describe pos-instance --project=kasir-toko-ih", setelan(LENGKAP)),
    ], { POS_TUNGGU_JEDA_DETIK: "0" });
    assert.equal(h.status, 0, h.semua);
    const urut = h.panggilan.map((p) => (/^firebase\tdeploy/.test(p) ? "deploy" : /instances describe/.test(p) ? "describe" : /instances list/.test(p) ? "list" : "?"));
    assert.deepEqual(urut, ["list", "deploy", "list", "list", "describe"], h.panggilan.join("\n"));
    assert.match(h.keluar, /backups and the other safety settings are on/);
  });

  // [re-check 25 Dec] A deploy can end with an error AFTER it handed the tables to Google: while the instance is being
  // created firebase-tools stores the schema for Google to build and goes on to the connectors, where a 503 or a
  // timeout still ends it with exit 1. So the wait follows the instance's state, not the way the deploy ended.
  it("after a deploy error the wait for Google's own work still comes when the instance was not ready yet", () => {
    const h = langkah(["pastikan-instance", "--lingkungan", "latihan"], [
      g("^sql instances list", { keluar: "[]" }, daftar("PENDING_CREATE"), daftar("RUNNABLE")),
      f("^deploy --only dataconnect --project latihan --non-interactive$", TAK_SAH),
    ], { POS_TUNGGU_JEDA_DETIK: "0", POS_TUNGGU_SKEMA_DETIK: "0" });
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /RUNNABLE in asia-southeast2[^]*waiting 0 minutes before anything else touches pos-instance/);
  });

  it("first run on production, the deploy ended with an error while the instance was being created: the wait comes before the settings are touched", () => {
    const awal = Date.now();
    const berkas = path.join(kerja, `ringkasan-${nomorSkenario + 1}.md`);
    fs.writeFileSync(berkas, "");
    const h = langkah(["pastikan-instance", "--lingkungan", "produksi"], [
      g("^sql instances list --project=kasir-toko-ih --filter=name=pos-instance", { keluar: "[]" }, daftar("PENDING_CREATE"), daftar("RUNNABLE")),
      f("^deploy --only dataconnect --project produksi --non-interactive$", TAK_SAH),
      g("^sql instances describe pos-instance --project=kasir-toko-ih", setelan(LENGKAP)),
    ], { POS_TUNGGU_JEDA_DETIK: "0", POS_TUNGGU_SKEMA_DETIK: "2", GITHUB_STEP_SUMMARY: berkas });
    assert.equal(h.status, 0, h.semua);
    assert.ok(Date.now() - awal >= 2000, "the wait is real");
    const tunggu = h.keluar.indexOf("before anything else touches pos-instance");
    assert.ok(tunggu >= 0, h.keluar);
    assert.ok(tunggu < h.keluar.indexOf("sql instances describe pos-instance"), h.keluar);
    assert.deepEqual(h.panggilan.filter((p) => p.startsWith("firebase")), ["firebase\tdeploy --only dataconnect --project produksi --non-interactive"], "the deploy is not repeated");
    const ringkas = fs.readFileSync(berkas, "utf8");
    assert.match(ringkas, /ended with its error while pos-instance was still being created\. It may have handed the tables to Google before that, so the step waited/);
    assert.doesNotMatch(ringkas, /deploy passed while/);
  });

  it("after a deploy error with the instance RUNNABLE at the first look: the wait still comes", () => {
    const berkas = path.join(kerja, `ringkasan-${nomorSkenario + 1}.md`);
    fs.writeFileSync(berkas, "");
    const h = langkah(["pastikan-instance", "--lingkungan", "latihan"], [
      g("^sql instances list", { keluar: "[]" }, daftar("RUNNABLE")),
      f("^deploy --only dataconnect --project latihan --non-interactive$", TAK_SAH),
    ], { POS_TUNGGU_JEDA_DETIK: "0", POS_TUNGGU_SKEMA_DETIK: "0", GITHUB_STEP_SUMMARY: berkas });
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /but pos-instance exists \(RUNNABLE\): going on/);
    assert.match(h.keluar, /RUNNABLE in asia-southeast2[^]*waiting 0 minutes before anything else touches pos-instance/);
    assert.match(fs.readFileSync(berkas, "utf8"), /deploy ended with its error and pos-instance was RUNNABLE at the next look\. It may have handed the tables to Google before that, so the step waited/);
  });

  it("the region is looked at again after the wait: missing while the instance is made, then RUNNABLE elsewhere -> stops", () => {
    const h = langkah(["pastikan-instance", "--lingkungan", "latihan"], [
      g("^sql instances list", { keluar: "[]" }, { keluar: JSON.stringify([{ name: "pos-instance", state: "PENDING_CREATE" }]) }, daftar("RUNNABLE", "asia-southeast1")),
      f("^deploy --only dataconnect ", TAK_SAH),
    ], { POS_TUNGGU_JEDA_DETIK: "0" });
    assert.equal(h.status, 1, h.keluar);
    assert.match(h.galat, /asia-southeast1, not asia-southeast2/);
    assert.doesNotMatch(h.keluar, /is RUNNABLE in/);
  });

  it("an instance Google could not make, switched off or being deleted stops at once, not after 40 minutes", () => {
    for (const keadaan of ["FAILED", "SUSPENDED", "PENDING_DELETE"]) {
      const h = langkah(["pastikan-instance", "--lingkungan", "produksi"], [g("^sql instances list", daftar(keadaan))], { POS_TUNGGU_JEDA_DETIK: "0" });
      assert.equal(h.status, 1, keadaan);
      assert.match(h.galat, new RegExp(`pos-instance is ${keadaan}: waiting will not change that`));
      assert.equal(h.panggilan.length, 1, `${keadaan}: one look, no describe, no patch`);
    }
    // an empty answer in the middle of the wait is not such a state: the step waits on, as before
    const kosong = langkah(["pastikan-instance", "--lingkungan", "latihan"], [
      g("^sql instances list", { keluar: "[]" }, daftar("PENDING_CREATE"), { keluar: "[]" }, daftar("RUNNABLE")),
      f("^deploy --only dataconnect ", TAK_SAH),
    ], { POS_TUNGGU_JEDA_DETIK: "0" });
    assert.equal(kosong.status, 0, kosong.semua);
  });

  it("first run: the creating deploy fails and NO instance appears -> the release stops, nothing is patched", () => {
    const h = langkah(["pastikan-instance", "--lingkungan", "produksi"], [
      g("^sql instances list --project=kasir-toko-ih", { keluar: "[]" }),
      f("^deploy --only dataconnect --project produksi --non-interactive$", { status: 1, galat: "Error: the billing account is not in good standing\n" }),
    ], { POS_TUNGGU_JEDA_DETIK: "0" });
    assert.equal(h.status, 1);
    assert.match(h.galat, /the first dataconnect deploy exited with 1 and pos-instance does not exist/);
    assert.equal(h.panggilan.filter((p) => /instances (patch|describe)/.test(p)).length, 0, h.panggilan.join("\n"));
    assert.equal(h.panggilan.filter((p) => p.startsWith("firebase")).length, 1, "tried once, never repeated");
    assert.equal(h.panggilan.filter((p) => /instances list/.test(p)).length, 8, "before the deploy, right after it, and six more looks");
  });

  it("first run: the creating deploy passes but no instance appears -> stops (as before)", () => {
    const h = langkah(["pastikan-instance", "--lingkungan", "latihan"], [
      g("^sql instances list", { keluar: "[]" }),
      f("^deploy --only dataconnect --project latihan --non-interactive$"),
    ], { POS_TUNGGU_JEDA_DETIK: "0" });
    assert.equal(h.status, 1);
    assert.match(h.galat, /pos-instance still does not exist after the dataconnect deploy/);
  });

  it("an existing RUNNABLE instance: no deploy at all", () => {
    const h = langkah(["pastikan-instance", "--lingkungan", "produksi"], [
      g("^sql instances list --project=kasir-toko-ih", daftar("RUNNABLE")),
      g("^sql instances describe pos-instance --project=kasir-toko-ih", setelan(LENGKAP)),
    ]);
    assert.equal(h.status, 0, h.semua);
    assert.equal(h.panggilan.filter((p) => p.startsWith("firebase")).length, 0);
  });

  it("an instance outside Jakarta stops the release", () => {
    const h = langkah(["pastikan-instance", "--lingkungan", "latihan"], [g("^sql instances list", daftar("RUNNABLE", "asia-southeast1"))]);
    assert.equal(h.status, 1);
    assert.match(h.galat, /asia-southeast1, not asia-southeast2/);
  });

  it("still not RUNNABLE after the limit: fails with 'run the release again later'", () => {
    const h = langkah(["pastikan-instance", "--lingkungan", "latihan"], [g("^sql instances list", daftar("PENDING_CREATE"))], {
      POS_TUNGGU_JEDA_DETIK: "0",
      POS_TUNGGU_MAKS_DETIK: "0",
    });
    assert.equal(h.status, 1);
    assert.match(h.galat, /run the release again later/);
  });

  it("migrasi runs exactly dataconnect:sql:migrate for the alias, and a refusal fails the step", () => {
    const ok = langkah(["migrasi", "--lingkungan", "produksi"], [f("^dataconnect:sql:migrate --project produksi --non-interactive$")]);
    assert.equal(ok.status, 0, ok.semua);
    assert.deepEqual(ok.panggilan, ["firebase\tdataconnect:sql:migrate --project produksi --non-interactive"]);
    const tolak = langkah(["migrasi", "--lingkungan", "produksi"], [f("^dataconnect:sql:migrate", { status: 1, galat: "potentially destructive changes" })], { POS_TUNGGU_JEDA_DETIK: "0" });
    assert.equal(tolak.status, 1);
    assert.equal(tolak.panggilan.every((p) => p === "firebase\tdataconnect:sql:migrate --project produksi --non-interactive"), true, "the same command each time: never --force");
  });

  it("migrasi: a failed try is repeated, three tries at most; Google still busy with the new instance passes on a later try", () => {
    const SIBUK = { status: 1, galat: "Error: While checking the service pos, Cloud SQL Instance pos-instance is being created.\n" };
    const lulus = langkah(["migrasi", "--lingkungan", "produksi"], [f("^dataconnect:sql:migrate --project produksi --non-interactive$", SIBUK, SIBUK, {})], { POS_TUNGGU_JEDA_DETIK: "0" });
    assert.equal(lulus.status, 0, lulus.semua);
    assert.equal(lulus.panggilan.length, 3);
    assert.match(lulus.keluar, /migrasi: dataconnect:sql:migrate exited with 1 \(try 1 of 3\); waiting, then trying again/);
    assert.match(lulus.keluar, /try 2 of 3/);
    const gagal = langkah(["migrasi", "--lingkungan", "produksi"], [f("^dataconnect:sql:migrate", SIBUK)], { POS_TUNGGU_JEDA_DETIK: "0" });
    assert.equal(gagal.status, 1);
    assert.equal(gagal.panggilan.length, 3, "three tries, then the step fails");
    assert.match(gagal.galat, /dataconnect:sql:migrate exited with 1/);
    const sekali = langkah(["migrasi", "--lingkungan", "latihan"], [f("^dataconnect:sql:migrate --project latihan --non-interactive$")], { POS_TUNGGU_JEDA_DETIK: "0" });
    assert.equal(sekali.panggilan.length, 1, "a try that passes is not repeated");
  });

  it("migrasi waits between the tries, and not after the last one", () => {
    const SIBUK = { status: 1, galat: "Error: While checking the service pos, Cloud SQL Instance pos-instance is being created.\n" };
    const awal = Date.now();
    const h = langkah(["migrasi", "--lingkungan", "latihan"], [f("^dataconnect:sql:migrate", SIBUK)], { POS_TUNGGU_JEDA_DETIK: "1" });
    const lama = Date.now() - awal;
    assert.equal(h.status, 1);
    assert.equal(h.panggilan.length, 3);
    assert.ok(lama >= 2000, `two waits of one second: took ${lama} ms`);
    assert.equal((h.keluar.match(/waiting, then trying again/g) ?? []).length, 2, "no wait is announced after the last try");
  });
});

describe("bangun-web and deploy guards", () => {
  it("the web app 'kasir' is picked by name; none or two stop the build", () => {
    const app = (displayName, appId) => ({ displayName, appId, platform: "WEB" });
    assert.equal(pilihAppWeb({ result: [app("lain", "1:1:web:a"), app("kasir", "1:1:web:b")] }), "1:1:web:b");
    assert.throws(() => pilihAppWeb({ result: [app("kasir", "x"), app("kasir", "y")] }), /exactly one/);
    assert.throws(() => pilihAppWeb({ result: [] }), /found 0/);
  });

  it("the VITE_ variables come from the project's own config; another project's config is refused", () => {
    const konfig = { result: { sdkConfig: { projectId: LAT, apiKey: "contoh-kunci-web", appId: "1:2:web:3", authDomain: `${LAT}.firebaseapp.com` } } };
    assert.deepEqual(Object.keys(varWeb(konfig, LAT, "B")), ["VITE_FIREBASE_API_KEY", "VITE_FIREBASE_AUTH_DOMAIN", "VITE_FIREBASE_PROJECT_ID", "VITE_FIREBASE_APP_ID", "VITE_RUTE", "VITE_ADAPTER"]);
    // [rev 3.56] the release always names the real backend, so a VITE_ADAPTER left in the environment cannot choose the fake
    assert.equal(varWeb(konfig, LAT, "B").VITE_ADAPTER, "firebase");
    assert.throws(() => varWeb(konfig, PROD, "B"), /not kasir-toko-ih/);
    assert.throws(() => varWeb(konfig, LAT, "D"), /--rute/);
  });

  it("two 'kasir' apps stop bangun-web before any build", () => {
    const dua = JSON.stringify({ status: "success", result: [{ displayName: "kasir", appId: "a", platform: "WEB" }, { displayName: "kasir", appId: "b", platform: "WEB" }] });
    const h = langkah(["bangun-web", "--lingkungan", "latihan"], [f("^apps:list WEB --project latihan --json$", { keluar: dua })]);
    assert.equal(h.status, 1);
    assert.match(h.galat, /exactly one WEB app named "kasir"/);
  });

  it("a build must name its own project and not the other one", () => {
    const dist = path.join(kerja, "dist");
    fs.mkdirSync(path.join(dist, "assets"), { recursive: true });
    fs.writeFileSync(path.join(dist, "index.html"), "<div id=\"root\"></div>");
    // the form the bundler writes: the app's environment object, values between backticks (or quotes)
    const tulisA = (t) => fs.writeFileSync(path.join(dist, "assets", "a.js"), t);
    tulisA(`const e={MODE:\`production\`,VITE_FIREBASE_PROJECT_ID:\`${LAT}\`,VITE_RUTE:\`B\`};`);
    periksaBuildWeb(dist, LAT);
    assert.throws(() => periksaBuildWeb(dist, PROD), /names project indo-hpl-pos-latihan: wrong build for kasir-toko-ih/);
    tulisA(`const e={"VITE_FIREBASE_PROJECT_ID": "${LAT}"};`);
    periksaBuildWeb(dist, LAT);
    tulisA("const k={};");
    assert.throws(() => periksaBuildWeb(dist, LAT), /does not name indo-hpl-pos-latihan/);
    // [rev 3.56] the id as plain text is no proof: every build holds the production id as the two-cashier page's pattern
    tulisA(`const p=/^${PROD}$/,e={MODE:\`production\`};`);
    assert.throws(() => periksaBuildWeb(dist, PROD), /does not name kasir-toko-ih as its own project: wrong build/);
    tulisA(`const p=/^${PROD}$/,e={VITE_FIREBASE_PROJECT_ID:\`proyek-lain\`};`);
    assert.throws(() => periksaBuildWeb(dist, PROD), /does not name kasir-toko-ih/);
    // [rev 3.56] the fake backend saves nothing: refused even with the right project values
    tulisA(`const e={VITE_ADAPTER:\`palsu\`,VITE_FIREBASE_PROJECT_ID:\`${PROD}\`};`);
    assert.throws(() => periksaBuildWeb(dist, PROD), /a\.js runs on the fake backend \(VITE_ADAPTER=palsu\): wrong build for kasir-toko-ih/);
    tulisA(`const e={VITE_ADAPTER:\`firebase\`,VITE_FIREBASE_PROJECT_ID:\`${PROD}\`};`);
    periksaBuildWeb(dist, PROD);
    tulisA(`const e={VITE_FIREBASE_PROJECT_ID:\`${LAT}\`};`);
    fs.writeFileSync(path.join(dist, "assets", "b.js"), `const j="${PROD}";`);
    assert.throws(() => periksaBuildWeb(dist, LAT), /names project kasir-toko-ih/);
  });

  it("deploy refuses before calling firebase when siapkan-fungsi has not run", () => {
    const h = langkah(["deploy", "--lingkungan", "latihan"], []);
    assert.equal(h.status, 1);
    assert.match(h.galat, /run siapkan-fungsi first/);
    assert.deepEqual(h.panggilan, []);
  });
});

describe("siapkan-fungsi: functions ready for Cloud Build (kontrak as JS, env file)", () => {
  it("refuses in a developer checkout (it rewrites functions/package.json)", () => {
    const h = langkah(["siapkan-fungsi", "--lingkungan", "latihan"], []);
    assert.equal(h.status, 1);
    assert.match(h.galat, /only on the CI runner/);
  });

  it("on a copy: builds lib/, compiles kontrak into vendor/, points the dependency at it, writes .env.latihan", async () => {
    const salinan = path.join(kerja, "salinan");
    for (const p of ["functions/src", "functions/package.json", "functions/tsconfig.build.json", "packages/kontrak", "tsconfig.base.json", ".firebaserc"]) {
      fs.cpSync(path.join(AKAR, p), path.join(salinan, p), { recursive: true });
    }
    const asli = fs.readFileSync(path.join(AKAR, "functions", "package.json"), "utf8");
    const h = langkah(["siapkan-fungsi", "--lingkungan", "latihan", "--akar", salinan], []);
    assert.equal(h.status, 0, h.semua);
    assert.equal(fs.readFileSync(path.join(AKAR, "functions", "package.json"), "utf8"), asli, "the repository's file is untouched");
    const pkg = JSON.parse(fs.readFileSync(path.join(salinan, "functions", "package.json"), "utf8"));
    assert.equal(pkg.dependencies["@pos/kontrak"], "file:vendor/kontrak");
    assert.ok(fs.existsSync(path.join(salinan, "functions", "lib", "index.js")));
    const vendor = path.join(salinan, "functions", "vendor", "kontrak");
    const vpkg = JSON.parse(fs.readFileSync(path.join(vendor, "package.json"), "utf8"));
    assert.deepEqual(vpkg.exports, { ".": "./index.js" });
    assert.ok(vpkg.dependencies.zod);
    assert.equal(fs.readdirSync(vendor).filter((x) => x.endsWith(".ts")).length, 0, "no TypeScript left");
    const mod = await import(pathToFileURL(path.join(vendor, "index.js")).href);
    assert.ok(Array.isArray(mod.AKSI_RUTE_C) && mod.AKSI_RUTE_C.length > 0, "the compiled kontrak loads and exports AKSI_RUTE_C");
    assert.equal(fs.readFileSync(path.join(salinan, "functions", ".env.latihan"), "utf8"), isiEnvFungsi(LAT));
  });
});

describe("smoke test, HTTP halves (fake fetch)", () => {
  const jawab = (status, badan) => async () => new Response(typeof badan === "string" ? badan : JSON.stringify(badan), { status });
  it("a callable without sign-in: 401 UNAUTHENTICATED passes; Google's 403 page and a 200 fail", async () => {
    assert.equal(await asapCallable("https://x/aksiPos", jawab(401, { error: { message: "MASUK_DULU", status: "UNAUTHENTICATED" } })), null);
    assert.match(await asapCallable("https://x/aksiPos", jawab(403, "<html>Forbidden</html>")), /not public to call/);
    assert.match(await asapCallable("https://x/aksiPos", jawab(200, { result: {} })), /got HTTP 200/);
    assert.match(await asapCallable("https://x/aksiPos", async () => { throw new Error("ECONNREFUSED"); }), /no answer/);
    // [rev 3.10] the public count-link function answers an empty call with its zod refusal, not UNAUTHENTICATED
    const tolak = jawab(400, { error: { message: "MUATAN_TIDAK_VALID", status: "INVALID_ARGUMENT" } });
    assert.equal(await asapCallable("https://x/tautanHitung", tolak), null);
    assert.match(await asapCallable("https://x/tautanHitung", jawab(401, { error: { message: "MASUK_DULU", status: "UNAUTHENTICATED" } })),
      /expected HTTP 400 INVALID_ARGUMENT MUATAN_TIDAK_VALID/);
    assert.match(await asapCallable("https://x/tautanHitung", jawab(500, { error: { message: "INTERNAL", status: "INTERNAL" } })), /got HTTP 500/);
    assert.match(await asapCallable("https://x/buatTautanHitung", tolak), /expected HTTP 401 UNAUTHENTICATED/);
    // [rev 3.13 review] the count assistant is public the same way, and answers an empty call the same way
    assert.equal(await asapCallable("https://x/bacaBarisHitung", tolak), null);
    assert.match(await asapCallable("https://x/bacaBarisHitung", jawab(401, { error: { message: "MASUK_DULU", status: "UNAUTHENTICATED" } })),
      /expected HTTP 400 INVALID_ARGUMENT MUATAN_TIDAK_VALID/);
    assert.ok(FUNGSI_CALLABLE.includes("bacaBarisHitung"));
  });

  it("hosting: the app page, its manifest and a deep link are served", async () => {
    const ambil = async (url) => new Response(url.endsWith("manifest.webmanifest") ? '{"name":"POS Kasir"}' : '<div id="root"></div>', { status: 200 });
    assert.deepEqual(await asapHosting("https://p.web.app", ambil), []);
    assert.equal((await asapHosting("https://p.web.app", jawab(404, "Not found"))).length, 3);
  });
});

describe("the SQL steps' --cloud path, against the local server with cloud-named roles", () => {
  // Local stand-ins, created here and dropped after: Cloud SQL's admin role, SQL Connect's owner and writer
  // roles, and the two IAM database users. The database is owned by the owner role, as on Cloud SQL.
  const ADMIN = "cloudsqlsuperuser";
  const PEMILIK = "firebaseowner_posdb_public";
  const PENULIS = "firebasewriter_posdb_public";
  const DEPLOY = N.dbDeploy;
  const FUNGSI = N.dbFungsi;
  const DB = `uji_alat_awan_${process.pid}`;
  let su;
  let dibuat = [];
  const env = () => ({ POS_SQL_PALSU_URL: urlDb("postgres"), POS_SQL_PALSU_DB: DB, POS_WAKTU_UJI: "2026-12-18T13:00:00Z" });

  before(async () => {
    await siapkanServer();
    su = await bukaKlien(urlDb("postgres"));
    const buat = async (r, opsi) => {
      const ada = await su.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [r]);
      if (ada.rowCount) return;
      await su.query(`CREATE ROLE ${su.escapeIdentifier(r)} ${opsi}`);
      dibuat.push(r);
    };
    await buat(ADMIN, "NOLOGIN NOSUPERUSER CREATEROLE");
    await buat(PEMILIK, "NOLOGIN NOSUPERUSER");
    await buat(PENULIS, "NOLOGIN NOSUPERUSER");
    await buat(DEPLOY, "LOGIN NOSUPERUSER");
    await buat(FUNGSI, "LOGIN NOSUPERUSER");
    await su.query(`GRANT ${ADMIN} TO ${PEMILIK}`);
    await su.query(`GRANT ${PEMILIK} TO ${su.escapeIdentifier(DEPLOY)}`);
    // pos_peran_fungsi already exists on a machine that ran test:db (made by the superuser). In the cloud the
    // setup step creates it as cloudsqlsuperuser, which PG 16 then gives ADMIN without INHERIT or SET:
    // the same membership is given here.
    await su.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pos_peran_fungsi') THEN
      CREATE ROLE pos_peran_fungsi NOLOGIN; END IF; END $$`);
    await su.query(`GRANT pos_peran_fungsi TO ${ADMIN} WITH ADMIN TRUE, INHERIT FALSE, SET FALSE`);
    await su.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
    await su.query(`CREATE DATABASE ${DB} OWNER ${PEMILIK}`);
    const k = await bukaKlien(gantiDb(urlDb("postgres"), DB));
    await k.query(`SET ROLE ${PEMILIK}`);
    await k.query(fs.readFileSync(path.join(AKAR, "db", "skema", "skema.sql"), "utf8"));
    await k.end();
  });
  after(async () => {
    if (!su) return;
    await hapusDatabase(urlDb("postgres"), DB);
    await su.query(`REVOKE pos_peran_fungsi FROM ${su.escapeIdentifier(FUNGSI)}`).catch(() => {});
    if (!dibuat.includes(ADMIN)) await su.query(`REVOKE pos_peran_fungsi FROM ${ADMIN}`).catch(() => {});
    for (const r of dibuat.reverse()) await su.query(`DROP ROLE IF EXISTS ${su.escapeIdentifier(r)}`).catch(() => {});
    await su.end();
  });

  it("siapkan-db: creates the IAM db user when missing, then the group role through cloudsqlsuperuser", () => {
    const h = langkah(["siapkan-db", "--lingkungan", "latihan"], [
      NOMOR,
      g("^sql users list --instance=pos-instance --project=indo-hpl-pos-latihan", { keluar: `${DEPLOY}\npostgres\n` }),
      g(`^sql users create pos-fungsi@indo-hpl-pos-latihan\\.iam --instance=pos-instance --project=indo-hpl-pos-latihan --type=cloud_iam_service_account`),
    ], env());
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /palsu \(local\) indo-hpl-pos-latihan:asia-southeast2:pos-instance\/posdb as github-deploy@indo-hpl-pos-latihan\.iam/);
    assert.match(h.keluar, /pos-fungsi@indo-hpl-pos-latihan\.iam .*pos_peran_fungsi|pos_peran_fungsi to pos-fungsi@indo-hpl-pos-latihan\.iam/);
    assert.ok(h.panggilan.some((p) => p.startsWith("gcloud\tsql users create")));
  });

  it("siapkan-db again: the user exists, nothing is created", () => {
    const h = langkah(["siapkan-db", "--lingkungan", "latihan"], [
      NOMOR,
      g("^sql users list", { keluar: `${DEPLOY}\n${FUNGSI}\n` }),
    ], env());
    assert.equal(h.status, 0, h.semua);
    assert.match(h.keluar, /database user pos-fungsi@indo-hpl-pos-latihan\.iam exists/);
  });

  it("terapkan (steps 2 and 4): terapkan-sql --cloud as github-deploy, SET ROLE firebaseowner_posdb_public, periksa ok; twice", async () => {
    for (const kali of [1, 2]) {
      const h = langkah(["terapkan", "--lingkungan", "latihan"], [], env());
      assert.equal(h.status, 0, `run ${kali}: ${h.semua}`);
      assert.match(h.keluar, /terapkan-sql\.mjs --cloud --lingkungan latihan --peran firebaseowner_posdb_public --instance indo-hpl-pos-latihan:asia-southeast2:pos-instance --pengguna github-deploy@indo-hpl-pos-latihan\.iam/);
      assert.match(h.keluar, /periksa_aturan\('latihan'\): ok/);
    }
    const k = await bukaKlien(gantiDb(urlDb("postgres"), DB));
    try {
      const r = await k.query(
        `SELECT (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE proname = 'jalankan_aksi') AS pemilik,
                has_function_privilege($1, 'jalankan_aksi(text, text, uuid, uuid, jsonb)', 'EXECUTE') AS fungsi,
                pg_has_role($2, 'pos_peran_fungsi', 'USAGE') AS deploy_c`,
        [FUNGSI, DEPLOY],
      );
      assert.deepEqual(r.rows[0], { pemilik: PEMILIK, fungsi: true, deploy_c: false });
    } finally {
      await k.end();
    }
  });

  it("terapkan on produksi in store hours is refused unless --darurat (step 4 always passes it)", () => {
    const siang = { ...env(), POS_WAKTU_UJI: "2026-12-18T03:00:00Z" };
    const h = langkah(["terapkan", "--lingkungan", "produksi"], [], siang);
    assert.equal(h.status, 1);
    assert.match(h.galat, /store hours/);
  });
});

describe("[rev 3.10] the emulator's function secrets (functions/.secret.local)", () => {
  // The values are never printed: the test compares names and lengths only.
  const nama = (teks) => teks.split("\n").filter(Boolean).map((b) => b.split("=")[0]);
  it("a new file gets PEPPER_PIN and PEPPER_TAUTAN (64 hex each) and ANTHROPIC_API_KEY as the word kosong, mode 600", () => {
    const f = folderSementara("pepper");
    fs.mkdirSync(path.join(f, "functions"));
    assert.deepEqual(pastikanPepperEmu(f), ["PEPPER_PIN", "PEPPER_TAUTAN", "ANTHROPIC_API_KEY"]);
    const berkas = path.join(f, "functions", ".secret.local");
    const teks = fs.readFileSync(berkas, "utf8");
    assert.deepEqual(nama(teks), ["PEPPER_PIN", "PEPPER_TAUTAN", "ANTHROPIC_API_KEY"]);
    for (const b of teks.split("\n").filter(Boolean)) {
      if (b.startsWith("ANTHROPIC_API_KEY=")) assert.equal(b, "ANTHROPIC_API_KEY=kosong", "the emulator never gets a real key");
      else assert.match(b, /^[A-Z_]+=[0-9a-f]{64}$/);
    }
    assert.equal(fs.statSync(berkas).mode & 0o777, 0o600);
    assert.deepEqual(pastikanPepperEmu(f), [], "a second run adds nothing");
    fs.rmSync(f, { recursive: true, force: true });
  });
  it("an older file with PEPPER_PIN only keeps it and gains PEPPER_TAUTAN and ANTHROPIC_API_KEY", () => {
    const f = folderSementara("pepper");
    fs.mkdirSync(path.join(f, "functions"));
    const berkas = path.join(f, "functions", ".secret.local");
    fs.writeFileSync(berkas, `PEPPER_PIN=${"a".repeat(64)}`, { mode: 0o600 });
    assert.deepEqual(pastikanPepperEmu(f), ["PEPPER_TAUTAN", "ANTHROPIC_API_KEY"]);
    const teks = fs.readFileSync(berkas, "utf8");
    assert.deepEqual(nama(teks), ["PEPPER_PIN", "PEPPER_TAUTAN", "ANTHROPIC_API_KEY"]);
    assert.ok(teks.startsWith(`PEPPER_PIN=${"a".repeat(64)}\n`), "the old value is kept");
    fs.rmSync(f, { recursive: true, force: true });
  });
  it("an ANTHROPIC_API_KEY the file already names is kept as it is", () => {
    const f = folderSementara("pepper");
    fs.mkdirSync(path.join(f, "functions"));
    const berkas = path.join(f, "functions", ".secret.local");
    fs.writeFileSync(berkas, `PEPPER_PIN=${"a".repeat(64)}\nPEPPER_TAUTAN=${"b".repeat(64)}\nANTHROPIC_API_KEY=uji-bukan-kunci\n`, { mode: 0o600 });
    assert.deepEqual(pastikanPepperEmu(f), []);
    assert.match(fs.readFileSync(berkas, "utf8"), /ANTHROPIC_API_KEY=uji-bukan-kunci\n$/);
    fs.rmSync(f, { recursive: true, force: true });
  });
});
