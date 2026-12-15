// [rev 3.50] (decisions 352-357) "Pesanan pembelian (PO)" (8.4): the types and mapping of the reads DaftarPo, DetailPo and PoMenunggu
// (views VPo and VPoBaris, class pembelian), the status labels, the payloads of simpan_po, putuskan_po, batalkan_po and tutup_po, the paged
// list read, and the text of the A4 print ("PESANAN PEMBELIAN": the store's letterhead, Nomor, Tanggal, Kepada, the lines, Total and
// Terbilang). Pure functions apart from the read; nothing here reads a clock or computes money: the total is the database's estimate.
// [A4 web 2] (decision 358) The realisation: `formDariPo` (the purchase form from the PO's open lines, each linked) and `bedaPo` (what differs
// from the PO as last read: an unlinked line, more than open in base units, a higher price, money attached), which tells an admin or a senior
// whether the owner's approval is needed before sending; the database decides under the store lock. [rev 3.50] (decision 364) Also the
// supplier's PKP and the nota date (decisions 359, 361) and each line's isi (decision 360), with base quantities compared exactly.
import { normalUuid, type StatusPo, terbilang } from "@pos/kontrak";
import type { Adapter } from "./adapter.ts";
import type { BarisFormBeli, FormBeli } from "./pembelian.ts";

type R = Record<string, unknown>;
export type { StatusPo };

/** One purchase order as VPo gives it (the list, the detail and the waiting list). Money in whole rupiah. */
export interface PoRingkas {
  id: string;
  tokoId: string;
  nomor: string;
  tanggal: string;
  supplierId: string;
  supplierNama: string;
  supplierAlamat: string | null;
  supplierTelepon: string | null;
  supplierNpwp: string | null;
  /** [rev 3.50] (decision 359) the supplier's PKP at the PO; a receipt while the supplier's PKP is another is a difference */
  supplierPkp: boolean;
  hargaTermasukPpn: boolean;
  catatan: string | null;
  /** the estimate at entry (hitung_pembelian over the lines with the supplier's PKP then) */
  total: number;
  dibuatOleh: string;
  dibuatOlehNama: string | null;
  dibuatPada: string;
  status: StatusPo;
  /** the owner's decision row ('disetujui', else 'ditolak'), null while waiting */
  keputusan: "disetujui" | "ditolak" | null;
  keputusanCatatan: string | null;
  keputusanOleh: string | null;
  keputusanOlehNama: string | null;
  keputusanPada: string | null;
  /** the ending row ('ditolak', 'dibatalkan', 'ditutup'), null while none */
  akhir: "ditolak" | "dibatalkan" | "ditutup" | null;
  akhirCatatan: string | null;
  akhirOleh: string | null;
  akhirOlehNama: string | null;
  akhirPada: string | null;
  jumlahBaris: number;
  /** lines whose received base quantity reached the ordered one */
  barisSelesai: number;
  /** harga_jual + ppn + pembulatan of the linked lines of active purchases */
  totalDiterima: number;
}

/** The store's letterhead of the print (DetailPo only): the NPWP only while the store is PKP on the PO's date. */
export interface KopPo {
  namaNota: string;
  alamat: string | null;
  telepon: string | null;
  npwp: string | null;
}

/** One PO line (VPoBaris): quantities as text with 3 decimals, in the unit ordered (qty...) and in base units (qtyDasar...). */
export interface PoBaris {
  id: string;
  poId: string;
  urutan: number;
  barangId: string;
  kode: string;
  nama: string;
  satuanDasar: string;
  satuanJualId: string;
  satuan: string;
  /** [rev 3.50] (decision 360) the unit's isi at the PO (the line's own); qtyDiterima and qtySisa are in this unit */
  isi: string;
  /** the unit's isi now: a receipt in the unit while it differs from `isi` is a difference */
  isiSekarang: string;
  qty: string;
  qtyDasar: string;
  hargaSatuan: number;
  /** bagi_bulat(qty x 1000 x harga_satuan, 1000): the typed basis, as a purchase line */
  jumlah: number;
  qtyDiterima: string;
  qtyDasarDiterima: string;
  qtySisa: string;
  qtyDasarSisa: string;
}

export interface PoDetail {
  po: PoRingkas;
  kop: KopPo;
  baris: PoBaris[];
}

/** The filter of DaftarPo: dates on `tanggal` (YYYY-MM-DD), status null = every status. */
export interface FilterPo {
  status: StatusPo | null;
  dari: string;
  sampai: string;
}

