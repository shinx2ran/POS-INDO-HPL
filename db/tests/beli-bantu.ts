// Helpers for the purchase tests (spec 4.6, 4.7, 4.8): suppliers, the 3.7 fixture-4 purchase, approvals
// asked and decided through the actions (minta_persetujuan, putuskan_persetujuan). Every name is invented.
import type pg from "pg";
import { BRG, CV, type Jawaban, type OpsiAksi, PEMILIK, SJ, TOKO2, W1, aksi, aksiOk } from "./isi-uji.ts";
import { isiStok } from "./jual-bantu.ts";
import { MUATAN } from "../../packages/kontrak/src/index.ts";

export const o1: OpsiAksi = { waktu: W1 };
/** TOKO2 sells from 2027-02-01: a time in its period. */
export const W2 = "2027-02-03T03:00:00.000Z";
export const o2: OpsiAksi = { waktu: W2 };

export const SUP = { pkp: "", non: "", eks: "", kosong: "" };

/** Opening stock in both stores, the fixture-4 volumes, and four suppliers (PKP, non-PKP, expedition, PKP unknown). */
export async function siapkanBeli(k: pg.Client, tokoKedua = true): Promise<void> {
  await isiStok(k, CV, BRG.trip, "20", 150000);
  await isiStok(k, CV, BRG.kabel, "50", 7000);
  if (tokoKedua) await isiStok(k, TOKO2, BRG.cat, "10", 200000);
  const w0 = { waktu: "2026-11-20T03:00:00.000Z" };
  await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: BRG.trip, volume_m3: "0.04465" } }, w0);
  await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: BRG.kabel, volume_m3: "0.03423" } }, w0);
  SUP.pkp = (await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama: "PT Kayu Uji Jaya",
    npwp: "0123456789012345", pkp: true, harga_termasuk_ppn: true, tempo_hari: 30 } }, w0)).data.supplier.id;
  SUP.non = (await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama: "Toko Paku Uji",
    pkp: false, harga_termasuk_ppn: false, tempo_hari: 14 } }, w0)).data.supplier.id;
  SUP.eks = (await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama: "Ekspedisi Uji Cepat",
    pkp: false, harga_termasuk_ppn: false, ekspedisi: true } }, w0)).data.supplier.id;
  SUP.kosong = (await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama: "CV Belum Jelas Uji",
    pkp: null, harga_termasuk_ppn: null } }, w0)).data.supplier.id;
}

let urutNota = 0;
/** A fresh supplier document number. */
export const nomorBaru = (awal = "INV-UJI") => `${awal}-${String(++urutNota).padStart(4, "0")}`;

/** The fixture-4 purchase payload (3.7): 80 × 209,000 (trip) and 100 × 181,000 (kabel), incl. PPN, total 34,820,000. */
export function muatanFikstur4(lain: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    versi: 1, supplier_id: SUP.pkp, supplier_pkp: null, nomor_nota: nomorBaru(), tanggal_nota: "2027-01-04", tanggal_terima: "2027-01-05",
    cara_bayar: "tempo", jatuh_tempo: null, harga_termasuk_ppn: true, total_tampil: 34_820_000, catatan: null,
    baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "80", harga_satuan: 209_000 },
      { barang_id: BRG.kabel, satuan_jual_id: SJ.kabel_meter, qty: "100", harga_satuan: 181_000 }],
    ...lain,
  };
}

/** A one-line purchase from a supplier; total_tampil is computed by the caller or taken from a TOTAL_BEDA answer. */
export async function beli(k: pg.Client, uid: string, toko: string, m: Record<string, unknown>, opsi: OpsiAksi = o1): Promise<Jawaban> {
  const j = await aksi(k, uid, toko, "simpan_pembelian", { ...m, total_tampil: m.total_tampil ?? 1 }, opsi);
  if (m.total_tampil !== undefined || j.kode !== "TOTAL_BEDA") return j;
  return aksi(k, uid, toko, "simpan_pembelian", { ...m, total_tampil: j.rincian.total }, opsi);
}

