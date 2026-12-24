// The fake backend: an in-memory stand-in for the database routines and reads, used by the UI tests,
// the Playwright smoke test (build mode "palsu") and demos. It follows the routines' rules closely
// enough to drive every screen (envelope, idempotent replay, refusals as data, the simpan_nota checks
// of 5.3 that a cashier meets), but it is NOT the authority: the real rules live in the database.
// All data here is invented (no real item, customer or user).
import { hitungKomisi, hitungNota, type PajakHitungNota } from "@pos/hitung";
import {
  JENIS_PERSETUJUAN_KASIR, JENIS_PERSETUJUAN_PEMBELIAN, type Jawaban, type Kwitansi, MEREK_CETAK_MAKS, PERAN_AKSI, PESAN_KODE, PESAN_NOTA_BARIS, PESAN_NOTA_MAKS, type Peran,
  panjangCatatan, rapikanTeksCetak, teksCetakSah,
} from "@pos/kontrak";
import { CoretaxPalsu } from "./palsu-coretax.ts";
import { type Adapter, GalatMasuk, GalatTransport, type MasukanPutusan, type PenggunaAuth } from "./adapter.ts";
import {
  type AntrianCetak,
  type BarisKatalog,
  type BarisRiwayat,
  type BarisAudit,
  type Galat,
  type NotaDitahan,
  type NotaLengkap,
  PELANGGAN_UMUM_ID,
  type PelangganToko,
  type PajakKasirBaris,
  type ProyekToko,
  type PembayaranNota,
  type Persetujuan,
  type CatatanCoretax,
  type KartuStokBaris,
  type TugasCoretax,
  type MutasiSesiKasBaris,
  type SesiKas,
  type SesiKasTutup,
  type Tagihan,
  type TingkatHarga,
  type PengaturanTokoBaris,
  type Toko,
  type AnggotaToko,
} from "./jenis.ts";
import * as lap from "./palsu-laporan.ts";
import * as lapBeli from "./palsu-laporan-beli.ts";
import * as lapLain from "./palsu-laporan-lain.ts";
import type { FilterCekFaktur, FilterKeputusanPpn, FilterOngkir, FilterOpname, FilterOpnameBaris, FilterPembelian, FilterPembelianBaris, FilterPengeluaran, FilterPengeluaranNilai, FilterPpnMasukan } from "./jenis-laporan.ts";
import type { FilterBayarKomisi, FilterHarian, FilterKomisiMargin, FilterKomisiNota, FilterMargin, FilterPenjualan, FilterPiutang, FilterStok, FilterStokBulan } from "./jenis-laporan.ts";
import { type BarangPalsu, bb, type Ctx, id, kanon, type M, milli, type MutasiPalsu, type MutasiStokPalsu, type SatuanPalsu, teksQty, Tolak, UUID } from "./palsu-dasar.ts";
import { BarangMasterPalsu } from "./palsu-barang.ts";
import { bacaBool, bacaPilihan, KeuanganPalsu } from "./palsu-keuangan.ts";
import type { AsetTetap, Pinjaman, SaldoAwal } from "./keuangan.ts";
import { jalankanPelanggan, type PelangganPalsu } from "./palsu-pelanggan.ts";
import { KomisiPalsu } from "./palsu-komisi.ts";
import { jalankanProyek, type ProyekPalsu } from "./palsu-proyek.ts";
import { PembelianPalsu } from "./palsu-beli.ts";
import { KantorPalsu } from "./palsu-kantor.ts";
import { PoFake } from "./palsu-po.ts";
import { GajiPalsu } from "./palsu-gaji.ts";
import type { Karyawan, SlipGaji } from "./gaji.ts";
import type { FilterPo } from "./po.ts";
import type { MutasiKasKantorBaris, SaldoKasKantor } from "./kas-kantor.ts";
import type { BiayaKantorBaris, KategoriBiaya } from "./biaya.ts";
import { bacaBagianToko, bacaTokoLain, tambahPengaturanPajak, type TokoLain } from "./palsu-pengaturan.ts";
import { HitungPalsu } from "./palsu-hitung.ts";
import { OpnamePalsu } from "./palsu-opname.ts";
import { rincianPenyesuaian, StokPalsu, teks3 } from "./palsu-stok.ts";
import type { BarisRiwayatStok, BarisTinjau, DataHitungPc, HasilBuatTautan, MasukanBuatTautan, OpnameRingkas, TautanOpnameBaris } from "./opname.ts";
import type { MasukanKirimTautan } from "./hitung.ts";
import { tanggalWib } from "./waktu.ts";

interface PenggunaPalsu {
  uid: string;
  email: string;
  sandi: string;
  nama: string;
  pin: string | null;
  peran: Record<string, Peran>; // toko id -> peran
  /** memberships switched off (ubah_keanggotaan aktif false): toko id -> the role kept on the row */
  mati?: Record<string, Peran>;
}

type NotaPalsu = NotaLengkap & { kunci: string; status: BarisRiwayat["status"]; penggantiId?: string | null; keranjangId?: string | null; berakhirTanggal?: string };

/** What simpan_nota_kertas hands to the sale's save (4.5 "Paper nota"): the paper's number and date, and its approval. */
interface KertasPalsu {
  nomor: string;
  tanggal: string;
  persetujuanId: string;
}

/** The number prefix of a store's own nota numbers (awalan_nota). */
const awalanNota = (toko: string): string => (toko === CV ? "INV" : "TK2");
const TANGGAL = /^\d{4}-\d{2}-\d{2}$/;

/** What koreksi_nota hands to the replacement's save (4.5 "Koreksi money"). */
interface KoreksiPalsu {
  lama: NotaPalsu;
  dibayar: number;
  selisih: { metode: string; uang_diterima: number | null; referensi: string | null } | null;
}

interface MintaPalsu {
  id: string;
  tokoId: string;
  jenisAksi: string;
  notaId: string | null;
  nilaiBanding: number | null;
  /** As the database: Koreksi total_tampil − _dibayar(old), Batalkan −_dibayar(old), else null. */
  nilaiSelisih: number | null;
  /** [rev 3.8] the purchase, freight bill or payment a reversal kind is for */
  rujukanId: string | null;
  alasan: string;
  rincian: M;
  dimintaOleh: string;
  kedaluwarsa: number;
  dibuat: string;
  putusan: { keputusan: "disetujui" | "ditolak"; oleh: string; cara: string } | null;
  dipakai: boolean;
}

interface SesiPalsu {
  id: string;
  tokoId: string;
  tanggal: string;
  dibukaOleh: string;
  dibukaPada: string;
  modalAwal: number;
  ditutupPada: string | null;
  ditutupOleh: string | null;
  uangDihitung: number | null;
  selisih: number | null;
  uangSeharusnya: number | null;
  catatanTutup: string | null;
  /** [rev 3.38] closed by the next opening of the drawer, not counted (uangDihitung and selisih stay null) */
  tutupOtomatis?: boolean;
}

interface PelunasanPalsu {
  id: string;
  tokoId: string;
  notaId: string;
  metode: string;
  jumlah: number;
  uangDiterima: number | null;
  kembalian: number | null;
  referensi: string | null;
  tanggal: string;
  waktu: string;
  kasirUid: string;
  kasirNama: string;
}

interface AntrianPalsu {
  id: string;
  tokoId: string;
  jenisDokumen: AntrianCetak["jenisDokumen"];
  notaId: string | null;
  pembayaranId: string | null;
  sesiKasId: string | null;
  salinan: number;
  cetakUlang: boolean;
  perangkat: string | null;
  dimintaPada: string;
  status: "menunggu" | "dicetak" | "dibatalkan";
}

export const CV = "0c0f0000-0000-4000-8000-0000000000c1";
export const TOKO2 = "0c0f0000-0000-4000-8000-0000000000c2";

const PAJAK: Record<string, PajakHitungNota> = {
  [CV]: { pkp: true, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 1200, dpp_pembilang: 11, dpp_penyebut: 12, dasar_ppn_faktur: "per_baris", dasar_ppn_eceran: "total" },
  [TOKO2]: { pkp: false, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 1200, dpp_pembilang: 11, dpp_penyebut: 12, dasar_ppn_faktur: "per_baris", dasar_ppn_eceran: "total" },
};

export interface OpsiPalsu {
  /** the fake's clock (the database clock in the real system) */
  sekarang?: () => Date;
  /** keep the signed-in uid in sessionStorage across page loads (the built app) */
  simpanSesi?: boolean;
  /** FAKE ONLY: start with a few invented audit rows (item edit, price change, customer edit) so the screen can be tried */
  contohAudit?: boolean;
}

/** The stores' starting approval limits in this fake (pengaturan toko: batas_persetujuan_senior, batas_kas_keluar_bebas); simpan_toko changes them per store. */
const BATAS_PERSETUJUAN_SENIOR = 3_000_000;
const BATAS_KAS_KELUAR_BEBAS = 200_000;

/** Invented store data (two legal entities that never mix: the CV and the owner's second store). */
function tokoAwal(): Toko[] {
  const dasar = {
    salinanCetak: 1, kunciLayarMenit: 5, stokMinus: "peringatan" as const, transferAktif: true, tempoAktif: true, bayarCampurBoleh: false,
    batasDiskonBebas: 0, batasDiskonBebasPersen: 10, batasOngkirBebas: 500_000, ongkirCepat: 50_000, pembelianOlehSenior: false, adminPenuh: false,
    merekCetak: null, pesanNota: null, aktif: true,
  };
  return [
    { ...dasar, id: CV, kode: "CV", nama: "CV Contoh Jaya", namaNota: "CV CONTOH JAYA", mulaiJual: "2026-12-01", laporanPemilikSaja: false },
    { ...dasar, id: TOKO2, kode: "TOKO2", nama: "Toko Contoh Dua", namaNota: "TOKO CONTOH DUA", mulaiJual: "2027-02-01", laporanPemilikSaja: true },
  ];
}

/** The settings of a store that SiapaSaya does not carry (invented values; the limits are the two constants above). */
function tokoLainAwal(waktu: string): Record<string, TokoLain> {
  const dasar = { npwp: null, rekeningBank: null, modalAwalDefault: 300_000, batasPersetujuanSenior: BATAS_PERSETUJUAN_SENIOR, batasKasKeluarBebas: BATAS_KAS_KELUAR_BEBAS, diubahPada: waktu };
  return {
    [CV]: { ...dasar, alamat: "Jl. Contoh No. 10", telepon: "0800-0000-010", awalanNota: awalanNota(CV) },
    [TOKO2]: { ...dasar, alamat: null, telepon: null, awalanNota: awalanNota(TOKO2) },
  };
}

function barangAwal(waktu: string): BarangPalsu[] {
  const b = (n: number, tokoId: string, kode: string, nama: string, kategori: string, satuanDasar: string, stok: string,
    satuan: Omit<SatuanPalsu, "id" | "aktif">[], lain: Partial<BarangPalsu> = {}): BarangPalsu => ({
    id: id(n, "b"), tokoId, kode, nama, kategori, satuanDasar, tebalMm: null, ukuranLembar: null, stokMilli: milli(stok),
    stokMinimum: null, qtyPecahanBoleh: false, namaToqoo: null, aktif: true, diubah: waktu,
    satuan: satuan.map((s, i) => ({ ...s, id: id(n * 10 + i, "5"), aktif: true })), ...lain,
  });
  return [
    b(1, CV, "HPL-0001", "HPL Putih Doff 0,8mm", "HPL", "lembar", "40",
      [{ satuan: "lembar", isi: "1", urutan: 1, harga: { standar: 185_000, tukang: 178_000, langganan: 175_000 } }],
      { ukuranLembar: "122x244", tebalMm: "0.8", namaToqoo: "HPL PTH DOF", volumeM3: "0.00238", merek: "Nusa Laminate" }),
    b(2, CV, "PLY-0009", "Plywood 9 mm Meranti", "Plywood", "lembar", "25",
      [{ satuan: "lembar", isi: "1", urutan: 1, harga: { standar: 165_000, tukang: 160_000 } }], { tebalMm: "9", ukuranLembar: "122x244", volumeM3: "0.02679", merek: "Kayuku" }),
    b(3, CV, "LEM-0001", "Lem Kuning 1 kg", "Lem", "kaleng", "30",
      [{ satuan: "kaleng", isi: "1", urutan: 1, harga: { standar: 52_000, tukang: 50_000, langganan: 49_000 } },
        { satuan: "dus", isi: "12", urutan: 2, harga: { standar: 600_000 } }], { volumeM3: "0.00150", merek: "Rekat Jaya" }),
    b(4, CV, "EDG-0022", "Edging PVC Putih 22 mm", "Edging", "meter", "450",
      [{ satuan: "meter", isi: "1", urutan: 1, harga: { standar: 3_500, tukang: 3_200 } },
        { satuan: "roll", isi: "100", urutan: 2, harga: { standar: 300_000 } }], { qtyPecahanBoleh: true }),
    b(5, CV, "ENG-0001", "Engsel Sendok Slow Motion", "Engsel", "pasang", "3",
      [{ satuan: "pasang", isi: "1", urutan: 1, harga: { standar: 25_000 } }], { stokMinimum: "5" }),
    b(6, CV, "SKR-0430", "Sekrup 4x30 isi 100", "Sekrup", "bungkus", "0",
      [{ satuan: "bungkus", isi: "1", urutan: 1, harga: { standar: 15_000 } }]),
    // [rev 3.22] an item with no selling unit in its base unit (pcs): sold and counted by the dus or the pak only
    b(8, CV, "BTL-0030", "Baut Tertanam Kotak", "Baut", "pcs", "0",
      [{ satuan: "dus", isi: "10", urutan: 1, harga: { standar: 90_000 } }, { satuan: "pak", isi: "4", urutan: 2, harga: { standar: 38_000 } }]),
    b(7, TOKO2, "CAT-0005", "Cat Tembok Putih 5 kg", "Cat", "galon", "12",
      [{ satuan: "galon", isi: "1", urutan: 1, harga: { standar: 95_000 } }], { merek: "Warna Ceria" }),
  ];
}

function pelangganAwal(): PelangganPalsu[] {
  return [
    { id: PELANGGAN_UMUM_ID, kode: "UMUM", nama: "Umum", alamat: null, telepon: null, jenis: "umum", orangBadan: "orang_pribadi", jenisIdentitas: null, nomorIdentitas: null, jenisNotaBiasa: "eceran", terimaKomisi: false, catatanKasir: null, aktif: true, syarat: {} },
    { id: id(1, "c"), kode: "P-001", nama: "Pak Andi Tukang", alamat: "Jl. Contoh No. 1", telepon: "0800-0000-001", jenis: "tukang", orangBadan: "orang_pribadi", jenisIdentitas: "nik", nomorIdentitas: "3200000000000001", jenisNotaBiasa: "eceran", terimaKomisi: true, catatanKasir: null, aktif: true,
      syarat: { [CV]: { tingkat: "tukang", tempoBoleh: true, limit: 5_000_000, hari: 30 } } },
    { id: id(2, "c"), kode: "P-002", nama: "CV Contoh Interior", alamat: "Jl. Percontohan No. 2", telepon: null, jenis: "langganan", orangBadan: "badan", jenisIdentitas: "npwp", nomorIdentitas: "0123456789012345", jenisNotaBiasa: "faktur_pajak", terimaKomisi: false, catatanKasir: null, aktif: true,
      syarat: { [CV]: { tingkat: "langganan", tempoBoleh: true, limit: 10_000_000, hari: 14 } } },
    // [rev 3.54] the everyday case: a tukang the cashier registered, not marked for commission, without NIK or NPWP
    { id: id(3, "c"), kode: "P-003", nama: "Bang Ujang Tukang", alamat: null, telepon: "0800-0000-003", jenis: "tukang", orangBadan: "orang_pribadi", jenisIdentitas: null, nomorIdentitas: null, jenisNotaBiasa: "eceran", terimaKomisi: false, catatanKasir: null, aktif: true, syarat: {} },
  ];
}

function penggunaAwal(): PenggunaPalsu[] {
  return [
    { uid: "uid-kasir-1", email: "kasir@contoh.test", sandi: "sandi123", nama: "Sari Kasir", pin: "333333", peran: { [CV]: "kasir", [TOKO2]: "kasir" } },
    { uid: "uid-senior-1", email: "senior@contoh.test", sandi: "sandi123", nama: "Budi Senior", pin: "111111", peran: { [CV]: "kasir_senior", [TOKO2]: "kasir_senior" } },
    { uid: "uid-konsultan-1", email: "konsultan@contoh.test", sandi: "sandi123", nama: "Citra Konsultan", pin: null, peran: { [CV]: "konsultan", [TOKO2]: "konsultan" } },
    { uid: "uid-pemilik-1", email: "pemilik@contoh.test", sandi: "sandi123", nama: "Pemilik Contoh", pin: "222222", peran: { [CV]: "pemilik", [TOKO2]: "pemilik" } },
    // [rev 3.47] (decision 328) the back-office role: never at the till; purchases only where the store's admin_penuh is on
    { uid: "uid-admin-1", email: "admin@contoh.test", sandi: "sandi123", nama: "Dewi Admin", pin: null, peran: { [CV]: "admin", [TOKO2]: "admin" } },
  ];
}

const KUNCI_SESI = "pos:palsu:uid";

export class AdapterPalsu implements Adapter {
  readonly jenis = "palsu" as const;
  /** simulate a lost connection: every call throws a transport error */
  putus = false;
  /** how many calls failed because of `putus` */
  gagal = 0;
  /** every action call made, in order (tests read it) */
  readonly log: { aksi: string; kunci: string; muatan: M }[] = [];
  /** reset e-mails "sent" (tests read it) */
  readonly emailReset: string[] = [];

  private uid: string | null = null;
  private pendengar = new Set<(u: PenggunaAuth | null) => void>();
  private readonly sekarang: () => Date;
  private readonly simpanSesi: boolean;
  readonly toko = tokoAwal();
  /** [rev 3.23] the store settings SiapaSaya does not carry (PengaturanToko), per store */
  private readonly tokoLain: Record<string, TokoLain>;
  private readonly pengguna = penggunaAwal();
  private readonly barang: BarangPalsu[];
  private readonly pelanggan = pelangganAwal();
  /** [rev 3.52] the projects (shared by both stores) */
  private readonly proyek: ProyekPalsu[] = [];
  private readonly nota: NotaPalsu[] = [];
  private readonly coretax = new CoretaxPalsu((awal) => this.idBaru(awal));
  private readonly penghitung = new Map<string, number>();
  private readonly sesi: SesiPalsu[] = [];
  private readonly mutasi: MutasiPalsu[] = [];
  /** [rev 3.13] the stock movements (mutasi_stok), for the count review's stock history (decision 280) */
  private readonly mutasiStok: MutasiStokPalsu[] = [];
  private readonly pelunasan: PelunasanPalsu[] = [];
  private readonly antrian: AntrianPalsu[] = [];
  private readonly minta: MintaPalsu[] = [];
  private readonly ditahan: (NotaDitahan & { tokoId: string })[] = [];
  private readonly galat: (Galat & { tokoId: string })[] = [];
  /** FAKE ONLY: the audit log (log_audit). Written only after an action succeeded, so cadangkan does not need it. */
  private readonly audit: BarisAudit[] = [];
  /** The latest answer per store and key, as the JawabanAksi read gives it (per store, per caller). */
  private readonly slip = new Map<string, { jawaban: Jawaban; uid: string; dibuat: string; tokoId: string }>();
  /**
   * The saved-action record of an ok answer, keyed by the key ALONE (permintaan_aksi.kunci_tetap is unique over all
   * stores, the action envelope of 0300_amplop.sql): a refusal binds nothing; the same key again is a replay only when
   * the action, store, caller and payload are all the same, else KUNCI_SUDAH_DIPAKAI.
   */
  private readonly kunciTetap = new Map<string, { aksi: string; tokoId: string; uid: string; muatan: string; jawaban: Jawaban }>();
  private urut = 0;
  /** Supplier and Pembelian (palsu-beli.ts) */
  readonly beli: PembelianPalsu;
  /** The sample count link (palsu-hitung.ts): the phone page at /hitung#k=KODE_HITUNG_PALSU */
  readonly hitung: HitungPalsu;
  /** The owner's stock counts and the links made on their screen (palsu-opname.ts) */
  readonly opname: OpnamePalsu;
  /** The stock adjustment and its layers (palsu-stok.ts) */
  readonly stok: StokPalsu;
  /** The item-master import (palsu-barang.ts) */
  readonly master: BarangMasterPalsu;
  /** [rev 3.45] The owner's money kinds, fixed assets, loans and opening position (palsu-keuangan.ts) */
  readonly keuangan: KeuanganPalsu;
  /** [rev 3.49] The office cash, its transfers, the office expenses and their categories (palsu-kantor.ts) */
  readonly kantor: KantorPalsu;
  /** [rev 3.50] The purchase orders (palsu-po.ts) */
  readonly po: PoFake;
  /** [rev 3.51] The payroll: employees, pay slips, their payment and cancellation (palsu-gaji.ts) */
  readonly gaji: GajiPalsu;
  /** [rev 3.53] The commission payments (palsu-komisi.ts) */
  readonly komisi: KomisiPalsu;

