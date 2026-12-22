// Row rules (spec 2.1 rules 2 and 8, 2.3, 0040_cek.sql): every _cek_<t> accepts the valid rows of the
// world (dunia.ts) and refuses each invalid case with PT422 'ATURAN:<tabel>:<aturan>'. One case per rule
// at least; a meta-test reads 0040_cek.sql and fails if any ATURAN literal has no case here.
// Each case runs inside pos.rutin (as a routine would), in a transaction that is rolled back.
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AKAR } from "../../tools/lib/koneksi.mjs";
import {
  AT1, AT2, B1, B2, B3, B5, BARIS, BN2, BP, BP2, BS, type Baris, C1, FM2, HEX, HO2, KB2, KP3, L1, L3, MS1, MS2, MS3, MU1, MU2, N1, N3, P2, PA1, PJ1,
  PANJANG, PBL1, PBL2, PBL4, PBL5, PBLR, PO2, POR, PPM, PPM2, PSN1, PSU1, BPS2, PU1, MU17, MU18, S1, S2, SJ3, SJ4, SJ5, SJ6, SK1, SK3, SO2, T2, TGL, U1, UMUM, W, W2,
  KRY2, MU20, SLG1, SLG2, BKM1, BKM2, MU22, N4,
  bangunDunia, dalamCoba, galat, id, perbarui, sisip,
} from "./dunia.ts";
import { type DbUji, PERAN_PENULIS_UJI, siapkanDbUji } from "./hitung-bantu.ts";

interface Kasus {
  dari: string; // a named world row
  aturan: string;
  ubah: Baris; // columns changed from that row (an INSERT of the changed row, or an UPDATE of the row)
  update?: boolean;
}
const k = (dari: string, aturan: string, ubah: Baris, update = false): Kasus => ({ dari, aturan, ubah, update });
const ACAK = id(990); // an id no row has

