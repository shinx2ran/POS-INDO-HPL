// Extra sample data for the practice ("latihan") copy, added beside the item file that is already there: suppliers,
// tukang, other customers, projects, missing prices, opening stock and a few purchases.
// Everything here is INVENTED: names start with "Contoh ", codes are CTK-/CPL-, purchase numbers CONTOH-PB-, tax and
// identity numbers start with 99 (no province has that code), phones with 0000. Nothing real may ever be added to this file.
//
// Every write is an action sent through jalankan_aksi_pipa (jalur T), as the owner; no table is written directly.
// The whole load runs in one transaction: a refusal rolls everything back. No stored value is overwritten or removed: an
// empty supplier and a missing tier price of an item are filled in. A second run adds only what is missing by then. The items of the practice copy are real and the logs are public: an error of this file
// carries an action name and a code only, never the rincian of a refusal or the text of a database error.
import crypto from "node:crypto";

const NOMOR_PB = "CONTOH-PB-";
/** At most this many lines on one sample purchase. */
const BARIS_PB = 40;
const dua = (n) => String(n).padStart(2, "0");
const telepon = (n) => `0000000000${dua(n)}`; // no subscriber number starts like this
const nomor16 = (n) => `99${String(n).padStart(14, "0")}`;
const alamatContoh = (n) => `Jl. Contoh Raya No. ${n}, Kota Contoh`;

/**
 * Suppliers: [name, category words, PKP, prices include PPN, tempo days]. The first supplier whose words match an item's
 * category (whole words, without case) gets the item; the one with null takes every category that matches none; the
 * expedition (no goods, words undefined) takes none. The narrow kinds stand first ("Edging PVC" is edging, "Lem HPL" is lem).
 */
const SUPPLIER = [
  ["Contoh CV Edging Lestari", /\b(edging|lis|list|lists|moulding)\b/i, true, true, 14],
  ["Contoh PT Perekat Utama", /\b(lem|sealant|sealent|silikon|silicone|dempul)\b/i, true, false, 21],
  ["Contoh Toko Cat Warna Indah", /\b(cat|thinner|tiner|pernis|vernis|kuas)\b/i, false, false, 14],
  ["Contoh Toko Sekrup Makmur", /\b(sekrup|skrup|paku|baut|engsel|rel|handle|handel|tarikan|kunci|gembok|roda|hardware|aksesoris|aksesori)\b/i, false, false, 0],
  ["Contoh PT Laminasi Nusantara", /\b(hpl|laminasi|laminate)\b/i, true, true, 30],
  ["Contoh PT Panel Nusantara", /\b(plywood|triplek|tripleks|triplex|multiplek|multipleks|multiplex|blockboard|bloc?k ?board|mdf|partikel|particle|particleboard|phenol|kayu)\b/i, true, false, 45],
  ["Contoh CV Plafon Sejahtera", /^(?!.*\bpipa\b).*\b(pvc|upvc|plafon|plafond|wallpanel|panel|board)\b/i, true, true, 30],
  ["Contoh PT Serba Bangunan", null, true, false, 30],
  ["Contoh Ekspedisi Lancar", undefined, true, false, 14],
];
/** The place in SUPPLIER of the supplier for a category. */
export function supplierUntuk(kategori) {
  const i = SUPPLIER.findIndex(([, kata]) => kata?.test(kategori));
  return i >= 0 ? i : SUPPLIER.findIndex(([, kata]) => kata === null);
}

