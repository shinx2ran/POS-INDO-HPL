// The shapes the screens use, as the data adapter returns them. Reads of SQL Connect come back in
// camelCase with UUIDs as 32 hex characters; the adapter passes every id through normalUuid (1.6) so
// screens compare ids in one spelling. Field names follow 8.2 / 8.3 exactly.
import type { Kwitansi, Peran } from "@pos/kontrak";

/** A store as SiapaSaya returns it (8.2). */
export interface Toko {
  id: string;
  kode: string;
  nama: string;
  namaNota: string;
  mulaiJual: string; // YYYY-MM-DD
  salinanCetak: number;
  kunciLayarMenit: number;
  stokMinus: "peringatan" | "blokir";
  transferAktif: boolean;
  tempoAktif: boolean;
  /** [rev 3.17] (decision 287) one nota may be paid part in cash and the rest by transfer (set by pemilik) */
  bayarCampurBoleh: boolean;
  laporanPemilikSaja: boolean;
  batasDiskonBebas: number;
  batasDiskonBebasPersen: number;
  batasOngkirBebas: number;
  ongkirCepat: number;
  /** [rev 3.8] 4.6 Roles: a kasir_senior may enter purchases (with the owner's approval) while this is on */
  pembelianOlehSenior: boolean;
  /** [rev 3.47] (decision 329) an admin member may enter purchases, supplier payments and input tax invoices here (with the owner's
   *  approval, as a senior); off: an admin of this store does payroll only (set by pemilik) */
  adminPenuh: boolean;
  /** [rev 3.13] the brand printed large above the store name, and the nota's own message (null = none; set by pemilik) */
  merekCetak: string | null;
  pesanNota: string | null;
  aktif: boolean;
}

export interface Keanggotaan {
  peran: Peran;
  toko: Toko;
}

/** SiapaSaya (8.2): the signed-in user and their active memberships. */
export interface Saya {
  uid: string;
  nama: string;
  aktif: boolean;
  keanggotaan: Keanggotaan[];
}

/** One row of KatalogKasir / KatalogKasirSejak: the 22 fields of 8.2 (one per selling unit). */
export interface BarisKatalog {
  barangId: string;
  satuanJualId: string;
  kode: string;
  nama: string;
  kategori: string | null;
  /** [rev 3.19] the item's brand; absent on a device copy stored before the field existed, null when the item has none */
  merek?: string | null;
  satuanDasar: string;
  tebalMm: string | null;
  ukuranLembar: string | null;
  satuan: string;
  isi: string;
  urutan: number;
  aktif: boolean;
  hargaStandar: number | null;
  hargaTukang: number | null;
  hargaLangganan: number | null;
  stokDasar: string;
  stokMinimum: string | null;
  qtyPecahanBoleh: boolean;
  kodeToqoo: string | null;
  namaToqoo: string | null;
  /** [rev 3.28] the item's twin (the item of the other store that sells the same goods once this item's stock is gone), or null; absent on a device copy stored before the field existed (read as null) */
  kembaranId?: string | null;
  diubahTerakhir: string; // ISO timestamp (database clock)
}

export type TingkatHarga = "standar" | "tukang" | "langganan";

/** [rev 3.19] One row of BiayaTerakhirBarang (owner only): the newest stock layer's cost per base unit; an item without a layer has no row. */
export interface BiayaTerakhirBarang {
  barangId: string;
  /** whole rupiah per base unit */
  biayaSatuan: number;
  biayaTambahan: number;
  /** biayaSatuan + biayaTambahan */
  biayaTerakhir: number;
  /** the layer's date, YYYY-MM-DD */
  tanggalMasuk: string;
}