export const KASUS: Kasus[] = [
  // toko
  k("T1", "kode", { kode: "cv" }),
  k("T1", "nama", { nama: "" }),
  k("T1", "nama_nota", { nama_nota: PANJANG(101) }),
  k("T1", "npwp", { npwp: "12345" }),
  k("T1", "alamat", { alamat: PANJANG(251) }),
  k("T1", "telepon", { telepon: PANJANG(41) }),
  k("T1", "rekening_bank", { rekening_bank: PANJANG(201) }),
  k("T1", "merek_cetak", { merek_cetak: PANJANG(31) }),
  k("T1", "merek_cetak", { merek_cetak: "Contoh\nHPL" }),
  k("T1", "merek_cetak", { merek_cetak: "Contoh\rHPL" }),
  k("T1", "pesan_nota", { pesan_nota: PANJANG(301) }),
  k("T1", "pesan_nota", { pesan_nota: "1\n2\n3\n4\n5\n6" }),
  k("T1", "pesan_nota", { pesan_nota: "Baris satu\r\nBaris dua" }),
  k("T1", "awalan_nota", { awalan_nota: "C" }),
  k("T1", "modal_awal_default", { modal_awal_default: 100000001 }),
  k("T1", "batas_persetujuan_senior", { batas_persetujuan_senior: -1 }),
  k("T1", "batas_kas_keluar_bebas", { batas_kas_keluar_bebas: -1 }),
  k("T1", "batas_diskon_bebas", { batas_diskon_bebas: 9000000000001 }),
  k("T1", "batas_diskon_bebas_persen", { batas_diskon_bebas_persen: 101 }),
  k("T1", "batas_diskon_bebas_persen", { batas_diskon_bebas_persen: -1 }),
  k("T1", "batas_ongkir_bebas", { batas_ongkir_bebas: 100000001 }),
  k("T1", "ongkir_cepat", { ongkir_cepat: 100000001 }),
  k("T1", "ongkir_cepat", { ongkir_cepat: -1 }),
  k("T1", "stok_minus", { stok_minus: "bebas" }),
  k("T1", "salinan_cetak", { salinan_cetak: 0 }),
  k("T1", "kunci_layar_menit", { kunci_layar_menit: 61 }),
  k("T1", "awalan_terkunci", { awalan_nota: "CX" }, true),
  k("T1", "mulai_jual_terkunci", { mulai_jual: "2027-01-06" }, true),
  // pengaturan_pajak
  k("P1", "tarif_ppn_bp", { tarif_ppn_bp: 10001 }),
  k("P1", "dpp_pembilang", { dpp_pembilang: 0 }),
  k("P1", "dpp_penyebut", { dpp_penyebut: 10 }), // < dpp_pembilang
  k("P1", "dpp_penyebut", { dpp_penyebut: 1001 }), // out of 1..1000
  k("P1", "aturan_pembulatan", { aturan_pembulatan: "bebas" }),
  k("P1", "dasar_ppn_faktur", { dasar_ppn_faktur: "x" }),
  k("P1", "dasar_ppn_eceran", { dasar_ppn_eceran: "x" }),
  k("P1", "komisi_dasar_persen", { komisi_dasar_persen: 101 }),
  k("P1", "komisi_tarif_bp", { komisi_tarif_bp: -1 }),
  k("P1", "komisi_kode_objek", { komisi_kode_objek: PANJANG(21) }),
  k("P1", "kode_transaksi_default", { kode_transaksi_default: "4" }),
  k("P3", "surut_persetujuan", { persetujuan_id: null }),
  k("P3", "surut_alasan", { catatan: "   " }),
  k("P1", "persetujuan_tanpa_surut", { persetujuan_id: ACAK }),
  k("P1", "berlaku_lampau", { berlaku_mulai: "2026-12-30" }),
  // pengguna, keanggotaan_toko, penghitung_nota
  k("U1", "uid", { uid: "" }),
  k("U1", "nama", { nama: PANJANG(61) }),
  k("KT1", "peran", { peran: "bos" }),
  k("PN1", "nomor_awal", { nomor_terakhir: 2 }),
  k("PN1", "nomor_berikut", { nomor_terakhir: 3 }, true),
  // barang
  k("B1", "kode", { kode: "BRG 1" }),
  k("B1", "kode_kunci", { kode_kunci: "BRG-1" }),
  k("B1", "nama", { nama: "" }),
  k("B1", "kategori", { kategori: PANJANG(41) }),
  k("B1", "merek", { merek: PANJANG(41) }),
  k("B1", "merek", { merek: "" }),
  k("B1", "satuan_dasar", { satuan_dasar: "" }),
  k("B1", "tebal_mm", { tebal_mm: 201 }),
  k("B1", "ukuran_lembar", { ukuran_lembar: PANJANG(41) }),
  k("B1", "volume_m3", { volume_m3: 0 }),
  k("B1", "stok_minimum", { stok_minimum: 1.5 }),
  k("B1", "supplier_utama_dua", { supplier_utama_tertunda: "Pemasok Lain" }),
  k("B3", "supplier_utama_tertunda", { supplier_utama_tertunda: PANJANG(101) }),
  k("B1", "kode_barang_djp", { kode_barang_djp: PANJANG(21) }),
  k("B1", "satuan_dasar_terkunci", { satuan_dasar: "pcs" }, true),
  k("B3", "satuan_dasar_isi", { satuan_dasar: "roll" }, true), // SJ5 'roll' has isi 25
  // [rev 3.28] the twin (decision 300); the world pair is B5 (store 2) -> B4 (CV)
  k("B1", "kembaran_diri", { kembaran_id: B1 }, true),
  k("B1", "kembaran_toko", { kembaran_id: B3 }, true), // B3 is a CV item too
  k("B3", "kembaran_satuan", { kembaran_id: B2 }, true), // meter (fractions on) -> lembar (whole)
  k("B5", "kembaran_satuan", { satuan_dasar: "dus" }, true), // the twin B4 stays lembar
  k("B4", "kembaran_satuan", { qty_pecahan_boleh: true }, true), // B5 names B4 and stays whole
  k("B1", "kembaran_berantai", { kembaran_id: B5 }, true), // B5 has a twin of its own
  k("B4", "kembaran_berantai", { kembaran_id: B2 }, true), // B4 is B5's twin
  // barang_toqoo
  k("BT1", "kode_toqoo", { kode_toqoo: "   " }),
  k("BT1", "kode_kunci", { kode_kunci: "TQ-001" }),
  k("BT1", "nama_toqoo", { nama_toqoo: PANJANG(101) }),
  // satuan_jual
  k("SJ2", "toko_barang", { toko_id: T2 }),
  k("SJ2", "satuan", { satuan: "Dus" }),
  k("SJ2", "isi", { isi: 0 }),
  k("SJ2", "isi_satuan_dasar", { satuan: "lembar", isi: 2 }),
  k("SJ2", "kode_satuan_djp", { kode_satuan_djp: PANJANG(21) }),
  k("SJ2", "urutan", { urutan: 0 }),
  // harga
  k("H1", "barang_satuan", { satuan_jual_id: SJ3 }),
  k("H1", "toko_barang", { toko_id: T2 }),
  k("H1", "tingkat", { tingkat: "grosir" }),
  k("H1", "harga", { harga: -1 }),
  k("H1", "standar_wajib", { harga: null }),
  k("H1", "sumber", { sumber: "toqoo" }),
  // pelanggan
  k("C1", "umum_tetap", { nama: "Umum Baru" }, true), // dari C1 only for the column list; the key is the Umum row
  k("C2", "umum", { jenis: "umum" }),
  k("C2", "kode", { kode: "PLG 2" }),
  k("C2", "kode_kunci", { kode_kunci: "PLG-2" }),
  k("C2", "nama", { nama: "" }),
  k("C2", "telepon", { telepon: PANJANG(41) }),
  k("C2", "alamat", { alamat: PANJANG(251) }),
  k("C2", "jenis", { jenis: "grosir" }),
  k("C2", "orang_badan", { orang_badan: "lainnya" }),
  k("C2", "jenis_identitas", { jenis_identitas: "sim" }),
  k("C2", "identitas_tanpa_jenis", { nomor_identitas: "123" }),
  k("C2", "nomor_identitas", { jenis_identitas: "nik", nomor_identitas: "123" }),
  k("C2", "jenis_nota_biasa", { jenis_nota_biasa: "kwitansi" }),
  k("C1", "faktur_identitas", { alamat: " " }),
  k("C2", "komisi_identitas", { terima_komisi: true }),
  k("C2", "catatan_kasir", { catatan_kasir: PANJANG(201) }),
  // syarat_pelanggan_toko
  k("SP1", "umum", { pelanggan_id: UMUM }),
  k("SP1", "tingkat_harga", { tingkat_harga: "grosir" }),
  k("SP1", "limit_tempo", { limit_tempo: -1 }),
  k("SP1", "lama_tempo_hari", { lama_tempo_hari: 0 }),
  // piutang_awal
  k("PA1", "umum", { pelanggan_id: UMUM }),
  k("PA1", "nomor_asal", { nomor_asal: "" }),
  k("PA1", "jatuh_tempo", { jatuh_tempo: "2026-10-31" }),
  k("PA1", "jumlah", { jumlah: 0 }),
  k("PA1", "catatan", { catatan: PANJANG(251) }),
  k("PA1", "batch", { batch_saldo_awal_id: BS }),
  // nota
  k("N1", "asal", { asal: "impor" }),
  k("N1", "asal_kasir", { nomor_urut: null }),
  k("N2", "asal_pengganti", { mengganti_nota_id: null }),
  k("N4", "asal_kertas", { nomor_kertas: null }),
  k("N1", "tanggal", { tanggal: "2027-01-04" }),
  k("N4", "tanggal_kertas", { tanggal: "2027-01-06" }),
  k("N1", "nomor", { nomor: "" }),
  k("N1", "sesi_toko", { sesi_kas_id: SK3 }), // store 2's drawer on a CV nota
  k("N2", "mengganti", { mengganti_nota_id: N3 }),
  k("N1", "kasir_nama", { kasir_nama: " " }),
  k("N1", "jenis_nota", { jenis_nota: "kwitansi" }),
  k("N3", "faktur_non_pkp", { jenis_nota: "faktur_pajak" }),
  k("N1", "kode_transaksi", { kode_transaksi: "AB" }),
  k("N1", "tingkat_harga", { tingkat_harga: "grosir" }),
  k("N1", "pengaturan_toko", { pengaturan_pajak_id: P2 }),
  k("N1", "pengaturan_salinan", { tarif_ppn_bp: 1100 }),
  k("N1", "subtotal", { subtotal: -1 }),
  k("N1", "diskon", { diskon: 20000 }),
  k("N1", "ongkir", { ongkir: -1 }),
  k("N1", "total", { total: 11000 }),
  k("N1", "total_positif", { subtotal: 0, total: 0, harga_jual: 0, ppn: 0, dpp_nilai_lain: 0 }),
  k("N1", "pajak", { ppn: 1000 }),
  k("N1", "pajak_negatif", { harga_jual: 11200, ppn: -100 }),
  k("N3", "non_pkp", { harga_jual: 10000, ppn: 1100 }),
  k("N1", "komisi_pasangan", { komisi_jumlah: 500 }),
  k("N1", "komisi_jumlah", { komisi_penerima_id: C1, komisi_jumlah: 0 }),
  k("N1", "jatuh_tempo", { jatuh_tempo: "2027-01-04" }),
  k("N1", "pembeli", { pembeli_nama: "" }),
  k("N1", "catatan", { catatan: PANJANG(201) }),
  // baris_nota
  k("BN1", "toko_nota", { toko_id: T2 }),
  k("BN1", "no_baris", { no_baris: 0 }),
  k("BN1", "jenis_baris", { jenis_baris: "jasa" }),
  k("BN1", "baris_barang", { isi: null }),
  k("BN1", "barang_toko", { barang_id: B2, satuan_jual_id: SJ3 }),
  k("BN1", "satuan_barang", { satuan_jual_id: SJ4 }),
  k("BN1", "sumber_harga", { sumber_harga: "ongkir" }),
  k("BN1", "isi", { isi: 0 }),
  k("BN1", "qty_dasar", { qty_dasar: 2 }),
  // the quantity rule (2.1 rule 7): B1's switch is off, B3 (meter) has it on
  k("BN1", "qty_bulat", { qty: 0.5, qty_dasar: 0.5 }),
  k("BN1", "qty_bulat", { satuan_jual_id: SJ6, satuan: "setengah", isi: 0.5, qty: 1, qty_dasar: 0.5 }), // decision 151
  k("BN3", "qty_pecahan", { qty: 2.25, qty_dasar: 2.25 }),
  k("BN2", "baris_ongkir", { qty_dasar: 1 }),
  k("BN1", "qty", { qty: 0, qty_dasar: 0 }),
  k("BN1", "nama_barang", { nama_barang: " " }),
  k("BN1", "harga_satuan", { harga_satuan: -1 }),
  k("BN1", "bruto", { bruto: 11000 }),
  k("BN1", "diskon_bagian", { diskon_bagian: -1 }),
  k("BN1", "jumlah", { jumlah: 11000 }),
  k("BN1", "pajak", { ppn: 1000 }),
  k("BN1", "tingkat_dipakai", { tingkat_dipakai: "grosir" }),
  // pembayaran
  k("PB1", "jenis", { jenis: "titipan" }),
  k("PB1", "metode", { metode: "qris" }),
  k("PB2", "tempo", { metode: "tempo" }),
  k("PB1", "pindahan_metode", { metode: "pindahan", sesi_kas_id: null }),
  k("PB1", "jumlah", { jumlah: 0 }),
  k("PB1", "tanggal", { tanggal: "2027-01-04" }),
  k("PB1", "tanggal", { waktu: "2027-01-05T17:00:00.000Z" }), // 00:00 WIB of 6 Jan
  k("PB1", "dokumen", { piutang_awal_id: PA1 }),
  k("PB2", "dokumen_nota", { jenis: "pengembalian" }),
  k("PB1", "toko_dokumen", { toko_id: T2 }),
  k("PB1", "sesi_tunai", { sesi_kas_id: null }),
  k("PB1", "sesi_toko", { sesi_kas_id: SK3 }),
  k("PB2", "uang_tunai", { uang_diterima: 20000 }),
  k("PB1", "kembalian", { kembalian: 100 }),
  k("PB2", "referensi", { referensi: PANJANG(101) }),
  k("PB1", "nota_asal", { nota_asal_id: N1 }),
  k("PB3", "pindahan", { referensi: "TRF" }),
  k("PB1", "kasir_nama", { kasir_nama: "" }),
  // kejadian_nota
  k("KN1", "jenis", { jenis: "dihapus" }),
  k("KN1", "toko_nota", { toko_id: T2 }),
  k("KN2", "nota_akhir", { nota_akhir: id(212) }),
  k("KN1", "nota_pengganti", { nota_pengganti_id: null }),
  k("KN1", "alasan", { alasan: " " }),
  k("KN2", "coretax", { coretax_tanggal: null }),
  k("KN3", "tugas_coretax", { coretax_status: "selesai" }),
  k("KN1", "coretax_kolom", { coretax_status: "x" }),
  k("KN1", "tanggal", { tanggal: "2027-01-06" }),
  // nota_ditahan
  k("NT2", "sudah_selesai", { status: "dibuang" }, true),
  k("NT1", "nama_tahan", { nama_tahan: "" }),
  k("NT1", "muatan", { muatan: [] }),
  k("NT1", "status", { status: "hilang" }),
  k("NT1", "status_awal", { status: "dibuang", selesai_pada: W2, selesai_oleh: U1 }),
  k("NT1", "selesai", { selesai_oleh: U1 }),
  // lapisan_stok
  k("L1", "toko_barang", { toko_id: T2 }),
  k("L1", "qty_masuk", { qty_masuk: 0, qty_sisa: 0 }),
  k("L1", "qty_sisa", { qty_sisa: 11 }),
  k("L1", "qty_sisa_awal", { qty_sisa: 5 }),
  k("L1", "biaya_satuan", { biaya_satuan: -1 }),
  k("L1", "biaya_tambahan", { biaya_tambahan: -1 }),
  k("L1", "biaya_tambahan_awal", { biaya_tambahan: 100 }),
  k("L1", "sumber", { sumber: "retur_jual" }),
  k("L2", "batch", { batch_saldo_awal_id: BS }),
  // mutasi_stok
  k("MS1", "jenis", { jenis: "retur_jual" }),
  k("MS1", "toko_barang", { toko_id: T2 }),
  k("MS1", "qty", { qty: 0, nilai: 0 }),
  k("MS1", "tanggal", { tanggal: "2027-01-04" }),
  k("MS1", "tanggal", { waktu: "2027-01-05T17:00:00.000Z" }),
  k("MS1", "biaya_satuan", { biaya_satuan: -1 }),
  k("MS1", "nilai", { nilai: 80001 }),
  k("MS1", "lapisan_terbuka", { terbuka: true }),
  k("MS1", "lapisan_barang", { barang_id: B3 }),
  k("MS1", "biaya_sementara", { biaya_sementara: true }),
  k("MS1", "retur_toqoo", { retur_toqoo: true }),
  k("MS2", "penjualan", { qty: 1, nilai: 8000 }),
  k("MS1", "saldo_awal", { batch_saldo_awal_id: null }),
  k("MS5", "pembelian", { baris_pembelian_id: null }),
  k("MS5", "balik_pembelian", { jenis: "balik_pembelian" }),
  k("MS6", "opname", { hasil_opname_id: null }),
  k("MS8", "pindah_lapisan", { baris_pembelian_id: null }),
  k("MS6", "hasil_opname", { hasil_opname_id: HO2 }), // a count result of another item
  k("MS5", "baris_pembelian", { baris_pembelian_id: ACAK }),
  k("MS1", "batch", { batch_saldo_awal_id: BP }), // a piutang_awal batch
  k("MS2", "batch", { batch_saldo_awal_id: BS }), // a stock batch on a sale
  k("MS2", "toko_nota", { nota_id: N3 }),
  k("MS2", "baris_nota", { baris_nota_id: BN2 }),
  k("MS4", "membalik", { membalik_mutasi_id: MS1 }),
  k("MS1", "alasan", { alasan: PANJANG(201) }),
  // sesi_kas
  k("SK2", "sudah_ditutup", { catatan_tutup: "ubah" }, true),
  k("SK1", "modal_awal", { modal_awal: -1 }),
  k("SK1", "tanggal", { tanggal: "2027-01-06" }),
  k("SK1", "batch", { batch_saldo_awal_id: BS }),
  k("SK1", "terbuka", { toko_terbuka: null }),
  k("SK2", "tutup", { selisih: 0 }),
  // [rev 3.38] (decision 310) only an automatic close leaves the count empty; an automatic close holds no count
  k("SK2", "tutup", { uang_dihitung: null, selisih: null }), // a manual close without a count
  k("SK2", "tutup", { uang_dihitung: 499000, selisih: null }), // a manual close without its difference
  k("SK2", "tutup", { tutup_otomatis: true }), // automatic, but counted (uang_dihitung 499000, selisih -1000)
  k("SK2", "tutup", { tutup_otomatis: true, uang_dihitung: null }), // automatic with a difference left
  k("SK2", "tutup", { tutup_otomatis: true, selisih: null }), // automatic with a count left
  k("SK2", "tutup", { tutup_otomatis: true, uang_dihitung: null, selisih: null, uang_seharusnya: null }), // no expected drawer
  k("SK1", "terbuka", { tutup_otomatis: true }), // an open session is never flagged
  // mutasi_uang
  k("MU1", "tempat", { tempat: "brankas" }),
  k("MU1", "sesi_laci", { sesi_kas_id: null }),
  k("MU1", "sesi_toko", { sesi_kas_id: SK3 }),
  k("MU2", "jenis", { jenis: "deposit" }),
  k("MU1", "jumlah", { jumlah: 0 }),
  k("MU1", "tanggal", { tanggal: "2027-01-04" }),
  k("MU2", "tanda", { jumlah: 5000 }),
  k("MU4", "bayar_supplier", { jumlah: -40000 }),
  k("MU2", "pembayaran_supplier", { pembayaran_supplier_id: PSU1 }),
  k("MU3", "pembelian_tunai_laci", { tempat: "rekening", sesi_kas_id: null }),
  k("MU2", "utang_supplier_lama", { utang_supplier_lama: true }),
  k("MU2", "retur_toqoo", { retur_toqoo: true }),
  k("MU1", "toko_dokumen", { nota_id: N3 }),
  k("MU2", "catatan", { catatan: PANJANG(201) }),
  // permintaan_aksi
  k("PQ1", "belum_diproses", { hasil: null }),
  k("PQ1", "hasil", { hasil: "aneh" }),
  k("PQ1", "kunci_tetap", { kunci_tetap: null }),
  k("PQ1", "jalur", { jalur: "Z" }),
  // permintaan_persetujuan
  k("PPM", "jenis_baris", { jenis_baris: "tanya" }),
  k("PPM", "jenis_aksi", { jenis_aksi: "hapus" }),
  k("PPM", "toko_nota", { nota_id: N3 }),
  k("PPM", "minta", { keputusan: "disetujui" }),
  k("PPP", "rujukan_minta", { permintaan_id: PPM2, kunci_putusan: PPM2 }),
  k("PPP", "putusan", { cara: "telepon" }),
  k("PPD", "dipakai", { kunci_putusan: PPM }),
  k("PPM", "alasan", { alasan: PANJANG(201) }),
  k("PPM", "catatan", { catatan: PANJANG(201) }),
  k("PPP2", "catatan_tempo_lewat", { catatan: null }),
  // log_audit, daftar_galat
  k("LA1", "kosong", { uid: "" }),
  k("LA1", "jalur", { jalur: "Z" }),
  k("DG1", "jenis", { jenis: "info" }),
  k("DG1", "kosong", { pesan: "" }),
  k("DG1", "jalur", { jalur: "Z" }),
  // antrian_cetak
  k("AC2", "sudah_selesai", { status: "dibatalkan" }, true),
  k("AC1", "jenis_dokumen", { jenis_dokumen: "surat" }),
  k("AC1", "dokumen", { nota_id: null }),
  k("AC1", "toko_dokumen", { toko_id: T2 }),
  k("AC1", "salinan", { salinan: 6 }),
  k("AC1", "perangkat", { perangkat: PANJANG(41) }),
  k("AC1", "status", { status: "hilang" }),
  k("AC1", "status_awal", { status: "dibatalkan" }),
  k("AC1", "dicetak", { dicetak_oleh: U1 }),
  // batch_saldo_awal
  k("BS", "jenis", { jenis: "utang_awal" }),
  k("BS", "nomor_batch", { nomor_batch: "" }),
  k("BS", "jumlah_baris", { jumlah_baris: -1 }),
  k("BS", "total_qty", { total_qty: null }),
  k("BS", "total_nilai", { total_nilai: -1 }),
  k("BS", "berkas_sha256", { berkas_sha256: "ABC" }),
  // supplier, syarat_supplier_toko
  k("S1", "nama", { nama: " Supplier Uji" }),
  k("S1", "nama_kunci", { nama_kunci: "Supplier Uji" }),
  k("S1", "npwp", { npwp: "123" }),
  k("S1", "alamat", { alamat: PANJANG(201) }),
  k("S1", "telepon", { telepon: PANJANG(41) }),
  k("S1", "tempo_hari", { tempo_hari: 366 }),
  k("S1", "catatan", { catatan: PANJANG(201) }),
  k("SS1", "tempo_hari", { tempo_hari: -1 }),
  k("SS1", "catatan", { catatan: PANJANG(201) }),
  // pembelian
  k("PBL1", "jenis", { jenis: "retur" }),
  k("PBL1", "nomor_nota", { nomor_nota: "", nomor_nota_kunci: "" }),
  k("PBL1", "nomor_nota_kunci", { nomor_nota_kunci: "INV-001" }),
  k("PBL1", "cara_bayar", { cara_bayar: "kredit" }),
  k("PBL1", "tanggal", { tanggal: "2027-01-04" }),
  k("PBL1", "tanggal_terima", { tanggal_terima: "2027-01-06" }),
  k("PBL1", "jatuh_tempo", { jatuh_tempo: "2027-01-03" }),
  k("PBL2", "jatuh_tempo_tunai", { jatuh_tempo: "2027-01-10" }),
  k("PBL1", "ppn_dapat_dikreditkan", { ppn_dapat_dikreditkan: false }),
  k("PBL1", "non_pkp", { supplier_pkp: false, ppn_dapat_dikreditkan: false }),
  k("PBL1", "total", { total: 110000 }),
  k("PBL1", "dasar_biaya", { dasar_biaya: 111000 }),
  k("PBL1", "pembulatan_nilai", { nilai_stok: 99999 }),
  k("PBL1", "pengaturan_toko", { pengaturan_pajak_id: P2 }),
  k("PBL1", "alasan", { alasan: PANJANG(201) }),
  k("PBL1", "catatan", { catatan: PANJANG(201) }),
  k("PBL1", "membalik", { membalik_pembelian_id: PBL2 }),
  k("PBL1", "jumlah", { harga_jual: 0, ppn: 0, dpp_nilai_lain: 0, total: 0, dasar_biaya: 0, nilai_stok: 0 }),
  k("PBL1", "mengganti", { mengganti_pembelian_id: PBL1 }),
  k("PBLR", "pembalikan", { supplier_id: S2 }),
  k("PBLR", "alasan_wajib", { alasan: " " }),
  k("PBLR", "mengganti", { mengganti_pembelian_id: PBL2 }),
  // baris_pembelian
  k("BP1", "pembelian", { pembelian_id: PBLR }),
  k("BP1", "barang_toko", { barang_id: B2 }),
  k("BP1", "satuan_barang", { satuan_jual_id: SJ4 }),
  k("BP1", "no_baris", { no_baris: 0 }),
  k("BP1", "salinan", { kode_barang: "" }),
  k("BP1", "qty", { qty: 0 }),
  k("BP1", "qty_dasar", { qty_dasar: 11 }),
  k("BP1", "qty_bulat", { qty: 0.5, qty_dasar: 0.5 }),
  k("BP1", "qty_bulat", { satuan_jual_id: SJ6, satuan: "setengah", isi: 0.5, qty: 1, qty_dasar: 0.5 }),
  k("BP1", "qty_pecahan", { barang_id: B3, satuan_jual_id: SJ4, satuan: "meter", qty: 2.25, qty_dasar: 2.25 }),
  k("BP1", "harga_satuan", { harga_satuan: -1 }),
  k("BP1", "jumlah", { jumlah: 110000 }),
  k("BP1", "non_pkp", { pembelian_id: PBL4 }),
  k("BP1", "pajak", { ppn: 10000 }),
  k("BP1", "pajak", { pembelian_id: PBL5 }), // excluding PPN: harga_jual must equal jumlah
  k("BP1", "pembulatan", { harga_jual: 99998, pembulatan: 2 }),
  k("BP1", "pajak_negatif", { harga_jual: 111100, ppn: -100 }),
  k("BP1", "dasar_biaya", { dasar_biaya: 99999 }),
  k("BP1", "biaya_satuan", { biaya_satuan: 9999 }),
  k("BP1", "pembulatan_nilai", { pembulatan_nilai: 1 }),
  k("BP1", "lapisan", { lapisan_stok_id: L1 }),
  // faktur_masukan
  k("FM1", "dokumen", { pembelian_id: null }),
  k("FM1", "dokumen_toko", { toko_id: T2 }),
  k("FM1", "dokumen_toko", { pembelian_id: PBLR }), // a reversal is not a document of its own
  k("FM1", "jenis", { jenis: "hilang" }),
  k("FM1", "tanggal", { tanggal: "2027-01-04" }),
  k("FM1", "dpp_ppn", { dpp: -1 }),
  k("FM1", "alasan", { alasan: PANJANG(201) }),
  k("FM1", "nomor_faktur", { nomor_faktur: "04-001" }),
  k("FM1", "tanggal_faktur", { tanggal_faktur: "2027-01-06" }),
  k("FM1", "pkp_pembeli_pada_faktur", { pkp_pembeli_pada_faktur: false }),
  k("FM2", "alasan_wajib", { alasan: "" }),
  k("FM1", "dapat_dikreditkan", { dapat_dikreditkan: false }),
  // pembagian_ongkir
  k("PO1", "jenis", { jenis: "retur" }),
  k("PO1", "nomor_tagihan", { nomor_tagihan: "" }),
  k("PO1", "metode", { metode: "berat" }),
  k("PO1", "cara_bayar", { cara_bayar: "kredit" }),
  k("PO1", "tanggal", { tanggal: "2027-01-04" }),
  k("PO1", "jatuh_tempo", { jatuh_tempo: "2027-01-03" }),
  k("PO1", "nilai_dibagi", { nilai_dibagi: 9000 }),
  k("PO1", "alasan", { alasan: PANJANG(201) }),
  k("PO1", "catatan", { catatan: PANJANG(201) }),
  k("PO1", "ekspedisi", { supplier_id: S1 }),
  k("PO1", "membalik", { membalik_pembagian_id: PO2 }),
  k("PO1", "jumlah", { jumlah: 0, nilai_dibagi: 0 }),
  k("PO1", "ppn_tertera", { ppn_tertera: 20000 }),
  k("PO1", "ppn_dikreditkan", { ppn_dikreditkan: true }),
  k("POR", "pembalikan", { supplier_id: S1 }),
  k("POR", "alasan_wajib", { alasan: "" }),
  // baris_pembagian_ongkir
  k("BO1", "pembagian", { pembagian_ongkir_id: POR }),
  k("BO1", "toko_baris", { baris_pembelian_id: id(991) }),
  k("BO1", "lapisan", { lapisan_stok_id: L3 }),
  k("BO1", "qty_dasar", { qty_dasar: 9 }),
  k("BO1", "pembelian_aktif", { baris_pembelian_id: BP2, lapisan_stok_id: L3 }),
  k("BO1", "bobot", { bobot: 9 }),
  k("BO1", "bagian", { bagian: -1 }),
  k("BO1", "ongkir_satuan", { ongkir_satuan: 999 }),
  k("BO1", "pembulatan_nilai", { pembulatan_nilai: 1 }),
  // penyelesaian_stok
  k("PS1", "jenis", { jenis: "susulan" }),
  k("PS1", "toko_barang", { barang_id: B2 }),
  k("PS1", "lapisan_barang", { barang_id: B3 }),
  k("PS1", "tanggal", { tanggal: "2027-01-04" }),
  k("PS1", "kolom_ongkir", { ongkir_satuan: 1000 }),
  k("PS1", "mutasi", { mutasi_stok_id: MS2 }),
  k("PS1", "biaya", { biaya_sementara: 6000 }),
  k("PS1", "qty", { qty: 0 }),
  k("PS1", "nilai", { nilai_hpp: 999 }),
  k("PS1", "nilai", { nilai_stok: 1000 }),
  k("PS2", "qty", { qty: 1 }),
  k("PS2", "membalik", { membalik_penyelesaian_id: null }),
  k("PS2", "qty_balik", { qty: -0.5, nilai_hpp: -500, nilai_stok: 500 }), // half of PS1's 1 unit
  k("PS2", "nilai", { nilai_hpp: -999 }),
  k("PS3", "kolom_stok", { mutasi_stok_id: MS3 }),
  k("PS3", "baris_pembagian_ongkir", { lapisan_stok_id: L1 }),
  k("PS3", "ongkir_satuan", { ongkir_satuan: 0 }),
  k("PS4", "ongkir_satuan", { ongkir_satuan: 1000 }),
  k("PS3", "qty", { qty: 2 }),
  k("PS3", "nilai", { nilai_stok: 7001 }),
  // pembayaran_supplier
  k("PSU1", "jenis", { jenis: "titip" }),
  k("PSU1", "tempat", { tempat: "brankas" }),
  k("PSU1", "sesi_laci", { sesi_kas_id: null }),
  k("PSU1", "sesi_toko", { sesi_kas_id: SK3 }),
  k("PSU1", "tanggal", { tanggal: "2027-01-04" }),
  k("PSU2", "referensi", { referensi: PANJANG(101) }),
  k("PSU1", "catatan", { alasan: PANJANG(201) }),
  k("PSU1", "bayar", { jumlah: 0 }),
  k("PSUR", "pembalikan", { jumlah: -20000 }),
  k("PSUR", "alasan_wajib", { alasan: "" }),
  // alokasi_utang_supplier
  k("AU1", "tagihan", { pembelian_id: null }),
  k("AU1", "tagihan_toko", { supplier_id: S2 }),
  k("AU1", "sumber", { sumber: "hibah" }),
  k("AU1", "sumber_pembayaran", { pembayaran_supplier_id: null }),
  k("AU2", "sumber_kas_tunai", { mutasi_uang_id: MU2 }),
  k("AU3", "sumber_pindahan", { dari_pembagian_ongkir_id: PO2 }),
  k("AU1", "jumlah", { jumlah: 0 }),
  k("AU1", "tanggal", { tanggal: "2027-01-04" }),
  // stok_opname
  k("SO1", "jenis", { jenis: "bulanan" }),
  k("SO1", "judul", { judul: "" }),
  k("SO1", "tanggal", { tanggal: "2027-01-04" }),
  k("SO1", "area", { area: { gudang: true } }),
  k("SO1", "area", { area: [] }),
  k("SO1", "area", { area: ["Gudang", "Gudang"] }),
  k("SO1", "area", { area: [1] }),
  // kejadian_opname
  k("KO1", "jenis", { jenis: "dihapus" }),
  k("KO1", "toko_opname", { toko_id: T2 }),
  k("KO1", "opname_akhir", { opname_akhir: id(311) }),
  k("KO1", "alasan", { jenis: "dibatalkan", opname_akhir: id(311) }),
  k("KO1", "tanggal", { tanggal: "2027-01-04" }),
  // tautan_hitung
  k("TH1", "toko_opname", { toko_id: T2 }),
  k("TH1", "nama_penghitung", { nama_penghitung: "" }),
  k("TH1", "area", { area: ["Kantor"] }),
  k("TH1", "area", { area: "Gudang" }),
  k("TH1", "hash", { kode_hash: "abc" }),
  k("TH1", "hash", { perangkat_hash: "abc" }),
  k("TH1", "hash", { perangkat_kirim_hash: HEX("A") }), // upper-case hex
  k("TH1", "kedaluwarsa", { kedaluwarsa_pada: "2027-01-05T17:00:01.000Z" }),
  k("TH1", "buka_berpasangan", { dibuka_pada: W2 }),
  k("TH1", "pakai_berpasangan", { dipakai_pada: W2 }),
  k("TH1", "tarik_berpasangan", { ditarik_pada: W2 }),
  k("TH1", "awal", { dibuka_pada: W2, perangkat_hash: HEX("d") }),
  k("TH2", "sekali", { perangkat_hash: HEX("e") }, true),
  // [rev 3.21] (decision 291) a count typed on the PC: its own counter's, a regular link, no device, the 'pc:' hash, a known user
  k("TH3", "pc", { dibuat_oleh: "uid-lain" }),
  k("TH3", "pc", { penghitung_uid: "uid-tidak-ada", dibuat_oleh: "uid-tidak-ada" }),
  k("TH3", "pc", { hitung_ulang: true }),
  k("TH3", "pc", { ikat_ponsel: true }),
  k("TH3", "pc", { perangkat_kirim_hash: HEX("e") }),
  k("TH3", "pc", { kode_hash: HEX("7") }),
  // baris_hitung
  k("BH1", "tautan", { stok_opname_id: SO2 }),
  k("BH1", "barang_toko", { barang_id: B2 }),
  k("BH1", "satuan_barang", { satuan_jual_id: SJ3 }),
  k("BH1", "no_baris", { no_baris: 0 }),
  k("BH1", "qty", { qty: -1 }),
  k("BH1", "qty_dasar", { qty_dasar: 6 }),
  k("BH1", "area", { area: "Depan" }),
  k("BH1", "qty_bulat", { qty: 0.5, qty_dasar: 5 }),
  k("BH1", "qty_bulat", { satuan_jual_id: SJ6, satuan: "setengah", isi: 0.5, qty: 1, qty_dasar: 0.5 }),
  k("BH2", "qty_pecahan", { qty: 12.25, qty_dasar: 12.25 }),
  // [rev 3.21] (decision 291) catatan only on a PC row, trimmed, 1..200; a PC row at the server's time ([rev 3.22] (decision
  // 292) in any unit of its item: a roll of 25 on a PC row is accepted, see opname-pc.test.ts)
  k("BH1", "catatan", { catatan: "Rak atas" }),
  k("BH3", "catatan", { catatan: " Rak bawah" }),
  k("BH3", "catatan", { catatan: "" }),
  k("BH3", "catatan", { catatan: PANJANG(81) }),
  k("BH3", "pc", { waktu_disesuaikan: true }),
  k("BH3", "pc", { diketik_pada: W2 }),
  // hasil_opname
  k("HO1", "toko_opname", { toko_id: T2 }),
  k("HO1", "barang_toko", { barang_id: B2 }),
  k("HO1", "sumber", { sumber: "tebakan" }),
  k("HO2", "qty_hitung", { qty_hitung: 1 }),
  k("HO2", "awal", { qty_sistem: 0 }),
  k("HO1", "selisih", { selisih: -3 }),
  // kategori_biaya, kategori_mutasi_uang
  k("KB1", "nama", { nama: "", nama_kunci: "" }),
  k("KB1", "nama_kunci", { nama_kunci: "listrik  air" }),
  k("KM1", "mutasi_uang", { mutasi_uang_id: MU1 }),
  k("KM1", "kategori", { kategori_biaya_id: KB2 }),
  // keputusan_ppn_masukan
  k("KP1", "dokumen", { pembelian_id: null }),
  k("KP1", "dokumen_toko", { toko_id: T2 }),
  k("KP1", "jenis", { jenis: "ditunda" }),
  k("KP1", "jumlah", { jumlah: 0 }),
  k("KP1", "alasan", { alasan: "  " }),
  k("KP1", "tanggal", { tanggal: "2027-01-04" }),
  k("KP2", "pembalikan", { membalik_keputusan_id: KP3 }),
  k("KP1", "pembalikan", { membalik_keputusan_id: KP3 }),
  k("KP2", "pembalikan_jumlah", { jumlah: 10000 }), // KP1 was 11000
  k("KP3", "dibebankan", { jenis: "dibebankan" }),
  k("KP1", "dikreditkan", { jenis: "dikreditkan" }),
  // [rev 3.48] faktur_masukan.npwp_penjual and cek_faktur_masukan (2.3.47)
  k("FM1", "npwp_penjual", { npwp_penjual: "01234567890123" }),
  k("FM2", "npwp_penjual", { npwp_penjual: "0123456789012345" }),
  k("CF1", "faktur", { faktur_masukan_id: FM2 }),
  k("CF1", "faktur", { toko_id: T2 }),
  k("CF1", "hasil", { hasil: "cocok_sekali" }),
  k("CF1", "catatan", { catatan: "x".repeat(201) }),
  k("CF1", "catatan_wajib", { catatan: "  " }),
  k("CF1", "catatan_wajib", { hasil: "cocok", ada_selisih: true, catatan: null }),
  // [rev 3.45] 8.6 L1: the new money kinds and links (mutasi_uang), aset_tetap, pinjaman, saldo_awal_neraca, posisi_awal_lain
  k("MU2", "pinjaman", { pinjaman_id: PJ1 }),
  k("MU9", "pinjaman", { pinjaman_id: null }),
  k("MU9", "pinjaman_toko", { pinjaman_id: ACAK }),
  k("MU10", "pinjaman_sisa", { jumlah: -9000001 }), // the balance is 9,000,000 (MU10 itself counted once already)
  k("MU2", "aset_tetap", { aset_tetap_id: AT2 }),
  k("MU11", "aset_tetap", { aset_tetap_id: null }),
  k("MU11", "aset_tetap_toko", { aset_tetap_id: ACAK }),
  k("MU11", "aset_tetap_jumlah", { id: ACAK, jumlah: -4000000 }),
  k("MU11", "aset_tetap_jumlah", { id: ACAK }), // a second beli_aset of the asset
  k("MU8", "aset_tetap_jumlah", { jenis: "jual_aset", aset_tetap_id: AT1 }), // not released
  // [rev 3.45] review: AT1 is an opening asset (2025-06-01, before T1's mulai_jual); the amount is its cost
  k("MU11", "aset_tetap_awal", { id: ACAK, aset_tetap_id: AT1, jumlah: -160000000 }),
  k("MU12", "pajak", { masa: "2026-13" }),
  k("MU12", "pajak", { jenis_pajak: "pph99" }),
  k("MU12", "pajak", { masa: null }),
  k("MU2", "pajak", { masa: "2026-12" }),
  k("MU2", "sumber", { sumber: "lain" }),
  k("MU13", "sumber", { sumber: "hadiah" }),
  k("MU2", "utang_lama", { utang_lama: true }),
  k("MU14", "utang_lama", { utang_supplier_lama: true }),
  k("AT1", "nama", { nama: " " }),
  k("AT1", "nama", { nama: PANJANG(101) }),
  k("AT1", "harga_perolehan", { harga_perolehan: -1 }),
  k("AT1", "kelompok_fiskal", { kelompok_fiskal: "5" }),
  k("AT1", "metode_fiskal", { metode_fiskal: "unit_produksi" }),
  k("AT2", "metode_bangunan", { metode_fiskal: "saldo_menurun" }),
  k("AT1", "umur_komersial_bulan", { umur_komersial_bulan: 0 }),
  k("AT1", "akumulasi", { akumulasi_fiskal_awal: 160000001 }),
  k("AT1", "akumulasi", { akumulasi_komersial_awal: -1 }),
  k("AT2", "akumulasi_awal", { akumulasi_komersial_awal: 1 }),
  k("AT1", "dilepas", { tanggal_dilepas: TGL }),
  k("AT1", "dilepas", { tanggal_dilepas: "2025-05-31", harga_jual: 0 }),
  k("AT3", "dilepas_sekali", { harga_jual: 1 }, true),
  // [rev 3.45] review: the money fields are fixed once a money row links the asset (MU11 pays AT2) or it is released (AT3)
  k("AT2", "terkunci", { harga_perolehan: 4000000 }, true),
  k("AT2", "terkunci", { tanggal_perolehan: "2027-01-04" }, true),
  k("AT3", "terkunci", { umur_komersial_bulan: 60 }, true),
  k("AT3", "terkunci", { akumulasi_fiskal_awal: 1000000 }, true),
  k("PJ1", "pemberi", { pemberi: " " }),
  k("PJ1", "saldo_awal", { saldo_awal: -1 }),
  k("PJ1", "saldo_awal_baru", { tanggal: TGL }),
  k("PJ1", "catatan", { catatan: PANJANG(201) }),
  k("PJ1", "sisa", { saldo_awal: 999999 }, true), // 999,999 + 2,000,000 − 3,000,000 < 0
  k("PJ1", "lunas", { lunas: true }, true),
  k("SN1", "saldo_bank", { saldo_bank: -1 }),
  k("SN1", "versi", { versi: 0 }),
  k("PL1", "toko", { toko_id: T2 }),
  k("PL1", "no_baris", { no_baris: 0 }),
  k("PL1", "jenis", { jenis: "modal" }),
  k("PL1", "nama", { nama: "" }),
  k("PL1", "jumlah", { jumlah: 0 }),
  // [rev 3.49] the office cash (kas) and the transfer (pindah_uang, 2.3.48); the world's kas holds 7,000 (PU1: MU15, MU16)
  k("MU13", "kas_jenis", { tempat: "kas" }), // kas_masuk_lain never sits on kas
  k("MU5", "kas_jenis", { tempat: "kas" }), // setor_bank is laci to rekening only
  k("MU16", "sesi_laci", { sesi_kas_id: SK1 }), // kas has no session
  k("MU16", "pindah", { pindah_uang_id: null }),
  k("MU2", "pindah", { pindah_uang_id: PU1 }), // a biaya row cannot name a transfer
  k("MU16", "pindah_header", { jumlah: 7001 }),
  k("MU16", "pindah_header", { jumlah: -7000 }), // plus on ke, never minus
  k("MU15", "pindah_header", { tempat: "rekening", sesi_kas_id: null }), // not a place of the header
  k("MU16", "pindah_header", { toko_id: T2 }),
  k("MU16", "pindah_header", { tanggal: "2027-01-06", waktu: "2027-01-06T03:00:00.000Z" }),
  k("MU16", "saldo_kas", { jenis: "setor_pajak", pindah_uang_id: null, jumlah: -7001, jenis_pajak: "ppn", masa: "2026-12" }),
  k("PU1", "tempat", { ke: "laci" }),
  k("PU1", "tempat", { dari: "rekening", ke: "laci" }), // laci to rekening is setor_bank
  k("PU1", "tempat", { ke: "brankas" }),
  k("PU1", "jumlah", { jumlah: 0 }),
  k("PU1", "catatan", { catatan: PANJANG(201) }),
  k("PU1", "tanggal", { tanggal: "2027-01-04" }),
  // [rev 3.49] (decision 349) the deferred pair rule (a constraint trigger, run at once by coba): a header without its two rows
  k("PU1", "pasangan", { id: ACAK }),
  // [rev 3.49] an office expense (MU17, kas) and its cancellation (MU18): penerima, nomor_bukti, membalik (decisions 343, 345)
  k("MU6", "penerima", { penerima: "Toko Uji" }), // kas_keluar_lain carries none
  k("MU17", "penerima", { penerima: " Bengkel Uji" }), // not trimmed
  k("MU17", "penerima", { penerima: PANJANG(81) }),
  k("MU17", "penerima", { penerima: "" }),
  k("MU6", "nomor_bukti", { nomor_bukti: "KW-1" }),
  k("MU17", "nomor_bukti", { nomor_bukti: "KW-1 " }),
  k("MU17", "nomor_bukti", { nomor_bukti: PANJANG(41) }),
  k("MU18", "tanda", { membalik_mutasi_id: null }), // a plus 'biaya' is only a cancellation
  k("MU18", "membalik", { jumlah: 1999 }),
  k("MU18", "membalik", { membalik_mutasi_id: MU2, jumlah: 5000 }), // MU2 is on laci
  k("MU18", "membalik", { membalik_mutasi_id: MU18 }), // a cancellation is never cancelled
  k("MU18", "membalik", { membalik_mutasi_id: ACAK }),
  k("MU18", "membalik", { tempat: "rekening" }), // not the original's place
  k("MU18", "membalik", { toko_id: T2 }),
  k("MU2", "membalik", { membalik_mutasi_id: MU17, jumlah: -2000 }), // a minus row is no cancellation
  k("KM1", "mutasi_uang", { mutasi_uang_id: MU18 }), // a cancellation is never tagged
  // [rev 3.50] the purchase order (2.3.49-2.3.51) and the links of a purchase to it (decision 352)
  k("PSN1", "nomor", { nomor: "CV-PO-2702-001" }), // not the PO's month
  k("PSN1", "nomor", { nomor: "TK-PO-2701-001" }), // not the store's prefix
  k("PSN1", "nomor", { nomor: "CV-PO-2701-000" }),
  k("PSN1", "nomor", { nomor: "CV-PO-2701-01" }),
  k("PSN1", "nomor", { nomor: "CV-PO-2701-0001" }),
  k("PSN1", "tanggal", { tanggal: "2027-01-04" }),
  k("PSN1", "catatan", { catatan: PANJANG(201) }),
  k("PSN1", "total", { total: -1 }),
  k("BPS1", "po", { po_id: ACAK }),
  k("BPS1", "po", { toko_id: T2 }),
  k("BPS1", "barang_toko", { barang_id: B2 }),
  k("BPS1", "satuan_barang", { satuan_jual_id: SJ4 }),
  k("BPS1", "urutan", { urutan: 0 }),
  k("BPS1", "qty", { qty: 0, qty_dasar: 0 }),
  k("BPS1", "qty", { isi: 0, qty_dasar: 0 }),   // [rev 3.50] decision 360
  k("BPS1", "qty_dasar", { qty_dasar: 11 }),
  k("BPS1", "qty_bulat", { qty: 0.5, qty_dasar: 0.5 }),
  k("BPS1", "qty_pecahan", { barang_id: B3, satuan_jual_id: SJ4, qty: 2.25, qty_dasar: 2.25 }),
  k("BPS1", "harga_satuan", { harga_satuan: -1 }),
  k("KPS1", "jenis", { jenis: "diubah" }),
  k("KPS1", "po", { po_id: ACAK }),
  k("KPS1", "po", { toko_id: T2 }),
  k("KPS1", "po_akhir", { po_akhir: PSN1 }),
  k("KPS2", "po_akhir", { po_akhir: null }),
  k("KPS1", "keputusan", { jenis: "ditolak", po_akhir: PSN1 }), // no rejection after the approval
  k("KPS2", "sudah_berakhir", { jenis: "disetujui", po_akhir: null, catatan: null }), // no approval after the end
  k("KPS2", "ditutup", { jenis: "ditutup" }), // PSN2 was never approved
  k("KPS1", "catatan", { jenis: "ditutup", po_akhir: PSN1, catatan: " " }),
  k("KPS1", "catatan", { catatan: PANJANG(201) }),
  k("PBL1", "po", { po_id: ACAK }),
  k("PBL1", "po", { supplier_id: S2 }), // the PO is S1's
  k("BP1", "po_baris", { po_baris_id: BPS2 }), // a line of another PO
  k("BP1", "po_baris", { po_baris_id: ACAK }),
  // [rev 3.51] the payroll (2.3.52-2.3.54, decisions 373-375)
  k("KRY1", "nama", { nama: " " }),
  k("KRY1", "nama", { nama: PANJANG(101) }),
  k("KRY1", "jabatan", { jabatan: " " }),
  k("KRY1", "jabatan", { jabatan: PANJANG(61) }),
  k("KRY1", "jumlah", { gaji_pokok: -1 }),
  k("KRY1", "jumlah", { uang_hadir_per_hari: 9000000000001 }),
  k("KRY1", "catatan", { catatan: PANJANG(201) }),
  k("KRY1", "toko", { toko_id: T2 }, true), // the store never changes
  k("SLG1", "karyawan", { karyawan_id: KRY2 }), // T2's employee on a CV slip
  k("SLG1", "karyawan", { karyawan_id: ACAK }),
  k("SLG1", "periode", { periode: "2027-1" }),
  k("SLG1", "periode", { periode: "2027-13" }),
  k("SLG1", "periode", { periode: "2026-11", nomor: "CV-GJ-2611-002" }), // before the first payroll month
  k("SLG1", "periode", { periode: "2027-03", nomor: "CV-GJ-2703-002" }), // made in January: February at the latest
  k("SLG1", "nomor", { nomor: "CV-GJ-2702-002" }), // not the period's month
  k("SLG1", "nomor", { nomor: "TK-GJ-2701-002" }), // not the store's prefix
  k("SLG1", "nomor", { nomor: "CV-GJ-2701-000" }),
  k("SLG1", "nomor", { nomor: "CV-GJ-2701-02" }),
  k("SLG1", "nomor", { nomor: "CV-GJ-2701-0002" }),
  k("SLG1", "hari_kerja", { hari_kerja: 32 }),
  k("SLG1", "hari_kerja", { hari_kerja: -1 }),
  k("SLG1", "hari_hadir", { hari_hadir: 27 }), // more than the 26 working days
  k("SLG1", "hari_hadir", { hari_hadir: -1, uang_kehadiran: -20000 }),
  k("SLG1", "jumlah", { insentif: -1 }),
  k("SLG1", "jumlah", { pph21: 9000000000001 }),
  k("SLG1", "uang_kehadiran", { uang_kehadiran: 500001, total: 2950001 }),
  k("SLG1", "total", { total: 2950001 }),
  k("SLG1", "total_minus", { potongan: 4000000, total: -850000 }),
  k("SLG1", "tambahan_catatan", { tambahan_catatan: null }),
  k("SLG1", "tambahan_catatan", { tambahan_catatan: " " }),
  k("SLG1", "tambahan_catatan", { tambahan: 0, total: 2900000, tambahan_catatan: PANJANG(201) }),
  k("SLG1", "potongan_catatan", { potongan_catatan: null }),
  k("SLG1", "catatan", { catatan: PANJANG(201) }),
  k("SLG2", "aktif", { periode: "2027-01", nomor: "CV-GJ-2701-003" }), // SLG1 is the employee's active slip of 2027-01
  k("SLB1", "slip", { slip_gaji_id: ACAK }),
  k("SLB1", "slip", { toko_id: T2 }),
  k("SLB1", "alasan", { alasan: " " }),
  k("SLB1", "alasan", { alasan: PANJANG(201) }),
  // [rev 3.51] the payroll payment (decisions 378-380): MU19 pays SLG1 from rekening; MU21 mirrors MU20 (SLG2's payment)
  k("MU19", "slip_gaji", { slip_gaji_id: null, slip_gaji_dibayar: null }),
  k("MU2", "slip_gaji", { slip_gaji_id: SLG1 }), // only a 'gaji' row names a slip
  k("MU19", "slip_gaji_dibayar", { slip_gaji_dibayar: null }),
  k("MU19", "slip_gaji_dibayar", { slip_gaji_dibayar: SLG2 }),
  k("MU21", "slip_gaji_dibayar", { slip_gaji_dibayar: SLG2 }), // a mirror is no payment
  k("MU19", "gaji_tempat", { tempat: "laci", sesi_kas_id: SK1 }),
  k("MU19", "slip_gaji_toko", { toko_id: T2 }),
  k("MU19", "slip_gaji_toko", { slip_gaji_id: ACAK, slip_gaji_dibayar: ACAK }),
  k("MU19", "slip_gaji_jumlah", { jumlah: -2949999 }),
  k("MU20", "slip_gaji_jumlah", { catatan: "Lagi" }), // SLG2 is cancelled (SLB1)
  k("MU19", "tanda", { jumlah: 2950000 }), // a plus 'gaji' is only a mirror
  k("MU21", "membalik", { slip_gaji_id: SLG1 }), // not the payment's slip
  k("MU21", "membalik", { jenis: "biaya", slip_gaji_id: null }), // a 'gaji' payment is mirrored by a 'gaji' row
  k("MU21", "membalik", { jumlah: 2979999 }),
  k("SLB1", "dibayar", { slip_gaji_id: SLG1 }), // SLG1 is paid (MU19) and not given back
  // [rev 3.52] 2.3.55 proyek (decision 385): PRY1 is C2's "Rumah Uji  Satu"
  k("PRY1", "nama", { nama: " ", nama_kunci: "" }),
  k("PRY1", "nama", { nama: PANJANG(81), nama_kunci: PANJANG(81) }),
  k("PRY1", "nama_kunci", { nama_kunci: "Rumah Uji Satu" }),
  k("PRY1", "nama_kunci", { nama_kunci: "rumah uji  satu" }),
  k("PRY1", "umum", { tukang_id: UMUM }),
  k("PRY1", "tukang", { tukang_id: C1 }, true), // the tukang never changes
  k("PRY1", "pemilik_rumah", { pemilik_rumah: PANJANG(81) }),
  k("PRY1", "alamat", { alamat: PANJANG(201) }),
  k("PRY1", "catatan", { catatan: PANJANG(201) }),
  // [rev 3.53] 2.3.56 bayar_komisi (decisions 389-391): BKM1 pays C1 400 from SK1 for N2 (PPh 21 10); BKM2 100 from kas at rate 0
  k("BKM1", "umum", { penerima_id: UMUM }),
  k("BKM1", "potongan", { bruto: 0 }),
  k("BKM1", "potongan", { dasar_persen: 101 }),
  k("BKM1", "potongan", { tarif_bp: 10001 }),
  k("BKM1", "potongan", { kode_objek: PANJANG(21) }),
  k("BKM1", "pph21", { pph21: 9, neto: 391 }),
  k("BKM1", "pph21", { neto: 389 }),
  k("BKM2", "pph21", { bruto: 1, dasar_persen: 100, tarif_bp: 10000, pph21: 1, neto: 0 }), // nothing left to pay
  k("BKM1", "tempat", { tempat: "bank" }),
  k("BKM1", "sesi", { sesi_kas_id: null }),
  k("BKM2", "sesi", { sesi_kas_id: SK1 }),
  k("BKM1", "sesi", { sesi_kas_id: SK3 }), // another store's drawer
  k("BKM1", "tanggal", { tanggal: "2027-01-04" }),
  k("BKM1", "nota", { nota_id: N3 }), // store 2's nota
  k("BKM1", "nota", { nota_id: N4 }), // a nota naming no recipient
  k("BKM1", "penerima_nama", { penerima_nama: "" }),
  k("BKM1", "identitas", { jenis_identitas: null }),
  k("BKM1", "identitas", { nomor_identitas: "123" }),
  k("BKM1", "identitas", { jenis_identitas: "paspor" }),
  k("BKM2", "identitas", { jenis_identitas: null, nomor_identitas: "1000000000000001" }),
  k("BKM1", "catatan", { catatan: PANJANG(201) }),
  // [rev 3.53] the commission's money rows (decisions 389, 392): MU22 pays BKM1 (laci), MU23 BKM2 (kas), MU24 mirrors MU23
  k("MU22", "bayar_komisi", { bayar_komisi_id: null, bayar_komisi_dibayar: null }), // no old-style row any more
  k("MU2", "bayar_komisi", { bayar_komisi_id: BKM1 }), // only a 'komisi_dibayar' row names a payment
  k("MU22", "bayar_komisi_dibayar", { bayar_komisi_dibayar: null }),
  k("MU22", "bayar_komisi_dibayar", { bayar_komisi_dibayar: BKM2 }),
  k("MU24", "bayar_komisi_dibayar", { bayar_komisi_dibayar: BKM2 }), // a mirror is no payment
  k("MU22", "bayar_komisi_toko", { toko_id: T2, sesi_kas_id: SK3 }),
  k("MU22", "bayar_komisi_toko", { tempat: "kas", sesi_kas_id: null }), // not the payment's place
  k("MU22", "bayar_komisi_toko", { bayar_komisi_id: ACAK, bayar_komisi_dibayar: ACAK }),
  k("MU22", "bayar_komisi_jumlah", { jumlah: -400 }), // the bruto, not the neto
  k("MU22", "tanda", { jumlah: 390 }), // a plus 'komisi_dibayar' is only a mirror
  k("MU24", "membalik", { bayar_komisi_id: BKM1 }), // not the payment's payment
  k("MU24", "membalik", { jumlah: 99 }),
];

