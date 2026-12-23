// tools/muat-dari-wadah.mjs and tools/lib/wadah.mjs: the tool as a real child process with an in-memory bucket behind the
// injected fetch, and the load tool's cloud route against a scratch local database (POS_SQL_PALSU_URL). The point of
// most checks: what is private reaches the uploaded report and NEVER the tool's own output. Invented data only.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import YAML from "yaml";
import { urlDb } from "../lib/koneksi.mjs";
import { idProyek, nama } from "../lib/rilis.mjs";
import { BATAS_BYTE, GalatWadah, bukaWadah } from "../lib/wadah.mjs";
import { susunArgumen, utama } from "../muat-dari-wadah.mjs";
import { AKAR, PEMILIK_UJI, bukaKlien, folderSementara, siapkanServer } from "./bantu.mjs";
import { berkasBarang, berkasHitung, berkasPiutang, dbDunia } from "./saldo-bantu.mjs";

const RAHASIA_BADAN = "BADAN-JAWABAN-RAHASIA"; // in every refusal's body: must never be printed

/**
 * A fake Cloud Storage: `s.isi` maps object names to base64 text (or { besar: bytes }), pages of 2 names.
 * `s.tolak` maps list | download | upload to a status to answer; `s.gagal` maps them to a list of failures that are used up
 * one by one: a status, "putus" (no answer) or "terpotong" (the answer stops halfway). `s.waktu` maps object names to
 * their upload time (else 31 Dec 2026, 17.15 WIB). Self-contained: its source also runs in the child.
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
    if (gagal) return new Response(s.badan, { status: gagal });
    if (kerja === "upload") {
      s.isi[u.searchParams.get("name")] = Buffer.from(init.body).toString("base64");
      return Response.json({ rahasia: s.badan });
    }
    if (kerja === "download") {
      const o = s.isi[decodeURIComponent(u.pathname.split("/o/")[1])];
      if (o === undefined) return new Response(s.badan, { status: 404 });
      const data = typeof o === "string" ? Buffer.from(o, "base64") : Buffer.alloc(o.besar);
      return new Response(data, { headers: s.tanpaUkuran ? {} : { "content-length": String(data.length) } });
    }
    const semua = Object.keys(s.isi).filter((n) => n.startsWith(u.searchParams.get("prefix"))).sort();
    const mulai = Number(u.searchParams.get("pageToken") ?? 0);
    const lagi = mulai + 2 < semua.length ? { nextPageToken: String(mulai + 2) } : {};
    return Response.json({ ...(semua.length ? { items: semua.slice(mulai, mulai + 2).map((name) => ({ name, updated: s.waktu?.[name] ?? "2026-12-31T10:15:00.250Z",
      size: String(typeof s.isi[name] === "string" ? Buffer.from(s.isi[name], "base64").length : s.isi[name].besar) })) } : {}), ...lagi });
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
/** The tool in this process with a load tool that only notes its arguments and files: for what is decided before it runs. */
async function tiruan(args, isi = {}, { muat = { kode: 0, laporan: "SELESAI" }, ...keadaan } = {}) {
  const s = { badan: RAHASIA_BADAN, ...keadaan, isi: Object.fromEntries(Object.entries(isi).map(([n, x]) => [n, x.besar ? x : b64(x)])) };
  const publik = [];
  const muatan = [];
  const status = await utama(args, { env: { ...process.env, ...LUAR_GITHUB }, ambil: ambilPalsu(s), token: async () => "token-uji", jeda: async () => {},
    waktu: () => new Date("2027-01-01T02:00:00Z"), cetak: (t) => publik.push(t),
    jalankan: async (a) => {
      const letak = a[a.indexOf("--laporan") + 1];
      muatan.push({ args: a, berkas: fs.readdirSync(path.dirname(letak)).sort() });
      fs.writeFileSync(letak, `${muat.laporan}\n`);
      return { kode: muat.kode, keluar: "", galat: "" };
    } });
  const laporan = Object.keys(s.isi).filter((n) => n.startsWith("keluar/"));
  return { status, publik: publik.join("\n"), muatan, panggilan: s.panggilan, teks: laporan.length ? Buffer.from(s.isi[laporan[0]], "base64").toString("utf8") : null };
}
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
  it("a dry run writes nothing to the database, ignores unknown files and uploads the full report", async () => {
    const awal = await jejak();
    const h = jalan(latihan("stok", "TOKO2"), { "masuk/TOKO2/": "", "masuk/TOKO2/hitung.xlsx": HITUNG, "masuk/TOKO2/templat-barang.xlsx": BARANG,
      "masuk/TOKO2/Daftar Rahasia.xlsx": "x", "masuk/TOKO2/lama/hitung.xlsx": "x", "masuk/CV/templat-pelanggan.xlsx": "x" });
    assert.equal(h.status, 0, h.publik + h.teks);
    assert.deepEqual(await jejak(), awal);
    assert.equal(h.laporan.length, 1);
    assert.match(h.laporan[0], /^keluar\/TOKO2\/\d{8}-\d{6}Z-stok-coba\.txt$/);
    // the whole public output, word for word
    assert.equal(h.publik.trim(), [
      "Opening load: environment latihan, jenis stok, toko TOKO2, dry run (nothing is written to the database)",
      "Files found in masuk/TOKO2/: hitung.xlsx, templat-barang.xlsx; other names ignored: 2",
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
      "masuk/CV/templat-pelanggan.xlsx": berkasPiutang([["PLG-A", "CV", "x", "2026-11-04", null, 1000, "Ya", null]]), "masuk/CV/muat-juga.txt": "utang Karangan Zamrud 7.654.321\n" });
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
    assert.match(h.publik, /Result: OK\nThe report could NOT be uploaded: upload: refused by Cloud Storage \(HTTP 403\)\nThe load itself was done: do not run it again\n/);
    assert.doesNotMatch(h.publik, /Rp|300/);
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
    for (const jenis of ["piutang_awal", "stok"]) {
      const h = jalan(latihan(jenis, "CV", "--muat"), isi);
      assert.deepEqual(await jejak(), awal, `exit ${h.status}, debts in the books: ${JSON.stringify(await jumlahUtang())}, the file has 3 of 26500000`);
      assert.equal(h.status, 1, h.publik);
      assert.match(h.publik, /^Refused: lanjut-tanpa\.txt is no longer used\. Name it lanjut-tanpa-stok\.txt or lanjut-tanpa-piutang\.txt\. Nothing was run\.$/m);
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
      const baik = await tiruan(latihan(jenis, "CV"), { ...isi, [`masuk/CV/${nama}`]: "\ufeff# catatan zamrud\r\nLembar A!3\r\n\r\nlembar a!03\r\nLembar B!3\r\n" }, { waktu });
      assert.equal(baik.status, 0, baik.publik);
      assert.match(baik.publik, new RegExp(`\nRows left out on request \\(${nama}\\): 2\nResult: OK\n`)); // the same row twice is one row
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

  // This ties down a sentence of tools/muat-saldo-awal.mjs: when it changes there, this test must fail.
  it("a debt load with no row for this store says that NOTHING was loaded; a real run then ends with exit 3", async () => {
    const awal = await jejak();
    const KOSONG = /\nResult: OK\nNOTHING was loaded: no row to load and no batch was written\. Read the report\.\nReport: /;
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

  it("a second copy of a file this run uses is refused, and its own name is never printed", async () => {
    const isi = { "masuk/CV/hitung.xlsx": "lama", "masuk/CV/templat-barang.xlsx": "x" };
    const tolak = (n) => `Refused: a second copy of ${n} is in the folder (a name like ${n.replace(".", " (1).")}). Keep only the right file, named exactly ${n}. Nothing was run.`;
    for (const salinan of ["hitung (1).xlsx", "hitung-2.xlsx", "hitung 3.xlsx", "hitung copy.xlsx", "hitung - Copy.xlsx", "hitung - Salin.xlsx", "HITUNG - salinan.XLSX", "Hitung.xlsx", "hitung - Copy (2).xlsx"]) {
      const h = await tiruan(latihan("stok", "CV"), { ...isi, [`masuk/CV/${salinan}`]: "baru" });
      assert.equal(h.status, 1, `${salinan}: the old file was used\n${h.publik}`);
      assert.ok(h.publik.endsWith(tolak("hitung.xlsx")), h.publik);
      assert.deepEqual(h.muatan, []);
      LISTING_SAJA(h);
    }
    // both Toqoo reports there only as copies: without a refusal the count would be loaded unreduced
    const dua = await tiruan(latihan("stok", "CV"), { ...isi, "masuk/CV/laporan-penjualan (1).xlsx": "x", "masuk/CV/laporan-stok-aktual (1).xlsx": "x" });
    assert.equal(dua.status, 1);
    assert.ok(dua.publik.endsWith(`${tolak("laporan-penjualan.xlsx")}\n${tolak("laporan-stok-aktual.xlsx")}`), dua.publik);
    // what this run does not use, what is no copy and what lies in a folder of its own do not stop it
    const bebas = { "masuk/CV/templat-pelanggan (1).xlsx": "x", "masuk/CV/hitung lama.xlsx": "x", "masuk/CV/hitung(gudang).xlsx": "x", "masuk/CV/lama/hitung (1).xlsx": "x" };
    assert.equal((await tiruan(latihan("stok", "CV"), { ...isi, ...bebas })).status, 0);
    assert.equal((await tiruan(latihan("modal_awal", "CV"), { "masuk/CV/hitung (1).xlsx": "x", "masuk/CV/lanjut-tanpa.txt": "3" })).status, 0);
    assert.equal((await tiruan(latihan("stok", "CV", "--opname", "00000000-0000-4000-8000-0000000000aa"), { "masuk/CV/hitung (1).xlsx": "x", "masuk/CV/templat-barang.xlsx": "x" })).status, 0);
  });

  it("the report starts with the files used, their upload time in WIB and size, and every name that was ignored", async () => {
    const h = await tiruan(latihan("stok", "CV"), { "masuk/CV/": "", "masuk/CV/hitung.xlsx": "12345", "masuk/CV/templat-barang.xlsx": "123", "masuk/CV/Hitungan Zamrud.xlsx": "x", "masuk/CV/templat-pelanggan.xlsx": "x" },
      { waktu: { "masuk/CV/hitung.xlsx": "2026-12-31T17:30:05.123Z" } });
    assert.equal(h.status, 0, h.publik);
    assert.ok(h.teks.startsWith(["=== files used, from masuk/CV/ ===", "hitung.xlsx: uploaded 2027-01-01 00:30:05 WIB, 5 bytes", "templat-barang.xlsx: uploaded 2026-12-31 17:15:00 WIB, 3 bytes", "",
      "=== names in masuk/CV/ that were ignored ===", "Hitungan Zamrud.xlsx", "templat-pelanggan.xlsx", "", "=== muat-saldo-awal: exit code 0 ==="].join("\n")), h.teks);
    assert.match(h.publik, /; other names ignored: 1$/m);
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
    const t = await tiruan(latihan("piutang_awal", "CV"), { "masuk/CV/templat-pelanggan.xlsx": "x", "masuk/CV/muat-juga.txt": "2", "masuk/CV/hitung.xlsx": "x", "masuk/CV/lanjut-tanpa-stok.txt": "x" });
    assert.equal(t.status, 0, t.publik);
    assert.deepEqual(t.muatan[0].berkas, ["muat-juga.txt", "templat-pelanggan.xlsx"]);
  });
});

describe("refusals before the load tool runs", () => {
  it("a missing needed file ends the run with its fixed name; nothing is fetched or uploaded", () => {
    const h = jalan(latihan("stok", "CV"), { "masuk/CV/templat-barang.xlsx": "x", "masuk/CV/Hitung.xlsx": "x" }); // names must match exactly
    assert.equal(h.status, 1);
    assert.match(h.publik, /Refused: needed file missing in masuk\/CV\/: hitung\.xlsx\. Nothing was run\./);
    assert.ok(h.panggilan.every((p) => p.startsWith("list ")), h.panggilan.join());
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
      latihan("modal_awal", "CV", "--stok-tambahan"), latihan("piutang_awal", "CV", "--tanggal-hitung", "2026-12-31"), ["--lingkungan", "lokal", "--jenis", "stok", "--toko", "CV"]]) {
      const h = jalan(a);
      assert.equal(h.status, 1, a.join(" "));
      assert.match(h.publik, /Refused or stopped: (--|the options are not valid)/);
      assert.doesNotMatch(h.publik, /zamrud/i);
      assert.deepEqual(h.panggilan, []);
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
    assert.deepEqual(daftar[0], { nama: "a/1", diunggah: new Date("2026-12-31T10:15:00.250Z"), ukuran: 0 });
    assert.deepEqual(await w.daftar("tidak/"), []);
    await w.unggah("a/b c&d?.txt", "isi é");
    assert.equal((await w.unduh("a/b c&d?.txt")).toString("utf8"), "isi é");
  });

  it("20 MB is read; one byte more is refused, by the size header and, without one, while reading; so is an upload", async () => {
    const isi = { pas: { besar: BATAS_BYTE }, lebih: { besar: BATAS_BYTE + 1 } };
    assert.equal((await buka({ isi }).unduh("pas")).length, BATAS_BYTE);
    for (const tanpaUkuran of [false, true]) await assert.rejects(buka({ isi, tanpaUkuran }).unduh("lebih"), { message: "download: the object is larger than 20 MB" });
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
    assert.equal(await galatDari(buka({ isi: {}, tolak }).unduh("a")), "download: refused by Cloud Storage (HTTP 500)");
    assert.equal(await galatDari(buka({ isi: {}, tolak }).unggah("a", "b")), "upload: refused by Cloud Storage (HTTP 412)");
    assert.equal(await galatDari(buka({ isi: {} }, async () => { throw new Error(RAHASIA_BADAN); }).daftar("a")), "no Google access token");
    const dengan = (ambil) => bukaWadah("wadah-uji", { ambil, token: async () => "t", jeda: async () => {} });
    assert.equal(await galatDari(dengan(async () => { throw new TypeError(RAHASIA_BADAN); }).daftar("a")), "list: no answer from Cloud Storage");
    assert.equal(await galatDari(dengan(async () => new Response(RAHASIA_BADAN)).daftar("a")), "list: the answer was cut off or is not JSON (HTTP 200)");
  });

  it("list, download and upload try again after 429, 5xx, no answer and a cut-off answer: 4 more times, waiting longer each time", async () => {
    const kerja = { list: (w) => w.daftar("a/").then((d) => d.length), download: (w) => w.unduh("a/1").then(String), upload: (w) => w.unggah("a/1", "isi") };
    const hasil = { list: 1, download: "isi", upload: undefined };
    for (const [nama, jalankan] of Object.entries(kerja)) {
      const isi = () => ({ "a/1": b64("isi") });
      const dua = { isi: isi(), gagal: { [nama]: [503, "putus"] } };
      assert.equal(await jalankan(buka(dua)), hasil[nama], nama);
      assert.deepEqual(dua.jeda, [1000, 2000]);
      const empat = { isi: isi(), gagal: { [nama]: [429, 500, nama === "upload" ? 502 : "terpotong", 504] } };
      assert.equal(await jalankan(buka(empat)), hasil[nama], nama);
      assert.deepEqual(empat.jeda, [1000, 2000, 4000, 8000]);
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
    await assert.rejects(buka(besar).unduh("x"), GalatWadah);
    assert.equal(besar.panggilan.length, 1);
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
});
