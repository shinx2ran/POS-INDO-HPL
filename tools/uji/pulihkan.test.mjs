// tools/uji-coba/pulihkan.mjs, the restore drill, with the fake gcloud (tools/uji/palsu); periksa_aturan runs
// against the local server through POS_SQL_PALSU_URL. Nothing reaches Google. Invented data only.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { bukaKlien, gantiDb, hapusDatabase, urlDb } from "../lib/koneksi.mjs";
import { idProyek, nama } from "../lib/rilis.mjs";
import { backupTerbaru, tolakTujuan } from "../uji-coba/pulihkan.mjs";
import { AKAR, folderSementara, jalankanAlat, siapkanServer } from "./bantu.mjs";

const PROD = idProyek("produksi");
const DB = `uji_alat_pulih_${process.pid}`;
const LOGIN = nama(PROD).dbDeploy;
const b = (id, endTime, lain = {}) => ({ name: `projects/${PROD}/backups/${id}`, instance: "pos-instance", state: "SUCCESSFUL", type: "AUTOMATED", backupInterval: { endTime }, ...lain });
const BACKUP = [
  b("lama", "2026-12-28T18:10:00Z"),
  b("baru", "2026-12-29T18:10:00Z"),
  b("gagal", "2026-12-30T18:10:00Z", { state: "FAILED" }),
  b("lain", "2026-12-30T18:20:00Z", { instance: "uji-pulih-dulu" }),
];

let kerja, su, loginDibuat = false, nomor = 0;
before(async () => {
  kerja = folderSementara("pulihkan");
  await siapkanServer();
  su = await bukaKlien(urlDb("postgres"));
  if (!(await su.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [LOGIN])).rowCount) {
    await su.query(`CREATE ROLE ${su.escapeIdentifier(LOGIN)} LOGIN NOSUPERUSER`);
    loginDibuat = true;
  }
  await su.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
  await su.query(`CREATE DATABASE ${DB}`);
});
after(async () => {
  await hapusDatabase(urlDb("postgres"), DB);
  if (loginDibuat) await su.query(`DROP ROLE ${su.escapeIdentifier(LOGIN)}`);
  await su.end();
  fs.rmSync(kerja, { recursive: true, force: true });
});

const g = (cocok, ...jawaban) => ({ nama: "gcloud", cocok, jawaban });
const j = (isi) => ({ keluar: JSON.stringify(isi) });
const TIDAK_ADA = j([]);
const HIDUP = g("^sql instances list .*--filter=name=pos-instance ", j([{ name: "pos-instance", state: "RUNNABLE", region: "asia-southeast2" }]));
const siap = (region = "asia-southeast2") => j([{ name: "x", state: "RUNNABLE", region }]);
const DAFTAR = g("^sql backups list --project=kasir-toko-ih --filter=instance:pos-instance", j(BACKUP));
const PULIH = g("^sql backups restore ", j({ name: "op-1", status: "PENDING" }));
const SELESAI = g("^sql operations describe op-1 --project=kasir-toko-ih", j({ status: "RUNNING" }), j({ status: "DONE" }));

function drill(args, aturan) {
  const skenario = path.join(kerja, `skenario-${++nomor}.json`);
  const log = path.join(kerja, `log-${nomor}.txt`);
  fs.writeFileSync(skenario, JSON.stringify(aturan));
  fs.writeFileSync(log, "");
  const h = jalankanAlat("tools/uji-coba/pulihkan.mjs", args, {
    POS_GCLOUD_BIN: path.join(AKAR, "tools", "uji", "palsu", "gcloud"),
    FAKE_SKENARIO: skenario,
    FAKE_LOG: log,
    POS_TUNGGU_JEDA_DETIK: "0",
    POS_WAKTU_UJI: "2026-12-29T20:15:00Z",
    POS_SQL_PALSU_URL: urlDb("postgres"),
    POS_SQL_PALSU_DB: DB,
  });
  const panggilan = fs.readFileSync(log, "utf8").split("\n").filter(Boolean);
  return { ...h, panggilan, tulis: panggilan.filter((p) => !/ (list|describe) /.test(p)) };
}
async function aturPeriksa(ok) {
  const k = await bukaKlien(gantiDb(urlDb("postgres"), DB));
  await k.query(`CREATE OR REPLACE FUNCTION periksa_aturan(text) RETURNS jsonb LANGUAGE sql AS $$ SELECT jsonb_build_object('ok', ${ok}, 'untuk', $1) $$`);
  await k.end();
}