let db: DbUji;
beforeAll(async () => {
  db = await siapkanDbUji("cek");
  await bangunDunia(db.klien);
});
afterAll(async () => {
  await db?.tutup();
});

/** Runs one case and returns "<sqlstate>:<message>". */
async function coba(c: Kasus): Promise<string> {
  const { tabel, baris } = BARIS[c.dari];
  return dalamCoba(db.klien, () =>
    galat(async () => {
      if (!c.update) await sisip(db.klien, tabel, { ...baris, ...c.ubah });
      else {
        // pelanggan umum_tetap: the row updated is the built-in Umum
        const dari = c.aturan === "umum_tetap" ? { id: UMUM } : baris;
        await perbarui(db.klien, tabel, dari, c.ubah);
      }
      // [rev 3.49] a deferred rule (decision 349: the pair rule of a transfer) is checked now, not at the ROLLBACK
      await db.klien.query("SET CONSTRAINTS ALL IMMEDIATE");
    }),
  );
}

describe("the world (one valid row or more in every table) is accepted", () => {
  it("every one of the 60 tables has a row, inserted inside a routine", async () => {
    const r = await db.klien.query(`SELECT c.relname, (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM %I', c.relname), false, true, '')))[1]::text::int AS n
      FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname <> '_migrasi_sql' ORDER BY 1`);
    expect(r.rows).toHaveLength(60);
    expect(r.rows.filter((x) => x.n < 1).map((x) => x.relname)).toEqual([]);
  });
  it("fractional quantities round half up in the row rules (bruto 1.5 x 1001 = 1502, nilai 0.5 x 8001 = 4001)", async () => {
    const r = await db.klien.query("SELECT (SELECT bruto FROM baris_nota WHERE no_baris = 3) AS bruto, (SELECT nilai FROM mutasi_stok WHERE jenis = 'penyesuaian') AS nilai");
    expect(r.rows[0]).toEqual({ bruto: "1502", nilai: "4001" });
  });
});

