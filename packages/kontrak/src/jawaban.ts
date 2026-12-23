// The answer envelope of every action (spec 4.2), the same on routes A, B and C.
import type { Aksi } from "./aksi.ts";

export interface Peringatan {
  kode: string;
  pesan: string;
  rincian: unknown;
}

export interface Jawaban<TData = unknown> {
  ok: boolean;
  /** "OK" or an Appendix A code */
  kode: string;
  /** PESAN_KODE[kode] (or the message of an unexpected error) */
  pesan: string;
  aksi: Aksi | string;
  kunci: string;
  /** true when this is the stored answer of an earlier identical request */
  ulangan: boolean;
  /** daftar_galat.id of a refusal or an error; null when ok */
  ref_galat: string | null;
  data: TData | null;
  rincian: Record<string, unknown> | null;
  peringatan: Peringatan[];
}

export type JawabanOk<TData> = Jawaban<TData> & { ok: true; data: TData };
export const jawabanOk = <TData>(j: Jawaban<TData>): j is JawabanOk<TData> => j.ok;

/** One note of an import report (4.5): a sheet row the import read but did not apply in full. */
export interface CatatanImpor {
  lembar?: string;
  baris: number;
  pesan: string;
}

/** data of impor_barang (4.5, 4.6): the report the import screen shows for one part. */
export interface DataImporBarang {
  laporan: {
    barang_baru: number;
    barang_diubah: number;
    satuan_baru: number;
    /** [rev 3.56] existing units whose Isi a second load changed; absent in the answer of a database that is not updated yet */
    satuan_diubah?: number;
    harga_baru: number;
    kode_toqoo_dipindah: { baris: number; kode_toqoo: string; dari_barang: string; dari_barang_id: string; ke_barang_id: string }[];
    /** Barang K names with no supplier yet: kept on the item and linked when that supplier is loaded (4.6) */
    supplier_belum_cocok: { baris: number; kode: string; nama: string }[];
    peringatan: CatatanImpor[];
  };
}

/** data of impor_pelanggan (4.5). */
export interface DataImporPelanggan {
  laporan: {
    pelanggan_baru: number;
    pelanggan_diubah: number;
    syarat_baru: number;
    syarat_diubah: number;
    diturunkan: { baris: number; kode: string; kolom: string; dari: string | boolean; ke: string | boolean }[];
    peringatan: CatatanImpor[];
  };
}

// ---- Selling (cashier core) answers. Money is a JSON number of whole rupiah; quantities are strings with
// three decimals ("2.500"), as the SQL writes them with numeric(14,3)::text; instants are _iso strings.

/** One payment row printed on a nota (5.4): the rows saved with it, 'pada_nota' and 'pindahan'. */
export interface PembayaranNota {
  id: string;
  jenis: "pada_nota" | "pindahan" | string;
  metode: string;
  jumlah: number;
  uang_diterima: number | null;
  kembalian: number | null;
  referensi: string | null;
  nota_asal_id: string | null;
}

/** One line of a nota (5.4). */
export interface BarisNotaLengkap {
  no_baris: number;
  jenis_baris: "barang" | "ongkir" | string;
  barang_id: string | null;
  satuan_jual_id: string | null;
  kode_barang: string | null;
  nama_barang: string;
  satuan: string | null;
  isi: string | null;
  qty: string;
  harga_satuan: number;
  sumber_harga: string;
  tingkat_dipakai: string | null;
  bruto: number;
  diskon_bagian: number;
  jumlah: number;
  harga_jual: number;
  dpp_nilai_lain: number;
  ppn: number;
  pembulatan: number;
}

/** The whole saved nota, as _nota_json builds it (5.4) and notaDariBaca rebuilds it from NotaById. */
export interface NotaLengkap {
  id: string;
  nomor: string;
  tanggal: string;
  waktu: string;
  toko_id: string;
  asal: string;
  jenis_nota: "eceran" | "faktur_pajak" | string;
  kode_transaksi: string;
  nomor_kertas: string | null;
  tanggal_dimasukkan: string | null;
  mengganti_nota_id: string | null;
  kasir_uid: string;
  kasir_nama: string;
  /** [rev 3.13] merek and pesan_nota: the store's brand and nota message as saved with the nota (NULL = none) */
  toko: { nama_nota: string; alamat: string | null; npwp: string | null; telepon: string | null; rekening_bank: string | null; pkp: boolean;
    merek: string | null; pesan_nota: string | null };
  pelanggan_id: string;
  pembeli: { nama: string; alamat: string | null; jenis_identitas: string | null; nomor_identitas: string | null };
  tingkat_harga: string;
  subtotal: number;
  diskon: number;
  ongkir: number;
  total: number;
  harga_jual: number;
  dpp_nilai_lain: number;
  ppn: number;
  pembulatan: number;
  jatuh_tempo: string | null;
  pembayaran: PembayaranNota[];
  komisi: { penerima_id: string; jumlah: number } | null;
  /** [rev 3.52] (decision 385) the project the sale is for (NULL = none) */
  proyek_id: string | null;
  baris: BarisNotaLengkap[];
}