  constructor(opsi: OpsiPalsu = {}) {
    this.sekarang = opsi.sekarang ?? (() => new Date());
    this.simpanSesi = opsi.simpanSesi ?? false;
    this.barang = barangAwal(this.waktu());
    this.tokoLain = tokoLainAwal(this.waktu());
    if (opsi.contohAudit) this.contohAudit();
    // the seeded stock is the stores' opening load
    for (const b of this.barang) {
      if (b.stokMilli !== 0n) this.mutasiStok.push({ tokoId: b.tokoId, barangId: b.id, waktu: b.diubah, jenis: "saldo_awal", qtyMilli: b.stokMilli, hasilOpnameId: null });
    }
    const induk = this;
    const catatStok = (m: MutasiStokPalsu) => { if (m.qtyMilli !== 0n) induk.mutasiStok.push(m); };
    const sesiHariIni = (c: Ctx) => {
      const s = induk.sesiTerbuka(c.toko);
      if (!s) throw new Tolak("SESI_KAS_BELUM_DIBUKA");
      if (s.tanggal < c.tanggal) throw new Tolak("SESI_KAS_HARI_LALU", { tanggal: s.tanggal, sesi_kas_id: s.id });
      return s.id;
    };
    this.keuangan = new KeuanganPalsu({
      mutasi: this.mutasi, idBaru: (awal) => induk.idBaru(awal), sesiHariIni,
      mulaiJual: (toko) => induk.toko.find((t) => t.id === toko)!.mulaiJual,
    });
    this.beli = new PembelianPalsu({
      toko: this.toko, barang: this.barang, mutasi: this.mutasi,
      idBaru: (awal) => induk.idBaru(awal),
      sesiHariIni,
      pakai: (c, idP, jenis, nilai, cocok) => induk.pakai(c, idP, jenis, nilai, cocok),
      catatStok,
    }, CV, TOKO2, this.waktu());
    this.kantor = new KantorPalsu({
      mutasi: this.mutasi, idBaru: (awal) => induk.idBaru(awal), sesiHariIni,
      uangSeharusnya: (sesiId) => induk.vSesi(induk.sesi.find((s) => s.id === sesiId)!).uangSeharusnya,
      pemilikToko: (toko, uid) => { const u = induk.pengguna.find((x) => x.uid === uid); return (u?.peran[toko] ?? u?.mati?.[toko]) === "pemilik"; },
      mulaiJual: (toko) => induk.toko.find((t) => t.id === toko)!.mulaiJual,
      batasKasKeluarBebas: (toko) => induk.tokoLain[toko]!.batasKasKeluarBebas,
      senior: (c) => induk.beli.senior(c),
      pakai: (c, idP, jenis, nilai, cocok) => induk.pakai(c, idP, jenis, nilai, cocok),
      infoBayar: (toko, idB) => induk.beli.infoBayar(toko, idB),
    });
    this.po = new PoFake({
      toko: this.toko, barang: this.barang, beli: this.beli, idBaru: (awal) => induk.idBaru(awal),
      tokoLain: (toko) => induk.tokoLain[toko]!,
      nama: (uid) => induk.pengguna.find((x) => x.uid === uid)?.nama ?? null,
    });
    this.beli.po = this.po;
    this.gaji = new GajiPalsu({
      toko: this.toko, mutasi: this.mutasi, idBaru: (awal) => induk.idBaru(awal), tokoLain: (toko) => induk.tokoLain[toko]!,
      pkp: (toko, tgl) => induk.beli.berlaku(toko, tgl)?.pkp ?? false,
      nama: (uid) => induk.pengguna.find((x) => x.uid === uid)?.nama ?? null,
      pakai: (c, idP, jenis, nilai, cocok) => induk.pakai(c, idP, jenis, nilai, cocok),
    });
    this.komisi = new KomisiPalsu({
      mutasi: this.mutasi, nota: this.nota, pelanggan: this.pelanggan, idBaru: (awal) => induk.idBaru(awal), sesiHariIni, hari: () => induk.tanggal(),
      mulaiJual: (toko) => induk.toko.find((t) => t.id === toko)!.mulaiJual,
      pajakBerlaku: (toko, tgl) => induk.beli.berlaku(toko, tgl),
    });
    this.stok = new StokPalsu({
      barang: this.barang, idBaru: (awal) => induk.idBaru(awal), stokAwal: (toko) => induk.beli.stokAwal.includes(toko),
      pakai: (c, idP, jenis, nilai, cocok) => induk.pakai(c, idP, jenis, nilai, cocok),
      catatStok,
    });
    this.master = new BarangMasterPalsu({ toko: this.toko, barang: this.barang, idBaru: (awal) => induk.idBaru(awal), peranDi: (t) => induk.saya().peran[t] });
    this.hitung = new HitungPalsu({ toko: CV, barang: this.barang, sekarang: this.sekarang, jaringan: () => this.jaringan() });
    this.opname = new OpnamePalsu({
      toko: this.toko, barang: this.barang, sekarang: this.sekarang, idBaru: (awal) => induk.idBaru(awal),
      adaMutasiStok: (toko) => induk.barang.some((b) => b.tokoId === toko && b.stokMilli !== 0n) || induk.nota.some((n) => n.toko_id === toko),
      mutasiStok: this.mutasiStok,
    });
    this.hitung.dinamis = this.opname;
    if (this.simpanSesi && typeof sessionStorage !== "undefined") this.uid = sessionStorage.getItem(KUNCI_SESI);
  }

  // ---- helpers ----
  private waktu(): string {
    return this.sekarang().toISOString();
  }
  private tanggal(): string {
    return tanggalWib(this.sekarang());
  }
  private idBaru(awal: string): string {
    this.urut += 1;
    return id(this.urut, awal);
  }
  private jaringan(): void {
    if (this.putus) {
      this.gagal += 1;
      throw new GalatTransport("Failed to fetch", "other", null);
    }
  }
  private saya(): PenggunaPalsu {
    const p = this.pengguna.find((u) => u.uid === this.uid);
    if (!p) throw new GalatTransport("unauthorized", "unauthorized", 401);
    return p;
  }
  private anggota(toko: string): Peran {
    const p = this.saya().peran[toko];
    if (!p) throw new GalatTransport("BUKAN_ANGGOTA (aborted)", "permission-denied", 403);
    return p;
  }
  private tokoDari(tokoId: string): Toko {
    const t = this.toko.find((x) => x.id === tokoId);
    if (!t) throw new Tolak("TOKO_TIDAK_DIKENAL");
    return t;
  }
  /** [rev 3.47] (decision 331) the `penjual` check of the till's reads: any member but an admin (an admin is never at the till) */
  private penjual(toko: string): Peran {
    const p = this.anggota(toko);
    if (p === "admin") throw new GalatTransport("PERAN_TIDAK_BOLEH (aborted)", "permission-denied", 403);
    return p;
  }

  // ---- sign-in ----
  pantauMasuk(cb: (u: PenggunaAuth | null) => void): () => void {
    this.pendengar.add(cb);
    const p = this.pengguna.find((u) => u.uid === this.uid);
    queueMicrotask(() => cb(p ? { uid: p.uid, email: p.email } : null));
    return () => this.pendengar.delete(cb);
  }
  penggunaKini(): string | null {
    return this.uid;
  }
  private beriTahu(): void {
    const p = this.pengguna.find((u) => u.uid === this.uid);
    for (const cb of this.pendengar) cb(p ? { uid: p.uid, email: p.email } : null);
  }
  async masuk(email: string, sandi: string): Promise<void> {
    if (this.putus) throw new GalatMasuk("TIDAK_ADA_KONEKSI", "Tidak ada koneksi");
    const p = this.pengguna.find((u) => u.email === email.trim().toLowerCase());
    if (!p || p.sandi !== sandi) throw new GalatMasuk("SANDI_SALAH", "Email atau sandi salah");
    this.uid = p.uid;
    if (this.simpanSesi && typeof sessionStorage !== "undefined") sessionStorage.setItem(KUNCI_SESI, p.uid);
    this.beriTahu();
  }
  async lupaSandi(email: string): Promise<void> {
    if (this.putus) throw new GalatMasuk("TIDAK_ADA_KONEKSI", "Tidak ada koneksi");
    this.emailReset.push(email.trim());
  }
  async bukaKunci(sandi: string): Promise<void> {
    if (this.putus) throw new GalatMasuk("TIDAK_ADA_KONEKSI", "Tidak ada koneksi");
    const p = this.pengguna.find((u) => u.uid === this.uid);
    if (!p) throw new GalatMasuk("LAIN", "Silakan masuk dulu");
    if (p.sandi !== sandi) throw new GalatMasuk("SANDI_SALAH", "Email atau sandi salah");
  }
  async keluar(): Promise<void> {
    this.uid = null;
    if (this.simpanSesi && typeof sessionStorage !== "undefined") sessionStorage.removeItem(KUNCI_SESI);
    this.beriTahu();
  }

  // ---- reads ----
  async siapaSaya() {
    this.jaringan();
    const p = this.pengguna.find((u) => u.uid === this.uid);
    if (!p) return null;
    return {
      uid: p.uid, nama: p.nama, aktif: true,
      keanggotaan: Object.entries(p.peran).map(([t, peran]) => ({ peran, toko: { ...this.tokoDari(t) } })),
    };
  }

  private barisKatalog(b: BarangPalsu): BarisKatalog[] {
    return b.satuan.map((s) => ({
      barangId: b.id, satuanJualId: s.id, kode: b.kode, nama: b.nama, kategori: b.kategori, merek: b.merek ?? null, satuanDasar: b.satuanDasar,
      tebalMm: b.tebalMm, ukuranLembar: b.ukuranLembar, satuan: s.satuan, isi: s.isi, urutan: s.urutan, aktif: b.aktif && s.aktif,
      hargaStandar: s.harga.standar ?? null, hargaTukang: s.harga.tukang ?? null, hargaLangganan: s.harga.langganan ?? null,
      stokDasar: teksQty(b.stokMilli), stokMinimum: b.stokMinimum, qtyPecahanBoleh: b.qtyPecahanBoleh, kodeToqoo: this.master.kodeToqoo(b.id),
      namaToqoo: b.namaToqoo, kembaranId: b.kembaranId ?? null, diubahTerakhir: b.diubah,
    }));
  }
  async katalogKasir(toko: string, batas: number, lewati: number) {
    this.jaringan();
    this.anggota(toko);
    const semua = this.barang.filter((b) => b.tokoId === toko).flatMap((b) => this.barisKatalog(b))
      .sort((a, b) => a.satuanJualId.localeCompare(b.satuanJualId));
    return semua.slice(lewati, lewati + batas);
  }
  async katalogKasirSejak(toko: string, sejak: string, batas: number) {
    this.jaringan();
    this.anggota(toko);
    return this.barang.filter((b) => b.tokoId === toko && b.diubah > sejak).flatMap((b) => this.barisKatalog(b)).slice(0, batas);
  }
  /**
   * FAKE ONLY: invented latest costs by item code, as BiayaTerakhirBarang would answer them (the newest stock layer's cost per base unit,
   * its freight part, and the layer's date); an item that is not listed has no layer and so no row. The fake keeps no layers of its own
   * for purchases, so a test or a demo sets this directly.
   */
  readonly biayaTerakhir = new Map<string, { biayaSatuan: number; biayaTambahan: number; tanggalMasuk: string }>([
    ["HPL-0001", { biayaSatuan: 140_000, biayaTambahan: 4_000, tanggalMasuk: "2026-12-01" }],
    ["PLY-0009", { biayaSatuan: 120_000, biayaTambahan: 2_500, tanggalMasuk: "2026-11-28" }],
    ["LEM-0001", { biayaSatuan: 38_000, biayaTambahan: 0, tanggalMasuk: "2026-12-03" }],
    ["CAT-0005", { biayaSatuan: 70_000, biayaTambahan: 1_000, tanggalMasuk: "2026-12-02" }],
  ]);
  /** BiayaTerakhirBarang: owner only; one row per item of the store that has a cost, by item id */
  async biayaTerakhirBarang(toko: string, batas: number, lewati: number) {
    this.jaringan();
    if (this.anggota(toko) !== "pemilik") throw new GalatTransport("PERAN_TIDAK_BOLEH (aborted)", "permission-denied", 403);
    return this.barang.filter((b) => b.tokoId === toko && this.biayaTerakhir.has(b.kode))
      .map((b) => { const x = this.biayaTerakhir.get(b.kode)!; return { barangId: b.id, ...x, biayaTerakhir: x.biayaSatuan + x.biayaTambahan }; })
      .sort((a, b) => a.barangId.localeCompare(b.barangId)).slice(lewati, lewati + batas);
  }
  /** test helper: change an item's price as the owner would (ubah_harga), so the device copy is stale */
  ubahHarga(kode: string, harga: number, sejak: Date = this.sekarang(), tingkat: "standar" | "tukang" | "langganan" = "standar"): void {
    const b = this.barang.find((x) => x.kode === kode)!;
    const sj = b.satuan[0]!;
    // the price history (what a paper nota is priced from, 4.5): the old price holds until `sejak`
    sj.riwayatHarga ??= [{ sejak: Number.NEGATIVE_INFINITY, harga: { ...sj.harga } }];
    sj.harga[tingkat] = harga;
    sj.riwayatHarga.push({ sejak: sejak.getTime(), harga: { ...sj.harga } });
    b.diubah = this.waktu();
  }