describe("each rule refuses its invalid case with ATURAN:<tabel>:<aturan>", () => {
  it.each(KASUS.map((c) => [`${BARIS[c.dari].tabel}:${c.aturan}${c.update ? " (UPDATE)" : ""} from ${c.dari}`, c] as const))(
    "%s",
    async (_n, c) => {
      expect(await coba(c)).toBe(`PT422:ATURAN:${BARIS[c.dari].tabel}:${c.aturan}`);
    },
  );
});

describe("valid changes are accepted (UPDATE rules)", () => {
  const sah: [string, Baris][] = [
    ["T1", { nama: "Toko Uji Baru", diubah_pada: W2 }],
    ["B3", { satuan_dasar: "lonjor" }], // no stock movement yet, and no 'lonjor' unit with isi <> 1
    ["B1", { qty_pecahan_boleh: true }], // rev 3.4 (2.3.7): simpan_barang / impor_barang may switch it
    ["B2", { kembaran_id: B1 }], // rev 3.28: store 2 -> CV, both lembar, whole
    ["B5", { kembaran_id: null }], // rev 3.28: the link removed
    ["B5", { kembaran_id: null, satuan_dasar: "dus" }], // rev 3.28: removed in the same write, the unit may change
    ["B3", { qty_pecahan_boleh: false }], // past fractional rows (BN3, BH2) are not re-checked
    ["T1", { batas_diskon_bebas_persen: 0, ongkir_cepat: 0 }], // 0 = every discount needs approval; no one-tap button
    ["PN1", { nomor_terakhir: 2 }],
    ["NT1", { status: "dibuang", selesai_pada: W2, selesai_oleh: U1 }],
    ["AC1", { status: "dicetak", dicetak_pada: W2, dicetak_oleh: U1 }],
    ["SK1", { toko_terbuka: null, ditutup_oleh: U1, ditutup_pada: W2, uang_seharusnya: 511100, uang_dihitung: 511100, selisih: 0 }],
    // [rev 3.38] (decision 310) closed automatically at the next day's opening: not counted, count and difference NULL
    ["SK1", { toko_terbuka: null, ditutup_oleh: U1, ditutup_pada: W2, uang_seharusnya: 511100, tutup_otomatis: true }],
    ["TH1", { dibuka_pada: W2, perangkat_hash: HEX("f") }],
    ["TH2", { dipakai_pada: W2, perangkat_kirim_hash: HEX("f") }],
    ["L1", { qty_sisa: 3, biaya_tambahan: 50 }],
  ];
  it.each(sah)("%s", async (nama, set) => {
    const { tabel, baris } = BARIS[nama];
    expect(await dalamCoba(db.klien, () => galat(() => perbarui(db.klien, tabel, baris, set)))).toBe("OK");
  });
  it("the store's awalan_nota is locked once it has a nota (store 2 has N3)", async () => {
    const { tabel, baris } = BARIS.T2;
    expect(await dalamCoba(db.klien, () => galat(() => perbarui(db.klien, tabel, baris, { awalan_nota: "TX" }))))
      .toBe("PT422:ATURAN:toko:awalan_terkunci");
  });
  // [rev 3.45] review: T1 now holds the money of 8.6, which fixes its mulai_jual (next case); the nota rule is
  // shown on store 2, which holds none of it
  it("mulai_jual may move later while no nota is dated before it (store 2's N3 is dated 5 Jan), and earlier at any time", async () => {
    const { tabel, baris } = BARIS.T2;
    expect(await dalamCoba(db.klien, () => galat(() => perbarui(db.klien, tabel, baris, { mulai_jual: "2027-01-05" })))).toBe("OK");
    expect(await dalamCoba(db.klien, () => galat(() => perbarui(db.klien, tabel, baris, { mulai_jual: "2027-01-06" }))))
      .toBe("PT422:ATURAN:toko:mulai_jual_terkunci");
    expect(await dalamCoba(db.klien, () => galat(() => perbarui(db.klien, tabel, baris, { mulai_jual: "2026-12-01" })))).toBe("OK");
  });
  it("[rev 3.45] mulai_jual is fixed either way once the store has an asset, a loan, an opening position or an owner money row", async () => {
    const terkunci = "PT422:ATURAN:toko:mulai_jual_terkunci";
    // T1 has all of them (and only the paper nota N4 of 3 Jan before 4 Jan)
    for (const mulai_jual of ["2027-01-03", "2026-12-01"]) {
      expect(await dalamCoba(db.klien, () => galat(() => perbarui(db.klien, "toko", BARIS.T1.baris, { mulai_jual })))).toBe(terkunci);
    }
    // store 2, one at a time
    const pindahSesudah = (tabel: string, b: Baris) => dalamCoba(db.klien, async () => {
      await sisip(db.klien, tabel, b);
      return galat(() => perbarui(db.klien, "toko", BARIS.T2.baris, { mulai_jual: "2026-12-01" }));
    });
    expect(await pindahSesudah("aset_tetap", { ...BARIS.AT1.baris, id: id(628), toko_id: T2 })).toBe(terkunci);
    expect(await pindahSesudah("pinjaman", { ...BARIS.PJ1.baris, id: id(629), toko_id: T2 })).toBe(terkunci);
    expect(await pindahSesudah("saldo_awal_neraca", { ...BARIS.SN1.baris, id: id(630), toko_id: T2 })).toBe(terkunci);
    expect(await pindahSesudah("mutasi_uang", { ...BARIS.MU8.baris, id: id(631), toko_id: T2, tempat: "rekening", sesi_kas_id: null }))
      .toBe(terkunci);
    // a money row of the kinds of 4.10 does not fix it
    expect(await pindahSesudah("mutasi_uang", { ...BARIS.MU13.baris, id: id(632), toko_id: T2 })).toBe("OK");
  });
  it("[rev 3.45] mulai_jual never moves later past a money row of any kind or place (8.6 (1)); up to its day or earlier it moves", async () => {
    const terkunci = "PT422:ATURAN:toko:mulai_jual_terkunci";
    const pindahSesudah = (b: Baris, mulai_jual: string) => dalamCoba(db.klien, async () => {
      await sisip(db.klien, "mutasi_uang", b);
      return galat(() => perbarui(db.klien, "toko", BARIS.T2.baris, { mulai_jual }));
    });
    // store 2 (N3 dated 5 Jan): a drawer row of 10 Dec and a bank row of 10 Dec, each of a 4.10 kind
    const hari = { toko_id: T2, tanggal: "2026-12-10", waktu: "2026-12-10T03:00:00.000Z" };
    for (const b of [{ ...BARIS.MU13.baris, ...hari, id: id(633), tempat: "laci", sesi_kas_id: SK3 },
      { ...BARIS.MU13.baris, ...hari, id: id(634) }]) {
      expect(await pindahSesudah(b, "2026-12-11")).toBe(terkunci);
      expect(await pindahSesudah(b, "2026-12-10")).toBe("OK");
      expect(await pindahSesudah(b, "2026-11-01")).toBe("OK");
    }
  });
});