/** A plain purchase payload: one line of `barang` at `harga` from `supplier`. */
export function muatanBeli(supplier: string, barang: string, satuan: string, qty: string, harga: number,
  lain: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    versi: 1, supplier_id: supplier, nomor_nota: nomorBaru(), tanggal_nota: "2027-01-05", tanggal_terima: "2027-01-05",
    cara_bayar: "tempo", harga_termasuk_ppn: false, baris: [{ barang_id: barang, satuan_jual_id: satuan, qty, harga_satuan: harga }],
    ...lain,
  };
}

/** Asks for an approval as `uid` and lets the owner approve it at the till; returns the request id. */
export async function setuju(k: pg.Client, uid: string, toko: string, jenis: string, rincian: Record<string, unknown>,
  rujukan: string | null = null, opsi: OpsiAksi = o1, keputusan: "disetujui" | "ditolak" = "disetujui"): Promise<string> {
  const m = await aksiOk(k, uid, toko, "minta_persetujuan", { versi: 1, jenis_aksi: jenis, alasan: "Uji pembelian",
    rincian, ...(rujukan ? { rujukan_id: rujukan } : {}) }, opsi);
  const id = m.data.permintaan_persetujuan.id as string;
  await aksiOk(k, PEMILIK, toko, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan, cara: "pin_di_kasir" },
    { ...opsi, jalur: opsi.waktu ? undefined : "S" });
  return id;
}

/** Remaining debt of a bill, from the database's own function. */
export async function sisaUtang(k: pg.Client, pembelian: string | null, ongkir: string | null = null): Promise<number> {
  const r = await k.query("SELECT _sisa_utang($1::uuid, $2::uuid)::bigint AS s", [pembelian, ongkir]);
  return Number(r.rows[0].s);
}

/** A layer's state. */
export async function lapisan(k: pg.Client, id: string): Promise<{ qty_masuk: string; qty_sisa: string; biaya_satuan: number; biaya_tambahan: number }> {
  const r = await k.query(`SELECT qty_masuk::text, qty_sisa::text, biaya_satuan::int, biaya_tambahan::int FROM lapisan_stok WHERE id = $1`, [id]);
  return r.rows[0];
}

/** Row counts of every table a purchase action writes (a refusal must leave them all unchanged). */
export async function jejak(k: pg.Client): Promise<Record<string, number>> {
  const t = ["pembelian", "baris_pembelian", "lapisan_stok", "mutasi_stok", "penyelesaian_stok", "pembagian_ongkir",
    "baris_pembagian_ongkir", "faktur_masukan", "alokasi_utang_supplier", "pembayaran_supplier", "mutasi_uang", "keputusan_ppn_masukan",
    "log_audit"];
  const r = await k.query(t.map((x) => `SELECT '${x}' AS t, count(*)::int AS n FROM ${x}`).join(" UNION ALL "));
  return Object.fromEntries(r.rows.map((x) => [x.t, x.n]));
}

/**
 * HPP and stock value of an item by the 4.7 formulas: HPP = -Σ mutasi_stok.nilai of movements carrying a nota line
 * + Σ penyelesaian_stok.nilai_hpp; stock = Σ qty_sisa × effective cost; ledger = Σ mutasi_stok.nilai + Σ nilai_stok.
 */
