// Replay of past Toqoo weeks (spec 11.3; decisions 137, 138, 153, 154, 155): Toqoo's own notas of the chosen days are
// saved again through the app's saving routine at their own past times (_jalankan_aksi_pada), and each day's total is
// compared with Toqoo's to the rupiah. The command is tools/uji-coba/putar-ulang.mjs.
//
// Privacy: the exports are the shop's private data. What goes to `cetak` (the terminal, perhaps a public log) holds
// only counts, dates, reasons and codes; names, Toqoo numbers, prices and totals go to the report text only.
//
// Numbers: money is BigInt rupiah, quantities are BigInt thousandths (tools/lib/angka.mjs); instants are milliseconds
// since the epoch (Toqoo's times are WIB, to the second).
//
// [Builder decisions] Where spec 11.3 is silent:
//   * a figure that cannot be read (not whole rupiah, more than 3 decimals) skips the nota ("angka tidak terbaca"), and
//     one No Invoice with two Tgl Transaksi skips it ("Tgl Transaksi tidak sama"); an unreadable figure fails the run;
//   * one item at two prices in one nota: the first price is put in force, the other lines carry it as harga_manual (the
//     app's own way, decision 286), and the nota is listed "harga beda dalam satu nota";
//   * two notas in the same second are put 2 ms apart, so that each can have its own price 1 ms before it;
//   * where a replayed price would become today's price (the item's own price is older than the replayed days), the price
//     in force before the run is put back right after the last replayed instant.
import crypto from "node:crypto";
import { parseQty, parseRupiah, tampilQty, tampilRupiah, teksQty } from "./angka.mjs";
import { LABEL_PENJUALAN, PETA_SATUAN, bacaPenjualan, bacaStokToqoo, normNama, waktuToqoo } from "./penjualan-hitung.mjs";
import { bukaBuku } from "./xlsx.mjs";

export const LEWATI = {
  retur: "retur",
  inv: "/Inv tidak sama",
  tanggal: "Tgl Transaksi tidak sama",
  angka: "angka tidak terbaca",
  nama: "nama tidak cocok",
  ganda: "nama ganda",
  satuan: "satuan tidak cocok",
};
export const DAFTAR = {
  diskon: "diskon tidak konsisten",
  telat: "diinput belakangan",
  faktur: "Faktur Pajak sebagai eceran",
  harga: "harga beda dalam satu nota",
};

/** The store settings of 11.3 "Store": the limits at the maximum simpan_toko takes. */
const ONGKIR_MAKS = 100_000_000;
const ATURAN_TOKO = { stok_minus: "peringatan", batas_diskon_bebas: 9_000_000_000_000, batas_diskon_bebas_persen: 100, batas_ongkir_bebas: ONGKIR_MAKS };
/** impor_barang takes sheet Barang's store label, not the store's code. */
const LABEL_TOKO = { CV: "CV", TOKO2: "Toko kedua" };
const UID_SIAP = "uid-putar-ulang";
const BARANG_PER_IMPOR = 200; // well under the 262,144 bytes of one payload

const teks = (sel) => (sel === null || sel === undefined ? "" : String(sel).trim());
const awalHari = (hari) => Date.parse(`${hari}T00:00:00+07:00`);
const iso = (ms) => new Date(ms).toISOString();
const rp = (n) => (n < 0n ? `-${tampilRupiah(-n)}` : tampilRupiah(n));
const jumlah = (daftar) => daftar.reduce((a, b) => a + b, 0n);
const tambahHitung = (peta, kunci, n = 1) => peta.set(kunci, (peta.get(kunci) ?? 0) + n);

// ------------------------------------------------------------------------------------------- the two files

/** The headings bacaPenjualan finds its sheet by, then the ones only the replay needs. */
const KOLOM_DASAR = ["tgl input", "tgl transaksi", "no invoice", "nama sku", "qty", "kode retur/inv"];
const KOLOM_UANG = { harga: "harga jual", gross: "gross price", diskon: "total diskon/sku", grand: "grand diskon/inv", biaya: "total biaya tambahan/inv", total: "total price/inv", faktur: "faktur pajak" };

/** The first visible sheet (and its heading row) that carries `wajib`: the rule penjualan-hitung.mjs uses. */
function cariLembar(berkas, wajib) {
  const buku = bukaBuku(berkas);
  const sembunyi = new Set(buku.lembarTersembunyi());
  for (const nama of buku.namaLembar().filter((n) => !sembunyi.has(n))) {
    const rows = buku.bacaLembar(nama);
    for (let i = 0; i < Math.min(rows.length, 30); i++) {
      const judul = (rows[i] ?? []).map(normNama);
      if (wajib.every((w) => judul.includes(w))) return { rows, i, judul, date1904: buku.date1904 };
    }
  }
  return null;
}

/** A money cell: a blank one is `kosong` (0 for a discount or a fee, unreadable for a price or a total). */
function uang(sel, kosong) {
  if (teks(sel) === "") return kosong;
  const p = parseRupiah(sel);
  return p.ok ? p.nilai : null;
}

/**
 * Laporan Penjualan as notas, one per No Invoice, in file order. The lines come from bacaPenjualan; the money columns
 * it does not read are taken from the same rows.
 * @param {string} berkas
 * @returns {{ nota: any[], masalah: { kode: string, baris: number, pesan: string, hari?: string }[] }}
 */