/** data of simpan_nota (5.4). */
export interface DataSimpanNota {
  nota: NotaLengkap;
  antrian_cetak_id: string | null;
}

/** A row of antrian_cetak as the print actions answer it (minta_cetak, tandai_cetak). */
export interface AntrianCetakBaris {
  id: string;
  toko_id: string;
  jenis_dokumen: "nota" | "kwitansi" | "ringkasan_kas" | "daftar_harga" | string;
  nota_id: string | null;
  pembayaran_id: string | null;
  sesi_kas_id: string | null;
  salinan: number;
  cetak_ulang: boolean;
  diminta_oleh: string;
  diminta_pada: string;
  perangkat: string | null;
  status: "menunggu" | "dicetak" | "dibatalkan" | string;
  dicetak_pada: string | null;
  dicetak_oleh: string | null;
}
export interface DataAntrianCetak {
  antrian_cetak: AntrianCetakBaris;
}

/** A row of mutasi_uang as the cash actions answer it. */
export interface MutasiUangBaris {
  id: string;
  toko_id: string;
  tempat: "laci" | "rekening" | "kas" | string;   // 'kas': [rev 3.49] the office cash
  sesi_kas_id: string | null;
  jenis: string;
  jumlah: number;
  tanggal: string;
  waktu: string;
  nota_id: string | null;
  pembayaran_id: string | null;
  piutang_awal_id: string | null;
  pembayaran_supplier_id: string | null;
  persetujuan_id: string | null;
  catatan: string | null;
  utang_supplier_lama: boolean;
  retur_toqoo: boolean;
  dibuat_oleh: string;
  permintaan_aksi_id: string | null;
  dibuat_pada: string;
  /** [rev 3.45] (decision 325) the owner kinds of 8.6 (3): the loan, the fixed asset, the tax and its month, the source of a cash-in, a paid opening debt. Absent in an older answer. */
  pinjaman_id?: string | null;
  aset_tetap_id?: string | null;
  jenis_pajak?: string | null;
  masa?: string | null;
  sumber?: string | null;
  utang_lama?: boolean;
  /** [rev 3.49] (decision 339) the transfer of a 'pindah' row. Absent in an older answer. */
  pindah_uang_id?: string | null;
  /** [rev 3.49] (decision 343) an office expense's payee and receipt number ('biaya' only). Absent in an older answer. */
  penerima?: string | null;
  nomor_bukti?: string | null;
  /** [rev 3.49] (decision 345) on a cancellation ('biaya', plus): the expense it cancels. Absent in an older answer. */
  membalik_mutasi_id?: string | null;
  /** [rev 3.51] (decisions 378, 380) a 'gaji' row's slip; slip_gaji_dibayar = the slip on the payment (not the mirror). Absent in an older answer. */
  slip_gaji_id?: string | null;
  slip_gaji_dibayar?: string | null;
  /** [rev 3.53] (decisions 389, 392) a 'komisi_dibayar' row's payment (the payment row and its mirror); bayar_komisi_dibayar = the payment on the payment row only. Absent in an older answer. */
  bayar_komisi_id?: string | null;
  bayar_komisi_dibayar?: string | null;
}
/** data of catat_kas_masuk. */
export interface DataCatatKasMasuk {
  mutasi_uang: { id: string; jumlah: number };
}
/** data of catat_kas_keluar (jumlah is negative: money leaves). */
export interface DataCatatKasKeluar {
  mutasi_uang: MutasiUangBaris;
}
/** data of catat_uang_pemilik (8.6 (3)): the money row, and the loan with its balance after the row (loan kinds only). */
export interface DataCatatUangPemilik {
  mutasi_uang: MutasiUangBaris;
  pinjaman: { id: string; sisa_sesudah: number } | null;
}
/** [rev 3.49] data of pindah_uang (decision 339): the header and its two money rows (jenis 'pindah'; the dari row minus
 *  first, then the ke row plus). */
