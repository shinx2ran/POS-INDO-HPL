// The grouping of the commission report (screen "Proyek & Komisi", tab "Komisi"): the nota rows of KomisiNota become one row per period
// (day, week Monday to Sunday, month, year) and, when asked, per recipient (tukang) and/or project. Only notas whose status is "aktif" count
// (an ended nota's commission no longer counts); a nota without commission counts 0 in the commission but is still counted as a nota.
// The nota's date is already its WIB calendar date (YYYY-MM-DD), so everything here is plain calendar arithmetic on that text.
import type { BarisKomisiNota } from "./jenis-laporan.ts";

export type TampilanKomisi = "rincian" | "hari" | "minggu" | "bulan" | "tahun";
export type KelompokKomisi = "tanpa" | "tukang" | "proyek" | "tukangProyek";

/** One row of a period view. `kunciPeriode` sorts by time (the label does not). */
export interface BarisPeriodeKomisi {
  kunciPeriode: string;
  periode: string;
  /** null when the view is not grouped by tukang */
  tukang: string | null;
  /** null when the view is not grouped by project */
  proyek: string | null;
  jumlahNota: number;
  total: bigint;
  komisi: bigint;
}

export const TANPA_PENERIMA = "Tanpa penerima";
export const TANPA_PROYEK = "Tanpa proyek";

const BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

const keTanggal = (t: string): Date => {
  const [y, m, d] = t.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d));
};
const keTeks = (d: Date): string => d.toISOString().slice(0, 10);
const tambahHari = (t: string, n: number): string => keTeks(new Date(keTanggal(t).getTime() + n * 86_400_000));

/** The Monday of the week of a date "YYYY-MM-DD" (weeks run Monday to Sunday). */
export function awalMinggu(tanggal: string): string {
  return tambahHari(tanggal, -((keTanggal(tanggal).getUTCDay() + 6) % 7));
}

/** The key of the period a date falls in: the day, the Monday of the week, "YYYY-MM" or "YYYY". It sorts in time order as text. */
export function kunciPeriode(tanggal: string, tampilan: Exclude<TampilanKomisi, "rincian">): string {
  if (tampilan === "hari") return tanggal;
  if (tampilan === "minggu") return awalMinggu(tanggal);
  if (tampilan === "bulan") return tanggal.slice(0, 7);
  return tanggal.slice(0, 4);
}

const hariBulan = (t: string) => `${t.slice(8, 10)}/${t.slice(5, 7)}`;
const hariLengkap = (t: string) => `${hariBulan(t)}/${t.slice(0, 4)}`;

/** The label of a period key: day "dd/MM/yyyy", week "dd/MM – dd/MM/yyyy" (Monday to Sunday), month "Januari 2027", year "2027". */
export function labelPeriode(kunci: string, tampilan: Exclude<TampilanKomisi, "rincian">): string {
  if (tampilan === "hari") return hariLengkap(kunci);
  if (tampilan === "minggu") return `${hariBulan(kunci)} – ${hariLengkap(tambahHari(kunci, 6))}`;
  if (tampilan === "bulan") return `${BULAN[Number(kunci.slice(5, 7)) - 1]} ${kunci.slice(0, 4)}`;
  return kunci;
}

const banding = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The notas that count: status "aktif". */
export const notaAktif = (r: readonly BarisKomisiNota[]): BarisKomisiNota[] => r.filter((x) => x.status === "aktif");

/** The three summary figures over the active rows: number of notas, total of the notas, total commission. */
export function ringkasKomisi(rows: readonly BarisKomisiNota[]): { jumlahNota: bigint; total: bigint; komisi: bigint } {
  const a = notaAktif(rows);
  return { jumlahNota: BigInt(a.length), total: a.reduce((x, r) => x + r.total, 0n), komisi: a.reduce((x, r) => x + (r.komisiJumlah ?? 0n), 0n) };
}

/**
 * One row per period (and per recipient / project as `kelompok` says) over the active notas, in time order and then by names.
 * `tampilan` "rincian" is not a period view: it gives no rows (the detail view shows the nota rows themselves).
 */
export function kelompokKomisi(rows: readonly BarisKomisiNota[], tampilan: TampilanKomisi, kelompok: KelompokKomisi): BarisPeriodeKomisi[] {
  if (tampilan === "rincian") return [];
  const perTukang = kelompok === "tukang" || kelompok === "tukangProyek";
  const perProyek = kelompok === "proyek" || kelompok === "tukangProyek";
  const peta = new Map<string, BarisPeriodeKomisi & { kt: string; kp: string }>();
  for (const r of notaAktif(rows)) {
    const kunci = kunciPeriode(r.tanggal, tampilan);
    const kt = perTukang ? (r.penerimaId ?? "") : "";
    const kp = perProyek ? (r.proyekId ?? "") : "";
    const id = `${kunci}|${kt}|${kp}`;
    let b = peta.get(id);
    if (!b) {
      b = {
        kunciPeriode: kunci, periode: labelPeriode(kunci, tampilan), tukang: perTukang ? (r.penerimaNama ?? TANPA_PENERIMA) : null,
        proyek: perProyek ? (r.proyekNama ?? TANPA_PROYEK) : null, jumlahNota: 0, total: 0n, komisi: 0n, kt, kp,
      };
      peta.set(id, b);
    }
    b.jumlahNota += 1;
    b.total += r.total;
    b.komisi += r.komisiJumlah ?? 0n;
  }
  return [...peta.values()]
    .sort((a, b) => banding(a.kunciPeriode, b.kunciPeriode) || (a.tukang ?? "").localeCompare(b.tukang ?? "", "id") || banding(a.kt, b.kt)
      || (a.proyek ?? "").localeCompare(b.proyek ?? "", "id") || banding(a.kp, b.kp))
    .map(({ kt: _kt, kp: _kp, ...b }) => b);
}