export function bacaNotaToqoo(berkas) {
  const { baris, masalah } = bacaPenjualan(berkas);
  const { rows, i: judulKe, judul, date1904 } = /** @type {any} */ (cariLembar(berkas, KOLOM_DASAR));
  const kurang = Object.values(KOLOM_UANG).filter((k) => !judul.includes(k));
  if (kurang.length) throw new Error(`Laporan Penjualan has no column ${kurang.map((k) => `"${k}"`).join(", ")}: is it the full export?`);
  const kol = Object.fromEntries(Object.entries(KOLOM_UANG).map(([k, n]) => [k, judul.indexOf(n)]));
  const kInv = judul.indexOf("no invoice");

  const semua = [...baris];
  // bacaPenjualan leaves out a line without a name; on an invoice it is still a sold line, and matches no item
  const kenal = new Set(baris.map((b) => b.invoice));
  for (let n = judulKe + 1; n < rows.length; n++) {
    const r = rows[n] ?? [];
    const invoice = teks(r[kInv]);
    if (!invoice || teks(r[judul.indexOf("nama sku")]) !== "") continue;
    const trx = waktuToqoo(r[judul.indexOf("tgl transaksi")], date1904);
    if (!trx.ok && !kenal.has(invoice)) continue; // a total row
    const input = waktuToqoo(r[judul.indexOf("tgl input")], date1904);
    semua.push(/** @type {any} */ ({ lembar: LABEL_PENJUALAN, baris: n + 1, trx: trx.ok ? trx : null, input: input.ok && input.us !== null ? input : null,
      invoice, nama: "", kunci: "", qtyMentah: r[judul.indexOf("qty")] ?? null, retur: teks(r[judul.indexOf("kode retur/inv")]) }));
  }
  semua.sort((a, b) => a.baris - b.baris);

  const keluhan = masalah.map((m) => ({ kode: m.kode, baris: m.baris, pesan: m.pesan }));
  const per = new Map();
  for (const b of semua) {
    if (!b.invoice) {
      keluhan.push({ kode: "no_invoice_kosong", baris: b.baris, pesan: "No Invoice kosong", hari: b.trx.hari });
      continue;
    }
    if (!per.has(b.invoice)) per.set(b.invoice, []);
    per.get(b.invoice).push(b);
  }
  const nota = [...per].map(([no, garis]) => {
    const sel = (b, k) => (rows[b.baris - 1] ?? [])[kol[k]] ?? null;
    const hari = [...new Set(garis.filter((b) => b.trx).map((b) => b.trx.hari))];
    const ketik = garis.filter((b) => b.input).reduce((a, b) => (a === null || b.input.us > a.us ? b.input : a), null);
    // an /Inv figure is one figure repeated: equal as an amount, or as written when it is no amount
    const satu = (k, kosong) => {
      const nilai = garis.map((b) => uang(sel(b, k), kosong));
      const tulis = nilai.map((v, n) => (v === null ? `?${teks(sel(garis[n], k))}` : `${v}`));
      return { sama: new Set(tulis).size === 1, nilai: nilai[0], tulis: [...new Set(garis.map((b) => teks(sel(b, k)) || "(kosong)"))] };
    };
    const inv = { grand: satu("grand", 0n), biaya: satu("biaya", 0n), total: satu("total", null) };
    return {
      no, hari: hari[0], hariSemua: hari, urut: garis[0].baris,
      ms: ketik ? Number(ketik.us / 1000n) : awalHari(hari[0]), tglInput: ketik?.tampil ?? "(kosong)", telat: ketik ? ketik.hari !== hari[0] : false,
      retur: garis.find((b) => b.retur)?.retur ?? "",
      faktur: garis.some((b) => !["", "-", "0", "n", "no", "false", "tidak", "tidak ada"].includes(normNama(sel(b, "faktur")))),
      inv, invSama: inv.grand.sama && inv.biaya.sama && inv.total.sama,
      baris: garis.map((b) => {
        const q = parseQty(b.qtyMentah);
        return { baris: b.baris, nama: b.nama, kunci: b.kunci, qtyMentah: teks(b.qtyMentah), qty: q.ok ? q.milli : null,
          harga: uang(sel(b, "harga"), null), hargaMentah: teks(sel(b, "harga")), gross: uang(sel(b, "gross"), null), grossMentah: teks(sel(b, "gross")),
          diskon: uang(sel(b, "diskon"), 0n) };
      }),
    };
  });
  return { nota, masalah: keluhan };
}

/**
 * The products of Laporan Stok Aktual (one per ID/Kode SKU; one per row when that column is missing), for --siapkan:
 * two products that share a name become two items, so their lines are "nama ganda" as they are in Toqoo.
 * @param {string} berkas
 * @returns {{ kunci: string, satuan: Set<string> }[]}
 */
function bacaProdukToqoo(berkas) {
  const { rows, i, judul } = /** @type {any} */ (cariLembar(berkas, ["nama sku", "satuan"]));
  const [kNama, kSatuan, kId] = ["nama sku", "satuan", "id/kode sku"].map((k) => judul.indexOf(k));
  const produk = new Map();
  for (let n = i + 1; n < rows.length; n++) {
    const r = rows[n] ?? [];
    const kunci = normNama(r[kNama]);
    if (!kunci) continue;
    const id = (kId >= 0 && normNama(r[kId])) || `baris ${n + 1}`;
    const p = produk.get(`${id}\n${kunci}`) ?? { kunci, satuan: new Set() };
    if (normNama(r[kSatuan])) p.satuan.add(normNama(r[kSatuan]));
    produk.set(`${id}\n${kunci}`, p);
  }
  return [...produk.values()];
}

