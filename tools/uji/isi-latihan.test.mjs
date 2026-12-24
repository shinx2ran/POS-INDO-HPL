// tools/isi-latihan.mjs --isi: the extra sample data added beside an item file, in a scratch local database that looks
// like the practice copy (items with Standar prices only, no stock, no supplier). Invented data only; the items here are
// named "Barang Rahasia" to prove that the tool never prints one.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import { aturDasarLatihan } from "../lib/contoh-latihan.mjs";
import { biayaDasar, hargaTingkat, isi, stokJual, stokLama, supplierUntuk } from "../lib/isi-latihan-data.mjs";
import { terapkanSql } from "../lib/migrasi.mjs";
import { PEMILIK_UJI, bukaKlien, dbBaru, jalankanAlat, jalankanAlatAsync, siapkanServer } from "./bantu.mjs";

const UID = "uid-pemilik-isi";
const KASIR = "uid-kasir-isi";
const TOKO = { CV: "00000000-0000-4000-8000-0000000000d1", TOKO2: "00000000-0000-4000-8000-0000000000d2" };
const { CV, TOKO2 } = TOKO;
const KATEGORI = ["HPL Rahasia", "Triplek Rahasia", "Plafon PVC Rahasia", "Lem Rahasia", "Cat Rahasia", "Sekrup Rahasia", "Edging PVC Rahasia", "Lain Rahasia"];
const SUPPLIER_KATEGORI = ["Contoh PT Laminasi Nusantara", "Contoh PT Panel Nusantara", "Contoh CV Plafon Sejahtera", "Contoh PT Perekat Utama",
  "Contoh Toko Cat Warna Indah", "Contoh Toko Sekrup Makmur", "Contoh CV Edging Lestari", "Contoh PT Serba Bangunan"];
const MURAH = [100, 300, 700]; // Standar prices of items 0 to 2
const N_CV = 76;
const N_KEMBAR = 32;
const RAHASIA = /rahasia|RHS|khusus lama/i;

const kode = (i) => `RHS-${String(i).padStart(3, "0")}`;
/** Items 0-31 (4 per category) have a twin in TOKO2; of 32-75 the first 16 are HPL and the others 4 per category. */
const kategori = (i) => (i < N_KEMBAR ? i % 8 : i < 48 ? 0 : 1 + ((i - 48) % 7));

async function aksi(k, nama, toko, muatan, uid = UID, kunci = crypto.randomUUID()) {
  return (await k.query("SELECT jalankan_aksi_pipa($1, $2, $3::uuid, $4::uuid, $5::jsonb) AS j",
    [nama, uid, toko, kunci, JSON.stringify(muatan)])).rows[0].j;
}
async function aksiOk(k, ...a) {
  const j = await aksi(k, ...a);
  assert.equal(j.ok, true, JSON.stringify(j));
  return j.data;
}

