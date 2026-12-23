// The fake backend's pengeluaran and opname report reads (8.4). Pengeluaran is computed from the cash movements
// the fake keeps (mutasi_uang). The fake keeps no stock counts, so Opname returns two fixed invented counts for the
// CV (one approved with two items, one still open); the value of a difference uses the invented cost of
// palsu-laporan.ts. NOT the authority. All data is invented.
import type { BarisOpname, BarisOpnameBaris, BarisOpnameNilai, BarisPengeluaran, FilterOpname, FilterOpnameBaris, FilterPengeluaran, FilterPengeluaranNilai } from "./jenis-laporan.ts";
import type { MutasiPalsu } from "./palsu-dasar.ts";
import { bb, milli, type BarangPalsu } from "./palsu-dasar.ts";
import { biaya, qty3 } from "./palsu-laporan.ts";
import { tanggalWib } from "./waktu.ts";

/** The kinds a cashier enters or sees in the closing anyway (8.4: VLaporanPengeluaran). */
const JENIS_KASIR = ["biaya", "pembelian_tunai", "pengembalian", "komisi_dibayar", "kas_keluar_lain"];

/** [rev 3.56] a kas keluar row that pays an old supplier bill (4.8: mutasi_uang.utang_supplier_lama); absent on every other row */
export type MutasiKasKeluar = MutasiPalsu & { utangSupplierLama?: boolean };

export interface DataKas {
  toko: string;
  mutasi: MutasiPalsu[];
  /** [rev 3.49] the newest category of a row (of the expense a cancellation cancels), or null (palsu-kantor.ts); absent: none */
  kategori?: (m: MutasiPalsu) => { id: string; nama: string } | null;
  /** [rev 3.54] (decision 408) the nota a commission payment names, or null */
  notaKomisi?: (bayarKomisiId: string) => { id: string; nomor: string } | null;
}

function baris(d: DataKas, ambil: (m: MutasiPalsu) => boolean): BarisPengeluaran[] {
  return d.mutasi.filter((m) => m.tokoId === d.toko && ambil(m)).map((m, i): BarisPengeluaran => {
    const k = d.kategori?.(m) ?? null;
    // [rev 3.54] (decision 408) a commission payment and the row that cancels it: category "Komisi" (no id), with the payment's nota
    const komisi = m.jenis === "komisi_dibayar";
    const nk = m.bayarKomisiId ? d.notaKomisi?.(m.bayarKomisiId) ?? null : null;
    return {
      mutasiUangId: m.id ?? `0c0f0000-0000-4000-8000-ee00${String(i).padStart(8, "0")}`, tanggal: tanggalWib(new Date(m.waktu)), waktu: m.waktu, tempat: m.tempat, sesiKasId: m.sesiId,
      jenis: m.jenis, jumlah: BigInt(-m.jumlah), catatan: m.catatan, dibuatOleh: m.dibuatOleh, persetujuanId: m.persetujuanId ?? null, returToqoo: false, utangSupplierLama: (m as MutasiKasKeluar).utangSupplierLama === true, notaId: nk?.id ?? null,
      nomorNota: nk?.nomor ?? (m.jenis === "pengembalian" ? m.catatan : null), kategoriBiayaId: komisi ? null : k?.id ?? null,
      kategoriBiaya: komisi ? "Komisi" : k?.nama ?? null, supplierNama: null,
    };
  });
}

function saring(r: BarisPengeluaran[], f: FilterPengeluaranNilai): BarisPengeluaran[] {
  return r.filter((x) => x.tanggal >= f.dari && x.tanggal <= f.sampai && (!f.jenis || x.jenis === f.jenis) && (!f.kategori || x.kategoriBiayaId === f.kategori) && (!f.tempat || x.tempat === f.tempat))
    .sort((a, b) => a.tanggal.localeCompare(b.tanggal) || a.waktu.localeCompare(b.waktu) || a.mutasiUangId.localeCompare(b.mutasiUangId));
}

/** class laporan: the drawer cash-outs a cashier enters, and the plus row that cancels one (VLaporanPengeluaran), so the sum nets */
export function laporanPengeluaran(d: DataKas, f: FilterPengeluaran): BarisPengeluaran[] {
  return saring(baris(d, (m) => m.tempat === "laci" && (m.jumlah < 0 || !!m.membalikMutasiId) && JENIS_KASIR.includes(m.jenis)), f);
}

/** class pemilik: every money-out row but setor_bank, and a reversed supplier payment as a negative amount out. [rev 3.49] (decisions 340, 345)
 *  Never a transfer between the store's own places ('pindah'); a cancelled office expense's mirror row as a negative amount out, under the
 *  expense's category. */
export function laporanPengeluaranNilai(d: DataKas, f: FilterPengeluaranNilai): BarisPengeluaran[] {
  return saring(baris(d, (m) => m.jenis !== "setor_bank" && m.jenis !== "pindah"
    && (m.jumlah < 0 || (m.jenis === "bayar_supplier" && m.jumlah > 0) || !!m.membalikMutasiId)), f);
}

// ---------------------------------------------------------------------------------------------- Opname

export interface DataOpname {
  toko: string;
  hari: string;
  tetap: boolean;
  barang: BarangPalsu[];
}