// ------------------------------------------------------------------------------------------- the database

/**
 * One action at `ms` as the owner. A refusal is an answer ({ok: false}); an unexpected database error is thrown.
 * @returns {Promise<any>}
 */
async function aksiPada(klien, uid, tokoId, aksi, muatan, ms) {
  const r = await klien.query("SELECT _jalankan_aksi_pada($1::timestamptz, $2, $3, $4::uuid, $5::uuid, $6::jsonb) AS j",
    [iso(ms), aksi, uid, tokoId, crypto.randomUUID(), JSON.stringify({ versi: 1, ...muatan })]);
  const j = r.rows[0].j;
  if (j.ok) return j;
  const g = j.ref_galat ? (await klien.query("SELECT jenis, sqlstate, rincian FROM daftar_galat WHERE id = $1", [j.ref_galat])).rows[0] : null;
  if (g?.jenis === "galat") throw new GalatAksi(aksi, j.kode, g.rincian);
  return j;
}

/** An action that did not go through where it had to. `message` is safe to print; `rincian` may hold names. */
export class GalatAksi extends Error {
  constructor(aksi, kode, rincian) {
    super(`${aksi}: ${kode}`);
    this.rincian = rincian ?? null;
  }
}

async function aksiWajib(klien, uid, tokoId, aksi, muatan, ms) {
  const j = await aksiPada(klien, uid, tokoId, aksi, muatan, ms);
  if (!j.ok) throw new GalatAksi(aksi, j.kode, j.rincian);
  return j;
}

/** What may be printed of an error: a database error's own text can quote a name, so only its SQLSTATE. */
export function pesanAman(err) {
  const e = /** @type {any} */ (err);
  if (e?.severity && e?.code) return `database error ${e.code}`;
  return e instanceof Error ? e.message : String(e);
}
const pesanLengkap = (err) => [pesanAman(err), /** @type {any} */ (err)?.severity ? /** @type {any} */ (err).message : null,
  /** @type {any} */ (err)?.rincian ? JSON.stringify({ .../** @type {any} */ (err).rincian, context: undefined }) : null].filter(Boolean).join(" | ");

/** The one active owner of the database, who must own the store too. */
async function cariPemilik(klien, tokoId) {
  const r = await klien.query(`SELECT k.pengguna_uid AS uid, bool_or(k.toko_id = $1) AS toko FROM keanggotaan_toko k JOIN pengguna p ON p.uid = k.pengguna_uid AND p.aktif
    WHERE k.peran = 'pemilik' AND k.aktif GROUP BY k.pengguna_uid`, [tokoId]);
  if (r.rows.length !== 1) throw new Error(`the database must have exactly one active owner (pemilik), it has ${r.rows.length}. Nothing was written.`);
  if (!r.rows[0].toko) throw new Error("the owner is no owner of the chosen store. Nothing was written.");
  return r.rows[0].uid;
}

const bacaToko = async (klien, kode) => (await klien.query(`SELECT id, kode, aktif, mulai_jual::text AS mulai_jual, modal_awal_default::text AS modal, stok_minus,
  batas_diskon_bebas_persen AS persen, batas_ongkir_bebas::text AS ongkir FROM toko WHERE kode = $1`, [kode])).rows[0] ?? null;
const adaPajak = async (klien, tokoId, hari) => (await klien.query("SELECT (_pengaturan_pajak_berlaku($1, $2::date)).id IS NOT NULL AS ada", [tokoId, hari])).rows[0].ada;

/** What of 11.3 "Store" is not so yet: replaying anyway would leave days half saved. */
async function kurangToko(klien, t, hariPertama) {
  const k = [];
  if (!t.aktif) k.push("the store is switched off");
  if (t.mulai_jual > hariPertama) k.push(`mulai_jual is after ${hariPertama}`);
  if (!(await adaPajak(klien, t.id, hariPertama))) k.push(`no tax row (pengaturan_pajak) is in force on ${hariPertama}`);
  if (t.stok_minus !== "peringatan") k.push("stok_minus is not 'peringatan'");
  if (t.persen !== 100) k.push("batas_diskon_bebas_persen is not 100");
  if (t.ongkir !== String(ONGKIR_MAKS)) k.push(`batas_ongkir_bebas is not ${ONGKIR_MAKS}`);
  // buka_sesi_kas refuses while a drawer of the same or a later day is open
  const s = await klien.query("SELECT tanggal::text AS t FROM sesi_kas WHERE toko_terbuka = $1 AND tanggal >= $2::date", [t.id, hariPertama]);
  if (s.rows.length) k.push(`the drawer session of ${s.rows[0].t} is still open: close it first`);
  return k;
}

/**
 * The store's items by normalised Toqoo name, and each item's active selling units (as saldo-awal.mjs reads them).
 * @typedef {{ nama: Map<string, Set<string>>, satuan: Map<string, Map<string, string>> }} Katalog
 * @returns {Promise<Katalog>}
 */
async function bacaKatalog(klien, tokoId) {
  const nama = new Map();
  const satuan = new Map();
  for (const t of (await klien.query(`SELECT bt.barang_id, bt.nama_toqoo FROM barang_toqoo bt JOIN barang b ON b.id = bt.barang_id
      WHERE b.toko_id = $1 AND bt.nama_toqoo IS NOT NULL`, [tokoId])).rows) {
    const n = normNama(t.nama_toqoo);
    if (!nama.has(n)) nama.set(n, new Set());
    nama.get(n).add(t.barang_id);
  }
  for (const s of (await klien.query(`SELECT s.id, s.barang_id, s.satuan FROM satuan_jual s JOIN barang b ON b.id = s.barang_id WHERE b.toko_id = $1 AND s.aktif`, [tokoId])).rows) {
    if (!satuan.has(s.barang_id)) satuan.set(s.barang_id, new Map());
    satuan.get(s.barang_id).set(normNama(s.satuan), s.id);
  }
  return { nama, satuan };
}