/** A practice-like database: the owner, both stores, tax rows, 76 CV items over 8 categories, 32 twins in TOKO2. */
// When the setup itself throws, the connection is closed and the database dropped here: the test's own `after` never
// gets them (it is given nothing), and an open connection would keep the test process alive.
async function siapkan(nama) {
  const db = await dbBaru(nama);
  const k = await bukaKlien(db.url);
  try {
    await k.query(`SET ROLE ${PEMILIK_UJI}`);
    await terapkanSql(k, { lingkungan: "lokal", cetak: () => {} });
    await k.query("SELECT pasang_awal($1, $2, $3::jsonb)", [UID, "Pemilik Uji", JSON.stringify([
      { id: CV, kode: "CV", nama: "CV Uji Isi", nama_nota: "CV UJI ISI", awalan_nota: "CV", mulai_jual: "2026-12-01" },
      { id: TOKO2, kode: "TOKO2", nama: "Toko Uji Isi Dua", nama_nota: "TOKO UJI ISI DUA", awalan_nota: "TD", mulai_jual: "2026-12-01" },
    ])]);
    await aturDasarLatihan(k, { uid: UID, toko: TOKO });
    const barang = [];
    const satuan = [];
    const tambah = (i, toko, akhiran) => {
      const dasar = kategori(i) === 6 ? "meter" : kategori(i) === 5 ? "pcs" : "lembar";
      const harga = MURAH[i] ?? (i === 3 ? 1 : 10_000 + i * 1_730);
      barang.push({ baris: barang.length + 1, a: kode(i) + akhiran, b: `Barang Rahasia ${i}${akhiran}`, d: KATEGORI[kategori(i)],
        e: toko, f: dasar, g: i % 4 === 0 ? 1.2 : null, n: i % 5 === 0 ? "Merek Rahasia" : null, j: i % 6 === 0 ? 5 : null, o: akhiran ? kode(i) : null });
      satuan.push({ baris: satuan.length + 1, a: kode(i) + akhiran, b: dasar, c: 1, d: harga });
      if (i % 3 === 1) satuan.push({ baris: satuan.length + 1, a: kode(i) + akhiran, b: "dus", c: 12, d: harga * 11 });
    };
    for (let i = 0; i < N_CV; i++) tambah(i, "CV", "");
    for (let i = 0; i < N_KEMBAR; i++) tambah(i, "Toko kedua", "-P");
    await aksiOk(k, "impor_barang", CV, { versi: 1, batch_impor: "uji", barang, satuan_harga: satuan });
    const id = async (kd) => (await k.query("SELECT id FROM barang WHERE kode = $1", [kd])).rows[0].id;
    // item 3 has a Standar price of 0 (an old one: the import refuses a 0 since rev 3.56, so it is set with ubah_harga)
    for (const [toko, kd] of [["CV", kode(3)], ["TOKO2", `${kode(3)}-P`]]) {
      const nol = (await k.query("SELECT id FROM satuan_jual WHERE barang_id = $1", [await id(kd)])).rows[0].id;
      await aksiOk(k, "ubah_harga", toko === "CV" ? CV : TOKO2, { versi: 1, harga: [{ satuan_jual_id: nol, tingkat: "standar", harga: 0 }] });
    }
    // what the owner already did: a Tukang price, an item switched off, a supplier of their own on one item, a name still pending
    const sj = (await k.query("SELECT id FROM satuan_jual WHERE barang_id = $1 AND isi = 1", [await id(kode(40))])).rows[0].id;
    await aksiOk(k, "ubah_harga", CV, { versi: 1, harga: [{ satuan_jual_id: sj, tingkat: "tukang", harga: 12_345 }] });
    await aksiOk(k, "simpan_barang", CV, { versi: 1, barang: { id: await id(kode(41)), aktif: false } });
    const s = await aksiOk(k, "simpan_supplier", CV, { versi: 1, supplier: { id: null, nama: "Pemasok Khusus Lama", pkp: false, harga_termasuk_ppn: false, tempo_hari: 7 } });
    await aksiOk(k, "simpan_barang", CV, { versi: 1, barang: { id: await id(kode(42)), supplier_utama_id: s.supplier.id } });
    await aksiOk(k, "impor_barang", CV, { versi: 1, batch_impor: "uji", barang: [{ baris: 1, a: kode(43), k: "Pemasok Belum Ada" }] });
    return { db, k };
  } catch (e) {
    await k.end().catch(() => {});
    await db.hapus().catch(() => {});
    throw e;
  }
}

/** Every row of a table as JSON text, by id or key; `tanpa` lists columns left out of the comparison. */
const isiTabel = async (k, tabel, tanpa = []) =>
  (await k.query(`SELECT (to_jsonb(t) - $1::text[])::text AS x FROM ${tabel} t ORDER BY 1`, [tanpa])).rows.map((r) => r.x);
/** One fingerprint per table of the whole database; [rev 3.56] not kunci_urut, which counts every taking of a store lock,
 *  a run that adds nothing too. */
async function sidik(k) {
  const t = (await k.query("SELECT table_name AS t FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> 'kunci_urut' ORDER BY 1")).rows;
  const r = {};
  for (const { t: nama } of t) {
    const baris = await isiTabel(k, `"${nama}"`);
    r[nama] = `${baris.length} ${crypto.createHash("sha256").update(baris.join("\n")).digest("hex").slice(0, 12)}`;
  }
  return r;
}

/** Runs the tool itself; the output is one line of label and then the JSON. */
function alat(db, ...opsi) {
  const h = jalankanAlat("tools/isi-latihan.mjs", ["--url", db.url, "--lingkungan", "lokal", "--peran", PEMILIK_UJI, ...opsi]);
  return { ...h, json: h.status === 0 ? JSON.parse(h.keluar.slice(h.keluar.indexOf("{"))) : null };
}

