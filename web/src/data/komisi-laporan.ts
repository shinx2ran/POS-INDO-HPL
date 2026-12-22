// The grouping of the commission report (screen "Proyek & Komisi", tab "Komisi"): the nota rows of KomisiNota become one row per period
// (day, week Monday to Sunday, month, year) and, when asked, per tukang (the recipient, else the project's tukang: [rev 3.54] decision 405),
// per project, both, or per cashier. Only notas whose status is "aktif" count
// (an ended nota's commission no longer counts); a nota without commission counts 0 in the commission but is still counted as a nota.
// The nota's date is already its WIB calendar date (YYYY-MM-DD), so everything here is plain calendar arithmetic on that text.
import type { BarisKomisiNota } from "./jenis-laporan.ts";

export type TampilanKomisi = "rincian" | "hari" | "minggu" | "bulan" | "tahun";
export type KelompokKomisi = "tanpa" | "tukang" | "proyek" | "tukangProyek" | "kasir";

/** One row of a period view. `kunciPeriode` sorts by time (the label does not). */
export interface BarisPeriodeKomisi {
  kunciPeriode: string;
  periode: string;
  /** null when the view is not grouped by tukang */
  tukang: string | null;
  /** null when the view is not grouped by project */
  proyek: string | null;
  /** set only when the view is grouped by cashier */
  kasir?: string;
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

/** The dates chosen on the screen. */
export interface RentangPilih { dari: string; sampai: string }

/** The first "Dari" of a view while the user has not chosen one: the year's start for months and years, twelve weeks back for weeks, else the month's start. */
export function dariBawaan(tampilan: TampilanKomisi, hari: string): string {
  if (tampilan === "tahun" || tampilan === "bulan") return `${hari.slice(0, 4)}-01-01`;
  if (tampilan === "minggu") return tambahHari(awalMinggu(hari), -12 * 7);
  return `${hari.slice(0, 7)}-01`;
}

/** The label of a period, marked "(sebagian)" when the chosen dates leave out a part of it. */
export function labelDalamRentang(kunci: string, tampilan: Exclude<TampilanKomisi, "rincian">, rentang?: RentangPilih): string {
  const label = labelPeriode(kunci, tampilan);
  if (!rentang || tampilan === "hari") return label;
  const awal = tampilan === "minggu" ? kunci : tampilan === "bulan" ? `${kunci}-01` : `${kunci}-01-01`;
  const akhir = tampilan === "minggu" ? tambahHari(kunci, 6)
    : tampilan === "bulan" ? keTeks(new Date(Date.UTC(Number(kunci.slice(0, 4)), Number(kunci.slice(5, 7)), 0))) : `${kunci}-12-31`;
  return awal < rentang.dari || akhir > rentang.sampai ? `${label} (sebagian)` : label;
}

/** The label of each project: "<proyek> · <tukang>" for the names that more than one project has (names are unique per tukang only). */
export function labelProyek(daftar: ReadonlyMap<string, { nama: string; tukangNama: string }>): Map<string, string> {
  const kunci = (n: string) => n.replace(/\s+/g, " ").trim().toLowerCase();
  const jumlah = new Map<string, number>();
  for (const p of daftar.values()) jumlah.set(kunci(p.nama), (jumlah.get(kunci(p.nama)) ?? 0) + 1);
  return new Map([...daftar].map(([id, p]) => [id, jumlah.get(kunci(p.nama))! > 1 ? `${p.nama} · ${p.tukangNama}` : p.nama]));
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
 * One row per period (and per tukang / project / cashier as `kelompok` says) over the active notas, in time order and then by names.
 * `tampilan` "rincian" is not a period view: it gives no rows (the detail view shows the nota rows themselves). `opsi.rentang` marks the
 * periods the chosen dates cut off; `opsi.proyek` gives a project's label (default: its name).
 */
export function kelompokKomisi(rows: readonly BarisKomisiNota[], tampilan: TampilanKomisi, kelompok: KelompokKomisi,
  opsi: { rentang?: RentangPilih; proyek?: (id: string, nama: string) => string } = {}): BarisPeriodeKomisi[] {
  if (tampilan === "rincian") return [];
  const perTukang = kelompok === "tukang" || kelompok === "tukangProyek";
  const perProyek = kelompok === "proyek" || kelompok === "tukangProyek";
  const peta = new Map<string, BarisPeriodeKomisi & { kt: string; kp: string }>();
  for (const r of notaAktif(rows)) {
    const kunci = kunciPeriode(r.tanggal, tampilan);
    const kt = perTukang ? r.tukangId : "";
    const kp = perProyek ? (r.proyekId ?? "") : "";
    const kk = kelompok === "kasir" ? (r.kasirUid ?? r.kasirNama) : "";
    const id = `${kunci}|${kt}|${kp}|${kk}`;
    let b = peta.get(id);
    if (!b) {
      b = {
        kunciPeriode: kunci, periode: labelDalamRentang(kunci, tampilan, opsi.rentang), tukang: perTukang ? r.tukangNama || TANPA_PENERIMA : null,
        proyek: perProyek ? (r.proyekId ? (opsi.proyek?.(r.proyekId, r.proyekNama ?? "") ?? r.proyekNama ?? "") : TANPA_PROYEK) : null,
        ...(kelompok === "kasir" ? { kasir: r.kasirNama } : {}), jumlahNota: 0, total: 0n, komisi: 0n, kt, kp,
      };
      peta.set(id, b);
    }
    b.jumlahNota += 1;
    b.total += r.total;
    b.komisi += r.komisiJumlah ?? 0n;
  }
  return [...peta.values()]
    .sort((a, b) => banding(a.kunciPeriode, b.kunciPeriode) || (a.tukang ?? "").localeCompare(b.tukang ?? "", "id") || banding(a.kt, b.kt)
      || (a.proyek ?? "").localeCompare(b.proyek ?? "", "id") || banding(a.kp, b.kp) || (a.kasir ?? "").localeCompare(b.kasir ?? "", "id"))
    .map(({ kt: _kt, kp: _kp, ...b }) => b);
}