/** Tukang CTK-001..020: [name, trade]. What each one has besides is set by its number, in `pelangganContoh`. */
const TUKANG = [
  ["Andi", "kayu"], ["Budiman", "plafon"], ["Cahyo", "interior"], ["Darman", "cat"], ["Eko", "kayu"],
  ["Fajar", "interior"], ["Gunadi", "plafon"], ["Hasan", "kayu"], ["Iwan", "cat"], ["Joko", "interior"],
  ["Karno", "kayu"], ["Lukman", "plafon"], ["Mulyadi", "interior"], ["Nanang", "kayu"], ["Opik", "cat"],
  ["Parman", "kayu"], ["Rahmat", "plafon"], ["Slamet", "interior"], ["Karya Interior", "interior"], ["Tono", "kayu"],
];
/** Tempo in the CV: customer code -> [limit, days]. Every other customer, and every customer in TOKO2, has tempo off. */
const TEMPO_CV = {
  "CTK-001": [5_000_000, 14], "CTK-004": [7_500_000, 21], "CTK-009": [10_000_000, 30],
  "CPL-007": [10_000_000, 30], "CPL-008": [8_000_000, 14],
};
/** Home owners CPL-001..006 [name, tier]; the two contractors (businesses) are CPL-007 and CPL-008. */
const PEMILIK_RUMAH = [["Ibu Ratna", "langganan"], ["Bapak Surya", "langganan"], ["Ibu Wulan", "standar"],
  ["Bapak Yusuf", "langganan"], ["Ibu Zahra", "standar"], ["Bapak Hadi", "langganan"]];
/** Projects: [tukang number, name, home owner, active]. */
const PROYEK = [
  [1, "Contoh Rumah Bapak Hadi", "Contoh Bapak Hadi", true], [1, "Contoh Dapur Ibu Ratna", "Contoh Ibu Ratna", true],
  [2, "Contoh Plafon Rumah Ibu Wulan", "Contoh Ibu Wulan", true], [2, "Contoh Plafon Ruko Melati", "Contoh Bapak Surya", false],
  [3, "Contoh Interior Rumah Bapak Yusuf", "Contoh Bapak Yusuf", true], [3, "Contoh Kamar Anak Ibu Zahra", "Contoh Ibu Zahra", true],
  [4, "Contoh Cat Rumah Bapak Surya", "Contoh Bapak Surya", true], [5, "Contoh Lemari Ibu Sari", "Contoh Ibu Sari", true],
  [6, "Contoh Kitchen Set Bapak Dodi", "Contoh Bapak Dodi", true], [6, "Contoh Kantor Bapak Rudi", "Contoh Bapak Rudi", true],
  [9, "Contoh Cat Pagar Ibu Nina", "Contoh Ibu Nina", true], [10, "Contoh Interior Kafe Kenanga", "Contoh Bapak Bayu", true],
  [16, "Contoh Rak Toko Ibu Lina", "Contoh Ibu Lina", true], [20, "Contoh Meja Rumah Bapak Agus", "Contoh Bapak Agus", true],
];

/** Every invented customer: {tingkat, ...the fields of simpan_pelanggan}. */
function pelangganContoh() {
  const tukang = TUKANG.map(([nama, keahlian], i) => {
    const no = i + 1;
    const p = { kode: `CTK-0${dua(no)}`, nama: `Contoh Tukang ${nama}`, jenis: "tukang", orang_badan: "orang_pribadi",
      telepon: telepon(10 + no), alamat: alamatContoh(10 + no), catatan_kasir: `Contoh: tukang ${keahlian}`, tingkat: "tukang" };
    // 1-15 have a NIK (1-8 marked as taking commission); 16-18 have none, to practise "Isi NIK"; 19 is a business; 20 has a
    // NIK but the Standar tier, so his commission is 0
    if (no === 19) Object.assign(p, { nama: `Contoh CV ${nama}`, orang_badan: "badan", jenis_identitas: "npwp", nomor_identitas: nomor16(no) });
    else if (no <= 15 || no === 20) Object.assign(p, { jenis_identitas: "nik", nomor_identitas: nomor16(no) });
    if (no <= 8) p.terima_komisi = true;
    if (no === 20) p.tingkat = "standar";
    return p;
  });
  const rumah = PEMILIK_RUMAH.map(([nama, tingkat], i) => ({ kode: `CPL-0${dua(i + 1)}`, nama: `Contoh ${nama}`, jenis: "langganan",
    orang_badan: "orang_pribadi", telepon: telepon(31 + i), alamat: alamatContoh(31 + i), tingkat }));
  const kontraktor = [["PT Bangun Sentosa", "faktur_pajak", "langganan"], ["CV Griya Mandiri", "eceran", "standar"]].map(([nama, nota, tingkat], i) => ({
    kode: `CPL-0${dua(i + 7)}`, nama: `Contoh ${nama}`, jenis: "kontraktor", orang_badan: "badan", jenis_identitas: "npwp",
    nomor_identitas: nomor16(37 + i), telepon: telepon(37 + i), alamat: alamatContoh(37 + i), jenis_nota_biasa: nota, tingkat }));
  return [...tukang, ...rumah, ...kontraktor];
}