// 2.1 rule 7 (rev 3.4, decisions 141 and 151) on the three tables whose row is an entered quantity. The
// refusals are in KASUS (qty_bulat, qty_pecahan); here what the rule must let through, the 7.3 case, and the
// switch read at the moment of the insert. The routines refuse first with QTY_HARUS_BULAT,
// QTY_PECAHAN_TIDAK_VALID and QTY_TIDAK_VALID (10.2 simpan-nota, pembelian, opname, tautan tests).
describe("the quantity rule (2.1 rule 7) in the line row rules", () => {
  const baru = (n: number) => id(700 + n);
  const sisipDi = (tabel: string, dari: string, ubah: Baris) =>
    dalamCoba(db.klien, () => galat(() => sisip(db.klien, tabel, { ...BARIS[dari].baris, ...ubah })));
  it("a meter item (switch on) sells 0.5 roll of 25 m: 12.5 base units", async () => {
    // bruto = bb(0.5 x 1000 x 1001, 1000) = 501 = HJ 451 + PPN 50
    expect(await sisipDi("baris_nota", "BN3", { id: baru(1), no_baris: 4, satuan_jual_id: SJ5, satuan: "roll", isi: 25,
      qty: 0.5, qty_dasar: 12.5, bruto: 501, jumlah: 501, harga_jual: 451, ppn: 50, dpp_nilai_lain: 413 })).toBe("OK");
  });
  it("an item with its switch off takes 2 of a unit with isi 0.5 (1 whole base unit), in a sale, a purchase and a count", async () => {
    expect(await sisipDi("baris_nota", "BN1", { id: baru(2), no_baris: 4, satuan_jual_id: SJ6, satuan: "setengah", isi: 0.5,
      qty: 2, qty_dasar: 1, harga_satuan: 5550 })).toBe("OK"); // bruto 2 x 5550 = 11100 as BN1
    expect(await sisipDi("baris_hitung", "BH1", { id: baru(3), no_baris: 3, satuan_jual_id: SJ6, satuan: "setengah", isi: 0.5,
      qty: 2, qty_dasar: 1 })).toBe("OK");
    const hasil = await dalamCoba(db.klien, async () => {
      await sisip(db.klien, "lapisan_stok", { ...BARIS.L2.baris, id: baru(4), qty_masuk: 1, qty_sisa: 1, biaya_satuan: 100000 });
      return galat(() => sisip(db.klien, "baris_pembelian", { ...BARIS.BP1.baris, po_baris_id: null, id: baru(5), no_baris: 2, lapisan_stok_id: baru(4),
        satuan_jual_id: SJ6, satuan: "setengah", isi: 0.5, qty: 2, qty_dasar: 1, harga_satuan: 55500, biaya_satuan: 100000 }));
    });
    expect(hasil).toBe("OK");
  });
  it("a fractional purchase line of a meter item: 0.5 m, its layer 0.5 at the line's cost per meter", async () => {
    // L = bb(0.5 x 1000 x 11100, 1000) = 5550 = HJ 5000 + PPN 550; credited, so dasar_biaya 5000;
    // biaya_satuan = bb(5000 x 1000, 500) = 10000; pembulatan_nilai = 5000 - bb(0.5 x 1000 x 10000, 1000) = 0
    const hasil = await dalamCoba(db.klien, async () => {
      await sisip(db.klien, "lapisan_stok", { ...BARIS.L2.baris, id: baru(6), barang_id: B3, qty_masuk: 0.5, qty_sisa: 0.5,
        biaya_satuan: 10000 });
      return galat(() => sisip(db.klien, "baris_pembelian", { ...BARIS.BP1.baris, po_baris_id: null, id: baru(7), no_baris: 3, lapisan_stok_id: baru(6),
        barang_id: B3, satuan_jual_id: SJ4, satuan: "meter", kode_barang: "Brg-3", qty: 0.5, qty_dasar: 0.5, harga_satuan: 11100,
        jumlah: 5550, harga_jual: 5000, ppn: 550, pembulatan: 0, dpp_nilai_lain: 4583, dasar_biaya: 5000, biaya_satuan: 10000,
        pembulatan_nilai: 0 }));
    });
    expect(hasil).toBe("OK");
  });
  it("7.3: 0.5 of a unit with isi 0.333 is 0.1665 base units, which numeric(14,3) cannot hold: qty_dasar refused", async () => {
    const hasil = await dalamCoba(db.klien, async () => {
      await sisip(db.klien, "satuan_jual", { ...BARIS.SJ5.baris, id: baru(8), satuan: "pertiga", isi: 0.333, urutan: 4 });
      return galat(() => sisip(db.klien, "baris_nota", { ...BARIS.BN3.baris, id: baru(9), no_baris: 4, satuan_jual_id: baru(8),
        satuan: "pertiga", isi: 0.333, qty: 0.5, qty_dasar: 0.1665 }));
    });
    expect(hasil).toBe("PT422:ATURAN:baris_nota:qty_dasar");
  });
  it("the switch is read when the line is written: off, a new 0.5 m is refused while the earlier fractional rows stay", async () => {
    const hasil = await dalamCoba(db.klien, async () => {
      await perbarui(db.klien, "barang", BARIS.B3.baris, { qty_pecahan_boleh: false });
      const r = await db.klien.query("SELECT count(*)::int AS n FROM baris_nota WHERE barang_id = $1 AND qty <> trunc(qty)", [B3]);
      const tolak = await galat(() => sisip(db.klien, "baris_nota", { ...BARIS.BN3.baris, id: baru(10), no_baris: 4, qty: 0.5,
        qty_dasar: 0.5, bruto: 501, jumlah: 501 }));
      return { lama: r.rows[0].n, tolak };
    });
    expect(hasil).toEqual({ lama: 1, tolak: "PT422:ATURAN:baris_nota:qty_bulat" });
  });
  it("stock movements are base-unit pieces, not entries: a 0.5 movement of an item with its switch off still saves", async () => {
    // MS7 (0.5 of B1, in the world) and a reversal-shaped copy: the rule is not on mutasi_stok (0040 header)
    expect(await sisipDi("mutasi_stok", "MS7", { id: baru(11), jenis: "koreksi", retur_toqoo: false, alasan: null })).toBe("OK");
  });
});