describe("the arithmetic", () => {
  it("tier prices: rounded to 500, never 0, below Standar (but for Rp 1)", () => {
    assert.deepEqual([235_000, 1_000, 700, 300, 100, 1].map((h) => [Number(hargaTingkat(BigInt(h), 96n)), Number(hargaTingkat(BigInt(h), 98n))]),
      [[225_500, 230_500], [960, 980], [500, 500], [288, 294], [96, 98], [1, 1]]);
    // a price near the money cap, beyond exact doubles once multiplied by 96
    assert.equal(hargaTingkat(8_999_999_999_999n, 96n), 8_640_000_000_000n);
    for (let h = 1n; h < 3_000n; h++) for (const p of [96n, 98n]) assert.ok(hargaTingkat(h, p) >= 1n && (hargaTingkat(h, p) < h || h === 1n));
    for (let h = 100n; h < 60_000n; h += 50n) assert.ok(hargaTingkat(h, 96n) <= hargaTingkat(h, 98n));
  });
  it("cost: 80 % of the price per base unit, whole rupiah, at least 1", () => {
    assert.equal(biayaDasar(135_000n, 1_000n), 108_000n);
    assert.equal(biayaDasar(440_000n, 12_000n), 29_333n); // 440,000 x 0.8 / 12 = 29,333.3
    assert.equal(biayaDasar(1_000n, 2_500n), 320n); // isi 2.5
    assert.equal(biayaDasar(1n, 100_000n), 1n);
  });
  it("old stock: 1 item in 30 without, 1 in 20 with 2 or 3, the others in their range", () => {
    const q = Array.from({ length: 600 }, (_, i) => stokLama(i, "lembar"));
    assert.equal(q.filter((x) => x === 0).length, 20);
    assert.equal(q.filter((x) => x === 2 || x === 3).length, 30);
    assert.ok(q.every((x) => x <= 3 || (x >= 10 && x <= 60)));
    assert.ok(Array.from({ length: 600 }, (_, i) => stokLama(i, "PCS")).every((x) => x <= 3 || (x >= 100 && x <= 500)));
  });
  it("old stock of an item sold only in larger units can be sold: whole units of the smallest", () => {
    assert.deepEqual([[17, 1_000n], [2, 12_000n], [17, 200_000n], [500, 12_000n], [0, 200_000n], [2, 2_500n], [10, 500n]].map(([q, i]) => stokJual(q, i)),
      [17, 24, 600, 500, 0, 6, 10]);
  });
  it("categories: the common spellings go to their own kind of supplier, the rest to the general one", () => {
    const [edging, lem, cat, sekrup, hpl, panel, plafon, umum] = [0, 1, 2, 3, 4, 5, 6, 7];
    for (const [i, daftar] of [[edging, ["EDGING PVC", "Lis Kayu"]], [lem, ["Lem HPL", "SEALANT"]], [cat, ["Cat Tembok", "Thinner"]],
      [sekrup, ["Sekrup", "Engsel Sendok", "HANDEL PINTU", "Rel Laci"]], [hpl, ["HPL", "hpl motif"]],
      [panel, ["Triplex", "MULTIPLEX", "Plywood", "Partikel Board", "Block Board", "Blok board", "Phenol Board", "MDF"]],
      [plafon, ["Plafon PVC", "PVC Board", "Wall Panel", "WALLPANEL"]], [umum, ["Pipa PVC", "Lain-lain", "", "\"%$\\"]]]) {
      for (const k of daftar) assert.equal(supplierUntuk(k), i, k);
    }
  });
});

