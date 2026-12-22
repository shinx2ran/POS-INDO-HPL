// The grouping of the commission report (data/komisi-laporan.ts) and the column sort of the report tables (data/laporan.ts urutkanBaris).
// Every name and number is invented.
import { describe, expect, it } from "vitest";
import type { BarisKomisiNota } from "../src/data/jenis-laporan.ts";
import { awalMinggu, kelompokKomisi, kunciPeriode, labelPeriode, ringkasKomisi } from "../src/data/komisi-laporan.ts";
import { type KolomLap, urutkanBaris } from "../src/data/laporan.ts";

const A = "a0000000-0000-4000-8000-000000000001";
const B = "a0000000-0000-4000-8000-000000000002";
const P1 = "b0000000-0000-4000-8000-000000000001";
const P2 = "b0000000-0000-4000-8000-000000000002";
let n = 0;
function nota(tanggal: string, o: Partial<BarisKomisiNota> = {}): BarisKomisiNota {
  n += 1;
  return {
    tokoId: "t", notaId: `n${n}`, nomor: `N-${String(n).padStart(4, "0")}`, tanggal, status: "aktif", pelangganId: null, pembeliNama: "Pembeli Contoh",
    proyekId: P1, proyekNama: "Rumah Contoh", penerimaId: A, penerimaNama: "Pak Andi Contoh", total: 1_000_000n, komisiJumlah: 100_000n, kasirUid: "k", kasirNama: "Sari Contoh",
    tukangId: o.penerimaId ?? A, tukangNama: o.penerimaNama ?? "Pak Andi Contoh", dibayarNota: 0n, berakhirTanggal: null, ...o,
  };
}

describe("period keys and labels", () => {
  it("the week of Mon 28 Dec 2026 to Sun 3 Jan 2027 crosses a month and a year: one key, one label, in WIB calendar dates", () => {
    for (const t of ["2026-12-28", "2026-12-31", "2027-01-01", "2027-01-03"]) expect(kunciPeriode(t, "minggu")).toBe("2026-12-28");
    expect(kunciPeriode("2027-01-04", "minggu")).toBe("2027-01-04");
    expect(awalMinggu("2027-01-03")).toBe("2026-12-28");
    expect(labelPeriode("2026-12-28", "minggu")).toBe("28/12 – 03/01/2027");
    expect(labelPeriode("2027-01-04", "minggu")).toBe("04/01 – 10/01/2027");
  });
  it("day, month and year labels", () => {
    expect(labelPeriode(kunciPeriode("2027-01-03", "hari"), "hari")).toBe("03/01/2027");
    expect(labelPeriode(kunciPeriode("2027-01-03", "bulan"), "bulan")).toBe("Januari 2027");
    expect(labelPeriode("2026-12", "bulan")).toBe("Desember 2026");
    expect(labelPeriode(kunciPeriode("2027-01-03", "tahun"), "tahun")).toBe("2027");
  });
});