describe("the restore drill", () => {
  it("refuses pos-instance, the practice project and any name that is not a drill name, before any call", () => {
    for (const [args, pesan] of [
      [["--tujuan", "pos-instance", "--jalankan"], /refused: pos-instance is the live database/],
      [["--lingkungan", "latihan", "--jalankan"], /refused: the drill runs only in kasir-toko-ih/],
      [["--tujuan", "kasir-baru", "--jalankan"], /refused: .*must start with uji-pulih-/],
    ]) {
      const h = drill(args, []);
      assert.equal(h.status, 1);
      assert.match(h.galat, pesan);
      assert.deepEqual(h.panggilan, []);
    }
    assert.equal(tolakTujuan({ proyek: PROD, tujuan: "uji-pulih-1" }), null);
    assert.match(tolakTujuan({ proyek: PROD, tujuan: "uji-pulih-1 --async" }), /must start with/);
  });

  it("an earlier copy still exists: a new drill is refused, and looking says so and which name to delete", () => {
    const ada = g("^sql instances list", j([{ name: "pos-instance" }, { name: "uji-pulih-1" }]));
    const h = drill(["--jalankan"], [ada, DAFTAR, PULIH]);
    assert.equal(h.status, 1);
    assert.match(h.galat, /refused: an earlier copy still exists: uji-pulih-1\./);
    assert.deepEqual(h.tulis, []);
    const lihat = drill([], [ada, DAFTAR]);
    assert.equal(lihat.status, 1);
    assert.match(lihat.keluar, /NOT OK: an earlier copy still exists: uji-pulih-1\.[^]*nothing was created/);
  });

  it("the newest good backup is older than two days: NOT OK, although later ones exist that failed", () => {
    const tua = g("^sql backups list", j([b("x", "2026-12-20T18:10:00Z"), b("y", "2026-12-28T18:10:00Z", { state: "FAILED" })]));
    const h = drill([], [g("^sql instances list", TIDAK_ADA), tua]);
    assert.equal(h.status, 1);
    assert.match(h.keluar, /NOT OK: that backup is 9 days old/);
  });

  it("the newest successful backup of pos-instance is taken, never a failed one or another instance's", () => {
    assert.equal(backupTerbaru(BACKUP).name, `projects/${PROD}/backups/baru`);
    assert.equal(backupTerbaru([BACKUP[2], BACKUP[3]]), null);
    const h = drill(["--jalankan"], [g("^sql instances list", TIDAK_ADA), g("^sql backups list", j([BACKUP[2]]))]);
    assert.equal(h.status, 1);
    assert.match(h.galat, /no successful backup yet/);
  });

  it("without --jalankan it only looks, and shows the command", () => {
    const h = drill([], [g("^sql instances list", TIDAK_ADA), DAFTAR]);
    assert.equal(h.status, 0, h.semua);
    assert.deepEqual(h.tulis, []);
    assert.match(h.keluar, /nothing was created[^]*gcloud sql backups restore projects\/kasir-toko-ih\/backups\/baru --restore-instance=uji-pulih-20261230-0315 --project=kasir-toko-ih/);
  });

  it("--jalankan: one restore into the new name, waits, minutes, periksa_aturan there, the name to delete; deletes nothing", async () => {
    await aturPeriksa(true);
    const h = drill(["--jalankan"], [g("^sql instances list", TIDAK_ADA, siap()), DAFTAR, PULIH, SELESAI]);
    assert.equal(h.status, 0, h.semua);
    assert.deepEqual(h.tulis, [`gcloud\tsql backups restore projects/${PROD}/backups/baru --restore-instance=uji-pulih-20261230-0315 --project=${PROD} --async --format=json --quiet`]);
    assert.match(h.keluar, /RESTORED into uji-pulih-20261230-0315 in \d+\.\d minutes/);
    assert.match(h.keluar, /--instance kasir-toko-ih:asia-southeast2:uji-pulih-20261230-0315 --pengguna github-deploy@kasir-toko-ih\.iam/);
    assert.match(h.keluar, /on the restored copy: ok/);
    assert.match(h.keluar, /stays until you delete it[^]*"hapus"[^]*\n {2}uji-pulih-20261230-0315/);
  });

  it("the rules check is not ok, or the copy is outside Jakarta: exit 1, still with the name to delete", async () => {
    await aturPeriksa(false);
    const h = drill(["--jalankan"], [g("^sql instances list", TIDAK_ADA, siap()), DAFTAR, PULIH, SELESAI]);
    assert.equal(h.status, 1);
    assert.match(h.keluar, /NOT ok or could not run[^]*stays until you delete it[^]*uji-pulih-/);
    await aturPeriksa(true);
    const luar = drill(["--jalankan"], [g("^sql instances list", TIDAK_ADA, siap("us-central1")), DAFTAR, PULIH, SELESAI]);
    assert.equal(luar.status, 1);
    assert.match(luar.keluar, /is in us-central1, not asia-southeast2: delete it now/);
  });

  it("the restore fails at Google: the reason and the name to delete are shown", () => {
    const h = drill(["--jalankan"], [g("^sql instances list", TIDAK_ADA), DAFTAR, PULIH, g("^sql operations describe", j({ status: "DONE", error: { errors: [{ code: "INTERNAL" }] } }))]);
    assert.equal(h.status, 1);
    assert.match(h.galat, /the restore failed: .*INTERNAL/);
    assert.match(h.keluar, /stays until you delete it[^]*uji-pulih-/);
  });

  it("--hapus: one drill instance, its protection first; anything else is refused before any call", () => {
    for (const args of [["--hapus", "pos-instance"], ["--hapus", ""], ["--hapus", "uji-pulih-1", "--lingkungan", "latihan"], ["--hapus", "uji-pulih-1 pos-instance"], ["--hapus", "uji-pulih-1", "--jalankan"]]) {
      const h = drill(args, []);
      assert.equal(h.status, 1, args.join(" "));
      assert.match(h.galat, /refused/);
      assert.deepEqual(h.panggilan, []);
    }
    const PATCH = g("^sql instances patch uji-pulih-1 "), HAPUS = g("^sql instances delete uji-pulih-1 ");
    const h = drill(["--hapus", "uji-pulih-1"], [HIDUP, g("^sql instances list .*--filter=name=uji-pulih-1 ", siap(), TIDAK_ADA), PATCH, HAPUS]);
    assert.equal(h.status, 0, h.semua);
    assert.deepEqual(h.tulis, [
      `gcloud\tsql instances patch uji-pulih-1 --project=${PROD} --no-deletion-protection --no-retain-backups-on-delete --no-final-backup --quiet`,
      `gcloud\tsql instances delete uji-pulih-1 --project=${PROD} --quiet`,
    ]);
    const tiada = drill(["--hapus", "uji-pulih-1"], [g("^sql instances list", TIDAK_ADA)]);
    assert.equal(tiada.status, 1);
    assert.match(tiada.galat, /nothing was deleted/);
    assert.deepEqual(tiada.tulis, []);
  });

  it("--hapus: a copy that refuses the loosening is deleted all the same, and the leftover backups are named", () => {
    const h = drill(["--hapus", "uji-pulih-1"], [HIDUP, g("^sql instances list", siap(), TIDAK_ADA), g("^sql instances patch", { status: 1, galat: "HTTPError 400: invalid state" }), g("^sql instances delete uji-pulih-1 ")]);
    assert.equal(h.status, 0, h.semua);
    assert.equal(h.tulis.length, 2);
    assert.match(h.keluar, /backups may stay behind[^]*DELETED uji-pulih-1/);
  });

  it("--hapus: the live database is missing: the copy may be the last one, so nothing is touched", () => {
    const h = drill(["--hapus", "uji-pulih-1"], [g("^sql instances list .*--filter=name=pos-instance ", TIDAK_ADA), g("^sql instances list", siap())]);
    assert.equal(h.status, 1);
    assert.match(h.galat, /refused: the live database pos-instance is MISSING/);
    assert.deepEqual(h.tulis, []);
  });
});
