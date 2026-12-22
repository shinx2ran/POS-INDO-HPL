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

// ---------------------------------------------------------------------------------------------- R6b

/** status_ppn_masukan, as the views write it (8.4, decisions 263, 268, 274). */
export type StatusPpnMasukan = "dikreditkan" | "menunggu_faktur" | "dibebankan" | "biaya" | "tanpa_ppn" | "dibalik" | string;
export const STATUS_PPN_MASUKAN = ["dikreditkan", "menunggu_faktur", "dibebankan", "biaya", "tanpa_ppn", "dibalik"] as const;

export interface FilterPembelian {
  /** the posting date (tanggal) */
  dari: string;
  sampai: string;
  /** the document date (tanggal_nota) */
  dokumenDari?: string | null;
  dokumenSampai?: string | null;
  supplier?: string | null;
  fakturDiterima?: boolean;
  status?: string | null;
  statusPpn?: string | null;
}

export interface FilterPembelianBaris {
  dari: string;
  sampai: string;
  dokumenDari?: string | null;
  dokumenSampai?: string | null;
  supplier?: string | null;
  barang?: string | null;
  fakturDiterima?: boolean;
  status?: string | null;
}

export interface FilterOngkir extends FilterPembelianBaris {
  statusPpn?: string | null;
}

export interface FilterKeputusanPpn {
  dari: string;
  sampai: string;
}

export interface FilterPpnMasukan {
  /** tanggal_nota (tanggal_tagihan of a freight bill) */
  dari: string;
  sampai: string;
  fakturDari?: string | null;
  fakturSampai?: string | null;
  statusPpn?: string | null;
}

/** [rev 3.48] CekFaktur (class pajak): the posting date (tanggal) in [dari, sampai]; optionally one jenis and one status. */
export interface FilterCekFaktur {
  dari: string;
  sampai: string;
  jenis?: JenisCekFaktur | null;
  status?: StatusCekFaktur | null;
}

export interface FilterPengeluaran {
  dari: string;
  sampai: string;
  jenis?: string | null;
  kategori?: string | null;
}

export interface FilterPengeluaranNilai extends FilterPengeluaran {
  tempat?: string | null;
}

export interface FilterOpname {
  /** the count's own date (tanggal) */
  dari: string;
  sampai: string;
  status?: string | null;
  jenis?: string | null;
}

export interface FilterOpnameBaris {
  /** tanggal_disetujui */
  dari: string;
  sampai: string;
  opname?: string | null;
  barang?: string | null;
  kategori?: string | null;
  sumber?: string | null;
  adaSelisih?: boolean;
}

/** The PPN state columns shared by the purchase and freight rows (decisions 263, 274). */
export interface KeadaanPpn {
  fakturDiterima: boolean;
  nomorFaktur: string | null;
  tanggalFaktur: string | null;
  kreditEfektif: boolean;
  statusPpnMasukan: StatusPpnMasukan;
  keputusanPpn: string | null;
  keputusanPpnJumlah: bigint | null;
  keputusanPpnTanggal: string | null;
  keputusanPpnAlasan: string | null;
  bedaPkp: boolean;
  umurHari: number | null;
  perluKeputusan: boolean;
}

/** VLaporanPembelian: one row per purchase row (both jenis). */
export interface BarisPembelian extends KeadaanPpn {
  pembelianId: string;
  jenis: "pembelian" | "pembalikan";
  status: string;
  supplierId: string;
  supplierNama: string;
  nomorNota: string;
  tanggalNota: string;
  tanggalTerima: string;
  tanggal: string;
  caraBayar: string;
  jatuhTempo: string | null;
  hargaJual: bigint;
  dppNilaiLain: bigint;
  ppn: bigint;
  pembulatanPajak: bigint;
  total: bigint;
  dasarBiaya: bigint;
  ongkir: bigint;
  pembulatanNilai: bigint;
  ppnDapatDikreditkan: boolean;
  /** the standing faktur's PPN: the PPN state reads it before the document's own ppn (decision 268) */
  ppnFaktur: bigint | null;
  fakturDapatDikreditkan: boolean | null;
  sisaUtang: bigint | null;
  membalikPembelianId: string | null;
  menggantiPembelianId: string | null;
}

