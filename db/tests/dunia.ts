// A small, fully valid "world": at least one row in every one of the 46 tables ([rev 3.50] now 55; [rev 3.51] 58; [rev 3.52] 59; [rev 3.56] 61), inserted in dependency
// order by the owner role inside pos.rutin (as a routine would), so each _cek_<t> accepts it. The rule,
// guard and unique-index tests start from these rows and change one thing at a time.
// All data is invented (no real business data, spec 10.2): "Toko Uji", "Supplier Uji", 16-digit
// numbers of zeros and ones.
import { createHash } from "node:crypto";
import type pg from "pg";

export type Nilai = string | number | boolean | null | Nilai[] | { [k: string]: Nilai };
export type Baris = Record<string, Nilai>;

/** A deterministic uuid; n >= 100 so it never collides with the Umum id ...0001. */
export function id(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}
export const UMUM = "00000000-0000-0000-0000-000000000001";

export const W = "2027-01-05T03:00:00.000Z"; // 10:00 WIB
export const W2 = "2027-01-05T04:00:00.000Z"; // 11:00 WIB
export const TGL = "2027-01-05"; // tanggal_wib(W)
export const U1 = "uid-uji-1";
export const HEX = (c: string) => c.repeat(64);
export const PANJANG = (n: number) => "x".repeat(n);

/** Primary key columns (default ["id"]). */
export const KUNCI: Record<string, string[]> = {
  pengguna: ["uid"],
  keanggotaan_toko: ["pengguna_uid", "toko_id"],
  rahasia_pengguna: ["pengguna_uid"],
  kunci_urut: ["kelas", "kunci"], // [rev 3.56]
  penghitung_nota: ["toko_id", "tanggal"],
  barang_toqoo: ["kode_kunci"],
  syarat_pelanggan_toko: ["pelanggan_id", "toko_id"],
  syarat_supplier_toko: ["supplier_id", "toko_id"],
};
export const kunciDari = (tabel: string) => KUNCI[tabel] ?? ["id"];

// ids
export const T1 = id(101), T2 = id(102);
export const P1 = id(111), P2 = id(112), P3 = id(113);
export const S1 = id(121), S2 = id(122);
export const B1 = id(131), B2 = id(132), B3 = id(133), B4 = id(134), B5 = id(135);
export const SJ1 = id(141), SJ2 = id(142), SJ3 = id(143), SJ4 = id(144), SJ5 = id(145), SJ6 = id(146);
export const H1 = id(151), H2 = id(152);
export const C1 = id(161), C2 = id(162);
export const BS = id(171), BP = id(172), BM = id(173);
export const PA1 = id(181);
export const SK1 = id(191), SK2 = id(192), SK3 = id(193);
export const PQ1 = id(201), PQ2 = id(202);
export const N1 = id(211), N2 = id(212), N3 = id(213), N4 = id(214);
export const BN1 = id(221), BN2 = id(222), BN3 = id(223);
export const PB1 = id(231), PB2 = id(232), PB3 = id(233), PB4 = id(234);
export const KN1 = id(241), KN2 = id(242), KN3 = id(243);
export const NT1 = id(251), NT2 = id(252);
export const AC1 = id(261), AC2 = id(262);
export const L1 = id(271), L2 = id(272), L3 = id(273);
export const PBL1 = id(281), PBL2 = id(282), PBL3 = id(283), PBL4 = id(284), PBL5 = id(285), PBLR = id(286);
export const BP1 = id(291), BP2 = id(292);
export const MS1 = id(301), MS2 = id(302), MS3 = id(303), MS4 = id(304), MS5 = id(305), MS6 = id(306), MS7 = id(307);
export const MS8 = id(308);
export const SO1 = id(311), SO2 = id(312);
export const HO1 = id(321), HO2 = id(322);
export const KO1 = id(331), KO2 = id(332);
export const TH1 = id(341), TH2 = id(342), TH3 = id(343);
export const BH1 = id(351), BH2 = id(352), BH3 = id(353);
/** [rev 3.21] (decision 291) the kode_hash of a count typed on the PC: sha256('pc:' || id) in hex (0040). */
export const HASH_PC = (x: string) => createHash("sha256").update(`pc:${x}`).digest("hex");
export const PO1 = id(361), PO2 = id(362), PO3 = id(363), POR = id(364);
export const FM1 = id(371), FM2 = id(372);
export const BO1 = id(381), BO3 = id(383);
export const PS1 = id(391), PS2 = id(392), PS3 = id(393), PS4 = id(394);
export const PSU1 = id(401), PSU2 = id(402), PSUR = id(403);
export const MU1 = id(411), MU2 = id(412), MU3 = id(413), MU4 = id(414), MU5 = id(415), MU6 = id(416), MU7 = id(417);
export const AU1 = id(421), AU2 = id(422), AU3 = id(423), AU4 = id(424);
export const KB1 = id(431), KB2 = id(432);
export const KM1 = id(441), KM2 = id(442);
export const KP1 = id(451), KP2 = id(452), KP3 = id(453);
export const PPM = id(461), PPP = id(462), PPD = id(463), PPM2 = id(464), PPP2 = id(465);
export const LA1 = id(471);
export const DG1 = id(481);
// [rev 3.45] 8.6 L1: fixed assets, loans, the opening position and the new money kinds
export const AT1 = id(491), AT2 = id(492), PJ1 = id(493), SN1 = id(494), PL1 = id(495), AT3 = id(496);
export const MU8 = id(501), MU9 = id(502), MU10 = id(503), MU11 = id(504), MU12 = id(505), MU13 = id(506), MU14 = id(507);
// [rev 3.48] 2.3.47 the faktur check
export const CF1 = id(511);
// [rev 3.49] 2.3.48 a transfer from the drawer to the office cash, and its two money rows
export const PU1 = id(521), MU15 = id(522), MU16 = id(523);
// [rev 3.49] an office expense paid from kas (2,000 of the 7,000) and its cancellation (the money back)
export const MU17 = id(531), MU18 = id(532);
// [rev 3.50] 2.3.49-2.3.51 the purchase order: PSN1 approved and received by PBL1 (BP1 links BPS1), PSN2 cancelled
export const PSN1 = id(541), PSN2 = id(542), BPS1 = id(543), BPS2 = id(544), KPS1 = id(545), KPS2 = id(546);
// [rev 3.51] 2.3.52-2.3.54 the payroll: KRY1 (CV, active) with SLG1 active for 2027-01 and SLG2 (2026-12) cancelled by
// SLB1; KRY2 of T2; KRY3 of the CV, switched off, no slip
export const KRY1 = id(551), KRY2 = id(552), KRY3 = id(553), SLG1 = id(554), SLG2 = id(555), SLB1 = id(556);
// [rev 3.51] (decisions 378-380) the payroll payment: SLG1 paid from the bank account (MU19); SLG2 paid (MU20) and given
// back by its mirror (MU21) before its cancellation SLB1
export const MU19 = id(557), MU20 = id(558), MU21 = id(559);
// [rev 3.52] 2.3.55 a project of the tukang C2 (decision 385)
export const PRY1 = id(561);
// [rev 3.53] 2.3.56 the commission payments to C1 (N2 names him, 500): BKM1 400 from the drawer for N2 (PPh 21 10, neto
// 390: MU22); BKM2 100 from the office cash at a rate of 0 (MU23), cancelled by its mirror MU24
export const BKM1 = id(571), BKM2 = id(572), MU22 = id(573), MU23 = id(574), MU24 = id(575);

const ubahOleh = { dibuat_pada: W, diubah_pada: W, diubah_oleh: U1 };

