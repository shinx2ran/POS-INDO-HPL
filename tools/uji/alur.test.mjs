// Static checks of the GitHub workflows (spec 1.5, 10.2, 11.1; rev 3.8): started only by hand, no long-lived
// keys or GitHub secrets, actions pinned by commit, practice before production, the 1.5 step order, the
// production gate, and every shell block parses (bash -n). GitHub itself is not reached.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import YAML from "yaml";
import { idProyek } from "../lib/rilis.mjs";
import { NAMA_LANGKAH } from "../rilis.mjs";
import { AKAR } from "./bantu.mjs";

const baca = (n) => YAML.parse(fs.readFileSync(path.join(AKAR, ".github", "workflows", n), "utf8"));
const teks = (n) => fs.readFileSync(path.join(AKAR, ".github", "workflows", n), "utf8");
const ALUR = ["rilis.yml", "uji.yml", "periksa.yml", "kosongkan.yml", "akun-pertama.yml", "uji-pulih.yml", "siapkan-produksi.yml", "muat-saldo-awal.yml", "periksa-siap.yml"];
const rilis = baca("rilis.yml");
const periksa = baca("periksa.yml");
const kosongkan = baca("kosongkan.yml");

/** The `node tools/rilis.mjs <step>` calls of a job, in order. */
const langkahJob = (job) =>
  job.steps.flatMap((s) => [...String(s.run ?? "").matchAll(/node tools\/rilis\.mjs ([a-z-]+)/g)].map((m) => m[1]));

