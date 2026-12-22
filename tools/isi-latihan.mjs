#!/usr/bin/env node
// Extra INVENTED data for the PRACTICE copy: suppliers, tukang, home owners and projects, added beside whatever the
// owner already has there (their own item file, their own trial notas). Practice and local only; production is refused.
//
//   node tools/isi-latihan.mjs --cloud --lingkungan latihan --lihat    counts only, writes nothing
//   node tools/isi-latihan.mjs --cloud --lingkungan latihan --isi      adds what is missing (lib/isi-latihan-data.mjs), then the counts
//   node tools/isi-latihan.mjs --url <pg url> --lingkungan lokal --lihat|--isi          (tests)
//
// The repository and its Actions logs are public: this tool prints COUNTS only, never a name, a code or a price.
import { parseArgs } from "node:util";
import { isi } from "./lib/isi-latihan-data.mjs";
import { adalahSkripUtama } from "./lib/koneksi.mjs";
import { bukaSesuaiLingkungan, periksaPilihan } from "./lib/lingkungan.mjs";

/** Counts of the practice copy, per store where it matters. Reads only. */
export async function lihat(klien) {
  const toko = (await klien.query(`SELECT t.kode,
      (SELECT count(*) FROM barang b WHERE b.toko_id = t.id)::int AS barang,
      (SELECT count(*) FROM barang b WHERE b.toko_id = t.id AND b.kembaran_id IS NOT NULL)::int AS barang_berkembaran,
      (SELECT count(*) FROM barang b WHERE b.toko_id = t.id AND b.supplier_utama_id IS NOT NULL)::int AS barang_bersupplier,
      (SELECT count(DISTINCT b.kategori) FROM barang b WHERE b.toko_id = t.id)::int AS kategori,
      (SELECT count(DISTINCT s.barang_id) FROM satuan_jual s JOIN barang b ON b.id = s.barang_id JOIN harga h ON h.satuan_jual_id = s.id
        WHERE b.toko_id = t.id AND h.tingkat = 'tukang')::int AS barang_berharga_tukang,
      (SELECT count(DISTINCT l.barang_id) FROM lapisan_stok l WHERE l.toko_id = t.id AND l.qty_sisa > 0)::int AS barang_berstok,
      (SELECT count(*) FROM batch_saldo_awal a WHERE a.toko_id = t.id AND a.jenis = 'stok')::int AS batch_stok,
      (SELECT count(*) FROM nota n WHERE n.toko_id = t.id)::int AS nota,
      (SELECT count(*) FROM nota n WHERE n.toko_id = t.id AND n.komisi_jumlah > 0)::int AS nota_berkomisi,
      (SELECT count(*) FROM pembelian p WHERE p.toko_id = t.id)::int AS pembelian,
      (SELECT count(*) FROM sesi_kas s WHERE s.toko_id = t.id)::int AS sesi_kas,
      (SELECT count(*) FROM pengaturan_pajak p WHERE p.toko_id = t.id)::int AS baris_pajak
    FROM toko t ORDER BY t.kode`)).rows;
  const umum = (await klien.query(`SELECT
      (SELECT count(*) FROM pelanggan WHERE jenis = 'tukang')::int AS tukang,
      (SELECT count(*) FROM pelanggan WHERE jenis <> 'tukang' AND jenis <> 'umum')::int AS pelanggan_lain,
      (SELECT count(*) FROM supplier)::int AS supplier,
      (SELECT count(*) FROM proyek)::int AS proyek,
      (SELECT count(*) FROM keanggotaan_toko WHERE aktif AND peran = 'pemilik')::int AS anggota_pemilik,
      (SELECT count(*) FROM keanggotaan_toko WHERE aktif AND peran <> 'pemilik')::int AS anggota_lain`)).rows[0];
  return { toko, umum };
}

/** The owner and the two stores, found as pasang() in pasang-awal.mjs finds them: the single active pemilik, else refused. */
async function pemilikDanToko(klien) {
  const p = await klien.query("SELECT DISTINCT pengguna_uid AS uid FROM keanggotaan_toko WHERE peran = 'pemilik' AND aktif");
  if (p.rows.length !== 1) throw new Error("The practice copy has no single owner. Nothing was changed. Tell the agent.");
  const toko = Object.fromEntries((await klien.query("SELECT id, kode FROM toko ORDER BY kode")).rows.map((r) => [r.kode, r.id]));
  if (!toko.CV || !toko.TOKO2) throw new Error("The practice copy does not have the stores CV and TOKO2. Nothing was changed. Tell the agent.");
  return { uid: p.rows[0].uid, toko };
}

async function utama() {
  const { values: a } = parseArgs({
    options: {
      lihat: { type: "boolean", default: false },
      isi: { type: "boolean", default: false },
      url: { type: "string" }, cloud: { type: "boolean", default: false }, lingkungan: { type: "string" },
      instance: { type: "string" }, pengguna: { type: "string" }, peran: { type: "string" },
    },
    strict: true,
  });
  const { lingkungan } = periksaPilihan(a);
  if (lingkungan === "produksi") throw new Error("isi-latihan is for the practice copy only");
  if (a.lihat === a.isi) throw new Error("give --lihat or --isi");
  const { klien, tutup, label } = await bukaSesuaiLingkungan(a, { wajibLatihan: true });
  klien.on("error", () => {}); // a lost connection: the query that was running is refused and ends below, without a stack trace
  try {
    const ditambah = a.isi ? { ditambah: await isi(klien, await pemilikDanToko(klien)) } : {};
    console.log(`isi-latihan on ${label}: ${JSON.stringify({ ...ditambah, ...await lihat(klien) }, null, 1)}`);
    return 0;
  } finally {
    await tutup();
  }
}

if (adalahSkripUtama(import.meta.url)) {
  utama().then((kode) => process.exit(kode), (err) => {
    console.error(`isi-latihan: ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  });
}