// ------------------------------------------------------------------------------------------- mapping

/**
 * One nota as this app would sell it, or the reason it is left out (11.3 "Mapping" and "Amounts").
 * @param {any} n a nota of bacaNotaToqoo
 * @param {Katalog} katalog
 * @param {Map<string, Set<string>>} stok bacaStokToqoo
 */
export function petakanNota(n, katalog, stok) {
  const lewati = (sebab, rinci = "") => ({ ...n, lewati: sebab, rinci });
  if (n.retur) return lewati(LEWATI.retur, `Kode Retur/Inv ${n.retur}`);
  if (n.hariSemua.length > 1) return lewati(LEWATI.tanggal, n.hariSemua.join(", "));
  if (!n.invSama) return lewati(LEWATI.inv, Object.entries(n.inv).filter(([, v]) => !v.sama).map(([k, v]) => `${KOLOM_UANG[k]}: ${v.tulis.join(" / ")}`).join("; "));
  const baris = [];
  for (const b of n.baris) {
    const cocok = [...(katalog.nama.get(b.kunci) ?? [])];
    if (cocok.length === 0) return lewati(LEWATI.nama, `baris ${b.baris}`);
    if (cocok.length > 1) return lewati(LEWATI.ganda, `baris ${b.baris}: ${cocok.length} barang`);
    // decision 153: the product's Satuan names the unit; only a product without one takes the item's single unit
    const unit = katalog.satuan.get(cocok[0]) ?? new Map();
    const tertulis = [...(stok.get(b.kunci) ?? [])];
    let sj;
    if (tertulis.length === 0 && unit.size === 1) sj = [...unit.values()][0];
    else if (tertulis.length === 1) sj = unit.get(tertulis[0]) ?? unit.get(PETA_SATUAN[tertulis[0]] ?? "");
    if (!sj) return lewati(LEWATI.satuan, `baris ${b.baris}: Satuan Toqoo ${tertulis.join(", ") || "(tidak ada)"}, satuan barang ${[...unit.keys()].join(", ") || "(tidak ada)"}`);
    baris.push({ ...b, barang: cocok[0], satuan: sj });
  }
  const rusak = baris.find((b) => b.qty === null || b.harga === null || b.gross === null);
  if (rusak) return lewati(LEWATI.angka, `baris ${rusak.baris}`);
  if (n.inv.total.nilai === null || n.inv.biaya.nilai === null) return lewati(LEWATI.angka, "Total Price/Inv atau Total Biaya Tambahan/Inv");
  const total = n.inv.total.nilai;
  const ongkir = n.inv.biaya.nilai;
  const diskon = jumlah(baris.map((b) => b.gross)) + ongkir - total; // decision 155: so that the total is Toqoo's
  const kolomDiskon = [...baris.map((b) => b.diskon), n.inv.grand.nilai];
  const daftar = [];
  if (kolomDiskon.includes(null) || jumlah(kolomDiskon) !== diskon) daftar.push(DAFTAR.diskon);
  if (n.telat) daftar.push(DAFTAR.telat);
  if (n.faktur) daftar.push(DAFTAR.faktur);
  /** @type {Map<string, bigint>} the price put in force per selling unit */
  const harga = new Map();
  for (const b of baris) if (!harga.has(b.satuan)) harga.set(b.satuan, b.harga);
  if (baris.some((b) => b.harga !== harga.get(b.satuan))) daftar.push(DAFTAR.harga);
  return { ...n, lewati: null, baris, total, ongkir, diskon, harga, daftar };
}

const muatanNota = (n) => ({
  jenis_nota: "eceran", pelanggan_id: null, tingkat_harga: null, persetujuan_tingkat_id: null,
  baris: n.baris.map((b) => ({ barang_id: b.barang, satuan_jual_id: b.satuan, qty: teksQty(b.qty),
    harga_manual: b.harga === n.harga.get(b.satuan) ? null : { harga: Number(b.harga), persetujuan_id: null } })),
  diskon_nota: n.diskon === 0n ? null : { jumlah: Number(n.diskon), persetujuan_id: null }, ongkir: Number(n.ongkir), persetujuan_ongkir_id: null,
  pembayaran: [{ metode: "tunai", jumlah: Number(n.total), uang_diterima: null, referensi: null }], persetujuan_tempo_id: null, komisi: null,
  total_tampil: Number(n.total), minta_cetak: false, salinan: null, perangkat: "putar-ulang", catatan: null,
});

/**
 * The instants of a day's notas, in replay order: Tgl Input, then the late ones after the last same-day nota (at 23:00
 * when there is none), each at least 2 ms after the one before.
 */
export function jadwalkan(notaHari, hari) {
  const urut = (a, b) => a.ms - b.ms || a.urut - b.urut;
  let t = -Infinity;
  const hasil = notaHari.filter((n) => !n.telat).sort(urut).map((n) => ({ ...n, pada: (t = Math.max(n.ms, t + 2)) }));
  if (!hasil.length) t = awalHari(hari) + 23 * 3_600_000;
  return [...hasil, ...notaHari.filter((n) => n.telat).sort(urut).map((n) => ({ ...n, pada: (t += 2) }))];
}

