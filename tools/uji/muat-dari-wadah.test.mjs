// tools/muat-dari-wadah.mjs and tools/lib/wadah.mjs: the tool as a real child process with an in-memory bucket behind the
// injected fetch, and the load tool's cloud route against a scratch local database (POS_SQL_PALSU_URL). The point of
// most checks: what is private reaches the uploaded report and NEVER the tool's own output. Invented data only.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import YAML from "yaml";
import { urlDb } from "../lib/koneksi.mjs";
import { idProyek, nama } from "../lib/rilis.mjs";
import { BATAS_BYTE, GalatWadah, bukaWadah } from "../lib/wadah.mjs";
import { susunArgumen, utama } from "../muat-dari-wadah.mjs";
import { AKAR, PEMILIK_UJI, bukaKlien, folderSementara, siapkanServer, tanpaCapWaktu } from "./bantu.mjs";
import { AWALAN_BARIS_DILEWATI, AWALAN_BARIS_TIDAK_DIMUAT, TANDA_DAFTAR_TIDAK_COCOK, TANDA_TIDAK_DIKETAHUI } from "../lib/saldo-awal.mjs";
import * as saldo from "../lib/saldo-awal.mjs";
import { HEADER_HITUNG, berkasBarang, berkasHitung, berkasPiutang, buatXlsx, dbDunia, serial } from "./saldo-bantu.mjs";

const RAHASIA_BADAN = "BADAN-JAWABAN-RAHASIA"; // in every refusal's body: must never be printed

/**
 * A fake Cloud Storage: `s.isi` maps object names to base64 text (or { besar: bytes }), pages of 2 names.
 * `s.tolak` maps list | download | upload to a status to answer; `s.gagal` maps them to a list of failures that are used up
 * one by one: a status, "putus" (no answer), "terpotong" (the answer stops halfway) or "tersimpan" (an upload is stored, but its
 * answer is lost). `s.waktu` maps object names to their upload time (else 31 Dec 2026, 17.15 WIB), `s.diubah` to a later change
 * of their metadata, `s.generasi` to their generation (else "1"). `s.gantiSetelahDaftar` replaces objects once the listing is
 * complete: [name, base64 text, upload time]. Self-contained: its source also runs in the child.
 */
function ambilPalsu(s) {
  s.panggilan = [];
  return async (alamat, init = {}) => {
    const u = new URL(alamat);
    const kerja = u.pathname.startsWith("/upload/") ? "upload" : u.searchParams.get("alt") === "media" ? "download" : "list";
    s.panggilan.push(`${kerja} ${u.pathname.split("/b/")[1].split("/")[0]}`);
    if (init.headers?.authorization !== "Bearer token-uji") return new Response(s.badan, { status: 401 });
    if (s.tolak?.[kerja]) return new Response(s.badan, { status: s.tolak[kerja] });
    const gagal = s.gagal?.[kerja]?.shift();
    if (gagal === "putus") throw new TypeError(s.badan);
    if (gagal === "terpotong") return new Response(new ReadableStream({ start: (c) => { c.enqueue(new TextEncoder().encode('{"items": [')); }, pull: (c) => c.error(new TypeError(s.badan)) }));
    if (gagal && gagal !== "tersimpan") return new Response(s.badan, { status: gagal });
    if (kerja === "upload") {
      const n = u.searchParams.get("name");
      if (u.searchParams.get("ifGenerationMatch") === "0" && s.isi[n] !== undefined) return new Response(s.badan, { status: 412 });
      if (s.tanpaTimpa && s.isi[n] !== undefined) return new Response(s.badan, { status: 403 });
      s.isi[n] = Buffer.from(init.body).toString("base64");
      if (gagal === "tersimpan") throw new TypeError(s.badan);
      return Response.json({ rahasia: s.badan });
    }
    if (kerja === "download") {
      const n = decodeURIComponent(u.pathname.split("/o/")[1]);
      const o = s.isi[n];
      const generasi = u.searchParams.get("generation");
      if (o === undefined || (generasi !== null && generasi !== (s.generasi?.[n] ?? "1"))) return new Response(s.badan, { status: 404 });
      const data = typeof o === "string" ? Buffer.from(o, "base64") : Buffer.alloc(o.besar);
      return new Response(data, { headers: s.tanpaUkuran ? {} : { "content-length": String(data.length) } });
    }
    const semua = Object.keys(s.isi).filter((n) => n.startsWith(u.searchParams.get("prefix"))).sort();
    const mulai = Number(u.searchParams.get("pageToken") ?? 0);
    const lagi = mulai + 2 < semua.length ? { nextPageToken: String(mulai + 2) } : {};
    const kolom = /items\(([^)]*)\)/.exec(u.searchParams.get("fields"))[1].split(","); // the real one answers only what is asked for
    const items = semua.slice(mulai, mulai + 2).map((name) => {
      const timeCreated = s.waktu?.[name] ?? "2026-12-31T10:15:00.250Z";
      const o = { name, timeCreated, updated: s.diubah?.[name] ?? timeCreated, generation: s.generasi?.[name] ?? "1",
        size: String(typeof s.isi[name] === "string" ? Buffer.from(s.isi[name], "base64").length : s.isi[name].besar) };
      return Object.fromEntries(kolom.map((x) => [x, o[x]]));
    });
    if (!lagi.nextPageToken) {
      for (const [n, isi, waktu] of s.gantiSetelahDaftar?.splice(0) ?? []) {
        s.isi[n] = isi;
        (s.waktu ??= {})[n] = waktu;
        (s.generasi ??= {})[n] = "2";
      }
    }
    return Response.json({ ...(items.length ? { items } : {}), ...lagi });
  };
}

const b64 = (x) => Buffer.from(x).toString("base64");
const DEPLOY = nama(idProyek("latihan")).dbDeploy;
const DEPLOY_PRODUKSI = nama(idProyek("produksi")).dbDeploy;
const PEMILIK = "firebaseowner_posdb_public"; // the role the load tool takes on the cloud route
const GITHUB = { GITHUB_ACTIONS: "true", GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_RUN_ATTEMPT: "1" };
const LUAR_GITHUB = { GITHUB_ACTIONS: "", GITHUB_EVENT_NAME: "", GITHUB_RUN_ATTEMPT: "" };

