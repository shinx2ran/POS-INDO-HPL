// Shared pieces of the fake backend (palsu.ts, palsu-beli.ts): the refusal, the action context, the
// invented ids and the small number helpers. All data built with them is invented.
import type { Peran } from "@pos/kontrak";
import type { MutasiLaci, TingkatHarga } from "./jenis.ts";

export type M = Record<string, unknown>;

/** A refusal of an action, as the database's _tolak (code and rincian). */
export class Tolak extends Error {
  readonly kode: string;
  readonly rincian: M | null;
  constructor(kode: string, rincian: M | null = null) {
    super(kode);
    this.kode = kode;
    this.rincian = rincian;
  }
}

/** The envelope's context of one action (as ctx in the database). */
export interface Ctx {
  uid: string;
  nama: string;
  peran: Peran;
  toko: string;
  kunci: string;
  waktu: string;
  tanggal: string;
}

export interface SatuanPalsu {
  id: string;
  satuan: string;
  isi: string;
  urutan: number;
  harga: Partial<Record<TingkatHarga, number>>;
  /** price changes in time order (the test hook ubahHarga appends); none = the price has always been `harga` */
  riwayatHarga?: { sejak: number; harga: Partial<Record<TingkatHarga, number>> }[];
  aktif: boolean;
}

export interface BarangPalsu {
  id: string;
  tokoId: string;
  kode: string;
  nama: string;
  kategori: string;
  /** [rev 3.19] the item's brand (barang.merek); absent or null = none */
  merek?: string | null;
  satuanDasar: string;
  tebalMm: string | null;
  ukuranLembar: string | null;
  stokMilli: bigint;
  stokMinimum: string | null;
  qtyPecahanBoleh: boolean;
  namaToqoo: string | null;
  /** barang.volume_m3 (numeric(12,5) text), the freight weight of metode 'volume' */
  volumeM3?: string | null;
  aktif: boolean;
  /** [rev 3.28] barang.kembaran_id: the twin (the item of the other store that takes over selling once this item's stock is gone); absent or null = none */
  kembaranId?: string | null;
  satuan: SatuanPalsu[];
  diubah: string;
}

/** [rev 3.49] (decision 337) A money place: the till drawer, the office cash ("Kas kantor", no session) or the bank account. */
export type TempatUang = "laci" | "rekening" | "kas";

/** The fake keeps a nota's number in the note of its rows; the read (sesiKasAktif) turns it into notaNomor. */
export interface MutasiPalsu extends Omit<MutasiLaci, "notaNomor"> {
  /** mutasi_uang.id (kept for the rows a later action names: kas_tunai, kaitkan_kas_pembelian) */
  id?: string;
  tokoId: string;
  tempat: TempatUang;
  sesiId: string | null;
  /** [rev 3.45] (decision 325) the links and tags of the owner kinds (palsu-keuangan.ts) and of kas masuk / keluar; absent on every other row */
  pinjamanId?: string;
  asetTetapId?: string;
  jenisPajak?: string;
  masa?: string;
  sumber?: string;
  utangLama?: boolean;
  /** [rev 3.49] the supplier payment of a 'bayar_supplier' row (MutasiKasKantor names its supplier and reference) */
  pembayaranSupplierId?: string;
  /** [rev 3.49] (decision 339) the transfer header of a 'pindah' row (palsu-kantor.ts) */
  pindahUangId?: string;
  /** [rev 3.49] (decisions 343, 345) an office expense's payee and receipt number, the approval it used, and on a cancellation the expense it cancels */
  penerima?: string | null;
  nomorBukti?: string | null;
  persetujuanId?: string | null;
  membalikMutasiId?: string;
  /** [rev 3.51] (decision 378) a 'gaji' row's slip; slipGajiDibayar = the slip on the payment only (not on its mirror) */
  slipGajiId?: string;
  slipGajiDibayar?: string | null;
  /** [rev 3.53] (decisions 389, 392) a 'komisi_dibayar' row's payment (the payment row and its mirror); bayarKomisiDibayar = the payment on the payment row only */
  bayarKomisiId?: string;
  bayarKomisiDibayar?: string | null;
}

/** [rev 3.49] (decision 338) _saldo_kas: the sum of the store's office-cash rows (it starts at 0). */
export const saldoKas = (mutasi: readonly MutasiPalsu[], toko: string): number =>
  mutasi.filter((x) => x.tokoId === toko && x.tempat === "kas").reduce((a, x) => a + x.jumlah, 0);
/** [rev 3.49] (decision 338) _cek_saldo_kas: before a minus kas row of `jumlah`, SALDO_KAS_KURANG {saldo, jumlah} when the office cash holds less (0 left is allowed). */
export function cekSaldoKas(mutasi: readonly MutasiPalsu[], toko: string, jumlah: number): void {
  const saldo = saldoKas(mutasi, toko);
  if (saldo < jumlah) throw new Tolak("SALDO_KAS_KURANG", { saldo, jumlah });
}

/**
 * [rev 3.13] (decision 280) One stock movement of the fake (mutasi_stok): written beside every change of
 * BarangPalsu.stokMilli by an action, so the count review can show the stock history. `jenis` is the database's
 * mutasi_stok.jenis; `qtyMilli` is signed base units in thousandths; `hasilOpnameId` names the count result an
 * 'opname' movement belongs to.
 */
export interface MutasiStokPalsu {
  tokoId: string;
  barangId: string;
  waktu: string;
  jenis: "saldo_awal" | "penjualan" | "koreksi" | "pembatalan" | "pembelian" | "balik_pembelian" | "penyesuaian" | "opname";
  qtyMilli: bigint;
  hasilOpnameId: string | null;
  /** [rev 3.25] what the owner's Kartu stok shows beside the quantity; absent: no user, no nota, no reason, cost 0 */
  oleh?: string;
  notaId?: string | null;
  notaNomor?: string | null;
  alasan?: string | null;
  /** the layer cost per base unit (the fake keeps no layers: set only where a test or an action knows it) */
  biayaSatuan?: number;
}

/** Invented ids: valid hex UUIDs, `awal` hex digits then a counter. */
export const id = (n: number, awal = "a") => `0c0f0000-0000-4000-8000-${awal.padEnd(4, "0")}${String(n).padStart(8, "0")}`;
export const milli = (q: string): bigint => {
  const [u, p = ""] = q.split(".");
  return BigInt(u!) * 1000n + BigInt((p + "000").slice(0, 3));
};
export const teksQty = (m: bigint): string => {
  const neg = m < 0n;
  const x = neg ? -m : m;
  const p = (x % 1000n).toString().padStart(3, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${x / 1000n}${p ? "." + p : ""}`;
};
/** bagi_bulat: half away from zero. */
export const bb = (a: bigint, b: bigint): bigint => {
  const neg = a < 0n !== b < 0n;
  const x = a < 0n ? -a : a;
  const y = b < 0n ? -b : b;
  const q = (2n * x + y) / (2n * y);
  return neg ? -q : q;
};
export const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;

/** A date (YYYY-MM-DD) plus n days. */
export const tambahHari = (tgl: string, n: number): string => {
  const d = new Date(`${tgl}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** Whole days from a to b (b − a). */
export const selisihHari = (a: string, b: string): number =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** jsonb equality: keys in any order, absent ≠ null (the database compares an approval's rincian this way). */
export function kanon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(kanon).join(",")}]`;
  if (v !== null && typeof v === "object") {
    return `{${Object.keys(v as M).filter((k) => (v as M)[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${kanon((v as M)[k])}`).join(",")}}`;
  }
  return JSON.stringify(v);
}