describe("all workflows", () => {
  for (const n of ALUR) {
    it(`${n}: started only by hand (or called by rilis.yml); never on push, pull request or a schedule`, () => {
      const on = baca(n).on;
      assert.ok(on && typeof on === "object");
      for (const k of Object.keys(on)) assert.ok(["workflow_dispatch", "workflow_call"].includes(k), `${n} has trigger ${k}`);
    });

    it(`${n}: no default rights; no GitHub secret, no key file, no stored credential`, () => {
      assert.deepEqual(baca(n).permissions, {});
      const t = teks(n);
      assert.doesNotMatch(t, /\$\{\{\s*secrets\./);
      assert.doesNotMatch(t, /credentials_json|GCP_SA_KEY|private_key/);
    });

    it(`${n}: every outside action is pinned to a full commit`, () => {
      const pakai = [...teks(n).matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]);
      for (const u of pakai) {
        if (u.startsWith("./")) continue;
        assert.match(u, /^[\w-]+\/[\w-]+@[0-9a-f]{40}$/, u);
      }
    });

    it(`${n}: every shell block parses (bash -n) and no input is pasted into a script`, () => {
      const alur = baca(n);
      for (const [nama, job] of Object.entries(alur.jobs)) {
        for (const s of job.steps ?? []) {
          if (!s.run) continue;
          assert.doesNotMatch(s.run, /\$\{\{\s*(inputs|github\.event)\./, `${n} ${nama} "${s.name}" uses an expression inside run:`);
          const h = spawnSync("bash", ["-n"], { input: s.run, encoding: "utf8" });
          assert.equal(h.status, 0, `${n} ${nama} "${s.name}": ${h.stderr}`);
        }
      }
    });
  }

  it("the same deploy-account sign-in in rilis.yml and periksa.yml, matching .firebaserc", () => {
    const auth = (alur, job) => alur.jobs[job].steps.find((s) => String(s.uses).startsWith("google-github-actions/auth@")).with;
    for (const l of ["latihan", "produksi"]) {
      const a = auth(rilis, l);
      const b = auth(periksa, l);
      assert.deepEqual(a, b, l);
      assert.equal(a.project_id, idProyek(l));
      assert.equal(a.service_account, `github-deploy@${idProyek(l)}.iam.gserviceaccount.com`);
      assert.match(a.workload_identity_provider, /^projects\/\d+\/locations\/global\/workloadIdentityPools\/github-actions\/providers\/pos-indo-hpl$/);
    }
  });
});

describe("rilis.yml", () => {
  it("one release at a time, never cancelled by the next", () => {
    assert.deepEqual(rilis.concurrency, { group: "rilis", "cancel-in-progress": false });
  });

  it("jobs: check the request -> tests (no Google access) -> practice -> production only when asked", () => {
    assert.equal(rilis.jobs.uji.needs, "periksa-awal");
    assert.equal(rilis.jobs.uji.uses, "./.github/workflows/uji.yml");
    assert.equal(rilis.jobs.latihan.needs, "uji");
    assert.equal(rilis.jobs.produksi.needs, "latihan");
    assert.equal(rilis.jobs.produksi.if, "inputs.tujuan == 'latihan-lalu-produksi'");
    assert.deepEqual(rilis.on.workflow_dispatch.inputs.tujuan.options, ["latihan", "latihan-lalu-produksi"]);
    assert.equal(rilis.on.workflow_dispatch.inputs.tujuan.default, "latihan");
  });

  it("only the two deploy jobs may ask GitHub for a sign-in token", () => {
    for (const [n, job] of Object.entries(rilis.jobs)) {
      const p = job.permissions ?? {};
      assert.equal(p["id-token"] === "write", ["latihan", "produksi"].includes(n), n);
    }
    assert.deepEqual(baca("uji.yml").jobs.uji.permissions, { contents: "read" });
  });

  it("the steps of spec 1.5 in order, the same on practice and production; production checks the hour first", () => {
    const urutan = ["prasyarat", "pastikan-instance", "migrasi", "siapkan-db", "terapkan", "siapkan-fungsi", "bangun-web", "deploy", "terapkan", "asap"];
    assert.deepEqual(langkahJob(rilis.jobs.latihan), urutan);
    assert.deepEqual(langkahJob(rilis.jobs.produksi), ["cek-jam", ...urutan]);
    for (const l of langkahJob(rilis.jobs.produksi)) assert.ok(NAMA_LANGKAH.includes(l), l);
  });

  it("production's hour check and the precheck come before the Google sign-in", () => {
    const s = rilis.jobs.produksi.steps;
    const i = (f) => s.findIndex(f);
    const auth = i((x) => String(x.uses).startsWith("google-github-actions/auth@"));
    assert.ok(i((x) => x.id === "precheck") < auth);
    assert.ok(i((x) => /rilis\.mjs cek-jam/.test(x.run ?? "")) < auth);
  });

  it("step 4 runs after a failed deploy too (it repairs), always with --darurat; step 2 gets --darurat only from the input", () => {
    for (const job of [rilis.jobs.latihan, rilis.jobs.produksi]) {
      const t = job.steps.filter((s) => /rilis\.mjs terapkan/.test(s.run ?? ""));
      assert.equal(t.length, 2);
      assert.equal(t[0].id, "terapkan1");
      assert.equal(t[1].if, "${{ !cancelled() && steps.terapkan1.outcome == 'success' }}");
      assert.match(t[1].run, /--darurat/);
    }
    const p2 = rilis.jobs.produksi.steps.find((s) => s.id === "terapkan1").run;
    assert.match(p2, /if \[ "\$DARURAT" = "true" \]; then ARGS\+=\(--darurat\); fi/);
    assert.equal(rilis.jobs.produksi.env.DARURAT, "${{ inputs.darurat }}");
  });

  it("the production gate: typed project id, the owner's account, first attempt, default branch (in two places)", () => {
    const t = teks("rilis.yml");
    const awal = rilis.jobs["periksa-awal"].steps[0].run;
    const pre = rilis.jobs.produksi.steps.find((s) => s.id === "precheck").run;
    for (const r of [awal, pre]) {
      assert.match(r, /\$KONFIRMASI" != "kasir-toko-ih"/);
      assert.match(r, /\$RUN_ATTEMPT" != "1"/);
      assert.match(r, /\$ACTOR_ID" != "6465917"/);
      assert.match(r, /refs\/heads\/\$DEFAULT_BRANCH/);
    }
    assert.match(teks("periksa.yml"), /"\$ACTOR_ID" != "6465917"/, "same owner id as the health check");
    assert.equal(idProyek("produksi"), "kasir-toko-ih");
    assert.ok(t.includes("kasir-toko-ih"));
  });

  it("a deploy never gets --force; the only --force in the pipeline confirms the image cleanup policy command", () => {
    assert.doesNotMatch(teks("rilis.yml"), /--force/);
    const alat = fs.readFileSync(path.join(AKAR, "tools", "rilis.mjs"), "utf8");
    // [practice release 7] `functions:artifacts:setpolicy` asks "continue?" and takes --force as its yes; that
    // command only sets how long old function images are kept. No other firebase call may carry --force.
    const pakai = alat.split("\n").filter((b) => /["']--force["']/.test(b));
    assert.equal(pakai.length, 1);
    assert.match(pakai[0], /"functions:artifacts:setpolicy"/);
    assert.doesNotMatch(fs.readFileSync(path.join(AKAR, "tools", "lib", "rilis.mjs"), "utf8"), /["']--force["']/);
  });
});

describe("kosongkan.yml (spec 11.2; delete after 3 Jan 2027)", () => {
  it("is marked for deletion after 3 Jan 2027, and started only by hand with the two typed inputs", () => {
    assert.match(teks("kosongkan.yml"), /delete after 3 Jan 2027 \(spec 11\.2\)/);
    assert.deepEqual(Object.keys(kosongkan.on), ["workflow_dispatch"]);
    assert.deepEqual(Object.keys(kosongkan.on.workflow_dispatch.inputs).sort(), ["konfirmasi_kata", "konfirmasi_proyek", "tanpa_pulih"]);
  });

  it("shares the release's concurrency group (never overlaps a release) and never cancels a running one", () => {
    assert.deepEqual(kosongkan.concurrency, rilis.concurrency);
  });

  it("the production gate, as in rilis.yml: typed id and word, the owner's account, first attempt, default branch (checked twice)", () => {
    const awal = kosongkan.jobs["periksa-awal"].steps[0].run;
    const pre = kosongkan.jobs.kosongkan.steps.find((s) => s.id === "precheck").run;
    for (const r of [awal, pre]) {
      assert.match(r, /\$KONFIRMASI" != "kasir-toko-ih"/);
      assert.match(r, /\$KATA" != "KOSONGKAN"/);
      assert.match(r, /\$RUN_ATTEMPT" != "1"/);
      assert.match(r, /\$ACTOR_ID" != "6465917"/);
      assert.match(r, /\$EVENT_NAME" != "workflow_dispatch"/);
      assert.match(r, /refs\/heads\/\$DEFAULT_BRANCH/);
    }
    assert.equal(kosongkan.jobs.kosongkan.needs, "periksa-awal");
    assert.equal(idProyek("produksi"), "kasir-toko-ih");
  });

  it("the same Workload Identity sign-in as the production release, after the precheck; only that job may ask for a token", () => {
    const s = kosongkan.jobs.kosongkan.steps;
    const auth = s.findIndex((x) => String(x.uses).startsWith("google-github-actions/auth@"));
    assert.deepEqual(s[auth].with, rilis.jobs.produksi.steps.find((x) => String(x.uses).startsWith("google-github-actions/auth@")).with);
    assert.ok(s.findIndex((x) => x.id === "precheck") < auth);
    for (const [n, job] of Object.entries(kosongkan.jobs)) assert.equal((job.permissions ?? {})["id-token"] === "write", n === "kosongkan", n);
  });

  it("step 1 runs the tool with --coba (and prints the result), step 2 is the real run with the typed words, after it; production only", () => {
    const run = kosongkan.jobs.kosongkan.steps.filter((s) => /kosongkan-produksi\.mjs/.test(s.run ?? ""));
    assert.equal(run.length, 2);
    assert.match(run[0].run, /kosongkan-produksi\.mjs --cloud --lingkungan produksi --coba/);
    assert.match(run[0].run, /GITHUB_STEP_SUMMARY/);
    assert.match(run[0].run, /exit "\$KODE"/, "a refusal in step 1 fails the step");
    assert.doesNotMatch(run[0].run, /--ketik/);
    assert.match(run[1].run, /kosongkan-produksi\.mjs --cloud --lingkungan produksi --ketik-proyek "\$KONFIRMASI" --ketik-kata "\$KATA"/);
    assert.doesNotMatch(run[1].run, /--coba/);
    for (const r of run) assert.doesNotMatch(r.run, /--lingkungan (latihan|lokal)|--url/);
    assert.equal(kosongkan.jobs.kosongkan.env.KONFIRMASI, "${{ inputs.konfirmasi_proyek }}");
  });
});

describe("uji-pulih.yml (the restore drill, spec 12.3 #12)", () => {
  const pulih = baca("uji-pulih.yml");
  it("the production gate, checked twice, and the release's sign-in after it; only that job may ask for a token", () => {
    assert.deepEqual(Object.keys(pulih.on), ["workflow_dispatch"]);
    assert.deepEqual(pulih.concurrency, { group: "uji-pulih", "cancel-in-progress": false });
    const s = pulih.jobs.pulih.steps;
    for (const r of [pulih.jobs["periksa-awal"].steps[0].run, s.find((x) => x.id === "precheck").run]) {
      for (const p of [/\$KONFIRMASI" != "kasir-toko-ih"/, /\$RUN_ATTEMPT" != "1"/, /\$ACTOR_ID" != "6465917"/, /\$EVENT_NAME" != "workflow_dispatch"/, /refs\/heads\/\$DEFAULT_BRANCH/]) assert.match(r, p);
      assert.doesNotMatch(r, /KATA/);
    }
    assert.equal(pulih.jobs.pulih.needs, "periksa-awal");
    const auth = s.findIndex((x) => String(x.uses).startsWith("google-github-actions/auth@"));
    assert.deepEqual(s[auth].with, rilis.jobs.produksi.steps.find((x) => String(x.uses).startsWith("google-github-actions/auth@")).with);
    assert.ok(s.findIndex((x) => x.id === "precheck") < auth);
    for (const [n, job] of Object.entries(pulih.jobs)) assert.equal((job.permissions ?? {})["id-token"] === "write", n === "pulih", n);
  });

  it("each choice gives the tool exactly its own arguments; the typed name stays one word; a failure fails the run", () => {
    const run = pulih.jobs.pulih.steps.find((x) => x.name === "The drill").run;
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "alur-pulih-"));
    fs.writeFileSync(path.join(folder, "node"), '#!/bin/bash\nprintf "[%s]" "$@" > "$RUNNER_TEMP/arg"\necho "pulihkan: x"\nexit "${KODE_PALSU:-0}"\n', { mode: 0o755 });
    const jalan = (CARA, SALINAN = "", KODE_PALSU = "0") => {
      fs.rmSync(path.join(folder, "arg"), { force: true });
      const h = spawnSync("bash", ["-eo", "pipefail", "-c", run], { encoding: "utf8", env: { PATH: `${folder}:${process.env.PATH}`, CARA, SALINAN, KODE_PALSU, RUNNER_TEMP: folder, GITHUB_STEP_SUMMARY: path.join(folder, "s.md") } });
      return [h.status, fs.existsSync(path.join(folder, "arg")) ? fs.readFileSync(path.join(folder, "arg"), "utf8") : null];
    };
    const T = "[tools/uji-coba/pulihkan.mjs]";
    assert.deepEqual(jalan("lihat", "uji-pulih-1"), [0, T]);
    assert.deepEqual(jalan("pulihkan"), [0, `${T}[--jalankan]`]);
    assert.deepEqual(jalan("hapus", "uji-pulih-1 --jalankan; x"), [0, `${T}[--hapus][uji-pulih-1 --jalankan; x]`]);
    assert.deepEqual(jalan("hapus"), [0, `${T}[--hapus][]`]);
    assert.deepEqual(jalan("pulihkan", "", "1"), [1, `${T}[--jalankan]`]);
    assert.deepEqual(jalan("lain"), [1, null]);
    fs.rmSync(folder, { recursive: true, force: true });
  });
});

describe("uji.yml (spec 10.2: PostgreSQL 16 and 18)", () => {
  const uji = baca("uji.yml");
  it("a matrix of PostgreSQL 16 and 18 service containers; the test scripts exist in package.json", () => {
    assert.deepEqual(uji.jobs.uji.strategy.matrix.pg, ["16", "18"]);
    assert.equal(uji.jobs.uji.services.postgres.image, "postgres:${{ matrix.pg }}");
    const skrip = JSON.parse(fs.readFileSync(path.join(AKAR, "package.json"), "utf8")).scripts;
    for (const s of uji.jobs.uji.steps) {
      const m = /^npm run ([\w:-]+)$/.exec(String(s.run ?? ""));
      if (m) assert.ok(skrip[m[1]], `package.json has no script ${m[1]}`);
    }
  });
});

describe("firebase.json for the release", () => {
  const fb = JSON.parse(fs.readFileSync(path.join(AKAR, "firebase.json"), "utf8"));
  it("hosting serves web/dist as a single-page app; functions never upload *.local (the emulator's pepper)", () => {
    assert.equal(fb.hosting.public, "web/dist");
    assert.deepEqual(fb.hosting.rewrites, [{ source: "**", destination: "/index.html" }]);
    assert.ok(fb.functions[0].ignore.includes("*.local"));
    assert.ok(fb.functions[0].ignore.includes("node_modules"));
    assert.equal(fb.functions[0].runtime, "nodejs24");
  });
  it("the emulator settings of spec 1.3 are unchanged", () => {
    assert.deepEqual(fb.emulators.dataconnect, { host: "127.0.0.1", port: 9399 });
    assert.equal(fb.emulators.singleProjectMode, true);
  });
});

describe("akun-pertama.yml: the practice reset is never repeated by a re-run", () => {
  const langkah = baca("akun-pertama.yml").jobs["akun-pertama"].steps[0];
  /** Runs the first check step's script as GitHub would: its own env plus these values. */
  const jalankan = (env) => spawnSync("bash", ["-c", langkah.run], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, EVENT_NAME: "workflow_dispatch", REF: "refs/heads/main", DEFAULT_BRANCH: "main", NAMA: "Pemilik", ...env },
  });

  it("the header says a second run changes nothing only without atur_ulang", () => {
    assert.match(teks("akun-pertama.yml"), /a second run changes nothing\. That holds ONLY\s+# without atur_ulang/);
  });
  it("atur_ulang with run attempt 2 is refused with an error that says to press Run workflow", () => {
    const h = jalankan({ ATUR_ULANG: "true", RUN_ATTEMPT: "2" });
    assert.notEqual(h.status, 0);
    assert.match(h.stdout, /::error title=Refused::.*[Rr]e-run.*Run workflow/);
  });
  it("atur_ulang on the first attempt, and a plain re-run without atur_ulang, pass", () => {
    assert.equal(jalankan({ ATUR_ULANG: "true", RUN_ATTEMPT: "1" }).status, 0);
    assert.equal(jalankan({ ATUR_ULANG: "false", RUN_ATTEMPT: "2" }).status, 0);
  });
  it("the step receives the run attempt from github.run_attempt", () => {
    assert.equal(langkah.env.RUN_ATTEMPT, "${{ github.run_attempt }}");
  });
});