export interface DataPindahUang {
  pindah_uang: { id: string; toko_id: string; dari: "laci" | "kas" | "rekening"; ke: "laci" | "kas" | "rekening"; jumlah: number;
    catatan: string | null; tanggal: string; dibuat_oleh: string; permintaan_aksi_id: string; dibuat_pada: string };
  mutasi_uang: [MutasiUangBaris, MutasiUangBaris];
}
/** [rev 3.49] A kategori_mutasi_uang row (2.3.45): the newest row of a money row is its category; null = removed. */
export interface KategoriMutasiUangBaris {
  id: string; mutasi_uang_id: string; toko_id: string; kategori_biaya_id: string | null; dibuat_oleh: string;
  permintaan_aksi_id: string; dibuat_pada: string;
}
/** [rev 3.49] data of catat_biaya (decision 343): the 'biaya' row (minus, kas or rekening) and its category row. */
export interface DataCatatBiaya {
  mutasi_uang: MutasiUangBaris;
  kategori_mutasi_uang: KategoriMutasiUangBaris;
}
/** [rev 3.49] data of batalkan_biaya (decision 345): the cancellation row ('biaya', plus, membalik_mutasi_id set). */
export interface DataBatalkanBiaya {
  mutasi_uang: MutasiUangBaris;
}
/** [rev 3.49] A kategori_biaya row (2.3.44) as simpan_kategori_biaya answers it. */
export interface KategoriBiayaBaris {
  id: string; toko_id: string; nama: string; nama_kunci: string; urutan: number; aktif: boolean; dibuat_pada: string;
  diubah_pada: string; diubah_oleh: string;
}
/** [rev 3.49] data of simpan_kategori_biaya (decision 346). */
export interface DataSimpanKategoriBiaya {
  kategori_biaya: KategoriBiayaBaris;
}
/** [rev 3.49] data of tandai_kategori_biaya (decision 346). */
export interface DataTandaiKategoriBiaya {
  kategori_mutasi_uang: KategoriMutasiUangBaris;
}
/** [rev 3.52] A proyek row (2.3.55) as simpan_proyek answers it (decision 385). */
export interface ProyekBaris {
  id: string; nama: string; nama_kunci: string; tukang_id: string; pemilik_rumah: string | null; alamat: string | null;
  catatan: string | null; aktif: boolean; dibuat_pada: string; dibuat_oleh: string; diubah_pada: string; diubah_oleh: string;
}
/** [rev 3.52] data of simpan_proyek (decision 385). */
export interface DataSimpanProyek {
  proyek: ProyekBaris;
}
/** [rev 3.51] A karyawan row (2.3.52) as simpan_karyawan answers it (decision 373). */
export interface KaryawanBaris {
  id: string; toko_id: string; nama: string; jabatan: string | null; tanggal_masuk: string; gaji_pokok: number;
  uang_hadir_per_hari: number; aktif: boolean; catatan: string | null; dibuat_pada: string; dibuat_oleh: string;
  diubah_pada: string; diubah_oleh: string;
}
/** [rev 3.51] data of simpan_karyawan (decision 373). */
export interface DataSimpanKaryawan {
  karyawan: KaryawanBaris;
}
/** [rev 3.51] The status of a pay slip (_status_slip, decision 376; 'dibayar' from A5 DB 2). */
export type StatusSlip = "belum_dibayar" | "dibayar" | "dibatalkan";
/** [rev 3.51] A slip_gaji row (2.3.53) and its status, as the payroll actions answer it (_slip_json). */
export interface SlipGajiBaris {
  id: string; toko_id: string; karyawan_id: string; nomor: string; periode: string; hari_kerja: number; hari_hadir: number;
  gaji_pokok: number; uang_hadir_per_hari: number; uang_kehadiran: number; insentif: number; tambahan: number;
  tambahan_catatan: string | null; potongan: number; potongan_catatan: string | null; pph21: number; total: number;
  catatan: string | null; dibuat_oleh: string; permintaan_aksi_id: string; dibuat_pada: string; status: StatusSlip;
}
/** [rev 3.51] data of simpan_slip_gaji (decision 374). */
export interface DataSimpanSlipGaji {
  slip_gaji: SlipGajiBaris;
}
/** [rev 3.51] data of batalkan_slip_gaji (decision 375): the slip (status 'dibatalkan') and the cancellation row's id. */
export interface DataBatalkanSlipGaji {
  slip_gaji: SlipGajiBaris;
  slip_gaji_batal_id: string;
  /** [rev 3.51] (decision 380) a paid slip: the payment's mirror row ('gaji', plus); null for an unpaid slip. */
  mutasi_uang: MutasiUangBaris | null;
}
/** [rev 3.51] data of bayar_gaji (decision 379): one 'gaji' row (minus) per slip and the slips (status 'dibayar'), in
 *  the payload's order, and the sum paid. */
