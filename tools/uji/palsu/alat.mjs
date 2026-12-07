#!/usr/bin/env node
// Fake gcloud and firebase for tools/uji/rilis-langkah.test.mjs. Never calls Google.
// FAKE_NAMA: "gcloud" or "firebase"; FAKE_LOG: every call is appended as "<nama>\t<args>";
// FAKE_SKENARIO: JSON file [{ nama, cocok (regex on the joined args), jawaban: [{ keluar, galat, status }] }];
// the first matching rule answers; its answers are used in turn (the last one repeats), counted in
// FAKE_SKENARIO + ".hitung". A call no rule matches fails, so an unexpected command fails the test.
import fs from "node:fs";

const nama = process.env.FAKE_NAMA ?? "?";
const args = process.argv.slice(2).join(" ");
fs.appendFileSync(process.env.FAKE_LOG, `${nama}\t${args}\n`);
const aturan = JSON.parse(fs.readFileSync(process.env.FAKE_SKENARIO, "utf8"));
const berkasHitung = process.env.FAKE_SKENARIO + ".hitung";
const hitung = fs.existsSync(berkasHitung) ? JSON.parse(fs.readFileSync(berkasHitung, "utf8")) : {};
const i = aturan.findIndex((a) => a.nama === nama && new RegExp(a.cocok).test(args));
if (i < 0) {
  process.stderr.write(`fake ${nama}: no rule for: ${args}\n`);
  process.exit(97);
}
const n = hitung[i] ?? 0;
hitung[i] = n + 1;
fs.writeFileSync(berkasHitung, JSON.stringify(hitung));
const j = aturan[i].jawaban[Math.min(n, aturan[i].jawaban.length - 1)] ?? {};
if (j.keluar) process.stdout.write(j.keluar);
if (j.galat) process.stderr.write(j.galat);
process.exit(j.status ?? 0);