const toko = (o: Baris): Baris => ({
  nama: "Toko Uji", nama_nota: "TOKO UJI", npwp: null, alamat: "Jl. Uji 1", telepon: "0210000000", rekening_bank: null,
  mulai_jual: "2027-01-01", modal_awal_default: 500000, batas_persetujuan_senior: 1000000, batas_kas_keluar_bebas: 100000,
  batas_diskon_bebas: 50000, batas_diskon_bebas_persen: 10, batas_ongkir_bebas: 50000, ongkir_cepat: 30000,
  stok_minus: "peringatan", salinan_cetak: 1, kunci_layar_menit: 5, bayar_campur_boleh: true, transfer_aktif: true, tempo_aktif: true, laporan_pemilik_saja: false,
  pembelian_oleh_senior: false, admin_penuh: false, aktif: true, ...ubahOleh, ...o,
});
const pajak = (o: Baris): Baris => ({
  tarif_ppn_bp: 1200, dpp_pembilang: 11, dpp_penyebut: 12, aturan_pembulatan: "urutan_coretax", dasar_ppn_faktur: "per_baris",
  dasar_ppn_eceran: "total", komisi_dasar_persen: 50, komisi_tarif_bp: 500, komisi_kode_objek: "21-100-01",
  komisi_selisih_penuh: false, // rev 3.52
  kode_transaksi_default: "04", berlaku_surut: false, persetujuan_id: null, catatan: null, berlaku_mulai: "2027-01-01",
  dibuat_pada: "2026-12-31T03:00:00.000Z", dibuat_oleh: U1, pkp: true, harga_termasuk_ppn: true,
  koreksi_bulan_lalu_kurangi_ppn: false, ppn_ongkir_dikreditkan: false, ...o,
});
const supplier = (o: Baris): Baris => ({
  npwp: "0123456789012345", pkp: true, alamat: "Jl. Pemasok", telepon: "021", tempo_hari: 30, harga_termasuk_ppn: true,
  ekspedisi: false, catatan: null, aktif: true, dibuat_oleh: U1, ...ubahOleh, ...o,
});
const barang = (o: Baris): Baris => ({
  toko_id: T1, nama: "Barang Uji", kategori: "Umum", satuan_dasar: "lembar", tebal_mm: 9, ukuran_lembar: "122x244",
  volume_m3: 0.02, stok_minimum: 5, supplier_utama_id: null, supplier_utama_tertunda: null, kode_barang_djp: null,
  qty_pecahan_boleh: false, aktif: true, dibuat_oleh: U1, ...ubahOleh, ...o,
});
const satuan = (o: Baris): Baris => ({ toko_id: T1, kode_satuan_djp: null, aktif: true, ...ubahOleh, ...o });
const pelanggan = (o: Baris): Baris => ({
  telepon: null, alamat: "Jl. Pelanggan 1", orang_badan: "orang_pribadi", jenis_identitas: null, nomor_identitas: null,
  jenis_nota_biasa: "eceran", terima_komisi: false, rekening_komisi: null, status_ptkp: null, catatan_kasir: null,
  aktif: true, dibuat_oleh: U1, ...ubahOleh, ...o,
});
const batch = (o: Baris): Baris => ({
  toko_id: T1, jumlah_baris: 1, total_qty: null, berkas_sha256: HEX("a"), catatan: null, dibuat_oleh: U1, dibuat_pada: W, ...o,
});
const sesiBuka = (o: Baris): Baris => ({
  batch_saldo_awal_id: null, modal_awal: 500000, tanggal: TGL, dibuka_pada: W, dibuka_oleh: U1, catatan_buka: null,
  ditutup_oleh: null, ditutup_pada: null, uang_seharusnya: null, uang_dihitung: null, selisih: null, catatan_tutup: null,
  tutup_otomatis: false, ...o, // tutup_otomatis: rev 3.38
});
const nota = (o: Baris): Baris => ({
  komisi_penerima_id: null, pelanggan_id: C1, pengaturan_pajak_id: P1, sesi_kas_id: SK1, toko_id: T1, asal: "kasir",
  aturan_pembulatan: "urutan_coretax", catatan: null, dibuat_pada: W, diskon: 0, diskon_persetujuan_id: null,
  dpp_nilai_lain: 9167, harga_jual: 10000, jatuh_tempo: null, jenis_nota: "eceran", kasir_nama: "Kasir Uji", kasir_uid: U1,
  keranjang_id: null, kode_transaksi: "04", komisi_jumlah: null, proyek_id: null, mengganti_nota_id: null, nomor_kertas: null, nomor_urut: 1,
  ongkir: 0, pembeli_alamat: null, pembeli_jenis_identitas: null, pembeli_nama: "Pelanggan Uji", pembeli_nomor_identitas: null,
  pembeli_orang_badan: "orang_pribadi", pembulatan: 0, permintaan_aksi_id: PQ1, pkp: true, ppn: 1100, subtotal: 11100,
  tanggal: TGL, tanggal_dimasukkan: null, tarif_ppn_bp: 1200, tingkat_harga: "standar", toko_alamat: "Jl. Uji 1",
  toko_nama_nota: "TOKO UJI", toko_npwp: null, toko_rekening_bank: null, toko_telepon: null, total: 11100, waktu: W, ...o,
});
const barisNota = (o: Baris): Baris => ({
  barang_id: B1, nota_id: N1, satuan_jual_id: SJ1, toko_id: T1, bruto: 11100, dibuat_pada: W, diskon_bagian: 0,
  dpp_nilai_lain: 9167, harga_jual: 10000, harga_persetujuan_id: null, harga_satuan: 11100, isi: 1, jenis_baris: "barang",
  jumlah: 11100, kode_barang: "BRG-1", kode_barang_djp: null, kode_satuan_djp: null, nama_barang: "Barang Uji", no_baris: 1,
  pembulatan: 0, ppn: 1100, qty: 1, qty_dasar: 1, satuan: "lembar", sumber_harga: "tingkat", tingkat_dipakai: "standar", ...o,
});
const bayar = (o: Baris): Baris => ({
  nota_id: N1, piutang_awal_id: null, sesi_kas_id: SK1, toko_id: T1, dibuat_pada: W, jenis: "pada_nota", jumlah: 11100,
  kasir_nama: "Kasir Uji", kasir_uid: U1, kembalian: 8900, metode: "tunai", nota_asal_id: null, permintaan_aksi_id: PQ1,
  referensi: null, tanggal: TGL, uang_diterima: 20000, waktu: W, ...o,
});
const kejadianNota = (o: Baris): Baris => ({
  toko_id: T1, nota_pengganti_id: null, alasan: null, coretax_nomor: null, coretax_status: null, coretax_tanggal: null,
  dibuat_oleh: U1, dibuat_pada: W2, nota_akhir: null, permintaan_aksi_id: PQ1, persetujuan_id: null, tanggal: TGL, waktu: W2, ...o,
});
const ditahan = (o: Baris): Baris => ({
  toko_id: T1, dibuat_pada: W, kasir_uid: U1, muatan: { baris: [] }, nama_tahan: "Pak Uji", selesai_oleh: null,
  selesai_pada: null, status: "ditahan", ...o,
});
const cetak = (o: Baris): Baris => ({
  nota_id: null, pembayaran_id: null, sesi_kas_id: null, toko_id: T1, cetak_ulang: false, dicetak_oleh: null,
  dicetak_pada: null, diminta_oleh: U1, diminta_pada: W, perangkat: null, salinan: 1, status: "menunggu", ...o,
});
const lapisan = (o: Baris): Baris => ({
  barang_id: B1, batch_saldo_awal_id: null, toko_id: T1, biaya_tambahan: 0, dibuat_pada: W, qty_masuk: 10, qty_sisa: 10,
  tanggal_masuk: TGL, ...o,
});
const pembelian = (o: Baris): Baris => ({
  pengaturan_pajak_id: P1, supplier_id: S1, toko_id: T1, alasan: null, cara_bayar: "tempo", catatan: null,
  dasar_biaya: 100000, dibuat_oleh: U1, dibuat_pada: W, dpp_nilai_lain: 91667, harga_jual: 100000, harga_termasuk_ppn: true,
  jatuh_tempo: "2027-02-04", jenis: "pembelian", membalik_pembelian_id: null, mengganti_pembelian_id: null,
  nilai_stok: 100000, pembulatan_nilai: 0, pembulatan_pajak: 0, permintaan_aksi_id: PQ1, pkp_pembeli: true, ppn: 11000,
  ppn_dapat_dikreditkan: true, supplier_pkp: true, tanggal: TGL, tanggal_nota: "2027-01-04", tanggal_terima: TGL,
  total: 111000, waktu: W, ...o,
});
const barisBeli = (o: Baris): Baris => ({
  barang_id: B1, satuan_jual_id: SJ1, toko_id: T1, biaya_satuan: 10000, dasar_biaya: 100000, dibuat_pada: W,
  dpp_nilai_lain: 91667, harga_jual: 100000, harga_satuan: 11100, isi: 1, jumlah: 111000, kode_barang: "BRG-1",
  nama_barang: "Barang Uji", no_baris: 1, pembulatan: 0, pembulatan_nilai: 0, ppn: 11000, qty: 10, qty_dasar: 10,
  satuan: "lembar", ...o,
});
const mutasiStok = (o: Baris): Baris => ({
  barang_id: B1, baris_nota_id: null, baris_pembelian_id: null, batch_saldo_awal_id: null, hasil_opname_id: null,
  lapisan_stok_id: L1, nota_id: null, toko_id: T1, alasan: null, biaya_satuan: 8000, biaya_sementara: false,
  dibuat_oleh: U1, dibuat_pada: W, membalik_mutasi_id: null, permintaan_aksi_id: PQ1, persetujuan_id: null,
  retur_toqoo: false, tanggal: TGL, terbuka: false, waktu: W, ...o,
});
const opname = (o: Baris): Baris => ({
  toko_id: T1, catatan: null, dibuat_pada: W, dimulai_oleh: U1, dimulai_pada: W, lengkap: false, permintaan_aksi_id: PQ1,
  tanggal: TGL, ...o,
});
const tautan = (o: Baris): Baris => ({
  stok_opname_id: SO1, toko_id: T1, area: ["Gudang"], dibuat_oleh: U1, dibuat_pada: W, dibuka_pada: null, dipakai_pada: null,
  ditarik_oleh: null, ditarik_pada: null, hitung_ulang: false, ikat_ponsel: true, kedaluwarsa_pada: "2027-01-05T16:59:00.000Z",
  nama_penghitung: "Penghitung 1", perangkat_hash: null, perangkat_kirim_hash: null, permintaan_aksi_id: PQ1, ...o,
});
const ongkir = (o: Baris): Baris => ({
  supplier_id: S2, toko_id: T1, alasan: null, cara_bayar: "tempo", catatan: null, dibuat_oleh: U1, dibuat_pada: W,
  jatuh_tempo: "2027-02-04", jenis: "ongkir", jumlah: 10000, membalik_pembagian_id: null, metode: "qty",
  nilai_dibagi: 10000, pembulatan_nilai: 0, permintaan_aksi_id: PQ1, ppn_dikreditkan: false, ppn_tertera: 0, tanggal: TGL,
  tanggal_tagihan: "2027-01-04", waktu: W, ...o,
});
const barisOngkir = (o: Baris): Baris => ({
  baris_pembelian_id: BP1, lapisan_stok_id: L2, pembagian_ongkir_id: PO1, toko_id: T1, bagian: 10000, bobot: 10,
  dibuat_pada: W, ongkir_satuan: 1000, pembulatan_nilai: 0, qty_dasar: 10, ...o,
});
const selesai = (o: Baris): Baris => ({
  barang_id: B1, baris_pembagian_ongkir_id: null, lapisan_stok_id: L1, mutasi_stok_id: null, toko_id: T1,
  biaya_sebenarnya: null, biaya_sementara: null, dibuat_oleh: U1, dibuat_pada: W2, membalik_penyelesaian_id: null,
  ongkir_satuan: null, permintaan_aksi_id: PQ1, tanggal: TGL, waktu: W2, ...o,
});
const bayarSupplier = (o: Baris): Baris => ({
  sesi_kas_id: null, supplier_id: S1, toko_id: T1, alasan: null, catatan: null, dibuat_oleh: U1, dibuat_pada: W,
  membalik_pembayaran_id: null, permintaan_aksi_id: PQ1, referensi: null, tanggal: TGL, waktu: W, ...o,
});
const uang = (o: Baris): Baris => ({
  nota_id: null, pembayaran_id: null, pembayaran_supplier_id: null, piutang_awal_id: null, sesi_kas_id: SK1, toko_id: T1,
  catatan: null, dibuat_oleh: U1, dibuat_pada: W, permintaan_aksi_id: PQ1, persetujuan_id: null, retur_toqoo: false,
  tanggal: TGL, tempat: "laci", utang_supplier_lama: false, waktu: W, utang_lama: false, ...o, // utang_lama: rev 3.45
});
const alokasi = (o: Baris): Baris => ({
  mutasi_uang_id: null, pembagian_ongkir_id: null, pembayaran_supplier_id: null, pembelian_id: null, supplier_id: S1,
  toko_id: T1, dari_pembagian_ongkir_id: null, dari_pembelian_id: null, dibuat_oleh: U1, dibuat_pada: W,
  permintaan_aksi_id: PQ1, tanggal: TGL, ...o,
});
const keputusan = (o: Baris): Baris => ({
  pembagian_ongkir_id: null, pembelian_id: PBL1, toko_id: T1, alasan: "Faktur tidak diterima", dibuat_oleh: U1,
  dibuat_pada: W, jenis: "dibebankan", jumlah: 11000, membalik_keputusan_id: null, permintaan_aksi_id: PQ1, tanggal: TGL,
  waktu: W, ...o,
});
const persetujuan = (o: Baris): Baris => ({
  nota_id: N1, toko_id: T1, alasan: null, cara: null, catatan: null, dibuat_pada: W, diminta_oleh: null,
  diputuskan_oleh: null, jenis_aksi: "diskon", kedaluwarsa_pada: null, keputusan: null, kunci_pakai: null,
  kunci_putusan: null, nilai_banding: 100000, nilai_selisih: 5000, permintaan_aksi_id: PQ1, permintaan_id: null,
  rincian: {}, rujukan_id: null, ...o,
});