export interface DataBayarGaji {
  mutasi_uang: MutasiUangBaris[];
  slip_gaji: SlipGajiBaris[];
  jumlah: number;
}
/** [rev 3.53] A bayar_komisi row (2.3.56, decisions 389-391): the payment, the settings used and the snapshots. */
export interface BayarKomisiBaris {
  id: string; toko_id: string; penerima_id: string; tanggal: string; bruto: number; dasar_persen: number; tarif_bp: number;
  kode_objek: string | null; pph21: number; neto: number; tempat: "laci" | "kas" | "rekening"; sesi_kas_id: string | null;
  nota_id: string | null; penerima_nama: string; jenis_identitas: string | null; nomor_identitas: string | null;
  catatan: string | null; dibuat_oleh: string; permintaan_aksi_id: string; dibuat_pada: string;
}
/** [rev 3.53] data of bayar_komisi (decision 391): the payment, its money row ('komisi_dibayar', −neto) and the
 *  recipient's balance in the store after it. */
export interface DataBayarKomisi {
  bayar_komisi: BayarKomisiBaris;
  mutasi_uang: MutasiUangBaris;
  saldo: number;
}
/** [rev 3.53] data of batalkan_bayar_komisi (decision 392): the mirror row ('komisi_dibayar', plus, membalik_mutasi_id
 *  set) and the balance after it. */
export interface DataBatalkanBayarKomisi {
  bayar_komisi_id: string;
  mutasi_uang: MutasiUangBaris;
  saldo: number;
}
/** [rev 3.54] rincian of the refusal KOMISI_SALDO_BERUBAH of bayar_komisi (decision 413): the recipient's balance in the store now and
 *  his newest payment there that is not cancelled (as VSaldoKomisi, decision 412); both null when he has none. */
export interface RincianKomisiSaldoBerubah {
  saldo: number;
  terakhir_bayar_pada: string | null;
  terakhir_bayar_bruto: number | null;
}
/** [rev 3.54] rincian of the warning KOMISI_LEBIH_BAYAR in the answers of batalkan_nota and koreksi_nota (decision 403): the
 *  recipient of the ended nota's commission has been paid `lebih` rupiah more than his notas in the store still give. The
 *  warning's pesan already holds the name and the amount. */
export interface RincianKomisiLebihBayar {
  penerima_id: string;
  nama: string;
  lebih: number;
}
/** A fixed asset as simpan_aset_tetap and lepas_aset_tetap answer it (aset_tetap row, 8.6 (2)). */
export interface AsetTetapBaris {
  id: string;
  toko_id: string;
  nama: string;
  tanggal_perolehan: string;
  harga_perolehan: number;
  kelompok_fiskal: "1" | "2" | "3" | "4" | "bangunan_permanen" | "bangunan_tidak_permanen" | string;
  umur_komersial_bulan: number;
  metode_fiskal: "garis_lurus" | "saldo_menurun" | string;
  akumulasi_komersial_awal: number;
  akumulasi_fiskal_awal: number;
  tanggal_dilepas: string | null;
  harga_jual: number | null;
  dibuat_pada: string;
  dibuat_oleh: string;
  diubah_pada: string;
  diubah_oleh: string;
}
/** data of simpan_aset_tetap and lepas_aset_tetap: the asset, and the beli_aset / jual_aset row when one was written. */
export interface DataAsetTetap {
  aset_tetap: AsetTetapBaris;
  mutasi_uang: MutasiUangBaris | null;
}
/** A loan as simpan_pinjaman answers it (pinjaman row + sisa = saldo_awal + Σ terima − Σ bayar, 8.6 (4)). */
export interface PinjamanBaris {
  id: string;
  toko_id: string;
  pemberi: string;
  tanggal: string;
  saldo_awal: number;
  catatan: string | null;
  lunas: boolean;
  dibuat_pada: string;
  dibuat_oleh: string;
  diubah_pada: string;
  diubah_oleh: string;
  sisa: number;
}
/** data of simpan_pinjaman. */
export interface DataSimpanPinjaman {
  pinjaman: PinjamanBaris;
}
/** One version of the opening position (8.6 (5)), as simpan_saldo_awal_neraca answers it. */
export interface SaldoAwalNeraca {
  id: string;
  toko_id: string;
  versi: number;
  saldo_bank: number;
  baris: { no_baris: number; jenis: "piutang_lain" | "uang_muka" | "utang_lain" | "utang_pajak" | string; nama: string; jumlah: number }[];
}
/** data of simpan_saldo_awal_neraca. */
export interface DataSimpanSaldoAwalNeraca {
  saldo_awal_neraca: SaldoAwalNeraca;
}
/** data of setor_bank: the drawer row (−) and the bank-account row (+). */
export interface DataSetorBank {
  mutasi_uang: [MutasiUangBaris, MutasiUangBaris];
}