// ------------------------------------------------------------------------------------------- --siapkan

/** The items --siapkan makes, from the sales of the chosen days and Toqoo's stock report. */
export function rencanaBarang(notaDipilih, semuaNota, produk) {
  const jual = notaDipilih.flatMap((n) => n.baris.map((b) => ({ ...b, ms: n.telat ? awalHari(n.hari) + 86_400_000 : n.ms }))).filter((b) => b.kunci)
    .sort((a, b) => a.ms - b.ms || a.baris - b.baris);
  const pecahan = new Set(semuaNota.flatMap((n) => n.baris).filter((b) => b.qty !== null && b.qty % 1000n !== 0n).map((b) => b.kunci));
  const pertama = new Map();
  for (const b of jual) if (!pertama.has(b.kunci)) pertama.set(b.kunci, b);
  const hargaPertama = new Map();
  for (const b of jual) if (b.harga !== null && !hargaPertama.has(b.kunci)) hargaPertama.set(b.kunci, b.harga);
  const barang = [];
  const tidakDibuat = [];
  for (const p of produk) {
    const b = pertama.get(p.kunci);
    if (!b) continue;
    const satuan = p.satuan.size === 1 ? (PETA_SATUAN[[...p.satuan][0]] ?? [...p.satuan][0]) : null;
    const harga = hargaPertama.get(p.kunci);
    const sebab = satuan === null ? "tidak punya tepat satu Satuan" : satuan.length > 20 ? "Satuan lebih dari 20 huruf" : harga === undefined ? "Harga Jual tidak terbaca"
      : b.nama.length > 100 ? "nama lebih dari 100 huruf" : /^contoh/i.test(b.nama) ? "nama diawali CONTOH" : null;
    if (sebab) tidakDibuat.push({ nama: b.nama, sebab });
    else barang.push({ kode: `PU-${String(barang.length + 1).padStart(5, "0")}`, nama: b.nama, kunci: p.kunci, satuan, harga, pecahan: pecahan.has(p.kunci) });
  }
  return { barang, tidakDibuat };
}

/** The catalogue those items will make, for --siapkan with --coba (nothing is in the database then). */
function katalogRencana(barang) {
  const nama = new Map();
  for (const b of barang) nama.set(b.kunci, (nama.get(b.kunci) ?? new Set()).add(b.kode));
  return { nama, satuan: new Map(barang.map((b) => [b.kode, new Map([[b.satuan, b.kode]])])) };
}

/** Prepares a local database without items: owner and store when there are none, the settings of 11.3, the items. All or nothing. */
async function siapkan(klien, { kode, hariPertama, barang }) {
  const label = LABEL_TOKO[kode];
  if (!label) throw new Error("--siapkan needs --toko CV or --toko TOKO2 (impor_barang knows no other store). Nothing was written.");
  const pada = awalHari(hariPertama) - 12 * 3_600_000; // noon of the day before: every price is in force at the first nota
  await klien.query("BEGIN ISOLATION LEVEL READ COMMITTED");
  try {
    const ada = (await klien.query("SELECT (SELECT count(*) FROM pengguna)::int AS pengguna, (SELECT count(*) FROM toko)::int AS toko, (SELECT count(*) FROM barang)::int AS barang")).rows[0];
    if (ada.barang > 0) throw new Error("--siapkan is for a local database that holds no items yet; this one has some. Nothing was written.");
    if (ada.pengguna === 0 && ada.toko === 0) {
      await klien.query("SELECT pasang_awal($1, $2, $3::jsonb)", [UID_SIAP, "Pemilik Putar Ulang", JSON.stringify([
        { kode, nama: "Toko Putar Ulang", nama_nota: "PUTAR ULANG - BUKAN NOTA ASLI", awalan_nota: "PU", mulai_jual: hariPertama }])]);
    }
    const t = await bacaToko(klien, kode);
    if (!t) throw new Error(`the store ${kode} does not exist in this database. Nothing was written.`);
    const uid = await cariPemilik(klien, t.id);
    await aksiWajib(klien, uid, t.id, "simpan_toko", { ...ATURAN_TOKO, ...(t.mulai_jual > hariPertama ? { mulai_jual: hariPertama } : {}) }, pada);
    if (!(await adaPajak(klien, t.id, hariPertama))) {
      // PKP as on the practice copy (contoh-latihan.mjs): the total of a nota is the same either way
      await aksiWajib(klien, uid, t.id, "tambah_pengaturan_pajak", { berlaku_mulai: hariPertama, pkp: kode === "CV" }, pada);
    }
    for (let i = 0; i < barang.length; i += BARANG_PER_IMPOR) {
      const b = barang.slice(i, i + BARANG_PER_IMPOR);
      await aksiWajib(klien, uid, t.id, "impor_barang", { batch_impor: "putar-ulang",
        // the Toqoo ID is the invented code too: only the name is matched, and a real ID may not be one
        barang: b.map((x, n) => ({ baris: n + 1, a: x.kode, b: x.nama, c: x.kode, d: "Putar ulang", e: label, f: x.satuan, m: x.pecahan ? "Ya" : "Tidak" })),
        satuan_harga: b.map((x, n) => ({ baris: n + 1, a: x.kode, b: x.satuan, c: 1, d: Number(x.harga) })),
        toqoo: b.map((x, n) => ({ baris: n + 1, kode_toqoo: x.kode, nama_toqoo: x.nama })) }, pada);
    }
    await klien.query("COMMIT");
  } catch (err) {
    await klien.query("ROLLBACK").catch(() => {});
    throw err;
  }
}