/** One step of the world: an insert (named row) or an update of an earlier row. */
export type Langkah =
  | { nama: string; tabel: string; baris: Baris }
  | { ubah: string; tabel: string; set: Baris };

const r = (nama: string, tabel: string, baris: Baris): Langkah => ({ nama, tabel, baris });

export const DUNIA: Langkah[] = [
  r("T1", "toko", toko({ id: T1, kode: "CV", awalan_nota: "CV" })),
  r("T2", "toko", toko({ id: T2, kode: "TK2", awalan_nota: "TK", mulai_jual: "2027-02-01" })),
  r("P1", "pengaturan_pajak", pajak({ id: P1, toko_id: T1 })),
  r("P2", "pengaturan_pajak", pajak({ id: P2, toko_id: T2, pkp: false })),
  // an approved back-dated row (3.1): may start before its own creation date
  r("P3", "pengaturan_pajak", pajak({ id: P3, toko_id: T1, berlaku_surut: true, persetujuan_id: id(999), catatan: "SPPKP uji",
    berlaku_mulai: "2026-12-01", dibuat_pada: W })),
  r("U1", "pengguna", { uid: U1, nama: "Kasir Uji", aktif: true, dibuat_pada: W, diubah_pada: W }),
  r("KT1", "keanggotaan_toko", { pengguna_uid: U1, toko_id: T1, peran: "kasir", aktif: true, ...ubahOleh }),
  r("RP1", "rahasia_pengguna", { pengguna_uid: U1, pin_hash: null, salah_berturut: 0, terkunci_sampai: null, diubah_pada: W }),
  r("KU1", "kunci_urut", { kelas: 7102, kunci: 1, urut: 1 }), // [rev 3.56] 2.3.57
  r("PN1", "penghitung_nota", { toko_id: T1, tanggal: TGL, nomor_terakhir: 1, diubah_pada: W }),
  r("S1", "supplier", supplier({ id: S1, nama: "Supplier Uji", nama_kunci: "supplier uji" })),
  r("S2", "supplier", supplier({ id: S2, nama: "Ekspedisi Uji", nama_kunci: "ekspedisi uji", ekspedisi: true, npwp: null })),
  r("SS1", "syarat_supplier_toko", { supplier_id: S1, toko_id: T1, tempo_hari: 30, catatan: null, ...ubahOleh }),
  r("B1", "barang", barang({ id: B1, kode: "BRG-1", kode_kunci: "brg-1", supplier_utama_id: S1 })),
  r("B2", "barang", barang({ id: B2, toko_id: T2, kode: "BRG-2", kode_kunci: "brg-2" })),
  // a meter item that may be sold in tenths (barang.qty_pecahan_boleh, 2.1 rule 7, rev 3.4)
  r("B3", "barang", barang({ id: B3, kode: "Brg-3", kode_kunci: "brg-3", satuan_dasar: "meter", tebal_mm: null,
    ukuran_lembar: null, volume_m3: null, stok_minimum: null, supplier_utama_tertunda: "Pemasok Baru", qty_pecahan_boleh: true })),
  // [rev 3.28] a twin pair (barang.kembaran_id, decision 300): B5 of store 2 (old stock) names B4 of the CV
  r("B4", "barang", barang({ id: B4, kode: "BRG-4", kode_kunci: "brg-4" })),
  r("B5", "barang", barang({ id: B5, toko_id: T2, kode: "BRG-4-P", kode_kunci: "brg-4-p", kembaran_id: B4 })),
  r("BT1", "barang_toqoo", { kode_kunci: "tq-001", kode_toqoo: " TQ-001", nama_toqoo: "Barang di Toqoo", barang_id: B1,
    dibuat_pada: W, diubah_pada: W, diubah_oleh: U1 }),
  r("SJ1", "satuan_jual", satuan({ id: SJ1, barang_id: B1, satuan: "lembar", isi: 1, urutan: 1 })),
  r("SJ2", "satuan_jual", satuan({ id: SJ2, barang_id: B1, satuan: "dus", isi: 10, urutan: 2 })),
  r("SJ3", "satuan_jual", satuan({ id: SJ3, barang_id: B2, toko_id: T2, satuan: "lembar", isi: 1, urutan: 1 })),
  r("SJ4", "satuan_jual", satuan({ id: SJ4, barang_id: B3, satuan: "meter", isi: 1, urutan: 1 })),
  // a roll of 25 m: B3's base unit may not become 'roll' while this unit has isi 25 (barang:satuan_dasar_isi)
  r("SJ5", "satuan_jual", satuan({ id: SJ5, barang_id: B3, satuan: "roll", isi: 25, urutan: 2 })),
  // a "setengah lembar" unit (isi 0.5) of B1, whose switch is off: 1 of it is half a sheet, refused (decision 151)
  r("SJ6", "satuan_jual", satuan({ id: SJ6, barang_id: B1, satuan: "setengah", isi: 0.5, urutan: 3 })),
  r("H1", "harga", { id: H1, barang_id: B1, satuan_jual_id: SJ1, toko_id: T1, tingkat: "standar", harga: 12000,
    sumber: "layar", batch_impor: null, dibuat_pada: W, dibuat_oleh: U1 }),
  r("H2", "harga", { id: H2, barang_id: B1, satuan_jual_id: SJ1, toko_id: T1, tingkat: "tukang", harga: null,
    sumber: "impor", batch_impor: "IMPOR-1", dibuat_pada: W, dibuat_oleh: U1 }),
  r("C1", "pelanggan", pelanggan({ id: C1, kode: "PLG-1", kode_kunci: "plg-1", nama: "Pelanggan Uji", jenis: "langganan",
    jenis_identitas: "nik", nomor_identitas: "1000000000000001", jenis_nota_biasa: "faktur_pajak", terima_komisi: true,
    rekening_komisi: "Bank Uji 000" })),
  r("C2", "pelanggan", pelanggan({ id: C2, kode: "PLG-2", kode_kunci: "plg-2", nama: "Tukang Uji", jenis: "tukang" })),
  r("SP1", "syarat_pelanggan_toko", { pelanggan_id: C1, toko_id: T1, tingkat_harga: "langganan", tempo_boleh: true,
    limit_tempo: 5000000, lama_tempo_hari: 30, ...ubahOleh }),
  // [rev 3.52] a project of C2 (shared by both stores); N3 (store 2) names it
  r("PRY1", "proyek", { id: PRY1, nama: "Rumah Uji  Satu", nama_kunci: "rumah uji satu", tukang_id: C2, pemilik_rumah: "Pemilik Uji",
    alamat: "Jl. Proyek 1", catatan: null, aktif: true, dibuat_oleh: U1, ...ubahOleh }),
  r("BS", "batch_saldo_awal", batch({ id: BS, jenis: "stok", nomor_batch: "STOK-1", total_qty: 10, total_nilai: 80000 })),
  r("BP", "batch_saldo_awal", batch({ id: BP, jenis: "piutang_awal", nomor_batch: "PIUTANG-1", total_nilai: 50000 })),
  r("BM", "batch_saldo_awal", batch({ id: BM, jenis: "modal_awal", nomor_batch: "MODAL-1", total_nilai: 500000 })),
  r("PA1", "piutang_awal", { id: PA1, batch_saldo_awal_id: BP, pelanggan_id: C1, toko_id: T1, nomor_asal: "AWAL-001",
    tanggal_asal: "2026-11-01", jatuh_tempo: "2026-12-01", jumlah: 50000, catatan: "Belum dicek dengan pelanggan saat dimuat; ",
    dibuat_oleh: U1, dibuat_pada: W }),
  r("SK1", "sesi_kas", sesiBuka({ id: SK1, toko_id: T1, toko_terbuka: T1 })),
  r("SK2", "sesi_kas", sesiBuka({ id: SK2, toko_id: T1, toko_terbuka: null, batch_saldo_awal_id: BM, tanggal: "2027-01-04",
    dibuka_pada: "2027-01-04T03:00:00.000Z", ditutup_oleh: U1, ditutup_pada: "2027-01-04T10:00:00.000Z",
    uang_seharusnya: 500000, uang_dihitung: 499000, selisih: -1000, catatan_tutup: "kurang seribu" })),
  r("SK3", "sesi_kas", sesiBuka({ id: SK3, toko_id: T2, toko_terbuka: T2 })),
  r("PQ1", "permintaan_aksi", { id: PQ1, aksi: "simpan_nota", dibuat_pada: W, durasi_ms: 12, hasil: "ok", jalur: "A",
    jawaban: { ok: true }, kode: "OK", kunci: id(901), kunci_tetap: id(901), muatan: {}, ref_galat: null, selesai_pada: W,
    toko_id: T1, uid_pemanggil: U1 }),
  r("PQ2", "permintaan_aksi", { id: PQ2, aksi: "simpan_nota", dibuat_pada: W, durasi_ms: 3, hasil: "ditolak", jalur: "B",
    jawaban: { ok: false }, kode: "STOK_KURANG", kunci: id(902), kunci_tetap: null, muatan: {}, ref_galat: null,
    selesai_pada: W, toko_id: T1, uid_pemanggil: U1 }),
  r("N1", "nota", nota({ id: N1, nomor: "CV-0105-001", kunci_perangkat: id(911) })),
  r("N2", "nota", nota({ id: N2, asal: "pengganti", nomor_urut: null, mengganti_nota_id: N1, nomor: "CV-0105-001-G",
    kunci_perangkat: id(912), waktu: W2, komisi_penerima_id: C1, komisi_jumlah: 500 })),
  r("N3", "nota", nota({ id: N3, toko_id: T2, pelanggan_id: C2, pengaturan_pajak_id: P2, sesi_kas_id: SK3, pkp: false,
    harga_jual: 11100, dpp_nilai_lain: 0, ppn: 0, nomor: "TK-0105-001", kunci_perangkat: id(913), proyek_id: PRY1 })),
  r("N4", "nota", nota({ id: N4, asal: "kertas", nomor_urut: null, nomor_kertas: "K-001", tanggal: "2027-01-03",
    tanggal_dimasukkan: TGL, nomor: "CV-K-001", kunci_perangkat: id(914), jenis_nota: "faktur_pajak",
    jatuh_tempo: "2027-02-03", sesi_kas_id: null })),
  r("BN1", "baris_nota", barisNota({ id: BN1 })),
  r("BN2", "baris_nota", barisNota({ id: BN2, no_baris: 2, jenis_baris: "ongkir", barang_id: null, satuan_jual_id: null,
    isi: null, qty: 1, qty_dasar: 0, sumber_harga: "ongkir", nama_barang: "Ongkos kirim", harga_satuan: 5000, bruto: 5000,
    jumlah: 5000, harga_jual: 4505, ppn: 495, dpp_nilai_lain: 4130, kode_barang: null, satuan: null, tingkat_dipakai: null })),
  // a fractional quantity: bruto = bagi_bulat(1.5 * 1000 * 1001, 1000) = 1502 (half up)
  r("BN3", "baris_nota", barisNota({ id: BN3, no_baris: 3, barang_id: B3, satuan_jual_id: SJ4, qty: 1.5, qty_dasar: 1.5,
    harga_satuan: 1001, bruto: 1502, jumlah: 1502, harga_jual: 1353, ppn: 149, dpp_nilai_lain: 1240, kode_barang: "Brg-3",
    satuan: "meter" })),
  r("PB1", "pembayaran", bayar({ id: PB1 })),
  r("PB2", "pembayaran", bayar({ id: PB2, nota_id: null, piutang_awal_id: PA1, sesi_kas_id: null, jenis: "pelunasan",
    metode: "transfer", jumlah: 10000, referensi: "TRF-1", uang_diterima: null, kembalian: null })),
  r("PB3", "pembayaran", bayar({ id: PB3, nota_id: N2, nota_asal_id: N1, jenis: "pindahan", metode: "pindahan",
    sesi_kas_id: null, uang_diterima: null, kembalian: null })),
  r("PB4", "pembayaran", bayar({ id: PB4, nota_id: N4, metode: "tempo", sesi_kas_id: null, uang_diterima: null, kembalian: null })),
  r("KN1", "kejadian_nota", kejadianNota({ id: KN1, nota_id: N1, jenis: "diganti", nota_akhir: N1, nota_pengganti_id: N2,
    alasan: "Salah harga" })),
  r("KN2", "kejadian_nota", kejadianNota({ id: KN2, nota_id: N2, jenis: "coretax", coretax_nomor: "0400270000001",
    coretax_tanggal: TGL, coretax_status: "Approved" })),
  r("KN3", "kejadian_nota", kejadianNota({ id: KN3, nota_id: N4, jenis: "tugas_coretax", coretax_status: "perlu_pengganti" })),
  r("NT1", "nota_ditahan", ditahan({ id: NT1 })),
  r("NT2", "nota_ditahan", ditahan({ id: NT2, nama_tahan: "Bu Uji" })),
  { ubah: "NT2", tabel: "nota_ditahan", set: { status: "dilanjutkan", selesai_pada: W2, selesai_oleh: U1 } },
  r("AC1", "antrian_cetak", cetak({ id: AC1, jenis_dokumen: "nota", nota_id: N1 })),
  r("AC2", "antrian_cetak", cetak({ id: AC2, jenis_dokumen: "kwitansi", pembayaran_id: PB1, perangkat: "printer-1" })),
  { ubah: "AC2", tabel: "antrian_cetak", set: { status: "dicetak", dicetak_pada: W2, dicetak_oleh: U1 } },
  r("L1", "lapisan_stok", lapisan({ id: L1, batch_saldo_awal_id: BS, biaya_satuan: 8000, sumber: "saldo_awal" })),
  r("L2", "lapisan_stok", lapisan({ id: L2, biaya_satuan: 10000, sumber: "pembelian" })),
  r("L3", "lapisan_stok", lapisan({ id: L3, biaya_satuan: 10000, sumber: "pembelian" })),
  // [rev 3.50] two purchase orders of the CV (2.3.49-2.3.51): PSN1 approved (PBL1 realises it), PSN2 cancelled
  r("PSN1", "pesanan_pembelian", { id: PSN1, toko_id: T1, nomor: "CV-PO-2701-001", supplier_id: S1, tanggal: TGL,
    harga_termasuk_ppn: true, catatan: null, total: 111000, supplier_pkp: true, dibuat_oleh: U1, permintaan_aksi_id: PQ1, dibuat_pada: W }),
  r("BPS1", "baris_pesanan_pembelian", { id: BPS1, po_id: PSN1, toko_id: T1, urutan: 1, barang_id: B1, satuan_jual_id: SJ1,
    qty: 10, isi: 1, qty_dasar: 10, harga_satuan: 11100, dibuat_pada: W }),
  r("KPS1", "kejadian_po", { id: KPS1, po_id: PSN1, toko_id: T1, jenis: "disetujui", po_akhir: null, catatan: null,
    dibuat_oleh: U1, permintaan_aksi_id: PQ1, dibuat_pada: W }),
  r("PSN2", "pesanan_pembelian", { id: PSN2, toko_id: T1, nomor: "CV-PO-2701-002", supplier_id: S1, tanggal: TGL,
    harga_termasuk_ppn: false, catatan: "PO uji", total: 22200, supplier_pkp: true, dibuat_oleh: U1, permintaan_aksi_id: PQ1, dibuat_pada: W }),
  r("BPS2", "baris_pesanan_pembelian", { id: BPS2, po_id: PSN2, toko_id: T1, urutan: 1, barang_id: B3, satuan_jual_id: SJ5,
    qty: 0.5, isi: 25, qty_dasar: 12.5, harga_satuan: 40000, dibuat_pada: W }),
  r("KPS2", "kejadian_po", { id: KPS2, po_id: PSN2, toko_id: T1, jenis: "dibatalkan", po_akhir: PSN2, catatan: "Batal uji",
    dibuat_oleh: U1, permintaan_aksi_id: PQ1, dibuat_pada: W }),
  r("PBL1", "pembelian", pembelian({ id: PBL1, nomor_nota: "INV-001", nomor_nota_kunci: "inv-001", kunci_perangkat: id(921),
    po_id: PSN1 })),
  r("PBL2", "pembelian", pembelian({ id: PBL2, nomor_nota: " INV-002", nomor_nota_kunci: "inv-002", kunci_perangkat: id(922),
    cara_bayar: "tunai", jatuh_tempo: "2027-01-04" })),
  // not PKP supplier: no PPN, the whole price is cost
  r("PBL4", "pembelian", pembelian({ id: PBL4, nomor_nota: "INV-004", nomor_nota_kunci: "inv-004", kunci_perangkat: id(924),
    supplier_pkp: false, ppn_dapat_dikreditkan: false, ppn: 0, dpp_nilai_lain: 0, harga_jual: 50000, total: 50000,
    dasar_biaya: 50000, nilai_stok: 50000 })),
  // PKP supplier, prices excluding PPN
  r("PBL5", "pembelian", pembelian({ id: PBL5, nomor_nota: "INV-005", nomor_nota_kunci: "inv-005", kunci_perangkat: id(925),
    harga_termasuk_ppn: false })),
  r("BP1", "baris_pembelian", barisBeli({ id: BP1, pembelian_id: PBL1, lapisan_stok_id: L2, po_baris_id: BPS1 })),
  r("BP2", "baris_pembelian", barisBeli({ id: BP2, pembelian_id: PBL2, lapisan_stok_id: L3 })),
  r("PBLR", "pembelian", pembelian({ id: PBLR, jenis: "pembalikan", membalik_pembelian_id: PBL2, nomor_nota: " INV-002",
    nomor_nota_kunci: "inv-002", kunci_perangkat: id(926), cara_bayar: "tunai", jatuh_tempo: "2027-01-04",
    harga_jual: -100000, dpp_nilai_lain: -91667, ppn: -11000, pembulatan_pajak: 0, total: -111000, dasar_biaya: -100000,
    nilai_stok: -100000, pembulatan_nilai: 0, alasan: "Salah input" })),
  r("PBL3", "pembelian", pembelian({ id: PBL3, mengganti_pembelian_id: PBL2, nomor_nota: "INV-002", nomor_nota_kunci: "inv-002",
    kunci_perangkat: id(923) })),
  r("MS1", "mutasi_stok", mutasiStok({ id: MS1, jenis: "saldo_awal", qty: 10, nilai: 80000, batch_saldo_awal_id: BS })),
  r("MS2", "mutasi_stok", mutasiStok({ id: MS2, jenis: "penjualan", qty: -1, nilai: -8000, nota_id: N1, baris_nota_id: BN1 })),
  r("MS3", "mutasi_stok", mutasiStok({ id: MS3, jenis: "penjualan", qty: -1, nilai: -7000, biaya_satuan: 7000, nota_id: N1,
    baris_nota_id: BN1, terbuka: true, lapisan_stok_id: null, biaya_sementara: true })),
  r("MS4", "mutasi_stok", mutasiStok({ id: MS4, jenis: "koreksi", qty: 1, nilai: 8000, nota_id: N1, baris_nota_id: BN1,
    membalik_mutasi_id: MS2 })),
  r("MS5", "mutasi_stok", mutasiStok({ id: MS5, jenis: "pembelian", qty: 10, nilai: 100000, biaya_satuan: 10000,
    lapisan_stok_id: L2, baris_pembelian_id: BP1 })),
  // a fractional quantity: nilai = bagi_bulat(0.5 * 1000 * 8001, 1000) = 4001 (half up)
  r("MS7", "mutasi_stok", mutasiStok({ id: MS7, jenis: "penyesuaian", qty: 0.5, nilai: 4001, biaya_satuan: 8001,
    retur_toqoo: true, alasan: "retur Toqoo" })),
  // the open half of a pindah_lapisan pair (4.6 step 5b): no layer, provisional cost, carries the sale's
  // references and the reversed purchase line
  r("MS8", "mutasi_stok", mutasiStok({ id: MS8, jenis: "pindah_lapisan", qty: -1, nilai: -10000, biaya_satuan: 10000,
    terbuka: true, lapisan_stok_id: null, biaya_sementara: true, baris_pembelian_id: BP1, nota_id: N1, baris_nota_id: BN1 })),
  r("SO1", "stok_opname", opname({ id: SO1, jenis: "stok", judul: "Opname Januari", area: ["Gudang", "Depan"] })),
  r("SO2", "stok_opname", opname({ id: SO2, jenis: "awal", judul: "Hitung awal", area: ["Semua"], lengkap: true })),
  r("HO1", "hasil_opname", { id: HO1, barang_id: B1, stok_opname_id: SO1, toko_id: T1, dibuat_pada: W, nilai_selisih: -32000,
    penghitung: "Penghitung 1", qty_hitung: 5, qty_sistem: 9, selisih: -4, sumber: "dihitung", waktu_acuan: W }),
  r("HO2", "hasil_opname", { id: HO2, barang_id: B3, stok_opname_id: SO2, toko_id: T1, dibuat_pada: W, nilai_selisih: null,
    penghitung: "Penghitung 1", qty_hitung: 0, qty_sistem: null, selisih: null, sumber: "tidak_dihitung_nol", waktu_acuan: W }),
  r("MS6", "mutasi_stok", mutasiStok({ id: MS6, jenis: "opname", qty: -4, nilai: -32000, hasil_opname_id: HO1 })),
  r("KO1", "kejadian_opname", { id: KO1, stok_opname_id: SO1, toko_id: T1, alasan: null, catatan: null, dibuat_oleh: U1,
    dibuat_pada: W, jenis: "ditutup", opname_akhir: null, permintaan_aksi_id: PQ1, tanggal: TGL, waktu: W }),
  r("KO2", "kejadian_opname", { id: KO2, stok_opname_id: SO2, toko_id: T1, alasan: null, catatan: null, dibuat_oleh: U1,
    dibuat_pada: W, jenis: "disetujui", opname_akhir: SO2, permintaan_aksi_id: PQ1, tanggal: TGL, waktu: W }),
  r("TH1", "tautan_hitung", tautan({ id: TH1, kode_hash: HEX("b") })),
  r("TH2", "tautan_hitung", tautan({ id: TH2, kode_hash: HEX("c"), area: ["Gudang", "Depan"], nama_penghitung: "Penghitung 2" })),
  { ubah: "TH2", tabel: "tautan_hitung", set: { dibuka_pada: W2, perangkat_hash: HEX("d") } },
  r("BH1", "baris_hitung", { id: BH1, barang_id: B1, satuan_jual_id: SJ2, stok_opname_id: SO1, tautan_hitung_id: TH1,
    toko_id: T1, area: "Gudang", dibuat_pada: W, diketik_pada: W, diterima_pada: W, isi: 10, no_baris: 1,
    permintaan_aksi_id: PQ1, qty: 1, qty_dasar: 10, satuan: "dus", waktu_disesuaikan: false }),
  // a meter item counted in tenths (2.1 rule 7): 12.5 m
  r("BH2", "baris_hitung", { id: BH2, barang_id: B3, satuan_jual_id: SJ4, stok_opname_id: SO1, tautan_hitung_id: TH1,
    toko_id: T1, area: "Gudang", dibuat_pada: W, diketik_pada: W, diterima_pada: W, isi: 1, no_baris: 2,
    permintaan_aksi_id: PQ1, qty: 12.5, qty_dasar: 12.5, satuan: "meter", waktu_disesuaikan: false }),
  // [rev 3.21] (decision 291) a count typed on the PC (kirim_hitung_pc): an internal link made and used in one call by its
  // counter (no code, no device), and its row in base units at the server's time, with a note
  r("TH3", "tautan_hitung", tautan({ id: TH3, kode_hash: HASH_PC(TH3), area: ["Depan"], ikat_ponsel: false, penghitung_uid: U1,
    kedaluwarsa_pada: W, nama_penghitung: "Pengguna Uji" })),
  r("BH3", "baris_hitung", { id: BH3, barang_id: B3, satuan_jual_id: SJ4, stok_opname_id: SO1, tautan_hitung_id: TH3,
    toko_id: T1, area: "Depan", dibuat_pada: W, diketik_pada: W, diterima_pada: W, isi: 1, no_baris: 1,
    permintaan_aksi_id: PQ1, qty: 3, qty_dasar: 3, satuan: "meter", waktu_disesuaikan: false, catatan: "Rak bawah" }),
  { ubah: "TH3", tabel: "tautan_hitung", set: { dipakai_pada: W } },
  r("PO1", "pembagian_ongkir", ongkir({ id: PO1, nomor_tagihan: "ONG-001", kunci_perangkat: id(931) })),
  r("PO2", "pembagian_ongkir", ongkir({ id: PO2, nomor_tagihan: "ONG-002", kunci_perangkat: id(932) })),
  r("PO3", "pembagian_ongkir", ongkir({ id: PO3, nomor_tagihan: "ONG-003", kunci_perangkat: id(933), metode: "volume" })),
  r("POR", "pembagian_ongkir", ongkir({ id: POR, nomor_tagihan: "ONG-002", kunci_perangkat: id(934), jenis: "pembalikan",
    membalik_pembagian_id: PO2, jumlah: -10000, nilai_dibagi: -10000, alasan: "Tagihan batal" })),
  r("FM1", "faktur_masukan", { id: FM1, pembagian_ongkir_id: null, pembelian_id: PBL1, toko_id: T1, alasan: null,
    dapat_dikreditkan: true, dibuat_oleh: U1, dibuat_pada: W, dpp: 91667, jenis: "diterima", nomor_faktur: "0400270000001",
    permintaan_aksi_id: PQ1, pkp_pembeli_pada_faktur: true, ppn: 11000, tanggal: TGL, tanggal_faktur: "2027-01-04" }),
  r("FM2", "faktur_masukan", { id: FM2, pembagian_ongkir_id: PO1, pembelian_id: null, toko_id: T1, alasan: "Faktur batal",
    dapat_dikreditkan: false, dibuat_oleh: U1, dibuat_pada: W, dpp: null, jenis: "dibatalkan", nomor_faktur: null,
    permintaan_aksi_id: PQ1, pkp_pembeli_pada_faktur: null, ppn: null, tanggal: TGL, tanggal_faktur: null }),
  r("BO1", "baris_pembagian_ongkir", barisOngkir({ id: BO1 })),
  // metode 'volume': bobot = qty_dasar * volume_m3 = 10 * 0.02
  r("BO3", "baris_pembagian_ongkir", barisOngkir({ id: BO3, pembagian_ongkir_id: PO3, bobot: 0.2 })),
  { ubah: "L2", tabel: "lapisan_stok", set: { qty_sisa: 7 } },
  r("PS1", "penyelesaian_stok", selesai({ id: PS1, jenis: "stok_minus", mutasi_stok_id: MS3, biaya_sementara: 7000,
    biaya_sebenarnya: 8000, qty: 1, nilai_hpp: 1000, nilai_stok: -1000 })),
  r("PS2", "penyelesaian_stok", selesai({ id: PS2, jenis: "balik_stok_minus", mutasi_stok_id: MS3, biaya_sementara: 7000,
    biaya_sebenarnya: 8000, qty: -1, nilai_hpp: -1000, nilai_stok: 1000, membalik_penyelesaian_id: PS1 })),
  r("PS3", "penyelesaian_stok", selesai({ id: PS3, jenis: "ongkir_susulan", lapisan_stok_id: L2, baris_pembagian_ongkir_id: BO1,
    ongkir_satuan: 1000, qty: 3, nilai_hpp: 3000, nilai_stok: 7000 })),
  r("PS4", "penyelesaian_stok", selesai({ id: PS4, jenis: "balik_ongkir_susulan", lapisan_stok_id: L2,
    baris_pembagian_ongkir_id: BO1, ongkir_satuan: -1000, qty: 3, nilai_hpp: -3000, nilai_stok: -7000 })),
  r("PSU1", "pembayaran_supplier", bayarSupplier({ id: PSU1, jenis: "bayar", tempat: "laci", sesi_kas_id: SK1, jumlah: 50000 })),
  r("PSU2", "pembayaran_supplier", bayarSupplier({ id: PSU2, jenis: "bayar", tempat: "rekening", jumlah: 30000, referensi: "TRF-2" })),
  r("PSUR", "pembayaran_supplier", bayarSupplier({ id: PSUR, jenis: "pembalikan", tempat: "rekening", jumlah: -30000,
    membalik_pembayaran_id: PSU2, alasan: "Salah transfer" })),
  r("MU1", "mutasi_uang", uang({ id: MU1, jenis: "penjualan", jumlah: 11100, nota_id: N1, pembayaran_id: PB1 })),
  r("MU2", "mutasi_uang", uang({ id: MU2, jenis: "biaya", jumlah: -5000, catatan: "Listrik" })),
  r("MU3", "mutasi_uang", uang({ id: MU3, jenis: "pembelian_tunai", jumlah: -20000 })),
  r("MU4", "mutasi_uang", uang({ id: MU4, jenis: "bayar_supplier", jumlah: -50000, pembayaran_supplier_id: PSU1 })),
  r("MU5", "mutasi_uang", uang({ id: MU5, jenis: "setor_bank", jumlah: 100000, tempat: "rekening", sesi_kas_id: null })),
  r("MU6", "mutasi_uang", uang({ id: MU6, jenis: "kas_keluar_lain", jumlah: -1000, utang_supplier_lama: true })),
  r("MU7", "mutasi_uang", uang({ id: MU7, jenis: "pelunasan_piutang_awal", jumlah: 10000, tempat: "rekening", sesi_kas_id: null,
    piutang_awal_id: PA1, pembayaran_id: PB2 })),
  r("AU1", "alokasi_utang_supplier", alokasi({ id: AU1, pembelian_id: PBL1, sumber: "pembayaran", pembayaran_supplier_id: PSU1,
    jumlah: 50000 })),
  r("AU2", "alokasi_utang_supplier", alokasi({ id: AU2, pembelian_id: PBL1, sumber: "kas_tunai", mutasi_uang_id: MU3, jumlah: 20000 })),
  r("AU3", "alokasi_utang_supplier", alokasi({ id: AU3, pembelian_id: PBL3, sumber: "pindahan", dari_pembelian_id: PBL2, jumlah: 111000 })),
  r("AU4", "alokasi_utang_supplier", alokasi({ id: AU4, pembagian_ongkir_id: PO1, supplier_id: S2, sumber: "pindahan",
    dari_pembagian_ongkir_id: PO2, jumlah: 10000 })),
  r("KB1", "kategori_biaya", { id: KB1, toko_id: T1, aktif: true, nama: "Listrik  Air", nama_kunci: "listrik air", urutan: 1, ...ubahOleh }),
  r("KB2", "kategori_biaya", { id: KB2, toko_id: T1, aktif: false, nama: "Lama", nama_kunci: "lama", urutan: 2, ...ubahOleh }),
  r("KM1", "kategori_mutasi_uang", { id: KM1, kategori_biaya_id: KB1, mutasi_uang_id: MU2, toko_id: T1, dibuat_oleh: U1,
    dibuat_pada: W, permintaan_aksi_id: PQ1 }),
  r("KM2", "kategori_mutasi_uang", { id: KM2, kategori_biaya_id: null, mutasi_uang_id: MU6, toko_id: T1, dibuat_oleh: U1,
    dibuat_pada: W, permintaan_aksi_id: PQ1 }),
  r("KP1", "keputusan_ppn_masukan", keputusan({ id: KP1 })),
  r("KP2", "keputusan_ppn_masukan", keputusan({ id: KP2, jenis: "pembalikan", membalik_keputusan_id: KP1, alasan: "Faktur datang" })),
  // dikreditkan on a freight bill whose own flag is false, from a PKP carrier
  r("KP3", "keputusan_ppn_masukan", keputusan({ id: KP3, pembelian_id: null, pembagian_ongkir_id: PO1, jenis: "dikreditkan", jumlah: 1000 })),
  // [rev 3.45] 8.6 L1. T1 sells from 2027-01-01: AT1 is an opening asset with depreciation taken, AT2 bought on TGL;
  // AT3 an opening asset written off on TGL; PJ1 an opening loan of 10,000,000, then received 2,000,000 more and
  // repaid 3,000,000 (balance 9,000,000)
  r("AT1", "aset_tetap", { id: AT1, toko_id: T1, nama: "Mobil Uji", tanggal_perolehan: "2025-06-01", harga_perolehan: 160000000,
    kelompok_fiskal: "2", umur_komersial_bulan: 96, metode_fiskal: "saldo_menurun", akumulasi_komersial_awal: 30000000,
    akumulasi_fiskal_awal: 50000000, tanggal_dilepas: null, harga_jual: null, dibuat_oleh: U1, ...ubahOleh }),
  r("AT2", "aset_tetap", { id: AT2, toko_id: T1, nama: "Gudang Uji", tanggal_perolehan: TGL, harga_perolehan: 5000000,
    kelompok_fiskal: "bangunan_tidak_permanen", umur_komersial_bulan: 120, metode_fiskal: "garis_lurus", akumulasi_komersial_awal: 0,
    akumulasi_fiskal_awal: 0, tanggal_dilepas: null, harga_jual: null, dibuat_oleh: U1, ...ubahOleh }),
  r("AT3", "aset_tetap", { id: AT3, toko_id: T1, nama: "Rak Uji", tanggal_perolehan: "2024-01-01", harga_perolehan: 1000000,
    kelompok_fiskal: "1", umur_komersial_bulan: 48, metode_fiskal: "garis_lurus", akumulasi_komersial_awal: 750000,
    akumulasi_fiskal_awal: 750000, tanggal_dilepas: TGL, harga_jual: 0, dibuat_oleh: U1, ...ubahOleh }),
  r("PJ1", "pinjaman", { id: PJ1, toko_id: T1, pemberi: "Bank Uji", tanggal: "2026-10-01", saldo_awal: 10000000, catatan: null,
    lunas: false, dibuat_oleh: U1, ...ubahOleh }),
  r("MU8", "mutasi_uang", uang({ id: MU8, jenis: "setoran_modal", jumlah: 3000000, catatan: "Tambah modal" })),
  r("MU9", "mutasi_uang", uang({ id: MU9, jenis: "terima_pinjaman", jumlah: 2000000, pinjaman_id: PJ1, tempat: "rekening", sesi_kas_id: null })),
  r("MU10", "mutasi_uang", uang({ id: MU10, jenis: "bayar_pinjaman", jumlah: -3000000, pinjaman_id: PJ1 })),
  r("MU11", "mutasi_uang", uang({ id: MU11, jenis: "beli_aset", jumlah: -5000000, aset_tetap_id: AT2, tempat: "rekening", sesi_kas_id: null })),
  r("MU12", "mutasi_uang", uang({ id: MU12, jenis: "setor_pajak", jumlah: -100000, jenis_pajak: "ppn", masa: "2026-12" })),
  r("MU13", "mutasi_uang", uang({ id: MU13, jenis: "kas_masuk_lain", jumlah: 1500, sumber: "bunga_bank", tempat: "rekening", sesi_kas_id: null })),
  r("MU14", "mutasi_uang", uang({ id: MU14, jenis: "kas_keluar_lain", jumlah: -2000, utang_lama: true, catatan: "Utang lama uji" })),
  // [rev 3.49] laci -> kas 7,000: the store's office cash holds 7,000
  r("PU1", "pindah_uang", { id: PU1, toko_id: T1, dari: "laci", ke: "kas", jumlah: 7000, catatan: "Isi kas kantor", tanggal: TGL,
    dibuat_oleh: U1, permintaan_aksi_id: PQ1, dibuat_pada: W }),
  r("MU15", "mutasi_uang", uang({ id: MU15, jenis: "pindah", jumlah: -7000, pindah_uang_id: PU1 })),
  r("MU16", "mutasi_uang", uang({ id: MU16, jenis: "pindah", jumlah: 7000, tempat: "kas", sesi_kas_id: null, pindah_uang_id: PU1 })),
  r("MU17", "mutasi_uang", uang({ id: MU17, jenis: "biaya", jumlah: -2000, tempat: "kas", sesi_kas_id: null, penerima: "Bengkel Uji",
    nomor_bukti: "KW-01", catatan: "Solar genset" })),
  r("MU18", "mutasi_uang", uang({ id: MU18, jenis: "biaya", jumlah: 2000, tempat: "kas", sesi_kas_id: null, membalik_mutasi_id: MU17,
    catatan: "Salah catat" })),
  r("SN1", "saldo_awal_neraca", { id: SN1, toko_id: T1, versi: 1, saldo_bank: 25000000, dibuat_oleh: U1, permintaan_aksi_id: PQ1,
    dibuat_pada: W }),
  r("PL1", "posisi_awal_lain", { id: PL1, saldo_awal_neraca_id: SN1, toko_id: T1, no_baris: 1, jenis: "utang_lain",
    nama: "Utang Uji", jumlah: 750000, dibuat_pada: W }),
  // [rev 3.48] a check of FM1 (the 'diterima' faktur of PBL1): 'beda' with its note
  r("CF1", "cek_faktur_masukan", { id: CF1, toko_id: T1, faktur_masukan_id: FM1, hasil: "beda", catatan: "PPN beda Rp 1",
    ada_selisih: false, dibuat_oleh: U1, permintaan_aksi_id: PQ1, dibuat_pada: W }),
  // [rev 3.51] the payroll (2.3.52-2.3.54): invented employees and amounts. SLG1 is KRY1's active slip of 2027-01:
  // 2,500,000 + 25 x 20,000 + 100,000 + 50,000 - 200,000 - 0 = 2,950,000; SLG2 (2026-12) was cancelled by SLB1
  r("KRY1", "karyawan", { id: KRY1, toko_id: T1, nama: "Karyawan Uji Satu", jabatan: "Gudang", tanggal_masuk: "2026-12-01",
    gaji_pokok: 2500000, uang_hadir_per_hari: 20000, aktif: true, catatan: null, dibuat_oleh: U1, ...ubahOleh }),
  r("KRY2", "karyawan", { id: KRY2, toko_id: T2, nama: "Karyawan Uji Dua", jabatan: null, tanggal_masuk: "2027-01-02",
    gaji_pokok: 2000000, uang_hadir_per_hari: 15000, aktif: true, catatan: "Toko dua", dibuat_oleh: U1, ...ubahOleh }),
  r("KRY3", "karyawan", { id: KRY3, toko_id: T1, nama: "Karyawan Uji Lama", jabatan: "Sopir", tanggal_masuk: "2026-12-01",
    gaji_pokok: 0, uang_hadir_per_hari: 0, aktif: false, catatan: null, dibuat_oleh: U1, ...ubahOleh }),
  r("SLG1", "slip_gaji", { id: SLG1, toko_id: T1, karyawan_id: KRY1, nomor: "CV-GJ-2701-001", periode: "2027-01", hari_kerja: 26,
    hari_hadir: 25, gaji_pokok: 2500000, uang_hadir_per_hari: 20000, uang_kehadiran: 500000, insentif: 100000, tambahan: 50000,
    tambahan_catatan: "Lembur", potongan: 200000, potongan_catatan: "Kasbon", pph21: 0, total: 2950000, catatan: "Gaji Januari",
    dibuat_oleh: U1, permintaan_aksi_id: PQ1, dibuat_pada: W }),
  r("SLG2", "slip_gaji", { id: SLG2, toko_id: T1, karyawan_id: KRY1, nomor: "CV-GJ-2612-001", periode: "2026-12", hari_kerja: 26,
    hari_hadir: 24, gaji_pokok: 2500000, uang_hadir_per_hari: 20000, uang_kehadiran: 480000, insentif: 0, tambahan: 0,
    tambahan_catatan: null, potongan: 0, potongan_catatan: null, pph21: 0, total: 2980000, catatan: null,
    dibuat_oleh: U1, permintaan_aksi_id: PQ1, dibuat_pada: W }),
  r("MU19", "mutasi_uang", uang({ id: MU19, jenis: "gaji", jumlah: -2950000, tempat: "rekening", sesi_kas_id: null, slip_gaji_id: SLG1,
    slip_gaji_dibayar: SLG1, penerima: "Karyawan Uji Satu", nomor_bukti: "CV-GJ-2701-001" })),
  r("MU20", "mutasi_uang", uang({ id: MU20, jenis: "gaji", jumlah: -2980000, tempat: "rekening", sesi_kas_id: null, slip_gaji_id: SLG2,
    slip_gaji_dibayar: SLG2, penerima: "Karyawan Uji Satu", nomor_bukti: "CV-GJ-2612-001" })),
  r("MU21", "mutasi_uang", uang({ id: MU21, jenis: "gaji", jumlah: 2980000, tempat: "rekening", sesi_kas_id: null, slip_gaji_id: SLG2,
    membalik_mutasi_id: MU20, catatan: "Salah hari hadir" })),
  r("SLB1", "slip_gaji_batal", { id: SLB1, slip_gaji_id: SLG2, toko_id: T1, alasan: "Salah hari hadir", dibuat_oleh: U1,
    permintaan_aksi_id: PQ1, dibuat_pada: W2 }),
  // [rev 3.53] (decisions 389-392) the commission payments: see BKM1 above
  r("BKM1", "bayar_komisi", { id: BKM1, toko_id: T1, penerima_id: C1, tanggal: TGL, bruto: 400, dasar_persen: 50, tarif_bp: 500,
    kode_objek: "21-100-03", pph21: 10, neto: 390, tempat: "laci", sesi_kas_id: SK1, nota_id: N2, penerima_nama: "Pelanggan Uji",
    jenis_identitas: "nik", nomor_identitas: "1000000000000001", catatan: "Komisi nota", dibuat_oleh: U1, permintaan_aksi_id: PQ1,
    dibuat_pada: W }),
  r("BKM2", "bayar_komisi", { id: BKM2, toko_id: T1, penerima_id: C1, tanggal: TGL, bruto: 100, dasar_persen: 50, tarif_bp: 0,
    kode_objek: null, pph21: 0, neto: 100, tempat: "kas", sesi_kas_id: null, nota_id: null, penerima_nama: "Pelanggan Uji",
    jenis_identitas: null, nomor_identitas: null, catatan: null, dibuat_oleh: U1, permintaan_aksi_id: PQ1, dibuat_pada: W }),
  r("MU22", "mutasi_uang", uang({ id: MU22, jenis: "komisi_dibayar", jumlah: -390, bayar_komisi_id: BKM1, bayar_komisi_dibayar: BKM1,
    catatan: "Komisi Pelanggan Uji; Komisi nota" })),
  r("MU23", "mutasi_uang", uang({ id: MU23, jenis: "komisi_dibayar", jumlah: -100, tempat: "kas", sesi_kas_id: null,
    bayar_komisi_id: BKM2, bayar_komisi_dibayar: BKM2, catatan: "Komisi Pelanggan Uji" })),
  r("MU24", "mutasi_uang", uang({ id: MU24, jenis: "komisi_dibayar", jumlah: 100, tempat: "kas", sesi_kas_id: null,
    bayar_komisi_id: BKM2, membalik_mutasi_id: MU23, catatan: "Salah orang", waktu: W2, dibuat_pada: W2 })),
  r("PPM", "permintaan_persetujuan", persetujuan({ id: PPM, jenis_baris: "minta", alasan: "Diskon langganan", diminta_oleh: U1,
    kedaluwarsa_pada: W2 })),
  r("PPP", "permintaan_persetujuan", persetujuan({ id: PPP, jenis_baris: "putusan", permintaan_id: PPM, kunci_putusan: PPM,
    keputusan: "disetujui", diputuskan_oleh: U1, cara: "pin_di_kasir" })),
  r("PPD", "permintaan_persetujuan", persetujuan({ id: PPD, jenis_baris: "dipakai", permintaan_id: PPM, kunci_pakai: PPM })),
  r("PPM2", "permintaan_persetujuan", persetujuan({ id: PPM2, nota_id: null, jenis_aksi: "tempo_lewat", jenis_baris: "minta",
    alasan: "Lewat limit", diminta_oleh: U1, kedaluwarsa_pada: W2 })),
  r("PPP2", "permintaan_persetujuan", persetujuan({ id: PPP2, nota_id: null, jenis_aksi: "tempo_lewat", jenis_baris: "putusan",
    permintaan_id: PPM2, kunci_putusan: PPM2, keputusan: "disetujui", diputuskan_oleh: U1, cara: "ponsel",
    catatan: "Pelanggan lama" })),
  r("LA1", "log_audit", { id: LA1, aksi: "simpan_nota", jalur: "A", kunci: null, permintaan_aksi_id: PQ1, rekaman_id: N1,
    sebelum: null, sesudah: { nomor: "CV-0105-001" }, tabel: "nota", toko_id: T1, uid: U1, waktu: W }),
  r("DG1", "daftar_galat", { id: DG1, aksi: "simpan_nota", jalur: "B", jenis: "penolakan", kode: "STOK_KURANG", kunci: null,
    muatan: null, permintaan_aksi_id: PQ2, pesan: "Stok kurang", rincian: null, sqlstate: "PT400", toko_id: T1, uid: U1,
    waktu: W }),
];

