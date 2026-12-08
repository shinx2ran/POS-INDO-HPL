// Rows and filters of the report reads (spec 8.4): VLaporanStok(Nilai), VStokAkhirBulan(Nilai), VLaporanPenjualan,
// VPenjualanHarian, VPenjualanMargin and VPiutangUmur. Money is bigint (whole rupiah), quantities stay the
// views' text ("2.000"). The `…Nilai` and Margin rows carry cost and are read by the owner only.

export interface FilterStok {
  kategori?: string | null;
  diBawahMinimum?: boolean;
  adaStokMinus?: boolean;
  aktif?: boolean;
}

export interface FilterStokBulan {
  /** month ends from..to (YYYY-MM-DD, compared with akhir_bulan) */
  dari: string;
  sampai: string;
  kategori?: string | null;
  aktif?: boolean;
}

export interface FilterPenjualan {
  dari: string;
  sampai: string;
  kasir?: string | null;
  pelanggan?: string | null;
  barang?: string | null;
  kategori?: string | null;
  /** a nota's methods are a comma list, so this is "contains" */
  metode?: string | null;
  jenisNota?: string | null;
}

export interface FilterHarian {
  dari: string;
  sampai: string;
  metode?: string | null;
}

export interface FilterMargin {
  dari: string;
  sampai: string;
  kasir?: string | null;
  pelanggan?: string | null;
  barang?: string | null;
  kategori?: string | null;
  jenisNota?: string | null;
  arah?: string | null;
}

export type KelompokUmur = "belum" | "1-30" | "31-60" | "61-90" | ">90";
export const KELOMPOK_UMUR: readonly KelompokUmur[] = ["belum", "1-30", "31-60", "61-90", ">90"];

export interface FilterPiutang {
  pelanggan?: string | null;
  jenis?: "nota" | "piutang_awal" | null;
  kelompokUmur?: KelompokUmur | null;
  dimuatKemudian?: boolean;
}

/** VLaporanStok */
export interface BarisStok {
  barangId: string;
  kode: string;
  nama: string;
  kategori: string | null;
  satuanDasar: string;
  aktif: boolean;
  stok: string;
  stokMinimum: string | null;
  diBawahMinimum: boolean;
  /** sold below zero and not yet settled */
  qtyTerbuka: string;
  adaStokMinus: boolean;
  supplierUtamaId: string | null;
  supplierUtama: string | null;
  supplierUtamaTertunda: boolean;
}

/** VLaporanStokNilai (owner only) */
export interface BarisStokNilai extends BarisStok {
  nilaiStok: bigint;
  nilaiLapisan: bigint;
  nilaiTerbukaSementara: bigint;
  biayaTerakhir: bigint | null;
}

/** VStokAkhirBulan */
export interface BarisStokBulan {
  barangId: string;
  kode: string;
  nama: string;
  kategori: string | null;
  satuanDasar: string;
  aktif: boolean;
  bulan: string;
  akhirBulan: string;
  stokAkhir: string;
}

/** VStokAkhirBulanNilai (owner only) */
export interface BarisStokBulanNilai extends BarisStokBulan {
  nilaiAkhir: bigint;
}

/** VLaporanPenjualan: one nota line event ('jual' on the nota's date, the mirrored 'balik' on the end event's date). */
export interface BarisPenjualan {
  tanggal: string;
  arah: "jual" | "balik";
  notaId: string;
  barisNotaId: string;
  nomor: string;
  tanggalNota: string;
  asal: string;
  jenisNota: string;
  status: string;
  kasirUid: string;
  kasirNama: string;
  diakhiriOleh: string | null;
  pelangganId: string;
  pembeliNama: string;
  metode: string | null;
  jenisBaris: "barang" | "ongkir";
  barangId: string | null;
  kodeBarang: string | null;
  namaBarang: string;
  kategori: string | null;
  satuan: string | null;
  qty: string;
  qtyDasar: string;
  jumlah: bigint;
  hargaJual: bigint;
  dppNilaiLain: bigint;
  ppn: bigint;
  ppnTidakDikurangi: bigint;
  pembulatan: bigint;
}

/** VPenjualanHarian: per day and method (decision 262). */
export interface BarisHarian {
  tanggal: string;
  metode: string;
  masuk: bigint;
  kembali: bigint;
  jumlah: bigint;
  pindahan: bigint;
  pelunasan: bigint;
}

export type ArahMargin = "jual" | "balik" | "pindah_lapisan" | "penyesuaian_hpp" | "selisih_stok";

/** VPenjualanMargin (owner only): line rows, moved-layer rows and the per item and day settlement rows (decision 258). */
export interface BarisMargin {
  tanggal: string;
  arah: ArahMargin;
  notaId: string | null;
  barisNotaId: string | null;
  nomor: string | null;
  jenisNota: string | null;
  kasirUid: string | null;
  pelangganId: string | null;
  jenisBaris: string | null;
  barangId: string | null;
  kodeBarang: string | null;
  namaBarang: string;
  kategori: string | null;
  qtyDasar: string;
  hargaJual: bigint;
  hpp: bigint;
  margin: bigint;
  selisihStok: bigint;
}

/** VPiutangUmur: the customer bills open now, aged (decision 266). */
export interface BarisPiutang {
  pelangganId: string;
  pelangganKode: string;
  pelangganNama: string;
  jenis: "nota" | "piutang_awal";
  notaId: string | null;
  piutangAwalId: string | null;
  nomor: string;
  tanggal: string;
  jatuhTempo: string | null;
  jumlahAwal: bigint;
  sisa: bigint;
  umurHari: number;
  kelompokUmur: KelompokUmur;
  lewat: boolean;
  batchSaldoAwalId: string | null;
  nomorBatch: string | null;
  dimuatPada: string | null;
  dimuatKemudian: boolean;
}