/** The closing summary of a drawer session (4.5 tutup_sesi_kas), printed as 'ringkasan_kas'. */
export interface RingkasanSesi {
  /** signed sum of the session's drawer rows per jenis */
  per_jenis: Record<string, number>;
  jumlah_nota: number;
  /** the notas dated that day that have not ended; a replacement made today of an earlier day's nota counts in full */
  total_penjualan: number;
  /** [rev 3.56] the totals of the notas dated before the session's day that were replaced or cancelled on it (0 when none);
   *  total_penjualan minus this is the day's net sales, as Laporan penjualan. Optional: an older answer has none. */
  nota_hari_lalu_diakhiri?: number;
  diskon: { nomor: string; jumlah: number; persetujuan_id: string | null }[];
  ongkir_disetujui: { nomor: string; ongkir: number; persetujuan_id: string }[];
  /** [rev 3.56] only the till's own kinds (never a purchase, supplier payment, office expense or payroll approval) */
  persetujuan: { id: string; jenis_aksi: string; nomor: string | null; nilai_banding: number | null; diminta_oleh: string;
    diputuskan_oleh: string; keputusan: string; cara: string; catatan: string | null; sendiri: boolean }[];
  /** jumlah is positive for money out; [rev 3.56] a cancelled commission payment ('komisi_dibayar') is a row with a negative
   *  jumlah, and `nomor` is the nota of the row (a refund; optional: an older answer has none). */
  kas_keluar: { jenis: string; jumlah: number; catatan: string | null; dibuat_oleh: string; persetujuan_id: string | null;
    utang_supplier_lama: boolean; nomor?: string | null }[];
  bayar_supplier: { supplier_nama: string; jumlah: number; referensi: string | null; dibuat_oleh: string }[];
  /** [rev 3.49] (decision 340) the drawer's transfers with the office cash: jumlah signed (plus from kas, minus to kas).
   *  Optional: a ringkasan printed before rev 3.49 has none. */
  pindah?: { jumlah: number; dari: "laci" | "kas" | "rekening"; ke: "laci" | "kas" | "rekening"; catatan: string | null; dibuat_oleh: string }[];
  koreksi_batal: { nomor: string; jenis: string; nota_pengganti: string | null; alasan: string | null }[];
  tempo_hari_ini: { nomor: string; pembeli_nama: string; jumlah: number; jatuh_tempo: string }[];
  retur_toqoo: { tabel: string; id: string; jumlah_atau_qty: string | number; catatan: string | null }[];
}
/** data of buka_sesi_kas (4.4). [rev 3.38] (decision 310) `sesi_ditutup_otomatis` is present only when this opening
 *  closed the store's session left open from an earlier day (not counted: its uang_dihitung and selisih stay null). */
export interface DataBukaSesiKas {
  sesi_kas: { id: string; toko_id: string; tanggal: string; modal_awal: number; dibuka_oleh: string; dibuka_pada: string };
  sesi_ditutup_otomatis?: { id: string; tanggal: string };
}
/** data of tutup_sesi_kas. */
export interface DataTutupSesiKas {
  sesi_kas: Record<string, unknown> & { id: string; uang_seharusnya: number; uang_dihitung: number; selisih: number };
  ringkasan: RingkasanSesi;
  antrian_cetak_id: string | null;
}

/** The data of a tempo-payment receipt (kwitansi), built by _kwitansi_json from snapshot columns. */
export interface Kwitansi {
  pembayaran_id: string;
  toko_id: string;
  tanggal: string;
  waktu: string;
  kasir_uid: string;
  kasir_nama: string;
  metode: string;
  jumlah: number;
  uang_diterima: number | null;
  kembalian: number | null;
  referensi: string | null;
  nota_id: string | null;
  piutang_awal_id: string | null;
  /** the nota's number, or the Piutang awal row's own number */
  nomor: string;
  tanggal_dokumen: string;
  jatuh_tempo: string | null;
  pelanggan_id: string;
  pembeli_nama: string;
  /** from the nota's snapshot; for Piutang awal, the store row at print time */
  toko: { nama_nota: string; alamat: string | null; npwp: string | null; telepon: string | null; rekening_bank: string | null;
    /** [rev 3.13] the brand printed above the store name (NULL = none) */
    merek: string | null };
  /** what the bill was at the start (the nota's tempo part, or the Piutang awal amount) */
  tagihan: number;
  sisa_sebelum: number;
  sisa_sesudah: number;
}
/** data of terima_pembayaran_tempo. */
export interface DataTerimaPembayaranTempo {
  pembayaran: { id: string; sisa_sesudah: number };
  kwitansi: Kwitansi;
  antrian_cetak_id: string | null;
}

// Part 2 of the cashier core (4.5): held notas, approvals, Koreksi and Batalkan.

export interface DataTahanNota {
  nota_ditahan: { id: string };
}

export interface DataLanjutkanNotaDitahan {
  nota_ditahan: { id: string; status: "dilanjutkan" | "dibuang"; nama_tahan: string; keranjang: Record<string, unknown> };
}