/** The named rows of the world, by name. */
export const BARIS: Record<string, { tabel: string; baris: Baris }> = Object.fromEntries(
  DUNIA.flatMap((l) => ("nama" in l ? [[l.nama, { tabel: l.tabel, baris: l.baris }]] : [])),
);

/** INSERT one row given as JSON (missing columns are NULL). */
// A finished permintaan_aksi row (hasil, kode, jawaban filled) is stored as _jalankan stores its own:
// pos.sisip_internal = its id lets it past the route B trigger (0300), which would otherwise process it.
// Its row rules and guard still apply.
export async function sisip(klien: pg.Client, tabel: string, baris: Baris): Promise<void> {
  const lewat = tabel === "permintaan_aksi" && typeof baris.id === "string";
  if (lewat) await klien.query("SELECT set_config('pos.sisip_internal', $1, false)", [baris.id]);
  try {
    await klien.query(`INSERT INTO ${klien.escapeIdentifier(tabel)} SELECT * FROM jsonb_populate_record(NULL::${klien.escapeIdentifier(tabel)}, $1::jsonb)`,
      [JSON.stringify(baris)]);
  } finally {
    if (lewat) await klien.query("SELECT set_config('pos.sisip_internal', '', false)").catch(() => {});
  }
}

/** UPDATE the row whose primary key is that of `dari`, setting the columns of `set`. */
export async function perbarui(klien: pg.Client, tabel: string, dari: Baris, set: Baris): Promise<void> {
  const t = klien.escapeIdentifier(tabel);
  const kolom = Object.keys(set).map((k) => klien.escapeIdentifier(k));
  const kunci = kunciDari(tabel).map((k) => klien.escapeIdentifier(k));
  const sql = `UPDATE ${t} AS x SET ${kolom.map((k) => `${k} = r.${k}`).join(", ")}
    FROM jsonb_populate_record(NULL::${t}, $1::jsonb) AS r, jsonb_populate_record(NULL::${t}, $2::jsonb) AS d
    WHERE ${kunci.map((k) => `x.${k} = d.${k}`).join(" AND ")}`;
  const hasil = await klien.query(sql, [JSON.stringify(set), JSON.stringify(dari)]);
  if (hasil.rowCount !== 1) throw new Error(`perbarui ${tabel}: ${hasil.rowCount} rows`);
}