/**
 * A tier price: `persen` % of the Standar price, rounded to 500 (half up). Where that gives 0, or not less than Standar (a
 * cheap unit: his commission would always be 0), rounded down to the rupiah instead, at least 1.
 * @param {bigint} standar @param {bigint} persen
 */
export function hargaTingkat(standar, persen) {
  const bulat = ((standar * persen + 25_000n) / 50_000n) * 500n;
  if (bulat > 0n && bulat < standar) return bulat;
  return standar * persen >= 100n ? (standar * persen) / 100n : 1n;
}

/** 80 % of a unit's Standar price per base unit (isi with 3 decimals, in thousandths), whole rupiah half up, at least 1. */
export function biayaDasar(standar, isiMili) {
  const b = (standar * 1600n + isiMili) / (isiMili * 2n);
  return b > 0n ? b : 1n;
}

const SATUAN_KECIL = new Set(["pcs", "pc", "buah", "bh", "biji", "butir", "meter", "mtr", "m", "pak", "pack", "bungkus", "bks", "pasang"]);
/**
 * Old stock of the item in place `i` (0-based, by code), in whole base units. About 1 in 30 has none and 1 in 20 only 2
 * or 3, so the change from the old stock to the CV item can be practised; the others 10 to 60, small goods 100 to 500.
 */
export function stokLama(i, satuanDasar) {
  if (i % 30 === 10) return 0;
  if (i % 20 === 5) return 2 + (Math.floor(i / 20) % 2);
  return SATUAN_KECIL.has(satuanDasar.toLowerCase()) ? 100 + ((i * 7) % 41) * 10 : 10 + ((i * 7) % 51);
}

/** Never less than can be sold: an item sold only in larger units gets whole ones of its smallest (2 or 3, else at least 3). */
export function stokJual(qty, isiMili) {
  const isi = Number((isiMili + 999n) / 1000n);
  if (qty === 0 || isi <= 1) return qty;
  return qty <= 3 ? qty * isi : Math.max(qty, 3 * isi);
}

const mili = (teks) => { const [a, b = ""] = teks.split("."); return BigInt(a + b.padEnd(3, "0")); };
const potong = (daftar, n) => Array.from({ length: Math.ceil(daftar.length / n) }, (_, i) => daftar.slice(i * n, (i + 1) * n));

/**
 * Sends actions through jalur T, in order, in one round trip; throws at the first refusal with its action and code only.
 * @param {{ aksi: string, toko: string, muatan: object }[]} daftar
 * @param {string[]} [ambil] path in the answer's data to return, per action
 */
async function kirim(klien, uid, daftar, ambil = []) {
  if (daftar.length === 0) return [];
  const r = await klien.query(`SELECT d.x ->> 'aksi' AS aksi, h.j ->> 'ok' AS ok, h.j ->> 'kode' AS kode, h.j -> 'data' #>> $3::text[] AS hasil
      FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY d(x, no)
      CROSS JOIN LATERAL jalankan_aksi_pipa(d.x ->> 'aksi', $1, (d.x ->> 'toko')::uuid, gen_random_uuid(), d.x -> 'muatan') h(j)
     ORDER BY d.no`, [uid, JSON.stringify(daftar), ambil]);
  const gagal = r.rows.find((x) => x.ok !== "true");
  if (gagal) throw new Error(`${gagal.aksi}: ${gagal.kode ?? "no answer"}`);
  return r.rows.map((x) => x.hasil);
}