export interface DataMintaPersetujuan {
  permintaan_persetujuan: { id: string; jenis_aksi: string; kedaluwarsa_pada: string; nilai_banding: number; nilai_selisih: number | null };
}

export interface DataPutuskanPersetujuan {
  putusan: { id: string; permintaan_id: string; keputusan: "disetujui" | "ditolak"; sendiri: boolean };
}

export interface DataKoreksiNota {
  nota_lama: { id: string; nomor: string };
  nota_baru: NotaLengkap;
  antrian_cetak_id: string | null;
  /** the money of the old nota carried to the new one (no money moves), null when nothing was paid */
  pindahan: { jumlah: number; pembayaran_id: string } | null;
  /** tambah: a pada_nota row on the new nota; kembali: a pengembalian row on the old nota; nol: none */
  selisih: { arah: "tambah" | "kembali" | "nol"; jumlah: number; pembayaran_id: string | null };
  tugas_coretax: boolean;
}

export interface DataBatalkanNota {
  nota: { id: string; nomor: string; status: "dibatalkan" };
  pengembalian: { jumlah: number; pembayaran_id: string; metode: "tunai" | "transfer" } | null;
  tugas_coretax: boolean;
}

/** data of catat_coretax (4.5): the kejadian_nota row jenis 'coretax' it wrote, and ([rev 3.26] decision 298)
 *  whether it also opened the owner's Coretax task (the nota had already ended and had no task yet). */
export interface DataCatatCoretax {
  kejadian_nota: { id: string };
  tugas_coretax: boolean;
}

// ---- Supplier and Pembelian (4.5, 4.6, 4.7, 4.8) ---------------------------------------------------------

/** A supplier row as the actions answer it (2.3, 4.6). */
export interface SupplierBaris {
  id: string;
  nama: string;
  npwp: string | null;
  pkp: boolean | null;
  alamat: string | null;
  telepon: string | null;
  tempo_hari: number;
  harga_termasuk_ppn: boolean | null;
  ekspedisi: boolean;
  catatan: string | null;
  aktif: boolean;
  [kolom: string]: unknown;
}

/**
 * data of simpan_supplier: the row, and how many items were linked to it by their Barang K name: of both stores for the owner,
 * [rev 3.47] (decision 330) of the caller's own store for an admin.
 */
export interface DataSimpanSupplier {
  supplier: SupplierBaris;
  barang_ditautkan: number;
}

/** data of simpan_syarat_supplier: this store's terms row. */
export interface DataSimpanSyaratSupplier {
  syarat_supplier_toko: { id: string; toko_id: string; supplier_id: string; tempo_hari: number; catatan: string | null; [kolom: string]: unknown };
}

/** data of impor_supplier (4.5). Column I is never stored. */
export interface DataImporSupplier {
  laporan: {
    supplier_baru: number;
    supplier_diubah: number;
    barang_ditautkan: number;
    mirip: { baris: number; nama: string; mirip_dengan: string }[];
    npwp_15: { baris: number; nama: string; npwp: string }[];
    telepon_angka: { baris: number; nama: string; telepon: string }[];
    /** suppliers already stored that the file does not name (shown, never deactivated) */
    tidak_ada_di_berkas: { supplier_id: string; nama: string }[];
    /** Barang K supplier names still waiting for their supplier (both stores) */
    barang_belum_cocok: string[];
    peringatan: CatatanImpor[];
  };
}

/** An item's below-zero quantity settled by a purchase or reversal (4.7). */
export interface PenyelesaianStok {
  barang_id: string;
  qty: string;
  nilai_hpp: number;
}

/** A purchase as simpan_pembelian and koreksi_pembelian answer it (4.6 step 19). */
export interface PembelianLengkap {
  id: string;
  nomor_nota: string;
  tanggal: string;
  jatuh_tempo: string | null;
  harga_jual: number;
  ppn: number;
  pembulatan_pajak: number;
  total: number;
  dasar_biaya: number;
  nilai_stok: number;
  pembulatan_nilai: number;
  ppn_dapat_dikreditkan: boolean;
  sisa_utang: number;
  /** [rev 3.50] (decision 358) the purchase order this purchase realises, and each line's PO line; null when none */
  po_id: string | null;
  baris: { id: string; no_baris: number; lapisan_stok_id: string; qty_dasar: string; biaya_satuan: number; po_baris_id: string | null }[];
}

export interface DataSimpanPembelian {
  pembelian: PembelianLengkap;
  penyelesaian: PenyelesaianStok[];
  faktur_masukan_id: string | null;
  pembayaran_supplier_id: string | null;
  /** [rev 3.50] (decision 358) with po_id: the PO's status after this receipt, and whether the purchase matched it (a
   *  matching purchase of the senior or the admin saved without an approval); null without po_id. */
  po: { id: string; nomor: string; status: StatusPo; cocok: boolean } | null;
}

