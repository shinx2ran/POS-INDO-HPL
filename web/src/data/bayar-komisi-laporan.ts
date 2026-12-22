// The grouping of the commission payments report (screen "Proyek & Komisi", tab "Pembayaran"): the rows of BayarKomisi become one row per period
// (day, week Monday to Sunday, month, year; the keys and labels are those of the commission report, data/komisi-laporan.ts) and, when asked, per
// recipient (tukang, apart for each identity number and tax object code, which are kept per payment) or per cashier who paid. A cancelled payment never counts: not in a period row and not in a total (it is only listed in the detail view). The payment's
// date is already its WIB calendar date (YYYY-MM-DD).
import type { BarisBayarKomisi, BarisSaldoKomisi } from "./jenis-laporan.ts";
import { kunciPeriode, labelDalamRentang, type RentangPilih, type TampilanKomisi } from "./komisi-laporan.ts";

export type KelompokBayar = "tanpa" | "tukang" | "kasir";

/** One row of a period view. `kunciPeriode` sorts by time (the label does not). */
export interface BarisPeriodeBayar {
  kunciPeriode: string;
  periode: string;
  /** null when the view is not grouped by tukang */
  tukang: string | null;
  /** set only when the view is grouped by tukang: the recipient's kind now and the identity and object code of these payments */
  orangBadan?: string;
  jenisIdentitas?: string | null;
  nomorIdentitas?: string | null;
  kodeObjek?: string | null;
  /** set only when the view is grouped by cashier */
  kasir?: string;
  jumlahBayar: number;
  bruto: bigint;
  pph21: bigint;
  neto: bigint;
}

const banding = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The tax base of a payment for the record: bruto x dasar %, rounded half up to whole rupiah. Read only; PPh 21 is what the database stored. */
export const dppBayar = (r: Pick<BarisBayarKomisi, "bruto" | "dasarPersen">): bigint => (r.bruto * BigInt(r.dasarPersen) + 50n) / 100n;

/** The payments that count: status "dibayar". */
export const bayarSah = (r: readonly BarisBayarKomisi[]): BarisBayarKomisi[] => r.filter((x) => x.status === "dibayar");

/** The three summary figures over the payments that count: the gross commission paid, the PPh 21 withheld and what the tukang received. */
export function ringkasBayar(rows: readonly BarisBayarKomisi[]): { bruto: bigint; pph21: bigint; neto: bigint } {
  const a = bayarSah(rows);
  return { bruto: a.reduce((x, r) => x + r.bruto, 0n), pph21: a.reduce((x, r) => x + r.pph21, 0n), neto: a.reduce((x, r) => x + r.neto, 0n) };
}

/**
 * One row per period (and per recipient or cashier as `kelompok` says) over the payments that count, in time order and then by name.
 * `tampilan` "rincian" is not a period view: it gives no rows (the detail view shows the payments themselves). `rentang` marks the periods the
 * chosen dates cut off.
 */
export function kelompokBayar(rows: readonly BarisBayarKomisi[], tampilan: TampilanKomisi, kelompok: KelompokBayar, rentang?: RentangPilih): BarisPeriodeBayar[] {
  if (tampilan === "rincian") return [];
  const peta = new Map<string, BarisPeriodeBayar & { kt: string }>();
  for (const r of bayarSah(rows)) {
    const kunci = kunciPeriode(r.tanggal, tampilan);
    const kt = kelompok === "tukang" ? [r.penerimaId, r.jenisIdentitas ?? "", r.nomorIdentitas ?? "", r.kodeObjek ?? ""].join(" ")
      : kelompok === "kasir" ? r.dibuatOleh : "";
    const id = `${kunci}|${kt}`;
    let b = peta.get(id);
    if (!b) {
      b = {
        kunciPeriode: kunci, periode: labelDalamRentang(kunci, tampilan, rentang), tukang: kelompok === "tukang" ? r.penerimaNama : null,
        ...(kelompok === "tukang" ? { orangBadan: r.orangBadan, jenisIdentitas: r.jenisIdentitas, nomorIdentitas: r.nomorIdentitas, kodeObjek: r.kodeObjek } : {}),
        ...(kelompok === "kasir" ? { kasir: r.dibuatOlehNama ?? "" } : {}), jumlahBayar: 0, bruto: 0n, pph21: 0n, neto: 0n, kt,
      };
      peta.set(id, b);
    }
    b.jumlahBayar += 1;
    b.bruto += r.bruto;
    b.pph21 += r.pph21;
    b.neto += r.neto;
  }
  return [...peta.values()]
    .sort((a, b) => banding(a.kunciPeriode, b.kunciPeriode) || (a.tukang ?? "").localeCompare(b.tukang ?? "", "id")
      || (a.kasir ?? "").localeCompare(b.kasir ?? "", "id") || banding(a.kt, b.kt))
    .map(({ kt: _kt, ...b }) => b);
}

/** The two totals of the balances: the positive balances (still owed to the tukang) and the over-payments (negative balances, as a positive amount). */
export function ringkasSaldo(rows: readonly BarisSaldoKomisi[]): { saldo: bigint; lebihBayar: bigint } {
  return {
    saldo: rows.reduce((a, r) => (r.saldo > 0n ? a + r.saldo : a), 0n),
    lebihBayar: rows.reduce((a, r) => (r.saldo < 0n ? a - r.saldo : a), 0n),
  };
}