  private saldoTempo(toko: string, pelanggan: string): { saldo: number; lewat: number } {
    const hari = this.tanggal();
    let saldo = 0;
    let lewat = 0;
    for (const n of this.nota) {
      if (n.toko_id !== toko || n.pelanggan_id !== pelanggan || n.status !== "aktif") continue;
      const sisa = this.sisaTempo(n);
      saldo += sisa;
      if (sisa > 0 && n.jatuh_tempo && n.jatuh_tempo < hari) lewat += sisa;
    }
    return { saldo, lewat };
  }
  private sisaTempo(n: NotaLengkap): number {
    const tempo = n.pembayaran.filter((p) => p.metode === "tempo").reduce((s, p) => s + p.jumlah, 0);
    const lunas = this.pelunasan.filter((p) => p.notaId === n.id).reduce((s, p) => s + p.jumlah, 0);
    return tempo - lunas;
  }
  private pelangganToko(p: PelangganPalsu, toko: string): PelangganToko {
    const s = p.syarat[toko];
    const { saldo, lewat } = this.saldoTempo(toko, p.id);
    return {
      tokoId: toko, pelangganId: p.id, kode: p.kode, nama: p.nama, telepon: p.telepon, alamat: p.alamat, jenis: p.jenis, orangBadan: p.orangBadan,
      jenisIdentitas: p.jenisIdentitas, identitasAkhir: p.nomorIdentitas ? p.nomorIdentitas.slice(-4) : null,
      identitasLengkap: !!p.nomorIdentitas && /^[0-9]{16}$/.test(p.nomorIdentitas), jenisNotaBiasa: p.jenisNotaBiasa,
      terimaKomisi: p.terimaKomisi, catatanKasir: p.catatanKasir, aktif: p.aktif, tingkatHarga: s?.tingkat ?? null, tempoAktif: !!s?.tempoBoleh,
      limitTempo: s ? s.limit : null, lamaTempoHari: s ? s.hari : null, saldoTempo: saldo, saldoLewat: lewat,
    };
  }
  async daftarPelanggan(toko: string, cari: string, batas: number, lewati: number) {
    this.jaringan();
    this.penjual(toko);
    return this.cocokPelanggan(cari).sort((a, b) => a.nama.localeCompare(b.nama) || (a.id < b.id ? -1 : 1))
      .slice(lewati, lewati + batas).map((p) => this.pelangganToko(p, toko));
  }
  /** The active customers whose name or code holds `cari`, ignoring case (% and _ are ordinary characters here). */
  private cocokPelanggan(cari: string): PelangganPalsu[] {
    const c = cari.trim().toLowerCase();
    return this.pelanggan.filter((p) => p.aktif && (!c || p.nama.toLowerCase().includes(c) || p.kode.toLowerCase().includes(c)));
  }
  /** [rev 3.54] CariPenerimaKomisi: never Umum or internal; the regular commission tukang first, then by name. */
  async cariPenerimaKomisi(toko: string, cari: string, batas: number, lewati: number) {
    this.jaringan();
    this.penjual(toko);
    return this.cocokPelanggan(cari).filter((p) => p.id !== PELANGGAN_UMUM_ID && p.jenis !== "internal")
      .sort((a, b) => Number(b.terimaKomisi) - Number(a.terimaKomisi) || a.nama.localeCompare(b.nama) || (a.id < b.id ? -1 : 1))
      .slice(lewati, lewati + batas).map((p) => this.pelangganToko(p, toko));
  }
  async pelangganById(toko: string, id: string) {
    this.jaringan();
    this.penjual(toko);
    const p = this.pelanggan.find((x) => x.id === id);
    return p ? this.pelangganToko(p, toko) : null;
  }
  private proyekToko(p: ProyekPalsu): ProyekToko {
    const t = this.pelanggan.find((x) => x.id === p.tukangId);
    return {
      proyekId: p.id, nama: p.nama, tukangId: p.tukangId, tukangNama: t?.nama ?? "", tukangTerimaKomisi: t?.terimaKomisi === true,
      pemilikRumah: p.pemilikRumah, alamat: p.alamat, catatan: p.catatan, aktif: p.aktif, tukangAktif: !!t && t.aktif && t.jenis !== "internal",
    };
  }
  async daftarProyek(toko: string, cari: string, batas: number, lewati: number,
    opsi?: { tukang?: string | null; aktif?: boolean | null; tukangAktif?: boolean | null }) {
    this.jaringan();
    this.penjual(toko);
    const aktif = opsi?.aktif === undefined ? true : opsi.aktif;
    const tukang = opsi?.tukang ?? null;
    const tukangAktif = opsi?.tukangAktif ?? null;
    const c = cari.trim().toLowerCase();
    return this.proyek.map((p) => this.proyekToko(p))
      .filter((p) => (aktif === null || p.aktif === aktif) && (tukang === null || p.tukangId === tukang) && (tukangAktif === null || p.tukangAktif === tukangAktif)
        && (!c || p.nama.toLowerCase().includes(c) || p.tukangNama.toLowerCase().includes(c) || (p.pemilikRumah ?? "").toLowerCase().includes(c)))
      .sort((a, b) => a.nama.localeCompare(b.nama) || (a.proyekId < b.proyekId ? -1 : 1)).slice(lewati, lewati + batas);
  }
  async proyekById(toko: string, id: string) {
    this.jaringan();
    this.penjual(toko);
    const p = this.proyek.find((x) => x.id === id.toLowerCase());
    return p ? this.proyekToko(p) : null;
  }
  private salinNota(n: NotaLengkap): NotaLengkap {
    const { kunci: _k, status: _s, penggantiId: _g, keranjangId: _c, berakhirTanggal: _t, ...rest } = n as NotaPalsu;
    return structuredClone(rest);
  }
  /** [rev 3.30, decision 302] Where the store's reports are the owner's only, a kasir or konsultan opens only a nota
   *  they saved; pemilik and kasir_senior open any. A nota the caller may not open reads as not found (null). */
  private bolehBukaNota(toko: string, n: NotaPalsu): boolean {
    const peran = this.anggota(toko);
    return n.kasir_uid === this.uid || !this.tokoDari(toko).laporanPemilikSaja || peran === "pemilik" || peran === "kasir_senior";
  }
  async notaById(toko: string, idNota: string) {
    this.jaringan();
    this.penjual(toko);
    const n = this.nota.find((x) => x.toko_id === toko && x.id === idNota);
    return n && this.bolehBukaNota(toko, n) ? this.salinNota(n) : null;
  }
  async notaByKunci(toko: string, kunci: string) {
    this.jaringan();
    this.penjual(toko);
    return this.nota.filter((x) => x.toko_id === toko && x.kunci === kunci && this.bolehBukaNota(toko, x)).map((n) => this.salinNota(n));
  }
  async notaByNomor(toko: string, nomor: string) {
    this.jaringan();
    this.penjual(toko);
    const n = this.nota.find((x) => x.toko_id === toko && x.nomor === nomor.trim());
    return n && this.bolehBukaNota(toko, n) ? this.salinNota(n) : null;
  }
  async riwayatNota(toko: string, notaId: string) {
    this.jaringan();
    this.penjual(toko);
    const n = this.nota.find((x) => x.toko_id === toko && x.id === notaId);
    return n && this.bolehBukaNota(toko, n) ? this.riwayatBaris(n) : null;
  }
  private riwayatBaris(n: NotaPalsu): BarisRiwayat {
    return {
      tokoId: n.toko_id, notaId: n.id, nomor: n.nomor, tanggal: n.tanggal, hariIni: n.tanggal === this.tanggal(), waktu: n.waktu,
      asal: n.asal, jenisNota: n.jenis_nota, pelangganId: n.pelanggan_id, pembeliNama: n.pembeli.nama, kasirUid: n.kasir_uid,
      kasirNama: n.kasir_nama, total: n.total, ppn: n.ppn, metode: [...new Set(n.pembayaran.filter((p) => p.jenis === "pada_nota" || p.jenis === "pindahan").map((p) => p.metode))].sort().join(","),
      status: n.status, notaPenggantiId: n.penggantiId ?? null, sisaTempo: this.sisaTempo(n), kunciPerangkat: n.kunci,
    };
  }
  async riwayat(toko: string, dari: string, sampai: string, batas: number, lewati: number) {
    this.jaringan();
    const peran = this.anggota(toko);
    if (peran === "admin" || (this.tokoDari(toko).laporanPemilikSaja && peran !== "pemilik")) throw new GalatTransport("PERAN_TIDAK_BOLEH (aborted)", "permission-denied", 403);
    return this.nota.filter((n) => n.toko_id === toko && n.tanggal >= dari && n.tanggal <= sampai)
      .sort((a, b) => b.waktu.localeCompare(a.waktu)).slice(lewati, lewati + batas).map((n) => this.riwayatBaris(n));
  }
  async riwayatHariIni(toko: string, batas: number, lewati: number) {
    this.jaringan();
    this.penjual(toko);
    const hari = this.tanggal();
    return this.nota.filter((n) => n.toko_id === toko && n.tanggal === hari && this.bolehBukaNota(toko, n))
      .sort((a, b) => b.waktu.localeCompare(a.waktu)).slice(lewati, lewati + batas).map((n) => this.riwayatBaris(n));
  }
  // ---- reports (8.4) ----
  /** The class rules of the report reads: laporan (pemilik, or any member of a store whose laporanPemilikSaja is false) and, for the cost reads, pemilik. */
  private bacaLaporan(toko: string, pemilikSaja: boolean): lap.DataLaporan {
    this.jaringan();
    const peran = this.anggota(toko);
    // [rev 3.47] (decision 331) the laporan class excludes the admin
    if (peran === "admin" || (peran !== "pemilik" && (pemilikSaja || this.tokoDari(toko).laporanPemilikSaja))) throw new GalatTransport("PERAN_TIDAK_BOLEH (aborted)", "permission-denied", 403);
    return {
      toko, hari: this.tanggal(), tetap: toko === CV, barang: this.barang, nota: this.nota, pelunasan: this.pelunasan,
      pelanggan: this.pelanggan.map((p) => ({ id: p.id, kode: p.kode, nama: p.nama })),
    };
  }
  async laporanStok(toko: string, f: FilterStok, batas: number, lewati: number) {
    return lap.laporanStok(this.bacaLaporan(toko, false), f).slice(lewati, lewati + batas);
  }
  async laporanStokNilai(toko: string, f: FilterStok, batas: number, lewati: number) {
    return lap.laporanStokNilai(this.bacaLaporan(toko, true), f).slice(lewati, lewati + batas);
  }
  async stokAkhirBulan(toko: string, f: FilterStokBulan, batas: number, lewati: number) {
    return lap.stokAkhirBulan(this.bacaLaporan(toko, false), f).slice(lewati, lewati + batas);
  }
  async stokAkhirBulanNilai(toko: string, f: FilterStokBulan, batas: number, lewati: number) {
    return lap.stokAkhirBulanNilai(this.bacaLaporan(toko, true), f).slice(lewati, lewati + batas);
  }
  async laporanPenjualan(toko: string, f: FilterPenjualan, batas: number, lewati: number) {
    return lap.laporanPenjualan(this.bacaLaporan(toko, false), f).slice(lewati, lewati + batas);
  }
  async penjualanHarian(toko: string, f: FilterHarian, batas: number, lewati: number) {
    return lap.penjualanHarian(this.bacaLaporan(toko, false), f).slice(lewati, lewati + batas);
  }
  /** [rev 3.52] KomisiNota: class pemilik (the owner of the store; the real query refuses anyone else with PERAN_TIDAK_BOLEH). */
  async komisiNota(toko: string, f: FilterKomisiNota, batas: number, lewati: number) {
    this.bacaKelas(toko, "pemilik");
    return this.komisi.bacaNota(toko, this.proyek, f).slice(lewati, lewati + batas);
  }
  /** [rev 3.54] KomisiMargin: class pemilik. */
  async komisiMargin(toko: string, f: FilterKomisiMargin, batas: number, lewati: number) {
    this.bacaKelas(toko, "pemilik");
    return this.komisi.bacaMargin(toko, f).slice(lewati, lewati + batas);
  }
  /** [rev 3.54] KomisiBelumDibayar: class jual (every member but an admin). */
  async komisiBelumDibayar(toko: string, batas: number, lewati: number) {
    this.jaringan();
    this.penjual(toko);
    return this.komisi.bacaBelumDibayar(toko).slice(lewati, lewati + batas);
  }
  /** [rev 3.53] BayarKomisi: class pemilik. */
  async bayarKomisi(toko: string, f: FilterBayarKomisi, batas: number, lewati: number) {
    this.bacaKelas(toko, "pemilik");
    return this.komisi.bacaBayar(toko, f).slice(lewati, lewati + batas);
  }
  /** [rev 3.53] SaldoKomisi: class pemilik. */
  async saldoKomisi(toko: string, penerima: string | null, batas: number, lewati: number) {
    this.bacaKelas(toko, "pemilik");
    return this.komisi.bacaSaldo(toko, penerima).slice(lewati, lewati + batas);
  }
  async penjualanMargin(toko: string, f: FilterMargin, batas: number, lewati: number) {
    return lap.penjualanMargin(this.bacaLaporan(toko, true), f).slice(lewati, lewati + batas);
  }
  async piutangUmur(toko: string, f: FilterPiutang, batas: number, lewati: number) {
    return lap.piutangUmur(this.bacaLaporan(toko, false), f).slice(lewati, lewati + batas);
  }
  /** Class pembelian (as bolehPembelian), pajak (pemilik; konsultan while the store is not laporanPemilikSaja) and pemilik for the owner-only reads.
   *  [rev 3.49] (decision 341) class admin: the owner, and the admin where admin_penuh (never the senior, the kasir or the consultant). */
  private bacaKelas(toko: string, kelas: "pembelian" | "pajak" | "pemilik" | "admin" | "penggajian"): void {
    this.jaringan();
    const peran = this.anggota(toko);
    const t = this.tokoDari(toko);
    const boleh = peran === "pemilik"
      || (kelas === "pembelian" && peran === "kasir_senior" && t.pembelianOlehSenior)
      || (kelas === "pajak" && peran === "konsultan" && !t.laporanPemilikSaja)
      // [rev 3.47] (decision 331) the admin of a store whose admin_penuh is on reads both classes
      || ((kelas === "pembelian" || kelas === "pajak" || kelas === "admin") && peran === "admin" && t.adminPenuh)
      // [rev 3.51] (decision 376) class penggajian: ANY admin of the store, also where admin_penuh is off
      || (kelas === "penggajian" && peran === "admin");
    if (!boleh) throw new GalatTransport("PERAN_TIDAK_BOLEH (aborted)", "permission-denied", 403);
  }
  private dataBeli(toko: string): lapBeli.DataBeli {
    return { toko, hari: this.tanggal(), tetap: toko === CV, beli: this.beli, barang: this.barang };
  }
  async laporanPembelian(toko: string, f: FilterPembelian, batas: number, lewati: number) {
    this.bacaKelas(toko, "pembelian");
    return lapBeli.laporanPembelian(this.dataBeli(toko), f).slice(lewati, lewati + batas);
  }
  async laporanPembelianBaris(toko: string, f: FilterPembelianBaris, batas: number, lewati: number) {
    this.bacaKelas(toko, "pembelian");
    return lapBeli.laporanPembelianBaris(this.dataBeli(toko), f).slice(lewati, lewati + batas);
  }
  async laporanOngkir(toko: string, f: FilterOngkir, batas: number, lewati: number) {
    this.bacaKelas(toko, "pembelian");
    return lapBeli.laporanOngkir(this.dataBeli(toko), f).slice(lewati, lewati + batas);
  }
  async laporanKeputusanPpn(toko: string, f: FilterKeputusanPpn, batas: number, lewati: number) {
    this.bacaKelas(toko, "pembelian");
    return lapBeli.laporanKeputusanPpn(this.dataBeli(toko), f).slice(lewati, lewati + batas);
  }
  async ppnMasukan(toko: string, f: FilterPpnMasukan, batas: number, lewati: number) {
    this.bacaKelas(toko, "pajak");
    return lapBeli.ppnMasukan(this.dataBeli(toko), f).slice(lewati, lewati + batas);
  }
  /** [rev 3.48] CekFaktur (class pajak: pemilik, konsultan where not laporanPemilikSaja, admin where adminPenuh) */
  async cekFaktur(toko: string, f: FilterCekFaktur, batas: number, lewati: number) {
    this.bacaKelas(toko, "pajak");
    return this.beli.cekFakturBaris(toko, f).slice(lewati, lewati + batas);
  }
  // [rev 3.49] (decisions 341, 347) class admin: the office cash and the office expenses
  async saldoKasKantor(toko: string): Promise<SaldoKasKantor> {
    this.bacaKelas(toko, "admin");
    return this.kantor.saldoKasKantor(toko);
  }
  async mutasiKasKantor(toko: string, dari: string, sampai: string, batas: number, lewati: number): Promise<MutasiKasKantorBaris[]> {
    this.bacaKelas(toko, "admin");
    return this.kantor.mutasiKasKantor(toko, dari, sampai).slice(lewati, lewati + batas);
  }
  async biayaKantor(toko: string, dari: string, sampai: string, batas: number, lewati: number): Promise<BiayaKantorBaris[]> {
    this.bacaKelas(toko, "admin");
    return this.kantor.biayaKantor(toko, dari, sampai).slice(lewati, lewati + batas);
  }
  async kategoriBiayaToko(toko: string): Promise<KategoriBiaya[]> {
    this.bacaKelas(toko, "admin");
    return this.kantor.kategoriBiayaToko(toko);
  }
  async perluKeputusanPpn(toko: string) {
    this.bacaKelas(toko, "pemilik");
    return lapBeli.perluKeputusanPpn(this.dataBeli(toko));
  }
  async laporanPengeluaran(toko: string, f: FilterPengeluaran, batas: number, lewati: number) {
    this.bacaLaporan(toko, false);
    return lapLain.laporanPengeluaran({ toko, mutasi: this.mutasi, notaKomisi: (id) => this.komisi.notaBayar(id) }, f).slice(lewati, lewati + batas);
  }
  async laporanPengeluaranNilai(toko: string, f: FilterPengeluaranNilai, batas: number, lewati: number) {
    this.bacaLaporan(toko, true);
    const d = { toko, mutasi: this.mutasi, kategori: (x: MutasiPalsu) => this.kantor.kategoriMutasi(x), notaKomisi: (id: string) => this.komisi.notaBayar(id) };
    return lapLain.laporanPengeluaranNilai(d, f).slice(lewati, lewati + batas);
  }
  private dataOpname(toko: string): lapLain.DataOpname {
    return { toko, hari: this.tanggal(), tetap: toko === CV, barang: this.barang };
  }
  async laporanOpname(toko: string, f: FilterOpname, batas: number, lewati: number) {
    const d = this.bacaLaporan(toko, false);
    return lapLain.laporanOpname(this.dataOpname(d.toko), f).slice(lewati, lewati + batas);
  }
  async laporanOpnameBaris(toko: string, f: FilterOpnameBaris, batas: number, lewati: number) {
    this.bacaLaporan(toko, false);
    return lapLain.laporanOpnameBaris(this.dataOpname(toko), f).slice(lewati, lewati + batas);
  }
  async laporanOpnameNilai(toko: string, f: FilterOpnameBaris, batas: number, lewati: number) {
    this.bacaLaporan(toko, true);
    return lapLain.laporanOpnameNilai(this.dataOpname(toko), f).slice(lewati, lewati + batas);
  }
  async tagihanPelanggan(toko: string, pelanggan: string): Promise<Tagihan[]> {
    this.jaringan();
    this.penjual(toko);
    const hari = this.tanggal();
    return this.nota.filter((n) => n.toko_id === toko && n.pelanggan_id === pelanggan && n.status === "aktif" && this.sisaTempo(n) > 0)
      .sort((a, b) => (a.jatuh_tempo ?? "").localeCompare(b.jatuh_tempo ?? ""))
      .map((n) => ({
        tokoId: toko, pelangganId: pelanggan, jenis: "nota" as const, notaId: n.id, piutangAwalId: null, nomor: n.nomor, tanggal: n.tanggal,
        jatuhTempo: n.jatuh_tempo, jumlahAwal: n.pembayaran.filter((p) => p.metode === "tempo").reduce((s, p) => s + p.jumlah, 0),
        sisa: this.sisaTempo(n), lewat: !!n.jatuh_tempo && n.jatuh_tempo < hari,
      }));
  }
  private sesiTerbuka(toko: string): SesiPalsu | undefined {
    return this.sesi.find((s) => s.tokoId === toko && !s.ditutupPada);
  }
  private vSesi(s: SesiPalsu): SesiKas {
    const m = this.mutasi.filter((x) => x.sesiId === s.id);
    const jum = (j: string[]) => m.filter((x) => j.includes(x.jenis)).reduce((a, x) => a + x.jumlah, 0);
    return {
      tokoId: s.tokoId, sesiKasId: s.id, tanggal: s.tanggal, terbuka: !s.ditutupPada, dibukaOleh: s.dibukaOleh, dibukaPada: s.dibukaPada,
      modalAwal: s.modalAwal, uangSeharusnya: s.modalAwal + m.reduce((a, x) => a + x.jumlah, 0), penjualanTunai: jum(["penjualan"]),
      pelunasan: jum(["pelunasan_tempo", "pelunasan_piutang_awal"]),
      // [rev 3.45] (decision 325) the owner kinds on the drawer are summed into the two columns, as the view VSesiKas does
      kasMasuk: jum(["kas_masuk_lain", "setoran_modal", "terima_pinjaman", "jual_aset"]),
      kasKeluar: jum(["pengembalian", "biaya", "pembelian_tunai", "prive", "komisi_dibayar", "kas_keluar_lain", "bayar_supplier", "bayar_pinjaman", "beli_aset", "setor_pajak"]),
      setorBank: jum(["setor_bank"]),
      // [rev 3.49] (decision 340) the transfers with the office cash, their own column
      pindah: jum(["pindah"]),
      ditutupPada: s.ditutupPada, ditutupOleh: s.ditutupOleh, uangDihitung: s.uangDihitung, selisih: s.selisih,
    };
  }
  async sesiKasAktif(toko: string) {
    this.jaringan();
    this.penjual(toko);
    const s = this.sesiTerbuka(toko);
    if (!s) return { sesi: null, mutasi: [] };
    return { sesi: this.vSesi(s), mutasi: this.mutasi.filter((x) => x.sesiId === s.id).map(({ jenis, jumlah, catatan, waktu, dibuatOleh }) => {
      const nota = this.notaMutasi(toko, jenis, catatan);
      return { jenis, jumlah, catatan: nota ? null : catatan, waktu, dibuatOleh, notaNomor: nota?.nomor ?? null };
    }) };
  }
  /** The fake keeps a nota's number in the note of a sale, refund or tempo-payment row; the database keeps the nota itself (and no note). */
  private notaMutasi(toko: string, jenis: string, catatan: string | null): NotaPalsu | undefined {
    return jenis === "penjualan" || jenis === "pengembalian" || jenis === "pelunasan_tempo" ? this.nota.find((n) => n.toko_id === toko && n.nomor === catatan) : undefined;
  }
  /** [rev 3.25] SesiKasTutup (pemilik): the closed sessions of the store with tanggal in dari..sampai, newest closing first. */
  async sesiKasTutup(toko: string, dari: string, sampai: string, batas: number, lewati: number): Promise<SesiKasTutup[]> {
    this.jaringan();
    this.pemilikSaja(toko);
    return this.sesi.filter((s) => s.tokoId === toko && s.ditutupPada && s.tanggal >= dari && s.tanggal <= sampai)
      .sort((x, y) => y.ditutupPada!.localeCompare(x.ditutupPada!) || x.id.localeCompare(y.id))
      .slice(lewati, lewati + batas)
      .map((s) => { const v = this.vSesi(s); return {
        sesiKasId: s.id, tanggal: s.tanggal, dibukaOleh: s.dibukaOleh, dibukaPada: s.dibukaPada, modalAwal: s.modalAwal, uangSeharusnya: s.uangSeharusnya ?? v.uangSeharusnya,
        penjualanTunai: v.penjualanTunai, pelunasan: v.pelunasan, kasMasuk: v.kasMasuk, kasKeluar: v.kasKeluar, setorBank: v.setorBank, pindah: v.pindah,
        ditutupPada: s.ditutupPada, ditutupOleh: s.ditutupOleh, uangDihitung: s.uangDihitung, selisih: s.selisih, catatanTutup: s.catatanTutup,
        tutupOtomatis: s.tutupOtomatis === true,
      }; });
  }
  /** [rev 3.25] MutasiSesiKas (pemilik): the drawer rows of one session of the store, in time order. */
  async mutasiSesiKas(toko: string, sesi: string): Promise<MutasiSesiKasBaris[]> {
    this.jaringan();
    this.pemilikSaja(toko);
    return this.mutasi.map((x, i) => ({ x, i })).filter(({ x }) => x.tokoId === toko && x.tempat === "laci" && x.sesiId === sesi)
      .sort((p, q) => p.x.waktu.localeCompare(q.x.waktu) || p.i - q.i)
      .map(({ x, i }) => {
        const nota = this.notaMutasi(toko, x.jenis, x.catatan);
        return { id: x.id ?? `mutasi-${i}`, jenis: x.jenis, jumlah: x.jumlah, catatan: nota ? null : x.catatan, waktu: x.waktu, dibuatOleh: x.dibuatOleh, notaId: nota?.id ?? null, notaNomor: nota?.nomor ?? null };
      });
  }
  /** [rev 3.45] DaftarAsetTetap (pemilik): the store's fixed assets, oldest acquisition first. */
  async daftarAsetTetap(toko: string): Promise<AsetTetap[]> {
    this.jaringan();
    this.pemilikSaja(toko);
    return this.keuangan.daftarAsetTetap(toko);
  }
  /** [rev 3.45] DaftarPinjaman (pemilik): the store's loans with their balance, running loans first. */
  async daftarPinjaman(toko: string): Promise<Pinjaman[]> {
    this.jaringan();
    this.pemilikSaja(toko);
    return this.keuangan.daftarPinjaman(toko);
  }
  /** [rev 3.45] SaldoAwalNeraca (pemilik): the latest version of the store's opening position, null when none was saved. */
  async saldoAwalNeraca(toko: string): Promise<SaldoAwal | null> {
    this.jaringan();
    this.pemilikSaja(toko);
    return this.keuangan.saldoAwalNeraca(toko);
  }
  /** [rev 3.27] The Coretax records of a nota (every role that reads nota details), newest first. */
  async catatanCoretax(toko: string, notaId: string): Promise<CatatanCoretax[]> {
    this.jaringan();
    this.penjual(toko);
    return this.coretax.catatanNota(toko, notaId);
  }
  /** [rev 3.27] TugasCoretax (pemilik). */
  async tugasCoretax(toko: string, selesai: boolean | null, batas: number, lewati: number): Promise<TugasCoretax[]> {
    this.jaringan();
    this.pemilikSaja(toko);
    return this.coretax.daftar(toko, selesai, batas, lewati, this.nota);
  }
  /** [rev 3.25] KartuStok (pemilik): the stock movements of one item of the store, newest first (the later written first on the same instant). */
  async kartuStok(toko: string, barang: string, batas: number, lewati: number): Promise<KartuStokBaris[]> {
    this.jaringan();
    this.pemilikSaja(toko);
    return this.mutasiStok.map((x, i) => ({ x, i })).filter(({ x }) => x.tokoId === toko && x.barangId === barang)
      .sort((p, q) => q.x.waktu.localeCompare(p.x.waktu) || q.i - p.i)
      .slice(lewati, lewati + batas)
      .map(({ x, i }) => {
        const biaya = x.biayaSatuan ?? 0;
        const mutlak = x.qtyMilli < 0n ? -x.qtyMilli : x.qtyMilli;
        const nilai = Number(bb(mutlak * BigInt(biaya), 1000n)) * (x.qtyMilli < 0n ? -1 : 1);
        return {
          id: `stok-${i}`, tanggal: tanggalWib(new Date(x.waktu)), waktu: x.waktu, jenis: x.jenis, qtyMilli: x.qtyMilli, biayaSatuan: biaya, nilai,
          terbuka: false, biayaSementara: false, alasan: x.alasan ?? null, returToqoo: false, dibuatOleh: x.oleh ?? "", notaId: x.notaId ?? null, notaNomor: x.notaNomor ?? null,
        };
      });
  }
  /** The owner's reads: the same refusal as the database's PERAN_TIDAK_BOLEH check. */
  private pemilikSaja(toko: string): void {
    if (this.anggota(toko) !== "pemilik") throw new GalatTransport("PERAN_TIDAK_BOLEH (aborted)", "permission-denied", 403);
  }
  async antrianCetak(toko: string): Promise<AntrianCetak[]> {
    this.jaringan();
    this.penjual(toko);
    return this.antrian.filter((a) => a.tokoId === toko && a.status === "menunggu").map((a) => ({
      id: a.id, jenisDokumen: a.jenisDokumen, salinan: a.salinan, cetakUlang: a.cetakUlang, perangkat: a.perangkat, dimintaPada: a.dimintaPada,
      nota: a.notaId ? this.salinNota(this.nota.find((n) => n.id === a.notaId)!) : null,
      kwitansi: a.pembayaranId ? this.kwitansi(a.pembayaranId) : null,
      sesiKasId: a.sesiKasId,
    }));
  }
  async persetujuanMenunggu(toko: string): Promise<Persetujuan[]> {
    this.jaringan();
    this.penjual(toko);
    const kini = this.sekarang().getTime();
    return this.menunggu(toko, kini, [...JENIS_PERSETUJUAN_KASIR, "nota_kertas"]);   // [rev 3.9] the counter's kinds, and the paper nota (8.1 (c))
  }
  /** PersetujuanMenungguPemilik (class pemilik): the kinds only the owner decides (the purchase kinds and penyesuaian_stok) */
  async persetujuanMenungguPemilik(toko: string): Promise<Persetujuan[]> {
    this.jaringan();
    if (this.anggota(toko) !== "pemilik") throw new GalatTransport("PERAN_TIDAK_BOLEH (aborted)", "permission-denied", 403);
    // [rev 3.49] 'biaya' decision 344, 'pindah_uang' decision 348; [rev 3.51] 'gaji' decision 379
    return this.menunggu(toko, this.sekarang().getTime(), [...JENIS_PERSETUJUAN_PEMBELIAN, "penyesuaian_stok", "biaya", "pindah_uang", "gaji"]);
  }
  private menunggu(toko: string, kini: number, jenis: readonly string[]): Persetujuan[] {
    return this.minta.filter((m) => m.tokoId === toko && !m.putusan && m.kedaluwarsa > kini && jenis.includes(m.jenisAksi))
      .sort((a, b) => b.dibuat.localeCompare(a.dibuat)).map((m) => ({
        id: m.id, jenisAksi: m.jenisAksi, notaId: m.notaId, notaNomor: this.nota.find((n) => n.id === m.notaId)?.nomor ?? null,
        nilaiBanding: m.nilaiBanding, nilaiSelisih: m.nilaiSelisih, alasan: m.alasan, rincian: structuredClone(m.rincian), dimintaOleh: m.dimintaOleh,
        dimintaOlehNama: this.pengguna.find((u) => u.uid === m.dimintaOleh)?.nama ?? null,
        kedaluwarsaPada: new Date(m.kedaluwarsa).toISOString(), dibuatPada: m.dibuat, rujukanId: m.rujukanId,
      }));
  }
  async namaAnggota(toko: string) {
    this.jaringan();
    if (this.anggota(toko) !== "pemilik") throw new GalatTransport("PERAN_TIDAK_BOLEH (aborted)", "permission-denied", 403);
    return this.pengguna.filter((u) => u.peran[toko] || u.mati?.[toko]).map((u) => ({ uid: u.uid, nama: u.nama }));   // switched-off members too, as the read
  }
  async anggotaToko(toko: string): Promise<AnggotaToko[]> {
    this.jaringan();
    if (this.anggota(toko) !== "pemilik") throw new GalatTransport("PERAN_TIDAK_BOLEH (aborted)", "permission-denied", 403);
    const urut = ["admin", "kasir", "kasir_senior", "konsultan", "pemilik"];   // the read orders by peran ASC
    return this.pengguna.flatMap((u): AnggotaToko[] => {
      const hidup = u.peran[toko];
      const mati = u.mati?.[toko];
      return hidup ? [{ uid: u.uid, nama: u.nama, peran: hidup, aktif: true, penggunaAktif: true }]
        : mati ? [{ uid: u.uid, nama: u.nama, peran: mati, aktif: false, penggunaAktif: true }] : [];
    }).sort((a, b) => urut.indexOf(a.peran) - urut.indexOf(b.peran));
  }
  /** [rev 3.24] ubah_keanggotaan (4.5; _aksi_ubah_keanggotaan): the role and the on/off switch of a user's membership in the
   *  envelope store. PENGGUNA_TIDAK_DIKENAL for an unknown uid; a new membership needs peran; PEMILIK_TERAKHIR when the
   *  change would leave the store without an active pemilik. */
  private ubahKeanggotaan(c: Ctx, m: M) {
    if (c.peran !== "pemilik") throw new Tolak("PERAN_TIDAK_BOLEH", { aksi: "ubah_keanggotaan", peran: c.peran });
    const uid = m.pengguna_uid;
    if (typeof uid !== "string" || uid === "") throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "pengguna_uid" });
    const u = this.pengguna.find((x) => x.uid === uid);
    if (!u) throw new Tolak("PENGGUNA_TIDAK_DIKENAL", { pengguna_uid: uid });
    const PERAN = ["pemilik", "kasir_senior", "kasir", "konsultan", "admin"];   // [rev 3.47] admin (decision 328)
    if (m.peran !== undefined && (typeof m.peran !== "string" || !PERAN.includes(m.peran))) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "peran" });
    if (m.aktif !== undefined && typeof m.aktif !== "boolean") throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "aktif" });
    const lamaPeran = u.peran[c.toko] ?? u.mati?.[c.toko];
    const lamaAktif = u.peran[c.toko] !== undefined;
    if (lamaPeran === undefined && m.peran === undefined) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "peran" });
    const peran = (m.peran ?? lamaPeran) as Peran;
    const aktif = (m.aktif ?? (lamaPeran === undefined ? true : lamaAktif)) as boolean;
    if (lamaAktif && lamaPeran === "pemilik" && !(peran === "pemilik" && aktif)
      && !this.pengguna.some((x) => x.uid !== uid && x.peran[c.toko] === "pemilik")) throw new Tolak("PEMILIK_TERAKHIR", { pengguna_uid: uid });
    u.mati = { ...(u.mati ?? {}) };
    if (aktif) { u.peran[c.toko] = peran; delete u.mati[c.toko]; }
    else { delete u.peran[c.toko]; u.mati[c.toko] = peran; }
    return { keanggotaan: { pengguna_uid: uid, toko_id: c.toko, peran, aktif } };
  }
  async penyetuju(toko: string) {
    this.jaringan();
    this.anggota(toko);
    return this.pengguna.filter((u) => u.peran[toko] === "kasir_senior" || u.peran[toko] === "pemilik")
      .map((u) => ({ uid: u.uid, nama: u.nama, peran: u.peran[toko]! }));
  }
  async daftarGalat(toko: string, dari: string, sampai: string) {
    this.jaringan();
    if (this.anggota(toko) !== "pemilik") throw new GalatTransport("PERAN_TIDAK_BOLEH (aborted)", "permission-denied", 403);
    return this.galat.filter((g) => g.tokoId === toko && g.waktu >= dari && g.waktu < sampai).sort((a, b) => b.waktu.localeCompare(a.waktu))
      .map(({ tokoId: _t, ...g }) => g);
  }
  async logAudit(toko: string, dari: string, sampai: string, tabel: string[], batas: number, lewati: number) {
    this.jaringan();
    if (this.anggota(toko) !== "pemilik") throw new GalatTransport("PERAN_TIDAK_BOLEH (aborted)", "permission-denied", 403);
    return this.audit.filter((a) => (a.tokoLihat === toko || a.tokoLihat === null) && a.waktu >= dari && a.waktu < sampai && tabel.includes(a.tabel))
      .sort((a, b) => b.waktu.localeCompare(a.waktu) || b.id.localeCompare(a.id)).slice(lewati, lewati + batas).map((a) => {
        const b = structuredClone(a);
        // as VLogAudit [rev 3.29]: a customer's identity number is shown as its last 4 characters; a change that keeps them is marked
        if (b.tabel !== "pelanggan") return b;
        const no = (v: unknown): string | null => {
          const n = v && typeof v === "object" && !Array.isArray(v) ? (v as M).nomor_identitas : null;
          return typeof n === "string" ? n : null;
        };
        const lama = no(b.sebelum), baru = no(b.sesudah);
        if (lama !== null) (b.sebelum as M).nomor_identitas = "…" + lama.slice(-4);
        if (baru !== null) (b.sesudah as M).nomor_identitas = "…" + baru.slice(-4) + (lama !== null && lama !== baru && lama.slice(-4) === baru.slice(-4) ? " (diubah)" : "");
        return b;
      });
  }
  /**
   * FAKE ONLY (tests and `npm run web:dev`): add a log_audit row. The real log is written by the database inside each
   * action; the fake writes rows only for a few actions (aksiSekali) and for what a test or contohAudit puts here.
   */
  catatAudit(b: Omit<BarisAudit, "id" | "jalur" | "tokoId" | "tokoLihat"> & { tokoId?: string | null; jalur?: string | null }): void {
    const baris = { id: this.idBaru("a"), jalur: "A", tokoId: null, ...b };
    // as VLogAudit (schema.gql): the row's store, else a uuid-shaped toko_id in sesudah, else in sebelum
    const dariJson = (v: unknown): string | null => {
      const t = v && typeof v === "object" && !Array.isArray(v) ? (v as M).toko_id : undefined;
      return typeof t === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t) ? t.toLowerCase() : null;
    };
    this.audit.push({ ...baris, tokoLihat: baris.tokoId ?? dariJson(baris.sesudah) ?? dariJson(baris.sebelum) });
  }
  private contohAudit(): void {
    const w = (menit: number) => new Date(this.sekarang().getTime() - menit * 60_000).toISOString();
    const pemilik = "uid-pemilik-1";
    const barang = { id: "b-contoh", kode: "LEM-0001", nama: "Lem Kuning", aktif: true, stok_minimum: "5", dibuat_pada: w(9000), diubah_pada: w(9000), diubah_oleh: pemilik };
    this.catatAudit({ waktu: w(60), uid: pemilik, aksi: "simpan_barang", tabel: "barang", rekamanId: "b-contoh", tokoId: CV, sebelum: barang, sesudah: { ...barang, nama: "Lem Kuning Super", stok_minimum: "8", diubah_pada: w(60) } });
    this.catatAudit({ waktu: w(45), uid: pemilik, aksi: "ubah_harga", tabel: "harga", rekamanId: "permintaan-contoh", tokoId: CV, sebelum: null, sesudah: { barang: "LEM-0001", tingkat: "eceran", harga: 35000 } });
    const pel = { id: "p-contoh", kode: "PLG-0002", nama: "Pak Contoh", alamat: "Jl. Contoh 1", telepon: "0800000000", terima_komisi: false };
    this.catatAudit({ waktu: w(30), uid: pemilik, aksi: "simpan_pelanggan", tabel: "pelanggan", rekamanId: "p-contoh", sebelum: pel, sesudah: { ...pel, alamat: "Jl. Contoh 2", terima_komisi: true } });
  }
  /** FAKE ONLY: a short log row for the few actions the fake records (nota, cash, cash session). */
  private catatAuditAksi(aksi: string, c: Ctx, data: unknown): void {
    const d = (data ?? {}) as M;
    const o = (k: string) => (typeof d[k] === "object" && d[k] !== null ? (d[k] as M) : null);
    const baris = (tabel: string, rekaman: unknown, sesudah: M) => this.catatAudit({ waktu: c.waktu, uid: c.uid, aksi, tabel, rekamanId: String(rekaman ?? c.kunci), tokoId: c.toko, sebelum: null, sesudah });
    switch (aksi) {
      case "simpan_nota": case "simpan_nota_kertas": {
        const n = o("nota");
        if (n) baris("nota", n.id, { nomor: n.nomor, tanggal: n.tanggal, total: n.total });
        return;
      }
      case "catat_kas_masuk": case "catat_kas_keluar": case "setor_bank":
        baris("mutasi_uang", c.kunci, { jenis: aksi === "catat_kas_masuk" ? "kas_masuk_lain" : aksi === "catat_kas_keluar" ? "kas_keluar" : "setor_bank", jumlah: ([d.mutasi_uang].flat()[0] as M | undefined)?.jumlah ?? null });
        return;
      case "catat_uang_pemilik": {
        const u = o("mutasi_uang");
        if (u) baris("mutasi_uang", u.id, { jenis: u.jenis, tempat: u.tempat, jumlah: u.jumlah, pinjaman_id: u.pinjaman_id, jenis_pajak: u.jenis_pajak, masa: u.masa });
        return;
      }
      case "simpan_aset_tetap": case "lepas_aset_tetap": {
        const a = o("aset_tetap");
        const u = o("mutasi_uang");
        if (a) baris("aset_tetap", a.id, { ...a });
        if (u) baris("mutasi_uang", u.id, { jenis: u.jenis, tempat: u.tempat, jumlah: u.jumlah, aset_tetap_id: u.aset_tetap_id });
        return;
      }
      case "simpan_pinjaman": {
        const p = o("pinjaman");
        if (p) baris("pinjaman", p.id, { ...p });
        return;
      }
      case "simpan_saldo_awal_neraca": {
        const x = o("saldo_awal_neraca");
        if (x) baris("saldo_awal_neraca", x.id, { ...x });
        return;
      }
      case "buka_sesi_kas": case "tutup_sesi_kas": {
        const s = o("sesi_kas");
        const oto = o("sesi_ditutup_otomatis");
        const lama = oto ? this.sesi.find((x) => x.id === oto.id) : undefined;
        // [rev 3.38] the automatic close has an audit row of its own (sebelum.ditutup_pada null, sesudah.tutup_otomatis true)
        if (lama) this.catatAudit({ waktu: c.waktu, uid: c.uid, aksi, tabel: "sesi_kas", rekamanId: lama.id, tokoId: c.toko, sebelum: { ditutup_pada: null },
          sesudah: { tutup_otomatis: true, tanggal: lama.tanggal, uang_seharusnya: lama.uangSeharusnya, uang_dihitung: null, selisih: null } });
        if (s) baris("sesi_kas", s.id, { ...s });
        return;
      }
    }
  }
  async notaDitahan(toko: string) {
    this.jaringan();
    this.penjual(toko);
    return this.ditahan.filter((d) => d.tokoId === toko && d.status === "ditahan").map(({ tokoId: _t, ...d }) => structuredClone(d));
  }
  async jawabanAksi(toko: string, kunci: string) {
    this.jaringan();
    const s = this.slip.get(`${toko}|${kunci}`);
    return s && s.uid === this.uid ? [{ id: kunci, hasil: s.jawaban.ok ? "ok" : "ditolak", kode: s.jawaban.kode, jawaban: s.jawaban, dibuatPada: s.dibuat }] : [];
  }

  // ---- the owner's stock counts (4.9, 8.2 class pemilik) ----
  async daftarOpname(toko: string, batas: number, lewati: number): Promise<OpnameRingkas[]> {
    this.bacaKelas(toko, "pemilik");
    return this.opname.daftarOpname(toko).slice(lewati, lewati + batas);
  }
  async tinjauOpname(toko: string, opname: string): Promise<BarisTinjau[]> {
    this.bacaKelas(toko, "pemilik");
    return this.opname.tinjauOpname(toko, opname);
  }
  async tautanOpname(toko: string, opname: string): Promise<TautanOpnameBaris[]> {
    this.bacaKelas(toko, "pemilik");
    return this.opname.tautanOpname(toko, opname);
  }
  async hitungPc(toko: string): Promise<DataHitungPc> {
    this.jaringan();
    this.penjual(toko);
    return this.opname.hitungPc(toko);
  }
  async riwayatStokOpname(toko: string, opname: string): Promise<BarisRiwayatStok[]> {
    this.bacaKelas(toko, "pemilik");
    return this.opname.riwayatStokOpname(toko, opname);
  }
  /** The signed-in link maker (7.6): the function's answer, with the link (and its code) only on the first ok. */
  async buatTautanHitung(m: MasukanBuatTautan): Promise<HasilBuatTautan> {
    this.jaringan();
    const p = this.saya();
    this.anggota(m.toko);
    this.log.push({ aksi: "buat_tautan_hitung", kunci: m.kunci, muatan: structuredClone(m) as unknown as M });
    const peran = p.peran[m.toko]!;
    const h = this.opname.buat({ uid: p.uid, nama: p.nama, peran, toko: m.toko, kunci: m.kunci, waktu: this.waktu(), tanggal: this.tanggal() }, m);
    if (!h.jawaban.ok && h.jawaban.kode !== "KUNCI_SUDAH_DIPAKAI") {
      this.galat.push({ id: this.idBaru("e"), tokoId: m.toko, waktu: this.waktu(), uid: p.uid, aksi: "buat_tautan_hitung", jenis: "penolakan", kode: h.jawaban.kode,
        pesan: h.jawaban.pesan, rincian: h.jawaban.rincian, kunci: m.kunci });
    }
    return h;
  }
  /** test helper: the store has no stock yet, as before an opening count (4.9 step 4: 'awal' only on a store with no stock movement) */
  kosongkanStok(toko: string): void {
    for (const b of this.barang) if (b.tokoId === toko) b.stokMilli = 0n;
    this.mutasiStok.splice(0, this.mutasiStok.length, ...this.mutasiStok.filter((m) => m.tokoId !== toko));
  }

  // ---- Supplier and Pembelian reads (8.2 class pembelian) ----
  /** the `pembeli` check: pemilik, or kasir_senior while toko.pembelian_oleh_senior is on, or [rev 3.47] admin while toko.admin_penuh is on */
  private pembeli(toko: string): void {
    const p = this.anggota(toko);
    const t = this.tokoDari(toko);
    if (p === "pemilik" || (p === "kasir_senior" && t.pembelianOlehSenior) || (p === "admin" && t.adminPenuh)) return;
    throw new GalatTransport("PERAN_TIDAK_BOLEH (aborted)", "permission-denied", 403);
  }
  async daftarSupplier(toko: string, cari: string, batas: number, lewati: number) {
    this.jaringan();
    this.pembeli(toko);
    return this.beli.daftarSupplier(toko, cari, batas, lewati);
  }
  /** [rev 3.53] PajakKasir (class jual): the tax rows as the till needs them, ordered as PengaturanPajakToko; every selling role reads it. */
  async pajakKasir(toko: string): Promise<PajakKasirBaris[]> {
    this.jaringan();
    this.penjual(toko);
    return this.beli.pengaturanPajak(toko).map((p) => ({
      berlakuMulai: p.berlakuMulai, dibuatPada: p.dibuatPada, pkp: p.pkp, aturanPembulatan: p.aturanPembulatan, tarifPpnBp: p.tarifPpnBp,
      dppPembilang: p.dppPembilang, dppPenyebut: p.dppPenyebut, komisiSelisihPenuh: p.komisiSelisihPenuh === true,
      komisiDasarPersen: p.komisiDasarPersen, komisiTarifBp: p.komisiTarifBp,
    }));
  }
  async pengaturanPajak(toko: string) {
    this.jaringan();
    this.pembeli(toko);
    return this.beli.pengaturanPajak(toko);
  }
  /** [rev 3.23] PengaturanToko (class pemilik): the store's settings row. */
  async pengaturanToko(toko: string): Promise<PengaturanTokoBaris | null> {
    this.bacaKelas(toko, "pemilik");
    const t = this.tokoDari(toko);
    const l = this.tokoLain[toko]!;
    return {
      id: t.id, kode: t.kode, nama: t.nama, namaNota: t.namaNota, npwp: l.npwp, alamat: l.alamat, telepon: l.telepon, rekeningBank: l.rekeningBank,
      awalanNota: l.awalanNota, mulaiJual: t.mulaiJual, modalAwalDefault: l.modalAwalDefault, batasPersetujuanSenior: l.batasPersetujuanSenior,
      batasKasKeluarBebas: l.batasKasKeluarBebas, batasDiskonBebas: t.batasDiskonBebas, batasDiskonBebasPersen: t.batasDiskonBebasPersen,
      batasOngkirBebas: t.batasOngkirBebas, ongkirCepat: t.ongkirCepat, stokMinus: t.stokMinus, kunciLayarMenit: t.kunciLayarMenit,
      bayarCampurBoleh: t.bayarCampurBoleh, transferAktif: t.transferAktif, tempoAktif: t.tempoAktif, laporanPemilikSaja: t.laporanPemilikSaja,
      pembelianOlehSenior: t.pembelianOlehSenior, adminPenuh: t.adminPenuh, diubahPada: l.diubahPada,
    };
  }
  async daftarPembelian(toko: string, dari: string, sampai: string, batas: number, lewati: number) {
    this.jaringan();
    this.pembeli(toko);
    return this.beli.daftarPembelian(toko, dari, sampai, batas, lewati, this.tanggal());
  }
  async pembelianById(toko: string, idB: string) {
    this.jaringan();
    this.pembeli(toko);
    return this.beli.pembelianById(toko, idB);
  }
  async pembelianByNomor(toko: string, supplier: string, nomorKunci: string) {
    this.jaringan();
    this.pembeli(toko);
    return this.beli.pembelianByNomor(toko, supplier, nomorKunci);
  }
  async kasPembelianTunai(toko: string, dari: string) {
    this.jaringan();
    this.pembeli(toko);
    return this.beli.kasPembelianTunai(toko, dari);
  }
  async tagihanSupplier(toko: string, supplier: string) {
    this.jaringan();
    this.pembeli(toko);
    return this.beli.tagihanSupplier(toko, supplier, this.tanggal());
  }
  async tagihanSupplierSemua(toko: string, supplier: string) {
    this.jaringan();
    this.pembeli(toko);
    return this.beli.tagihanSupplierSemua(toko, supplier, this.tanggal());
  }
  async saldoSupplier(toko: string) {
    this.jaringan();
    this.pembeli(toko);
    return this.beli.saldoSupplier(toko, this.tanggal());
  }
  async daftarPembayaranSupplier(toko: string, dari: string) {
    this.jaringan();
    this.pembeli(toko);
    return this.beli.daftarPembayaranSupplier(toko, dari);
  }
  // [rev 3.50] (decision 356) the purchase orders (class pembelian, the `pembeli` check word for word)
  async daftarPo(toko: string, f: FilterPo, batas: number, lewati: number) {
    this.jaringan();
    this.pembeli(toko);
    return this.po.daftarPo(toko, f).slice(lewati, lewati + batas);
  }
  async detailPo(toko: string, idPo: string) {
    this.jaringan();
    this.pembeli(toko);
    return this.po.detailPo(toko, idPo);
  }
  async poMenunggu(toko: string) {
    this.jaringan();
    this.pembeli(toko);
    return this.po.poMenunggu(toko);
  }
  // [rev 3.51] (decision 376) the payroll (class penggajian)
  async daftarKaryawan(toko: string): Promise<Karyawan[]> {
    this.bacaKelas(toko, "penggajian");
    return this.gaji.daftarKaryawan(toko);
  }
  async slipGajiPeriode(toko: string, periode: string): Promise<SlipGaji[]> {
    this.bacaKelas(toko, "penggajian");
    return this.gaji.slipGajiPeriode(toko, periode);
  }
  async detailSlipGaji(toko: string, id: string): Promise<SlipGaji | null> {
    this.bacaKelas(toko, "penggajian");
    return this.gaji.detailSlipGaji(toko, id);
  }
  /**
   * simpan_toko: pemilik only; a key present is read and checked as the database does (0420 _aksi_simpan_toko with the readers of 0010_dasar.sql:
   * the texts, the money, the percentage, the minutes, stok_minus, the five switches, and the printed texts and salinan_cetak [rev 3.13, 3.18]),
   * an absent key keeps the stored value, and a refused payload changes nothing. [Builder decision] awalan_nota, mulai_jual, merek and the
   * other keys no screen sends are not applied here (awalan_nota and mulai_jual have the database's own nota rules, which this fake has no use for).
   */
  private simpanToko(c: Ctx, m: M) {
    if (c.peran !== "pemilik") throw new Tolak("PERAN_TIDAK_BOLEH", { aksi: "simpan_toko", peran: c.peran });
    const baca = (k: string, maks: number, baris: number): string | null => {
      const v = m[k];
      if (v !== null && typeof v !== "string") throw new Tolak("MUATAN_TIDAK_VALID", { kolom: k });
      if (!teksCetakSah(v, maks, baris)) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: k });
      return v === null ? null : rapikanTeksCetak(v);
    };
    const t = this.tokoDari(c.toko);
    const merek = "merek_cetak" in m ? baca("merek_cetak", MEREK_CETAK_MAKS, 1) : t.merekCetak;
    const pesan = "pesan_nota" in m ? baca("pesan_nota", PESAN_NOTA_MAKS, PESAN_NOTA_BARIS) : t.pesanNota;
    if ("salinan_cetak" in m && !(Number.isInteger(m.salinan_cetak) && (m.salinan_cetak as number) >= 1 && (m.salinan_cetak as number) <= 5)) {
      throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "salinan_cetak" });
    }
    const bagian = bacaBagianToko(m, t);
    const lama = this.tokoLain[c.toko]!;
    const lain = bacaTokoLain(m, lama, c.waktu);
    const sebelum = JSON.stringify([t, { ...lama, diubahPada: "" }]);
    Object.assign(t, bagian);
    t.merekCetak = merek;
    t.pesanNota = pesan;
    if ("salinan_cetak" in m) t.salinanCetak = m.salinan_cetak as number;
    // the database writes (and stamps diubah_pada) only when the row differs
    this.tokoLain[c.toko] = JSON.stringify([t, { ...lain, diubahPada: "" }]) === sebelum ? lama : lain;
    return { toko: { id: t.id, kode: t.kode, nama: t.nama, nama_nota: t.namaNota, merek_cetak: t.merekCetak, pesan_nota: t.pesanNota } };
  }

  /** test helper: the owner switches toko.bayar_campur_boleh (simpan_toko; decision 287) */
  aturBayarCampur(toko: string, nyala: boolean): void {
    this.tokoDari(toko).bayarCampurBoleh = nyala;
  }

  /** test helper: the owner switches toko.pembelian_oleh_senior (simpan_toko) */
  aturPembelianOlehSenior(toko: string, nyala: boolean): void {
    this.tokoDari(toko).pembelianOlehSenior = nyala;
  }

  /** test helper: the owner switches toko.admin_penuh (simpan_toko; decision 329) */
  aturAdminPenuh(toko: string, nyala: boolean): void {
    this.tokoDari(toko).adminPenuh = nyala;
  }

  /** minta_persetujuan for the seven purchase kinds (_minta_persetujuan_pembelian, decision 201); [rev 3.49] and 'biaya' (decision 344): asked by the
   *  owner, or by the admin where admin_penuh; never a kasir's or a senior's; [rev 3.49] and 'pindah_uang' (decision 348): the same shape,
   *  asked by a kasir, a kasir_senior or the owner. */
  private mintaPembelian(c: Ctx, m: M) {
    const jenis = String(m.jenis_aksi);
    const sendiri = ["pembelian", "pembagian_ongkir", "bayar_supplier", "biaya", "pindah_uang"].includes(jenis);
    if (jenis === "biaya") {
      if (c.peran !== "pemilik" && c.peran !== "admin") throw new Tolak("PERAN_TIDAK_BOLEH", { jenis_aksi: jenis, peran: c.peran, toko_id: c.toko });
      this.beli.senior(c);
    } else if (jenis === "gaji") {
      // [rev 3.51] (decision 379) the owner or ANY admin of the store (no admin_penuh check)
      if (c.peran !== "pemilik" && c.peran !== "admin") throw new Tolak("PERAN_TIDAK_BOLEH", { jenis_aksi: jenis, peran: c.peran, toko_id: c.toko });
    } else if (jenis === "pindah_uang") {
      if (c.peran !== "kasir" && c.peran !== "kasir_senior" && c.peran !== "pemilik") throw new Tolak("PERAN_TIDAK_BOLEH", { jenis_aksi: jenis, peran: c.peran, toko_id: c.toko });
    } else if (sendiri) {
      if (c.peran === "kasir") throw new Tolak("PERAN_TIDAK_BOLEH", { jenis_aksi: jenis, peran: c.peran, toko_id: c.toko });
      this.beli.senior(c);
    } else if (c.peran !== "pemilik") throw new Tolak("PERAN_TIDAK_BOLEH", { jenis_aksi: jenis, peran: c.peran, toko_id: c.toko });
    if (m.nota_id != null) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "nota_id" });
    if (!String(m.alasan ?? "").trim()) throw new Tolak("ALASAN_WAJIB", { kolom: "alasan" });
    if (!m.rincian || typeof m.rincian !== "object" || Array.isArray(m.rincian)) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "rincian" });
    let r = structuredClone(m.rincian as M);
    const rujukan = typeof m.rujukan_id === "string" ? m.rujukan_id.toLowerCase() : null;
    let nilai: number;
    if (jenis === "gaji") {
      // [rev 3.51] (decision 379) rincian = the bayar_gaji payload; nilai_banding = the sum of the slips' totals, checked now as at the payment
      if (rujukan) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "rujukan_id" });
      const g = this.gaji.rincianMinta(c, r);
      r = g.rincian;
      nilai = g.nilai;
    } else if (sendiri) {
      if (rujukan) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "rujukan_id" });
      const k = jenis === "pembelian" ? "total_tampil" : "jumlah";
      if (typeof r[k] !== "number" || (r[k] as number) < 1) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: `rincian.${k}` });
      nilai = r[k] as number;
      const { versi: _v, persetujuan_id: _p, ...tanpa } = r;
      r = tanpa;
    } else {
      if (!rujukan) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "rujukan_id" });
      nilai = this.beli.nilaiRujukan(c.toko, jenis, rujukan, r);
    }
    const x: MintaPalsu = {
      id: this.idBaru("9"), tokoId: c.toko, jenisAksi: jenis, notaId: null, nilaiBanding: nilai, nilaiSelisih: null, rujukanId: rujukan,
      alasan: String(m.alasan).trim(), rincian: r, dimintaOleh: c.uid, kedaluwarsa: this.sekarang().getTime() + 30 * 60_000, dibuat: c.waktu,
      putusan: null, dipakai: false,
    };
    this.minta.push(x);
    return { permintaan_persetujuan: { id: x.id, jenis_aksi: jenis, kedaluwarsa_pada: new Date(x.kedaluwarsa).toISOString(), nilai_banding: nilai, nilai_selisih: null, rujukan_id: rujukan } };
  }

  /** minta_persetujuan for penyesuaian_stok (decision 229): no nota, value 0, the owner alone decides it. */
  private mintaStok(c: Ctx, m: M) {
    if (m.nota_id != null) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "nota_id" });
    if (!String(m.alasan ?? "").trim()) throw new Tolak("ALASAN_WAJIB", { kolom: "alasan" });
    const mentah = m.rincian ?? {};
    if (typeof mentah !== "object" || Array.isArray(mentah)) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "rincian" });
    const x: MintaPalsu = {
      id: this.idBaru("9"), tokoId: c.toko, jenisAksi: "penyesuaian_stok", notaId: null, nilaiBanding: 0, nilaiSelisih: null, rujukanId: null,
      alasan: String(m.alasan).trim(), rincian: rincianPenyesuaian(mentah as M), dimintaOleh: c.uid, kedaluwarsa: this.sekarang().getTime() + 30 * 60_000,
      dibuat: c.waktu, putusan: null, dipakai: false,
    };
    this.minta.push(x);
    return { permintaan_persetujuan: { id: x.id, jenis_aksi: x.jenisAksi, kedaluwarsa_pada: new Date(x.kedaluwarsa).toISOString(), nilai_banding: 0, nilai_selisih: null } };
  }

  // ---- writes: the envelope ----
  async aksiSekali(aksi: string, toko: string, kunci: string, muatan: M): Promise<Jawaban> {
    this.jaringan();
    const p = this.saya();
    this.log.push({ aksi, kunci, muatan: structuredClone(muatan) });
    const lama = this.kunciTetap.get(kunci);
    const amplop = (ok: boolean, kode: string, data: unknown, rincian: M | null, peringatan: Jawaban["peringatan"], ref: string | null): Jawaban => ({
      ok, kode, pesan: PESAN_KODE[kode] ?? kode, aksi, kunci, ulangan: false, ref_galat: ref, data: data as never, rincian, peringatan,
    });
    // As the database (10.2 idempotensi): only an ok answer binds the key, and it binds it for every
    // store. The same action, store, caller and payload is a replay; anything else is KUNCI_SUDAH_DIPAKAI.
    if (lama) {
      if (lama.aksi === aksi && lama.tokoId === toko && lama.uid === p.uid && lama.muatan === JSON.stringify(muatan)) {
        return { ...structuredClone(lama.jawaban), ulangan: true };
      }
      return amplop(false, "KUNCI_SUDAH_DIPAKAI", null, null, [], null);
    }
    let j: Jawaban;
    try {
      const peran = p.peran[toko];
      if (!this.toko.some((t) => t.id === toko)) throw new Tolak("TOKO_TIDAK_DIKENAL");
      if (!peran) throw new Tolak("BUKAN_ANGGOTA");
      if (peran === "konsultan") throw new Tolak("PERAN_TIDAK_BOLEH");
      // [rev 3.47] (decision 328) the admin runs only the actions that list it (0200's matrix): no till action
      if (peran === "admin" && !((PERAN_AKSI as Record<string, readonly string[]>)[aksi] ?? []).includes("admin")) throw new Tolak("PERAN_TIDAK_BOLEH", { peran, aksi });
      if (muatan.versi !== 1) throw new Tolak("VERSI_MUATAN_TIDAK_DIDUKUNG");
      const ctx = { uid: p.uid, nama: p.nama, peran, toko, kunci, waktu: this.waktu(), tanggal: this.tanggal() };
      // As the database: a refused action writes nothing (its subtransaction is rolled back, 4.2)
      const pulihkan = this.cadangkan();
      try {
        const { data, peringatan } = this.badan(aksi, ctx, muatan);
        this.catatAuditAksi(aksi, ctx, data);
        j = amplop(true, "OK", data, null, peringatan, null);
      } catch (e) {
        pulihkan();
        throw e;
      }
    } catch (e) {
      if (!(e instanceof Tolak)) throw e;
      const ref = this.idBaru("e");
      this.galat.push({
        id: ref, tokoId: toko, waktu: this.waktu(), uid: p.uid, aksi, jenis: "penolakan", kode: e.kode, pesan: PESAN_KODE[e.kode] ?? e.kode,
        rincian: e.rincian, kunci,
      });
      j = amplop(false, e.kode, null, e.rincian, [], ref);
    }
    this.slip.set(`${toko}|${kunci}`, { jawaban: structuredClone(j), uid: p.uid, dibuat: this.waktu(), tokoId: toko });
    if (j.ok) this.kunciTetap.set(kunci, { aksi, tokoId: toko, uid: p.uid, muatan: JSON.stringify(muatan), jawaban: structuredClone(j) });
    return j;
  }

  /** A copy of the mutable state; the function puts it back (a refused action leaves no trace). */
  private cadangkan(): () => void {
    const daftar = [this.barang, this.pelanggan, this.proyek, this.nota, this.sesi, this.mutasi, this.mutasiStok, this.pelunasan, this.antrian, this.minta, this.ditahan, ...this.beli.daftar(), ...this.opname.daftar(), ...this.stok.daftar(), ...this.master.daftar(), ...this.keuangan.daftar(), ...this.kantor.daftar(), ...this.po.daftar(), ...this.gaji.daftar(), ...this.komisi.daftar()] as unknown[][];
    const salinan = daftar.map((d) => structuredClone(d));
    const hitung = new Map(this.penghitung);
    return () => {
      daftar.forEach((d, i) => d.splice(0, d.length, ...salinan[i]!));
      this.penghitung.clear();
      for (const [k, v] of hitung) this.penghitung.set(k, v);
    };
  }

  private badan(aksi: string, c: Ctx, m: M): { data: unknown; peringatan: Jawaban["peringatan"] } {
    const peringatan: Jawaban["peringatan"] = [];
    const per = (kode: string, rincian: unknown = null) => peringatan.push({ kode, pesan: PESAN_KODE[kode] ?? kode, rincian });
    const beli = this.beli.jalankan(aksi, c, m, per);
    if (beli !== null) return { data: beli, peringatan };
    const opn = this.opname.jalankan(aksi, c, m, per);
    if (opn !== null) return { data: opn, peringatan };
    const stk = this.stok.jalankan(aksi, c, m, per);
    if (stk !== null) return { data: stk, peringatan };
    const mst = this.master.jalankan(aksi, c, m, per);
    if (mst !== null) return { data: mst, peringatan };
    const keu = this.keuangan.jalankan(aksi, c, m);
    if (keu !== null) return { data: keu, peringatan };
    const ktr = this.kantor.jalankan(aksi, c, m);
    if (ktr !== null) return { data: ktr, peringatan };
    const po = this.po.jalankan(aksi, c, m, per);
    if (po !== null) return { data: po, peringatan };
    const gj = this.gaji.jalankan(aksi, c, m);
    if (gj !== null) return { data: gj, peringatan };
    // [rev 3.56] masihBerutang: an open tempo balance in ANY store, as _aksi_simpan_pelanggan asks (PELANGGAN_MASIH_BERUTANG)
    const plg = jalankanPelanggan({ pelanggan: this.pelanggan, idBaru: (awal) => this.idBaru(awal), toko: this.toko, peranDi: (t) => this.saya().peran[t],
      dibayarKomisi: (id) => this.komisi.pernahDibayar(id), masihBerutang: (id) => this.toko.some((t) => this.saldoTempo(t.id, id).saldo > 0) }, aksi, c, m);
    if (plg !== null) return { data: plg, peringatan };
    const kms = this.komisi.jalankan(aksi, c, m);
    if (kms !== null) return { data: kms, peringatan };
    const pry = jalankanProyek({ proyek: this.proyek, pelanggan: this.pelanggan, idBaru: (awal) => this.idBaru(awal) }, aksi, c, m);
    if (pry !== null) return { data: pry, peringatan };
    switch (aksi) {
      case "simpan_nota": {
        const hasil = this.simpanNota(c, m, per);
        this.cekKembaranJual([hasil.nota], null);
        return { data: hasil, peringatan };
      }
      case "simpan_nota_kertas":
        return { data: this.simpanNotaKertas(c, m, per), peringatan };
      case "simpan_keranjang": {
        const hasil = this.simpanKeranjang(c, m, per);
        this.cekKembaranJual(hasil.nota, null);
        return { data: hasil, peringatan };
      }
      case "buka_sesi_kas": {
        // [rev 3.38] an open session of an earlier day is closed by this opening, not counted; one of today still refuses
        const lama = this.sesiTerbuka(c.toko);
        if (lama && lama.tanggal >= c.tanggal) throw new Tolak("SESI_SUDAH_DIBUKA");
        if (lama) {
          lama.uangSeharusnya = this.vSesi(lama).uangSeharusnya;
          lama.uangDihitung = null;
          lama.selisih = null;
          lama.ditutupPada = c.waktu;
          lama.ditutupOleh = c.nama;
          lama.catatanTutup = null;
          lama.tutupOtomatis = true;
        }
        const s: SesiPalsu = {
          id: this.idBaru("d"), tokoId: c.toko, tanggal: c.tanggal, dibukaOleh: c.nama, dibukaPada: c.waktu, modalAwal: Number(m.modal_awal),
          ditutupPada: null, ditutupOleh: null, uangDihitung: null, selisih: null, uangSeharusnya: null, catatanTutup: null,
        };
        this.sesi.push(s);
        const bawaan = this.tokoLain[c.toko]!.modalAwalDefault;
        if (s.modalAwal !== bawaan) per("MODAL_BERBEDA", { bawaan });   // step 6 of the routine
        return { data: { sesi_kas: { id: s.id, tanggal: s.tanggal, modal_awal: s.modalAwal }, ...(lama ? { sesi_ditutup_otomatis: { id: lama.id, tanggal: lama.tanggal } } : {}) }, peringatan };
      }
      case "tutup_sesi_kas": {
        const s = this.sesi.find((x) => x.id === m.sesi_kas_id && x.tokoId === c.toko);
        if (!s) throw new Tolak("SESI_TIDAK_DITEMUKAN");
        if (s.ditutupPada) throw new Tolak("SESI_SUDAH_DITUTUP");
        const v = this.vSesi(s);
        s.uangSeharusnya = v.uangSeharusnya;
        s.uangDihitung = Number(m.uang_dihitung);
        s.selisih = s.uangDihitung - v.uangSeharusnya;
        s.ditutupPada = c.waktu;
        s.ditutupOleh = c.nama;
        s.catatanTutup = typeof m.catatan === "string" && m.catatan.trim() ? m.catatan.trim() : null;
        // as _ringkasan_sesi: the notas dated that day that had not ended by the end of it ([rev 3.56] one ended on a later day still counts)
        const notaHari = this.nota.filter((n) => n.toko_id === c.toko && n.tanggal === s.tanggal && (n.status === "aktif" || (n.berakhirTanggal ?? "") > s.tanggal));
        // [rev 3.56] the notas of an earlier day replaced or cancelled on the session's day
        const hariLaluDiakhiri = this.nota.filter((n) => n.toko_id === c.toko && n.tanggal < s.tanggal && n.status !== "aktif" && n.berakhirTanggal === s.tanggal);
        const perJenis: Record<string, number> = {};
        for (const x of this.mutasi.filter((x) => x.sesiId === s.id)) perJenis[x.jenis] = (perJenis[x.jenis] ?? 0) + x.jumlah;
        const ac = m.minta_cetak ? this.antre(c, "ringkasan_kas", { sesiKasId: s.id }, m) : null;
        return {
          data: {
            // [rev 3.56] (k7C-1) the float too, as the database's answer (the whole session row) carries it: the slip prints it
            sesi_kas: { id: s.id, modal_awal: s.modalAwal, uang_seharusnya: s.uangSeharusnya, uang_dihitung: s.uangDihitung, selisih: s.selisih },
            ringkasan: {
              per_jenis: perJenis, jumlah_nota: notaHari.length, total_penjualan: notaHari.reduce((a, n) => a + n.total, 0),
              nota_hari_lalu_diakhiri: hariLaluDiakhiri.reduce((a, n) => a + n.total, 0),
              diskon: notaHari.filter((n) => n.diskon > 0).map((n) => ({ nomor: n.nomor, jumlah: n.diskon, persetujuan_id: null })),
              ongkir_disetujui: [], persetujuan: [], kas_keluar: [], koreksi_batal: [],
              tempo_hari_ini: notaHari.filter((n) => n.pembayaran.some((p) => p.metode === "tempo"))
                .map((n) => ({ nomor: n.nomor, pembeli_nama: n.pembeli.nama, jumlah: n.total, jatuh_tempo: n.jatuh_tempo })),
              retur_toqoo: [],
              // [rev 3.49] (decision 340) the drawer's transfers with the office cash (jumlah signed as on the drawer)
              pindah: this.mutasi.filter((x) => x.sesiId === s.id && x.jenis === "pindah").map((x) => {
                const h = this.kantor.pindah.find((p) => p.id === x.pindahUangId);
                return { jumlah: x.jumlah, dari: h?.dari ?? (x.jumlah < 0 ? "laci" : "kas"), ke: h?.ke ?? (x.jumlah < 0 ? "kas" : "laci"), catatan: x.catatan, dibuat_oleh: c.uid };
              }),
            },
            antrian_cetak_id: ac,
          },
          peringatan,
        };
      }
      case "catat_kas_masuk":
      case "catat_kas_keluar":
      case "setor_bank": {
        // [rev 3.45] (decision 325) the readers of the new fields come first, as the routines read them: tempat and sumber (kas masuk), utang_lama (kas keluar)
        let tempat: "laci" | "rekening" = "laci";
        let sumber: string | undefined;
        let utangLama = false;
        let supplierLama = false;
        if (aksi === "catat_kas_masuk" || aksi === "catat_kas_keluar") {
          if (aksi === "catat_kas_keluar" && typeof m.jenis === "string" && ["bayar_supplier", "setor_bank", "penjualan", "pelunasan_tempo", "pelunasan_piutang_awal", "kas_masuk_lain",
            "deposit", "setoran_modal", "terima_pinjaman", "bayar_pinjaman", "beli_aset", "jual_aset", "setor_pajak", "pindah"].includes(m.jenis)) throw new Tolak("JENIS_KAS_TIDAK_BOLEH", { jenis: m.jenis });
          // [rev 3.53] (decision 393) a commission is paid only by bayar_komisi (it names the recipient and withholds PPh 21)
          if (aksi === "catat_kas_keluar" && m.jenis === "komisi_dibayar") throw new Tolak("KOMISI_LEWAT_MENU_KOMISI", { jenis: "komisi_dibayar" });
          tempat = (bacaPilihan(m, "tempat", false, "tempat", ["laci", "rekening"]) ?? "laci") as "laci" | "rekening";
          if (aksi === "catat_kas_masuk") sumber = bacaPilihan(m, "sumber", false, "sumber", ["lain", "bunga_bank", "penjualan_aset_lain", "klaim", "pembulatan"]) ?? "lain";
          else {
            supplierLama = bacaBool(m, "utang_supplier_lama", "utang_supplier_lama", false) === true;
            utangLama = bacaBool(m, "utang_lama", "utang_lama", false) === true;
          }
          if (tempat === "rekening" && c.peran !== "pemilik") throw new Tolak("PERAN_TIDAK_BOLEH", { kolom: "tempat", peran: c.peran, toko_id: c.toko });
          if (aksi === "catat_kas_keluar") {
            if (tempat === "rekening" && !["biaya", "prive", "komisi_dibayar", "kas_keluar_lain"].includes(String(m.jenis))) throw new Tolak("JENIS_TIDAK_BOLEH_DI_REKENING", { jenis: m.jenis });
            // [rev 3.56] an old supplier bill and a Toqoo refund, each only with its kind; the note of an old debt has 5 characters at least
            if (supplierLama && m.jenis !== "kas_keluar_lain") throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "utang_supplier_lama" });
            if (supplierLama && panjangCatatan(String(m.catatan ?? "")) < 5) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "catatan" });
            if (bacaBool(m, "retur_toqoo", "retur_toqoo", false) === true && m.jenis !== "pengembalian") throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "retur_toqoo" });
            if (utangLama && (m.jenis !== "kas_keluar_lain" || supplierLama)) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "utang_lama" });
            if (utangLama && panjangCatatan(String(m.catatan ?? "")) < 5) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "catatan" });
          }
          if (tempat === "rekening") {
            const mulai = this.tokoDari(c.toko).mulaiJual;
            if (c.tanggal < mulai) throw new Tolak("BELUM_MULAI_JUAL", { mulai_jual: mulai });
          }
        }
        const s = tempat === "laci" ? this.sesiTerbuka(c.toko) : undefined;
        if (tempat === "laci" && !s) throw new Tolak("SESI_KAS_BELUM_DIBUKA");
        if (s && s.tanggal < c.tanggal) throw new Tolak("SESI_KAS_HARI_LALU", { tanggal: s.tanggal });
        const jumlah = Number(m.jumlah);
        if (aksi === "setor_bank") {   // [rev 3.56] never more than the drawer's expected cash; exactly 0 left is allowed
          const saldo = this.vSesi(s!).uangSeharusnya;
          if (saldo < jumlah) throw new Tolak("SALDO_LACI_KURANG", { saldo, jumlah });
        }
        const batasKas = this.tokoLain[c.toko]!.batasKasKeluarBebas;
        if (aksi === "catat_kas_keluar" && tempat === "laci" && jumlah > batasKas) {
          if (!m.persetujuan_id) throw new Tolak("KAS_KELUAR_PERLU_PERSETUJUAN", { batas: batasKas });
          // [rev 3.7] own kas_keluar above the limit, judged again at use (decision 190)
          this.pakai(c, String(m.persetujuan_id), "kas_keluar", jumlah, { kas_keluar: jumlah, batas_bebas: batasKas });
        }
        const tambah = (jenis: string, j: number, tempat: "laci" | "rekening", lebih: Partial<lapLain.MutasiKasKeluar> = {}) => {
          const x: lapLain.MutasiKasKeluar = { id: this.idBaru("f"), tokoId: c.toko, tempat, sesiId: tempat === "laci" ? s!.id : null, jenis, jumlah: j, catatan: (m.catatan as string) ?? null, waktu: c.waktu, dibuatOleh: c.nama, ...lebih };
          this.mutasi.push(x);
          return { id: x.id, jumlah: j };
        };
        if (aksi === "catat_kas_masuk") return { data: { mutasi_uang: tambah("kas_masuk_lain", jumlah, tempat, { sumber }) }, peringatan };
        if (aksi === "catat_kas_keluar") return { data: { mutasi_uang: tambah(String(m.jenis), -jumlah, tempat, utangLama ? { utangLama: true } : supplierLama ? { utangSupplierLama: true } : {}) }, peringatan };
        return { data: { mutasi_uang: [tambah("setor_bank", -jumlah, "laci"), tambah("setor_bank", jumlah, "rekening")] }, peringatan };
      }
      case "terima_pembayaran_tempo":
        return { data: this.terimaTempo(c, m), peringatan };
      case "tahan_nota": {
        const d = { id: this.idBaru("ad"), tokoId: c.toko, kasirUid: c.uid, namaTahan: String(m.nama_tahan), muatan: structuredClone(m.keranjang as M), status: "ditahan" as const, dibuatPada: c.waktu };
        this.ditahan.push(d);
        return { data: { nota_ditahan: { id: d.id } }, peringatan };
      }
      case "lanjutkan_nota_ditahan": {
        const d = this.ditahan.find((x) => x.id === m.nota_ditahan_id && x.tokoId === c.toko);
        if (!d) throw new Tolak("NOTA_DITAHAN_TIDAK_DITEMUKAN");
        if (d.status !== "ditahan") throw new Tolak("NOTA_DITAHAN_SUDAH_SELESAI");
        d.status = m.status as "dilanjutkan" | "dibuang";
        return { data: { nota_ditahan: { id: d.id, status: d.status, keranjang: d.muatan } }, peringatan };
      }
      case "minta_cetak": {
        const jenis = String(m.jenis_dokumen) as AntrianCetak["jenisDokumen"];
        if (jenis === "nota" && !this.nota.some((n) => n.id === m.nota_id && n.toko_id === c.toko && this.bolehBukaNota(c.toko, n))) throw new Tolak("DOKUMEN_TIDAK_DITEMUKAN");
        if (jenis === "kwitansi" && !this.pelunasan.some((p) => p.id === m.pembayaran_id && p.tokoId === c.toko)) throw new Tolak("DOKUMEN_TIDAK_DITEMUKAN");
        const idA = this.antre(c, jenis, { notaId: (m.nota_id as string) ?? null, pembayaranId: (m.pembayaran_id as string) ?? null, sesiKasId: (m.sesi_kas_id as string) ?? null }, m, true);
        return { data: { antrian_cetak: { id: idA, cetak_ulang: true } }, peringatan };
      }
      case "tandai_cetak": {
        const a = this.antrian.find((x) => x.id === m.antrian_cetak_id && x.tokoId === c.toko);
        if (!a) throw new Tolak("ANTRIAN_TIDAK_DITEMUKAN");
        if (a.status !== "menunggu") throw new Tolak("ANTRIAN_SUDAH_SELESAI");
        a.status = m.status as "dicetak" | "dibatalkan";
        return { data: { antrian_cetak: { id: a.id, status: a.status } }, peringatan };
      }
      case "minta_persetujuan": {
        // [rev 3.47] (decision 330) an admin asks only for the approvals of its own purchase path
        // [rev 3.51] and of its payroll payment (decision 379)
        if (c.peran === "admin" && !["pembelian", "pembagian_ongkir", "bayar_supplier", "biaya", "gaji"].includes(String(m.jenis_aksi))) {
          throw new Tolak("PERAN_TIDAK_BOLEH", { jenis_aksi: m.jenis_aksi, peran: c.peran, toko_id: c.toko });
        }
        if ((JENIS_PERSETUJUAN_PEMBELIAN as readonly string[]).includes(String(m.jenis_aksi)) || m.jenis_aksi === "biaya" || m.jenis_aksi === "pindah_uang"
          || m.jenis_aksi === "gaji") {
          return { data: this.mintaPembelian(c, m), peringatan };
        }
        if (m.jenis_aksi === "penyesuaian_stok") return { data: this.mintaStok(c, m), peringatan };
        if (!String(m.alasan ?? "").trim()) throw new Tolak("ALASAN_WAJIB");
        const nota = m.nota_id ? this.nota.find((n) => n.id === m.nota_id && n.toko_id === c.toko) : null;
        if (m.nota_id && !nota) throw new Tolak("NOTA_TIDAK_DITEMUKAN");
        const r = { ...((m.rincian ?? {}) as M) };
        // [rev 3.6] As the database: each cart kind names the figure it approves
        const wajib: Record<string, string[]> = { diskon: ["jumlah"], ongkir: ["ongkir"], harga_manual: ["satuan_jual_id", "harga"],
          tingkat_murah: ["tingkat_harga"], tempo_lewat: ["pelanggan_id"], nota_kertas: [] };
        if (String(m.jenis_aksi) in wajib && !(typeof r.total_tampil === "number" && r.total_tampil >= 1)) {
          throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "rincian.total_tampil" });
        }
        for (const f of wajib[String(m.jenis_aksi)] ?? []) if (r[f] === undefined || r[f] === null) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: `rincian.${f}` });
        // [rev 3.7] As the database: a cart kind names the cart it is for (its save key) and its customer
        if (String(m.jenis_aksi) in wajib) {
          if (!UUID.test(String(r.kunci_perangkat ?? ""))) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "rincian.kunci_perangkat" });
          if (r.pelanggan_id != null && typeof r.pelanggan_id !== "string") throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "rincian.pelanggan_id" });
          r.kunci_perangkat = String(r.kunci_perangkat).toLowerCase();
          r.pelanggan_id = r.pelanggan_id ?? PELANGGAN_UMUM_ID;
        }
        // [rev 3.9] (decision 228) the paper nota: no nota_id, its number (stored trimmed) and its paper date
        if (m.jenis_aksi === "nota_kertas") {
          if (m.nota_id != null) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "nota_id" });
          const nomor = typeof r.nomor_kertas === "string" ? r.nomor_kertas.trim() : "";
          if (!nomor || nomor.length > 40) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "rincian.nomor_kertas" });
          if (typeof r.tanggal_kertas !== "string" || !TANGGAL.test(r.tanggal_kertas)) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "rincian.tanggal_kertas" });
          r.nomor_kertas = nomor;
        }
        if ((m.jenis_aksi === "koreksi" || m.jenis_aksi === "batalkan") && !nota) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "nota_id" });
        if (nota && nota.status !== "aktif") throw new Tolak("NOTA_SUDAH_BERAKHIR", { nota_id: nota.id, nomor: nota.nomor });
        // [rev 3.56] As the database: the debt (without the nota being replaced), its overdue part (with it) and the limit in force, never the till's
        if (m.jenis_aksi === "tempo_lewat") {
          const syarat = this.pelanggan.find((x) => x.id === r.pelanggan_id)?.syarat[c.toko];
          const st = this.saldoTempo(c.toko, String(r.pelanggan_id));
          r.tempo_boleh = !!syarat && syarat.tempoBoleh && syarat.limit !== null && syarat.hari !== null;
          r.saldo = st.saldo - (nota?.pelanggan_id === r.pelanggan_id ? this.sisaTempo(nota!) : 0);
          r.saldo_lewat = st.lewat;
          r.limit = r.tempo_boleh ? syarat!.limit : 0;
        }
        const tampilKoreksi = Number(((r.pengganti ?? null) as M | null)?.total_tampil ?? 0);
        if (m.jenis_aksi === "koreksi" && !(tampilKoreksi >= 1)) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "rincian.pengganti.total_tampil" });
        // [rev 3.56] As the database: a Koreksi is asked for the replacement's customer (null = Umum; no key = the old nota's own)
        if (m.jenis_aksi === "koreksi") {
          const pel = (r.pengganti as M).pelanggan_id;
          if (pel !== undefined && pel !== null && (typeof pel !== "string" || !UUID.test(pel))) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "rincian.pengganti.pelanggan_id" });
          r.pelanggan_id = pel === undefined ? nota!.pelanggan_id : (pel?.toLowerCase() ?? PELANGGAN_UMUM_ID);
        }
        // As the database (4.5 minta_persetujuan): Koreksi the larger of the old and new totals, Batalkan the nota
        // total, kas_keluar the amount, the cart kinds the cart's total_tampil (4.5 "The senior limit").
        const nilai = m.jenis_aksi === "koreksi" ? Math.max(nota!.total, tampilKoreksi) : m.jenis_aksi === "batalkan" ? nota!.total
          : m.jenis_aksi === "kas_keluar" ? (typeof r.jumlah === "number" ? r.jumlah : null)
            : typeof r.total_tampil === "number" ? r.total_tampil : null;
        const selisih = m.jenis_aksi === "koreksi" ? tampilKoreksi - this.dibayar(nota!) : m.jenis_aksi === "batalkan" ? 0 - this.dibayar(nota!)
          : m.jenis_aksi === "diskon" ? Number(r.jumlah) : null;
        const x: MintaPalsu = {
          id: this.idBaru("9"), tokoId: c.toko, jenisAksi: String(m.jenis_aksi), notaId: nota?.id ?? null, nilaiBanding: nilai, nilaiSelisih: selisih, rujukanId: null, alasan: String(m.alasan),
          rincian: r, dimintaOleh: c.uid, kedaluwarsa: this.sekarang().getTime() + 30 * 60_000, dibuat: c.waktu, putusan: null, dipakai: false,
        };
        this.minta.push(x);
        return { data: { permintaan_persetujuan: { id: x.id, kedaluwarsa_pada: new Date(x.kedaluwarsa).toISOString(), nilai_banding: nilai, nilai_selisih: selisih } }, peringatan };
      }
      case "koreksi_nota": {
        const data = this.koreksiNota(c, m, per);
        // [rev 3.54] (decision 403) the OLD nota's recipient, with the replacement counted
        peringatan.push(...this.komisi.peringatanLebih(c.toko, this.nota.find((x) => x.id === data.nota_lama.id)!.komisi?.penerima_id ?? null));
        return { data, peringatan };
      }
      case "simpan_toko":
        return { data: this.simpanToko(c, m), peringatan };
      case "ubah_keanggotaan":
        return { data: this.ubahKeanggotaan(c, m), peringatan };
      case "tambah_pengaturan_pajak":
        return { data: tambahPengaturanPajak(this.beli.pajak, () => this.idBaru("7f"), c, m), peringatan };
      case "batalkan_nota": {
        const n = this.nota.find((x) => x.id === m.nota_id && x.toko_id === c.toko);
        if (!n) throw new Tolak("NOTA_TIDAK_DITEMUKAN");
        if (n.status !== "aktif") throw new Tolak("NOTA_SUDAH_BERAKHIR");
        if (!String(m.alasan ?? "").trim()) throw new Tolak("ALASAN_WAJIB");
        const dibayar = this.dibayar(n);
        const kembali = m.pengembalian as { metode: string } | null;
        if (dibayar > 0 && !kembali) throw new Tolak("PENGEMBALIAN_WAJIB", { jumlah: dibayar });
        if (dibayar === 0 && kembali) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "pengembalian" });
        // [rev 3.6] this nota; [rev 3.7] the self-approval rules again, with the money that goes back now
        this.pakai(c, String(m.persetujuan_id), "batalkan", n.total, { nota_id: n.id, uang_kembali: dibayar });
        if (dibayar > 0 && kembali?.metode === "tunai") {
          const s = this.sesiTerbuka(c.toko);
          if (!s) throw new Tolak("SESI_KAS_BELUM_DIBUKA");
          if (s.tanggal < c.tanggal) throw new Tolak("SESI_KAS_HARI_LALU", { tanggal: s.tanggal, sesi_kas_id: s.id });   // [rev 3.56] as _sesi_hari_ini
          this.mutasi.push({ tokoId: c.toko, tempat: "laci", sesiId: s.id, jenis: "pengembalian", jumlah: -dibayar, catatan: n.nomor, waktu: c.waktu, dibuatOleh: c.nama });
        }
        const idKembali = dibayar > 0 ? this.idBaru("bb") : null;
        if (idKembali) {
          n.pembayaran.push({ id: idKembali, jenis: "pengembalian", metode: kembali!.metode as PembayaranNota["metode"], jumlah: dibayar,
            uang_diterima: null, kembalian: null, referensi: kembali!.metode === "transfer" ? ((kembali as { referensi?: string | null }).referensi ?? null) : null, nota_asal_id: null });
          if (kembali!.metode === "transfer") this.mutasi.push({ tokoId: c.toko, tempat: "rekening", sesiId: null, jenis: "pengembalian", jumlah: -dibayar, catatan: n.nomor, waktu: c.waktu, dibuatOleh: c.nama });
        }
        n.status = "dibatalkan";
        n.berakhirTanggal = c.tanggal;
        this.stokKembali(c, n, "pembatalan");
        const tugasCoretax = this.coretax.sesudahBerakhir(c, n, null);
        peringatan.push(...this.komisi.peringatanLebih(c.toko, n.komisi?.penerima_id ?? null));   // [rev 3.54] (decision 403)
        return { data: { nota: { id: n.id, nomor: n.nomor, status: "dibatalkan" }, pengembalian: idKembali ? { jumlah: dibayar, pembayaran_id: idKembali } : null, tugas_coretax: tugasCoretax }, peringatan };
      }
      case "catat_coretax": {
        return { data: this.coretax.catat(c, m, this.nota), peringatan };
      }
      default:
        throw new Tolak("AKSI_BELUM_TERSEDIA");
    }
  }

  private antre(c: Ctx, jenis: AntrianCetak["jenisDokumen"], ref: { notaId?: string | null; pembayaranId?: string | null; sesiKasId?: string | null }, m: M, ulang = false): string {
    const a: AntrianPalsu = {
      id: this.idBaru("8"), tokoId: c.toko, jenisDokumen: jenis, notaId: ref.notaId ?? null, pembayaranId: ref.pembayaranId ?? null,
      sesiKasId: ref.sesiKasId ?? null, salinan: typeof m.salinan === "number" ? m.salinan : this.tokoDari(c.toko).salinanCetak,
      cetakUlang: ulang, perangkat: (m.perangkat as string) ?? null, dimintaPada: c.waktu, status: "menunggu",
    };
    this.antrian.push(a);
    return a.id;
  }

  /**
   * _pakai_persetujuan (4.5): the request exists here with this kind, was approved, is not expired or used;
   * [rev 3.6] it is for this nota and the figure used is within the one approved (`cocok`, as the database).
   */
  private pakai(c: Ctx, idP: string, jenis: string, nilai: number | null, cocok: M = {}): void {
    const ada = { persetujuan_id: idP };
    const x = this.minta.find((m) => m.id === idP && m.tokoId === c.toko);
    if (!x) throw new Tolak("PERSETUJUAN_TIDAK_DITEMUKAN", ada);
    if (x.jenisAksi !== jenis) throw new Tolak("PERSETUJUAN_TIDAK_COCOK", { ...ada, jenis_aksi: x.jenisAksi, diharapkan: jenis });
    // [rev 3.56] not decided and past its time: it can never be decided (putuskan refuses it), so it is "expired", as the database says
    if (!x.putusan) throw new Tolak(x.kedaluwarsa < this.sekarang().getTime() ? "PERSETUJUAN_KEDALUWARSA" : "PERSETUJUAN_BELUM_DIPUTUSKAN", ada);
    if (x.putusan.keputusan === "ditolak") throw new Tolak("PERSETUJUAN_DITOLAK", ada);
    if (x.dipakai) throw new Tolak("PERSETUJUAN_SUDAH_DIPAKAI", ada);
    if (x.kedaluwarsa < this.sekarang().getTime()) throw new Tolak("PERSETUJUAN_KEDALUWARSA", ada);
    if (nilai !== null && nilai > (x.nilaiBanding ?? 0)) throw new Tolak("PERSETUJUAN_TIDAK_COCOK", { ...ada, nilai_banding: nilai, disetujui: x.nilaiBanding });
    const r = x.rincian as M;
    const tidak = (kolom: string, nilaiC: unknown = null, disetujui: unknown = null) =>
      new Tolak("PERSETUJUAN_TIDAK_COCOK", { ...ada, kolom, nilai: nilaiC, disetujui });
    if ("nota_id" in cocok && (cocok.nota_id ?? null) !== x.notaId) throw new Tolak("PERSETUJUAN_TIDAK_COCOK", { ...ada, nota_id: cocok.nota_id, diharapkan: x.notaId });
    if ("diskon" in cocok && !(Number(cocok.diskon) <= Number(r.jumlah))) throw tidak("diskon", cocok.diskon, r.jumlah);
    if ("ongkir" in cocok && !(Number(cocok.ongkir) <= Number(r.ongkir))) throw tidak("ongkir", cocok.ongkir, r.ongkir);
    // [rev 3.6] a Koreksi: the replacement total not below the one the approver saw
    if ("total_baru" in cocok && !(Number(cocok.total_baru) >= Number(((r.pengganti ?? {}) as M).total_tampil ?? 0))) {
      throw tidak("total_baru", cocok.total_baru, ((r.pengganti ?? {}) as M).total_tampil ?? null);
    }
    if ("tingkat_harga" in cocok && cocok.tingkat_harga !== r.tingkat_harga) throw tidak("tingkat_harga", cocok.tingkat_harga, r.tingkat_harga);
    // [rev 3.7] the cart it was asked for (its save key), its customer, one line per manual price
    if ("kunci_perangkat" in cocok && cocok.kunci_perangkat !== r.kunci_perangkat) throw tidak("kunci_perangkat", cocok.kunci_perangkat, r.kunci_perangkat ?? null);
    if ("pelanggan_id" in cocok && cocok.pelanggan_id !== (r.pelanggan_id ?? PELANGGAN_UMUM_ID)) {
      throw tidak("pelanggan_id", cocok.pelanggan_id, r.pelanggan_id ?? PELANGGAN_UMUM_ID);
    }
    const baris = (cocok.baris ?? []) as { satuan_jual_id: string; harga: number }[];
    if (baris.length > 1) throw tidak("baris", baris);
    for (const b of baris) {
      if (b.satuan_jual_id !== r.satuan_jual_id || !(b.harga >= Number(r.harga))) throw tidak("harga", b, { satuan_jual_id: r.satuan_jual_id, harga: r.harga });
    }
    // [rev 3.9] (decision 228) the paper nota approved: its number and the date written on the paper
    if ("nomor_kertas" in cocok && cocok.nomor_kertas !== r.nomor_kertas) throw tidak("nomor_kertas", cocok.nomor_kertas, r.nomor_kertas ?? null);
    if ("tanggal_kertas" in cocok && cocok.tanggal_kertas !== r.tanggal_kertas) throw tidak("tanggal_kertas", cocok.tanggal_kertas, r.tanggal_kertas ?? null);
    // [rev 3.8] the purchase kinds: the document reversed, the senior's whole payload, Koreksi's whole replacement
    if ("rujukan_id" in cocok && cocok.rujukan_id !== x.rujukanId) throw tidak("rujukan_id", cocok.rujukan_id, x.rujukanId);
    if ("muatan" in cocok) {
      const { versi: _v, persetujuan_id: _p, ...disetujui } = r;
      if (kanon(cocok.muatan) !== kanon(disetujui)) throw new Tolak("PERSETUJUAN_TIDAK_COCOK", { ...ada, kolom: "muatan" });
    }
    if ("pengganti" in cocok && kanon(cocok.pengganti) !== kanon(r.pengganti)) throw new Tolak("PERSETUJUAN_TIDAK_COCOK", { ...ada, kolom: "pengganti" });
    // [rev 3.9] (decision 229) the stock adjustment: item, direction and quantity (as numbers), the retur_toqoo flag, and
    // a decider who is pemilik of this store now
    if ("barang_id" in cocok && cocok.barang_id !== r.barang_id) throw tidak("barang_id", cocok.barang_id, r.barang_id ?? null);
    if ("arah" in cocok && cocok.arah !== r.arah) throw tidak("arah", cocok.arah, r.arah ?? null);
    if ("qty" in cocok && !(typeof r.qty === "string" && milli(String(cocok.qty)) === milli(r.qty))) throw tidak("qty", cocok.qty, r.qty ?? null);
    if ("retur_toqoo" in cocok && cocok.retur_toqoo !== (r.retur_toqoo ?? false)) throw tidak("retur_toqoo", cocok.retur_toqoo, r.retur_toqoo ?? false);
    if (cocok.oleh_pemilik === true && this.pengguna.find((u) => u.uid === x.putusan!.oleh)?.peran[c.toko] !== "pemilik") {
      throw new Tolak("PERSETUJUAN_SENDIRI_DILARANG", { ...ada, jenis_aksi: x.jenisAksi, diputuskan_oleh: x.putusan.oleh });
    }
    // [rev 3.7] the self-approval rules again, at use: no money back on an approval its requester, or the
    // person using it, decided, unless that approver is the owner
    const kembali = Number(cocok.uang_kembali ?? 0);
    const oleh = x.putusan.oleh;
    if (kembali > 0 && (oleh === x.dimintaOleh || oleh === c.uid) && this.pengguna.find((u) => u.uid === oleh)?.peran[c.toko] !== "pemilik") {
      throw new Tolak("PERSETUJUAN_SENDIRI_DILARANG", { ...ada, jenis_aksi: x.jenisAksi, uang_kembali: kembali });
    }
    // [rev 3.7] (decision 190) own kas_keluar above the free limit, again at use
    const keluar = Number(cocok.kas_keluar ?? 0);
    if ("kas_keluar" in cocok && keluar > Number(cocok.batas_bebas ?? 0) && (oleh === x.dimintaOleh || oleh === c.uid)
      && this.pengguna.find((u) => u.uid === oleh)?.peran[c.toko] !== "pemilik") {
      throw new Tolak("PERSETUJUAN_SENDIRI_DILARANG", { ...ada, jenis_aksi: x.jenisAksi, jumlah: keluar });
    }
    // [rev 3.7] (decision 189) no more money back than the approver saw, whoever decided it
    const disetujuiKembali = Math.max(0, -(x.nilaiSelisih ?? 0));
    if ("uang_kembali" in cocok && kembali > disetujuiKembali) throw tidak("uang_kembali", kembali, disetujuiKembali);
    x.dipakai = true;
  }

  /** _dibayar (2.3.16): what was paid on the nota (not tempo), with the tempo payments made later. */
  private dibayar(n: NotaLengkap): number {
    return n.pembayaran.reduce((a, p) => a + (p.jenis === "pengembalian" ? -p.jumlah : p.metode === "tempo" ? 0 : p.jumlah), 0)
      + this.pelunasan.filter((p) => p.notaId === n.id).reduce((a, p) => a + p.jumlah, 0);
  }

  /** The stock of an ended nota comes back. */
  private stokKembali(c: Ctx, n: NotaLengkap, jenis: "koreksi" | "pembatalan"): void {
    for (const b of n.baris) {
      const br = this.barang.find((x) => x.id === b.barang_id);
      if (br) {
        const q = milli(b.qty) * milli(b.isi ?? "1") / 1000n;
        br.stokMilli += q;
        br.diubah = c.waktu;
        if (q !== 0n) this.mutasiStok.push({ tokoId: br.tokoId, barangId: br.id, waktu: c.waktu, jenis, qtyMilli: q, hasilOpnameId: null, oleh: c.uid, notaId: n.id, notaNomor: n.nomor });
      }
    }
  }

  /**
   * koreksi_nota (4.5 "Koreksi and Batalkan", "Koreksi money"): the old stock back, the replacement saved as
   * <old>-K.. with the carried money (pindahan) and the difference (selisih), the koreksi approval used, money
   * back on the old nota when the new total is lower, the old nota ended 'diganti'.
   */
  private koreksiNota(c: Ctx, m: M, per: (k: string, r?: unknown) => void) {
    if (typeof m.nota_id !== "string" || !UUID.test(m.nota_id)) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "nota_id" });
    if (!String(m.alasan ?? "").trim()) throw new Tolak("ALASAN_WAJIB", { kolom: "alasan" });
    if (typeof m.persetujuan_id !== "string") throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "persetujuan_id" });
    const pg = m.pengganti as M | null | undefined;
    if (!pg || typeof pg !== "object" || Array.isArray(pg)) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "pengganti" });
    const s = (m.selisih ?? null) as KoreksiPalsu["selisih"];
    const lama = this.nota.find((x) => x.id === m.nota_id && x.toko_id === c.toko);
    if (!lama) throw new Tolak("NOTA_TIDAK_DITEMUKAN", { nota_id: m.nota_id });
    if (lama.status !== "aktif") throw new Tolak("NOTA_SUDAH_BERAKHIR", { nota_id: lama.id, nomor: lama.nomor, jenis: lama.status, nota_pengganti_id: lama.penggantiId ?? null });
    const p = this.dibayar(lama);
    this.stokKembali(c, lama, "koreksi");
    const hasil = this.simpanNota(c, { ...pg, versi: 1 }, per, { lama, dibayar: p, selisih: s });
    const baru = hasil.nota;
    this.cekKembaranJual([baru], lama);
    const t = baru.total;
    this.pakai(c, String(m.persetujuan_id), "koreksi", Math.max(lama.total, t), { nota_id: lama.id, total_baru: t, uang_kembali: Math.max(0, p - t), pelanggan_id: baru.pelanggan_id });
    let selisih: { arah: string; jumlah: number; pembayaran_id: string | null };
    if (p > t) {
      const idK = this.idBaru("bb");
      if (s!.metode === "tunai") {
        const sesi = this.sesiTerbuka(c.toko);
        if (!sesi) throw new Tolak("SESI_KAS_BELUM_DIBUKA");
        if (sesi.tanggal < c.tanggal) throw new Tolak("SESI_KAS_HARI_LALU", { tanggal: sesi.tanggal });
        this.mutasi.push({ tokoId: c.toko, tempat: "laci", sesiId: sesi.id, jenis: "pengembalian", jumlah: -(p - t), catatan: lama.nomor, waktu: c.waktu, dibuatOleh: c.nama });
      } else {
        this.mutasi.push({ tokoId: c.toko, tempat: "rekening", sesiId: null, jenis: "pengembalian", jumlah: -(p - t), catatan: lama.nomor, waktu: c.waktu, dibuatOleh: c.nama });
      }
      lama.pembayaran.push({ id: idK, jenis: "pengembalian", metode: s!.metode as PembayaranNota["metode"], jumlah: p - t, uang_diterima: null,
        kembalian: null, referensi: s!.metode === "transfer" ? s!.referensi : null, nota_asal_id: null });
      selisih = { arah: "kembali", jumlah: p - t, pembayaran_id: idK };
    } else if (t > p) {
      selisih = { arah: "tambah", jumlah: t - p, pembayaran_id: baru.pembayaran.find((x) => x.jenis === "pada_nota")?.id ?? null };
    } else selisih = { arah: "nol", jumlah: 0, pembayaran_id: null };
    lama.status = "diganti";
    lama.berakhirTanggal = c.tanggal;
    lama.penggantiId = baru.id;
    const tugasCoretax = this.coretax.sesudahBerakhir(c, lama, baru);
    const pindah = baru.pembayaran.find((x) => x.jenis === "pindahan");
    return {
      nota_lama: { id: lama.id, nomor: lama.nomor }, nota_baru: baru, antrian_cetak_id: hasil.antrian_cetak_id,
      pindahan: pindah ? { jumlah: pindah.jumlah, pembayaran_id: pindah.id } : null, selisih, tugas_coretax: tugasCoretax,
    };
  }

  /** The prices of a unit at instant `pada` (ms): the last change not after it; now when there is no history or no instant. */
  private hargaPada(s: SatuanPalsu, pada?: number): SatuanPalsu["harga"] {
    if (pada === undefined || !s.riwayatHarga) return s.harga;
    const r = s.riwayatHarga.filter((x) => x.sejak <= pada).at(-1);
    return r ? r.harga : s.harga;
  }
  private harga(s: SatuanPalsu, t: TingkatHarga, pada?: number): { harga: number; standar: boolean } {
    const ph = this.hargaPada(s, pada);
    const h = ph[t];
    if (h !== undefined) return { harga: h, standar: false };
    if (ph.standar === undefined) throw new Tolak("HARGA_TIDAK_ADA");
    return { harga: ph.standar, standar: t !== "standar" };
  }

  /**
   * simpan_nota_kertas (4.5 "Paper nota"): the paper's number and date, the checks in the database's order (pattern of
   * the till's own numbers, date range, number free in the store without case or outer spaces), then the nota part
   * saved as a sale of the paper date, priced at the end of the paper date (the fake's price history, ubahHarga).
   */
  private simpanNotaKertas(c: Ctx, m: M, per: (k: string, r?: unknown) => void) {
    const nomor = typeof m.nomor_kertas === "string" ? m.nomor_kertas.trim() : "";
    if (!nomor || nomor.length > 40) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "nomor_kertas" });
    const tanggal = m.tanggal_kertas;
    if (typeof tanggal !== "string" || !TANGGAL.test(tanggal)) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "tanggal_kertas" });
    if (typeof m.persetujuan_id !== "string" || !UUID.test(m.persetujuan_id)) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "persetujuan_id" });
    if (typeof m.nota !== "object" || m.nota === null || Array.isArray(m.nota)) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "nota" });
    const toko = this.tokoDari(c.toko);
    // [rev 3.9] (decision 232) never a number of the till's own pattern
    if (new RegExp(`^${awalanNota(c.toko)}-[0-9]{6}-[0-9]+(-K[0-9]*)?$`, "i").test(nomor)) {
      throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "nomor_kertas", sebab: "pola_mesin" });
    }
    if (tanggal > c.tanggal || tanggal < toko.mulaiJual) {
      throw new Tolak("TANGGAL_KERTAS_TIDAK_VALID", { tanggal_kertas: tanggal, mulai_jual: toko.mulaiJual, hari_ini: c.tanggal });
    }
    // [rev 3.9] (decision 233) one paper number per store, over every nota of the store
    const ada = this.nota.find((n) => n.toko_id === c.toko && n.nomor.trim().toLowerCase() === nomor.toLowerCase());
    if (ada) throw new Tolak("NOMOR_KERTAS_SUDAH_ADA", { nomor_kertas: nomor, nota_id: ada.id });
    return this.simpanNota(c, { ...(m.nota as M), versi: 1 }, per, null, { nomor, tanggal, persetujuanId: m.persetujuan_id });
  }

  /**
   * The reading of one part of a two-store cart (the database's reader of a simpan_nota payload, light): the fields a part must
   * have, each refusal MUATAN_TIDAK_VALID {kolom}. Returns the part's customer in the normal form (Umum for none).
   */
  private bacaBagian(isi: M): string {
    const salah = (kolom: string): never => { throw new Tolak("MUATAN_TIDAK_VALID", { kolom }); };
    if ("versi" in isi) salah("versi");
    if (isi.jenis_nota !== "eceran" && isi.jenis_nota !== "faktur_pajak") salah("jenis_nota");
    const pel = isi.pelanggan_id ?? null;
    if (pel !== null && (typeof pel !== "string" || !UUID.test(pel))) salah("pelanggan_id");
    if (!Array.isArray(isi.baris) || isi.baris.length < 1 || isi.baris.length > 150) salah("baris");
    (isi.baris as unknown[]).forEach((b, i) => {
      const x = b as M;
      if (typeof b !== "object" || b === null) salah(`baris[${i + 1}]`);
      if (typeof x.barang_id !== "string" || !UUID.test(x.barang_id)) salah(`baris[${i + 1}].barang_id`);
      if (typeof x.satuan_jual_id !== "string" || !UUID.test(x.satuan_jual_id)) salah(`baris[${i + 1}].satuan_jual_id`);
      if (typeof x.qty !== "string" || !/^\d+(\.\d+)?$/.test(x.qty)) salah(`baris[${i + 1}].qty`);
    });
    if (!Array.isArray(isi.pembayaran) || isi.pembayaran.length < 1 || isi.pembayaran.length > 3) salah("pembayaran");
    if (!Number.isSafeInteger(isi.total_tampil) || (isi.total_tampil as number) < 0) salah("total_tampil");
    if (isi.ongkir !== undefined && (!Number.isSafeInteger(isi.ongkir) || (isi.ongkir as number) < 0)) salah("ongkir");
    return (typeof pel === "string" ? pel : PELANGGAN_UMUM_ID).toLowerCase();
  }

  /**
   * simpan_keranjang (4.5): one cart of two stores saved as two notas, both or none (a refusal restores everything, as the
   * envelope does). The database's order of checks: the payload (exactly two parts of two different stores, the envelope
   * store one of them, else KERANJANG_TIDAK_VALID), the caller in each part's store (ascending store id), each part's fields read
   * (ascending), one customer for both parts (KERANJANG_TIDAK_VALID {sebab: 'pelanggan_beda'}), a keranjang_id already saved, then
   * each part saved in ascending store id through the single-nota save (its own number counter, drawer, customer terms and
   * approvals). Every part refusal carries rincian.toko_id. The answer lists the notas, and per part the print-list id and
   * warnings, in ascending store id.
   */
  private simpanKeranjang(c: Ctx, m: M, per: (k: string, r?: unknown) => void) {
    const kid = typeof m.keranjang_id === "string" && UUID.test(m.keranjang_id) ? m.keranjang_id.toLowerCase() : null;
    if (!kid) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "keranjang_id" });
    if (!Array.isArray(m.bagian)) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "bagian" });
    if (m.bagian.length !== 2) throw new Tolak("KERANJANG_TIDAK_VALID", { sebab: "jumlah_bagian", jumlah: m.bagian.length });
    const toko: string[] = [];
    m.bagian.forEach((b, i) => {
      if (typeof b !== "object" || b === null || Array.isArray(b)) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: `bagian[${i + 1}]` });
      const t = (b as M).toko_id;
      if (typeof t !== "string" || !UUID.test(t)) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: `bagian[${i + 1}].toko_id` });
      toko.push(t.toLowerCase());
    });
    // the store is named toko_bagian, not toko_id: the caller is not yet checked in it (rincian.toko_id files the refusal under a store)
    if (toko[0] === toko[1]) throw new Tolak("KERANJANG_TIDAK_VALID", { sebab: "toko_sama", toko_bagian: toko[0]! });
    if (!toko.includes(c.toko.toLowerCase())) throw new Tolak("KERANJANG_TIDAK_VALID", { sebab: "toko_amplop", toko_amplop: c.toko, toko_bagian: toko });
    const urut = [0, 1].sort((x, y) => (toko[x]! < toko[y]! ? -1 : 1));
    // roles J in each store, ascending
    const peran = new Map<string, Peran>();
    for (const i of urut) {
      const t = toko[i]!;
      const r = this.saya().peran[t];
      if (!r || !this.toko.some((x) => x.id === t)) throw new Tolak("BUKAN_ANGGOTA", { toko_id: t });
      if (r === "konsultan") throw new Tolak("PERAN_TIDAK_BOLEH", { toko_id: t });
      peran.set(t, r);
    }
    // each part's fields, before any save
    const pelanggan: string[] = [];
    for (const i of urut) {
      const { toko_id: _t, ...isi } = m.bagian[i] as M;
      try {
        pelanggan.push(this.bacaBagian(isi));
      } catch (e) {
        if (e instanceof Tolak) throw new Tolak(e.kode, { ...(e.rincian ?? {}), toko_id: toko[i]! });
        throw e;
      }
    }
    // one cart is one buyer
    if (pelanggan[0] !== pelanggan[1]) throw new Tolak("KERANJANG_TIDAK_VALID", { sebab: "pelanggan_beda" });
    const ada = this.nota.filter((n) => n.keranjangId === kid && toko.includes(n.toko_id)).sort((x, y) => (x.toko_id < y.toko_id ? -1 : 1))[0];
    if (ada) throw new Tolak("KERANJANG_TIDAK_VALID", { sebab: "sudah_disimpan", keranjang_id: kid, nota_id: ada.id, nomor: ada.nomor, toko_id: ada.toko_id });
    const nota: NotaLengkap[] = [];
    const bagian: { toko_id: string; antrian_cetak_id: string | null; peringatan: Jawaban["peringatan"] }[] = [];
    for (const i of urut) {
      const t = toko[i]!;
      const { toko_id: _t, ...isi } = m.bagian[i] as M;
      const peringatanBagian: Jawaban["peringatan"] = [];
      const perBagian = (kode: string, rincian: unknown = null) => peringatanBagian.push({ kode, pesan: PESAN_KODE[kode] ?? kode, rincian });
      try {
        const hasil = this.simpanNota({ ...c, toko: t, peran: peran.get(t)! }, { ...isi, versi: 1 }, perBagian, null, null, kid);
        nota.push(hasil.nota);
        bagian.push({ toko_id: t, antrian_cetak_id: hasil.antrian_cetak_id, peringatan: peringatanBagian });
      } catch (e) {
        if (e instanceof Tolak) throw new Tolak(e.kode, { ...(e.rincian ?? {}), toko_id: t });
        throw e;
      }
    }
    for (const b of bagian) for (const p of b.peringatan) per(p.kode, p.rincian);
    return { nota, keranjang_id: kid, bagian };
  }

  private simpanNota(c: Ctx, m: M, per: (k: string, r?: unknown) => void, kor: KoreksiPalsu | null = null, kertas: KertasPalsu | null = null, keranjangId: string | null = null) {
    const toko = this.tokoDari(c.toko);
    if (c.tanggal < toko.mulaiJual) throw new Tolak("BELUM_MULAI_JUAL", { mulai_jual: toko.mulaiJual });
    const pel = this.pelanggan.find((p) => p.id === ((m.pelanggan_id as string | null) ?? PELANGGAN_UMUM_ID));
    if (!pel) throw new Tolak("PELANGGAN_TIDAK_DITEMUKAN");
    const syarat = pel.syarat[c.toko];
    const sendiri: TingkatHarga = syarat?.tingkat ?? "standar";
    const tingkat = ((m.tingkat_harga as TingkatHarga | null) ?? sendiri);
    const pajak = PAJAK[c.toko]!;
    // a paper nota is priced at the end of its paper date, never after the entry (4.5): least(ctx.waktu, date + 1 day - 1 µs)
    const pw = kertas ? Math.min(Date.parse(c.waktu), Date.parse(`${kertas.tanggal}T00:00:00+07:00`) + 86_400_000 - 1) : undefined;
    if (m.jenis_nota === "faktur_pajak") {
      if (!pajak.pkp) throw new Tolak("FAKTUR_TOKO_NON_PKP");
      if (pel.id === PELANGGAN_UMUM_ID) throw new Tolak("FAKTUR_PERLU_PELANGGAN");
      if (!pel.nomorIdentitas || !/^[0-9]{16}$/.test(pel.nomorIdentitas)) throw new Tolak("FAKTUR_IDENTITAS_KURANG");
      if (!pel.alamat) throw new Tolak("FAKTUR_ALAMAT_KURANG");
    }
    // as the database's reader (_m_uang, 0..9e12): a bad manual price is a bad payload, named by its 1-based line
    (m.baris as M[]).forEach((b, i) => {
      const asal = b.satuan_asal_id;
      if (asal !== undefined && asal !== null && (typeof asal !== "string" || !UUID.test(asal))) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: `baris[${i + 1}].satuan_asal_id` });
      const hm = b.harga_manual;
      if (hm === undefined || hm === null) return;
      const kolom = `baris[${i + 1}].harga_manual`;
      if (typeof hm !== "object" || Array.isArray(hm)) throw new Tolak("MUATAN_TIDAK_VALID", { kolom });
      const h = (hm as { harga?: unknown }).harga;
      if (typeof h !== "number" || !Number.isInteger(h) || h < 0 || h > 9_000_000_000_000) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: `${kolom}.harga` });
    });
    const baris = (m.baris as M[]).map((b, i) => {
      const br = this.barang.find((x) => x.id === b.barang_id);
      if (!br) throw new Tolak("BARANG_TIDAK_DITEMUKAN", { baris: i + 1 });
      if (br.tokoId !== c.toko) throw new Tolak("BARANG_TOKO_LAIN", { baris: i + 1, kode: br.kode, toko_pemilik: br.tokoId });
      if (!br.aktif) throw new Tolak("BARANG_NONAKTIF", { baris: i + 1 });
      const s = br.satuan.find((x) => x.id === b.satuan_jual_id && x.aktif);
      if (!s) throw new Tolak("SATUAN_TIDAK_VALID", { baris: i + 1 });
      const q = milli(String(b.qty));
      const dasar = q * milli(s.isi);
      if (!br.qtyPecahanBoleh && (q % 1000n !== 0n || dasar % 1_000_000n !== 0n)) throw new Tolak("QTY_HARUS_BULAT", { baris: i + 1 });
      if (q % 100n !== 0n) throw new Tolak("QTY_PECAHAN_TIDAK_VALID", { baris: i + 1 });
      const hm = b.harga_manual as { harga: number; persetujuan_id?: string | null } | null | undefined;
      // [rev 3.16] a manual price needs no approval (decision 286); one still sent is used as before (below).
      // As the database: no tier price, no HARGA_STANDAR_DIPAKAI and no cheaper-tier check for a manual line.
      if (hm) return { br, s, qty: String(b.qty), harga: hm.harga, dasar, hm };
      const { harga, standar } = this.harga(s, tingkat, pw);
      if (standar) per("HARGA_STANDAR_DIPAKAI", { baris: i + 1 });
      if (tingkat !== sendiri && harga < this.harga(s, sendiri, pw).harga && !m.persetujuan_tingkat_id) {
        throw new Tolak("TINGKAT_PERLU_PERSETUJUAN", { baris: i + 1, harga_tingkat: harga, harga_sendiri: this.harga(s, sendiri, pw).harga });
      }
      return { br, s, qty: String(b.qty), harga, dasar, hm };
    });
    const subtotal = baris.reduce((a, b) => a + bb(milli(b.qty) * BigInt(b.harga), 1000n), 0n);
    const dn = m.diskon_nota as { jumlah: number; persetujuan_id: string | null } | null;
    const diskon = dn?.jumlah ?? 0;
    const ongkir = Number(m.ongkir ?? 0);
    if (diskon > toko.batasDiskonBebas && BigInt(diskon) * 100n > BigInt(toko.batasDiskonBebasPersen) * subtotal && !dn?.persetujuan_id) {
      throw new Tolak("DISKON_PERLU_PERSETUJUAN", { batas: toko.batasDiskonBebas, batas_persen: toko.batasDiskonBebasPersen, subtotal: Number(subtotal) });
    }
    if (ongkir > toko.batasOngkirBebas && !m.persetujuan_ongkir_id) throw new Tolak("ONGKIR_PERLU_PERSETUJUAN", { batas: toko.batasOngkirBebas });
    let h;
    try {
      h = hitungNota({ pajak, jenis_nota: m.jenis_nota as "eceran" | "faktur_pajak", baris: baris.map((b) => ({ qty: b.qty, harga_satuan: b.harga })), diskon, ongkir });
    } catch (e) {
      throw new Tolak((e as { kode?: string }).kode ?? "MUATAN_TIDAK_VALID");
    }
    if (m.total_tampil !== h.total) {
      throw new Tolak("HARGA_BERUBAH", { total_tampil: m.total_tampil, total: h.total, baris: h.baris.filter((x) => x.jenis_baris === "barang").map((x) => ({ no_baris: x.no_baris, harga_satuan: x.harga_satuan })) });
    }
    type Bayar = { metode: string; jumlah: number; uang_diterima?: number | null; referensi?: string | null };
    let pindahan = 0;
    /** the payment rows besides a Koreksi's carried part (5.3 step 13) */
    let bayarList: Bayar[];
    if (kor) {
      // 4.5 "Koreksi money": the carried part least(P, T), the difference T - P on the new nota; money back
      // (P > T) is booked on the old nota by koreksi_nota. The selisih must match the direction.
      if (m.pembayaran !== undefined) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "pembayaran" });
      const t = h.total;
      const pd = kor.dibayar;
      pindahan = Math.min(pd, t);
      if (t > pd) {
        if (!kor.selisih) throw new Tolak("KOREKSI_SELISIH_TIDAK_VALID", { arah: "tambah", jumlah: t - pd });
        bayarList = [{ metode: kor.selisih.metode, jumlah: t - pd, uang_diterima: kor.selisih.uang_diterima, referensi: kor.selisih.referensi }];
      } else if (pd > t) {
        if (!kor.selisih || !["tunai", "transfer"].includes(kor.selisih.metode)) throw new Tolak("KOREKSI_SELISIH_TIDAK_VALID", { arah: "kembali", jumlah: pd - t });
        bayarList = [];
      } else {
        if (kor.selisih) throw new Tolak("KOREKSI_SELISIH_TIDAK_VALID", { arah: "nol", jumlah: 0 });
        bayarList = [];
      }
    } else {
      // [rev 3.17] (decision 287) more than one row only while the store's switch is on; then, as the database does,
      // every row's method must be on and the rows must add up to the total
      bayarList = m.pembayaran as Bayar[];
      if (bayarList.length > 1 && !toko.bayarCampurBoleh) throw new Tolak("BAYAR_CAMPUR_BELUM");
      // only exactly one tunai row and one transfer row
      if (bayarList.length > 1 && bayarList.map((p) => p.metode).sort().join(",") !== "transfer,tunai") throw new Tolak("BAYAR_CAMPUR_BELUM", { sebab: "kombinasi" });
    }
    for (const p of bayarList) {
      if ((p.metode === "transfer" && !toko.transferAktif) || (p.metode === "tempo" && !toko.tempoAktif)) throw new Tolak("METODE_TIDAK_AKTIF", { metode: p.metode });
    }
    if (!kor) {
      const dibayar = bayarList.reduce((a, p) => a + p.jumlah, 0);
      if (dibayar !== h.total) throw new Tolak("BAYAR_TIDAK_SAMA_TOTAL", { total: h.total, dibayar });
    }
    let sesi: SesiPalsu | undefined;
    let jatuhTempo: string | null = null;
    let tempoJumlah = 0;
    for (const p of bayarList) {
      if (p.metode === "tunai") {
        const terima = p.uang_diterima ?? p.jumlah;
        if (terima < p.jumlah) throw new Tolak("UANG_KURANG", { jumlah: p.jumlah, uang_diterima: p.uang_diterima ?? null });
        if (!sesi) {
          sesi = this.sesiTerbuka(c.toko);
          if (!sesi) throw new Tolak("SESI_KAS_BELUM_DIBUKA");
          if (sesi.tanggal < c.tanggal) throw new Tolak("SESI_KAS_HARI_LALU", { tanggal: sesi.tanggal });
        }
      } else if (p.metode === "tempo") {
        if (pel.id === PELANGGAN_UMUM_ID) throw new Tolak("TEMPO_PERLU_PELANGGAN");
        tempoJumlah += p.jumlah;
      }
    }
    if (bayarList.some((p) => p.metode === "tempo")) {
      if (pel.id === PELANGGAN_UMUM_ID) throw new Tolak("TEMPO_PERLU_PELANGGAN");
      // a Koreksi: the old nota's own tempo is not counted twice (_saldo_tempo p_kecuali)
      const sendiriLama = kor && kor.lama.pelanggan_id === pel.id ? this.sisaTempo(kor.lama) : 0;
      // 0400_aksi_nota.sql: tempo is usable only with tempo_boleh AND a limit AND a number of days; otherwise limit 0 and due the same day (with an approval)
      const pakaiTempo = !!syarat && syarat.tempoBoleh && syarat.limit !== null && syarat.hari !== null;
      const batasTempo = pakaiTempo ? syarat!.limit! : 0;
      const st = this.saldoTempo(c.toko, pel.id);
      const saldo = st.saldo - sendiriLama;
      // [rev 3.6] the old nota's overdue balance still counts (decision 179)
      const lewat = st.lewat;
      if (!m.persetujuan_tempo_id) {
        if (!pakaiTempo) throw new Tolak("TEMPO_TIDAK_DIIZINKAN");
        if (lewat > 0) throw new Tolak("TEMPO_JATUH_TEMPO", { saldo_lewat: lewat });
        if (saldo + tempoJumlah > batasTempo) throw new Tolak("TEMPO_LEWAT_LIMIT", { limit: batasTempo, saldo, jumlah: tempoJumlah });
      }
      // a paper nota: the due date runs from the paper date; the overdue and limit checks above are as of today
      const d = new Date(`${kertas?.tanggal ?? c.tanggal}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + (pakaiTempo ? syarat!.hari! : 0));
      jatuhTempo = d.toISOString().slice(0, 10);
    }
    // 14. [rev 3.52] (decisions 383-388) the project and the commission: computed here from the stored prices of the recipient's tier
    let proyekId: string | null = null;
    if (m.proyek_id !== undefined && m.proyek_id !== null) {
      if (typeof m.proyek_id !== "string" || !UUID.test(m.proyek_id)) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "proyek_id" });
      proyekId = m.proyek_id.toLowerCase();
    }
    const proyek = proyekId === null ? null : this.proyek.find((x) => x.id === proyekId);
    if (proyekId !== null && !proyek) throw new Tolak("PROYEK_TIDAK_VALID", { proyek_id: proyekId });
    // [rev 3.56] satuan_asal_id: the big unit a line was split from (an active one of its item, whole isi above the line unit's); commission only
    const satuanAsal = (m.baris as M[]).map((b, i) => {
      if (b.satuan_asal_id === undefined || b.satuan_asal_id === null) return null;
      const { br, s } = baris[i]!;
      const u = br.satuan.find((x) => x.id === String(b.satuan_asal_id).toLowerCase() && x.aktif);
      if (!u || milli(u.isi) % 1000n !== 0n || milli(u.isi) <= milli(s.isi)) throw new Tolak("SATUAN_TIDAK_VALID", { baris: i + 1 });
      return u;
    });
    let komisi: NotaLengkap["komisi"] = null;
    if (m.komisi !== undefined && m.komisi !== null) {
      const km = m.komisi as { penerima_id?: unknown; jumlah?: unknown };
      if (typeof km !== "object" || typeof km.penerima_id !== "string" || !UUID.test(km.penerima_id) || typeof km.jumlah !== "number" || !Number.isInteger(km.jumlah) || km.jumlah < 0) {
        throw new Tolak("MUATAN_TIDAK_VALID", { kolom: "komisi" });
      }
      const penerimaId = km.penerima_id.toLowerCase();
      const penerima = this.pelanggan.find((x) => x.id === penerimaId);
      if (!penerima || !penerima.aktif || penerima.id === PELANGGAN_UMUM_ID || penerima.jenis === "internal" || (proyek && proyek.tukangId !== penerima.id)) {
        throw new Tolak("KOMISI_PENERIMA_TIDAK_VALID", { penerima_id: penerimaId });
      }
      const tingkatPenerima: TingkatHarga = penerima.syarat[c.toko]?.tingkat ?? "standar";
      const hargaDasar = (i: number): number | null => {
        const { s } = baris[i]!;
        const asal = satuanAsal[i];
        try {
          if (!asal) return this.harga(s, tingkatPenerima, pw).harga;
          return Number(bb(BigInt(this.harga(asal, tingkatPenerima, pw).harga) * milli(s.isi), milli(asal.isi)));
        } catch { return null; }
      };
      let hk;
      try {
        hk = hitungKomisi({
          pajak, selisih_penuh: this.beli.berlaku(c.toko, c.tanggal)?.komisiSelisihPenuh === true,
          baris: h.baris.filter((x) => x.jenis_baris === "barang").map((x) => ({ jumlah: x.jumlah, qty: x.qty, harga_dasar: hargaDasar(x.no_baris - 1) })),
        });
      } catch (e) {
        throw new Tolak((e as { kode?: string }).kode ?? "MUATAN_TIDAK_VALID");
      }
      // [rev 3.53] (decision 398) computed every time: any difference is KOMISI_BERUBAH; 0 with a computed 0 saves the nota without a commission
      if (km.jumlah !== hk.komisi) throw new Tolak("KOMISI_BERUBAH", { komisi: hk.komisi, selisih: hk.selisih });
      if (hk.komisi >= 1) komisi = { penerima_id: penerimaId, jumlah: hk.komisi };
    }
    // approvals are used only after every check passed (5.3 step 7 from the approval build)
    // [rev 3.6] a new sale; [rev 3.7] this cart (its save key) and this customer
    const baru = { nota_id: kor ? kor.lama.id : null, kunci_perangkat: c.kunci.toLowerCase(), pelanggan_id: pel.id };
    if (m.persetujuan_tingkat_id) this.pakai(c, String(m.persetujuan_tingkat_id), "tingkat_murah", h.total, { ...baru, tingkat_harga: tingkat });
    const hmIds = [...new Set(baris.flatMap((b) => (b.hm?.persetujuan_id ? [b.hm.persetujuan_id] : [])))];
    for (const id of hmIds) {
      this.pakai(c, id, "harga_manual", h.total, { ...baru, baris: baris.filter((b) => b.hm?.persetujuan_id === id).map((b) => ({ satuan_jual_id: b.s.id, harga: b.harga })) });
    }
    if (dn?.persetujuan_id) this.pakai(c, dn.persetujuan_id, "diskon", h.total, { ...baru, diskon });
    if (m.persetujuan_ongkir_id) this.pakai(c, String(m.persetujuan_ongkir_id), "ongkir", h.total, { ...baru, ongkir });
    if (m.persetujuan_tempo_id) this.pakai(c, String(m.persetujuan_tempo_id), "tempo_lewat", h.total, baru);
    // [rev 3.9] (decision 228) the paper nota's own approval, bound to this entry (no nota_id, this key and customer, number, date)
    if (kertas) {
      this.pakai(c, kertas.persetujuanId, "nota_kertas", h.total,
        { ...baru, nomor_kertas: kertas.nomor, tanggal_kertas: kertas.tanggal });
    }
    // 15. stock in blokir mode: more than the stock on hand of an item (all its lines together) is refused, nothing is written;
    // [rev 3.56] a paper nota, whose sale already happened, is saved with STOK_MINUS, but only on an approval the pemilik of this store decided
    if (toko.stokMinus === "blokir") {
      const butuh = new Map<string, { br: BarangPalsu; q: bigint }>();
      for (const b of baris) butuh.set(b.br.id, { br: b.br, q: (butuh.get(b.br.id)?.q ?? 0n) + b.dasar / 1000n });
      const pendek = [...butuh.values()].filter((x) => x.q > (x.br.stokMilli > 0n ? x.br.stokMilli : 0n));
      const pemutus = kertas ? this.minta.find((x) => x.id === kertas.persetujuanId)?.putusan?.oleh : undefined;
      if (kertas && pendek.length && this.pengguna.find((u) => u.uid === pemutus)?.peran[c.toko] !== "pemilik") {
        throw new Tolak("PERSETUJUAN_SENDIRI_DILARANG", { persetujuan_id: kertas.persetujuanId, jenis_aksi: "nota_kertas", diputuskan_oleh: pemutus, sebab: "stok_kurang",
          baris: pendek.sort((a, z) => (a.br.kode < z.br.kode ? -1 : 1)).map((x) => ({ barang_id: x.br.id, kode: x.br.kode, kurang: teks3(x.q - (x.br.stokMilli > 0n ? x.br.stokMilli : 0n)) })) });
      }
      const kurang = (kertas ? [] : pendek)
        .sort((a, z) => (a.br.id < z.br.id ? -1 : 1))
        .map((x) => ({ barang_id: x.br.id, kode: x.br.kode, butuh: teks3(x.q), ada: teks3(x.br.stokMilli > 0n ? x.br.stokMilli : 0n) }));
      if (kurang.length) throw new Tolak("STOK_TIDAK_CUKUP", { baris: kurang });
    }
    // number
    let nomor: string;
    if (kertas) {
      nomor = kertas.nomor;   // no counter number is used
    } else if (kor) {
      // <old base>-K, then -K2, -K3 (a replacement of a replacement continues the chain)
      const dasar = kor.lama.nomor.replace(/-K[0-9]*$/, "");
      let i = 1;
      do nomor = `${dasar}-K${i === 1 ? "" : i}`; while (this.nota.some((x) => x.toko_id === c.toko && x.nomor === nomor) && ++i);
    } else {
      const yymmdd = c.tanggal.slice(2).replaceAll("-", "");
      const kunciHit = `${c.toko}|${c.tanggal}`;
      const urut = (this.penghitung.get(kunciHit) ?? 0) + 1;
      this.penghitung.set(kunciHit, urut);
      nomor = `${awalanNota(c.toko)}-${yymmdd}-${String(urut).padStart(3, "0")}`;
    }
    const barisStok: MutasiStokPalsu[] = [];
    for (const b of baris) {
      b.br.stokMilli -= b.dasar / 1000n;
      b.br.diubah = c.waktu;
      if (b.dasar / 1000n !== 0n) {
        const x: MutasiStokPalsu = { tokoId: b.br.tokoId, barangId: b.br.id, waktu: c.waktu, jenis: "penjualan", qtyMilli: -(b.dasar / 1000n), hasilOpnameId: null, oleh: c.uid };
        this.mutasiStok.push(x);
        barisStok.push(x);
      }
      if (b.br.stokMilli < 0n) per("STOK_MINUS", { barang_id: b.br.id, kode: b.br.kode });
    }
    const idNota = this.idBaru("a");
    for (const x of barisStok) { x.notaId = idNota; x.notaNomor = nomor; }
    const pbs: PembayaranNota[] = [];
    if (pindahan > 0) {
      pbs.push({ id: this.idBaru("bb"), jenis: "pindahan", metode: "pindahan", jumlah: pindahan, uang_diterima: null, kembalian: null, referensi: null, nota_asal_id: kor!.lama.id });
    }
    // one row per payment, and its money: a cash row into the drawer, a transfer row into the account (5.3 step 20);
    // [rev 3.17] in _nota_json's order: tunai, transfer, tempo, then the carried part (pindahan), set on the nota below
    const urutMetode = (m: string) => ({ tunai: 0, transfer: 1, tempo: 2 } as Record<string, number>)[m] ?? 3;
    for (const p of [...bayarList].sort((x, y) => urutMetode(x.metode) - urutMetode(y.metode))) {
      const terima = p.metode === "tunai" ? (p.uang_diterima ?? p.jumlah) : null;
      pbs.push({
        id: this.idBaru("bb"), jenis: "pada_nota", metode: p.metode as PembayaranNota["metode"], jumlah: p.jumlah,
        uang_diterima: terima, kembalian: terima === null ? null : terima - p.jumlah, referensi: p.metode === "transfer" ? (p.referensi ?? null) : null, nota_asal_id: null,
      });
      if (p.metode === "tunai") this.mutasi.push({ tokoId: c.toko, tempat: "laci", sesiId: sesi!.id, jenis: "penjualan", jumlah: p.jumlah, catatan: nomor, waktu: c.waktu, dibuatOleh: c.nama });
      if (p.metode === "transfer") this.mutasi.push({ tokoId: c.toko, tempat: "rekening", sesiId: null, jenis: "penjualan", jumlah: p.jumlah, catatan: nomor, waktu: c.waktu, dibuatOleh: c.nama });
    }
    const nota: NotaLengkap = {
      id: idNota, nomor, tanggal: kertas?.tanggal ?? c.tanggal, waktu: c.waktu, toko_id: c.toko, asal: kertas ? "kertas" : kor ? "pengganti" : "kasir",
      jenis_nota: m.jenis_nota as NotaLengkap["jenis_nota"],
      kode_transaksi: pajak.pkp ? "04" : null, nomor_kertas: kertas?.nomor ?? null, tanggal_dimasukkan: kertas ? c.tanggal : null, mengganti_nota_id: kor ? kor.lama.id : null, kasir_uid: c.uid, kasir_nama: c.nama,
      toko: { nama_nota: toko.namaNota, alamat: "Jl. Contoh Raya No. 10, Kota Contoh", npwp: pajak.pkp ? "0000000000000000" : null, telepon: "0800-0000-000", rekening_bank: "Bank Contoh 000-000-0000 a.n. " + toko.nama, pkp: pajak.pkp,
        merek: toko.merekCetak, pesan_nota: toko.pesanNota },
      pelanggan_id: pel.id,
      pembeli: pel.id === PELANGGAN_UMUM_ID ? { nama: "Umum", alamat: null, jenis_identitas: null, nomor_identitas: null } : { nama: pel.nama, alamat: pel.alamat, jenis_identitas: pel.jenisIdentitas, nomor_identitas: pel.nomorIdentitas },
      tingkat_harga: tingkat, subtotal: h.subtotal, diskon: h.diskon, ongkir: h.ongkir, total: h.total, harga_jual: h.harga_jual,
      dpp_nilai_lain: h.dpp_nilai_lain, ppn: h.ppn, pembulatan: h.pembulatan, jatuh_tempo: jatuhTempo, pembayaran: [...pbs].sort((x, y) => urutMetode(x.metode) - urutMetode(y.metode)),
      komisi, proyek_id: proyekId,
      baris: h.baris.map((x) => {
        const b = x.jenis_baris === "barang" ? baris[x.no_baris - 1]! : null;
        return {
          no_baris: x.no_baris, jenis_baris: x.jenis_baris, barang_id: b?.br.id ?? null, satuan_jual_id: b?.s.id ?? null, kode_barang: b?.br.kode ?? null,
          nama_barang: b ? b.br.nama : "Ongkos kirim", satuan: b?.s.satuan ?? null, isi: b ? teksTanpa(b.s.isi) : null, qty: x.qty, harga_satuan: x.harga_satuan,
          sumber_harga: b ? (b.hm ? "manual" : "tingkat") : "ongkir", tingkat_dipakai: b && !b.hm ? tingkat : null, bruto: x.bruto, diskon_bagian: x.diskon_bagian,
          jumlah: x.jumlah, harga_jual: x.harga_jual, dpp_nilai_lain: x.dpp_nilai_lain, ppn: x.ppn, pembulatan: x.pembulatan,
        };
      }),
    };
    this.nota.push({ ...structuredClone(nota), kunci: c.kunci, status: "aktif", keranjangId });
    const ac = m.minta_cetak ? this.antre(c, "nota", { notaId: idNota }, m) : null;
    return { nota, antrian_cetak_id: ac };
  }

  /**
   * [rev 3.31] (decision 303) _cek_kembaran_jual, run at the END of a request, after every nota of it has taken its stock (simpan_nota,
   * simpan_keranjang after both parts, koreksi_nota after its one nota; never simpan_nota_kertas). For each distinct item Y on the notas'
   * lines that an item X names as its twin, the request is refused KEMBARAN_MASIH_ADA {baris: [{barang_id, kode}]} (Y's, ascending id) when
   * X's stock is above 0 and at least the smallest active selling unit's isi (times 0.1 for an item that sells fractions), X is active, X's store is active and selling on the nota's date, and, for a Koreksi (`lama` = the old nota), the
   * replacement sells more of Y in base units than the old nota did. A refusal writes nothing (the envelope puts everything back).
   */
  private cekKembaranJual(notas: readonly NotaLengkap[], lama: NotaLengkap | null): void {
    const jual = (n: NotaLengkap) => n.baris.filter((b) => b.jenis_baris === "barang" && b.barang_id);
    const dasarY = (daftar: readonly NotaLengkap[]) => {
      const t = new Map<string, bigint>();
      for (const n of daftar) for (const b of jual(n)) t.set(b.barang_id!, (t.get(b.barang_id!) ?? 0n) + milli(b.qty) * milli(b.isi ?? "1") / 1000n);
      return t;
    };
    const baru = dasarY(notas);
    const dulu = lama ? dasarY([lama]) : null;
    const hasil: { barang_id: string; kode: string }[] = [];
    for (const [yId, qty] of [...baru].sort((a, z) => (a[0] < z[0] ? -1 : 1))) {
      const y = this.barang.find((b) => b.id === yId);
      const x = y ? this.barang.find((b) => b.kembaranId === y.id) : undefined;
      if (!y || !x || !x.aktif) continue;
      if (notas.some((n) => n.asal === "kertas")) continue;
      const tx = this.tokoDari(x.tokoId);
      if (!tx.aktif || notas.some((n) => n.tanggal < tx.mulaiJual)) continue;
      if (dulu && qty <= (dulu.get(yId) ?? 0n)) continue;
      // [rev 3.34] X holds Y back when its stock is above 0 and at least the smallest isi of its active units, times 0.1 for an item that
      // sells fractions (steps of 0.1 unit) and 1 for one that does not; no active unit: never
      const isi = x.satuan.filter((u) => u.aktif).map((u) => milli(u.isi));
      if (isi.length === 0 || x.stokMilli <= 0n) continue;
      const terkecil = isi.reduce((a, z) => (z < a ? z : a));
      if (x.qtyPecahanBoleh ? x.stokMilli * 10n >= terkecil : x.stokMilli >= terkecil) hasil.push({ barang_id: y.id, kode: y.kode });
    }
    if (hasil.length) throw new Tolak("KEMBARAN_MASIH_ADA", { baris: hasil });
  }

  private terimaTempo(c: Ctx, m: M) {
    const n = this.nota.find((x) => x.id === m.nota_id && x.toko_id === c.toko);
    if (!n) throw new Tolak("TAGIHAN_TIDAK_DITEMUKAN");
    if (n.status !== "aktif") throw new Tolak("NOTA_SUDAH_BERAKHIR");
    const sisa = this.sisaTempo(n);
    if (sisa <= 0) throw new Tolak("TAGIHAN_SUDAH_LUNAS");
    const jumlah = Number(m.jumlah);
    if (jumlah > sisa) throw new Tolak("BAYAR_LEBIH_DARI_SISA", { sisa });
    let sesi: SesiPalsu | undefined;
    const terima = m.metode === "tunai" ? Number(m.uang_diterima ?? jumlah) : null;
    if (m.metode === "tunai") {
      if (terima! < jumlah) throw new Tolak("UANG_KURANG");
      sesi = this.sesiTerbuka(c.toko);
      if (!sesi) throw new Tolak("SESI_KAS_BELUM_DIBUKA");
      if (sesi.tanggal < c.tanggal) throw new Tolak("SESI_KAS_HARI_LALU", { tanggal: sesi.tanggal });
    }
    const p: PelunasanPalsu = {
      id: this.idBaru("bb"), tokoId: c.toko, notaId: n.id, metode: String(m.metode), jumlah, uangDiterima: terima,
      kembalian: terima === null ? null : terima - jumlah, referensi: m.metode === "transfer" ? ((m.referensi as string) ?? null) : null,
      tanggal: c.tanggal, waktu: c.waktu, kasirUid: c.uid, kasirNama: c.nama,
    };
    this.pelunasan.push(p);
    this.mutasi.push({ tokoId: c.toko, tempat: sesi ? "laci" : "rekening", sesiId: sesi?.id ?? null, jenis: "pelunasan_tempo", jumlah, catatan: n.nomor, waktu: c.waktu, dibuatOleh: c.nama });
    const ac = m.minta_cetak ? this.antre(c, "kwitansi", { pembayaranId: p.id }, m) : null;
    return { pembayaran: { id: p.id, sisa_sesudah: sisa - jumlah }, kwitansi: this.kwitansi(p.id), antrian_cetak_id: ac };
  }

  /** _kwitansi_json: the receipt of a pelunasan from stored rows (the nota's snapshot and the payments up to it). */
  private kwitansi(idBayar: string): Kwitansi | null {
    const p = this.pelunasan.find((x) => x.id === idBayar);
    const n = p ? this.nota.find((x) => x.id === p.notaId) : undefined;
    if (!p || !n) return null;
    const tagihan = n.pembayaran.filter((x) => x.jenis === "pada_nota" && x.metode === "tempo").reduce((a, x) => a + x.jumlah, 0);
    const sebelum = this.pelunasan.slice(0, this.pelunasan.indexOf(p)).filter((x) => x.notaId === n.id).reduce((a, x) => a + x.jumlah, 0);
    const { nama_nota, alamat, npwp, telepon, rekening_bank, merek } = n.toko;
    return {
      pembayaran_id: p.id, toko_id: p.tokoId, tanggal: p.tanggal, waktu: p.waktu, kasir_uid: p.kasirUid, kasir_nama: p.kasirNama,
      metode: p.metode, jumlah: p.jumlah, uang_diterima: p.uangDiterima, kembalian: p.kembalian, referensi: p.referensi,
      nota_id: n.id, piutang_awal_id: null, nomor: n.nomor, tanggal_dokumen: n.tanggal, jatuh_tempo: n.jatuh_tempo,
      pelanggan_id: n.pelanggan_id, pembeli_nama: n.pembeli.nama, toko: { nama_nota, alamat, npwp, telepon, rekening_bank, merek: merek ?? null },
      tagihan, sisa_sebelum: tagihan - sebelum, sisa_sesudah: tagihan - sebelum - p.jumlah,
    };
  }

  /** The count-link function needs no sign-in (7.6): neither call reads the fake's user. */
  bukaTautanHitung(kode: string, perangkat: string) {
    return this.hitung.buka(kode, perangkat);
  }
  kirimTautanHitung(m: MasukanKirimTautan) {
    return this.hitung.kirim(m);
  }
  bacaBarisHitung(kode: string, perangkat: string, baris: string[]) {
    return this.hitung.bacaBaris(kode, perangkat, baris);
  }

  /** [rev 3.23] (decision 294) pinPos `atur` + simpan_pin (2.3.5 "Setting a PIN"): own PIN for kasir, kasir_senior and
   *  pemilik; another member's only by a pemilik of the envelope store, for an active member of that store, and
   *  only when the caller is pemilik of every store where the target is a member. Same key = the first answer. */
  private readonly pinKunci = new Map<string, Jawaban>();
  async aturPin(x: { toko: string; kunci: string; pin: string; pengguna_uid?: string }): Promise<Jawaban> {
    this.jaringan();
    const saya = this.saya();
    const amplop = (ok: boolean, kode: string, rincian: M | null = null, ulangan = false): Jawaban => ({
      ok, kode, pesan: PESAN_KODE[kode] ?? kode, aksi: "simpan_pin", kunci: x.kunci, ulangan, ref_galat: null, data: (ok ? { pin: { pengguna_uid: x.pengguna_uid ?? saya.uid } } : null) as never, rincian, peringatan: [],
    });
    if (!/^[0-9]{6}$/.test(x.pin)) throw new GalatTransport("MUATAN_TIDAK_VALID", "invalid-argument", null);
    const lama = this.pinKunci.get(x.kunci);
    if (lama) return { ...lama, ulangan: true };
    const peran = saya.peran[x.toko];
    if (!peran) return amplop(false, "BUKAN_ANGGOTA");
    if (peran === "konsultan" || peran === "admin") return amplop(false, "PERAN_TIDAK_BOLEH");   // simpan_pin: J only (0200)
    let tujuan = saya;
    if (x.pengguna_uid !== undefined && x.pengguna_uid !== saya.uid) {
      if (peran !== "pemilik") return amplop(false, "UBAH_KHUSUS_PEMILIK", { kolom: "pengguna_uid" });
      const t = this.pengguna.find((u) => u.uid === x.pengguna_uid);
      if (!t || !t.peran[x.toko] || Object.keys(t.peran).some((id) => saya.peran[id] !== "pemilik")) {
        return amplop(false, "BUKAN_ANGGOTA", { pengguna_uid: x.pengguna_uid });
      }
      tujuan = t;
    }
    tujuan.pin = x.pin;
    const j = amplop(true, "OK");
    this.pinKunci.set(x.kunci, j);
    return j;
  }
  async putuskanPersetujuan(x: MasukanPutusan) {
    this.jaringan();
    const asker = this.saya();
    const amplop = (ok: boolean, kode: string, data: unknown, rincian: M | null = null): Jawaban<never> => ({
      ok, kode, pesan: PESAN_KODE[kode] ?? kode, aksi: "putuskan_persetujuan", kunci: x.kunci, ulangan: false, ref_galat: null, data: data as never, rincian, peringatan: [],
    });
    let penyetuju: PenggunaPalsu | undefined;
    if (x.cara === "ponsel") penyetuju = asker;
    else {
      penyetuju = this.pengguna.find((u) => u.uid === x.penyetuju_uid);
      if (!penyetuju || (penyetuju.peran[x.toko] !== "kasir_senior" && penyetuju.peran[x.toko] !== "pemilik")) return amplop(false, "BUKAN_ANGGOTA", null);
      if (penyetuju.pin !== x.pin) return amplop(true, "OK", { cocok: false, terkunci: false });
    }
    const peran = penyetuju.peran[x.toko];
    if (peran !== "kasir_senior" && peran !== "pemilik") return amplop(false, "PERAN_TIDAK_BOLEH", null);
    const r = this.minta.find((m) => m.id === x.permintaan_id && m.tokoId === x.toko);
    if (!r) return amplop(false, "PERSETUJUAN_TIDAK_DITEMUKAN", null);
    if (r.putusan) return amplop(false, "PERSETUJUAN_SUDAH_DIPUTUSKAN", null);
    if (r.kedaluwarsa < this.sekarang().getTime()) return amplop(false, "PERSETUJUAN_KEDALUWARSA", null);
    // [rev 3.8] only the owner decides the purchase kinds; [rev 3.49] and 'biaya' (decision 344) and 'pindah_uang' (decision 348)
    // [rev 3.51] and 'gaji' (decision 379)
    if (([...JENIS_PERSETUJUAN_PEMBELIAN, "biaya", "pindah_uang", "gaji"] as readonly string[]).includes(r.jenisAksi) && peran !== "pemilik") {
      return amplop(false, "PERAN_TIDAK_BOLEH", null, { jenis_aksi: r.jenisAksi, peran, toko_id: x.toko });
    }
    const sendiri = penyetuju.uid === r.dimintaOleh;
    if (x.keputusan === "disetujui") {
      if (r.jenisAksi === "tempo_lewat" && !x.catatan?.trim()) return amplop(false, "ALASAN_WAJIB", null, { kolom: "catatan" });
      // As the database (4.5 putuskan_persetujuan): the senior limit, then the self-approval rules
      const batasSenior = this.tokoLain[x.toko]!.batasPersetujuanSenior;
      if (peran === "kasir_senior" && (r.nilaiBanding ?? 0) > batasSenior) {
        return amplop(false, "BATAS_PERSETUJUAN_LEWAT", null, { nilai_banding: r.nilaiBanding, batas: batasSenior });
      }
      // [rev 3.9] (decision 229) a stock adjustment is decided by the owner only
      if (r.jenisAksi === "penyesuaian_stok" && peran !== "pemilik") return amplop(false, "PERSETUJUAN_SENDIRI_DILARANG", null, { jenis_aksi: r.jenisAksi });
      const nota = r.notaId ? this.nota.find((n) => n.id === r.notaId) : undefined;
      const tampil = Number(((r.rincian as M).pengganti as M | undefined)?.total_tampil ?? 0);
      if (sendiri && peran === "kasir_senior" && (
        (r.jenisAksi === "batalkan" && nota && this.dibayar(nota) > 0)
        || (r.jenisAksi === "koreksi" && nota && tampil - this.dibayar(nota) < 0)
        || (r.jenisAksi === "kas_keluar" && (r.nilaiBanding ?? 0) > this.tokoLain[x.toko]!.batasKasKeluarBebas))) {
        return amplop(false, "PERSETUJUAN_SENDIRI_DILARANG", null, { jenis_aksi: r.jenisAksi });
      }
      if (sendiri && x.cara === "ponsel") return amplop(false, "PERSETUJUAN_SENDIRI_DILARANG", null, { jenis_aksi: r.jenisAksi, cara: x.cara });
    }
    r.putusan = { keputusan: x.keputusan, oleh: penyetuju.uid, cara: x.cara };
    return amplop(true, "OK", { cocok: x.cara === "pin_di_kasir" ? true : undefined, putusan: { id: this.idBaru("9"), sendiri } });
  }
}


const teksTanpa = (isi: string): string => `${isi.split(".")[0]}.${((isi.split(".")[1] ?? "") + "000").slice(0, 3)}`;