/** The status words of the screens (spec 8.4, exactly). */
export const LABEL_STATUS_PO: Record<StatusPo, string> = {
  menunggu: "Menunggu persetujuan", ditolak: "Ditolak", dibatalkan: "Dibatalkan", disetujui: "Disetujui", selesai: "Selesai", ditutup: "Ditutup",
};
export const PILIHAN_STATUS_PO: readonly StatusPo[] = ["menunggu", "disetujui", "selesai", "ditutup", "ditolak", "dibatalkan"];
export const adalahStatusPo = (x: unknown): x is StatusPo => (PILIHAN_STATUS_PO as readonly unknown[]).includes(x);
/** The colour of a status badge. */
export const WARNA_STATUS_PO: Record<StatusPo, "hijau" | "merah" | "biru" | "kuning" | "abu"> = {
  menunggu: "kuning", disetujui: "biru", selesai: "hijau", ditutup: "abu", ditolak: "merah", dibatalkan: "merah",
};

const u = (v: unknown): string => String(normalUuid(v));
const uang = (v: unknown): number => (v === null || v === undefined || v === "" ? 0 : Number(v));
const teks = (v: unknown): string => (v === null || v === undefined ? "" : String(v));
const teksN = (v: unknown): string | null => (v === null || v === undefined || v === "" ? null : String(v));
const status = (v: unknown): StatusPo => (adalahStatusPo(v) ? v : "menunggu");

export function kePo(r: R): PoRingkas {
  const kep = r.keputusan === "disetujui" || r.keputusan === "ditolak" ? r.keputusan : null;
  const akhir = r.akhir === "ditolak" || r.akhir === "dibatalkan" || r.akhir === "ditutup" ? r.akhir : null;
  return {
    id: u(r.id), tokoId: u(r.tokoId), nomor: teks(r.nomor), tanggal: teks(r.tanggal), supplierId: u(r.supplierId), supplierNama: teks(r.supplierNama),
    supplierAlamat: teksN(r.supplierAlamat), supplierTelepon: teksN(r.supplierTelepon), supplierNpwp: teksN(r.supplierNpwp),
    supplierPkp: r.supplierPkp === true, hargaTermasukPpn: r.hargaTermasukPpn === true, catatan: teksN(r.catatan), total: uang(r.total), dibuatOleh: teks(r.dibuatOleh),
    dibuatOlehNama: teksN(r.dibuatOlehNama), dibuatPada: teks(r.dibuatPada), status: status(r.status),
    keputusan: kep, keputusanCatatan: teksN(r.keputusanCatatan), keputusanOleh: teksN(r.keputusanOleh), keputusanOlehNama: teksN(r.keputusanOlehNama),
    keputusanPada: teksN(r.keputusanPada), akhir, akhirCatatan: teksN(r.akhirCatatan), akhirOleh: teksN(r.akhirOleh), akhirOlehNama: teksN(r.akhirOlehNama),
    akhirPada: teksN(r.akhirPada), jumlahBaris: uang(r.jumlahBaris), barisSelesai: uang(r.barisSelesai), totalDiterima: uang(r.totalDiterima),
  };
}

export function keKopPo(r: R): KopPo {
  return { namaNota: teks(r.tokoNamaNota), alamat: teksN(r.tokoAlamat), telepon: teksN(r.tokoTelepon), npwp: teksN(r.tokoNpwp) };
}

export function kePoBaris(r: R): PoBaris {
  return {
    id: u(r.id), poId: u(r.poId), urutan: uang(r.urutan), barangId: u(r.barangId), kode: teks(r.kode), nama: teks(r.nama), satuanDasar: teks(r.satuanDasar),
    satuanJualId: u(r.satuanJualId), satuan: teks(r.satuan), isi: teks(r.isi), isiSekarang: teks(r.isiSekarang), qty: teks(r.qty), qtyDasar: teks(r.qtyDasar), hargaSatuan: uang(r.hargaSatuan),
    jumlah: uang(r.jumlah), qtyDiterima: teks(r.qtyDiterima), qtyDasarDiterima: teks(r.qtyDasarDiterima), qtySisa: teks(r.qtySisa), qtyDasarSisa: teks(r.qtyDasarSisa),
  };
}

/** One page of the list: `batas` rows and whether there is a next page (one row more is read to know). */
export async function bacaDaftarPo(adapter: Adapter, toko: string, f: FilterPo, batas: number, lewati: number): Promise<{ baris: PoRingkas[]; lagi: boolean }> {
  const r = await adapter.daftarPo(toko, f, batas + 1, lewati);
  return { baris: r.slice(0, batas), lagi: r.length > batas };
}