/** Joins k: the item's smallest selling unit in use that has a Standar price above 0; an item without one drops out. */
const SATUAN_TERKECIL = `CROSS JOIN LATERAL (SELECT s.id AS satuan_id, s.isi, h.harga FROM satuan_jual s
    CROSS JOIN LATERAL (SELECT x.harga FROM harga x WHERE x.satuan_jual_id = s.id AND x.tingkat = 'standar' ORDER BY x.dibuat_pada DESC LIMIT 1) h
   WHERE s.barang_id = b.id AND s.aktif AND h.harga > 0 ORDER BY s.isi, s.urutan LIMIT 1) k`;

/** Each sample supplier's name as it is stored now, by its place in SUPPLIER: the owner may have renamed it (found by its phone). */
async function namaSupplier(klien) {
  const ada = (await klien.query("SELECT nama, nama_kunci, telepon FROM supplier")).rows;
  return SUPPLIER.map(([nama], i) => (ada.find((x) => x.nama_kunci === nama.toLowerCase()) ?? ada.find((x) => x.telepon === telepon(41 + i)))?.nama ?? null);
}

async function tambahSupplier(klien, uid, CV) {
  const ada = await namaSupplier(klien);
  const baru = SUPPLIER.map((s, i) => [...s, i + 1]).filter((_, i) => ada[i] === null);
  await kirim(klien, uid, baru.map(([nama, kata, pkp, termasuk, tempo, no]) => ({ aksi: "simpan_supplier", toko: CV,
    muatan: { versi: 1, supplier: { id: null, nama, npwp: pkp ? nomor16(40 + no) : null, pkp, harga_termasuk_ppn: termasuk,
      tempo_hari: tempo, ekspedisi: kata === undefined, telepon: telepon(40 + no), alamat: alamatContoh(40 + no) } } })));
  return baru.length;
}

/**
 * Column A (code) and K (Supplier utama) of the item import: for an existing item every other empty cell keeps what is
 * stored. The import refuses a code that starts with CONTOH (its example row), so such an item is left without a supplier.
 */
async function tautkanBarang(klien, uid) {
  const r = await klien.query(`SELECT toko_id, kode, kategori FROM barang WHERE supplier_utama_id IS NULL AND supplier_utama_tertunda IS NULL
      AND upper(kode) NOT LIKE 'CONTOH%' ORDER BY toko_id, kode_kunci`);
  const nama = await namaSupplier(klien);
  let n = 0;
  for (const toko of new Set(r.rows.map((b) => b.toko_id))) {
    for (const bagian of potong(r.rows.filter((b) => b.toko_id === toko), 200)) {
      const [diubah] = await kirim(klien, uid, [{ aksi: "impor_barang", toko, muatan: { versi: 1, batch_impor: "contoh-isi-latihan",
        barang: bagian.map((b, i) => ({ baris: i + 1, a: b.kode, k: nama[supplierUntuk(b.kategori)] })) } }], ["laporan", "barang_diubah"]);
      n += Number(diubah);
    }
  }
  return n;
}