describe("coverage", () => {
  it("every ATURAN literal of 0040_cek.sql has at least one case", () => {
    const teks = fs.readFileSync(path.join(AKAR, "db", "migrations", "0040_cek.sql"), "utf8");
    const semua = new Set([...teks.matchAll(/'ATURAN:([a-z0-9_]+):([a-z0-9_]+)'/g)].map((m) => `${m[1]}:${m[2]}`));
    const diuji = new Set(KASUS.map((c) => `${BARIS[c.dari].tabel}:${c.aturan}`));
    expect([...semua].filter((x) => !diuji.has(x)).sort()).toEqual([]);
    expect([...diuji].filter((x) => !semua.has(x)).sort()).toEqual([]);
    expect(semua.size).toBeGreaterThan(400);
  });
  it("names used by the cases exist in the world", () => {
    expect(KASUS.filter((c) => !BARIS[c.dari]).map((c) => c.dari)).toEqual([]);
  });
});

// Accept-at-limit: each length and range rule accepts its own limit (the refusal cases above are one step
// past it), so a rule written too strictly fails here. [row, change, UPDATE?]
describe("each limit itself is accepted", () => {
  const P = PANJANG;
  const batas: [string, Baris, boolean?][] = [
    ["T1", { nama: P(100), nama_nota: P(100), alamat: P(250), telepon: P(40), rekening_bank: P(200), merek_cetak: P(30), npwp: "0123456789012345",
      modal_awal_default: 100000000, batas_persetujuan_senior: 9000000000000, batas_kas_keluar_bebas: 9000000000000,
      batas_diskon_bebas: 9000000000000, batas_diskon_bebas_persen: 100, batas_ongkir_bebas: 100000000, ongkir_cepat: 100000000,
      salinan_cetak: 5, kunci_layar_menit: 60 }, true],
    // rev 3.13: 300 characters in 5 lines (4 line feeds included) is the limit itself
    ["T1", { pesan_nota: `${P(59)}\n${P(59)}\n${P(59)}\n${P(59)}\n${P(60)}` }, true],
    ["T1", { nama: "x", nama_nota: "x", modal_awal_default: 0, batas_persetujuan_senior: 0, batas_kas_keluar_bebas: 0,
      batas_diskon_bebas: 0, batas_diskon_bebas_persen: 0, batas_ongkir_bebas: 0, ongkir_cepat: 0, salinan_cetak: 1,
      kunci_layar_menit: 1 }, true],
    ["T1", { id: id(601), kode: "ABCDEFGHIJ", awalan_nota: "ABCDE" }],
    ["T1", { id: id(602), kode: "AB", awalan_nota: "AB" }],
    ["P1", { id: id(603), dibuat_pada: "2026-12-31T03:00:01.000Z", tarif_ppn_bp: 10000, dpp_pembilang: 1000, dpp_penyebut: 1000,
      komisi_dasar_persen: 100, komisi_tarif_bp: 10000, komisi_kode_objek: P(20) }],
    ["P1", { id: id(604), dibuat_pada: "2026-12-31T03:00:02.000Z", tarif_ppn_bp: 0, dpp_pembilang: 1, dpp_penyebut: 1,
      komisi_dasar_persen: 0, komisi_tarif_bp: 0 }],
    ["P1", { id: id(605), dibuat_pada: "2026-12-31T16:59:59.000Z", berlaku_mulai: "2026-12-31" }], // berlaku_mulai = its WIB day
    ["U1", { nama: P(60) }, true],
    ["U1", { uid: P(128), nama: "x" }],
    ["B3", { nama: P(100), kategori: P(40), merek: P(40), satuan_dasar: P(20), tebal_mm: 200, ukuran_lembar: P(40), volume_m3: 9.99999,
      kode_barang_djp: P(20), supplier_utama_tertunda: P(100) }, true],
    ["B3", { tebal_mm: 0, volume_m3: 0.00001, stok_minimum: 0 }, true],
    ["B1", { id: id(606), kode: P(20), kode_kunci: P(20) }],
    ["SJ2", { kode_satuan_djp: P(20), urutan: 1 }, true],
    ["C2", { nama: P(100), telepon: P(40), alamat: P(250), catatan_kasir: P(200) }, true],
    ["SP1", { lama_tempo_hari: 365, limit_tempo: 9000000000000 }, true],
    ["SP1", { lama_tempo_hari: 1, limit_tempo: 0 }, true],
    ["PA1", { id: id(607), nomor_asal: P(40), catatan: P(250) }], // 2.3.13 rev 3.3: 250 accepted
    ["N1", { id: id(608), nomor: P(40), nomor_urut: 2, kunci_perangkat: id(609), catatan: P(200) }],
    ["S1", { nama: P(100), nama_kunci: P(100), alamat: P(200), telepon: P(40), tempo_hari: 365, catatan: P(200) }, true],
    ["S1", { tempo_hari: 0 }, true],
    ["SS1", { tempo_hari: 365, catatan: P(200) }, true],
    ["MU2", { id: id(610), catatan: P(200) }],
    ["MS7", { id: id(611), alasan: P(200) }],
    ["PB2", { id: id(612), referensi: P(100) }],
    ["PSU2", { id: id(613), referensi: P(100), catatan: P(200), alasan: P(200) }],
    ["BS", { id: id(614), nomor_batch: P(40) }],
    ["AC1", { id: id(615), salinan: 5, perangkat: P(40) }],
    ["NT1", { id: id(616), nama_tahan: P(40) }],
    ["KB1", { nama: P(60), nama_kunci: P(60) }, true],
    ["SO1", { id: id(617), judul: P(60) }],
    ["PPM", { id: id(618), alasan: P(200), catatan: P(200) }],
    // a link may expire exactly at the end of the WIB day it was made (17:00Z), not a second later
    ["TH1", { id: id(619), kode_hash: HEX("9"), kedaluwarsa_pada: "2027-01-05T17:00:00.000Z", nama_penghitung: P(40) }],
    ["KP1", { id: id(620), alasan: P(200), membalik_keputusan_id: null }],
    // [rev 3.21] (decision 291) a PC row's note of exactly 200 characters, and none
    ["BH3", { id: id(623), no_baris: 2, catatan: P(80) }],
    ["BH3", { id: id(624), no_baris: 3, catatan: null }],
    // [rev 3.45] 8.6 L1
    ["AT1", { nama: P(100), umur_komersial_bulan: 1200, akumulasi_komersial_awal: 160000000, akumulasi_fiskal_awal: 0 }, true],
    ["AT2", { id: id(625), harga_perolehan: 0 }],
    ["PJ1", { saldo_awal: 1000000, catatan: P(200) }, true], // balance 0
    ["PL1", { id: id(626), no_baris: 2, nama: P(100), jumlah: 9000000000000 }],
    ["MU12", { id: id(627), jenis_pajak: "sanksi", masa: "2027-01" }],
  ];
  it.each(batas.map(([n, ubah, update]) => [`${n} ${update ? "UPDATE" : "INSERT"} ${Object.keys(ubah).join(",")}`, n, ubah, update] as const))(
    "%s",
    async (_t, n, ubah, update) => {
      const { tabel, baris } = BARIS[n];
      // jsonb_populate_record drops unknown keys, so a misspelt column would make the case pass vacuously
      const kolom = (await db.klien.query("SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1",
        [tabel])).rows.map((r) => r.column_name as string);
      expect(Object.keys(ubah).filter((x) => !kolom.includes(x))).toEqual([]);
      const hasil = await dalamCoba(db.klien, () =>
        galat(() => (update ? perbarui(db.klien, tabel, baris, ubah) : sisip(db.klien, tabel, { ...baris, ...ubah }))));
      expect(hasil).toBe("OK");
    },
  );
});

