// The web build of each cloud project, made as `rilis.mjs bangun-web` makes it (the same VITE_ variables, invented
// values), must pass the release's own check periksaBuildWeb: it names its own project and holds no other cloud
// project's id between quotes. A page that compares against the production id as a quoted string made every practice
// release refuse itself (23 Dec 2026), and a production release waits for the practice one.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { LINGKUNGAN_AWAN, idProyek, varWeb } from "../lib/rilis.mjs";
import { periksaBuildWeb } from "../rilis.mjs";

const AKAR = path.resolve(import.meta.dirname, "..", "..");

for (const l of LINGKUNGAN_AWAN) {
  it(`the ${l} build passes the release's build check`, () => {
    const proyek = idProyek(l);
    const dist = fs.mkdtempSync(path.join(os.tmpdir(), "uji-bangun-web-"));
    try {
      const konfig = { result: { sdkConfig: { projectId: proyek, apiKey: "contoh-kunci-web", appId: "1:2:web:3", authDomain: `${proyek}.firebaseapp.com` } } };
      const v = varWeb(konfig, proyek, "B");
      const h = spawnSync("npx", ["vite", "build", "--outDir", dist, "--emptyOutDir"], { cwd: path.join(AKAR, "web"), env: { ...process.env, ...v }, encoding: "utf8" });
      assert.equal(h.status, 0, h.stderr);
      periksaBuildWeb(dist, proyek);
    } finally {
      fs.rmSync(dist, { recursive: true, force: true });
    }
  });
}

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