describe("isi-latihan --isi", () => {
  let db;
  let k;
  let h;
  const lama = {};
  const n = async (sql, param = []) => (await k.query(sql, param)).rows[0].n;
  const TANPA = { barang: ["supplier_utama_id", "diubah_pada", "diubah_oleh"], satuan_jual: [], harga: [], supplier: [], pelanggan: [], pengaturan_pajak: [], toko: [] };
  before(async () => {
    await siapkanServer();
    ({ db, k } = await siapkan("isi"));
    for (const t of Object.keys(TANPA)) lama[t] = await isiTabel(k, t, TANPA[t]);
    h = alat(db, "--isi");
  });
  after(async () => {
    await k?.end();
    await db?.hapus();
  });

  it("prints the counts of what it added, then of what is there", async () => {
    assert.equal(h.status, 0, h.semua);
    const { ditambah: d, toko, umum } = h.json;
    // 108 items; 2 in the CV already had a supplier or a pending name. The unit of item 3 and of its twin has price 0
    const satuan = await n("SELECT count(*)::int AS n FROM satuan_jual");
    assert.deepEqual(d, { supplier: 9, barang_ditautkan: 106, harga_tukang: satuan - 2 - 1, harga_langganan: satuan - 2, batch_stok: 2,
      barang_berstok: d.barang_berstok, pembelian: 8, baris_pembelian: d.baris_pembelian, tukang: 20, pelanggan_lain: 8, syarat: 56, proyek: 14 });
    // of the 32 twins: item 3 has no price; place 10 gets none. Of the CV's 44 items without a twin: item 41 is off; places 10 and 40 get none
    assert.equal(d.barang_berstok, 30 + 41);
    assert.deepEqual(toko.map((t) => [t.kode, t.barang, t.barang_bersupplier, t.batch_stok, t.pembelian, t.nota]), [["CV", 76, 75, 1, 8, 0], ["TOKO2", 32, 32, 1, 0, 0]]);
    assert.deepEqual([umum.tukang, umum.pelanggan_lain, umum.supplier, umum.proyek], [20, 8, 10, 14]);
  });

  it("the output holds no item name, code, category or customer", () => {
    assert.doesNotMatch(h.semua, RAHASIA);
    assert.doesNotMatch(h.semua, /contoh/i);
    assert.doesNotMatch(h.semua, /uid-/);
  });

  it("changes nothing that existed: items (but for the supplier), units, prices, suppliers, customers, tax, stores", async () => {
    for (const t of Object.keys(TANPA)) {
      const kini = new Set(await isiTabel(k, t, TANPA[t]));
      assert.deepEqual(lama[t].filter((x) => !kini.has(x)), [], t);
      if (["barang", "satuan_jual", "pengaturan_pajak", "toko"].includes(t)) assert.equal(kini.size, lama[t].length, t);
    }
    // the one Tukang price set before is still the only one of its unit
    assert.equal(await n(`SELECT count(*)::int AS n FROM harga h JOIN barang b ON b.id = h.barang_id WHERE b.kode = $1 AND h.tingkat = 'tukang' AND h.harga = 12345`, [kode(40)]), 1);
    assert.equal(await n(`SELECT count(*)::int AS n FROM harga h JOIN barang b ON b.id = h.barang_id WHERE b.kode = $1 AND h.tingkat = 'tukang'`, [kode(40)]), 2);
  });

  it("links every item to the supplier of its category; the owner's own link and pending name stay", async () => {
    const r = await k.query(`SELECT b.kode, b.kategori, s.nama, b.supplier_utama_tertunda AS tunda FROM barang b LEFT JOIN supplier s ON s.id = b.supplier_utama_id`);
    for (const x of r.rows) {
      if (x.kode === kode(42)) assert.equal(x.nama, "Pemasok Khusus Lama");
      else if (x.kode === kode(43)) assert.deepEqual([x.nama, x.tunda], [null, "Pemasok Belum Ada"]);
      else assert.equal(x.nama, SUPPLIER_KATEGORI[KATEGORI.indexOf(x.kategori)], x.kategori);
    }
    assert.equal(await n("SELECT count(*)::int AS n FROM supplier WHERE nama LIKE 'Contoh %' AND pkp"), 7);
    assert.equal(await n("SELECT count(*)::int AS n FROM supplier WHERE nama LIKE 'Contoh %' AND ekspedisi"), 1);
    assert.equal(await n("SELECT count(*)::int AS n FROM supplier WHERE nama LIKE 'Contoh %' AND (pkp <> (npwp IS NOT NULL) OR npwp !~ '^99[0-9]{14}$')"), 0);
  });

  it("every unit with a Standar price above 0 has both tier prices, above 0 and not above Standar", async () => {
    assert.equal(await n(`SELECT count(*)::int AS n FROM satuan_jual s
      JOIN LATERAL (SELECT h.harga FROM harga h WHERE h.satuan_jual_id = s.id AND h.tingkat = 'standar' ORDER BY h.dibuat_pada DESC LIMIT 1) st ON st.harga > 0
      CROSS JOIN (VALUES ('tukang'), ('langganan')) t(tingkat)
      WHERE NOT EXISTS (SELECT 1 FROM harga h WHERE h.satuan_jual_id = s.id AND h.tingkat = t.tingkat AND h.harga > 0 AND h.harga <= st.harga)`), 0);
    assert.equal(await n("SELECT count(*)::int AS n FROM harga h JOIN barang b ON b.id = h.barang_id WHERE b.kode IN ($1, $1 || '-P') AND h.tingkat <> 'standar'", [kode(3)]), 0);
  });

  it("stock: each store's batch equals its layers; the CV has some only for items without a twin, the rest is bought", async () => {
    const r = (await k.query(`SELECT a.toko_id, a.jumlah_baris AS baris, a.total_nilai::text AS nilai, l.n AS lapisan, l.nilai::text AS nilai_lapisan
      FROM batch_saldo_awal a CROSS JOIN LATERAL (SELECT count(*)::int AS n, sum(x.qty_sisa * x.biaya_satuan)::bigint AS nilai FROM lapisan_stok x WHERE x.batch_saldo_awal_id = a.id) l`)).rows;
    assert.equal(r.length, 2);
    for (const x of r) {
      assert.deepEqual([x.baris, x.nilai], [x.lapisan, x.nilai_lapisan]);
      assert.equal(x.baris, x.toko_id === CV ? 41 : 30);
    }
    assert.equal(await n("SELECT count(*)::int AS n FROM lapisan_stok l JOIN barang x ON x.kembaran_id = l.barang_id WHERE l.batch_saldo_awal_id IS NOT NULL"), 0);
    assert.equal(await n(`SELECT count(*)::int AS n FROM lapisan_stok l WHERE l.batch_saldo_awal_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM baris_pembelian p WHERE p.lapisan_stok_id = l.id)`), 0);
    assert.equal(await n("SELECT count(*)::int AS n FROM lapisan_stok WHERE qty_masuk <> trunc(qty_masuk) OR biaya_satuan < 1"), 0);
  });

  it("the change-over: a CV item whose old stock is nearly or quite gone was bought, so its sale has goods and a cost", async () => {
    const r = (await k.query(`SELECT c.kode, coalesce((SELECT sum(l.qty_sisa) FROM lapisan_stok l WHERE l.barang_id = p.id), 0)::int AS lama,
        coalesce((SELECT sum(l.qty_sisa) FROM lapisan_stok l WHERE l.barang_id = c.id), 0)::int AS cv
      FROM barang p JOIN barang c ON c.id = p.kembaran_id WHERE c.kode <> $1 ORDER BY 1`, [kode(3)])).rows;
    assert.ok(r.filter((x) => x.lama <= 3).length >= 3);
    for (const x of r) assert.equal(x.cv > 0, x.lama <= 3, `${x.kode}: ${x.lama} ${x.cv}`);
  });

  it("purchases: one per goods supplier, its own items, none held back by old stock, totals by the tax rules, all owed", async () => {
    assert.equal(await n(`SELECT count(*)::int AS n FROM baris_pembelian bp JOIN barang x ON x.kembaran_id = bp.barang_id
      JOIN lapisan_stok l ON l.barang_id = x.id AND l.qty_sisa > 3`), 0);
    assert.equal(await n(`SELECT count(*)::int AS n FROM baris_pembelian bp JOIN pembelian p ON p.id = bp.pembelian_id JOIN barang b ON b.id = bp.barang_id
      WHERE b.supplier_utama_id <> p.supplier_id OR NOT b.aktif OR b.toko_id <> p.toko_id OR bp.qty_dasar NOT BETWEEN 20 AND 100`), 0);
    const r = (await k.query(`SELECT p.nomor_nota, s.nama, s.pkp, s.harga_termasuk_ppn AS termasuk, s.tempo_hari, p.cara_bayar, p.total::int, p.ppn::int, p.harga_jual::int,
        p.tanggal_nota = tanggal_wib(now()) AS hari_ini, _sisa_utang(p.id, NULL)::int AS sisa,
        (SELECT count(*)::int FROM baris_pembelian b WHERE b.pembelian_id = p.id) AS baris,
        (SELECT sum(b.qty * b.harga_satuan)::int FROM baris_pembelian b WHERE b.pembelian_id = p.id) AS jumlah
      FROM pembelian p JOIN supplier s ON s.id = p.supplier_id ORDER BY 1`)).rows;
    assert.deepEqual(r.map((x) => x.nomor_nota), Array.from({ length: 8 }, (_, i) => `CONTOH-PB-0${i + 1}`));
    for (const x of r) {
      assert.ok(x.hari_ini && x.baris >= 1 && x.baris <= 12, x.nama);
      // 11 % effective (12 % x 11/12), rounded per line: within one rupiah a line
      const dasar = x.termasuk ? x.jumlah / 1.11 : x.jumlah;
      assert.ok(Math.abs(x.ppn - (x.pkp ? dasar * 0.11 : 0)) <= x.baris, `${x.nama}: ${x.ppn}`);
      assert.equal(x.total, x.termasuk || !x.pkp ? x.jumlah : x.jumlah + x.ppn, x.nama);
      assert.deepEqual([x.cara_bayar, x.sisa], ["tempo", x.total], x.nama);
    }
    assert.equal(r.find((x) => x.nama === "Contoh PT Laminasi Nusantara").baris, 12); // the fifth supplier takes up to 12
    assert.equal(await n("SELECT count(*)::int AS n FROM mutasi_uang"), 0); // no money moved: no balance starts below zero
  });

  it("customers: identities, tiers, tempo in the CV only, projects", async () => {
    const c = (await k.query(`SELECT p.*, sc.tingkat_harga AS t_cv, sd.tingkat_harga AS t_dua, sc.tempo_boleh AS tempo_cv, sd.tempo_boleh AS tempo_dua,
        sc.limit_tempo::int AS batas, sc.lama_tempo_hari AS hari FROM pelanggan p
      JOIN syarat_pelanggan_toko sc ON sc.pelanggan_id = p.id AND sc.toko_id = $1 JOIN syarat_pelanggan_toko sd ON sd.pelanggan_id = p.id AND sd.toko_id = $2`, [CV, TOKO2])).rows;
    assert.equal(c.length, 28);
    assert.ok(c.every((p) => p.nama.startsWith("Contoh ") && /^(CTK-0[0-2][0-9]|CPL-00[1-8])$/.test(p.kode) && /^0000000000[0-9]{2}$/.test(p.telepon)
      && (p.nomor_identitas === null || /^99[0-9]{14}$/.test(p.nomor_identitas)) && !p.tempo_dua && p.t_cv === p.t_dua));
    const tk = c.filter((p) => p.jenis === "tukang");
    const nik = tk.filter((p) => p.jenis_identitas === "nik" && p.orang_badan === "orang_pribadi");
    assert.deepEqual([nik.length, nik.filter((p) => p.t_cv === "tukang").length, tk.filter((p) => p.terima_komisi).length,
      tk.filter((p) => p.jenis_identitas === null).length, tk.filter((p) => p.orang_badan === "badan").length], [16, 15, 8, 3, 1]);
    const tempo = c.filter((p) => p.tempo_cv);
    assert.deepEqual([tempo.filter((p) => p.jenis === "tukang").length, tempo.length], [3, 5]);
    assert.ok(tempo.every((p) => p.batas >= 5_000_000 && p.batas <= 10_000_000 && p.hari >= 14 && p.hari <= 30));
    assert.equal(c.filter((p) => p.jenis_nota_biasa === "faktur_pajak").length, 1);
    assert.equal(new Set(c.map((p) => p.telepon)).size, 28);
    assert.deepEqual((await k.query("SELECT count(*)::int AS n, count(DISTINCT tukang_id)::int AS t, count(*) FILTER (WHERE NOT aktif)::int AS mati FROM proyek")).rows[0], { n: 14, t: 10, mati: 1 });
  });

  it("a second run adds nothing: zero counts, and not one row of any table differs", async () => {
    const awal = await sidik(k);
    const lagi = alat(db, "--isi");
    assert.equal(lagi.status, 0, lagi.semua);
    assert.deepEqual([...new Set(Object.values(lagi.json.ditambah))], [0]);
    assert.deepEqual(await sidik(k), awal);
    assert.deepEqual(alat(db, "--lihat").json, { toko: h.json.toko, umum: h.json.umum });
  });

  it("a sample supplier the owner renamed is found again: not added twice, and a new item goes to the renamed one", async () => {
    const s = (await k.query("SELECT id FROM supplier WHERE nama = 'Contoh PT Serba Bangunan'")).rows[0].id;
    const nama = async (x) => aksiOk(k, "simpan_supplier", CV, { versi: 1, supplier: { id: s, nama: x } });
    await nama("Contoh Toko Ganti Nama");
    await aksiOk(k, "impor_barang", CV, { versi: 1, batch_impor: "uji", barang: [{ baris: 1, a: "RHS-900", b: "Barang Rahasia 900", d: "Lain Rahasia", e: "CV", f: "pcs" }],
      satuan_harga: [{ baris: 1, a: "RHS-900", b: "pcs", c: 1, d: 5_000 }] });
    const h2 = alat(db, "--isi");
    assert.equal(h2.status, 0, h2.semua);
    assert.deepEqual([h2.json.ditambah.supplier, h2.json.ditambah.barang_ditautkan, h2.json.ditambah.harga_tukang, h2.json.ditambah.pembelian], [0, 1, 1, 0]);
    assert.equal(await n("SELECT count(*)::int AS n FROM barang WHERE kode = 'RHS-900' AND supplier_utama_id = $1", [s]), 1);
    await nama("Contoh PT Serba Bangunan");
  });

  it("a connection cut in the middle: a plain message, no stack trace, nothing left", async () => {
    const { db: d2, k: k2 } = await siapkan("isi4");
    try {
      const awal = await sidik(k2);
      const toko = await bukaKlien(d2.url);
      await toko.query("BEGIN");
      await toko.query("SELECT _kunci_toko(id) FROM toko"); // the tool waits for a store lock
      const pemutus = await bukaKlien(d2.url); // its own connection: pg_stat_activity stays the same inside a transaction
      const jalan = jalankanAlatAsync("tools/isi-latihan.mjs", ["--url", d2.url, "--lingkungan", "lokal", "--peran", PEMILIK_UJI, "--isi"]);
      let putus = 0;
      for (let i = 0; i < 100 && putus === 0; i++) {
        await new Promise((ok) => setTimeout(ok, 50));
        putus = (await pemutus.query(`SELECT count(pg_terminate_backend(pid))::int AS n FROM pg_stat_activity
          WHERE datname = current_database() AND pid <> pg_backend_pid() AND wait_event_type = 'Lock'`)).rows[0].n;
      }
      const h2 = await jalan;
      await toko.query("ROLLBACK");
      await toko.end();
      await pemutus.end();
      assert.equal(putus, 1);
      assert.equal(h2.status, 1);
      assert.doesNotMatch(h2.semua, /Unhandled|\n\s+at /);
      assert.deepEqual(await sidik(k2), awal);
    } finally {
      await k2.end();
      await d2.hapus();
    }
  });

  it("the tool refuses production before connecting, and neither or both of --lihat and --isi", () => {
    const p = jalankanAlat("tools/isi-latihan.mjs", ["--cloud", "--lingkungan", "produksi", "--isi"]);
    assert.equal(p.status, 1);
    assert.match(p.galat, /practice copy only/);
    for (const o of [[], ["--lihat", "--isi"]]) assert.match(alat(db, ...o).galat, /give --lihat or --isi/);
  });

  it("a kasir sells for a tukang's project at Standar and pays his commission from the drawer", async () => {
    await aksiOk(k, "simpan_pengguna", CV, { versi: 1, uid: KASIR, nama: "Kasir Uji" });
    await aksiOk(k, "ubah_keanggotaan", CV, { versi: 1, pengguna_uid: KASIR, peran: "kasir" });
    await aksiOk(k, "buka_sesi_kas", CV, { versi: 1, modal_awal: 300_000 }, KASIR);
    const b = (await k.query(`SELECT bp.barang_id, bp.satuan_jual_id, (SELECT h.harga::int FROM harga h WHERE h.satuan_jual_id = bp.satuan_jual_id AND h.tingkat = 'standar') AS standar,
        (SELECT h.harga::int FROM harga h WHERE h.satuan_jual_id = bp.satuan_jual_id AND h.tingkat = 'tukang') AS tukang
      FROM baris_pembelian bp ORDER BY 3 DESC, 1 LIMIT 1`)).rows[0];
    const jual = async (kodeTukang) => {
      const t = (await k.query("SELECT r.id AS proyek, p.id AS tukang FROM proyek r JOIN pelanggan p ON p.id = r.tukang_id WHERE p.kode = $1 AND r.aktif ORDER BY r.nama LIMIT 1", [kodeTukang])).rows[0];
      // 3 at Standar; the commission is the difference with his tier, without its PPN (the CV is PKP)
      const selisih = 3 * (b.standar - b.tukang);
      const komisi = Math.round(selisih / 1.11);
      const total = 3 * b.standar;
      const nota = await aksiOk(k, "simpan_nota", CV, { versi: 1, jenis_nota: "eceran", pelanggan_id: null, tingkat_harga: null, persetujuan_tingkat_id: null,
        baris: [{ barang_id: b.barang_id, satuan_jual_id: b.satuan_jual_id, qty: "3", harga_manual: null }], diskon_nota: null, ongkir: 0,
        persetujuan_ongkir_id: null, pembayaran: [{ metode: "tunai", jumlah: total, uang_diterima: null, referensi: null }], persetujuan_tempo_id: null,
        komisi: { penerima_id: t.tukang, jumlah: komisi }, proyek_id: t.proyek, total_tampil: total, minta_cetak: false, salinan: null, perangkat: null, catatan: null }, KASIR);
      assert.ok(komisi > 0);
      const pph = Math.round(komisi * 0.025);
      return aksi(k, "bayar_komisi", CV, { versi: 1, penerima_id: t.tukang, bruto: komisi, tempat: "laci", nota_id: nota.nota.id, catatan: null, neto_tampil: komisi - pph }, KASIR);
    };
    const bayar = await jual("CTK-001");
    assert.equal(bayar.ok, true, JSON.stringify(bayar));
    assert.equal(bayar.data.saldo, 0);
    // CTK-016 has no identity number yet: the till asks for his NIK
    assert.equal((await jual("CTK-016")).kode, "KOMISI_PERLU_IDENTITAS");
  });
});