/** The PO entry form ("PO baru"): the supplier, the price basis, the lines as a purchase line is typed, a note. */
export interface FormPo {
  supplierId: string;
  hargaTermasukPpn: boolean;
  baris: BarisFormBeli[];
  catatan: string;
}

/** simpan_po {versi, supplier_id, harga_termasuk_ppn, catatan, baris[{barang_id, satuan_jual_id, qty, harga_satuan}]}: no total, number or
 *  date (the database computes them). Deterministic, no undefined key. */
export function muatanPo(f: FormPo): Record<string, unknown> {
  return {
    versi: 1, supplier_id: f.supplierId, harga_termasuk_ppn: f.hargaTermasukPpn, catatan: f.catatan.trim() || null,
    baris: f.baris.map((b) => ({ barang_id: b.barangId, satuan_jual_id: b.satuanJualId, qty: b.qty, harga_satuan: b.harga })),
  };
}
/** putuskan_po {versi, po_id, keputusan, catatan}. */
export const muatanPutuskanPo = (poId: string, keputusan: "disetujui" | "ditolak", catatan: string): Record<string, unknown> =>
  ({ versi: 1, po_id: poId, keputusan, catatan: catatan.trim() || null });
/** batalkan_po / tutup_po {versi, po_id, alasan}. */
export const muatanAkhirPo = (poId: string, alasan: string): Record<string, unknown> => ({ versi: 1, po_id: poId, alasan: alasan.trim() });

/** May this role write POs (simpan_po, batalkan_po, tutup_po)? The owner and the admin (the page itself opens for the admin only where
 *  admin_penuh). A senior reads (class pembelian) but never writes (decision 354). */
export const bolehTulisPo = (peran: string): boolean => peran === "pemilik" || peran === "admin";
/** "Batalkan PO" is offered while the PO is waiting or open (the database refuses PO_SUDAH_DITERIMA after a receipt that stands). */
export const bolehBatalPo = (p: Pick<PoRingkas, "status">): boolean => p.status === "menunggu" || p.status === "disetujui";
/** "Tutup PO" is offered only on an approved, open PO. */
export const bolehTutupPo = (p: Pick<PoRingkas, "status">): boolean => p.status === "disetujui";

// ------------------------------------------------------------------------------------------------ the realisation ("Terima barang", A4 web 2)

/** A quantity text ("2", "2.5", "1.000") in thousandths; null when it is not one (at most 3 decimals). */
export function milliQty(q: string | null | undefined): bigint | null {
  const m = /^([0-9]{1,14})(?:\.([0-9]{1,3}))?$/.exec((q ?? "").trim());
  if (!m) return null;
  return BigInt(m[1]!) * 1000n + BigInt(((m[2] ?? "") + "000").slice(0, 3));
}
const teksMilli = (m: bigint): string => {
  const p = (m % 1000n).toString().padStart(3, "0").replace(/0+$/, "");
  return `${m / 1000n}${p ? "." + p : ""}`;
};

/**
 * [rev 3.50] (decision 358) The purchase form pre-filled from a PO's OPEN lines (`formDariPo`): the PO's supplier and price basis, each line
 * with something still open as one purchase line linked to it (po_baris_id), the open quantity in the PO's unit and the PO's price; no
 * nota number, today's dates, tempo, no payment, no faktur. The form sends po_id and each po_baris_id (muatanPembelian).
 */
export function formDariPo(d: PoDetail, hari: string): FormBeli {
  return {
    supplierId: d.po.supplierId, supplierPkp: null, nomorNota: "", tanggalNota: hari, tanggalTerima: hari, caraBayar: "tempo", jatuhTempo: "",
    hargaTermasukPpn: d.po.hargaTermasukPpn, faktur: null, kasTunai: [], bayar: null, catatan: "", poId: d.po.id,
    baris: d.baris.filter((b) => (milliQty(b.qtySisa) ?? 0n) > 0n).map((b) => {
      const qty = teksMilli(milliQty(b.qtySisa)!);
      return {
        // [rev 3.50] (decision 364) the unit's isi now: the purchase line is received in the unit as it is (a change is a difference)
        kunci: `po-${b.id}`, barangId: b.barangId, satuanJualId: b.satuanJualId, kode: b.kode, nama: b.nama, satuan: b.satuan, isi: b.isiSekarang || b.isi,
        qty, qtyTeks: qty.replace(".", ","), harga: b.hargaSatuan, poBarisId: b.id,
      };
    }),
  };
}