/** Tukang and Langganan prices where the unit never had one (a price the owner withdrew stays withdrawn). */
async function tambahHarga(klien, uid) {
  const r = await klien.query(`SELECT s.id, s.toko_id, h.harga::text AS standar, t.tingkat
      FROM satuan_jual s
      CROSS JOIN LATERAL (SELECT x.harga FROM harga x WHERE x.satuan_jual_id = s.id AND x.tingkat = 'standar' ORDER BY x.dibuat_pada DESC LIMIT 1) h
      CROSS JOIN (VALUES ('tukang'), ('langganan')) t(tingkat)
     WHERE h.harga > 0 AND NOT EXISTS (SELECT 1 FROM harga x WHERE x.satuan_jual_id = s.id AND x.tingkat = t.tingkat)
     ORDER BY s.toko_id, s.id, t.tingkat`);
  for (const toko of new Set(r.rows.map((x) => x.toko_id))) {
    for (const bagian of potong(r.rows.filter((x) => x.toko_id === toko), 500)) {
      await kirim(klien, uid, [{ aksi: "ubah_harga", toko, muatan: { versi: 1, harga: bagian.map((x) => ({ satuan_jual_id: x.id,
        tingkat: x.tingkat, harga: Number(hargaTingkat(BigInt(x.standar), x.tingkat === "tukang" ? 96n : 98n)) })) } }]);
    }
  }
  const jumlah = (tingkat) => r.rows.filter((x) => x.tingkat === tingkat).length;
  return { harga_tukang: jumlah("tukang"), harga_langganan: jumlah("langganan") };
}

/**
 * Opening stock for a store without a stock batch. TOKO2: old stock for all its items. The CV: only for its items without
 * a twin in TOKO2, so that every item can be sold with a known cost while practising. (The real start differs: there the
 * CV's goods come in through purchases, as in contoh-latihan.mjs.)
 */
async function muatStok(klien, uid, { CV, TOKO2 }, hariIni) {
  const sudah = new Set((await klien.query("SELECT DISTINCT toko_id FROM batch_saldo_awal WHERE jenis = 'stok'")).rows.map((r) => r.toko_id));
  const muat = async (toko, nama, isi) => {
    const baris = isi.map((x, i) => ({ no: i + 1, kode_barang: x.kode, qty: String(x.qty), biaya_satuan: Number(x.biaya) }));
    const nilai = isi.reduce((a, x) => a + BigInt(x.qty) * x.biaya, 0n);
    await kirim(klien, uid, [{ aksi: "muat_saldo_awal", toko, muatan: { versi: 1, jenis: "stok", nomor_batch: "CONTOH-ISI",
      berkas_sha256: crypto.createHash("sha256").update(`isi-latihan:${nama}`).digest("hex"), tanggal: hariIni,
      jumlah_baris: baris.length, total_nilai: Number(nilai), baris } }]);
  };
  const hasil = { batch_stok: 0, barang_berstok: 0 };
  for (const [nama, toko] of [["CV", CV], ["TOKO2", TOKO2]]) {
    if (sudah.has(toko)) continue;
    const r = await klien.query(`SELECT b.kode, b.satuan_dasar, k.isi::text AS isi, k.harga::text AS standar FROM barang b ${SATUAN_TERKECIL}
      WHERE b.toko_id = $1 AND b.aktif AND NOT EXISTS (SELECT 1 FROM barang x WHERE x.kembaran_id = b.id) ORDER BY b.kode_kunci`, [toko]);
    const isi = r.rows.map((x, i) => ({ kode: x.kode, qty: stokJual(stokLama(i, x.satuan_dasar), mili(x.isi)), biaya: biayaDasar(BigInt(x.standar), mili(x.isi)) }))
      .filter((x) => x.qty > 0);
    await muat(toko, nama, isi);
    hasil.batch_stok++;
    hasil.barang_berstok += isi.length;
  }
  return hasil;
}

/**
 * One purchase in the CV per goods supplier above, dated today, on tempo (so there is a debt to pay while practising): the
 * CV twins of its items whose old stock is nearly or quite gone (at most 3 of the smallest unit), so the change-over from
 * old stock to the CV item has goods and a cost, filled up to 8 to 12 lines with other items of the CV. 20 to 100 base
 * units each at 80 % of the Standar price. The total is computed by the database's own hitung_pembelian on the CV's tax
 * row in force, as simpan_pembelian does.
 */