/** VLaporanPembelianBaris: one row per purchase line. */
export interface BarisPembelianBaris {
  pembelianId: string;
  barisPembelianId: string;
  noBaris: number;
  status: string;
  supplierId: string;
  supplierNama: string;
  nomorNota: string;
  tanggalNota: string;
  tanggal: string;
  fakturDiterima: boolean;
  barangId: string;
  kodeBarang: string;
  namaBarang: string;
  kategori: string | null;
  satuan: string;
  isi: string;
  qty: string;
  qtyDasar: string;
  hargaSatuan: bigint;
  jumlah: bigint;
  hargaJual: bigint;
  dppNilaiLain: bigint;
  ppn: bigint;
  pembulatan: bigint;
  dasarBiaya: bigint;
  biayaSatuan: bigint;
  ongkirSatuan: bigint;
  modal: bigint;
  ongkir: bigint;
  pembulatanNilai: bigint;
  lapisanStokId: string | null;
  qtySisa: string;
}

/** VLaporanOngkir: one row per freight bill row and line (a bill's totals: barisKe 1). */
export interface BarisOngkir extends KeadaanPpn {
  pembagianOngkirId: string;
  jenis: string;
  status: string;
  supplierId: string;
  supplierNama: string;
  nomorTagihan: string;
  tanggalTagihan: string;
  tanggal: string;
  caraBayar: string;
  jatuhTempo: string | null;
  jumlah: bigint;
  ppnTertera: bigint;
  ppnDikreditkan: boolean;
  nilaiDibagi: bigint;
  metode: string;
  pembulatanNilai: bigint;
  ppnFaktur: bigint | null;
  fakturDapatDikreditkan: boolean | null;
  sisaUtang: bigint | null;
  membalikPembagianId: string | null;
  barisKe: number;
  barisPembagianOngkirId: string | null;
  barisPembelianId: string | null;
  pembelianId: string | null;
  nomorNota: string | null;
  noBaris: number | null;
  barangId: string | null;
  kodeBarang: string | null;
  namaBarang: string | null;
  qtyDasar: string | null;
  bobot: string | null;
  bagian: bigint;
  ongkirSatuan: bigint;
  pembulatanNilaiBaris: bigint;
  lapisanStokId: string | null;
}

/** VKeputusanPpn: the input-PPN decisions as cost rows (decision 264): biaya is + for dibebankan, - for dikreditkan. */
export interface BarisKeputusanPpn {
  keputusanId: string;
  tanggal: string;
  waktu: string;
  jenis: string;
  jenisDokumen: string;
  dokumenId: string;
  nomor: string;
  supplierId: string;
  supplierNama: string;
  jumlah: bigint;
  biaya: bigint;
  alasan: string | null;
  membalikKeputusanId: string | null;
  dibuatOleh: string;
}

/** VPpnMasukan (class pajak): no cost, stock value or freight share. */
export interface BarisPpnMasukan {
  jenisDokumen: "pembelian" | "ongkir";
  dokumenId: string;
  supplierId: string;
  supplierNama: string;
  supplierNpwp: string | null;
  nomorNota: string;
  tanggalNota: string;
  tanggal: string;
  nomorFaktur: string | null;
  tanggalFaktur: string | null;
  dppFaktur: bigint | null;
  ppnFaktur: bigint | null;
  ppnDihitung: bigint | null;
  fakturDiterima: boolean;
  statusPpnMasukan: StatusPpnMasukan;
  keputusanPpn: string | null;
  keputusanPpnJumlah: bigint | null;
  keputusanPpnTanggal: string | null;
  keputusanPpnAlasan: string | null;
  umurHari: number | null;
  perluKeputusan: boolean;
}

export type JenisCekFaktur = "pembelian" | "ongkir";
export type StatusCekFaktur = "menunggu_faktur" | "belum_dicek" | "cocok" | "beda";

/**
 * [rev 3.48] (decisions 332-335) VCekFaktur (class pajak): one active purchase of a PKP supplier, or one active freight bill, with its
 * invoice side, its standing faktur (null while none), the differences the database computes (_selisih_faktur; null without a
 * faktur, selisihDpp/dppBeda null on a freight bill) and the newest check of that faktur row. No cost field.
 */
export interface BarisCekFaktur {
  jenis: JenisCekFaktur;
  dokumenId: string;
  nomor: string;
  tanggalDokumen: string;
  /** the posting date */
  tanggal: string;
  supplierId: string;
  supplierNama: string;
  supplierNpwp: string | null;
  /** null on a freight bill (no DPP of its own) */
  dppInvoice: bigint | null;
  ppnInvoice: bigint;
  totalInvoice: bigint;
  fakturMasukanId: string | null;
  nomorFaktur: string | null;
  tanggalFaktur: string | null;
  npwpPenjual: string | null;
  dppFaktur: bigint | null;
  ppnFaktur: bigint | null;
  npwpBeda: boolean | null;
  selisihDpp: bigint | null;
  dppBeda: boolean | null;
  selisihPpn: bigint | null;
  ppnBeda: boolean | null;
  fakturSetelahInvoice: boolean | null;
  adaSelisih: boolean | null;
  status: StatusCekFaktur;
  cekId: string | null;
  cekCatatan: string | null;
  cekAdaSelisih: boolean | null;
  cekOleh: string | null;
  cekOlehNama: string | null;
  cekPada: string | null;
}