/** What makes one purchase line differ from its PO (the screen's words for decision 358's "difference"). */
export type BedaBaris = "tidak_di_po" | "isi" | "qty" | "harga";
/** [rev 3.50] (decision 364) What makes the whole purchase differ from its PO (decisions 359, 361; [rev 3.50] decision 368: tanggal_terima). */
export type BedaKepala = "supplier_pkp" | "tanggal_nota" | "tanggal_terima";
export const LABEL_BEDA: Record<BedaBaris | BedaKepala, string> = {
  tidak_di_po: "Tidak ada di PO", isi: "Isi satuan berubah", qty: "Lebih dari sisa PO", harga: "Harga di atas PO",
  supplier_pkp: "Status PKP supplier berubah", tanggal_nota: "Tanggal nota sebelum PO", tanggal_terima: "Tanggal terima sebelum PO",
};

export interface BedaPo {
  /** per form line: its PO line (null when not linked, or not a line of this PO) and its differences */
  baris: { po: PoBaris | null; beda: BedaBaris[] }[];
  /** money attached to the purchase (decision 358: a difference, the PO approves goods and prices, not paying) */
  bayar: boolean;
  /** [rev 3.50] (decision 364) the supplier's PKP now other than at the PO (decision 359) */
  supplierPkp: boolean;
  /** [rev 3.50] (decision 364) the nota dated before the PO (decision 361) */
  tanggalNota: boolean;
  /** [rev 3.50] (decision 369) the goods received before the PO's date (decision 368) */
  tanggalTerima: boolean;
  kasTunai: boolean;
  /** nothing differs: the admin's or the senior's purchase saves without the owner's approval */
  cocok: boolean;
}

/**
 * [rev 3.50] (decision 358) Step 9a's "matches" as the screen can see it, from the PO as last read: every line linked to a line of this PO,
 * the linked base quantities (qty x isi, exact) summed per PO line at most what is open, each price at most the PO line's, and no money
 * attached. The database decides (it reads the open quantity under the store lock); this only tells the user before sending.
 * [rev 3.50] (decision 364) Base quantities in millionths (qty and isi have 3 decimals each), so nothing is truncated: SQL compares
 * qty x isi exactly. Also differences: the supplier's PKP (`supplierPkp`: the supplier's PKP now, or the answer typed while unknown;
 * null = not known yet, not shown, the database asks it first) other than the PO's, a nota dated before the PO, and a line whose isi is
 * not the PO line's. [rev 3.50] (decision 369) Also a receipt dated before the PO (decision 368); an empty date is not flagged (the form
 * asks for it before sending).
 */
export function bedaPo(f: Pick<FormBeli, "baris" | "bayar" | "kasTunai" | "tanggalNota" | "tanggalTerima">, d: PoDetail, supplierPkp: boolean | null = null): BedaPo {
  const ambil = new Map<string, bigint>();
  const baris = f.baris.map((b) => {
    const po = b.poBarisId ? (d.baris.find((x) => x.id === b.poBarisId) ?? null) : null;
    if (!po) return { po: null, beda: ["tidak_di_po"] as BedaBaris[] };
    const beda: BedaBaris[] = [];
    const q = milliQty(b.qty);
    const isi = milliQty(b.isi);
    if (q !== null && isi !== null) ambil.set(po.id, (ambil.get(po.id) ?? 0n) + q * isi);
    if (isi !== null && isi !== milliQty(po.isi)) beda.push("isi");
    if (b.harga > po.hargaSatuan) beda.push("harga");
    return { po, beda };
  });
  // a PO line received by two form lines: both are over when their sum is (both sides in millionths of a base unit)
  for (const x of baris) {
    if (!x.po) continue;
    if ((ambil.get(x.po.id) ?? 0n) > (milliQty(x.po.qtyDasarSisa) ?? 0n) * 1000n) x.beda.unshift("qty");
  }
  const bayar = f.bayar !== null;
  const kasTunai = f.kasTunai.length > 0;
  const sebelumPo = (t: string) => t !== "" && t < d.po.tanggal;
  const beda = { supplierPkp: supplierPkp !== null && supplierPkp !== d.po.supplierPkp, tanggalNota: sebelumPo(f.tanggalNota), tanggalTerima: sebelumPo(f.tanggalTerima) };
  return { baris, bayar, kasTunai, ...beda,
    cocok: !bayar && !kasTunai && !beda.supplierPkp && !beda.tanggalNota && !beda.tanggalTerima && baris.every((x) => x.beda.length === 0) };
}

/** "Terbilang" of the print: the amount in words with "rupiah", the first letter capital. */
export function terbilangRupiah(n: number): string {
  const t = `${terbilang(BigInt(n))} rupiah`;
  return t.charAt(0).toUpperCase() + t.slice(1);
}