export async function nilaiBarang(k: pg.Client, barang: string): Promise<{ hpp: number; stok: number; buku: number; qty: string; terbuka: string }> {
  const r = await k.query(`SELECT
      (-coalesce((SELECT sum(nilai) FROM mutasi_stok WHERE barang_id = $1 AND baris_nota_id IS NOT NULL), 0)
       + coalesce((SELECT sum(nilai_hpp) FROM penyelesaian_stok WHERE barang_id = $1), 0))::bigint AS hpp,
      coalesce((SELECT sum(bagi_bulat(qty_sisa * 1000 * (biaya_satuan + biaya_tambahan), 1000)) FROM lapisan_stok WHERE barang_id = $1), 0)::bigint AS stok,
      (coalesce((SELECT sum(nilai) FROM mutasi_stok WHERE barang_id = $1), 0)
       + coalesce((SELECT sum(nilai_stok) FROM penyelesaian_stok WHERE barang_id = $1), 0))::bigint AS buku,
      coalesce((SELECT sum(qty_sisa) FROM lapisan_stok WHERE barang_id = $1), 0)::numeric(14,3)::text AS qty,
      coalesce((SELECT sum(_sisa_terbuka(id)) FROM mutasi_stok WHERE barang_id = $1 AND terbuka), 0)::numeric(14,3)::text AS terbuka`, [barang]);
  const x = r.rows[0];
  return { hpp: Number(x.hpp), stok: Number(x.stok), buku: Number(x.buku), qty: x.qty, terbuka: x.terbuka };
}

let urutBarang = 0;
/** A new item of `toko` with one unit (base) and a standard price; no stock. */
export async function barangBaru(k: pg.Client, toko: string, opsi: { satuan?: string; harga?: number; volume?: string; pecahan?: boolean } = {}):
  Promise<{ id: string; sj: string }> {
  const n = ++urutBarang;
  const satuan = opsi.satuan ?? "lembar";
  const j = await aksiOk(k, PEMILIK, toko, "simpan_barang", { versi: 1, barang: { id: null, kode: `UJI-B${n}`, nama: `Barang Uji ${n}`,
    kategori: "Uji", satuan_dasar: satuan, ...(opsi.volume ? { volume_m3: opsi.volume } : {}),
    ...(opsi.pecahan !== undefined ? { qty_pecahan_boleh: opsi.pecahan } : {}) },
    satuan: [{ id: null, satuan, isi: "1" }] }, { waktu: "2026-11-20T03:00:00.000Z" });
  const sj = j.data.satuan[0].id as string;
  await aksiOk(k, PEMILIK, toko, "ubah_harga", { versi: 1, harga: ["standar", "tukang", "langganan"].map((tingkat) =>
    ({ satuan_jual_id: sj, tingkat, harga: opsi.harga ?? 200000 })) }, { waktu: "2026-11-20T03:00:00.000Z" });
  return { id: j.data.barang.id, sj };
}

/**
 * packages/kontrak against what the routines accepted in this database: every ok request of the purchase
 * actions (and minta_persetujuan) parses with its zod schema. Returns the failures and the actions seen.
 */
export async function zodMenerima(k: pg.Client): Promise<{ ditolak: string[]; aksi: string[] }> {
  const r = await k.query(`SELECT aksi, muatan FROM permintaan_aksi WHERE hasil = 'ok' AND aksi = ANY ($1) ORDER BY dibuat_pada`,
    [["simpan_supplier", "simpan_syarat_supplier", "impor_supplier", "simpan_pembelian", "catat_faktur_masukan", "koreksi_pembelian",
      "batalkan_pembelian", "simpan_pembagian_ongkir", "batalkan_pembagian_ongkir", "kaitkan_kas_pembelian", "bayar_supplier",
      "batalkan_pembayaran_supplier", "putuskan_ppn_masukan", "minta_persetujuan", "catat_kas_keluar"]]);
  const ditolak: string[] = [];
  for (const x of r.rows) {
    const skema = MUATAN[x.aksi as keyof typeof MUATAN];
    const h = skema?.safeParse(x.muatan);
    if (!h?.success) ditolak.push(`${x.aksi}: ${JSON.stringify(x.muatan).slice(0, 300)} ${h?.error.message ?? "tanpa skema"}`);
  }
  return { ditolak, aksi: [...new Set(r.rows.map((x) => x.aksi as string))].sort() };
}