async function tambahPembelian(klien, uid, CV, hariIni) {
  const hasil = { pembelian: 0, baris_pembelian: 0 };
  if ((await klien.query("SELECT 1 FROM pembelian WHERE toko_id = $1 AND nomor_nota LIKE $2 LIMIT 1", [CV, `${NOMOR_PB}%`])).rowCount > 0) return hasil;
  const nama = await namaSupplier(klien);
  const calon = (await klien.query(`SELECT * FROM (
      SELECT p.nama, p.id AS supplier_id, p.pkp, p.harga_termasuk_ppn, b.id AS barang_id, k.satuan_id, k.isi::text AS isi,
             k.harga::text AS standar, w.kembaran, row_number() OVER (PARTITION BY p.id ORDER BY w.kembaran DESC, md5(b.id::text))::int AS urut
        FROM barang b JOIN supplier p ON p.id = b.supplier_utama_id ${SATUAN_TERKECIL}
        CROSS JOIN LATERAL (SELECT count(*) > 0 AS kembaran, coalesce(sum((SELECT sum(l.qty_sisa) FROM lapisan_stok l WHERE l.barang_id = x.id)), 0) AS sisa
          FROM barang x WHERE x.kembaran_id = b.id) w
       WHERE b.toko_id = $1 AND b.aktif AND p.aktif AND p.pkp IS NOT NULL AND p.nama = ANY ($2) AND k.isi = trunc(k.isi) AND k.isi BETWEEN 1 AND 100
         AND w.sisa <= 3 * k.isi) q
     WHERE kembaran OR urut <= 12 ORDER BY nama, urut`, [CV, nama.filter((x) => x !== null)])).rows;
  const daftar = SUPPLIER.flatMap((_, i) => {
    const barang = calon.filter((x) => x.nama === nama[i]).filter((x, n) => n < 8 + (i % 5) || (x.kembaran && n < BARIS_PB));
    if (barang.length === 0) return [];
    const baris = barang.map((x, n) => {
      const isi = Number(mili(x.isi) / 1000n);
      // 20 to 100 base units in whole selling units
      const qty = Math.min(Math.floor(100 / isi), Math.max(Math.ceil(20 / isi), Math.round((20 + ((i + n) % 9) * 10) / isi)));
      return { barang_id: x.barang_id, satuan_jual_id: x.satuan_id, qty: String(qty), isi: x.isi, harga_satuan: Number(biayaDasar(BigInt(x.standar), 1000n)) };
    });
    return [{ nomor: `${NOMOR_PB}${dua(i + 1)}`, supplier: barang[0], termasuk: barang[0].harga_termasuk_ppn === true, baris }];
  });
  if (daftar.length === 0) return hasil;
  const total = (await klien.query(`SELECT (hitung_pembelian(jsonb_build_object('pajak', to_jsonb(p)) || d.x) ->> 'total')::text AS total
      FROM _pengaturan_pajak_berlaku($1, $2::date) p, jsonb_array_elements($3::jsonb) WITH ORDINALITY d(x, no) WHERE p.id IS NOT NULL ORDER BY d.no`,
    [CV, hariIni, JSON.stringify(daftar.map((d) => ({ supplier_pkp: d.supplier.pkp, harga_termasuk_ppn: d.termasuk, baris: d.baris })))])).rows;
  if (total.length !== daftar.length) throw new Error("simpan_pembelian: PENGATURAN_PAJAK_TIDAK_ADA");
  await kirim(klien, uid, daftar.map((d, i) => ({ aksi: "simpan_pembelian", toko: CV, muatan: { versi: 1, supplier_id: d.supplier.supplier_id,
    nomor_nota: d.nomor, tanggal_nota: hariIni, tanggal_terima: hariIni, cara_bayar: "tempo", jatuh_tempo: null, harga_termasuk_ppn: d.termasuk,
    total_tampil: Number(total[i].total), catatan: "Contoh latihan", baris: d.baris.map(({ isi, ...b }) => b) } })));
  return { pembelian: daftar.length, baris_pembelian: daftar.reduce((a, d) => a + d.baris.length, 0) };
}