const ID_OPNAME_1 = "0c0f0000-0000-4000-8000-0b0000000001";
const ID_OPNAME_2 = "0c0f0000-0000-4000-8000-0b0000000002";

export function laporanOpname(d: DataOpname, f: FilterOpname): BarisOpname[] {
  if (!d.tetap) return [];
  const dasar = { jenis: "stok", lengkap: false, catatan: null, dimulaiOleh: "uid-pemilik-1", dimulaiOlehNama: "Pemilik Contoh" };
  const semua: BarisOpname[] = [
    { ...dasar, stokOpnameId: ID_OPNAME_1, judul: "Opname contoh gudang", area: "Gudang A, Rak 2", tanggal: "2026-12-05", status: "disetujui", dimulaiPada: "2026-12-05T02:00:00Z",
      ditutupPada: "2026-12-05T08:00:00Z", disetujuiOleh: "uid-pemilik-1", disetujuiOlehNama: "Pemilik Contoh", disetujuiPada: "2026-12-06T04:00:00Z", tanggalDisetujui: "2026-12-06",
      dibatalkanPada: null, alasanDibatalkan: null, jumlahBarang: 2, jumlahSelisih: 1 },
    { ...dasar, stokOpnameId: ID_OPNAME_2, judul: "Opname contoh lem", area: "Rak 3", tanggal: d.hari, status: "dibuka", dimulaiPada: `${d.hari}T02:30:00Z`, ditutupPada: null, disetujuiOleh: null,
      disetujuiOlehNama: null, disetujuiPada: null, tanggalDisetujui: null, dibatalkanPada: null, alasanDibatalkan: null, jumlahBarang: null, jumlahSelisih: null },
  ];
  return semua.filter((r) => r.tanggal >= f.dari && r.tanggal <= f.sampai && (!f.status || r.status === f.status) && (!f.jenis || r.jenis === f.jenis));
}

function barisOpname(d: DataOpname): BarisOpnameNilai[] {
  if (!d.tetap) return [];
  const hpl = d.barang.find((b) => b.tokoId === d.toko && b.kode === "HPL-0001");
  const lem = d.barang.find((b) => b.tokoId === d.toko && b.kode === "LEM-0001");
  if (!hpl || !lem) return [];
  const nilaiMinus = bb(2000n * biaya(hpl), 1000n);
  const dasar = { stokOpnameId: ID_OPNAME_1, judul: "Opname contoh gudang", jenis: "stok", tanggalDisetujui: "2026-12-06", disetujuiPada: "2026-12-06T04:00:00Z", sumber: "dihitung",
    waktuAcuan: "2026-12-05T08:00:00Z", penghitung: "Sari Kasir", satuanDasar: "", diterimaPada: "2026-12-05T07:00:00Z", nilaiPlus: 0n, nilaiMinus, nilaiSelisihOpname: -nilaiMinus };
  const b = (n: number, br: BarangPalsu, hitung: string, sistem: string, area: string, rincian: BarisOpnameBaris["rincianArea"], nilai: bigint): BarisOpnameNilai => ({
    ...dasar, hasilOpnameId: `0c0f0000-0000-4000-8000-0c000000000${n}`, barangId: br.id, kode: br.kode, nama: br.nama, kategori: br.kategori, satuanDasar: br.satuanDasar,
    qtyHitung: qty3(milli(hitung)), qtySistem: qty3(milli(sistem)), selisih: qty3(milli(hitung) - milli(sistem)), adaSelisih: milli(hitung) !== milli(sistem), area, rincianArea: rincian,
    nilaiSelisih: nilai,
  });
  return [
    b(1, hpl, "38", "40", "Gudang A, Rak 2", [
      { area: "Gudang A", qty: "30.000", penghitung: "Sari Kasir", diterimaPada: "2026-12-05T06:00:00Z" },
      { area: "Rak 2", qty: "8.000", penghitung: "Budi Senior", diterimaPada: "2026-12-05T07:00:00Z" },
    ], -nilaiMinus),
    b(2, lem, "30", "30", "Rak 2", [{ area: "Rak 2", qty: "30.000", penghitung: "Budi Senior", diterimaPada: "2026-12-05T07:00:00Z" }], 0n),
  ];
}

export function laporanOpnameNilai(d: DataOpname, f: FilterOpnameBaris): BarisOpnameNilai[] {
  return barisOpname(d).filter((r) => r.tanggalDisetujui >= f.dari && r.tanggalDisetujui <= f.sampai && (!f.opname || r.stokOpnameId === f.opname) && (!f.barang || r.barangId === f.barang)
    && (!f.kategori || r.kategori === f.kategori) && (!f.sumber || r.sumber === f.sumber) && (f.adaSelisih === undefined || r.adaSelisih === f.adaSelisih));
}

/** class laporan: the same rows without any value */
export function laporanOpnameBaris(d: DataOpname, f: FilterOpnameBaris): BarisOpnameBaris[] {
  return laporanOpnameNilai(d, f).map(({ nilaiSelisih: _a, nilaiPlus: _b, nilaiMinus: _c, nilaiSelisihOpname: _d, ...r }) => r);
}