describe("rules with several branches: each branch refuses on its own", () => {
  it("tautan_hitung sekali: each of the six set-once columns, once set, may not change", async () => {
    const { tabel, baris } = BARIS.TH2; // opened in the world: dibuka_pada, perangkat_hash set
    const hasil = await dalamCoba(db.klien, async () => {
      await perbarui(db.klien, tabel, baris, { dipakai_pada: W2, perangkat_kirim_hash: HEX("e"), ditarik_pada: W2, ditarik_oleh: U1 });
      const r: Record<string, string> = {};
      for (const [kolom, nilai] of [["perangkat_hash", HEX("1")], ["dibuka_pada", W], ["dipakai_pada", W],
        ["perangkat_kirim_hash", HEX("2")], ["ditarik_pada", W], ["ditarik_oleh", "uid-lain"]] as const) {
        await db.klien.query("SAVEPOINT s");
        r[kolom] = await galat(() => perbarui(db.klien, tabel, baris, { [kolom]: nilai }));
        await db.klien.query("ROLLBACK TO SAVEPOINT s");
      }
      return r;
    });
    expect(Object.values(hasil)).toEqual(Array(6).fill("PT422:ATURAN:tautan_hitung:sekali"));
  });
});

describe("_nama_kunci (0010) and the expression inlined in the row rules (0040) are the same", () => {
  it("the inlined text in _cek_supplier, _cek_kategori_biaya and _cek_proyek is _nama_kunci's body with p = NEW.nama", () => {
    const dasar = fs.readFileSync(path.join(AKAR, "db", "migrations", "0010_dasar.sql"), "utf8");
    const badan = dasar.match(/FUNCTION _nama_kunci\(p text\)[\s\S]*?\$\$\s*SELECT ([^\n]+)\n\$\$/)?.[1].trim();
    expect(badan).toBe("lower(regexp_replace(btrim(p, ' '), ' {2,}', ' ', 'g'))");
    const cek = fs.readFileSync(path.join(AKAR, "db", "migrations", "0040_cek.sql"), "utf8");
    const sebaris = [...cek.matchAll(/NEW\.nama_kunci IS DISTINCT FROM (.+?) THEN/g)].map((m) => m[1]);
    expect(sebaris).toHaveLength(3); // supplier, kategori_biaya, [rev 3.52] proyek
    for (const x of sebaris) expect(x).toBe(badan!.replace("(p,", "(NEW.nama,"));
  });
  // ordinary spaces folded; U+00A0, tabs and other whitespace kept; case folded
  const NAMA = ["Listrik  Air", "  PT  Maju   Jaya ", "a  b", "\tTab", "ÉKSPEDISI", "PT\u00a0Maju", "PT \u00a0 Maju",
    "\u00a0Toko\u00a0", "Toko\tKayu", "x  ", "  ", ""];
  const normal = (n: string) => n.replace(/^ +| +$/g, "").replace(/ {2,}/g, " ");
  it.each(NAMA.map((n) => [JSON.stringify(n), n]))("%s through kategori_biaya and supplier", async (_n, nama) => {
    const kunci = (await db.klien.query("SELECT _nama_kunci($1) AS k", [nama])).rows[0].k as string;
    const coba = (tabel: string, dari: Baris, nk: string) => dalamCoba(db.klien, () =>
      galat(() => sisip(db.klien, tabel, { ...dari, id: id(621), nama, nama_kunci: nk })));
    // kategori_biaya (in store 2, clear of KB1 'Listrik  Air'): any name of 1..60 characters
    const kategoriSah = nama.length >= 1 && nama.length <= 60;
    expect(await coba("kategori_biaya", { ...BARIS.KB1.baris, toko_id: T2 }, kunci)).toBe(kategoriSah ? "OK" : "PT422:ATURAN:kategori_biaya:nama");
    if (kategoriSah) expect(await coba("kategori_biaya", { ...BARIS.KB1.baris, toko_id: T2 }, `${kunci}x`)).toBe("PT422:ATURAN:kategori_biaya:nama_kunci");
    // supplier: the name must already be in its normal form (trimmed, inner runs of U+0020 single)
    const supplierSah = nama.length >= 1 && nama.length <= 100 && nama === normal(nama);
    expect(await coba("supplier", BARIS.S1.baris, kunci)).toBe(supplierSah ? "OK" : "PT422:ATURAN:supplier:nama");
    if (supplierSah) expect(await coba("supplier", BARIS.S1.baris, `${kunci}x`)).toBe("PT422:ATURAN:supplier:nama_kunci");
  });
});

