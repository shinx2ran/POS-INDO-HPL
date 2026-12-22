// The one data layer the screens talk to (proposal: "the screens never call SQL Connect themselves").
// Two implementations: `firebase.ts` (Firebase Auth, SQL Connect operations of dataconnect/connector,
// the functions aksiPos and pinPos) and `palsu.ts` (an in-memory fake used by the UI tests, the
// Playwright smoke test and demos). Switching the route (7.5) or the backend changes only this layer.
import type { HasilBacaBaris, Jawaban } from "@pos/kontrak";
import type { AsetTetap, Pinjaman, SaldoAwal } from "./keuangan.ts";
import type { MutasiKasKantorBaris, SaldoKasKantor } from "./kas-kantor.ts";
import type { BiayaKantorBaris, KategoriBiaya } from "./biaya.ts";
import type { FilterPo, PoDetail, PoRingkas } from "./po.ts";
import type { Karyawan, SlipGaji } from "./gaji.ts";
import type { HasilBukaTautan, HasilKirimTautan, MasukanKirimTautan } from "./hitung.ts";
import type { BarisRiwayatStok, BarisTinjau, DataHitungPc, HasilBuatTautan, MasukanBuatTautan, OpnameRingkas, TautanOpnameBaris } from "./opname.ts";
import type {
  BarisHarian,
  BarisBayarKomisi,
  BarisKomisiBelumDibayar,
  BarisKomisiMargin,
  BarisKomisiNota,
  BarisSaldoKomisi,
  BarisMargin,
  BarisPenjualan,
  BarisPiutang,
  BarisStok,
  BarisStokBulan,
  BarisStokBulanNilai,
  BarisStokNilai,
  FilterHarian,
  FilterBayarKomisi,
  FilterKomisiMargin,
  FilterKomisiNota,
  FilterMargin,
  FilterPenjualan,
  FilterPiutang,
  FilterStok,
  FilterStokBulan,
  BarisKeputusanPpn,
  BarisOngkir,
  BarisOpname,
  BarisOpnameBaris,
  BarisOpnameNilai,
  BarisPembelian,
  BarisPembelianBaris,
  BarisPengeluaran,
  BarisPerluKeputusan,
  BarisPpnMasukan,
  BarisCekFaktur,
  FilterCekFaktur,
  FilterKeputusanPpn,
  FilterOngkir,
  FilterOpname,
  FilterOpnameBaris,
  FilterPembelian,
  FilterPembelianBaris,
  FilterPengeluaran,
  FilterPengeluaranNilai,
  FilterPpnMasukan,
} from "./jenis-laporan.ts";
import type {
  AntrianCetak,
  BarisKatalog,
  BiayaTerakhirBarang,
  BarisRiwayat,
  BarisAudit,
  Galat,
  KasPembelianTunai,
  CatatanCoretax,
  KartuStokBaris,
  TugasCoretax,
  KeadaanLaci,
  MutasiSesiKasBaris,
  SesiKasTutup,
  NotaDitahan,
  NotaLengkap,
  PelangganToko,
  ProyekToko,
  PembayaranSupplierBaris,
  PembelianDetail,
  PembelianNomor,
  PajakKasirBaris,
  PengaturanPajakBaris,
  PengaturanTokoBaris,
  Penyetuju,
  Persetujuan,
  SaldoSupplier,
  Saya,
  SlipAksi,
  Supplier,
  Tagihan,
  TagihanSupplier,
  AnggotaToko,
} from "./jenis.ts";

export interface PenggunaAuth {
  uid: string;
  email: string | null;
}

/** A call whose outcome is unknown (transport error, GraphQL error, HttpsError: 6.3 rule 2). */
export class GalatTransport extends Error {
  /** HTTP-like status when known (401/403 mean "Masuk ulang", 6.3 rule 5). */
  readonly status: number | null;
  readonly kode: string;
  constructor(pesan: string, kode = "TRANSPORT", status: number | null = null) {
    super(pesan);
    this.name = "GalatTransport";
    this.kode = kode;
    this.status = status;
  }
  get perluMasukUlang(): boolean {
    return this.status === 401 || this.status === 403 || this.kode === "unauthorized" || this.kode === "unauthenticated";
  }
}