/** PerluKeputusanPpn (pemilik): a purchase or freight bill the owner must decide, in one list. */
export interface BarisPerluKeputusan {
  jenisDokumen: "pembelian" | "ongkir";
  dokumenId: string;
  supplierNama: string;
  nomor: string;
  tanggalNota: string;
  tanggal: string;
  /** the purchase's ppn, or the freight bill's ppn_tertera */
  ppn: bigint;
  ppnDapatDikreditkan: boolean;
  fakturDiterima: boolean;
  nomorFaktur: string | null;
  tanggalFaktur: string | null;
  kreditEfektif: boolean;
  statusPpnMasukan: StatusPpnMasukan;
  bedaPkp: boolean;
  umurHari: number | null;
}

/** VLaporanPengeluaran(Nilai): jumlah is the amount out (a reversed supplier payment is negative). supplierNama only in the owner's view. */
export interface BarisPengeluaran {
  mutasiUangId: string;
  tanggal: string;
  waktu: string;
  tempat: string;
  sesiKasId: string | null;
  jenis: string;
  jumlah: bigint;
  catatan: string | null;
  dibuatOleh: string;
  persetujuanId: string | null;
  returToqoo: boolean;
  utangSupplierLama: boolean;
  notaId: string | null;
  nomorNota: string | null;
  kategoriBiayaId: string | null;
  kategoriBiaya: string | null;
  supplierNama: string | null;
}

/** VLaporanOpname: one count. jumlahBarang and jumlahSelisih are null until approved. */
export interface BarisOpname {
  stokOpnameId: string;
  judul: string;
  jenis: string;
  lengkap: boolean;
  area: string | null;
  catatan: string | null;
  tanggal: string;
  status: string;
  dimulaiOleh: string;
  dimulaiOlehNama: string;
  dimulaiPada: string;
  ditutupPada: string | null;
  disetujuiOleh: string | null;
  disetujuiOlehNama: string | null;
  disetujuiPada: string | null;
  tanggalDisetujui: string | null;
  dibatalkanPada: string | null;
  alasanDibatalkan: string | null;
  jumlahBarang: number | null;
  jumlahSelisih: number | null;
}

/** One entry of rincian_area (decision 275), as the approval wrote it. */
export interface RincianArea {
  area: string;
  qty: string;
  penghitung: string | null;
  diterimaPada: string | null;
}

/** VLaporanOpnameBaris: one approved item (hasil_opname as written). */
export interface BarisOpnameBaris {
  stokOpnameId: string;
  judul: string;
  jenis: string;
  tanggalDisetujui: string;
  disetujuiPada: string;
  hasilOpnameId: string;
  barangId: string;
  kode: string;
  nama: string;
  kategori: string | null;
  satuanDasar: string;
  sumber: string;
  qtyHitung: string;
  waktuAcuan: string | null;
  qtySistem: string | null;
  selisih: string | null;
  adaSelisih: boolean | null;
  penghitung: string | null;
  area: string | null;
  diterimaPada: string | null;
  rincianArea: RincianArea[];
}

/** VLaporanOpnameNilai (owner only): the item's value and the count's totals, repeated on each row of the count. */
export interface BarisOpnameNilai extends BarisOpnameBaris {
  nilaiSelisih: bigint | null;
  nilaiPlus: bigint | null;
  nilaiMinus: bigint | null;
  nilaiSelisihOpname: bigint | null;
}

/** [rev 3.52] (decision 385) VKomisiNota (owner only): one row per nota of the store that names a commission recipient or a project. */
export interface BarisKomisiNota {
  tokoId: string;
  notaId: string;
  nomor: string;
  /** the nota's own WIB sale date, YYYY-MM-DD */
  tanggal: string;
  status: "aktif" | "diganti" | "dibatalkan";
  pelangganId: string | null;
  pembeliNama: string;
  proyekId: string | null;
  proyekNama: string | null;
  penerimaId: string | null;
  penerimaNama: string | null;
  total: bigint;
  /** null when the nota has no commission; an ended nota's commission no longer counts (the screen reads `status`) */
  komisiJumlah: bigint | null;
  kasirUid: string | null;
  kasirNama: string;
  /** [rev 3.54] (decision 405) the recipient, else the project's tukang (never empty) */
  tukangId: string;
  tukangNama: string;
  /** bruto of the payments naming the nota that are not cancelled (0 when none) */
  dibayarNota: bigint;
  /** the date of the Koreksi or Batalkan that ended the nota, YYYY-MM-DD; null while it counts */
  berakhirTanggal: string | null;
}