// ------------------------------------------------------------------------------------------- the replay

/** The Standar price of each selling unit in force at `ms` (now when null); a unit without one is null. */
async function hargaPada(klien, satuan, ms) {
  const r = await klien.query(`SELECT s.id, (SELECT h.harga::text FROM harga h WHERE h.satuan_jual_id = s.id AND h.tingkat = 'standar'
      AND h.dibuat_pada <= coalesce($2::timestamptz, now()) ORDER BY h.dibuat_pada DESC LIMIT 1) AS harga FROM unnest($1::uuid[]) AS s(id)`, [satuan, ms === null ? null : iso(ms)]);
  return new Map(r.rows.map((x) => [x.id, x.harga === null ? null : BigInt(x.harga)]));
}
const barisHarga = (daftar) => ({ harga: daftar.map(([satuan_jual_id, h]) => ({ satuan_jual_id, tingkat: "standar", harga: Number(h) })) });

/** One day in the order of 11.3: open, per nota its prices and the nota, close with the expected drawer. */
async function putarHari(klien, { uid, t, hari, nota }) {
  const h = { hari, nota, disimpan: [], ditolak: [], berhenti: null, app: 0n, toqoo: 0n, laci: null, modal: BigInt(t.modal), akhir: nota[nota.length - 1].pada + 2 };
  let ke = 0;
  try {
    const buka = await aksiWajib(klien, uid, t.id, "buka_sesi_kas", { modal_awal: Number(t.modal), catatan: null }, Math.max(awalHari(hari), nota[0].pada - 60_000));
    for (; ke < nota.length; ke++) {
      const n = nota[ke];
      const kini = await hargaPada(klien, [...n.harga.keys()], n.pada);
      const beda = [...n.harga].filter(([s, x]) => kini.get(s) !== x);
      let j = beda.length ? await aksiPada(klien, uid, t.id, "ubah_harga", barisHarga(beda), n.pada - 1) : { ok: true };
      if (j.ok) j = await aksiPada(klien, uid, t.id, "simpan_nota", muatanNota(n), n.pada);
      if (j.ok) h.disimpan.push({ ...n, nomor: j.data.nota.nomor });
      else h.ditolak.push({ ...n, kode: j.kode, rincian: j.rincian });
    }
    const sesi = buka.data.sesi_kas.id;
    h.laci = BigInt((await klien.query("SELECT _uang_seharusnya_sesi($1)::text AS u", [sesi])).rows[0].u);
    await aksiWajib(klien, uid, t.id, "tutup_sesi_kas", { sesi_kas_id: sesi, uang_dihitung: Number(h.laci), catatan: null, minta_cetak: false, perangkat: "putar-ulang" }, h.akhir);
  } catch (err) {
    h.berhenti = { aman: pesanAman(err), lengkap: pesanLengkap(err), sisa: nota.slice(ke) };
  }
  h.toqoo = jumlah(h.disimpan.map((n) => n.total));
  // the store's own figure for the day, not a sum of what this tool believes it saved
  const s = await klien.query("SELECT coalesce(sum(total), 0)::text AS total, count(*)::int AS n FROM nota WHERE toko_id = $1 AND tanggal = $2::date", [t.id, hari]).catch(() => null);
  if (s) h.app = BigInt(s.rows[0].total);
  h.cocok = !h.berhenti && s !== null && s.rows[0].n === h.disimpan.length && h.app === h.toqoo && h.laci !== null && h.laci - h.modal === h.toqoo;
  return h;
}

/** Puts back today's price of every item whose replayed price became the newest one. */
async function kembalikanHarga(klien, uid, t, sebelum, ms) {
  const kini = await hargaPada(klien, [...sebelum.keys()], null);
  const beda = [...sebelum].filter(([s, h]) => h !== null && kini.get(s) !== h);
  for (let i = 0; i < beda.length; i += 500) await aksiWajib(klien, uid, t.id, "ubah_harga", barisHarga(beda.slice(i, i + 500)), ms);
}

// ------------------------------------------------------------------------------------------- the run and its report

const barisNota = (n) => n.baris.map((b) => `      ${LABEL_PENJUALAN}!${b.baris}: ${b.nama || "(tanpa nama)"} | QTY ${b.qty === null ? b.qtyMentah : tampilQty(b.qty)} | Harga Jual ${b.harga === null ? b.hargaMentah : rp(b.harga)}`
  + ` | Gross Price ${b.gross === null ? b.grossMentah : rp(b.gross)}`);
const kepalaNota = (n) => `${n.no} | ${n.hari} | Tgl Input ${n.tglInput} | Total Price/Inv ${n.inv.total.nilai === null ? n.inv.total.tulis.join(" / ") : rp(n.inv.total.nilai)}`;