/** Inserts the whole world in one transaction, as a routine would (pos.rutin set). */
export async function bangunDunia(klien: pg.Client): Promise<void> {
  await klien.query("BEGIN");
  try {
    await klien.query("SELECT set_config('pos.rutin', 'uji', true)");
    for (const l of DUNIA) {
      try {
        if ("nama" in l) await sisip(klien, l.tabel, l.baris);
        else await perbarui(klien, l.tabel, BARIS[l.ubah].baris, l.set);
      } catch (e) {
        throw new Error(`world step ${"nama" in l ? l.nama : `ubah ${l.ubah}`} (${l.tabel}): ${(e as Error).message}`, { cause: e });
      }
    }
    await klien.query("COMMIT");
  } catch (e) {
    await klien.query("ROLLBACK");
    throw e;
  }
}

/** Runs `fn` in a transaction that is always rolled back; pos.rutin is set unless rutin is false. */
export async function dalamCoba<T>(klien: pg.Client, fn: () => Promise<T>, opsi: { rutin?: boolean } = {}): Promise<T> {
  await klien.query("BEGIN");
  try {
    if (opsi.rutin !== false) await klien.query("SELECT set_config('pos.rutin', 'uji', true)");
    return await fn();
  } finally {
    await klien.query("ROLLBACK");
  }
}

/** "<sqlstate>:<message>" of the error `fn` throws, or "OK". */
export async function galat(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
    return "OK";
  } catch (e) {
    const g = e as { code?: string; message: string };
    return `${g.code}:${g.message}`;
  }
}
