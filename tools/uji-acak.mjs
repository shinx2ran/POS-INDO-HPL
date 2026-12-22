#!/usr/bin/env node
// The random bug hunt of projects and commissions, with new seeds every time (docs/PLAN.md, "Review of 22 Dec 2026").
//   npm run uji:acak            6 seeds for the till, 4 for the database
//   npm run uji:acak -- 20      20 seeds for each
//   npm run uji:acak -- benih 7,8,9    these seeds again (a failure names its seed and its last steps)
// Till: web/test/komisi-kasir-acak.test.tsx, a cashier who presses anything while answers come late or get lost and another till pays the same
// people. Database: db/tests/komisi-acak.test.ts, random actions against an independent model of the spec. Practice data only: it never
// touches a real project. Do not run it beside another database or emulator command.
import { spawnSync } from "node:child_process";

const [a, b] = process.argv.slice(2);
const awal = Math.floor(Date.now() / 1000) % 1_000_000;
const deret = (n) => Array.from({ length: n }, (_, i) => awal + i).join(",");
if (a !== undefined && a !== "benih" && !/^[1-9]\d{0,2}$/.test(a)) { console.error("Usage: npm run uji:acak [-- <1..999> | benih <seed,seed>]"); process.exit(2); }
if (a === "benih" && !/^\d+(,\d+)*$/.test(b ?? "")) { console.error("Give the seeds: npm run uji:acak -- benih 7,8,9"); process.exit(2); }
const kasir = a === "benih" ? b : deret(Number(a ?? 6));
const db = a === "benih" ? b : deret(Number(a ?? 4));

const jalan = (perintah, arg, env = {}) => spawnSync(perintah, arg, { stdio: "inherit", env: { ...process.env, ...env } }).status === 0;
console.log(`Till, seeds ${kasir}`);
const satu = jalan("npx", ["vitest", "run", "--project", "web", "web/test/komisi-kasir-acak.test.tsx"], { BENIH: kasir });
console.log(`Database, seeds ${db}`);
const dua = jalan(process.execPath, ["tools/pg-lokal.mjs", "pastikan"])
  && jalan("npx", ["vitest", "run", "--project", "db", "db/tests/komisi-acak.test.ts"], { KOMISI_ACAK_BENIH: db });
console.log(satu && dua ? "No bug found with these seeds." : `A bug or a broken test: run it again with "npm run uji:acak -- benih ${satu ? db : kasir}".`);
process.exit(satu && dua ? 0 : 1);