let dir;
let supir;
before(() => {
  dir = folderSementara("wadah");
  supir = path.join(dir, "supir.mjs");
  // the real tool with only the network and the sign-in replaced; the bucket's end state goes back in a file
  fs.writeFileSync(supir, `import fs from "node:fs";
import { utama } from ${JSON.stringify(pathToFileURL(path.join(AKAR, "tools", "muat-dari-wadah.mjs")).href)};
${ambilPalsu.toString()}
const [berkas, ...argv] = process.argv.slice(2);
const s = JSON.parse(fs.readFileSync(berkas, "utf8"));
const kode = await utama(argv, { ambil: ambilPalsu(s), token: async () => "token-uji", jeda: async (ms) => { (s.jeda ??= []).push(ms); } });
fs.writeFileSync(berkas, JSON.stringify(s));
process.exit(kode);
`);
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

let db;
let k;
let su;
const rolDibuat = [];
before(async () => {
  await siapkanServer();
  db = await dbDunia("wadah");
  k = await bukaKlien(db.url);
  su = await bukaKlien(urlDb("postgres"));
  for (const [r, opsi] of [[PEMILIK, "NOLOGIN"], [DEPLOY, "LOGIN"], [DEPLOY_PRODUKSI, "LOGIN"]]) {
    const ada = await su.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [r]);
    if (ada.rowCount) continue;
    await su.query(`CREATE ROLE ${su.escapeIdentifier(r)} ${opsi} NOSUPERUSER`);
    rolDibuat.push(r);
  }
  await su.query(`GRANT ${PEMILIK_UJI} TO ${PEMILIK}`);
  for (const r of [DEPLOY, DEPLOY_PRODUKSI]) await su.query(`GRANT ${PEMILIK} TO ${su.escapeIdentifier(r)}`);
});
after(async () => {
  await k?.end();
  await db?.hapus();
  if (!su) return;
  if (!rolDibuat.includes(PEMILIK)) await su.query(`REVOKE ${PEMILIK_UJI} FROM ${PEMILIK}`).catch(() => {});
  for (const r of rolDibuat.reverse()) await su.query(`DROP ROLE IF EXISTS ${su.escapeIdentifier(r)}`).catch(() => {});
  await su.end();
});

let ke = 0;
/** Runs the tool; `isi` maps object names to their bytes. Also proves, every time, that the temp folder is gone. */
function jalan(args, isi = {}, { env = LUAR_GITHUB, ...keadaan } = {}) {
  const berkas = path.join(dir, `keadaan-${++ke}.json`);
  const tmp = path.join(dir, `tmp-${ke}`);
  fs.mkdirSync(tmp);
  fs.writeFileSync(berkas, JSON.stringify({ badan: RAHASIA_BADAN, ...keadaan, isi: Object.fromEntries(Object.entries(isi).map(([n, x]) => [n, x.besar ? x : b64(x)])) }));
  const h = spawnSync(process.execPath, [supir, berkas, ...args], { cwd: AKAR, encoding: "utf8", timeout: 300_000,
    env: { ...process.env, POS_SQL_PALSU_URL: urlDb("postgres"), POS_SQL_PALSU_DB: db.db, TMPDIR: tmp, ...env } });
  const s = JSON.parse(fs.readFileSync(berkas, "utf8"));
  const publik = `${h.stdout}\n${h.stderr}`;
  assert.deepEqual(fs.readdirSync(tmp), [], "the temp folder is gone");
  assert.ok(!publik.includes(RAHASIA_BADAN), publik);
  const laporan = Object.keys(s.isi).filter((n) => n.startsWith("keluar/"));
  return { status: h.status, publik, laporan, teks: laporan.length ? Buffer.from(s.isi[laporan[0]], "base64").toString("utf8") : null, panggilan: s.panggilan, jeda: s.jeda ?? [], tmp };
}
/** The tool in this process with a load tool that only notes its arguments and files: for what is decided before it runs.
 *  `muat`: how that load tool ends (`laporan` null: no report file; `folder`: a folder lies there, so it cannot be read; `lempar`: running it
 *  throws). `tokenGagal`: the calls for a token, counted from 1, that fail. */
async function tiruan(args, isi = {}, { muat = { kode: 0, laporan: "SELESAI" }, tokenGagal = [], ...keadaan } = {}) {
  const s = { badan: RAHASIA_BADAN, ...keadaan, isi: Object.fromEntries(Object.entries(isi).map(([n, x]) => [n, x.besar ? x : b64(x)])) };
  const publik = [];
  const muatan = [];
  let nToken = 0;
  const token = async () => {
    if (tokenGagal.includes(++nToken)) throw new Error(RAHASIA_BADAN);
    return "token-uji";
  };
  const status = await utama(args, { env: { ...process.env, ...LUAR_GITHUB }, ambil: ambilPalsu(s), token, jeda: async () => {},
    waktu: () => new Date("2027-01-01T02:00:00Z"), cetak: (t) => publik.push(t),
    jalankan: async (a) => {
      const letak = a[a.indexOf("--laporan") + 1];
      muatan.push({ args: a, berkas: fs.readdirSync(path.dirname(letak)).sort() });
      if (muat.lempar) throw new Error(RAHASIA_BADAN);
      if (muat.folder) fs.mkdirSync(letak);
      else if (muat.laporan !== null) fs.writeFileSync(letak, `${muat.laporan}\n`);
      return { kode: muat.kode, keluar: muat.keluar ?? "", galat: muat.galat ?? "", mulai: muat.mulai };
    } });
  assert.ok(!publik.join("\n").includes(RAHASIA_BADAN), publik.join("\n"));
  const laporan = Object.keys(s.isi).filter((n) => n.startsWith("keluar/"));
  return { status, publik: publik.join("\n"), muatan, panggilan: s.panggilan, teks: laporan.length ? Buffer.from(s.isi[laporan[0]], "base64").toString("utf8") : null };
}
/** The strict rule's refusal of `n` names in masuk/<toko>/, word for word. */
const TAK_DIKENAL = (n, toko = "CV") => `Refused: files in masuk/${toko}/ whose names this tool does not read: ${n}. It reads only hitung.xlsx, templat-barang.xlsx, templat-pelanggan.xlsx, laporan-penjualan.xlsx, laporan-stok-aktual.xlsx, lanjut-tanpa-stok.txt, lanjut-tanpa-piutang.txt, muat-juga.txt, written exactly like this. Rename or remove the others; which ones they are is only in the private report. Nothing was run.`;
const TOQOO_DUA = "Toqoo reports (laporan-penjualan.xlsx, laporan-stok-aktual.xlsx): both given to the load tool";
const TOQOO_TIDAK = "Toqoo reports (laporan-penjualan.xlsx, laporan-stok-aktual.xlsx): none read; sales after the count are NOT taken out";
/** [rev 3.56] The public counts of unread sheets and of a twin's earlier sales, word for word. */
const LEMBAR_TIDAK_DIBACA = (n) => `Visible sheets of hitung.xlsx that were NOT read: ${n}${n > 0 ? ". Read the report." : ""}`;
const KEMBAR_SEBELUM = (n) => `Sales rows of a twin item typed before its old stock was counted (not taken out): ${n}${n > 0 ? ". Read the report." : ""}`;
const LEMBAR_TERSEMBUNYI = (n) => `Hidden sheets of hitung.xlsx that were NOT read: ${n}${n > 0 ? ". Read the report." : ""}`;
const BARIS_GANDA = (n) => `Count rows that are in the file twice (same item, quantity and time): ${n}${n > 0 ? ". Read the report." : ""}`;
const SUDAH_PUNYA = (n) => `Items of this file that already have opening stock: ${n}${n > 0 ? ". Read the report." : ""}`;
const JAM_ANGKA = (n) => `Count rows whose time is a bare number below 1 (0.45 = 10:48 as read; 00:45 if it was typed with a dot): ${n}${n > 0 ? ". Read the report." : ""}`;
const JAM_DINI = (n) => `Count rows with a time before 06:00: ${n}${n > 0 ? ". Read the report." : ""}`;
const EKSPOR_BERAKHIR = (n) => `Sales export ends before the last count time (1 = yes, 0 = no): ${n}${n > 0 ? ". Read the report." : ""}`;
const INGAT = "Reminder: a late sheet is being loaded; items the first load sold out are not checked: see the report";
const latihan = (jenis, toko, ...lain) => ["--lingkungan", "latihan", "--jenis", jenis, "--toko", toko, ...lain];

const TABEL = ["batch_saldo_awal", "lapisan_stok", "mutasi_stok", "piutang_awal", "sesi_kas", "permintaan_aksi", "log_audit"];
async function jejak() {
  const r = await k.query(TABEL.map((t) => `SELECT '${t}' AS t, count(*)::int AS n FROM ${t}`).join(" UNION ALL "));
  return Object.fromEntries(r.rows.map((x) => [x.t, x.n]));
}

// 7 kaleng at Rp 61.237 = Rp 428.659
const HITUNG = berkasHitung([{ nama: "Hitung", baris: [["UJI-T2", 7]] }]);
const BARANG = berkasBarang([["UJI-T2", "kaleng", 1, 61237]]);

describe("the load through the bucket, against a database", () => {
  it("a dry run writes nothing to the database, does not read deeper folders and uploads the full report", async () => {
    const awal = await jejak();
    const h = jalan(latihan("stok", "TOKO2"), { "masuk/TOKO2/": "", "masuk/TOKO2/hitung.xlsx": HITUNG, "masuk/TOKO2/templat-barang.xlsx": BARANG,
      "masuk/TOKO2/lama/": "", "masuk/TOKO2/lama/Daftar Rahasia.xlsx": "x", "masuk/TOKO2/lama/hitung.xlsx": "x", "masuk/CV/templat-pelanggan.xlsx": "x" });
    assert.equal(h.status, 0, h.publik + h.teks);
    assert.deepEqual(await jejak(), awal);
    assert.equal(h.laporan.length, 1);
    assert.match(h.laporan[0], /^keluar\/TOKO2\/\d{8}-\d{6}Z-stok-coba\.txt$/);
    // the whole public output, word for word
    assert.equal(h.publik.trim(), [
      "Opening load: environment latihan, jenis stok, toko TOKO2, dry run (nothing is written to the database)",
      "Files found in masuk/TOKO2/: hitung.xlsx, templat-barang.xlsx; in deeper folders (not read): 2",
      TOQOO_TIDAK,
      LEMBAR_TIDAK_DIBACA(0),
      LEMBAR_TERSEMBUNYI(0),
      BARIS_GANDA(0),
      "Result: OK",
      `Report: ${h.laporan[0]} in the bucket indo-hpl-pos-latihan-saldo-awal`,
    ].join("\n"));
    assert.ok(h.panggilan.every((p) => p.endsWith(" indo-hpl-pos-latihan-saldo-awal")));
    assert.match(h.teks, /exit code 0/);
    assert.match(h.teks, /SIMULASI SELESAI/);
    assert.match(h.teks, /Rp 428\.659/);
    assert.ok(h.teks.includes(`${h.tmp}/saldo-awal-`), "the files lay in a fresh folder under the temp folder, which is empty now");
  });

  it("an item name, an amount and a customer's row from the files reach the report and never the public output", () => {
    const barang = jalan(latihan("stok", "TOKO2"), {
      "masuk/TOKO2/hitung.xlsx": berkasHitung([{ nama: "Hitung", baris: [["Lampu Karangan Zamrud", 3], ["UJI-T2", 7]] }]),
      "masuk/TOKO2/templat-barang.xlsx": berkasBarang([["UJI-T2", "kaleng", 1, "61237,5"]]) });
    assert.equal(barang.status, 1);
    const piutang = jalan(latihan("piutang_awal", "CV"), {
      "masuk/CV/templat-pelanggan.xlsx": berkasPiutang([["Bapak Karangan Zamrud", "CV", "NK-7731", "2026-11-03", null, 7654321, "Ya", null], ["PLG-A", "CV", "NK-7732", "2026-11-04", null, 1234567, "Ya", null]]) });
    assert.equal(piutang.status, 1);
    // the load tool quotes a bad line of a row-number file in its error output
    const galat = jalan(latihan("piutang_awal", "CV"), {
      "masuk/CV/templat-pelanggan.xlsx": berkasPiutang([["PLG-A", "CV", "x", "2026-11-04", null, 1000, "Ya", null]]), "masuk/CV/muat-juga.txt": "utang Karangan Zamrud 7.654.321\n" },
    { waktu: { "masuk/CV/muat-juga.txt": "2026-12-31T11:00:00.000Z" } });
    assert.equal(galat.status, 1);
    for (const [h, rahasia] of [[barang, ["lampu karangan zamrud", "61237,5"]], [piutang, ["karangan zamrud", "1.234.567"]], [galat, ["karangan zamrud", "7.654.321"]]]) {
      for (const r of rahasia) {
        assert.ok(h.teks.toLowerCase().includes(r), `${r} is not in the report:\n${h.teks}`);
        assert.ok(!h.publik.toLowerCase().includes(r), h.publik);
      }
      assert.match(h.publik, /Result: MASALAH or refused/);
      assert.doesNotMatch(h.publik, /zamrud|karangan|UJI-|PLG-|NK-|Rp|Error/i);
    }
  });

  it("a real run loads; the same files again are refused with the reason only in the report", async () => {
    const isi = { "masuk/TOKO2/hitung.xlsx": HITUNG, "masuk/TOKO2/templat-barang.xlsx": BARANG };
    const h = jalan(latihan("stok", "TOKO2", "--muat", "--nomor-batch", "WADAH-1"), isi);
    assert.equal(h.status, 0, h.publik + h.teks);
    assert.match(h.publik, /REAL RUN[^]*Result: OK/);
    assert.match(h.laporan[0], /Z-stok-muat\.txt$/);
    const b = await k.query("SELECT nomor_batch, total_nilai::text AS nilai FROM batch_saldo_awal WHERE jenis = 'stok'");
    assert.deepEqual(b.rows, [{ nomor_batch: "WADAH-1", nilai: "428659" }]);
    const awal = await jejak();
    const lagi = jalan(latihan("stok", "TOKO2", "--muat"), isi);
    assert.equal(lagi.status, 1);
    assert.match(lagi.teks, /sudah punya muatan stok awal: batch WADAH-1/);
    assert.doesNotMatch(lagi.publik, /WADAH-1/);
    assert.deepEqual(await jejak(), awal);
  });

  it("modal_awal and stok-nol need no file; the float is the store's own Modal awal laci; a failed upload after a real load is exit 2", async () => {
    const nol = jalan(latihan("stok-nol", "CV"));
    assert.equal(nol.status, 0, nol.publik + nol.teks);
    assert.match(nol.teks, /muatan stok KOSONG untuk toko CV/);
    const h = jalan(latihan("modal_awal", "CV", "--muat"), {}, { tolak: { upload: 403 } });
    assert.equal(h.status, 2, h.publik);
    assert.deepEqual(h.laporan, []);
    assert.match(h.publik, /Result: OK\nThe report could NOT be uploaded: upload: refused by Cloud Storage \(HTTP 403\)\nThe load itself was done: do not run it again\.\n/);
    assert.doesNotMatch(tanpaCapWaktu(h.publik), /Rp|300/);
    const s = await k.query("SELECT modal_awal::text AS m FROM sesi_kas s JOIN toko t ON t.id = s.toko_id WHERE t.kode = 'CV'");
    assert.deepEqual(s.rows, [{ m: "300000" }]); // the default of pasang_awal
  });
});

// [rev 3.56] each of these let a wrong or incomplete opening load pass as a clean one
describe("a load that is not what the owner meant", () => {
  const stokCv = (baris) => ({ "masuk/CV/hitung.xlsx": berkasHitung([{ nama: "Hitung", baris }]),
    "masuk/CV/templat-barang.xlsx": berkasBarang([["UJI-PLF", "batang", 1, 20000], ["UJI-LEM", "kaleng", 1, 9000]]) });
  const LISTING_SAJA = (h) => assert.ok(h.panggilan.every((p) => p.startsWith("list ")), h.panggilan.join());
  const SATU_LAPORAN = "Refused: only one of laporan-penjualan.xlsx and laporan-stok-aktual.xlsx is there. Upload both, or remove the one. Nothing was run.";
  const utang = (...baris) => berkasPiutang(baris.map(([k, toko, no, sisa]) => [k, toko, no, "2026-11-03", null, sisa, "Ya", null]));
  const jumlahUtang = async () => (await k.query("SELECT count(*)::int AS n, coalesce(sum(jumlah), 0)::text AS rp FROM piutang_awal")).rows[0];

  it("only one of the two Toqoo reports: refused, dry and real, and the unreduced count is not loaded", async () => {
    const awal = await jejak();
    const isi = { ...stokCv([["UJI-PLF", 10]]), "masuk/CV/laporan-penjualan.xlsx": "x" };
    for (const lain of [["--muat"], []]) {
      const h = jalan(latihan("stok", "CV", ...lain), isi);
      assert.deepEqual(await jejak(), awal, `exit ${h.status}: the unreduced count was loaded`);
      assert.equal(h.status, 1, h.publik);
      assert.equal(h.publik.trim().split("\n").at(-1), SATU_LAPORAN);
      LISTING_SAJA(h);
    }
    const OPNAME = "00000000-0000-4000-8000-0000000000aa";
    for (const nama of ["laporan-penjualan.xlsx", "laporan-stok-aktual.xlsx"]) {
      const h = await tiruan(latihan("stok", "CV", "--opname", OPNAME, "--muat"), { "masuk/CV/templat-barang.xlsx": "x", [`masuk/CV/${nama}`]: "x" });
      assert.equal(h.status, 1, h.publik);
      assert.ok(h.publik.endsWith(SATU_LAPORAN), h.publik);
      assert.deepEqual(h.muatan, []);
    }
  });

  it("a row list left from the stock load never drops a debt: the shared name is refused for both jenis", async () => {
    const isi = { ...stokCv([["UJI-PLF", 10], ["TIDAK-ADA", 4]]), "masuk/CV/lanjut-tanpa.txt": "3\n",
      "masuk/CV/templat-pelanggan.xlsx": utang(["PLG-A", "CV", "N1", 1000000], ["PLG-B", "CV", "N2", 25000000], ["PLG-C", "CV", "N3", 500000]) };
    const awal = await jejak();
    // [rev 3.56] the advice is never to rename it: a renamed list gets a new time and would pass the age rule
    for (const jenis of ["piutang_awal", "stok"]) {
      const h = jalan(latihan(jenis, "CV", "--muat"), isi);
      assert.deepEqual(await jejak(), awal, `exit ${h.status}, debts in the books: ${JSON.stringify(await jumlahUtang())}, the file has 3 of 26500000`);
      assert.equal(h.status, 1, h.publik);
      assert.match(h.publik, /\nRefused: lanjut-tanpa\.txt is no longer used\. Remove it\. If rows must still be left out, write a NEW list for the current Excel file and name it lanjut-tanpa-stok\.txt or lanjut-tanpa-piutang\.txt\. Nothing was run\.\s*$/);
      LISTING_SAJA(h);
    }
  });

  it("a row list must name the sheet on every line; a bare row number is refused before anything runs", async () => {
    for (const [jenis, nama, isi] of [["stok", "lanjut-tanpa-stok.txt", { "masuk/CV/hitung.xlsx": "x", "masuk/CV/templat-barang.xlsx": "x" }],
      ["piutang_awal", "lanjut-tanpa-piutang.txt", { "masuk/CV/templat-pelanggan.xlsx": "x" }]]) {
      const waktu = { [`masuk/CV/${nama}`]: "2026-12-31T10:16:00.000Z" };
      for (const [teks, n] of [["Zamrud!3\n4\n", 1], ["3", 1], ["Zamrud!0\nzamrud\n", 2], ["!3", 1]]) {
        const h = await tiruan(latihan(jenis, "CV", "--muat"), { ...isi, [`masuk/CV/${nama}`]: teks }, { waktu });
        assert.equal(h.status, 1, h.publik);
        assert.ok(h.publik.endsWith(`Refused: lines in ${nama} that are not written <lembar>!<baris> (sheet name, exclamation mark, row number): ${n}. Nothing was run.`), h.publik);
        assert.doesNotMatch(h.publik, /zamrud/i);
        assert.deepEqual(h.muatan, []);
      }
      const baik = await tiruan(latihan(jenis, "CV"), { ...isi, [`masuk/CV/${nama}`]: "\ufeff# catatan zamrud\r\nLembar A!3\r\n\r\nlembar a!03\r\nLembar B!3\r\n" }, { waktu, muat: { kode: 0, laporan: `${AWALAN_BARIS_DILEWATI}2` } });
      assert.equal(baik.status, 0, baik.publik);
      assert.match(baik.publik, new RegExp(`\nRows left out on request \\(${nama}\\): 2\nResult: OK\n`));
      assert.doesNotMatch(baik.publik, /zamrud|lembar/i);
    }
  });

  it("a row list not uploaded after its data file is refused; with a count's id every list is refused", async () => {
    const T = (menit) => new Date(Date.UTC(2026, 11, 31, 10, menit)).toISOString();
    for (const [jenis, nama, data, lain] of [["stok", "lanjut-tanpa-stok.txt", "hitung.xlsx", { "masuk/CV/templat-barang.xlsx": "x" }], ["piutang_awal", "lanjut-tanpa-piutang.txt", "templat-pelanggan.xlsx", {}]]) {
      const isi = { ...lain, [`masuk/CV/${data}`]: "x", [`masuk/CV/${nama}`]: "Hitung!3" };
      const pada = (menit) => ({ waktu: { [`masuk/CV/${data}`]: T(30), [`masuk/CV/${nama}`]: T(menit) } });
      for (const menit of [29, 30]) {
        const h = await tiruan(latihan(jenis, "CV", "--muat"), isi, pada(menit));
        assert.equal(h.status, 1, h.publik);
        assert.ok(h.publik.endsWith(`Refused: ${nama} is older than ${data}. Remove it, or upload it again if its rows are still right. Nothing was run.`), h.publik);
        assert.deepEqual(h.muatan, []);
      }
      assert.equal((await tiruan(latihan(jenis, "CV", "--muat"), isi, pada(31))).status, 0);
    }
    // the other jenis' list is not this run's business
    const lain = await tiruan(latihan("piutang_awal", "CV"), { "masuk/CV/templat-pelanggan.xlsx": "x", "masuk/CV/lanjut-tanpa-stok.txt": "3" });
    assert.equal(lain.status, 0, lain.publik);
    assert.ok(!lain.muatan[0].args.includes("--lanjut-tanpa"));

    const opname = (waktu) => tiruan(latihan("stok", "CV", "--opname", "00000000-0000-4000-8000-0000000000aa"),
      { "masuk/CV/templat-barang.xlsx": "x", "masuk/CV/lanjut-tanpa-stok.txt": "Hitung!3" }, { waktu: { "masuk/CV/lanjut-tanpa-stok.txt": waktu } });
    // an old list and one uploaded a minute ago alike (the tests' clock says 2027-01-01 02:00 UTC)
    for (const waktu of ["2026-12-31T02:00:00.000Z", "2027-01-01T01:59:00.000Z"]) {
      const h = await opname(waktu);
      assert.equal(h.status, 1);
      assert.ok(h.publik.endsWith("Refused: lanjut-tanpa-stok.txt cannot be used with an opname id: the approved count has no rows to leave out. Remove it. Nothing was run."), h.publik);
      assert.deepEqual(h.muatan, []);
    }
  });

  it("a list that is right leaves out its row, says how many in public and repeats its lines in the report", async () => {
    const h = jalan(latihan("stok", "CV"), { ...stokCv([["UJI-PLF", 10], ["TIDAK-ADA", 4], ["UJI-LEM", 5]]), "masuk/CV/lanjut-tanpa-stok.txt": "# salah kode Zamrud\nHitung!3\n" },
      { waktu: { "masuk/CV/lanjut-tanpa-stok.txt": "2026-12-31T11:00:00.000Z" } });
    assert.equal(h.status, 0, h.publik + h.teks);
    assert.match(h.publik, /\nRows left out on request \(lanjut-tanpa-stok\.txt\): 1\nResult: OK\n/);
    assert.doesNotMatch(h.publik, /Zamrud|Hitung!3/);
    assert.match(h.teks, /=== rows left out on request \(lanjut-tanpa-stok\.txt\), word for word ===\n# salah kode Zamrud\nHitung!3\n/);
    assert.match(h.teks, /dilewati \(--lanjut-tanpa\): 1/);
  });

  // Counted at 15:00: UJI-PLF 10, UJI-LEM 8. Sold at 16:00 and 16:30: 3 and 1, under Toqoo names that match no item. Nothing is taken
  // out: 10 x 20.000 + 8 x 9.000 = Rp 272.000, where 7 x 20.000 + 7 x 9.000 = Rp 203.000 is on the shelf.
  it("[rev 3.56] both Toqoo reports given, but no sale taken out: the public log says so and does not claim the opposite", async () => {
    const isi = { "masuk/CV/hitung.xlsx": buatXlsx([{ nama: "Hitung", baris: [HEADER_HITUNG, ["UJI-PLF", null, 10, "15:00"], ["UJI-LEM", null, 8, "15:00"]] }]),
      "masuk/CV/templat-barang.xlsx": berkasBarang([["UJI-PLF", "batang", 1, 20000], ["UJI-LEM", "kaleng", 1, 9000]]),
      "masuk/CV/laporan-penjualan.xlsx": buatXlsx([{ nama: "Sheet1", baris: [["Tgl Input", "Tgl Transaksi", "No Invoice", "Nama SKU", "QTY", "Kode Retur/Inv"],
        ["2026-11-26 16:00:00", serial("2026-11-26"), "INV-2", "Plafon Zamrud", 3, null], ["2026-11-26 16:30:00", serial("2026-11-26"), "INV-3", "Lem Zamrud", 1, null]] }]),
      "masuk/CV/laporan-stok-aktual.xlsx": buatXlsx([{ nama: "Sheet1", baris: [["ID/Kode SKU", "Nama SKU", "Satuan"], ["TQ-1", "Plafon Zamrud", "btg"], ["TQ-2", "Lem Zamrud", "klg"]] }]) };
    const h = jalan(latihan("stok", "CV", "--tanggal-hitung", "2026-11-26"), isi);
    assert.equal(h.status, 0, h.publik + h.teks);
    assert.ok(h.publik.includes(`\n${TOQOO_DUA}\n${LEMBAR_TIDAK_DIBACA(0)}\n${LEMBAR_TERSEMBUNYI(0)}\n${BARIS_GANDA(0)}\n${JAM_ANGKA(0)}\n${JAM_DINI(0)}\nSales rows taken out of the count: 0\nSales rows NOT taken out: 2. Read the report.\n${KEMBAR_SEBELUM(0)}\n${EKSPOR_BERAKHIR(0)}\nResult: OK\n`), h.publik);
    assert.doesNotMatch(h.publik, /sales after the count are taken out|Zamrud/);
    assert.match(h.teks, /Rp 272\.000/);
    // the count day left empty: the load tool refuses before it reads a sale, and no number is made up
    const tanpa = jalan(latihan("stok", "CV", "--muat"), isi);
    assert.equal(tanpa.status, 1, tanpa.publik);
    assert.ok(tanpa.publik.includes(`\n${TOQOO_DUA}\nResult: MASALAH or refused\n`), tanpa.publik);
  });

  // This ties down a sentence of tools/muat-saldo-awal.mjs: when it changes there, this test must fail.
  it("a debt load with no row for this store says that NOTHING was loaded; a real run then ends with exit 3", async () => {
    const awal = await jejak();
    const KOSONG = /\nResult: OK\nNOTHING was loaded: no row to load and no batch was written\. Read the report\.\n(Rows not loaded in any store: 1\. Read the report\.\n)?Report: /;
    const tokoLain = { "masuk/TOKO2/templat-pelanggan.xlsx": utang(["PLG-D", "CV", "N8", 700000], ["PLG-E", "CV", "N9", 800000]) };
    for (const [isi, lain, kode] of [[tokoLain, ["--muat"], 3], [tokoLain, [], 0], [{ "masuk/TOKO2/templat-pelanggan.xlsx": utang() }, ["--muat"], 3],
      [{ "masuk/TOKO2/templat-pelanggan.xlsx": utang(["PLG-D", "Toko kedua", "N8", 700000]) }, ["--muat"], 3]]) {
      const h = jalan(latihan("piutang_awal", "TOKO2", ...lain), isi);
      assert.match(h.publik, KOSONG, h.publik + h.teks);
      assert.equal(h.status, kode);
      assert.deepEqual(await jejak(), awal);
    }
    const h = jalan(latihan("piutang_awal", "TOKO2", "--muat"), tokoLain, { tolak: { upload: 403 } });
    assert.equal(h.status, 2);
    assert.match(h.publik, /NOTHING was loaded/);
    assert.doesNotMatch(h.publik, /The load itself was done/);
  });

  it("a debt load that loaded something is a plain Result: OK", async () => {
    const h = jalan(latihan("piutang_awal", "CV", "--muat"), { "masuk/CV/templat-pelanggan.xlsx": utang(["PLG-A", "CV", "N1", 1000000], ["PLG-B", "CV", "N2", 25000000]) });
    assert.equal(h.status, 0, h.publik + h.teks);
    assert.doesNotMatch(h.publik, /NOTHING/);
    assert.deepEqual(await jumlahUtang(), { n: 2, rp: "26000000" });
  });

  it("the report starts with the files used, their upload time in WIB and size, and every name that was ignored", async () => {
    const h = await tiruan(latihan("stok", "CV"), { "masuk/CV/": "", "masuk/CV/hitung.xlsx": "12345", "masuk/CV/templat-barang.xlsx": "123", "masuk/CV/lama/Hitungan Zamrud.xlsx": "x", "masuk/CV/templat-pelanggan.xlsx": "x" },
      { generasi: { "masuk/CV/hitung.xlsx": "1767200000000001" }, waktu: { "masuk/CV/hitung.xlsx": "2026-12-31T17:30:05.123Z" } });
    assert.equal(h.status, 0, h.publik);
    assert.ok(h.teks.startsWith(["=== files used, from masuk/CV/ ===", "hitung.xlsx: uploaded 2027-01-01 00:30:05 WIB, 5 bytes, generation 1767200000000001", "templat-barang.xlsx: uploaded 2026-12-31 17:15:00 WIB, 3 bytes, generation 1", "",
      "=== names in masuk/CV/ that were ignored ===", "lama/Hitungan Zamrud.xlsx", "templat-pelanggan.xlsx", "", "=== muat-saldo-awal: exit code 0 ==="].join("\n")), h.teks);
    assert.match(h.publik, /; in deeper folders \(not read\): 1$/m);
    assert.doesNotMatch(h.publik, /Zamrud|WIB|bytes/);
    const kosong = await tiruan(latihan("modal_awal", "CV"));
    assert.ok(kosong.teks.startsWith("=== files used, from masuk/CV/ ===\n(none)\n\n=== names in masuk/CV/ that were ignored ===\n(none)\n\n"), kosong.teks);
  });

  it("temporary storage errors do not lose the report of a real load, and the load tool runs once", async () => {
    const h = jalan(latihan("modal_awal", "TOKO2", "--muat"), {}, { gagal: { upload: [503, "putus"] } });
    assert.equal(h.laporan.length, 1, `exit ${h.status}: the report is lost\n${h.publik}`);
    assert.equal(h.status, 0, h.publik);
    assert.deepEqual(h.jeda, [1000, 2000]);
    const t = await tiruan(latihan("modal_awal", "TOKO2", "--muat"), {}, { gagal: { list: [500], upload: [503, 429, "putus", 502] } });
    assert.equal(t.status, 0, t.publik);
    assert.equal(t.muatan.length, 1);
  });

  it("only the files this run uses are fetched: another file in the folder can neither stop it nor reach this machine", async () => {
    const h = jalan(latihan("modal_awal", "TOKO2"), { "masuk/TOKO2/laporan-penjualan.xlsx": { besar: BATAS_BYTE + 1 } });
    assert.doesNotMatch(h.publik, /could not be fetched/);
    assert.ok(!h.panggilan.some((p) => p.startsWith("download ")), h.panggilan.join());
    const t = await tiruan(latihan("piutang_awal", "CV"), { "masuk/CV/templat-pelanggan.xlsx": "x", "masuk/CV/muat-juga.txt": "2", "masuk/CV/hitung.xlsx": "x", "masuk/CV/lanjut-tanpa-stok.txt": "x" },
      { waktu: { "masuk/CV/muat-juga.txt": "2026-12-31T11:00:00.000Z" } });
    assert.equal(t.status, 0, t.publik);
    assert.deepEqual(t.muatan[0].berkas, ["muat-juga.txt", "templat-pelanggan.xlsx"]);
  });
});

describe("refusals before the load tool runs", () => {
  it("a missing needed file ends the run with its fixed name; nothing is fetched", () => {
    const h = jalan(latihan("stok", "CV"), { "masuk/CV/templat-barang.xlsx": "x", "masuk/CV/Hitung.xlsx": "x" }); // names must match exactly
    assert.equal(h.status, 1);
    assert.match(h.publik, /Refused: needed file missing in masuk\/CV\/: hitung\.xlsx\. Nothing was run\./);
    assert.ok(h.publik.includes(TAK_DIKENAL(1)), h.publik);
    assert.ok(!h.panggilan.some((p) => p.startsWith("download ")), h.panggilan.join());
  });

  it("an object over 20 MB, a refused list and a refused download stop the run", () => {
    const besar = jalan(latihan("piutang_awal", "CV"), { "masuk/CV/templat-pelanggan.xlsx": { besar: BATAS_BYTE + 1 } });
    assert.equal(besar.status, 1);
    assert.match(besar.publik, /Refused: templat-pelanggan\.xlsx could not be fetched: download: the object is larger than 20 MB\. Nothing was run\./);
    const daftar = jalan(latihan("modal_awal", "CV"), {}, { tolak: { list: 404 } });
    assert.equal(daftar.status, 1);
    assert.match(daftar.publik, /Refused or stopped: list: refused by Cloud Storage \(HTTP 404\)/);
    const unduh = jalan(latihan("piutang_awal", "CV"), { "masuk/CV/templat-pelanggan.xlsx": "x" }, { tolak: { download: 403 } });
    assert.equal(unduh.status, 1);
    assert.match(unduh.publik, /templat-pelanggan\.xlsx could not be fetched: download: refused by Cloud Storage \(HTTP 403\)/);
    for (const h of [besar, daftar, unduh]) assert.deepEqual(h.laporan, []);
  });

  it("production runs only from the manual workflow, dry run included; elsewhere the bucket is not even asked", async () => {
    const args = ["--lingkungan", "produksi", "--jenis", "modal_awal", "--toko", "CV"];
    for (const env of [LUAR_GITHUB, { ...GITHUB, GITHUB_EVENT_NAME: "push" }, { ...GITHUB, GITHUB_RUN_ATTEMPT: "2" }]) {
      for (const lain of [[], ["--muat"]]) {
        const h = jalan([...args, ...lain], {}, { env });
        assert.equal(h.status, 1);
        assert.match(h.publik, /production is loaded only from the manual job/);
        assert.deepEqual(h.panggilan, []);
      }
    }
    // from the workflow it goes on, with production's own bucket; the load tool then refuses this practice-kind database
    const h = jalan(args, {}, { env: GITHUB });
    assert.equal(h.status, 1);
    assert.match(h.teks, /practice or local database, not production/);
    assert.ok(h.panggilan.length > 0 && h.panggilan.every((p) => p.endsWith(" kasir-toko-ih-saldo-awal")));
  });

  it("wrong options are refused without repeating what was typed", () => {
    for (const a of [latihan("stok", "TOKO-ZAMRUD"), latihan("zamrud", "CV"), ["--zamrud"], latihan("stok", "CV", "--opname", "zamrud"), latihan("stok", "CV", "--tanggal", "zamrud"),
      latihan("modal_awal", "CV", "--stok-tambahan"), latihan("stok", "CV", "--tambah-barang-sama"), latihan("piutang_awal", "CV", "--tambah-barang-sama"), latihan("piutang_awal", "CV", "--tanggal-hitung", "2026-12-31"), ["--lingkungan", "lokal", "--jenis", "stok", "--toko", "CV"]]) {
      const h = jalan(a);
      assert.equal(h.status, 1, a.join(" "));
      assert.match(h.publik, /Refused or stopped: (--|the options are not valid)/);
      assert.doesNotMatch(h.publik, /zamrud/i);
      assert.deepEqual(h.panggilan, []);
    }
  });
});

// [rev 3.56] what the independent re-check of the wrapper found: each let a wrong load pass, or told the owner something untrue
describe("the folder, the lists and the outcome, as the public log tells them", () => {
  const STOK = { "masuk/CV/hitung.xlsx": "lama", "masuk/CV/templat-barang.xlsx": "x" };
  const LAPORAN_DUA = { "masuk/CV/laporan-penjualan.xlsx": "x", "masuk/CV/laporan-stok-aktual.xlsx": "x" };
  const OPNAME = ["--opname", "00000000-0000-4000-8000-0000000000aa"];
  const utang = (...baris) => berkasPiutang(baris.map(([k, toko, no, sisa]) => [k, toko, no, "2026-11-03", null, sisa, "Ya", null]));
  const jumlahUtang = async () => (await k.query("SELECT count(*)::int AS n, coalesce(sum(jumlah), 0)::text AS rp FROM piutang_awal")).rows[0];
  const SORE = "2026-12-31T11:00:00.000Z"; // after the fake bucket's own upload time
  /** Refused by the strict rule: the public output word for word, no file fetched, the load tool not run, the names in the report. */
  function ditolakNama(h, nama, ada) {
    const [awal, berkas, ...sisa] = h.publik.split("\n");
    assert.equal(h.status, 1, `the run went on: ${h.publik.replace(/\n/g, " | ")}`);
    assert.match(awal, /^Opening load: /);
    assert.equal(berkas, `Files found in masuk/CV/: ${ada}; in deeper folders (not read): 0`);
    assert.equal(sisa[0], TAK_DIKENAL(nama.length));
    assert.match(sisa[1], /^Report: keluar\/CV\/20270101-020000Z-[a-z_-]+-(muat|coba)\.txt in the bucket indo-hpl-pos-latihan-saldo-awal$/);
    assert.equal(sisa.length, 2, h.publik);
    assert.deepEqual(h.muatan, []);
    assert.ok(!h.panggilan.some((p) => p.startsWith("download ")), h.panggilan.join());
    for (const n of nama) assert.ok(h.teks.split("\n").includes(n), `${n} is not in the report:\n${h.teks}`);
  }
  /** A name as the report writes it: in quotes, every sign that is not plain ASCII as its code. */
  const kutip = (n) => JSON.stringify(n).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

  for (const n of ["Copy of hitung.xlsx", "Salinan hitung.xlsx", "Salinan dari hitung.xlsx", "hitung.xlsx.xlsx", "hitung .xlsx", " hitung.xlsx", "hitung.xlsx ", "hitung\u00a0(1).xlsx",
    "hitung_1.xlsx", "hitung_(1).xlsx", "hitung (salinan).xlsx", "hitung-copy.xlsx", "hitung - Copy - Copy.xlsx", "hitung(1).xlsx", "hitung (1)(1).xlsx", "hitung.XLSX", "hitung.xls",
    "hitung.xlsm", "h\u0456tung.xlsx", "hitung (baru).xlsx", "hitung baru.xlsx", "hitung revisi.xlsx", "hitung final.xlsx", "hitung\u200b.xlsx", "hitung salinan.xlsx",
    "hitung - Salinan (2).xlsx", "hitung copy 2.xlsx", "hitung (1).xlsx", "hitung-2.xlsx", "hitung 3.xlsx", "hitung copy.xlsx", "hitung - Copy.xlsx", "hitung - Salin.xlsx",
    "HITUNG - salinan.XLSX", "Hitung.xlsx", "hitung lama.xlsx", "hitung(gudang).xlsx", "hitung-31-des.xlsx", "templat-pelanggan (1).xlsx", "Zamrud\n::error::x.xlsx"]) {
    it(`a file named ${JSON.stringify(n)} next to hitung.xlsx is refused without printing its name`, async () => {
      for (const lain of [["--muat"], []]) {
        ditolakNama(await tiruan(latihan("stok", "CV", ...lain), { ...STOK, [`masuk/CV/${n}`]: "baru" }), [kutip(n)], "hitung.xlsx, templat-barang.xlsx");
      }
    });
  }

  for (const dua of [["Laporan Penjualan.xlsx", "Laporan Stok Aktual.xlsx"], ["laporan_penjualan.xlsx", "laporan_stok_aktual.xlsx"], ["laporan-penjualan.xls", "laporan-stok-aktual.xls"],
    ["laporan-penjualan (1).xlsx", "laporan-stok-aktual (1).xlsx"]]) {
    it(`both Toqoo reports under other names (${dua.join(", ")}) are refused, with a count file and with a count's id`, async () => {
      for (const lain of [[], OPNAME]) {
        const h = await tiruan(latihan("stok", "CV", "--muat", ...lain), { ...STOK, ...Object.fromEntries(dua.map((n) => [`masuk/CV/${n}`, "x"])) });
        ditolakNama(h, dua.map(kutip), "hitung.xlsx, templat-barang.xlsx");
      }
    });
  }

  it("both Toqoo reports under Toqoo's own names, against the database: the unreduced count is not loaded", async () => {
    const h = jalan(latihan("stok", "CV", "--muat", "--nomor-batch", "NAMA-1"), { "masuk/CV/hitung.xlsx": berkasHitung([{ nama: "Hitung", baris: [["UJI-PLF", 10]] }]),
      "masuk/CV/templat-barang.xlsx": berkasBarang([["UJI-PLF", "batang", 1, 20000]]), "masuk/CV/Laporan Penjualan.xlsx": "x", "masuk/CV/Laporan Stok Aktual.xlsx": "x" });
    const n = (await k.query("SELECT count(*)::int AS n FROM batch_saldo_awal WHERE nomor_batch = 'NAMA-1'")).rows[0].n;
    assert.equal(n, 0, `exit ${h.status}, the whole count was loaded: ${h.publik.replace(/\n/g, " | ")}`);
    assert.equal(h.status, 1);
    assert.doesNotMatch(h.publik, /Laporan Penjualan|Laporan Stok/);
    assert.match(h.teks, /^"Laporan Penjualan\.xlsx"\n"Laporan Stok Aktual\.xlsx"$/m);
  });

  it("near-names of the row lists are refused; so is any other name for a load that reads no file; a deeper folder is only counted", async () => {
    for (const n of ["lanjut-tanpa-piutang.txt.txt", "lanjut-tanpa piutang.txt", "Copy of lanjut-tanpa-piutang.txt", "lanjut-tanpa-piutang", "lanjut tanpa.txt", "muat-juga (1).txt", "Muat-juga.txt"]) {
      ditolakNama(await tiruan(latihan("piutang_awal", "CV", "--muat"), { "masuk/CV/templat-pelanggan.xlsx": "x", [`masuk/CV/${n}`]: "Piutang awal!2" }), [kutip(n)], "templat-pelanggan.xlsx");
    }
    for (const jenis of ["modal_awal", "stok-nol"]) ditolakNama(await tiruan(latihan(jenis, "CV"), { "masuk/CV/catatan.txt": "x", "masuk/CV/foto.jpg": "x" }), ['"catatan.txt"', '"foto.jpg"'], "none");
    // every name the tool reads for some load is allowed, whatever this load is
    const semua = Object.fromEntries(["hitung.xlsx", "templat-barang.xlsx", "templat-pelanggan.xlsx", "laporan-penjualan.xlsx", "laporan-stok-aktual.xlsx", "lanjut-tanpa-stok.txt", "lanjut-tanpa-piutang.txt", "muat-juga.txt"].map((n) => [`masuk/CV/${n}`, "x"]));
    const h = await tiruan(latihan("modal_awal", "CV"), { ...semua, "masuk/CV/": "", "masuk/CV/lama/": "", "masuk/CV/lama/hitung (1).xlsx": "x", "masuk/CV/lama/2025/Zamrud.xlsx": "x" });
    assert.equal(h.status, 0, h.publik);
    assert.match(h.publik, /; in deeper folders \(not read\): 2$/m);
    assert.doesNotMatch(h.publik, /Zamrud|Toqoo/);
  });

  it("a refusal whose report cannot be uploaded is still a refusal, and says so", async () => {
    const h = await tiruan(latihan("stok", "CV", "--muat"), { ...STOK, "masuk/CV/Zamrud.xlsx": "x" }, { tolak: { upload: 403 } });
    assert.equal(h.status, 1, h.publik);
    assert.ok(h.publik.endsWith(`${TAK_DIKENAL(1)}\nThe report could NOT be uploaded: upload: refused by Cloud Storage (HTTP 403)`), h.publik);
  });

  it("every stock load says whether the two Toqoo reports were read; reports uploaded before the count file are accepted", async () => {
    const waktu = { "masuk/CV/laporan-penjualan.xlsx": "2026-12-30T12:00:00Z", "masuk/CV/laporan-stok-aktual.xlsx": "2026-12-30T12:01:00Z" };
    for (const muat of [[], ["--muat"]]) {
      const dengan = await tiruan(latihan("stok", "CV", "--tanggal-hitung", "2026-12-30", ...muat), { ...STOK, ...LAPORAN_DUA }, { waktu });
      assert.equal(dengan.status, 0, dengan.publik);
      assert.ok(dengan.publik.includes(`\n${TOQOO_DUA}\nResult: OK\n`), dengan.publik);
      assert.ok(dengan.muatan[0].args.includes("--penjualan") && dengan.muatan[0].args.includes("--stok-toqoo"));
      for (const lain of [[], OPNAME]) {
        const tanpa = await tiruan(latihan("stok", "CV", ...lain, ...muat), STOK);
        assert.equal(tanpa.status, 0, tanpa.publik);
        assert.ok(tanpa.publik.includes(`\n${TOQOO_TIDAK}\nResult: OK\n`), tanpa.publik);
      }
    }
  });

  it("muat-juga.txt must be newer than templat-pelanggan.xlsx; its lines are counted in public and repeated in the report", async () => {
    const isi = { "masuk/CV/templat-pelanggan.xlsx": "x", "masuk/CV/muat-juga.txt": "# Zamrud\r\n2\r\n\r\nPiutang awal!5\r\n" };
    for (const waktu of ["2026-12-30T10:15:00Z", "2026-12-31T10:15:00.250Z"]) { // older, and at the same moment
      const h = await tiruan(latihan("piutang_awal", "CV", "--muat"), isi, { waktu: { "masuk/CV/muat-juga.txt": waktu } });
      assert.equal(h.status, 1, `the old list was used: ${h.publik.replace(/\n/g, " | ")}`);
      assert.ok(h.publik.endsWith("\nRefused: muat-juga.txt is older than templat-pelanggan.xlsx. Remove it, or upload it again if its rows are still right. Nothing was run."), h.publik);
      assert.deepEqual(h.muatan, []);
    }
    const h = await tiruan(latihan("piutang_awal", "CV", "--muat"), isi, { waktu: { "masuk/CV/muat-juga.txt": SORE } });
    assert.equal(h.status, 0, h.publik);
    assert.match(h.publik, /\nDebts confirmed as separate \(lines in muat-juga\.txt\): 2\nResult: OK\n/);
    assert.doesNotMatch(h.publik, /Zamrud|Piutang awal/);
    assert.match(h.teks, /=== debts confirmed as separate \(muat-juga\.txt\), word for word ===\n# Zamrud\r?\n2\r?\n\r?\nPiutang awal!5\n/);
    // not this load's list
    assert.equal((await tiruan(latihan("stok", "CV"), { ...STOK, "masuk/CV/muat-juga.txt": "2" })).status, 0);
  });

  it("a muat-juga.txt left over from an earlier batch does not record a debt a second time", async () => {
    const satu = jalan(latihan("piutang_awal", "CV", "--muat", "--nomor-batch", "JUGA-1"), { "masuk/CV/templat-pelanggan.xlsx": utang(["PLG-C", "CV", null, 500000]) });
    assert.equal(satu.status, 0, satu.publik + satu.teks);
    const dua = jalan(latihan("piutang_awal", "CV", "--muat", "--nomor-batch", "JUGA-2"), { "masuk/CV/templat-pelanggan.xlsx": utang(["PLG-C", "CV", null, 70000]), "masuk/CV/muat-juga.txt": "2\n" },
      { waktu: { "masuk/CV/muat-juga.txt": SORE } });
    assert.equal(dua.status, 0, dua.publik + dua.teks);
    const awal = await jumlahUtang();
    const h = jalan(latihan("piutang_awal", "CV", "--muat", "--nomor-batch", "JUGA-3"), { "masuk/CV/templat-pelanggan.xlsx": utang(["PLG-C", "CV", null, 500000], ["PLG-D", "CV", "N9", 10000]), "masuk/CV/muat-juga.txt": "2\n" },
      { waktu: { "masuk/CV/templat-pelanggan.xlsx": "2027-01-01T10:15:00Z", "masuk/CV/muat-juga.txt": SORE } });
    assert.deepEqual(await jumlahUtang(), awal, `exit ${h.status}, the debt was loaded again: ${h.publik.replace(/\n/g, " | ")}`);
    assert.equal(h.status, 1);
  });

  it("the public count is the rows REALLY left out, as the load tool reports them, not the lines of the list", async () => {
    const isi = { ...STOK, "masuk/CV/lanjut-tanpa-stok.txt": "Hitung!3\nHitung!4\nHitung!5\n" };
    const waktu = { "masuk/CV/lanjut-tanpa-stok.txt": SORE };
    const h = await tiruan(latihan("stok", "CV"), isi, { waktu, muat: { kode: 0, laporan: `a\n${AWALAN_BARIS_DILEWATI}1\nb` } });
    assert.ok(h.publik.includes("\nRows left out on request (lanjut-tanpa-stok.txt): 1\nResult: OK\n"), h.publik);
    // the load tool stopped before it could count: no number is made up
    const tanpa = await tiruan(latihan("stok", "CV"), isi, { waktu, muat: { kode: 1, laporan: null } });
    assert.equal(tanpa.status, 1);
    assert.doesNotMatch(tanpa.publik, /Rows left out/);
  });

  it("a list line that matches no row stops the load, and the public reason is the load tool's fixed sentence", async () => {
    const awal = await jumlahUtang();
    const h = jalan(latihan("piutang_awal", "CV", "--muat", "--nomor-batch", "COCOK-1"), { "masuk/CV/templat-pelanggan.xlsx": utang(["PLG-E", "CV", "N31", 1000000], ["PLG-F", "CV", "N32", 25000000]),
      "masuk/CV/lanjut-tanpa-piutang.txt": "Piutang!3\n" }, { waktu: { "masuk/CV/lanjut-tanpa-piutang.txt": SORE } });
    assert.deepEqual(await jumlahUtang(), awal);
    assert.equal(h.status, 1, h.publik);
    assert.ok(h.publik.includes(`\nRows left out on request (lanjut-tanpa-piutang.txt): 0\nResult: MASALAH or refused\n${TANDA_DAFTAR_TIDAK_COCOK}\nReport: `), h.publik);
  });

  it("debt rows that are loaded in no store are counted in public", async () => {
    const h = jalan(latihan("piutang_awal", "CV", "--muat", "--nomor-batch", "TIDAK-1"), { "masuk/CV/templat-pelanggan.xlsx": utang(["PLG-E", "CV", "N20", 1000], ["PLG-F", "Toko kedua", "N21", 700000]) });
    assert.equal(h.status, 0, h.publik + h.teks);
    assert.match(h.publik, /\nResult: OK\nRows not loaded in any store: 1\. Read the report\.\nReport: /);
    assert.doesNotMatch(tanpaCapWaktu(h.publik), /PLG|700/);
    // only a whole line of the load tool's own form counts
    const lain = await tiruan(latihan("piutang_awal", "CV"), { "masuk/CV/templat-pelanggan.xlsx": "x" }, { muat: { kode: 0, laporan: `x ${AWALAN_BARIS_TIDAK_DIMUAT}7\n${AWALAN_BARIS_TIDAK_DIMUAT}7 Zamrud` } });
    assert.doesNotMatch(lain.publik, /Rows not loaded|Zamrud/);
  });

  const TIDAK_TAHU = ["Result: NOT KNOWN", TANDA_TIDAK_DIKETAHUI,
    "Do not load again, do not change the files, do not empty anything. Run the readiness check (Actions -> Periksa siap jual) and report to the builder."].join("\n");
  const SUDAH = "Result: loaded, but the load tool could not write its report\nThe load itself was done: do not run it again.";
  /** A module loaded before the load tool. */
  const pra = (nama, kode) => {
    const f = path.join(dir, `${nama}.mjs`);
    fs.writeFileSync(f, kode);
    return { ...LUAR_GITHUB, NODE_OPTIONS: `--import ${pathToFileURL(f).href}` };
  };

  it("the load is in the books but the answer to its COMMIT is lost: NOT KNOWN, what not to do, exit 4 and a report", async () => {
    const env = pra("putus", `import pg from ${JSON.stringify(pathToFileURL(path.join(AKAR, "node_modules/pg/lib/index.js")).href)};
const q = pg.Client.prototype.query;
pg.Client.prototype.query = async function (...a) { const r = await q.apply(this, a); if (a[0] === "COMMIT") throw new Error("Connection terminated unexpectedly"); return r; };`);
    const h = jalan(latihan("stok-nol", "CV", "--muat", "--nomor-batch", "PUTUS-1"), {}, { env });
    assert.equal((await k.query("SELECT count(*)::int AS n FROM batch_saldo_awal WHERE nomor_batch = 'PUTUS-1'")).rows[0].n, 1);
    assert.ok(h.publik.includes(`\n${TIDAK_TAHU}\nReport: ${h.laporan[0]} `), h.publik);
    assert.equal(h.status, 4);
    assert.ok(h.teks.includes(TANDA_TIDAK_DIKETAHUI));
    assert.doesNotMatch(h.publik, /MASALAH|terminated/);
  });

  it("the load is done but the load tool's report cannot be written: do not run it again, exit 5, and its output is uploaded", async () => {
    const env = pra("tanpa-laporan", `import fs from "node:fs";
const w = fs.writeFileSync;
fs.writeFileSync = (p, ...a) => { if (String(p).endsWith("laporan.txt")) throw new Error("ENOSPC Zamrud"); return w(p, ...a); };`);
    const h = jalan(latihan("piutang_awal", "CV", "--muat", "--nomor-batch", "TULIS-1"), { "masuk/CV/templat-pelanggan.xlsx": utang(["PLG-D", "CV", "N51", 1000], ["PLG-F", "Toko kedua", "N52", 700000]) }, { env });
    assert.equal((await k.query("SELECT count(*)::int AS n FROM batch_saldo_awal WHERE nomor_batch = 'TULIS-1'")).rows[0].n, 1);
    // the counts come from the tool's output when there is no report file
    assert.ok(h.publik.includes(`\n${SUDAH}\nRows not loaded in any store: 1. Read the report.\nReport: ${h.laporan[0]} `), h.publik);
    assert.equal(h.status, 5);
    assert.match(h.teks, /SELESAI: batch TULIS-1 dimuat/);
    assert.doesNotMatch(h.publik, /MASALAH|Zamrud|ENOSPC/);
  });

  it("the same two outcomes when the upload fails as well: exit 4 stays 4, a load that was done is exit 2 and is said once", async () => {
    const tolak = { upload: 403 };
    const GAGAL = "The report could NOT be uploaded: upload: refused by Cloud Storage (HTTP 403)";
    const empat = await tiruan(latihan("modal_awal", "CV", "--muat"), {}, { tolak, muat: { kode: 4, laporan: TANDA_TIDAK_DIKETAHUI } });
    assert.ok(empat.publik.endsWith(`${TIDAK_TAHU}\n${GAGAL}`), empat.publik);
    assert.equal(empat.status, 4);
    const lima = await tiruan(latihan("modal_awal", "CV", "--muat"), {}, { tolak, muat: { kode: 5, laporan: null } });
    assert.ok(lima.publik.endsWith(`${SUDAH}\n${GAGAL}`), lima.publik);
    assert.equal(lima.status, 2);
  });

  it("a file replaced after the listing is not loaded: refused, run again; an old list never meets a newer Excel file", async () => {
    const isi = { ...STOK, "masuk/CV/lanjut-tanpa-stok.txt": "Hitung!3" };
    const h = await tiruan(latihan("stok", "CV", "--muat"), isi, { waktu: { "masuk/CV/lanjut-tanpa-stok.txt": SORE },
      gantiSetelahDaftar: [["masuk/CV/hitung.xlsx", b64("isi baru"), "2026-12-31T12:00:00Z"]] });
    assert.equal(h.status, 1, `the new file was loaded with the old list: ${h.publik.replace(/\n/g, " | ")}`);
    assert.ok(h.publik.endsWith("\nRefused: a file changed while it was being read (hitung.xlsx). Run again. Nothing was run."), h.publik);
    assert.deepEqual(h.muatan, []);
  });

  it("the age of a list is its upload time, not the time of a later change to its metadata", async () => {
    for (const [jenis, nama, isi] of [["stok", "lanjut-tanpa-stok.txt", STOK], ["piutang_awal", "lanjut-tanpa-piutang.txt", { "masuk/CV/templat-pelanggan.xlsx": "x" }], ["piutang_awal", "muat-juga.txt", { "masuk/CV/templat-pelanggan.xlsx": "x" }]]) {
      const n = `masuk/CV/${nama}`;
      const lama = await tiruan(latihan(jenis, "CV", "--muat"), { ...isi, [n]: "Hitung!3" }, { waktu: { [n]: "2026-12-31T09:00:00Z" }, diubah: { [n]: "2027-01-01T01:00:00Z" } });
      assert.equal(lama.status, 1, `the old ${nama} was used: ${lama.publik.replace(/\n/g, " | ")}`);
      assert.match(lama.publik, /is older than/);
      const data = Object.keys(isi)[0];
      const baru = await tiruan(latihan(jenis, "CV", "--muat"), { ...isi, [n]: "Hitung!3" }, { waktu: { [n]: SORE }, diubah: { [data]: "2027-01-01T01:00:00Z" } });
      assert.equal(baru.status, 0, baru.publik);
    }
  });

  it("a report that was stored although the answer was lost is announced as there", async () => {
    const h = await tiruan(latihan("modal_awal", "CV", "--muat"), {}, { gagal: { upload: ["tersimpan"] }, tanpaTimpa: true });
    assert.equal(h.status, 0, h.publik);
    assert.match(h.publik, /\nResult: OK\nReport: keluar\/CV\/20270101-020000Z-modal_awal-muat\.txt in the bucket /);
    assert.ok(h.teks);
  });

  it("the counts of sales rows taken out and not taken out are repeated in public; the advice only when some were not", async () => {
    const isi = { ...STOK, ...LAPORAN_DUA };
    const angka = (a, b) => ({ muat: { kode: 0, laporan: `x\n${saldo.AWALAN_PENJUALAN_DIKURANGI}${a}\n${saldo.AWALAN_PENJUALAN_TIDAK_DIKURANGI}${b}\nSELESAI` } });
    const semua = await tiruan(latihan("stok", "CV", "--muat"), isi, angka(12, 0));
    assert.ok(semua.publik.includes("\nSales rows taken out of the count: 12\nSales rows NOT taken out: 0\nResult: OK\n"), semua.publik);
    const sebagian = await tiruan(latihan("stok", "CV", "--muat"), isi, angka(12, 3));
    assert.ok(sebagian.publik.includes("\nSales rows taken out of the count: 12\nSales rows NOT taken out: 3. Read the report.\nResult: OK\n"), sebagian.publik);
  });

  it("[rev 3.56] visible sheets of the count file that were not read: their number in public, their names only in the report", () => {
    // the two other sheets have no headings of a count, so they are named and do not stop the load: 7 kaleng are loaded
    const h = jalan(latihan("stok", "TOKO2", "--stok-tambahan", "--tambah-barang-sama"), { "masuk/TOKO2/templat-barang.xlsx": BARANG,
      "masuk/TOKO2/hitung.xlsx": buatXlsx([{ nama: "Hitung", baris: [HEADER_HITUNG, ["UJI-T2", null, 7]] }, { nama: "Gudang Zamrud", baris: [["Lampu Karangan", 3]] }, { nama: "Catatan 45", baris: [["x"]] }]) });
    assert.equal(h.status, 0, h.publik + h.teks);
    assert.ok(h.teks.includes(`\nLembar terlihat yang TIDAK dibaca: "Gudang Zamrud", "Catatan 45"\n${saldo.AWALAN_LEMBAR_TIDAK_DIBACA}2\n`), h.teks);
    assert.ok(h.publik.includes(`\n${LEMBAR_TIDAK_DIBACA(2)}\n${LEMBAR_TERSEMBUNYI(0)}\n${BARIS_GANDA(0)}\n${SUDAH_PUNYA(1)}\n${INGAT}\nResult: OK\nReport: `), h.publik);
    assert.doesNotMatch(h.publik, /zamrud|gudang|catatan|karangan|UJI-|Lembar/i);
  });

  it("[rev 3.56] a twin's sales typed before its old stock was counted: only their number in public, whatever stands near that line; the exit code stays", async () => {
    const isi = { ...STOK, ...LAPORAN_DUA };
    const lap = (n, m) => ["Muat saldo awal: stok", 'Lembar terlihat yang TIDAK dibaca: "Gudang Zamrud"', `${saldo.AWALAN_LEMBAR_TIDAK_DIBACA}${n}`,
      `${saldo.AWALAN_PENJUALAN_DIKURANGI}4`, `${saldo.AWALAN_PENJUALAN_TIDAK_DIKURANGI}0`, "Penjualan barang kembar yang diketik sebelum stok lamanya dihitung:",
      "  Penjualan!2: UJI-ZAMRUD-P, kembaran UJI-ZAMRUD di toko CV", `${saldo.AWALAN_KEMBAR_SEBELUM}${m}`, "  UJI-ZAMRUD-P", "SELESAI: batch ZAMRUD-1 dimuat."].join("\n");
    for (const [n, m] of [[1, 12], [0, 0]]) {
      for (const lain of [[], ["--muat"]]) {
        const h = await tiruan(latihan("stok", "CV", ...lain), isi, { muat: { kode: 0, laporan: lap(n, m) } });
        assert.equal(h.status, 0, h.publik);
        assert.ok(h.publik.includes(`\n${LEMBAR_TIDAK_DIBACA(n)}\nSales rows taken out of the count: 4\nSales rows NOT taken out: 0\n${KEMBAR_SEBELUM(m)}\nResult: OK\nReport: `), h.publik);
        assert.doesNotMatch(h.publik, /zamrud|gudang|Penjualan!|kembaran/i);
        assert.ok(h.teks.includes("UJI-ZAMRUD-P, kembaran UJI-ZAMRUD"));
      }
    }
    // only a whole line of the load tool's own form counts, and without such a line no number is made up
    const salah = await tiruan(latihan("stok", "CV"), isi, { muat: { kode: 0, laporan: [saldo.AWALAN_LEMBAR_TIDAK_DIBACA, saldo.AWALAN_KEMBAR_SEBELUM].flatMap((x) => [`  ${x}7`, `${x}7 Zamrud`, `${x}UJI-7`, x]).join("\n") } });
    assert.doesNotMatch(salah.publik, /NOT read|twin|Zamrud|UJI-/);
  });

  it("[rev 3.56] hidden sheets, rows that are there twice and items already loaded: only their numbers in public, whatever stands near those lines", async () => {
    const lap = (a, b, c, akhir) => ['Lembar tersembunyi yang berisi dan TIDAK dibaca: "Gudang Zamrud"', `${saldo.AWALAN_LEMBAR_TERSEMBUNYI}${a}`, "Baris hitungan yang ada dua kali (1):",
      "  Rak Zamrud!2 sama dengan Hitung!2: UJI-ZAMRUD, jumlah 45, jam 2026-11-26 15:00", `${saldo.AWALAN_BARIS_GANDA}${b}`, "Barang di berkas ini yang sudah punya stok awal (1):",
      "  UJI-ZAMRUD: sudah dimuat 45, di berkas ini 45", `${saldo.AWALAN_SUDAH_PUNYA_STOK}${c}`, "", "MASALAH (1)", akhir].join("\n");
    for (const [n, kode, akhir, hasil] of [[[1, 12, 3], 1, "Tidak ada panggilan ke database untuk memuat. Perbaiki berkas lalu jalankan lagi.", "MASALAH or refused"], [[0, 0, 0], 0, "SELESAI: batch ZAMRUD-1 dimuat.", "OK"]]) {
      const h = await tiruan(latihan("stok", "CV", "--muat", "--stok-tambahan"), STOK, { muat: { kode, laporan: lap(...n, akhir) } });
      assert.equal(h.status, kode, h.publik);
      assert.ok(h.publik.includes(`\n${LEMBAR_TERSEMBUNYI(n[0])}\n${BARIS_GANDA(n[1])}\n${SUDAH_PUNYA(n[2])}\nResult: ${hasil}\nReport: `), h.publik);
      assert.doesNotMatch(tanpaCapWaktu(h.publik), /zamrud|gudang|45|sama dengan/i);
    }
    const salah = await tiruan(latihan("stok", "CV"), STOK, { muat: { kode: 0, laporan: [saldo.AWALAN_LEMBAR_TERSEMBUNYI, saldo.AWALAN_BARIS_GANDA, saldo.AWALAN_SUDAH_PUNYA_STOK]
      .flatMap((x) => [`  ${x}7`, `${x}7 Zamrud`, `${x}UJI-7`, x]).join("\n") } });
    assert.doesNotMatch(salah.publik, /Hidden|twice|already|Zamrud|UJI-/);
  });

  it("[rev 3.56] doubtful count times, a late sheet and an export that ends early: fixed lines and numbers only, whatever stands near them", async () => {
    const lap = (a, b, c) => ["  Rak Zamrud!2: UJI-ZAMRUD, 0,45 dibaca 10:48", `${saldo.AWALAN_JAM_ANGKA}${a}`, "  Rak Zamrud!3: UJI-ZAMRUD, 2026-11-26 01:45", `${saldo.AWALAN_JAM_DINI}${b}`,
      "Penjualan terakhir di ekspor: 2026-11-26 15:29:00", `${saldo.AWALAN_EKSPOR_BERAKHIR}${c}`, ...(a > 0 ? [saldo.TANDA_HABIS_TERJUAL] : []), "SELESAI: batch ZAMRUD-1 dimuat."].join("\n");
    for (const [n, ingat] of [[[2, 3, 1], `${INGAT}\n`], [[0, 0, 0], ""]]) {
      const h = await tiruan(latihan("stok", "CV", "--muat", "--stok-tambahan"), STOK, { muat: { kode: 0, laporan: lap(...n) } });
      assert.ok(h.publik.includes(`\n${JAM_ANGKA(n[0])}\n${JAM_DINI(n[1])}\n${ingat}${EKSPOR_BERAKHIR(n[2])}\nResult: OK\nReport: `), h.publik);
      assert.doesNotMatch(h.publik, /zamrud|15:29|01:45|2026-11/i);
    }
    // a line with anything behind the number, or the reminder inside another line, is not the tool's own
    const salah = await tiruan(latihan("stok", "CV"), STOK, { muat: { kode: 0, laporan: [...[saldo.AWALAN_JAM_ANGKA, saldo.AWALAN_JAM_DINI, saldo.AWALAN_EKSPOR_BERAKHIR].flatMap((x) => [`  ${x}7`, `${x}7 Zamrud`]), `x ${saldo.TANDA_HABIS_TERJUAL}`].join("\n") } });
    assert.doesNotMatch(salah.publik, /Count rows|Reminder|export ends|Zamrud/);
  });

  it("[rev 3.56] only the load tool's closing line says that a load is done or that there was no row to load", async () => {
    const tiru = `Lembar lain: "x\n${saldo.TANDA_TANPA_BARIS}\ny"`;
    const muat = await tiruan(latihan("stok", "CV", "--muat"), STOK, { muat: { kode: 0, laporan: `${tiru}\nSELESAI: batch ZAMRUD-1 dimuat.` } });
    assert.equal(muat.status, 0, `a load that is in the books reads as "nothing was loaded"\n${muat.publik}`);
    const coba = await tiruan(latihan("stok", "CV"), STOK, { muat: { kode: 0, laporan: `${tiru}\nSIMULASI SELESAI: database membatalkan semuanya.` } });
    for (const h of [muat, coba]) assert.doesNotMatch(h.publik, /NOTHING/);
  });

  const SETENGAH = ["Result: NOT KNOWN", "The load tool stopped before it could say whether the load was done.",
    "Do not load again, do not change the files, do not empty anything. Run the readiness check (Actions -> Periksa siap jual) and report to the builder."].join("\n");
  const modal = (muat, ...lain) => tiruan(latihan("modal_awal", "CV", ...lain), {}, { muat });
  const DIMUAT = "Muat saldo awal: modal_awal\nSELESAI: batch CV-MODAL-1 dimuat. Cocokkan totalnya.\n";

  it("an error in this tool after the load is done never reads as a refusal: do not run it again, exit 5", async () => {
    for (const kode of [0, 5]) {
      const h = await modal({ kode, folder: true, keluar: DIMUAT }, "--muat");
      assert.equal(h.status, 5, h.publik);
      assert.ok(h.publik.endsWith("\nStopped after the load: Error\nThe load itself was done: do not run it again."), h.publik);
      assert.doesNotMatch(h.publik, /Refused/);
    }
    // the load tool's own answer was that there was no row to load, or that it refused: that stays the answer
    const kosong = await modal({ kode: 0, folder: true, keluar: `${saldo.TANDA_TANPA_BARIS}\n` }, "--muat");
    assert.equal(kosong.status, 3, kosong.publik);
    assert.ok(kosong.publik.endsWith("\nNOTHING was loaded: no row to load and no batch was written."), kosong.publik);
    const tolak = await modal({ kode: 1, folder: true, keluar: "DITOLAK database: BATCH_SUDAH_DIMUAT\n" }, "--muat");
    assert.equal(tolak.status, 1, tolak.publik);
    // a dry run writes nothing: as before
    const coba = await modal({ kode: 0, folder: true, keluar: "" });
    assert.equal(coba.status, 1, coba.publik);
    assert.ok(coba.publik.endsWith("\nRefused or stopped: Error"), coba.publik);
  });

  it("a real run whose load tool ends without its own closing line is NOT KNOWN, exit 4, whatever its exit code; its output is uploaded", async () => {
    const jejakV8 = "node:internal/x:1\n  throw err;\n\nError: Zamrud\n    at muat-saldo-awal.mjs:1:1\n";
    for (const kode of [0, 1, 134]) {
      const h = await modal({ kode, laporan: null, galat: jejakV8 }, "--muat");
      assert.equal(h.status, 4, `exit ${h.status}: ${h.publik}`);
      assert.ok(h.publik.includes(`\n${SETENGAH}\nReport: `), h.publik);
      assert.doesNotMatch(h.publik, /MASALAH|OK|Zamrud/);
      assert.match(h.teks, /Error: Zamrud/);
    }
    const lempar = await modal({ lempar: true }, "--muat");
    assert.equal(lempar.status, 4, lempar.publik);
    assert.ok(lempar.publik.endsWith(`\nStopped halfway: Error\n${SETENGAH}`), lempar.publik);
    // stopped after it said that the load is recorded
    const sesudah = await modal({ kode: 1, laporan: null, keluar: DIMUAT }, "--muat");
    assert.equal(sesudah.status, 5, sesudah.publik);
    assert.ok(sesudah.publik.includes(`\n${SUDAH}\nReport: `), sesudah.publik);
    // a load tool that never started did nothing; a dry run writes nothing: as before
    for (const h of [await modal({ kode: 1, laporan: null, mulai: false }, "--muat"), await modal({ kode: 1, laporan: null, galat: jejakV8 })]) {
      assert.equal(h.status, 1, h.publik);
      assert.match(h.publik, /\nResult: MASALAH or refused\n/);
    }
    assert.equal((await modal({ lempar: true })).status, 1);
  });

  it("every way the load tool itself says that nothing was loaded stays exit 1", async () => {
    const AKHIR = { keluar: ["Tidak ada panggilan ke database untuk memuat. Perbaiki berkas lalu jalankan lagi.", "DIHENTIKAN: Selama alat ini berjalan, muatan lain masuk.", "DITOLAK database: BATCH_SUDAH_DIMUAT\n  x"],
      galat: ["muat-saldo-awal: --toko is needed"] };
    for (const [ke, daftar] of Object.entries(AKHIR)) {
      for (const t of daftar) {
        const h = await modal({ kode: 1, laporan: null, [ke]: `Zamrud\n${t}\n` }, "--muat");
        assert.equal(h.status, 1, `${t}: ${h.publik}`);
        assert.match(h.publik, /\nResult: MASALAH or refused\n/);
      }
    }
    // they are the load tool's own words: when one changes there, this test must fail
    const sumber = ["tools/muat-saldo-awal.mjs", "tools/lib/saldo-awal.mjs"].map((f) => fs.readFileSync(path.join(AKAR, f), "utf8")).join("\n");
    for (const t of ['"Tidak ada panggilan ke database untuk memuat.', "`DIHENTIKAN: ", "`DITOLAK database: ", "`muat-saldo-awal: ", "`SELESAI: batch "]) assert.ok(sumber.includes(t), t);
  });

  it("the load tool is killed, crashes or just stops right after its COMMIT: the load is in the books, exit 4 and not \"refused\"", async () => {
    const PG = JSON.stringify(pathToFileURL(path.join(AKAR, "node_modules/pg/lib/index.js")).href);
    for (const [nomor, akhir] of [["MATI-1", 'process.kill(process.pid, "SIGKILL"); await new Promise(() => {});'], ["MATI-2", 'setImmediate(() => { throw new Error("Zamrud"); }); await new Promise(() => {});'],
      ["MATI-3", "process.exit(0);"]]) {
      const env = pra(nomor, `import pg from ${PG};
const q = pg.Client.prototype.query;
pg.Client.prototype.query = async function (...a) { const r = await q.apply(this, a); if (a[0] === "COMMIT") { ${akhir} } return r; };`);
      const h = jalan(latihan("piutang_awal", "CV", "--muat", "--nomor-batch", nomor), { "masuk/CV/templat-pelanggan.xlsx": utang(["PLG-F", "CV", nomor, 1000]), "masuk/CV/muat-juga.txt": "2\n" },
        { env, waktu: { "masuk/CV/muat-juga.txt": SORE } });
      assert.equal((await k.query("SELECT count(*)::int AS n FROM batch_saldo_awal WHERE nomor_batch = $1", [nomor])).rows[0].n, 1);
      assert.equal(h.status, 4, `the load is in the books, exit ${h.status}: ${h.publik}`);
      assert.ok(h.publik.includes(`\n${SETENGAH}\nReport: ${h.laporan[0]} `), h.publik);
      assert.doesNotMatch(h.publik, /MASALAH|OK|Zamrud/);
    }
  });

  it("a stray error in this tool itself, while the load tool runs or after it: never exit 1", () => {
    // the real script; only the sign-in and the bucket are replaced, and the load tool is one that never reaches a database
    const f = path.join(dir, "liar.mjs");
    fs.writeFileSync(f, `import { registerHooks } from "node:module";
if (process.argv[1].endsWith("muat-saldo-awal.mjs")) {
  if (process.env.UJI_LIAR === "sesudah") { console.log("SELESAI: batch X dimuat."); process.exit(0); }
  const induk = process.ppid;
  process.kill(induk, "SIGUSR2");
  await new Promise((r) => { const t = setInterval(() => { if (process.ppid !== induk) { clearInterval(t); r(); } }, 20); });
  process.exit(1);
}
const palsu = "data:text/javascript,export const applicationDefault = () => ({ getAccessToken: async () => ({ access_token: 't' }) });";
registerHooks({ resolve: (n, c, lanjut) => (n === "firebase-admin/app" ? { url: palsu, format: "module", shortCircuit: true } : lanjut(n, c)) });
process.on("SIGUSR2", () => { throw new Error("Zamrud"); });
globalThis.fetch = async (u) => {
  if (!String(u).includes("/upload/")) return Response.json({});
  setImmediate(() => { throw new Error("Zamrud"); });
  return new Promise(() => {});
};
`);
    const coba = (UJI_LIAR) => spawnSync(process.execPath, [path.join(AKAR, "tools", "muat-dari-wadah.mjs"), ...latihan("modal_awal", "CV", "--muat")],
      { cwd: AKAR, encoding: "utf8", timeout: 60_000, env: { ...process.env, ...LUAR_GITHUB, TMPDIR: dir, NODE_OPTIONS: `--import ${pathToFileURL(f).href}`, UJI_LIAR } });
    const saat = coba("saat");
    assert.equal(saat.status, 4, saat.stdout + saat.stderr);
    assert.ok(saat.stderr.trimEnd().endsWith(`Stopped halfway: Error\n${SETENGAH}`), saat.stderr);
    const sesudah = coba("sesudah");
    assert.equal(sesudah.status, 5, sesudah.stdout + sesudah.stderr);
    assert.ok(sesudah.stderr.trimEnd().endsWith("Stopped after the load: Error\nThe load itself was done: do not run it again."), sesudah.stderr);
    for (const h of [saat, sesudah]) assert.doesNotMatch(h.stdout + h.stderr, /Zamrud|Refused/);
  });

  it("temporary copies that cannot be removed do not change the exit code", async (t) => {
    const dibuat = [];
    const m = t.mock.method(fs, "rmSync", (p) => { dibuat.push(p); throw new Error("EBUSY"); });
    try {
      const h = await modal({ kode: 0, laporan: "SELESAI" }, "--muat");
      assert.equal(h.status, 0, h.publik);
      assert.equal(dibuat.length, 1);
    } finally {
      m.mock.restore();
      for (const p of dibuat) fs.rmSync(p, { recursive: true, force: true });
    }
  });

  it("a report file that was cut off does not hide the load tool's own counts, which its output still has", async () => {
    const h = await tiruan(latihan("piutang_awal", "CV", "--muat"), { "masuk/CV/templat-pelanggan.xlsx": "x" },
      { muat: { kode: 5, laporan: "Muat sal", keluar: `Muat saldo awal\n${AWALAN_BARIS_TIDAK_DIMUAT}3\nSELESAI: batch X dimuat.\n` } });
    assert.equal(h.status, 5, h.publik);
    assert.ok(h.publik.includes(`\n${SUDAH}\nRows not loaded in any store: 3. Read the report.\nReport: `), h.publik);
  });

  it("a 408 or one failed sign-in at the upload does not lose the report of a real load", async () => {
    for (const keadaan of [{ gagal: { upload: [408] } }, { tokenGagal: [2] }]) { // the 1st token is the listing's
      const h = await tiruan(latihan("modal_awal", "CV", "--muat"), {}, keadaan);
      assert.ok(h.teks, `the report is lost: ${h.publik}`);
      assert.equal(h.status, 0, h.publik);
    }
  });

  it("the answer to the upload is lost: NOT KNOWN whether the report is there, and where to look", async () => {
    const BELUM_TENTU = (sebab) => `\nIt is NOT KNOWN whether the report was uploaded: ${sebab}. Look for keluar/CV/20270101-020000Z-modal_awal-muat.txt in the bucket indo-hpl-pos-latihan-saldo-awal.\nThe load itself was done: do not run it again.`;
    for (const [keadaan, sebab] of [[{ gagal: { upload: ["tersimpan", "putus", "putus", "putus", "putus"] } }, "upload: no answer from Cloud Storage"],
      [{ gagal: { upload: [429, 503, 503, 503, 503] } }, "upload: refused by Cloud Storage (HTTP 503)"],
      // the last answer is clear, but it is not the answer to the try that may have been stored
      [{ gagal: { upload: ["tersimpan", 403] } }, "upload: refused by Cloud Storage (HTTP 403)"]]) {
      const h = await tiruan(latihan("modal_awal", "CV", "--muat"), {}, keadaan);
      assert.equal(h.status, 2, h.publik);
      assert.ok(h.publik.endsWith(BELUM_TENTU(sebab)), h.publik);
    }
    // never sent, or refused each time: it is known not to be there
    for (const [keadaan, sebab] of [[{ tokenGagal: [2, 3, 4, 5, 6] }, "no Google access token"], [{ gagal: { upload: [429, 429, 429, 408, 408] } }, "upload: refused by Cloud Storage (HTTP 408)"]]) {
      const h = await tiruan(latihan("modal_awal", "CV", "--muat"), {}, keadaan);
      assert.equal(h.status, 2, h.publik);
      assert.ok(h.publik.endsWith(`\nThe report could NOT be uploaded: ${sebab}\nThe load itself was done: do not run it again.`), h.publik);
    }
  });
});

describe("the arguments of tools/muat-saldo-awal.mjs", () => {
  const OPNAME = "00000000-0000-4000-8000-0000000000aa";
  const susun = (a, ...ada) => susunArgumen({ lingkungan: "latihan", toko: "TOKO2", muat: false, ...a }, new Set(ada), (n) => `/t/${n}`);
  const AKHIR = ["--cloud", "--lingkungan", "latihan", "--laporan", "/t/laporan.txt"];
  const stok = (...tengah) => ({ args: ["stok", "--toko", "TOKO2", ...tengah, ...AKHIR], kurang: [] });
  const H = ["--hitung", "/t/hitung.xlsx"];
  const B = ["--barang", "/t/templat-barang.xlsx"];
  const DUA = ["hitung.xlsx", "templat-barang.xlsx"];

  it("stok: the count file or the count's id (never both), the Toqoo reports that are there, and the options", () => {
    assert.deepEqual(susun({ jenis: "stok" }, ...DUA), stok(...H, ...B));
    assert.deepEqual(susun({ jenis: "stok", opname: OPNAME }, ...DUA), stok("--dari-opname", OPNAME, ...B));
    assert.deepEqual(susun({ jenis: "stok", opname: OPNAME }, "templat-barang.xlsx"), stok("--dari-opname", OPNAME, ...B));
    assert.deepEqual(susun({ jenis: "stok" }, ...DUA, "laporan-penjualan.xlsx"), stok(...H, ...B, "--penjualan", "/t/laporan-penjualan.xlsx")); // never dropped: utama refuses, and so would the load tool
    assert.deepEqual(susun({ jenis: "stok" }, ...DUA, "laporan-stok-aktual.xlsx"), stok(...H, ...B, "--stok-toqoo", "/t/laporan-stok-aktual.xlsx"));
    assert.deepEqual(susun({ jenis: "stok", "tanggal-hitung": "2026-12-31", "stok-tambahan": true, "nomor-batch": "B 1", tanggal: "2027-01-01", muat: true },
      ...DUA, "laporan-penjualan.xlsx", "laporan-stok-aktual.xlsx", "lanjut-tanpa-stok.txt", "lanjut-tanpa-piutang.txt", "muat-juga.txt", "templat-pelanggan.xlsx").args,
    ["stok", "--toko", "TOKO2", ...H, ...B, "--penjualan", "/t/laporan-penjualan.xlsx", "--stok-toqoo", "/t/laporan-stok-aktual.xlsx", "--tanggal-hitung", "2026-12-31",
      "--stok-tambahan", "--lanjut-tanpa", "/t/lanjut-tanpa-stok.txt", "--nomor-batch", "B 1", "--tanggal", "2027-01-01", ...AKHIR, "--muat"]);
    assert.deepEqual(susun({ jenis: "stok", "stok-tambahan": true, "tambah-barang-sama": true }, ...DUA), stok(...H, ...B, "--stok-tambahan", "--tambah-barang-sama")); // [rev 3.56]
    assert.deepEqual(susun({ jenis: "stok" }).kurang, DUA);
    assert.deepEqual(susun({ jenis: "stok", opname: OPNAME }, "hitung.xlsx").kurang, ["templat-barang.xlsx"]);
  });

  it("stok-nol and modal_awal pass no file, whatever lies in the folder", () => {
    const semua = [...DUA, "templat-pelanggan.xlsx", "laporan-penjualan.xlsx", "laporan-stok-aktual.xlsx", "lanjut-tanpa-stok.txt", "lanjut-tanpa-piutang.txt", "muat-juga.txt"];
    assert.deepEqual(susun({ jenis: "stok-nol" }, ...semua), stok("--stok-nol"));
    assert.deepEqual(susun({ jenis: "modal_awal", muat: true }, ...semua), { args: ["modal_awal", "--toko", "TOKO2", ...AKHIR, "--muat"], kurang: [] });
  });

  it("piutang_awal: the customer file, with muat-juga.txt and lanjut-tanpa-piutang.txt when present", () => {
    const P = ["piutang_awal", "--toko", "TOKO2", "--pelanggan", "/t/templat-pelanggan.xlsx"];
    assert.deepEqual(susun({ jenis: "piutang_awal" }, "templat-pelanggan.xlsx", "hitung.xlsx"), { args: [...P, ...AKHIR], kurang: [] });
    assert.deepEqual(susun({ jenis: "piutang_awal" }, "templat-pelanggan.xlsx", "muat-juga.txt", "lanjut-tanpa-piutang.txt", "lanjut-tanpa-stok.txt").args,
      [...P, "--muat-juga", "/t/muat-juga.txt", "--lanjut-tanpa", "/t/lanjut-tanpa-piutang.txt", ...AKHIR]);
    assert.deepEqual(susun({ jenis: "piutang_awal" }, "muat-juga.txt").kurang, ["templat-pelanggan.xlsx"]);
  });
});

describe("tools/lib/wadah.mjs", () => {
  const buka = (s, token = async () => "token-uji") => bukaWadah("wadah-uji", { ambil: ambilPalsu(Object.assign(s, { badan: RAHASIA_BADAN })), token,
    jeda: async (ms) => { (s.jeda ??= []).push(ms); } });

  it("lists every page with each object's upload time and size, and writes and reads back an object with spaces and slashes in its name", async () => {
    const w = buka({ isi: { "a/1": "", "a/2": "", "a/3": "", "a/4": "", "a/5": "", "b/1": "" } });
    const daftar = await w.daftar("a/");
    assert.deepEqual(daftar.map((o) => o.nama), ["a/1", "a/2", "a/3", "a/4", "a/5"]);
    assert.deepEqual(daftar[0], { nama: "a/1", diunggah: new Date("2026-12-31T10:15:00.250Z"), ukuran: 0, generasi: "1" });
    assert.deepEqual(await w.daftar("tidak/"), []);
    await w.unggah("a/b c&d?.txt", "isi é");
    assert.equal((await w.unduh("a/b c&d?.txt", "1")).toString("utf8"), "isi é");
  });

  it("20 MB is read; one byte more is refused, by the size header and, without one, while reading; so is an upload", async () => {
    const isi = { pas: { besar: BATAS_BYTE }, lebih: { besar: BATAS_BYTE + 1 } };
    assert.equal((await buka({ isi }).unduh("pas", "1")).length, BATAS_BYTE);
    for (const tanpaUkuran of [false, true]) await assert.rejects(buka({ isi, tanpaUkuran }).unduh("lebih", "1"), { message: "download: the object is larger than 20 MB" });
    await assert.rejects(buka({ isi: {} }).unggah("x", Buffer.alloc(BATAS_BYTE + 1)), { message: "upload: the object is larger than 20 MB" });
  });

  it("an error carries a fixed text and the HTTP status only: no body, no address, no cause", async () => {
    const galatDari = async (janji) => {
      const e = await janji.then(() => assert.fail("must be refused"), (x) => x);
      assert.ok(e instanceof GalatWadah);
      assert.equal(e.cause, undefined);
      return e.message;
    };
    const tolak = { list: 403, download: 500, upload: 412 };
    assert.equal(await galatDari(buka({ isi: {}, tolak }).daftar("a")), "list: refused by Cloud Storage (HTTP 403)");
    assert.equal(await galatDari(buka({ isi: {}, tolak }).unduh("a", "1")), "download: refused by Cloud Storage (HTTP 500)");
    assert.equal(await galatDari(buka({ isi: {}, tolak }).unggah("a", "b")), "upload: refused by Cloud Storage (HTTP 412)");
    assert.equal(await galatDari(buka({ isi: {} }, async () => { throw new Error(RAHASIA_BADAN); }).daftar("a")), "no Google access token");
    const dengan = (ambil) => bukaWadah("wadah-uji", { ambil, token: async () => "t", jeda: async () => {} });
    assert.equal(await galatDari(dengan(async () => { throw new TypeError(RAHASIA_BADAN); }).daftar("a")), "list: no answer from Cloud Storage");
    assert.equal(await galatDari(dengan(async () => new Response(RAHASIA_BADAN)).daftar("a")), "list: the answer was cut off or is not JSON (HTTP 200)");
  });

  it("list, download and upload try again after 408, 429, 5xx, no answer, a cut-off answer and a failed sign-in: 4 more times, waiting longer each time", async () => {
    const kerja = { list: (w) => w.daftar("a/").then((d) => d.length), download: (w) => w.unduh("a/1", "1").then(String), upload: (w) => w.unggah("a/9", "isi") };
    const hasil = { list: 1, download: "isi", upload: undefined };
    for (const [nama, jalankan] of Object.entries(kerja)) {
      const isi = () => ({ "a/1": b64("isi") });
      const dua = { isi: isi(), gagal: { [nama]: [503, "putus"] } };
      assert.equal(await jalankan(buka(dua)), hasil[nama], nama);
      assert.deepEqual(dua.jeda, [1000, 2000]);
      const empat = { isi: isi(), gagal: { [nama]: [429, 500, nama === "upload" ? 502 : "terpotong", 504] } };
      assert.equal(await jalankan(buka(empat)), hasil[nama], nama);
      assert.deepEqual(empat.jeda, [1000, 2000, 4000, 8000]);
      let nToken = 0; // [rev 3.56] 408 and a token request that fails once
      const masuk = { isi: isi(), gagal: { [nama]: [408] } };
      assert.equal(await jalankan(buka(masuk, async () => { if (++nToken === 1) throw new Error("ECONNRESET"); return "token-uji"; })), hasil[nama], nama);
      assert.deepEqual(masuk.jeda, [1000, 2000]);
      const lima = { isi: isi(), tolak: { [nama]: 503 } };
      await assert.rejects(jalankan(buka(lima)), { message: `${nama}: refused by Cloud Storage (HTTP 503)` });
      assert.equal(lima.panggilan.length, 5);
      for (const status of [401, 403, 404, 412]) { // asking again would not help
        const tetap = { isi: isi(), tolak: { [nama]: status } };
        await assert.rejects(jalankan(buka(tetap)), { status });
        assert.equal(tetap.panggilan.length, 1);
      }
    }
    const besar = { isi: { x: { besar: BATAS_BYTE + 1 } } };
    await assert.rejects(buka(besar).unduh("x", "1"), GalatWadah);
    assert.equal(besar.panggilan.length, 1);
  });

  it("[rev 3.56] an upload never overwrites: a retry that finds the object there counts as stored, a first try does not", async () => {
    for (const tanpaTimpa of [false, true]) { // tanpaTimpa: an account that may create objects but not replace them
      const s = { isi: {}, gagal: { upload: ["tersimpan"] }, tanpaTimpa };
      await buka(s).unggah("k/1", "isi");
      assert.deepEqual(s.isi, { "k/1": b64("isi") });
      assert.equal(s.panggilan.length, 2);
    }
    const lain = { isi: { "k/1": b64("lama") } };
    await assert.rejects(buka(lain).unggah("k/1", "baru"), { status: 412 });
    assert.deepEqual(lain.isi, { "k/1": b64("lama") });
    // the first try was never sent (no token): the name belongs to something else as well
    let nToken = 0;
    await assert.rejects(buka(lain, async () => { if (++nToken === 1) throw new Error("ECONNRESET"); return "token-uji"; }).unggah("k/1", "baru"), { status: 412 });
  });

  it("[rev 3.56] a download is of the listed generation: a replaced object is a 404", async () => {
    const s = { isi: { "a/1": b64("lama") }, gantiSetelahDaftar: [["a/1", b64("baru"), "2027-01-01T00:00:00Z"]] };
    const w = buka(s);
    const [o] = await w.daftar("a/");
    await assert.rejects(w.unduh("a/1", o.generasi), { status: 404 });
    assert.equal(String(await w.unduh("a/1", "2")), "baru");
  });
});

describe(".github/workflows/muat-saldo-awal.yml", () => {
  const teks = fs.readFileSync(path.join(AKAR, ".github", "workflows", "muat-saldo-awal.yml"), "utf8");
  const alur = YAML.parse(teks);
  const cek = alur.jobs["periksa-awal"];
  const muat = alur.jobs.muat;
  const auth = (l) => muat.steps.find((s) => s.with?.project_id === idProyek(l));

  it("started only by hand, no default rights, no secret, every action pinned, every shell block parses, no input pasted into one", () => {
    assert.deepEqual(Object.keys(alur.on), ["workflow_dispatch"]);
    assert.deepEqual(alur.permissions, {});
    assert.deepEqual(alur.concurrency, { group: "rilis", "cancel-in-progress": false });
    assert.doesNotMatch(teks, /\$\{\{\s*secrets\.|credentials_json/);
    for (const [, u] of teks.matchAll(/uses:\s*(\S+)/g)) assert.match(u, /^[\w-]+\/[\w-]+@[0-9a-f]{40}$/);
    for (const s of [...cek.steps, ...muat.steps]) {
      if (!s.run) continue;
      assert.doesNotMatch(s.run, /\$\{\{/);
      const h = spawnSync("bash", ["-n"], { input: s.run, encoding: "utf8" });
      assert.equal(h.status, 0, `${s.name}: ${h.stderr}`);
    }
    assert.equal(alur.on.workflow_dispatch.inputs.muat.default, false);
  });

  it("the sign-in values are those of the release (rilis.yml); each only for its own environment, after the precheck", () => {
    const rilis = YAML.parse(fs.readFileSync(path.join(AKAR, ".github", "workflows", "rilis.yml"), "utf8"));
    for (const l of ["latihan", "produksi"]) {
      assert.deepEqual(auth(l).with, rilis.jobs[l].steps.find((s) => String(s.uses).startsWith("google-github-actions/auth@")).with);
      assert.equal(auth(l).if, `inputs.lingkungan == '${l}'`);
      assert.ok(muat.steps.findIndex((s) => s.id === "precheck") < muat.steps.indexOf(auth(l)));
    }
    assert.equal(muat.needs, "periksa-awal");
    assert.deepEqual(cek.permissions, {});
  });

  it("both checks accept the owner's first attempt from the default branch and refuse everything else", () => {
    const baik = { LINGKUNGAN: "latihan", KONFIRMASI: "", RUN_ATTEMPT: "1", ACTOR_ID: "6465917", EVENT_NAME: "workflow_dispatch", REF: "refs/heads/utama", DEFAULT_BRANCH: "utama" };
    const produksi = { ...baik, LINGKUNGAN: "produksi", KONFIRMASI: "kasir-toko-ih" };
    for (const run of [cek.steps[0].run, muat.steps.find((s) => s.id === "precheck").run]) {
      const kode = (env) => spawnSync("bash", ["-e", "-c", run], { env: { PATH: process.env.PATH, ...env }, encoding: "utf8" }).status;
      assert.equal(kode(baik), 0);
      assert.equal(kode(produksi), 0);
      for (const beda of [{ RUN_ATTEMPT: "2" }, { ACTOR_ID: "1" }, { EVENT_NAME: "push" }, { REF: "refs/heads/lain" }, { DEFAULT_BRANCH: "" }, { LINGKUNGAN: "lokal" }]) {
        assert.equal(kode({ ...baik, ...beda }), 1, JSON.stringify(beda));
        assert.equal(kode({ ...produksi, ...beda }), 1, JSON.stringify(beda));
      }
      for (const KONFIRMASI of ["", "indo-hpl-pos-latihan"]) assert.equal(kode({ ...produksi, KONFIRMASI }), 1);
    }
  });

  const langkah = muat.steps.find((s) => s.env?.JENIS);
  const batal = muat.steps.find((s) => s.if === "cancelled()");
  const lingkup = (f, lain) => ({ PATH: `${f}:${process.env.PATH}`, RUNNER_TEMP: f, GITHUB_STEP_SUMMARY: path.join(f, "ringkas"), LINGKUNGAN: "latihan", JENIS: "modal_awal", TOKO: "CV", MUAT: "true", ...lain });
  const bash = ["--noprofile", "--norc", "-eo", "pipefail", "-c"]; // as GitHub runs `shell: bash`

  it("[rev 3.56] the tool's lines are in the log while it still runs, and the step ends with the tool's own exit code", async () => {
    const f = fs.mkdtempSync(path.join(dir, "alur-"));
    // this node ends only when the test has seen its line
    fs.writeFileSync(path.join(f, "node"), `#!/bin/bash\necho "Result: OK"\nuntil [ -e "$RUNNER_TEMP/terlihat" ]; do sleep 0.05; done\necho "baris galat" >&2\nexit 4\n`, { mode: 0o755 });
    const anak = spawn("bash", [...bash, langkah.run], { env: lingkup(f) });
    let log = "";
    let saatJalan = null;
    anak.stdout.on("data", (d) => {
      log += d;
      if (saatJalan === null && log.includes("Result: OK")) {
        saatJalan = !fs.existsSync(path.join(f, "terlihat"));
        fs.writeFileSync(path.join(f, "terlihat"), "");
      }
    });
    const batas = setTimeout(() => fs.writeFileSync(path.join(f, "terlihat"), ""), 10_000);
    const kode = await new Promise((r) => anak.on("close", r));
    clearTimeout(batas);
    assert.equal(saatJalan, true, "the public log stays empty until the tool ends");
    assert.equal(kode, 4);
    assert.equal(log, "Result: OK\nbaris galat\n");
    assert.match(fs.readFileSync(path.join(f, "ringkas"), "utf8"), /```\nResult: OK\nbaris galat\n```/);
  });

  it("[rev 3.56] the tool killed before its result line (a code it never gives): a real run says NOT KNOWN, a dry run and a run with its result do not", () => {
    const TIDAK_TAHU = "The opening load stopped without saying its result. It is NOT KNOWN whether the load was done. Do not load again, do not change the files, do not empty anything. Run the readiness check (Actions -> Periksa siap jual) and report to the builder.";
    const jalankan = (isiNode, MUAT) => {
      const f = fs.mkdtempSync(path.join(dir, "alur-mati-"));
      fs.writeFileSync(path.join(f, "node"), `#!/bin/bash\n${isiNode}\n`, { mode: 0o755 });
      const h = spawnSync("bash", [...bash, langkah.run], { env: lingkup(f, { MUAT }), encoding: "utf8" });
      return { kode: h.status, log: h.stdout, ringkas: fs.readFileSync(path.join(f, "ringkas"), "utf8") };
    };
    const mati = jalankan('echo "Opening load: real run"\nexit 137', "true");
    assert.equal(mati.kode, 137);
    assert.equal(mati.log, `Opening load: real run\n${TIDAK_TAHU}\n`);
    assert.ok(mati.ringkas.includes(TIDAK_TAHU), mati.ringkas);
    for (const [isi, MUAT, kode] of [['echo "Opening load: dry run"\nexit 137', "false", 137], ['echo "Result: OK"\nexit 137', "true", 137],
      ['echo "Result: NOT KNOWN"\nexit 4', "true", 4], ['echo "Refused or stopped: X"\nexit 1', "true", 1], ['exit 5', "true", 5]]) {
      const h = jalankan(isi, MUAT);
      assert.equal(h.kode, kode, isi);
      assert.ok(!h.log.includes("stopped without saying its result") && !h.ringkas.includes("stopped without saying its result"), isi);
    }
  });

  it("[rev 3.56] a run that is cancelled or out of time says NOT KNOWN in the log and the summary; only a real run that had begun", () => {
    assert.ok(batal, "no step runs when the job is cancelled");
    assert.ok(muat.steps.indexOf(batal) > muat.steps.indexOf(langkah));
    assert.equal(batal.env.MUAT, "${{ inputs.muat }}");
    const jalankan = (MUAT, hasil) => {
      const f = fs.mkdtempSync(path.join(dir, "batal-"));
      if (hasil !== null) fs.writeFileSync(path.join(f, "hasil.txt"), hasil);
      const h = spawnSync("bash", [...bash, batal.run], { env: lingkup(f, { MUAT }), encoding: "utf8" });
      assert.equal(h.status, 0, h.stderr);
      return { log: h.stdout, ringkas: fs.readFileSync(path.join(f, "ringkas"), "utf8") };
    };
    const SETENGAH_JALAN = 'Stopped halfway (cancelled or out of time). Unless a line of the opening load already says "Result:", it is NOT KNOWN whether the load was done. Do not load again, do not change the files, do not empty anything. Run the readiness check (Actions -> Periksa siap jual) and report to the builder.';
    for (const hasil of ["", "Opening load: REAL RUN\n"]) {
      const nyata = jalankan("true", hasil);
      for (const t of [nyata.log, nyata.ringkas]) assert.ok(t.includes(SETENGAH_JALAN), t);
      assert.ok(nyata.ringkas.includes(hasil));
    }
    for (const [h, t] of [[jalankan("false", "Opening load: dry run\n"), "Stopped halfway (cancelled or out of time). It was a dry run: nothing was written to the database."],
      [jalankan("true", null), "Stopped before the opening load began (cancelled or out of time): nothing was loaded."]]) {
      for (const x of [h.log, h.ringkas]) {
        assert.ok(x.includes(t), x);
        assert.doesNotMatch(x, /NOT KNOWN/);
      }
    }
  });
});
