// The web build of each cloud project, made as `rilis.mjs bangun-web` makes it (the same VITE_ variables, invented
// values), must pass the release's own check periksaBuildWeb: it names its own project and holds no other cloud
// project's id between quotes. A page that compares against the production id as a quoted string made every practice
// release refuse itself (23 Dec 2026), and a production release waits for the practice one.
// [rev 3.56] The id as plain text is no proof: the two-cashier page holds the production id as a pattern in EVERY
// build, so a build for no project, or one on the fake backend (what `npm run uji:web` leaves in web/dist), passed
// the production check. The check now wants the build's own project variable and refuses the fake backend, and the
// release pins the adapter so a VITE_ADAPTER left in the environment cannot choose the fake.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { LINGKUNGAN_AWAN, idProyek, varWeb } from "../lib/rilis.mjs";
import { periksaBuildWeb } from "../rilis.mjs";

const AKAR = path.resolve(import.meta.dirname, "..", "..");

/** Environment of the machine without any VITE_ variable: each test sets its own. */
const tanpaVite = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("VITE_")));
const konfigUntuk = (proyek) => ({ result: { sdkConfig: { projectId: proyek, apiKey: "contoh-kunci-web", appId: "1:2:web:3", authDomain: `${proyek}.firebaseapp.com` } } });
const PALSU_DIPILIH = /VITE_ADAPTER["'`]?\s*:\s*["'`]palsu["'`]/;

/** Builds web/ into a temporary folder, hands it to `f`, and removes it. */
function denganBuild(env, f, argumen = []) {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), "uji-bangun-web-"));
  try {
    const h = spawnSync("npx", ["vite", "build", "--outDir", dist, "--emptyOutDir", ...argumen], { cwd: path.join(AKAR, "web"), env, encoding: "utf8" });
    assert.equal(h.status, 0, h.stderr);
    f(dist);
  } finally {
    fs.rmSync(dist, { recursive: true, force: true });
  }
}

function semuaJs(dir) {
  let t = "";
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) t += semuaJs(f);
    else if (/\.(js|html)$/.test(e.name)) t += fs.readFileSync(f, "utf8");
  }
  return t;
}

for (const l of LINGKUNGAN_AWAN) {
  it(`the ${l} build passes the release's build check, also when the machine's environment asks for the fake backend`, () => {
    const proyek = idProyek(l);
    const v = varWeb(konfigUntuk(proyek), proyek, "B");
    // as rilis.mjs bangun-web: the machine's environment first, the release's own values on top
    denganBuild({ ...tanpaVite(), VITE_ADAPTER: "palsu", ...v }, (dist) => {
      periksaBuildWeb(dist, proyek);
      assert.doesNotMatch(semuaJs(dist), PALSU_DIPILIH, "the release's own values must choose the real backend");
    });
  });
}

it("a build made for no project at all is refused for every cloud project", () => {
  denganBuild(tanpaVite(), (dist) => {
    for (const l of LINGKUNGAN_AWAN) assert.throws(() => periksaBuildWeb(dist, idProyek(l)), /does not name .*wrong build/, l);
  });
});

it("a fake-backend build that carries a project's own values is refused for that project", () => {
  for (const l of LINGKUNGAN_AWAN) {
    const proyek = idProyek(l);
    denganBuild({ ...tanpaVite(), ...varWeb(konfigUntuk(proyek), proyek, "B"), VITE_ADAPTER: "palsu" }, (dist) => {
      assert.throws(() => periksaBuildWeb(dist, proyek), /fake backend.*wrong build/, l);
    });
  }
});

it("the build `npm run uji:web` leaves in web/dist (mode palsu) is refused for every cloud project", () => {
  denganBuild(tanpaVite(), (dist) => {
    for (const l of LINGKUNGAN_AWAN) assert.throws(() => periksaBuildWeb(dist, idProyek(l)), /wrong build/, l);
  }, ["--mode", "palsu"]);
});

it("no page source holds a cloud project's id between quotes", () => {
  const ids = LINGKUNGAN_AWAN.map((l) => idProyek(l));
  const temuan = [];
  const telusur = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) telusur(f);
      else if (/\.(ts|tsx|html)$/.test(e.name)) {
        const t = fs.readFileSync(f, "utf8");
        for (const p of ids) if (new RegExp(`["'\`]${p}["'\`]`).test(t)) temuan.push(`${path.relative(AKAR, f)}: ${p}`);
      }
    }
  };
  telusur(path.join(AKAR, "web", "src"));
  assert.deepEqual(temuan, []);
});