export interface DataCatatFakturMasukan {
  faktur_masukan: { id: string; jenis: "diterima" | "dibatalkan"; dapat_dikreditkan: boolean; kredit_efektif: boolean };
}

/** [rev 3.48] cek_faktur_masukan: the check row, and the differences the database saw (_selisih_faktur; the same as the
 *  VCekFaktur row showed). selisih_dpp and dpp_beda are null on a freight bill (no DPP of its own). */
export interface DataCekFakturMasukan {
  cek_faktur_masukan: { id: string; faktur_masukan_id: string; hasil: "cocok" | "beda"; catatan: string | null; ada_selisih: boolean };
  selisih: {
    npwp_beda: boolean; selisih_dpp: number | null; dpp_beda: boolean | null; selisih_ppn: number; ppn_beda: boolean;
    faktur_setelah_invoice: boolean;
  };
}

/** [rev 3.50] The status of a purchase order (_status_po, decision 353). */
export type StatusPo = "menunggu" | "ditolak" | "dibatalkan" | "disetujui" | "selesai" | "ditutup";
/** [rev 3.50] A purchase order as the four PO actions answer it (_po_json): quantities as text, money in rupiah. */
export interface PesananPembelianJawaban {
  id: string; nomor: string; tanggal: string; supplier_id: string; harga_termasuk_ppn: boolean; catatan: string | null;
  total: number; status: StatusPo;
  /** [rev 3.50] (decision 359) the supplier's PKP at the PO */
  supplier_pkp: boolean;
  /** [rev 3.50] (decision 360) isi: the unit's isi at the PO (qty_dasar = qty x isi) */
  baris: { id: string; urutan: number; barang_id: string; satuan_jual_id: string; qty: string; isi: string; qty_dasar: string; harga_satuan: number }[];
}
/** [rev 3.50] simpan_po, putuskan_po, batalkan_po, tutup_po: the PO after the action, and the kejadian_po row written
 *  (simpan_po: the owner's approval row, null for an admin's PO, which waits). */
export interface DataPo {
  pesanan_pembelian: PesananPembelianJawaban;
  kejadian_po_id: string | null;
}

export interface DataBatalkanPembelian {
  pembelian: { id: string; status: "dibalik" };
  pembalikan_id: string;
  /** what had been paid on it, now the supplier's credit (LEBIH_BAYAR_SUPPLIER) */
  kredit_supplier: number;
  penyelesaian: PenyelesaianStok[];
}

export interface DataKoreksiPembelian {
  pembelian_lama: { id: string; status: "dibalik" };
  pembalikan_id: string;
  pembelian_baru: DataSimpanPembelian;
  /** payments carried to the replacement */
  pindahan: number;
  /** what is left as the supplier's credit */
  kredit_supplier: number;
}

export interface DataSimpanPembagianOngkir {
  pembagian_ongkir: {
    id: string;
    jumlah: number;
    nilai_dibagi: number;
    ppn_dikreditkan: boolean;
    pembulatan_nilai: number;
    jatuh_tempo: string | null;
    sisa_utang: number;
    baris: { baris_pembelian_id: string; bobot: string; bagian: number; ongkir_satuan: number; modal: number }[];
  };
  pembayaran_supplier_id: string | null;
}

export interface DataBatalkanPembagianOngkir {
  pembagian_ongkir: { id: string; status: "dibalik" };
  pembalikan_id: string;
  kredit_supplier: number;
}

export interface DataKaitkanKasPembelian {
  alokasi_utang_supplier: { id: string; jumlah: number };
  sisa_utang: number;
}

export interface DataBayarSupplier {
  /** null for a credit-only move (jumlah 0) */
  pembayaran_supplier: { id: string; jumlah: number; tempat: "laci" | "rekening" } | null;
  mutasi_uang_id: string | null;
  tagihan: { id: string; sisa_sesudah: number }[];
}

export interface DataBatalkanPembayaranSupplier {
  pembayaran_supplier: { id: string; membalik_pembayaran_id: string; jumlah: number; tempat: "laci" | "rekening" };
  mutasi_uang_id: string | null;
  tagihan: { id: string; sisa_sesudah: number }[];
}

export interface DataPutuskanPpnMasukan {
  keputusan_ppn_masukan: { id: string; jenis: "dibebankan" | "dikreditkan" | "pembalikan"; jumlah: number; kredit_efektif: boolean };
}

// ---- the rest of the cashier core (4.5): paper nota, stock adjustment, opening load ----

/** data of simpan_nota_kertas: the saved nota (asal 'kertas'), as simpan_nota answers it. */
export type DataSimpanNotaKertas = DataSimpanNota;