/** A refused sign-in, with a device text code. */
export class GalatMasuk extends Error {
  readonly kode: "SANDI_SALAH" | "TERLALU_SERING" | "TIDAK_ADA_KONEKSI" | "LAIN";
  constructor(kode: GalatMasuk["kode"], pesan: string) {
    super(pesan);
    this.name = "GalatMasuk";
    this.kode = kode;
  }
}

/** The payload of the PIN function's approval decision. */
export interface MasukanPutusan {
  toko: string;
  kunci: string;
  permintaan_id: string;
  keputusan: "disetujui" | "ditolak";
  cara: "pin_di_kasir" | "ponsel";
  catatan: string | null;
  /** pin_di_kasir: the approver chosen at the till and the PIN they typed */
  penyetuju_uid?: string;
  pin?: string;
}

export interface Adapter {
  readonly jenis: "firebase" | "palsu";
  // Sign-in (7.1)
  pantauMasuk(cb: (u: PenggunaAuth | null) => void): () => void;
  /** [rev 3.54] The uid whose name the next request would carry, now; null = nobody is signed in. */
  penggunaKini(): string | null;
  masuk(email: string, sandi: string): Promise<void>;
  /** Firebase's password-reset e-mail; the same answer whether or not the address has an account. */
  lupaSandi(email: string): Promise<void>;
  keluar(): Promise<void>;
  /** [rev 3.7] The lock screen: the signed-in user's own password again (re-authentication, no new session).
   *  Throws GalatMasuk as masuk does. */
  bukaKunci(sandi: string): Promise<void>;
  // Reads (8.2)
  siapaSaya(): Promise<Saya | null>;
  katalogKasir(toko: string, batas: number, lewati: number): Promise<BarisKatalog[]>;
  katalogKasirSejak(toko: string, sejak: string, batas: number): Promise<BarisKatalog[]>;
  /** [rev 3.19] BiayaTerakhirBarang (class pemilik): each item's latest layer cost, paged in barangId order; an item without a layer has no row. */
  biayaTerakhirBarang(toko: string, batas: number, lewati: number): Promise<BiayaTerakhirBarang[]>;
  /** The store's active customers whose name or code holds `cari`, ignoring case ([rev 3.54] CariPelanggan), by name. */
  daftarPelanggan(toko: string, cari: string, batas: number, lewati: number): Promise<PelangganToko[]>;
  /** [rev 3.54] (decision 407) CariPenerimaKomisi: who may be named for a commission (active, never Umum or internal), the regular
   *  commission tukang first, then by name; `cari` as daftarPelanggan. */
  cariPenerimaKomisi(toko: string, cari: string, batas: number, lewati: number): Promise<PelangganToko[]>;
  /** [rev 3.7] One customer of the store by id, active or not (PelangganById); null when the store has none. */
  pelangganById(toko: string, id: string): Promise<PelangganToko | null>;
  /**
   * [rev 3.52] (decision 385) DaftarProyek: the store's picker of projects, paged in name order. `aktif` true (the default) hides the inactive
   * ones, null lists all; `tukang` narrows to one tukang's projects; [rev 3.54] `tukangAktif` true hides those whose tukang may not be named
   * on a nota now. `cari` (project, tukang or house owner) ignores case.
   */
  daftarProyek(toko: string, cari: string, batas: number, lewati: number,
    opsi?: { tukang?: string | null; aktif?: boolean | null; tukangAktif?: boolean | null }): Promise<ProyekToko[]>;
  /** [rev 3.52] One project by id, active or not (a Koreksi or a held cart names it); null when there is none. */
  proyekById(toko: string, id: string): Promise<ProyekToko | null>;
  notaById(toko: string, id: string): Promise<NotaLengkap | null>;
  notaByKunci(toko: string, kunci: string): Promise<NotaLengkap[]>;
  notaByNomor(toko: string, nomor: string): Promise<NotaLengkap | null>;
  riwayat(toko: string, dari: string, sampai: string, batas: number, lewati: number): Promise<BarisRiwayat[]>;
  riwayatHariIni(toko: string, batas: number, lewati: number): Promise<BarisRiwayat[]>;
  /** [rev 3.35] The list row of one nota of any date (null: no such nota, or not this user's to open). */
  riwayatNota(toko: string, notaId: string): Promise<BarisRiwayat | null>;
  tagihanPelanggan(toko: string, pelanggan: string): Promise<Tagihan[]>;
  sesiKasAktif(toko: string): Promise<KeadaanLaci>;
  /** [rev 3.25] SesiKasTutup (pemilik): closed drawer sessions with tanggal in dari..sampai (YYYY-MM-DD, WIB), newest closing first. */
  sesiKasTutup(toko: string, dari: string, sampai: string, batas: number, lewati: number): Promise<SesiKasTutup[]>;
  /** [rev 3.25] MutasiSesiKas (pemilik): the drawer rows of one session, in time order. */
  mutasiSesiKas(toko: string, sesi: string): Promise<MutasiSesiKasBaris[]>;
  /** [rev 3.45] (decision 325) DaftarAsetTetap (pemilik): the store's fixed assets, oldest acquisition first (AsetTetapToko). */
  daftarAsetTetap(toko: string): Promise<AsetTetap[]>;
  /** [rev 3.45] DaftarPinjaman (pemilik): the store's loans with their balance (`sisa`), running loans first (PinjamanToko). */
  daftarPinjaman(toko: string): Promise<Pinjaman[]>;
  /** [rev 3.45] SaldoAwalNeraca (pemilik): the highest version of the store's opening position with its lines, null when none (SaldoAwalNeracaToko). */
  saldoAwalNeraca(toko: string): Promise<SaldoAwal | null>;
  // [rev 3.49] (decisions 341, 347) The back office's own money (class admin: the owner, or the admin where the store's admin_penuh is on)
  /** SaldoKasKantor (VSaldoKas): the office cash balance; a store without kas rows reads saldo 0. */
  saldoKasKantor(toko: string): Promise<SaldoKasKantor>;
  /** MutasiKasKantor: the store's kas rows with tanggal in dari..sampai (YYYY-MM-DD, WIB), newest first. */
  mutasiKasKantor(toko: string, dari: string, sampai: string, batas: number, lewati: number): Promise<MutasiKasKantorBaris[]>;
  /** BiayaKantor (VBiaya): the 'biaya' and 'kas_keluar_lain' rows on kas and rekening with tanggal in dari..sampai, newest first. */
  biayaKantor(toko: string, dari: string, sampai: string, batas: number, lewati: number): Promise<BiayaKantorBaris[]>;
  /** KategoriBiayaToko: the store's expense categories, active and switched off, by urutan then nama. */
  kategoriBiayaToko(toko: string): Promise<KategoriBiaya[]>;
  /** [rev 3.27] The Coretax records of a nota, newest first (read from the nota's events). */
  catatanCoretax(toko: string, notaId: string): Promise<CatatanCoretax[]>;
  /** [rev 3.27] TugasCoretax (pemilik): the Coretax tasks of the store; `selesai` null reads both, open ones first, newest opened first. */
  tugasCoretax(toko: string, selesai: boolean | null, batas: number, lewati: number): Promise<TugasCoretax[]>;
  /** [rev 3.25] KartuStok (pemilik): the stock movements of one item, newest first. */
  kartuStok(toko: string, barang: string, batas: number, lewati: number): Promise<KartuStokBaris[]>;
  antrianCetak(toko: string): Promise<AntrianCetak[]>;
  persetujuanMenunggu(toko: string): Promise<Persetujuan[]>;
  penyetuju(toko: string): Promise<Penyetuju[]>;
  /** NamaAnggota (class pemilik): uid and name of every member of the store, active or not, for the audit log. */
  namaAnggota(toko: string): Promise<{ uid: string; nama: string }[]>;
  /** [rev 3.24] (decision 295) NamaAnggota with the role and the two active flags (pemilik): the members of the store, on or off. */
  anggotaToko(toko: string): Promise<AnggotaToko[]>;
  daftarGalat(toko: string, dari: string, sampai: string): Promise<Galat[]>;
  /** LogAudit (class pemilik): audit rows of the store and of no store, newest first, filtered to these tables. */
  logAudit(toko: string, dari: string, sampai: string, tabel: string[], batas: number, lewati: number): Promise<BarisAudit[]>;
  notaDitahan(toko: string): Promise<NotaDitahan[]>;
  jawabanAksi(toko: string, kunci: string): Promise<SlipAksi[]>;
  // Supplier and Pembelian (8.2 class pembelian: pemilik, and kasir_senior while pembelian_oleh_senior is on)
  /** PersetujuanMenungguPemilik (class pemilik): the kinds only pemilik decides (purchases, freight, payments). */
  persetujuanMenungguPemilik(toko: string): Promise<Persetujuan[]>;
  daftarSupplier(toko: string, cari: string, batas: number, lewati: number): Promise<Supplier[]>;
  /** [rev 3.53] (decision 396) PajakKasir: the store's tax rows as the till needs them, oldest first; every selling role may read it. */
  pajakKasir(toko: string): Promise<PajakKasirBaris[]>;
  /** [rev 3.8] PengaturanPajakToko: the store's tax rows, oldest first. */
  pengaturanPajak(toko: string): Promise<PengaturanPajakBaris[]>;
  /** [rev 3.23] PengaturanToko (class pemilik): the store's settings row; null when the store row is not there. */
  pengaturanToko(toko: string): Promise<PengaturanTokoBaris | null>;
  /** [rev 3.8] DaftarPembelian: every bill of the store whose document date is in [dari, sampai]. */
  daftarPembelian(toko: string, dari: string, sampai: string, batas: number, lewati: number): Promise<TagihanSupplier[]>;
  pembelianById(toko: string, id: string): Promise<PembelianDetail | null>;
  /** nomorKunci = lower(trim(nomor_nota)) */
  pembelianByNomor(toko: string, supplier: string, nomorKunci: string): Promise<PembelianNomor[]>;
  kasPembelianTunai(toko: string, dari: string): Promise<KasPembelianTunai[]>;
  tagihanSupplier(toko: string, supplier: string): Promise<TagihanSupplier[]>;
  /** [rev 3.8] TagihanSupplierSemua (decision 225): every bill of the supplier, settled ones included, newest first. */
  tagihanSupplierSemua(toko: string, supplier: string): Promise<TagihanSupplier[]>;
  saldoSupplier(toko: string): Promise<SaldoSupplier[]>;
  /** [rev 3.8] DaftarPembayaranSupplier: payments and reversals from `dari`, newest first. */
  daftarPembayaranSupplier(toko: string, dari: string): Promise<PembayaranSupplierBaris[]>;
  // [rev 3.50] (decision 356) The purchase orders (class pembelian: VPo, VPoBaris)
  /** DaftarPo: the store's POs dated f.dari..f.sampai (YYYY-MM-DD), optionally of one status, newest first (tanggal, nomor DESC). */
  daftarPo(toko: string, f: FilterPo, batas: number, lewati: number): Promise<PoRingkas[]>;
  /** DetailPo: one PO of the store with the letterhead of the print and its lines (ordered, received, open); null when the store has none. */
  detailPo(toko: string, id: string): Promise<PoDetail | null>;
  /** PoMenunggu: the store's POs waiting for the owner's decision, oldest first (at most 100). */
  poMenunggu(toko: string): Promise<PoRingkas[]>;
  // [rev 3.51] (decision 376) The payroll (class penggajian: the owner, or ANY admin member of the store, also where admin_penuh is off)
  /** DaftarKaryawan: every employee of the store, active first, then by name (at most 500). */
  daftarKaryawan(toko: string): Promise<Karyawan[]>;
  /** SlipGajiPeriode (VSlipGaji): every slip of the store for one period 'YYYY-MM', every status, by employee name (at most 500). */
  slipGajiPeriode(toko: string, periode: string): Promise<SlipGaji[]>;
  /** DetailSlipGaji: one slip of the store with the letterhead of the print; null when the store has none. */
  detailSlipGaji(toko: string, id: string): Promise<SlipGaji | null>;
  // Reports (8.4). Class laporan (pemilik, or any member while the store's laporanPemilikSaja is false); the
  // …Nilai and Margin reads are pemilik only. Paged by batas/lewati; the screen reads 1000 at a time.
  laporanStok(toko: string, f: FilterStok, batas: number, lewati: number): Promise<BarisStok[]>;
  laporanStokNilai(toko: string, f: FilterStok, batas: number, lewati: number): Promise<BarisStokNilai[]>;
  stokAkhirBulan(toko: string, f: FilterStokBulan, batas: number, lewati: number): Promise<BarisStokBulan[]>;
  stokAkhirBulanNilai(toko: string, f: FilterStokBulan, batas: number, lewati: number): Promise<BarisStokBulanNilai[]>;
  laporanPenjualan(toko: string, f: FilterPenjualan, batas: number, lewati: number): Promise<BarisPenjualan[]>;
  penjualanHarian(toko: string, f: FilterHarian, batas: number, lewati: number): Promise<BarisHarian[]>;
  /** [rev 3.52] (decision 385) KomisiNota (class pemilik): the notas naming a commission recipient or a project, by the nota's date, paged in date and number order. */
  komisiNota(toko: string, f: FilterKomisiNota, batas: number, lewati: number): Promise<BarisKomisiNota[]>;
  /** [rev 3.53] (decisions 389-392) BayarKomisi (class pemilik): the commission payments dated in the range with their PPh 21 and status, paged in date order. */
  bayarKomisi(toko: string, f: FilterBayarKomisi, batas: number, lewati: number): Promise<BarisBayarKomisi[]>;
  /** [rev 3.54] (decision 404) KomisiMargin (class pemilik): the commission rows dated in the range, by date, direction and number. */
  komisiMargin(toko: string, f: FilterKomisiMargin, batas: number, lewati: number): Promise<BarisKomisiMargin[]>;
  /** [rev 3.54] (decision 406) KomisiBelumDibayar (every selling role, never admin): who is still owed, the newest nota first. */
  komisiBelumDibayar(toko: string, batas: number, lewati: number): Promise<BarisKomisiBelumDibayar[]>;
  /** [rev 3.53] (decision 389) SaldoKomisi (class pemilik): the commission balance per recipient of the store (may be negative), paged by name. */
  saldoKomisi(toko: string, penerima: string | null, batas: number, lewati: number): Promise<BarisSaldoKomisi[]>;
  penjualanMargin(toko: string, f: FilterMargin, batas: number, lewati: number): Promise<BarisMargin[]>;
  piutangUmur(toko: string, f: FilterPiutang, batas: number, lewati: number): Promise<BarisPiutang[]>;
  // Reports, second half (8.4). Class pembelian (pemilik; kasir_senior while pembelianOlehSenior): the purchase reads.
  // Class pajak (pemilik; konsultan while the store is not laporanPemilikSaja): ppnMasukan. Class laporan: the
  // staff pengeluaran and opname reads. Owner only: perluKeputusanPpn, laporanPengeluaranNilai, laporanOpnameNilai.
  laporanPembelian(toko: string, f: FilterPembelian, batas: number, lewati: number): Promise<BarisPembelian[]>;
  laporanPembelianBaris(toko: string, f: FilterPembelianBaris, batas: number, lewati: number): Promise<BarisPembelianBaris[]>;
  laporanOngkir(toko: string, f: FilterOngkir, batas: number, lewati: number): Promise<BarisOngkir[]>;
  laporanKeputusanPpn(toko: string, f: FilterKeputusanPpn, batas: number, lewati: number): Promise<BarisKeputusanPpn[]>;
  ppnMasukan(toko: string, f: FilterPpnMasukan, batas: number, lewati: number): Promise<BarisPpnMasukan[]>;
  /** [rev 3.48] CekFaktur (class pajak; the admin where adminPenuh): the faktur check rows, posting date in [dari, sampai], ordered by date then number. */
  cekFaktur(toko: string, f: FilterCekFaktur, batas: number, lewati: number): Promise<BarisCekFaktur[]>;
  /** Purchases and freight bills together, at most 500 of each (the query has no paging). */
  perluKeputusanPpn(toko: string): Promise<BarisPerluKeputusan[]>;
  laporanPengeluaran(toko: string, f: FilterPengeluaran, batas: number, lewati: number): Promise<BarisPengeluaran[]>;
  laporanPengeluaranNilai(toko: string, f: FilterPengeluaranNilai, batas: number, lewati: number): Promise<BarisPengeluaran[]>;
  laporanOpname(toko: string, f: FilterOpname, batas: number, lewati: number): Promise<BarisOpname[]>;
  laporanOpnameBaris(toko: string, f: FilterOpnameBaris, batas: number, lewati: number): Promise<BarisOpnameBaris[]>;
  laporanOpnameNilai(toko: string, f: FilterOpnameBaris, batas: number, lewati: number): Promise<BarisOpnameNilai[]>;
  // The owner's stock counts (4.9, 8.2 class pemilik): the counts, one count's review and its links.
  daftarOpname(toko: string, batas: number, lewati: number): Promise<OpnameRingkas[]>;
  tinjauOpname(toko: string, opname: string): Promise<BarisTinjau[]>;
  /** [rev 3.13] (decision 280) Each review item's stock history since its base (pemilik), ascending barangId. */
  riwayatStokOpname(toko: string, opname: string): Promise<BarisRiwayatStok[]>;
  tautanOpname(toko: string, opname: string): Promise<TautanOpnameBaris[]>;
  /** [rev 3.21] (decision 291) HitungPc (any member): the running count, the items to count (never a stock or a cost) and the caller's own PC calls. */
  hitungPc(toko: string): Promise<DataHitungPc>;
  // Writes: one transport call, no retry (kirim.ts retries). Throws GalatTransport when the outcome is unknown.
  aksiSekali(aksi: string, toko: string, kunci: string, muatan: Record<string, unknown>): Promise<Jawaban>;
  /** The PIN function (pinPos): decides an approval request after checking the approver (7.4). */
  putuskanPersetujuan(m: MasukanPutusan): Promise<Jawaban<{ putusan?: { id: string; sendiri: boolean }; terkunci?: boolean; cocok?: boolean }>>;
  /** [rev 3.23] (decision 294) The PIN function's method `atur` (2.3.5 "Setting a PIN"): the caller's own PIN, or with
   *  pengguna_uid another member's (the database decides who may). One transport call, no retry: the screen
   *  resends under the same key. Throws GalatTransport when the outcome is unknown (kode "resource-exhausted" =
   *  the function's throttle). The PIN is never kept or logged by an adapter. */
  aturPin(m: { toko: string; kunci: string; pin: string; pengguna_uid?: string }): Promise<Jawaban>;
  /** The signed-in function buatTautanHitung (7.6): makes the code, files buat_tautan_hitung with only its hash and
   *  returns the link once. One transport call, no retry (kirimBuatTautan resends the same key). */
  buatTautanHitung(m: MasukanBuatTautan): Promise<HasilBuatTautan>;
  // The count-link function (tautanHitung, 7.6): the one door without a sign-in, so neither call needs a user.
  // One transport call each, no retry (the page resends with the same key). A refusal comes back as a Jawaban;
  // throws GalatTransport when the outcome is unknown, and GalatTransport(kode "resource-exhausted", "SIBUK")
  // when the function's throttle says wait.
  bukaTautanHitung(kode: string, perangkat: string): Promise<HasilBukaTautan>;
  kirimTautanHitung(m: MasukanKirimTautan): Promise<HasilKirimTautan>;
  /** The count assistant (bacaBarisHitung, 4.9 decisions 277 and 278): the lines the page could not read, with the link's
   *  code and the device secret (the link is the permission). At most 20 lines of 300 characters. An answer is
   *  proposals only; a refusal is `{ok: false, kode}`. Throws GalatTransport when the call fails; the page then keeps
   *  the lines "belum terbaca". One transport call, no retry. */
  bacaBarisHitung(kode: string, perangkat: string, baris: string[]): Promise<HasilBacaBaris>;
}