/** The full report: private data, for the owner's own file only. */
function susunLaporan(l) {
  const b = ["Replay of past Toqoo weeks (spec 11.3). PRIVATE: item names, prices and totals of the shop.", ""];
  if (l.coba) b.push("--coba: nothing was written; the days below are what would be replayed.", "");
  if (l.masalah?.length) b.push("Lines that cannot be read (nothing was replayed):", ...l.masalah.map((m) => `  ${LABEL_PENJUALAN}!${m.baris}: ${m.pesan}`), "");
  if (l.rencana) {
    b.push(`Items made by --siapkan: ${l.rencana.barang.length}`);
    b.push("Items that allow fractions (check that the real item file allows them too):", ...(l.rencana.barang.filter((x) => x.pecahan).map((x) => `  ${x.nama} (${x.satuan})`)));
    b.push("Products sold but not made (their notas are skipped):", ...l.rencana.tidakDibuat.map((x) => `  ${x.nama}: ${x.sebab}`), "");
  }
  b.push("Per day");
  for (const h of l.hari) {
    if (h.tolak) b.push(`  ${h.hari}: DITOLAK, ${h.tolak}`);
    else if (!h.disimpan) b.push(`  ${h.hari}: ${h.nota.length} nota ${l.coba ? "to replay" : "NOT replayed"}, Toqoo ${rp(jumlah(h.nota.map((n) => n.total)))}`);
    else {
      b.push(`  ${h.hari}: ${h.cocok ? "COCOK" : "SELISIH"} | ${h.disimpan.length} nota | app ${rp(h.app)} | Toqoo ${rp(h.toqoo)} | selisih ${rp(h.app - h.toqoo)}`
        + ` | laci ${h.laci === null ? "(tidak ditutup)" : `${rp(h.laci)} = modal ${rp(h.modal)} + ${rp(h.laci - h.modal)}, selisih ${rp(h.laci - h.modal - h.toqoo)}`}`);
      if (h.berhenti) b.push(`    stopped: ${h.berhenti.lengkap}`, ...h.berhenti.sisa.map((n) => `    not replayed: ${kepalaNota(n)}`));
      b.push(...h.disimpan.map((n) => `    ${n.no} -> ${n.nomor}: ${rp(n.total)}`));
    }
  }
  const bagian = (judul, daftar, kunci, rinci) => {
    b.push("", `${judul}: ${daftar.length}`);
    for (const k of [...new Set(daftar.map(kunci))].sort()) {
      const d = daftar.filter((n) => kunci(n) === k);
      b.push(`  ${k}: ${d.length}`);
      for (const n of d) b.push(`    ${kepalaNota(n)}${rinci(n)}`, ...barisNota(n));
    }
  };
  bagian("Refused notas", l.hari.flatMap((h) => h.ditolak ?? []), (n) => n.kode, (n) => ` | ${JSON.stringify(n.rincian)}`);
  bagian("Skipped notas", l.dilewati, (n) => n.lewati, (n) => (n.rinci ? ` | ${n.rinci}` : ""));
  const terdaftar = l.hari.flatMap((h) => h.disimpan ?? h.nota ?? []).flatMap((n) => n.daftar.map((d) => ({ ...n, sebab: d })));
  bagian("Listed notas", terdaftar, (n) => `${n.sebab}, ${n.hari}`, (n) => (n.sebab === DAFTAR.diskon
    ? ` | diskon dipakai ${rp(n.diskon)}, kolom diskon ${n.baris.map((x) => x.diskon).includes(null) || n.inv.grand.nilai === null ? "tidak terbaca" : rp(jumlah(n.baris.map((x) => x.diskon)) + n.inv.grand.nilai)}` : ""));
  if (l.galat) b.push("", `Stopped: ${l.galat}`);
  return `${b.join("\n")}\n`;
}

/**
 * The whole run. `sambung` opens the database only after the files were read; `tulis` gets the report text (also when
 * the run stops), `cetak` the lines for the terminal.
 * @param {{ penjualan: string, stokToqoo: string, toko: string, dari?: string, sampai?: string, siapkan?: boolean, coba?: boolean,
 *   sambung: () => Promise<{ klien: import("pg").Client, tutup: () => Promise<void>, label: string }>, cetak: (s: string) => void, tulis?: (s: string) => void }} o
 * @returns {Promise<number>} the exit code
 */