export interface FilterKomisiNota {
  dari: string;
  sampai: string;
  /** [rev 3.54] filters `tukangId`, not `penerimaId` */
  penerima?: string | null;
  proyek?: string | null;
  /** 'aktif' | 'diganti' | 'dibatalkan'; absent = all */
  status?: string | null;
}

/** [rev 3.53] (decisions 389-392) VBayarKomisi (owner only): one row per commission payment, with its PPh 21, place, identity snapshot and status. */
export interface BarisBayarKomisi {
  tokoId: string;
  bayarKomisiId: string;
  /** the payment's WIB date, YYYY-MM-DD */
  tanggal: string;
  dibuatPada: string;
  penerimaId: string;
  penerimaNama: string;
  /** the recipient's identity as it was at the payment: 'nik' | 'npwp' | null */
  jenisIdentitas: string | null;
  nomorIdentitas: string | null;
  bruto: bigint;
  dasarPersen: number;
  tarifBp: number;
  kodeObjek: string | null;
  pph21: bigint;
  neto: bigint;
  tempat: "laci" | "kas" | "rekening";
  sesiKasId: string | null;
  notaId: string | null;
  notaNomor: string | null;
  /** 'dibatalkan' when the payment's money row has its mirror, else 'dibayar' */
  status: "dibayar" | "dibatalkan";
  dibatalkanPada: string | null;
  alasanBatal: string | null;
  dibatalkanOleh: string | null;
  catatan: string | null;
  dibuatOleh: string;
  dibuatOlehNama: string | null;
  /** [rev 3.54] (decision 405) the named nota's status now; null when the payment names no nota */
  notaStatus: "aktif" | "diganti" | "dibatalkan" | null;
  /** the recipient's kind now: 'orang_pribadi' | 'badan' */
  orangBadan: string;
  dibatalkanOlehNama: string | null;
}

/** [rev 3.54] (decision 404) VKomisiMargin (owner only): +commission on the nota's date ('jual'), -commission on the date it ended ('balik'). */
export interface BarisKomisiMargin {
  tanggal: string;
  arah: "jual" | "balik";
  notaId: string;
  nomor: string;
  penerimaId: string;
  penerimaNama: string;
  /** signed; the margin's "Komisi" is minus the sum */
  jumlah: bigint;
}

export interface FilterKomisiMargin {
  dari: string;
  sampai: string;
}

/** [rev 3.54] (decision 406) VKomisiBelumDibayar (till, every selling role): a recipient still owed commission in the store. */
export interface BarisKomisiBelumDibayar {
  penerimaId: string;
  nama: string;
  /** 'orang_pribadi' | 'badan' (a business cannot be paid yet) */
  orangBadan: string;
  /** a 16-digit NIK or NPWP is on file now */
  identitasLengkap: boolean;
  /** at least 1 */
  saldo: bigint;
  /** the date of the newest nota with a commission that has not ended, YYYY-MM-DD */
  notaTerakhir: string;
  /** (decision 412) his newest payment in the store that is not cancelled: when (ISO time) and the bruto; null without one */
  terakhirBayarPada: string | null;
  terakhirBayarBruto: bigint | null;
}

export interface FilterBayarKomisi {
  dari: string;
  sampai: string;
  penerima?: string | null;
  /** 'dibayar' | 'dibatalkan'; absent = all */
  status?: string | null;
}

/** [rev 3.53] (decision 389) VSaldoKomisi (owner only): per recipient of the store: accrued, paid (bruto), PPh 21 withheld and the balance (may be negative). */
export interface BarisSaldoKomisi {
  tokoId: string;
  penerimaId: string;
  nama: string;
  terimaKomisi: boolean;
  /** a 16-digit NIK or NPWP is on file now */
  identitasLengkap: boolean;
  akrual: bigint;
  dibayar: bigint;
  pph21: bigint;
  saldo: bigint;
  /** (decision 412) his newest payment in the store that is not cancelled: when (ISO time) and the bruto; null without one */
  terakhirBayarPada: string | null;
  terakhirBayarBruto: bigint | null;
}