describe("kelompokKomisi", () => {
  const rows = [
    nota("2026-12-29"),                                                                                  // week of 28/12
    nota("2027-01-02", { penerimaId: B, penerimaNama: "Bu Bima Contoh", proyekId: P2, proyekNama: "Ruko Contoh", total: 500_000n, komisiJumlah: 50_000n }),   // same week, other tukang and project
    nota("2027-01-05"),                                                                                  // week of 04/01
    nota("2027-01-05", { status: "dibatalkan" }),                                                        // ended: not counted
    nota("2027-01-06", { status: "diganti", total: 9_000_000n, komisiJumlah: 900_000n }),                // ended: not counted
    nota("2027-01-07", { penerimaId: null, penerimaNama: null, komisiJumlah: null, total: 200_000n }),   // names a project only: counted, commission 0
  ];
  it("per week without a group: ended notas do not count, a nota without commission counts 0", () => {
    const r = kelompokKomisi(rows, "minggu", "tanpa");
    expect(r.map((x) => [x.periode, x.jumlahNota, x.total, x.komisi])).toEqual([
      ["28/12 – 03/01/2027", 2, 1_500_000n, 150_000n],
      ["04/01 – 10/01/2027", 2, 1_200_000n, 100_000n],
    ]);
    expect(r[0]!.tukang).toBeNull();
    expect(r[0]!.proyek).toBeNull();
  });
  it("per month, per day and per year", () => {
    expect(kelompokKomisi(rows, "bulan", "tanpa").map((x) => [x.periode, x.jumlahNota, x.komisi])).toEqual([["Desember 2026", 1, 100_000n], ["Januari 2027", 3, 150_000n]]);
    expect(kelompokKomisi(rows, "hari", "tanpa").map((x) => x.periode)).toEqual(["29/12/2026", "02/01/2027", "05/01/2027", "07/01/2027"]);
    expect(kelompokKomisi(rows, "tahun", "tanpa").map((x) => [x.periode, x.jumlahNota])).toEqual([["2026", 1], ["2027", 3]]);
  });
  it("per tukang, per project and per both", () => {
    expect(kelompokKomisi(rows, "bulan", "tukang").map((x) => [x.periode, x.tukang, x.jumlahNota, x.komisi])).toEqual([
      ["Desember 2026", "Pak Andi Contoh", 1, 100_000n],
      ["Januari 2027", "Bu Bima Contoh", 1, 50_000n],
      ["Januari 2027", "Pak Andi Contoh", 1, 100_000n],
      ["Januari 2027", "Tanpa penerima", 1, 0n],
    ]);
    expect(kelompokKomisi(rows, "tahun", "proyek").map((x) => [x.periode, x.proyek, x.jumlahNota])).toEqual([["2026", "Rumah Contoh", 1], ["2027", "Ruko Contoh", 1], ["2027", "Rumah Contoh", 2]]);
    const dua = kelompokKomisi(rows, "minggu", "tukangProyek");
    expect(dua.map((x) => [x.kunciPeriode, x.tukang, x.proyek, x.jumlahNota])).toEqual([
      ["2026-12-28", "Bu Bima Contoh", "Ruko Contoh", 1],
      ["2026-12-28", "Pak Andi Contoh", "Rumah Contoh", 1],
      ["2027-01-04", "Pak Andi Contoh", "Rumah Contoh", 1],
      ["2027-01-04", "Tanpa penerima", "Rumah Contoh", 1],
    ]);
  });
  it("the detail view has no period rows, and the summary counts active rows only", () => {
    expect(kelompokKomisi(rows, "rincian", "tanpa")).toEqual([]);
    expect(ringkasKomisi(rows)).toEqual({ jumlahNota: 4n, total: 2_700_000n, komisi: 250_000n });
  });
});

describe("urutkanBaris", () => {
  interface R { nama: string; jml: bigint | null; tgl: string; label: string; kunci: string }
  const k = (jenis: KolomLap<R>["jenis"], nilai: KolomLap<R>["nilai"], urut?: KolomLap<R>["urut"]): KolomLap<R> => ({ judul: "x", jenis, nilai, urut });
  const baris: R[] = [
    { nama: "Budi", jml: 20n, tgl: "2027-01-10", label: "Februari", kunci: "2027-02" },
    { nama: "Édi", jml: null, tgl: "2026-12-30", label: "Januari", kunci: "2027-01" },
    { nama: "Ani", jml: 3n, tgl: "2027-01-02", label: "Desember", kunci: "2026-12" },
  ];
  it("numbers by value (not by text), empty values last in both directions", () => {
    const c = k("rupiah", (r) => r.jml);
    expect(urutkanBaris(baris, c, "naik").map((r) => r.jml)).toEqual([3n, 20n, null]);
    expect(urutkanBaris(baris, c, "turun").map((r) => r.jml)).toEqual([20n, 3n, null]);
  });
  it("text by the Indonesian locale, dates by time, and a sort key of its own when the column has one", () => {
    expect(urutkanBaris(baris, k("teks", (r) => r.nama), "naik").map((r) => r.nama)).toEqual(["Ani", "Budi", "Édi"]);
    expect(urutkanBaris(baris, k("tanggal", (r) => r.tgl), "turun").map((r) => r.tgl)).toEqual(["2027-01-10", "2027-01-02", "2026-12-30"]);
    expect(urutkanBaris(baris, k("teks", (r) => r.label, (r) => r.kunci), "naik").map((r) => r.label)).toEqual(["Desember", "Januari", "Februari"]);
  });
  it("is stable and does not change the rows given", () => {
    const sama = [{ ...baris[0]!, nama: "A1" }, { ...baris[1]!, nama: "A2" }];
    const salinan = [...baris];
    expect(urutkanBaris(sama, k("teks", () => "x"), "turun").map((r) => r.nama)).toEqual(["A1", "A2"]);
    expect(baris).toEqual(salinan);
  });
});