export async function putarUlang(o) {
  const l = /** @type {any} */ ({ coba: o.coba, hari: [], dilewati: [], rencana: null });
  let sambungan = null;
  try {
    const { nota, masalah } = bacaNotaToqoo(o.penjualan);
    const stok = bacaStokToqoo(o.stokToqoo);
    const dalam = (hari) => (!o.dari || hari >= o.dari) && (!o.sampai || hari <= o.sampai);
    l.masalah = masalah.filter((m) => m.hari === undefined || dalam(m.hari));
    if (l.masalah.length) {
      o.cetak(`Laporan Penjualan has ${l.masalah.length} lines that cannot be read. Nothing was replayed.`);
      for (const m of l.masalah.slice(0, 20)) o.cetak(`  ${LABEL_PENJUALAN}!${m.baris}: ${m.kode}`);
      return 1;
    }
    const dipilih = nota.filter((n) => n.hariSemua.some(dalam));
    if (!dipilih.length) throw new Error("Laporan Penjualan has no nota in the chosen days. Nothing was replayed.");
    const semuaHari = [...new Set(dipilih.map((n) => n.hariSemua.find(dalam)))].sort();
    if (o.siapkan) l.rencana = rencanaBarang(dipilih, nota, bacaProdukToqoo(o.stokToqoo));

    sambungan = await o.sambung();
    const { klien } = sambungan;
    klien.on("error", () => {}); // a lost connection is reported by the query that needs it
    o.cetak(`putar-ulang on ${sambungan.label}${o.coba ? " (--coba: nothing is written)" : ""}`);
    if (o.coba) await klien.query("BEGIN READ ONLY");
    let t = null;
    let uid = "";
    let katalog;
    const kurang = [];
    if (l.rencana && o.coba) {
      if ((await klien.query("SELECT 1 FROM barang LIMIT 1")).rowCount) throw new Error("--siapkan is for a local database that holds no items yet; this one has some. Nothing was written.");
      katalog = katalogRencana(l.rencana.barang);
    } else {
      if (l.rencana) await siapkan(klien, { kode: o.toko, hariPertama: semuaHari[0], barang: l.rencana.barang });
      t = await bacaToko(klien, o.toko);
      if (!t) throw new Error("the store given with --toko does not exist in this database. Nothing was written.");
      uid = await cariPemilik(klien, t.id);
      kurang.push(...(await kurangToko(klien, t, semuaHari[0])));
      if (kurang.length && !o.coba) throw new Error(`the store is not ready for the replay: ${kurang.join("; ")}. Nothing was replayed.`);
      katalog = await bacaKatalog(klien, t.id);
    }
    if (l.rencana) {
      o.cetak(`Items ${o.coba ? "to make" : "made"} by --siapkan: ${l.rencana.barang.length}, of which allow fractions: ${l.rencana.barang.filter((x) => x.pecahan).length}; sold products not made: ${l.rencana.tidakDibuat.length}`);
    }

    const dipetakan = dipilih.map((n) => petakanNota(n, katalog, stok));
    l.dilewati = dipetakan.filter((n) => n.lewati);
    const terpakai = new Set(t ? (await klien.query(`SELECT tanggal::text AS t FROM sesi_kas WHERE toko_id = $1 AND tanggal = ANY ($2::date[])
      UNION SELECT tanggal::text FROM nota WHERE toko_id = $1 AND tanggal = ANY ($2::date[])`, [t.id, semuaHari])).rows.map((r) => r.t) : []);
    for (const hari of semuaHari) {
      const main = jadwalkan(dipetakan.filter((n) => !n.lewati && n.hari === hari), hari);
      if (terpakai.has(hari)) l.hari.push({ hari, tolak: "the store already has a drawer session or a nota of this day" });
      else if (main.length) l.hari.push({ hari, nota: main });
      else o.cetak(`${hari}  every nota of this day is skipped`);
    }
    if (!o.coba) {
      const satuan = [...new Set(l.hari.flatMap((h) => (h.nota ?? []).flatMap((n) => [...n.harga.keys()])))];
      const sebelum = await hargaPada(klien, satuan, null);
      let akhir = 0;
      for (const [i, h] of l.hari.entries()) {
        if (h.tolak) continue;
        akhir = Math.max(akhir, h.nota[h.nota.length - 1].pada + 2);
        l.hari[i] = await putarHari(klien, { uid, t, hari: h.hari, nota: h.nota });
      }
      try {
        if (akhir) await kembalikanHarga(klien, uid, t, sebelum, akhir + 1);
      } catch (err) {
        l.galat = `today's prices could not be put back: ${pesanLengkap(err)}`;
        o.cetak(`Today's prices could not be put back (${pesanAman(err)}): check the price list of this database.`);
      }
      const tanpa = [...sebelum.values()].filter((x) => x === null).length;
      if (tanpa) o.cetak(`Items that had no Standar price before and have Toqoo's last one now: ${tanpa}`);
    }

    // the terminal: counts, dates, reasons and codes only
    for (const h of l.hari) {
      if (h.tolak) o.cetak(`${h.hari}  DITOLAK  ${h.tolak}; empty the practice copy or use a fresh local database`);
      else if (o.coba) o.cetak(`${h.hari}  ${h.nota.length} nota to replay`);
      else o.cetak(`${h.hari}  ${h.cocok ? "COCOK" : "SELISIH"}  ${h.disimpan.length} nota${h.berhenti ? `  (stopped: ${h.berhenti.aman}; ${h.berhenti.sisa.length} not replayed)` : ""}`);
    }
    const main = l.hari.filter((h) => !h.tolak);
    const ditolak = main.flatMap((h) => h.ditolak ?? []);
    o.cetak(`Days ${o.coba ? "to replay" : "replayed"}: ${main.length}; notas ${o.coba ? "to replay" : "replayed"}: ${main.flatMap((h) => h.disimpan ?? h.nota).length};`
      + ` skipped: ${l.dilewati.length}; refused: ${ditolak.length}`);
    const hitung = (awalan, daftar) => {
      const per = new Map();
      for (const x of daftar) tambahHitung(per, x);
      for (const [k, n] of [...per].sort(([a], [b]) => (a < b ? -1 : 1))) o.cetak(`  ${awalan} ${k}: ${n}`);
    };
    hitung("skipped,", l.dilewati.map((n) => n.lewati));
    hitung("refused,", ditolak.map((n) => n.kode));
    hitung("listed,", main.flatMap((h) => h.disimpan ?? h.nota).flatMap((n) => n.daftar));
    for (const k of kurang) o.cetak(`Before the real run: ${k}`);
    const baik = !l.galat && main.length > 0 && main.length === l.hari.length && kurang.length === 0 && !l.dilewati.some((n) => n.lewati === LEWATI.angka)
      && (o.coba || (main.every((h) => h.cocok) && ditolak.length === 0));
    o.cetak(baik ? (o.coba ? "Ready for the real run." : "Every replayed day is COCOK and no nota was refused.") : "NOT passed: see the lines above and the --laporan file.");
    return baik ? 0 : 1;
  } catch (err) {
    l.galat = pesanLengkap(err);
    throw err;
  } finally {
    await sambungan?.tutup().catch(() => {});
    o.tulis?.(susunLaporan(l));
  }
}
