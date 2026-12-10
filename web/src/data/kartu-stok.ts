// [rev 3.25] (decision 297) "Kartu stok" (owner only, display only): the mapping of the read KartuStok and the exact arithmetic of the
// balance column. A quantity is numeric(14,3) in base units, signed (a sale is negative); here it is whole thousandths (bigint), never a float.
import type { KartuStokBaris } from "./jenis.ts";

type R = Record<string, unknown>;

/** A quantity (text "2.500" / "-0.125" or a number, as the read delivers numeric(14,3)) as whole thousandths. Throws on anything else. */
export function qtyKeMilli(v: unknown): bigint {
  const t = typeof v === "number" ? (Number.isFinite(v) ? v.toFixed(3) : "x") : String(v ?? "0").trim();
  const m = /^(-?)([0-9]+)(?:\.([0-9]*))?$/.exec(t);
  if (!m) throw new Error(`Jumlah tidak valid: ${t}`);
  const pecahan = m[3] ?? "";
  if (/[1-9]/.test(pecahan.slice(3))) throw new Error(`Jumlah lebih dari 3 desimal: ${t}`);
  const n = BigInt(m[2]! + pecahan.slice(0, 3).padEnd(3, "0"));
  return m[1] ? -n : n;
}

/** Thousandths as a plain decimal text ("2500" -> "2.5", "-125" -> "-0.125"): the form of the quantity helpers (qtyTampil shows the comma). */
export function milliKeTeks(m: bigint): string {
  const neg = m < 0n;
  const x = neg ? -m : m;
  const p = (x % 1000n).toString().padStart(3, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${x / 1000n}${p ? `.${p}` : ""}`;
}

const uang = (v: unknown): number => (v === null || v === undefined || v === "" ? 0 : Number(v));
const teksN = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));

export function keKartuStok(r: R): KartuStokBaris {
  const nota = (r.nota ?? null) as R | null;
  return {
    id: String(r.id), tanggal: String(r.tanggal), waktu: String(r.waktu), jenis: String(r.jenis), qtyMilli: qtyKeMilli(r.qty),
    biayaSatuan: uang(r.biayaSatuan), nilai: uang(r.nilai), terbuka: r.terbuka === true, biayaSementara: r.biayaSementara === true,
    alasan: teksN(r.alasan), returToqoo: r.returToqoo === true, dibuatOleh: String(r.dibuatOleh ?? ""),
    notaId: nota ? teksN(nota.id) : null, notaNomor: nota ? teksN(nota.nomor) : null,
  };
}

const LABEL_JENIS: Record<string, string> = {
  penjualan: "Penjualan", koreksi: "Koreksi nota", pembatalan: "Pembatalan nota", saldo_awal: "Saldo awal", penyesuaian: "Penyesuaian stok",
  pembelian: "Pembelian", balik_pembelian: "Pembelian dibalik", opname: "Stok opname", pindah_lapisan: "Pindah lapisan",
};
/** The label of a movement's kind; a kind this screen does not know is shown as its code with spaces. */
export const labelJenisStok = (jenis: string): string => LABEL_JENIS[jenis] ?? jenis.replaceAll("_", " ");

/**
 * The balance after each row, and the balance before the oldest loaded row (`sisa`). `baris` is the loaded part of the card, newest first, with
 * no gap from the newest row: the balance after the newest row is the stock now, and each older row's balance is the newer row's balance minus
 * the newer row's quantity. When ALL the rows of the item are loaded `sisa` must be 0 (nothing was there before the first movement); when it is
 * not, the stock and the rows were not read at the same moment (or a movement is missing) and the balances cannot be trusted.
 */
export function saldoMundur(baris: readonly KartuStokBaris[], stokSekarangMilli: bigint): { saldo: bigint[]; sisa: bigint } {
  let s = stokSekarangMilli;
  const saldo = baris.map((b) => {
    const sesudah = s;
    s -= b.qtyMilli;
    return sesudah;
  });
  return { saldo, sisa: s };
}