/** Customers, their terms in both stores and the projects. Terms and projects only for the customers added in this run. */
async function tambahPelanggan(klien, uid, { CV, TOKO2 }) {
  const ada = new Set((await klien.query("SELECT kode_kunci FROM pelanggan")).rows.map((r) => r.kode_kunci));
  const baru = pelangganContoh().filter((p) => !ada.has(p.kode.toLowerCase()));
  const id = await kirim(klien, uid, baru.map(({ tingkat, ...p }) => ({ aksi: "simpan_pelanggan", toko: CV,
    muatan: { versi: 1, pelanggan: { id: null, ...p } } })), ["pelanggan", "id"]);
  const idDari = new Map(baru.map((p, i) => [p.kode, id[i]]));
  const syarat = baru.flatMap((p) => [CV, TOKO2].map((toko) => {
    const [limit, hari] = (toko === CV && TEMPO_CV[p.kode]) || [null, null];
    return { aksi: "simpan_syarat_pelanggan", toko, muatan: { versi: 1, pelanggan_id: idDari.get(p.kode), tingkat_harga: p.tingkat,
      tempo_boleh: limit !== null, limit_tempo: limit, lama_tempo_hari: hari } };
  }));
  await kirim(klien, uid, syarat);
  const proyek = PROYEK.map((p, i) => [idDari.get(`CTK-0${dua(p[0])}`), ...p.slice(1), i + 1]).filter(([tukang]) => tukang !== undefined);
  await kirim(klien, uid, proyek.map(([tukang, nama, pemilik, aktif, no]) => ({ aksi: "simpan_proyek", toko: CV, muatan: { versi: 1,
    proyek: { id: null, nama, tukang_id: tukang, pemilik_rumah: pemilik, alamat: alamatContoh(50 + no), aktif } } })));
  const tukang = baru.filter((p) => p.jenis === "tukang").length;
  return { tukang, pelanggan_lain: baru.length - tukang, syarat: syarat.length, proyek: proyek.length };
}

/**
 * Adds what is missing of the sample data, all in one transaction, and returns how many rows of each kind were added
 * (counts only). A second run returns zeros.
 * @param {import("pg").Client} klien a connected client in the owner role
 * @param {{ uid: string, toko: { CV: string, TOKO2: string } }} o the owner's uid and the two store ids
 * @returns {Promise<Record<string, number>>}
 */
export async function isi(klien, { uid, toko }) {
  await klien.query("BEGIN ISOLATION LEVEL READ COMMITTED");
  try {
    await klien.query("SET LOCAL lock_timeout = '30s'");
    // the store locks of the actions, first of all and in their order: nothing changes between a read here and its write
    await klien.query("SELECT _kunci_toko(t.id) FROM (SELECT id FROM toko WHERE aktif ORDER BY id) t");
    const hariIni = (await klien.query("SELECT tanggal_wib(now())::text AS t")).rows[0].t;
    const hasil = {
      supplier: await tambahSupplier(klien, uid, toko.CV),
      barang_ditautkan: await tautkanBarang(klien, uid),
      ...await tambahHarga(klien, uid),
      ...await muatStok(klien, uid, toko, hariIni),
      ...await tambahPembelian(klien, uid, toko.CV, hariIni),
      ...await tambahPelanggan(klien, uid, toko),
    };
    await klien.query("COMMIT");
    return hasil;
  } catch (e) {
    await klien.query("ROLLBACK").catch(() => {});
    // a database error's text and detail can hold row content: only its SQLSTATE goes on
    if (e?.severity) throw new Error(`database error ${e.code}`);
    throw e;
  }
}