/** VPelangganToko (8.3), as DaftarPelanggan returns it. */
export interface PelangganToko {
  tokoId: string;
  pelangganId: string;
  kode: string;
  nama: string;
  telepon: string | null;
  alamat: string | null;
  jenis: string | null;
  orangBadan: string | null;
  jenisIdentitas: string | null;
  identitasAkhir: string | null;
  identitasLengkap: boolean;
  jenisNotaBiasa: "eceran" | "faktur_pajak";
  terimaKomisi: boolean;
  catatanKasir: string | null;
  aktif: boolean;
  tingkatHarga: TingkatHarga | null;
  tempoAktif: boolean;
  limitTempo: number | null;
  lamaTempoHari: number | null;
  saldoTempo: number;
  saldoLewat: number;
}

/** [rev 3.52] (decision 385) One project of the project list (VProyek / DaftarProyek): shared by both stores, the tukang's own. */
export interface ProyekToko {
  proyekId: string;
  nama: string;
  tukangId: string;
  tukangNama: string;
  tukangTerimaKomisi: boolean;
  /** [rev 3.54] (decision 407) the tukang may be named on a nota now (active and not internal) */
  tukangAktif: boolean;
  pemilikRumah: string | null;
  alamat: string | null;
  catatan: string | null;
  aktif: boolean;
}

export const PELANGGAN_UMUM_ID = "00000000-0000-0000-0000-000000000001";

/** A payment row of a nota (5.4). */
export interface PembayaranNota {
  id: string;
  jenis: "pada_nota" | "pelunasan" | "pengembalian" | "pindahan";
  metode: "tunai" | "transfer" | "tempo" | "pindahan";
  jumlah: number;
  uang_diterima: number | null;
  kembalian: number | null;
  referensi: string | null;
  nota_asal_id: string | null;
}