/** One part of a saved two-store cart, in the order of DataSimpanKeranjang.nota: its print-list id and its own warnings. */
export interface BagianKeranjangTersimpan {
  toko_id: string;
  antrian_cetak_id: string | null;
  peringatan: Peringatan[];
}

/** data of simpan_keranjang: the two notas in ascending toko_id, and per part (same order) its print-list id and
 * warnings. The envelope's peringatan is both parts' warnings, in the same order. */
export interface DataSimpanKeranjang {
  keranjang_id: string;
  nota: [NotaLengkap, NotaLengkap];
  bagian: [BagianKeranjangTersimpan, BagianKeranjangTersimpan];
}

/** data of sesuaikan_stok: the movements written; biaya_satuan and nilai only when the caller is pemilik. */
export interface DataSesuaikanStok {
  mutasi_stok: { id: string; qty: string; terbuka: boolean; biaya_satuan?: number; nilai?: number }[];
}

/** data of muat_saldo_awal: the batch row (total_qty for a stok batch only; sesi_kas_id for modal_awal only). */
export interface DataMuatSaldoAwal {
  batch: {
    id: string;
    jenis: "stok" | "piutang_awal" | "modal_awal";
    nomor_batch: string;
    jumlah_baris: number;
    total_qty: string | null;
    total_nilai: number;
    sesi_kas_id: string | null;
  };
}

// ---- the stock count and the count links (4.9, 7.6) ----

export type StatusOpname = "dibuka" | "ditutup" | "disetujui" | "dibatalkan";

/** data of mulai_opname. */
export interface DataMulaiOpname {
  stok_opname: { id: string; jenis: "stok" | "awal"; lengkap: boolean; area: string[]; judul: string; tanggal: string };
}

/** data of buat_tautan_hitung: no code (the function buatTautanHitung adds the link to its own reply). */
export interface DataBuatTautanHitung {
  tautan_hitung: { id: string; nama_penghitung: string; area: string[]; kedaluwarsa_pada: string };
}

/** data of tarik_tautan_hitung. */
export interface DataTarikTautanHitung {
  tautan_hitung: { id: string; ditarik_pada: string };
}

/** data of buka_tautan_hitung: no item list, no price, no stock. [rev 3.12] (decision 261) `stok_opname_id` (the
 *  link's count) and `hitung_ulang` (the link's recount flag) let the page offer kept rows of the same count only. */
export interface DataBukaTautanHitung {
  tautan: { id: string; nama_penghitung: string; area: string[]; kedaluwarsa_pada: string; toko_nama: string; judul: string;
    stok_opname_id: string; hitung_ulang: boolean };
}

/** data of kirim_hitung (warning WAKTU_PONSEL_DISESUAIKAN {jumlah_baris} when rows were clamped). */
export interface DataKirimHitung {
  tautan_hitung_id: string;
  jumlah_baris: number;
  diterima_pada: string;
}

/** [rev 3.21] (decision 291) data of kirim_hitung_pc: the internal count link of this call (one per call), the
 *  areas it holds (the rows' areas, in the count's order) and the server's time stamped on every row. No stock. */
export interface DataKirimHitungPc {
  tautan_hitung_id: string;
  stok_opname_id: string;
  area: string[];
  jumlah_baris: number;
  diterima_pada: string;
}

/** data of tutup_hitung_opname and batalkan_opname. */
export interface DataStatusOpname {
  stok_opname: { id: string; status: StatusOpname };
}
export type DataTutupHitungOpname = DataStatusOpname;
export type DataBatalkanOpname = DataStatusOpname;

/** One approved item (hasil_opname); qty_sistem, selisih and nilai_selisih are null on an opening count. */
export interface HasilOpnameBaris {
  barang_id: string;
  kode: string;
  nama: string;
  qty_hitung: string;
  qty_sistem: string | null;
  selisih: string | null;
  nilai_selisih: number | null;
  sumber: "dihitung" | "tidak_dihitung_nol";
  waktu_acuan: string;
}

/** data of setujui_opname. */
export interface DataSetujuiOpname {
  stok_opname: { id: string; status: "disetujui" };
  ringkasan: {
    barang_dihitung: number;
    barang_selisih: number;
    qty_plus: string;
    qty_minus: string;
    /** null on an opening count */
    nilai_plus: number | null;
    nilai_minus: number | null;
    nilai_selisih: number | null;
  };
  hasil: HasilOpnameBaris[];
  /** items whose stock moved between their area times (review R-E20); qty = the units that went out */
  terjual_di_antara: { barang_id: string; kode: string; qty: string }[];
  /** a full opening count: the active items with no row, left at zero */
  belum_dihitung: { barang_id: string; kode: string; nama: string }[];
  /** [rev 3.10] (decision 247) the count's areas the owner declared empty, trimmed, in payload order */
  area_kosong: string[];
}