describe("a refusal in the middle", () => {
  it("leaves nothing behind and its error names no item; the run can be repeated, beside a customer who has one of the codes", async () => {
    const { db, k } = await siapkan("isi2");
    try {
      await aksiOk(k, "simpan_pelanggan", CV, { versi: 1, pelanggan: { id: null, kode: "CTK-005", nama: "Pelanggan Uji Lama", jenis: "langganan", orang_badan: "orang_pribadi" } });
      const awal = await sidik(k);
      // refused inside an action (the envelope answers with a code), then an error the envelope raises again (40xxx)
      for (const [state, pesan] of [["P0001", /^isi-latihan: simpan_pembelian: [A-Z_]+$/], ["40001", /^isi-latihan: database error 40001$/]]) {
        await k.query(`CREATE OR REPLACE FUNCTION uji_gagal() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
          RAISE EXCEPTION 'Barang Rahasia %', NEW.kode_barang USING ERRCODE = '${state}', DETAIL = NEW.nama_barang; END $$`);
        await k.query("CREATE OR REPLACE TRIGGER uji_gagal BEFORE INSERT ON baris_pembelian FOR EACH ROW EXECUTE FUNCTION uji_gagal()");
        const h = alat(db, "--isi");
        assert.equal(h.status, 1);
        assert.match(h.galat.trim(), pesan);
        assert.doesNotMatch(h.semua, RAHASIA);
        assert.deepEqual(await sidik(k), awal);
      }
      await k.query("DROP TRIGGER uji_gagal ON baris_pembelian");
      const d = await isi(k, { uid: UID, toko: TOKO });
      // that customer is left alone: no terms, and no project (the one of tukang 5 is not added)
      assert.deepEqual([d.tukang, d.pelanggan_lain, d.syarat, d.proyek], [19, 8, 54, 13]);
      assert.equal((await k.query("SELECT nama FROM pelanggan WHERE kode = 'CTK-005'")).rows[0].nama, "Pelanggan Uji Lama");
      assert.equal((await k.query("SELECT count(*)::int AS n FROM syarat_pelanggan_toko s JOIN pelanggan p ON p.id = s.pelanggan_id WHERE p.kode = 'CTK-005'")).rows[0].n, 0);
    } finally {
      await k.end();
      await db.hapus();
    }
  });

  it("a database without a single owner is refused", async () => {
    const db = await dbBaru("isi3");
    const k = await bukaKlien(db.url);
    try {
      await k.query(`SET ROLE ${PEMILIK_UJI}`);
      await terapkanSql(k, { lingkungan: "lokal", cetak: () => {} });
      assert.match(alat(db, "--isi").galat, /no single owner/);
    } finally {
      await k.end();
      await db.hapus();
    }
  });
});