export interface BarisNotaLengkap {
  no_baris: number;
  jenis_baris: "barang" | "ongkir";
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

/** The 5.4 nota object (`data.nota` of simpan_nota, and notaDariBaca(NotaById)). */
export interface NotaLengkap {
  id: string;
  nomor: string;
  tanggal: string;
  waktu: string;
  toko_id: string;
  asal: "kasir" | "pengganti" | "kertas";
  jenis_nota: "eceran" | "faktur_pajak";
  kode_transaksi: string | null;
  nomor_kertas: string | null;
  tanggal_dimasukkan: string | null;
  mengganti_nota_id: string | null;
  kasir_uid: string;
  kasir_nama: string;
  /** [rev 3.13] merek and pesan_nota: the store's brand and nota message as saved with the nota (null = none) */
  toko: { nama_nota: string; alamat: string | null; npwp: string | null; telepon: string | null; rekening_bank: string | null; pkp: boolean;
    merek: string | null; pesan_nota: string | null };
  pelanggan_id: string;
  pembeli: { nama: string; alamat: string | null; jenis_identitas: string | null; nomor_identitas: string | null };
  tingkat_harga: string | null;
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
  /** [rev 3.52] (decision 385) the project the sale is for (null or absent = none) */
  proyek_id?: string | null;
  baris: BarisNotaLengkap[];
}

/** VRiwayatNota (8.3). */
export interface BarisRiwayat {
  tokoId: string;
  notaId: string;
  nomor: string;
  tanggal: string;
  hariIni: boolean;
  waktu: string;
  asal: string;
  jenisNota: string;
  pelangganId: string;
  pembeliNama: string;
  kasirUid: string;
  kasirNama: string;
  total: number;
  ppn: number;
  metode: string;
  status: "aktif" | "diganti" | "dibatalkan";
  notaPenggantiId: string | null;
  sisaTempo: number;
  kunciPerangkat: string | null;
}

/** VTagihanTerbuka (8.3). */
export interface Tagihan {
  tokoId: string;
  pelangganId: string;
  jenis: "nota" | "piutang_awal";
  notaId: string | null;
  piutangAwalId: string | null;
  nomor: string;
  tanggal: string;
  jatuhTempo: string | null;
  jumlahAwal: number;
  sisa: number;
  lewat: boolean;
}

/** VSesiKas (8.3). */
export interface SesiKas {
  tokoId: string;
  sesiKasId: string;
  tanggal: string;
  terbuka: boolean;
  dibukaOleh: string;
  dibukaPada: string;
  modalAwal: number;
  uangSeharusnya: number;
  penjualanTunai: number;
  pelunasan: number;
  kasMasuk: number;
  kasKeluar: number;
  setorBank: number;
  /** [rev 3.49] (decision 340) the session's net transfers with the office cash (jenis 'pindah' on the drawer: plus from kas, minus to kas) */
  pindah: number;
  ditutupPada: string | null;
  ditutupOleh: string | null;
  uangDihitung: number | null;
  selisih: number | null;
}

/** [rev 3.25] One closed drawer session as the owner's "Sesi kas" lists it (SesiKasTutup, VSesiKas). Money in whole rupiah; kas keluar and setor bank are signed as stored (negative). */
export interface SesiKasTutup {
  sesiKasId: string;
  tanggal: string;
  dibukaOleh: string;
  dibukaPada: string;
  modalAwal: number;
  uangSeharusnya: number;
  penjualanTunai: number;
  pelunasan: number;
  kasMasuk: number;
  kasKeluar: number;
  setorBank: number;
  /** [rev 3.49] (decision 340) net transfers with the office cash, signed (0 in an older answer) */
  pindah: number;
  ditutupPada: string | null;
  ditutupOleh: string | null;
  uangDihitung: number | null;
  /** counted minus expected: below zero is a shortage */
  selisih: number | null;
  catatanTutup: string | null;
  /** [rev 3.38] closed automatically by the next opening of the drawer, not counted: uangDihitung and selisih are then null */
  tutupOtomatis: boolean;
}

/** [rev 3.25] One drawer row of a session (MutasiSesiKas): `jumlah` is signed as stored. */
export interface MutasiSesiKasBaris {
  id: string;
  jenis: string;
  jumlah: number;
  catatan: string | null;
  waktu: string;
  dibuatOleh: string;
  notaId: string | null;
  notaNomor: string | null;
}

/** [rev 3.25] One stock movement of an item (KartuStok, owner only): `qtyMilli` is the signed quantity in base units, in thousandths. */
export interface KartuStokBaris {
  id: string;
  tanggal: string;
  waktu: string;
  jenis: string;
  qtyMilli: bigint;
  biayaSatuan: number;
  nilai: number;
  /** out below zero, no layer yet */
  terbuka: boolean;
  biayaSementara: boolean;
  alasan: string | null;
  returToqoo: boolean;
  dibuatOleh: string;
  notaId: string | null;
  notaNomor: string | null;
}

export interface MutasiLaci {
  jenis: string;
  jumlah: number;
  catatan: string | null;
  waktu: string;
  dibuatOleh: string;
  /** [rev 3.41] the number of the nota this row belongs to (a sale, a refund, a tempo payment); null on every other row */
  notaNomor: string | null;
}

export interface KeadaanLaci {
  sesi: SesiKas | null;
  mutasi: MutasiLaci[];
}

/** AntrianCetak (8.2): one waiting print job. */
export interface AntrianCetak {
  id: string;
  jenisDokumen: "nota" | "kwitansi" | "ringkasan_kas" | "daftar_harga";
  salinan: number;
  cetakUlang: boolean;
  perangkat: string | null;
  dimintaPada: string;
  nota: NotaLengkap | null;
  /** [rev 3.7] a kwitansi: kontrak's Kwitansi from the payment read (kwitansiDariBaca), as the answer gives it */
  kwitansi: Kwitansi | null;
  sesiKasId: string | null;
}

/** An open approval request (PersetujuanMenunggu, 8.2). */
export interface Persetujuan {
  id: string;
  jenisAksi: string;
  notaId: string | null;
  notaNomor: string | null;
  nilaiBanding: number | null;
  nilaiSelisih: number | null;
  alasan: string | null;
  rincian: Record<string, unknown> | null;
  dimintaOleh: string | null;
  dimintaOlehNama: string | null;
  /** [rev 3.8] the purchase kinds: the document a reversal approval is for */
  rujukanId?: string | null;
  kedaluwarsaPada: string;
  dibuatPada: string;
}

/** An approver who may be asked for a PIN at this store's till (kasir_senior or pemilik). */
/** [rev 3.24] (decision 295) A member of the store for the owner's "Anggota toko" screen (NamaAnggota). */
export interface AnggotaToko {
  uid: string;
  nama: string;
  peran: Peran;
  /** the membership in this store is on */
  aktif: boolean;
  /** the user account itself is on (switched off only through the owner's tool) */
  penggunaAktif: boolean;
}

export interface Penyetuju {
  uid: string;
  nama: string;
  peran: Peran;
}

/** daftar_galat row (DaftarGalat, 8.2). */
export interface Galat {
  id: string;
  waktu: string;
  uid: string | null;
  aksi: string | null;
  jenis: "penolakan" | "galat";
  kode: string;
  pesan: string;
  rincian: unknown;
  kunci: string | null;
}

/** log_audit row (LogAudit, 8.2): who changed what, with the values before and after (JSON of any shape). */
export interface BarisAudit {
  id: string;
  waktu: string;
  uid: string | null;
  aksi: string;
  tabel: string;
  rekamanId: string;
  sebelum: unknown;
  sesudah: unknown;
  jalur: string | null;
  /** null for rows no store owns (users, shared master data) */
  tokoId: string | null;
  /** [rev 3.15] the store whose owner sees the row (VLogAudit): tokoId, else the store named in the JSON; null when none */
  tokoLihat: string | null;
}

/** A held cart (nota_ditahan, 2.3.18). */
export interface NotaDitahan {
  id: string;
  kasirUid: string;
  namaTahan: string;
  muatan: Record<string, unknown>;
  status: "ditahan" | "dilanjutkan" | "dibuang";
  dibuatPada: string;
}

/** The answer of `JawabanAksi` (7.2). */
export interface SlipAksi {
  id: string;
  hasil: string;
  kode: string | null;
  jawaban: unknown;
  dibuatPada: string;
}

// ---- Supplier and Pembelian (4.6-4.8, 8.2 class pembelian) -------------------------------------------

/** DaftarSupplier (8.2): one supplier (shared by both stores) with this store's terms. */
export interface Supplier {
  id: string;
  nama: string;
  npwp: string | null;
  pkp: boolean | null;
  alamat: string | null;
  telepon: string | null;
  tempoHari: number;
  hargaTermasukPpn: boolean | null;
  ekspedisi: boolean;
  catatan: string | null;
  aktif: boolean;
  /** syarat_supplier_toko of the store read for (null: the shared terms apply) */
  syaratToko: { tempoHari: number; catatan: string | null } | null;
}

/** PengaturanPajakToko [rev 3.8]: a pengaturan_pajak row, the parameters the purchase total needs. */
export interface PengaturanPajakBaris {
  id: string;
  berlakuMulai: string;
  pkp: boolean;
  tarifPpnBp: number;
  dppPembilang: number;
  dppPenyebut: number;
  aturanPembulatan: "urutan_coretax" | "urutan_brief";
  ppnOngkirDikreditkan: boolean;
  dibuatPada: string;
  // [rev 3.23] the rest of the row, so the "Pengaturan pajak" screen can carry every parameter into a new row
  hargaTermasukPpn: boolean;
  dasarPpnFaktur: "per_baris" | "total";
  dasarPpnEceran: "per_baris" | "total";
  koreksiBulanLaluKurangiPpn: boolean;
  komisiDasarPersen: number;
  komisiTarifBp: number;
  komisiKodeObjek: string | null;
  kodeTransaksiDefault: string;
  catatan: string | null;
  berlakuSurut: boolean;
  /** [rev 3.52] (decision 387) true: a commission is the whole price difference, PPN included, on a PKP store; absent = false */
  komisiSelisihPenuh?: boolean;
}

/**
 * [rev 3.53] (decision 396) PajakKasir (VPajakKasir, class jual): one tax settings row of the store with only what the till needs to
 * compute a commission (hitungKomisi) and the PPh 21 of its payment (potongKomisi); every selling role reads it.
 */
export interface PajakKasirBaris {
  berlakuMulai: string;
  dibuatPada: string;
  pkp: boolean;
  aturanPembulatan: "urutan_coretax" | "urutan_brief";
  tarifPpnBp: number;
  dppPembilang: number;
  dppPenyebut: number;
  komisiSelisihPenuh: boolean;
  komisiDasarPersen: number;
  komisiTarifBp: number;
}

/** PengaturanToko [rev 3.23] (class pemilik): the store's own settings row, what the "Pengaturan toko" screen shows and edits. */
export interface PengaturanTokoBaris {
  id: string;
  kode: string;
  nama: string;
  namaNota: string;
  npwp: string | null;
  alamat: string | null;
  telepon: string | null;
  rekeningBank: string | null;
  awalanNota: string;
  mulaiJual: string;
  modalAwalDefault: number;
  batasPersetujuanSenior: number;
  batasKasKeluarBebas: number;
  batasDiskonBebas: number;
  batasDiskonBebasPersen: number;
  batasOngkirBebas: number;
  ongkirCepat: number;
  stokMinus: "peringatan" | "blokir";
  kunciLayarMenit: number;
  bayarCampurBoleh: boolean;
  transferAktif: boolean;
  tempoAktif: boolean;
  laporanPemilikSaja: boolean;
  pembelianOlehSenior: boolean;
  /** [rev 3.47] (decision 329) */
  adminPenuh: boolean;
  diubahPada: string;
}

/** VUtangSupplier (8.4): one bill (a purchase or a freight bill) with what is left. */
export interface TagihanSupplier {
  supplierId: string;
  supplierNama: string;
  jenis: "pembelian" | "ongkir";
  tagihanId: string;
  pembelianId: string | null;
  pembagianOngkirId: string | null;
  nomor: string;
  tanggalDokumen: string;
  jatuhTempo: string | null;
  total: number;
  dibalik: boolean;
  dibayar: number;
  /** > 0 owed, < 0 credit (lebih bayar) */
  sisa: number;
  lewat: boolean;
  umurHari: number | null;
}

/** VSaldoSupplier (8.4): debt and credit per supplier of the store. */
export interface SaldoSupplier {
  supplierId: string;
  supplierNama: string;
  utang: number;
  /** a positive amount */
  kredit: number;
  lewat: number;
  jumlahTagihan: number;
  jatuhTempoTerdekat: string | null;
}

/** VKasPembelianTunai (8.4): a counter cash-out for goods not yet fully attached to a bill. */
export interface KasPembelianTunai {
  mutasiUangId: string;
  tanggal: string;
  waktu: string;
  jumlah: number;
  catatan: string | null;
  dibuatOleh: string;
  dikaitkan: number;
  sisa: number;
}

export interface BarisPembelianDetail {
  id: string;
  noBaris: number;
  barangId: string;
  satuanJualId: string;
  kodeBarang: string;
  namaBarang: string;
  satuan: string;
  isi: string;
  qty: string;
  qtyDasar: string;
  hargaSatuan: number;
  jumlah: number;
  hargaJual: number;
  ppn: number;
  pembulatan: number;
  dasarBiaya: number;
  biayaSatuan: number;
  /** [rev 3.50] (decision 363) baris_pembelian.po_baris_id: the PO line this line receives, null when none (a Koreksi keeps it) */
  poBarisId: string | null;
  /** freight shares on this line (active and reversed bills alike; the bill number says which) */
  ongkir: { pembagianOngkirId: string; nomorTagihan: string; jenis: string; bagian: number; ongkirSatuan: number }[];
}

export interface FakturMasukanBaris {
  id: string;
  jenis: "diterima" | "dibatalkan";
  nomorFaktur: string | null;
  tanggalFaktur: string | null;
  dpp: number | null;
  ppn: number | null;
  dapatDikreditkan: boolean;
  tanggal: string;
  alasan: string | null;
  dibuatPada: string;
}

/** PembelianById (8.2): one purchase with its lines and faktur rows. */
export interface PembelianDetail {
  id: string;
  supplierId: string;
  supplierNama: string;
  jenis: "pembelian" | "pembalikan";
  nomorNota: string;
  tanggalNota: string;
  tanggalTerima: string;
  tanggal: string;
  caraBayar: "tunai" | "tempo";
  jatuhTempo: string;
  hargaTermasukPpn: boolean;
  supplierPkp: boolean;
  pkpPembeli: boolean;
  ppnDapatDikreditkan: boolean;
  hargaJual: number;
  ppn: number;
  pembulatanPajak: number;
  total: number;
  dasarBiaya: number;
  menggantiPembelianId: string | null;
  catatan: string | null;
  /** [rev 3.50] (decision 363) pembelian.po_id: the purchase order this purchase realises, null when none (a Koreksi keeps it) */
  poId: string | null;
  baris: BarisPembelianDetail[];
  /** newest first */
  faktur: FakturMasukanBaris[];
}

/** PembelianByNomor (8.2): the duplicate check before saving. */
export interface PembelianNomor {
  id: string;
  jenis: "pembelian" | "pembalikan";
  nomorNota: string;
  tanggalNota: string;
  tanggal: string;
  total: number;
  membalikPembelianId: string | null;
}

/** DaftarPembayaranSupplier [rev 3.8]: one supplier payment or its reversal, with its allocations. */
export interface PembayaranSupplierBaris {
  id: string;
  supplierId: string;
  supplierNama: string;
  jenis: "bayar" | "pembalikan";
  /** 'kas': [rev 3.49] the office cash (decision 342) */
  tempat: "laci" | "rekening" | "kas";
  jumlah: number;
  referensi: string | null;
  catatan: string | null;
  tanggal: string;
  waktu: string;
  membalikPembayaranId: string | null;
  alasan: string | null;
  alokasi: { pembelianId: string | null; pembagianOngkirId: string | null; jumlah: number }[];
}

/** [rev 3.27] One Coretax record of a faktur nota (kejadian_nota jenis 'coretax'): what the owner typed back from Coretax. */
export interface CatatanCoretax {
  id: string;
  nomor: string;
  /** YYYY-MM-DD */
  tanggal: string;
  status: string;
  /** ISO timestamp the record was made (dibuat_pada) */
  dibuatPada: string;
  dibuatOleh: string;
}

/** [rev 3.27] One row of TugasCoretax (VTugasCoretax, pemilik): open or done, and the kind Coretax needs, as the database decided. */
export interface TugasCoretax {
  tugasId: string;
  notaId: string;
  nomor: string;
  tanggal: string;
  total: number;
  pelangganId: string;
  pembeliNama: string;
  jenisTugas: string;
  jenisEfektif: "perlu_pengganti" | "perlu_pembatalan";
  dibukaPada: string;
  /** the old nota's newest Coretax record */
  coretaxNomor: string | null;
  coretaxTanggal: string | null;
  coretaxStatus: string | null;
  notaPenggantiId: string | null;
  notaPenggantiNomor: string | null;
  /** the nota whose Coretax record closes the task */
  notaTujuanId: string | null;
  notaTujuanNomor: string | null;
  selesai: boolean;
  selesaiPada: string | null;
}