describe("search_path: a session's temporary table cannot stand in for one of ours", () => {
  it("a pg_temp.barang shadow row does not let a harga row of store 2 point at a CV item", async () => {
    const penulis = await db.bukaSebagai(PERAN_PENULIS_UJI);
    const harga = { ...BARIS.H1.baris, id: id(622), toko_id: T2 };
    const hasil = await dalamCoba(penulis, async () => {
      await penulis.query("CREATE TEMP TABLE barang (id uuid, toko_id uuid)");
      await penulis.query("INSERT INTO pg_temp.barang VALUES ($1, $2)", [B1, T2]);
      return galat(() => sisip(penulis, "harga", harga));
    });
    expect(hasil).toBe("PT422:ATURAN:harga:toko_barang");
  });
  it("every _cek_<t>() and the guard run with search_path = public, pg_temp", async () => {
    const r = await db.klien.query(`SELECT p.proname FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
      AND (p.proname LIKE '\\_cek\\_%' OR p.proname IN ('_penjaga', '_tanpa_truncate'))
      -- the row rules are _cek_<t>() trigger functions; _cek_pemanggil(ctx) (0200) is a caller check of the actions
      AND p.prorettype = 'trigger'::regtype
      AND p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']`);
    expect(r.rows).toEqual([]);
    const n = await db.klien.query("SELECT count(*)::int AS n FROM pg_proc WHERE proname LIKE '\\_cek\\_%' AND prorettype = 'trigger'::regtype");
    expect(n.rows[0].n).toBe(59);
  });
});
