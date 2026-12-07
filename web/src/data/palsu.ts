// The fake backend: an in-memory stand-in for the database routines and reads, used by the UI tests,
// the Playwright smoke test (build mode "palsu") and demos. It follows the routines' rules closely
// enough to drive every screen (envelope, idempotent replay, refusals as data, the simpan_nota checks
// of 5.3 that a cashier meets), but it is NOT the authority: the real rules live in the database.
// All data here is invented (no real item, customer or user).
import { hitungNota, type PajakHitungNota } from "@pos/hitung";
import { type Jawaban, PESAN_KODE, type Peran } from "@pos/kontrak";
import { type Adapter, GalatMasuk, GalatTransport, type MasukanPutusan, type PenggunaAuth } from "./adapter.ts";
import {
  type AntrianCetak,
  type BarisKatalog,
  type BarisRiwayat,
  type Galat,
  type MutasiLaci,
  type NotaDitahan,
  type NotaLengkap,
  PELANGGAN_UMUM_ID,
  type PelangganToko,
  type PembayaranKwitansi,
  type PembayaranNota,
  type Persetujuan,
  type SesiKas,
  type Tagihan,
  type TingkatHarga,
  type Toko,
} from "./jenis.ts";
import { tanggalWib } from "./waktu.ts";

type M = Record<string, unknown>;

interface PenggunaPalsu {
  uid: string;
  email: string;
  sandi: string;
  nama: string;
  pin: string | null;
  peran: Record<string, Peran>; // toko id -> peran
}

interface SatuanPalsu {
  id: string;
  satuan: string;
  isi: string;
  urutan: number;
  harga: Partial<Record<TingkatHarga, number>>;
  aktif: boolean;
}

interface BarangPalsu {
  id: string;
  tokoId: string;
  kode: string;
  nama: string;
  kategori: string;
  satuanDasar: string;
  tebalMm: string | null;
  ukuranLembar: string | null;
  stokMilli: bigint;
  stokMinimum: string | null;
  qtyPecahanBoleh: boolean;
  namaToqoo: string | null;
  aktif: boolean;
  satuan: SatuanPalsu[];
  diubah: string;
}

interface PelangganPalsu {
  id: string;
  kode: string;
  nama: string;
  alamat: string | null;
  telepon: string | null;
  jenisIdentitas: string | null;
  nomorIdentitas: string | null;
  jenisNotaBiasa: "eceran" | "faktur_pajak";
  terimaKomisi: boolean;
  syarat: Record<string, { tingkat: TingkatHarga; tempoBoleh: boolean; limit: number; hari: number }>;
}

interface MintaPalsu {
  id: string;
  tokoId: string;
  jenisAksi: string;
  notaId: string | null;
  nilaiBanding: number | null;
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
}

interface MutasiPalsu extends MutasiLaci {
  tokoId: string;
  tempat: "laci" | "rekening";
  sesiId: string | null;
}

interface PelunasanPalsu extends PembayaranKwitansi {
  tokoId: string;
  notaId: string | null;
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

class Tolak extends Error {
  readonly kode: string;
  readonly rincian: M | null;
  constructor(kode: string, rincian: M | null = null) {
    super(kode);
    this.kode = kode;
    this.rincian = rincian;
  }
}

export const CV = "0c0f0000-0000-4000-8000-0000000000c1";
export const TOKO2 = "0c0f0000-0000-4000-8000-0000000000c2";

const PAJAK: Record<string, PajakHitungNota> = {
  [CV]: { pkp: true, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 1200, dpp_pembilang: 11, dpp_penyebut: 12, dasar_ppn_faktur: "per_baris", dasar_ppn_eceran: "total" },
  [TOKO2]: { pkp: false, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 1200, dpp_pembilang: 11, dpp_penyebut: 12, dasar_ppn_faktur: "per_baris", dasar_ppn_eceran: "total" },
};

const id = (n: number, awal = "a") => `0c0f0000-0000-4000-8000-${awal.padEnd(4, "0")}${String(n).padStart(8, "0")}`;
const milli = (q: string): bigint => {
  const [u, p = ""] = q.split(".");
  return BigInt(u!) * 1000n + BigInt((p + "000").slice(0, 3));
};
const teksQty = (m: bigint): string => {
  const neg = m < 0n;
  const x = neg ? -m : m;
  const p = (x % 1000n).toString().padStart(3, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${x / 1000n}${p ? "." + p : ""}`;
};
const bb = (a: bigint, b: bigint): bigint => {
  const neg = a < 0n !== b < 0n;
  const x = a < 0n ? -a : a;
  const y = b < 0n ? -b : b;
  const q = (2n * x + y) / (2n * y);
  return neg ? -q : q;
};

export interface OpsiPalsu {
  /** the fake's clock (the database clock in the real system) */
  sekarang?: () => Date;
  /** keep the signed-in uid in sessionStorage across page loads (the built app) */
  simpanSesi?: boolean;
}

/** Invented store data (two legal entities that never mix: the CV and the owner's second store). */
function tokoAwal(): Toko[] {
  const dasar = {
    salinanCetak: 1, kunciLayarMenit: 5, stokMinus: "peringatan" as const, transferAktif: true, tempoAktif: true,
    batasDiskonBebas: 0, batasDiskonBebasPersen: 10, batasOngkirBebas: 500_000, ongkirCepat: 50_000, aktif: true,
  };
  return [
    { ...dasar, id: CV, kode: "CV", nama: "CV Contoh Jaya", namaNota: "CV CONTOH JAYA", mulaiJual: "2026-12-01", laporanPemilikSaja: false },
    { ...dasar, id: TOKO2, kode: "TOKO2", nama: "Toko Contoh Dua", namaNota: "TOKO CONTOH DUA", mulaiJual: "2027-02-01", laporanPemilikSaja: true },
  ];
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
      { ukuranLembar: "122x244", tebalMm: "0.8", namaToqoo: "HPL PTH DOF" }),
    b(2, CV, "PLY-0009", "Plywood 9 mm Meranti", "Plywood", "lembar", "25",
      [{ satuan: "lembar", isi: "1", urutan: 1, harga: { standar: 165_000, tukang: 160_000 } }], { tebalMm: "9", ukuranLembar: "122x244" }),
    b(3, CV, "LEM-0001", "Lem Kuning 1 kg", "Lem", "kaleng", "30",
      [{ satuan: "kaleng", isi: "1", urutan: 1, harga: { standar: 52_000, tukang: 50_000, langganan: 49_000 } },
        { satuan: "dus", isi: "12", urutan: 2, harga: { standar: 600_000 } }]),
    b(4, CV, "EDG-0022", "Edging PVC Putih 22 mm", "Edging", "meter", "450",
      [{ satuan: "meter", isi: "1", urutan: 1, harga: { standar: 3_500, tukang: 3_200 } },
        { satuan: "roll", isi: "100", urutan: 2, harga: { standar: 300_000 } }], { qtyPecahanBoleh: true }),
    b(5, CV, "ENG-0001", "Engsel Sendok Slow Motion", "Engsel", "pasang", "3",
      [{ satuan: "pasang", isi: "1", urutan: 1, harga: { standar: 25_000 } }], { stokMinimum: "5" }),
    b(6, CV, "SKR-0430", "Sekrup 4x30 isi 100", "Sekrup", "bungkus", "0",
      [{ satuan: "bungkus", isi: "1", urutan: 1, harga: { standar: 15_000 } }]),
    b(7, TOKO2, "CAT-0005", "Cat Tembok Putih 5 kg", "Cat", "galon", "12",
      [{ satuan: "galon", isi: "1", urutan: 1, harga: { standar: 95_000 } }]),
  ];
}

function pelangganAwal(): PelangganPalsu[] {
  return [
    { id: PELANGGAN_UMUM_ID, kode: "UMUM", nama: "Umum", alamat: null, telepon: null, jenisIdentitas: null, nomorIdentitas: null, jenisNotaBiasa: "eceran", terimaKomisi: false, syarat: {} },
    { id: id(1, "c"), kode: "P-001", nama: "Pak Andi Tukang", alamat: "Jl. Contoh No. 1", telepon: "0800-0000-001", jenisIdentitas: null, nomorIdentitas: null, jenisNotaBiasa: "eceran", terimaKomisi: true,
      syarat: { [CV]: { tingkat: "tukang", tempoBoleh: true, limit: 5_000_000, hari: 30 } } },
    { id: id(2, "c"), kode: "P-002", nama: "CV Contoh Interior", alamat: "Jl. Percontohan No. 2", telepon: null, jenisIdentitas: "npwp", nomorIdentitas: "0123456789012345", jenisNotaBiasa: "faktur_pajak", terimaKomisi: false,
      syarat: { [CV]: { tingkat: "langganan", tempoBoleh: true, limit: 10_000_000, hari: 14 } } },
  ];
}

function penggunaAwal(): PenggunaPalsu[] {
  return [
    { uid: "uid-kasir-1", email: "kasir@contoh.test", sandi: "sandi123", nama: "Sari Kasir", pin: "333333", peran: { [CV]: "kasir", [TOKO2]: "kasir" } },
    { uid: "uid-senior-1", email: "senior@contoh.test", sandi: "sandi123", nama: "Budi Senior", pin: "111111", peran: { [CV]: "kasir_senior", [TOKO2]: "kasir_senior" } },
    { uid: "uid-pemilik-1", email: "pemilik@contoh.test", sandi: "sandi123", nama: "Pemilik Contoh", pin: "222222", peran: { [CV]: "pemilik", [TOKO2]: "pemilik" } },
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
  private readonly pengguna = penggunaAwal();
  private readonly barang: BarangPalsu[];
  private readonly pelanggan = pelangganAwal();
  private readonly nota: (NotaLengkap & { kunci: string; status: BarisRiwayat["status"] })[] = [];
  private readonly penghitung = new Map<string, number>();
  private readonly sesi: SesiPalsu[] = [];
  private readonly mutasi: MutasiPalsu[] = [];
  private readonly pelunasan: PelunasanPalsu[] = [];
  private readonly antrian: AntrianPalsu[] = [];
  private readonly minta: MintaPalsu[] = [];
  private readonly ditahan: (NotaDitahan & { tokoId: string })[] = [];
  private readonly galat: (Galat & { tokoId: string })[] = [];
  private readonly slip = new Map<string, { sidik: string; jawaban: Jawaban; uid: string; dibuat: string; tokoId: string }>();
  private urut = 0;

  constructor(opsi: OpsiPalsu = {}) {
    this.sekarang = opsi.sekarang ?? (() => new Date());
    this.simpanSesi = opsi.simpanSesi ?? false;
    this.barang = barangAwal(this.waktu());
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

  // ---- sign-in ----
  pantauMasuk(cb: (u: PenggunaAuth | null) => void): () => void {
    this.pendengar.add(cb);
    const p = this.pengguna.find((u) => u.uid === this.uid);
    queueMicrotask(() => cb(p ? { uid: p.uid, email: p.email } : null));
    return () => this.pendengar.delete(cb);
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
      barangId: b.id, satuanJualId: s.id, kode: b.kode, nama: b.nama, kategori: b.kategori, satuanDasar: b.satuanDasar,
      tebalMm: b.tebalMm, ukuranLembar: b.ukuranLembar, satuan: s.satuan, isi: s.isi, urutan: s.urutan, aktif: b.aktif && s.aktif,
      hargaStandar: s.harga.standar ?? null, hargaTukang: s.harga.tukang ?? null, hargaLangganan: s.harga.langganan ?? null,
      stokDasar: teksQty(b.stokMilli), stokMinimum: b.stokMinimum, qtyPecahanBoleh: b.qtyPecahanBoleh, kodeToqoo: null,
      namaToqoo: b.namaToqoo, diubahTerakhir: b.diubah,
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
  /** test helper: change an item's price as the owner would (ubah_harga), so the device copy is stale */
  ubahHarga(kode: string, harga: number): void {
    const b = this.barang.find((x) => x.kode === kode)!;
    b.satuan[0]!.harga.standar = harga;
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
      tokoId: toko, pelangganId: p.id, kode: p.kode, nama: p.nama, telepon: p.telepon, alamat: p.alamat, jenis: null, orangBadan: null,
      jenisIdentitas: p.jenisIdentitas, identitasAkhir: p.nomorIdentitas ? p.nomorIdentitas.slice(-4) : null,
      identitasLengkap: !!p.nomorIdentitas && /^[0-9]{16}$/.test(p.nomorIdentitas), jenisNotaBiasa: p.jenisNotaBiasa,
      terimaKomisi: p.terimaKomisi, catatanKasir: null, aktif: true, tingkatHarga: s?.tingkat ?? null, tempoAktif: !!s?.tempoBoleh,
      limitTempo: s ? s.limit : null, lamaTempoHari: s ? s.hari : null, saldoTempo: saldo, saldoLewat: lewat,
    };
  }
  async daftarPelanggan(toko: string, cari: string, batas: number, lewati: number) {
    this.jaringan();
    this.anggota(toko);
    const c = cari.trim().toLowerCase();
    return this.pelanggan.filter((p) => !c || p.nama.toLowerCase().includes(c) || p.kode.toLowerCase().includes(c))
      .sort((a, b) => a.nama.localeCompare(b.nama)).slice(lewati, lewati + batas).map((p) => this.pelangganToko(p, toko));
  }
  private salinNota(n: NotaLengkap): NotaLengkap {
    const { kunci: _k, status: _s, ...rest } = n as NotaLengkap & { kunci?: string; status?: string };
    return structuredClone(rest);
  }
  async notaById(toko: string, idNota: string) {
    this.jaringan();
    this.anggota(toko);
    const n = this.nota.find((x) => x.toko_id === toko && x.id === idNota);
    return n ? this.salinNota(n) : null;
  }
  async notaByKunci(toko: string, kunci: string) {
    this.jaringan();
    this.anggota(toko);
    return this.nota.filter((x) => x.toko_id === toko && x.kunci === kunci).map((n) => this.salinNota(n));
  }
  async notaByNomor(toko: string, nomor: string) {
    this.jaringan();
    this.anggota(toko);
    const n = this.nota.find((x) => x.toko_id === toko && x.nomor === nomor.trim());
    return n ? this.salinNota(n) : null;
  }
  private riwayatBaris(n: NotaLengkap & { kunci: string; status: BarisRiwayat["status"] }): BarisRiwayat {
    return {
      tokoId: n.toko_id, notaId: n.id, nomor: n.nomor, tanggal: n.tanggal, hariIni: n.tanggal === this.tanggal(), waktu: n.waktu,
      asal: n.asal, jenisNota: n.jenis_nota, pelangganId: n.pelanggan_id, pembeliNama: n.pembeli.nama, kasirUid: n.kasir_uid,
      kasirNama: n.kasir_nama, total: n.total, ppn: n.ppn, metode: [...new Set(n.pembayaran.map((p) => p.metode))].join(","),
      status: n.status, notaPenggantiId: null, sisaTempo: this.sisaTempo(n), kunciPerangkat: n.kunci,
    };
  }
  async riwayat(toko: string, dari: string, sampai: string, batas: number, lewati: number) {
    this.jaringan();
    const peran = this.anggota(toko);
    if (this.tokoDari(toko).laporanPemilikSaja && peran !== "pemilik") throw new GalatTransport("PERAN_TIDAK_BOLEH (aborted)", "permission-denied", 403);
    return this.nota.filter((n) => n.toko_id === toko && n.tanggal >= dari && n.tanggal <= sampai)
      .sort((a, b) => b.waktu.localeCompare(a.waktu)).slice(lewati, lewati + batas).map((n) => this.riwayatBaris(n));
  }
  async riwayatHariIni(toko: string, batas: number, lewati: number) {
    this.jaringan();
    this.anggota(toko);
    const hari = this.tanggal();
    return this.nota.filter((n) => n.toko_id === toko && n.tanggal === hari)
      .sort((a, b) => b.waktu.localeCompare(a.waktu)).slice(lewati, lewati + batas).map((n) => this.riwayatBaris(n));
  }
  async tagihanPelanggan(toko: string, pelanggan: string): Promise<Tagihan[]> {
    this.jaringan();
    this.anggota(toko);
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
      pelunasan: jum(["pelunasan_tempo", "pelunasan_piutang_awal"]), kasMasuk: jum(["kas_masuk_lain"]),
      kasKeluar: jum(["pengembalian", "biaya", "pembelian_tunai", "prive", "komisi_dibayar", "kas_keluar_lain"]), setorBank: jum(["setor_bank"]),
      ditutupPada: s.ditutupPada, ditutupOleh: s.ditutupOleh, uangDihitung: s.uangDihitung, selisih: s.selisih,
    };
  }
  async sesiKasAktif(toko: string) {
    this.jaringan();
    this.anggota(toko);
    const s = this.sesiTerbuka(toko);
    if (!s) return { sesi: null, mutasi: [] };
    return { sesi: this.vSesi(s), mutasi: this.mutasi.filter((x) => x.sesiId === s.id).map(({ jenis, jumlah, catatan, waktu, dibuatOleh }) => ({ jenis, jumlah, catatan, waktu, dibuatOleh })) };
  }
  async antrianCetak(toko: string): Promise<AntrianCetak[]> {
    this.jaringan();
    this.anggota(toko);
    return this.antrian.filter((a) => a.tokoId === toko && a.status === "menunggu").map((a) => ({
      id: a.id, jenisDokumen: a.jenisDokumen, salinan: a.salinan, cetakUlang: a.cetakUlang, perangkat: a.perangkat, dimintaPada: a.dimintaPada,
      nota: a.notaId ? this.salinNota(this.nota.find((n) => n.id === a.notaId)!) : null,
      pembayaran: a.pembayaranId ? structuredClone(this.pelunasan.find((p) => p.id === a.pembayaranId) ?? null) : null,
      sesiKasId: a.sesiKasId,
    }));
  }
  async persetujuanMenunggu(toko: string): Promise<Persetujuan[]> {
    this.jaringan();
    this.anggota(toko);
    const kini = this.sekarang().getTime();
    return this.minta.filter((m) => m.tokoId === toko && !m.putusan && m.kedaluwarsa > kini).map((m) => ({
      id: m.id, jenisAksi: m.jenisAksi, notaId: m.notaId, notaNomor: this.nota.find((n) => n.id === m.notaId)?.nomor ?? null,
      nilaiBanding: m.nilaiBanding, nilaiSelisih: null, alasan: m.alasan, rincian: m.rincian, dimintaOleh: m.dimintaOleh,
      dimintaOlehNama: this.pengguna.find((u) => u.uid === m.dimintaOleh)?.nama ?? null,
      kedaluwarsaPada: new Date(m.kedaluwarsa).toISOString(), dibuatPada: m.dibuat,
    }));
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
  async notaDitahan(toko: string) {
    this.jaringan();
    this.anggota(toko);
    return this.ditahan.filter((d) => d.tokoId === toko && d.status === "ditahan").map(({ tokoId: _t, ...d }) => structuredClone(d));
  }
  async jawabanAksi(toko: string, kunci: string) {
    this.jaringan();
    const s = this.slip.get(`${toko}|${kunci}`);
    return s && s.uid === this.uid ? [{ id: kunci, hasil: s.jawaban.ok ? "ok" : "ditolak", kode: s.jawaban.kode, jawaban: s.jawaban, dibuatPada: s.dibuat }] : [];
  }

  // ---- writes: the envelope ----
  async aksiSekali(aksi: string, toko: string, kunci: string, muatan: M): Promise<Jawaban> {
    this.jaringan();
    const p = this.saya();
    this.log.push({ aksi, kunci, muatan: structuredClone(muatan) });
    const sidik = JSON.stringify([aksi, muatan]);
    const lama = this.slip.get(`${toko}|${kunci}`);
    const amplop = (ok: boolean, kode: string, data: unknown, rincian: M | null, peringatan: Jawaban["peringatan"], ref: string | null): Jawaban => ({
      ok, kode, pesan: PESAN_KODE[kode] ?? kode, aksi, kunci, ulangan: false, ref_galat: ref, data: data as never, rincian, peringatan,
    });
    // As the database (10.2 idempotensi): a refusal binds nothing; the same key with a fixed payload runs again
    if (lama && lama.jawaban.ok) {
      if (lama.sidik === sidik && lama.uid === p.uid) return { ...structuredClone(lama.jawaban), ulangan: true };
      return amplop(false, "KUNCI_SUDAH_DIPAKAI", null, null, [], null);
    }
    let j: Jawaban;
    try {
      const peran = p.peran[toko];
      if (!this.toko.some((t) => t.id === toko)) throw new Tolak("TOKO_TIDAK_DIKENAL");
      if (!peran) throw new Tolak("BUKAN_ANGGOTA");
      if (peran === "konsultan") throw new Tolak("PERAN_TIDAK_BOLEH");
      if (muatan.versi !== 1) throw new Tolak("VERSI_MUATAN_TIDAK_DIDUKUNG");
      const ctx = { uid: p.uid, nama: p.nama, peran, toko, kunci, waktu: this.waktu(), tanggal: this.tanggal() };
      const { data, peringatan } = this.badan(aksi, ctx, muatan);
      j = amplop(true, "OK", data, null, peringatan, null);
    } catch (e) {
      if (!(e instanceof Tolak)) throw e;
      const ref = this.idBaru("e");
      this.galat.push({
        id: ref, tokoId: toko, waktu: this.waktu(), uid: p.uid, aksi, jenis: "penolakan", kode: e.kode, pesan: PESAN_KODE[e.kode] ?? e.kode,
        rincian: e.rincian, kunci,
      });
      j = amplop(false, e.kode, null, e.rincian, [], ref);
    }
    this.slip.set(`${toko}|${kunci}`, { sidik, jawaban: structuredClone(j), uid: p.uid, dibuat: this.waktu(), tokoId: toko });
    return j;
  }

  private badan(aksi: string, c: Ctx, m: M): { data: unknown; peringatan: Jawaban["peringatan"] } {
    const peringatan: Jawaban["peringatan"] = [];
    const per = (kode: string, rincian: unknown = null) => peringatan.push({ kode, pesan: PESAN_KODE[kode] ?? kode, rincian });
    switch (aksi) {
      case "simpan_nota":
        return { data: this.simpanNota(c, m, per), peringatan };
      case "buka_sesi_kas": {
        if (this.sesiTerbuka(c.toko)) throw new Tolak("SESI_SUDAH_DIBUKA");
        const s: SesiPalsu = {
          id: this.idBaru("d"), tokoId: c.toko, tanggal: c.tanggal, dibukaOleh: c.nama, dibukaPada: c.waktu, modalAwal: Number(m.modal_awal),
          ditutupPada: null, ditutupOleh: null, uangDihitung: null, selisih: null, uangSeharusnya: null,
        };
        this.sesi.push(s);
        return { data: { sesi_kas: { id: s.id, tanggal: s.tanggal, modal_awal: s.modalAwal } }, peringatan };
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
        const notaHari = this.nota.filter((n) => n.toko_id === c.toko && n.tanggal === s.tanggal);
        const perJenis: Record<string, number> = {};
        for (const x of this.mutasi.filter((x) => x.sesiId === s.id)) perJenis[x.jenis] = (perJenis[x.jenis] ?? 0) + x.jumlah;
        const ac = m.minta_cetak ? this.antre(c, "ringkasan_kas", { sesiKasId: s.id }, m) : null;
        return {
          data: {
            sesi_kas: { id: s.id, uang_seharusnya: s.uangSeharusnya, uang_dihitung: s.uangDihitung, selisih: s.selisih },
            ringkasan: {
              per_jenis: perJenis, jumlah_nota: notaHari.length, total_penjualan: notaHari.reduce((a, n) => a + n.total, 0),
              diskon: notaHari.filter((n) => n.diskon > 0).map((n) => ({ nomor: n.nomor, jumlah: n.diskon, persetujuan_id: null })),
              ongkir_disetujui: [], persetujuan: [], kas_keluar: [], koreksi_batal: [],
              tempo_hari_ini: notaHari.filter((n) => n.pembayaran.some((p) => p.metode === "tempo"))
                .map((n) => ({ nomor: n.nomor, pembeli_nama: n.pembeli.nama, jumlah: n.total, jatuh_tempo: n.jatuh_tempo })),
              retur_toqoo: [],
            },
            antrian_cetak_id: ac,
          },
          peringatan,
        };
      }
      case "catat_kas_masuk":
      case "catat_kas_keluar":
      case "setor_bank": {
        const s = this.sesiTerbuka(c.toko);
        if (!s) throw new Tolak("SESI_KAS_BELUM_DIBUKA");
        if (s.tanggal < c.tanggal) throw new Tolak("SESI_KAS_HARI_LALU", { tanggal: s.tanggal });
        const jumlah = Number(m.jumlah);
        if (aksi === "catat_kas_keluar" && jumlah > 200_000) {
          if (!m.persetujuan_id) throw new Tolak("KAS_KELUAR_PERLU_PERSETUJUAN", { batas: 200_000 });
          this.pakai(c, String(m.persetujuan_id), "kas_keluar", jumlah);
        }
        const tambah = (jenis: string, j: number, tempat: "laci" | "rekening") => {
          const x: MutasiPalsu = { tokoId: c.toko, tempat, sesiId: tempat === "laci" ? s.id : null, jenis, jumlah: j, catatan: (m.catatan as string) ?? null, waktu: c.waktu, dibuatOleh: c.nama };
          this.mutasi.push(x);
          return { id: this.idBaru("f"), jumlah: j };
        };
        if (aksi === "catat_kas_masuk") return { data: { mutasi_uang: tambah("kas_masuk_lain", jumlah, "laci") }, peringatan };
        if (aksi === "catat_kas_keluar") return { data: { mutasi_uang: tambah(String(m.jenis), -jumlah, "laci") }, peringatan };
        return { data: { mutasi_uang: [tambah("setor_bank", -jumlah, "laci"), tambah("setor_bank", jumlah, "rekening")] }, peringatan };
      }
      case "terima_pembayaran_tempo":
        return { data: this.terimaTempo(c, m), peringatan };
      case "tahan_nota": {
        const d = { id: this.idBaru("h"), tokoId: c.toko, kasirUid: c.uid, namaTahan: String(m.nama_tahan), muatan: structuredClone(m.keranjang as M), status: "ditahan" as const, dibuatPada: c.waktu };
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
        if (jenis === "nota" && !this.nota.some((n) => n.id === m.nota_id && n.toko_id === c.toko)) throw new Tolak("DOKUMEN_TIDAK_DITEMUKAN");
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
        if (!String(m.alasan ?? "").trim()) throw new Tolak("ALASAN_WAJIB");
        const nota = m.nota_id ? this.nota.find((n) => n.id === m.nota_id && n.toko_id === c.toko) : null;
        if (m.nota_id && !nota) throw new Tolak("NOTA_TIDAK_DITEMUKAN");
        const r = (m.rincian ?? {}) as M;
        // [rev 3.6] As the database: each cart kind names the figure it approves
        const wajib: Record<string, string[]> = { diskon: ["jumlah"], ongkir: ["ongkir"], harga_manual: ["satuan_jual_id", "harga"],
          tingkat_murah: ["tingkat_harga"], tempo_lewat: ["pelanggan_id"] };
        for (const f of wajib[String(m.jenis_aksi)] ?? []) if (r[f] === undefined || r[f] === null) throw new Tolak("MUATAN_TIDAK_VALID", { kolom: `rincian.${f}` });
        // As the database (4.5 minta_persetujuan): the nota total for koreksi/batalkan, the amount for kas_keluar,
        // the cart's total_tampil for the cart kinds (spec 4.5 "The senior limit": the nota total).
        const nilai = nota ? nota.total : m.jenis_aksi === "kas_keluar" ? (typeof r.jumlah === "number" ? r.jumlah : null)
          : typeof r.total_tampil === "number" ? r.total_tampil : null;
        const x: MintaPalsu = {
          id: this.idBaru("9"), tokoId: c.toko, jenisAksi: String(m.jenis_aksi), notaId: nota?.id ?? null, nilaiBanding: nilai, alasan: String(m.alasan),
          rincian: r, dimintaOleh: c.uid, kedaluwarsa: this.sekarang().getTime() + 30 * 60_000, dibuat: c.waktu, putusan: null, dipakai: false,
        };
        this.minta.push(x);
        return { data: { permintaan_persetujuan: { id: x.id, kedaluwarsa_pada: new Date(x.kedaluwarsa).toISOString(), nilai_banding: nilai } }, peringatan };
      }
      case "batalkan_nota": {
        const n = this.nota.find((x) => x.id === m.nota_id && x.toko_id === c.toko);
        if (!n) throw new Tolak("NOTA_TIDAK_DITEMUKAN");
        if (n.status !== "aktif") throw new Tolak("NOTA_SUDAH_BERAKHIR");
        if (!String(m.alasan ?? "").trim()) throw new Tolak("ALASAN_WAJIB");
        this.pakai(c, String(m.persetujuan_id), "batalkan", n.total, { nota_id: n.id });
        const dibayar = n.pembayaran.filter((p) => p.metode !== "tempo").reduce((a, p) => a + p.jumlah, 0)
          + this.pelunasan.filter((p) => p.notaId === n.id).reduce((a, p) => a + p.jumlah, 0);
        const kembali = m.pengembalian as { metode: string } | null;
        if (dibayar > 0 && !kembali) throw new Tolak("PENGEMBALIAN_WAJIB", { jumlah: dibayar });
        if (dibayar > 0 && kembali?.metode === "tunai") {
          const s = this.sesiTerbuka(c.toko);
          if (!s) throw new Tolak("SESI_KAS_BELUM_DIBUKA");
          this.mutasi.push({ tokoId: c.toko, tempat: "laci", sesiId: s.id, jenis: "pengembalian", jumlah: -dibayar, catatan: n.nomor, waktu: c.waktu, dibuatOleh: c.nama });
        }
        n.status = "dibatalkan";
        for (const b of n.baris) {
          const br = this.barang.find((x) => x.id === b.barang_id);
          if (br) {
            br.stokMilli += milli(b.qty) * milli(b.isi ?? "1") / 1000n;
            br.diubah = c.waktu;
          }
        }
        return { data: { nota: { id: n.id, nomor: n.nomor, status: "dibatalkan" }, pengembalian: dibayar > 0 ? { jumlah: dibayar, pembayaran_id: this.idBaru("p") } : null, tugas_coretax: false }, peringatan };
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
    const x = this.minta.find((m) => m.id === idP && m.tokoId === c.toko);
    if (!x || x.jenisAksi !== jenis) throw new Tolak("PERSETUJUAN_TIDAK_DITEMUKAN", { jenis_aksi: jenis });
    if (!x.putusan) throw new Tolak("PERSETUJUAN_BELUM_DIPUTUSKAN");
    if (x.putusan.keputusan === "ditolak") throw new Tolak("PERSETUJUAN_DITOLAK");
    if (x.kedaluwarsa < this.sekarang().getTime()) throw new Tolak("PERSETUJUAN_KEDALUWARSA");
    if (x.dipakai) throw new Tolak("PERSETUJUAN_SUDAH_DIPAKAI");
    if (nilai !== null && x.nilaiBanding !== null && nilai > x.nilaiBanding) throw new Tolak("PERSETUJUAN_TIDAK_COCOK");
    const r = x.rincian as M;
    const tidak = (kolom: string) => new Tolak("PERSETUJUAN_TIDAK_COCOK", { persetujuan_id: idP, kolom });
    if ("nota_id" in cocok && (cocok.nota_id ?? null) !== x.notaId) throw new Tolak("PERSETUJUAN_TIDAK_COCOK", { nota_id: cocok.nota_id, diharapkan: x.notaId });
    if ("diskon" in cocok && !(Number(cocok.diskon) <= Number(r.jumlah))) throw tidak("diskon");
    if ("ongkir" in cocok && !(Number(cocok.ongkir) <= Number(r.ongkir))) throw tidak("ongkir");
    if ("tingkat_harga" in cocok && cocok.tingkat_harga !== r.tingkat_harga) throw tidak("tingkat_harga");
    if ("pelanggan_id" in cocok && cocok.pelanggan_id !== r.pelanggan_id) throw tidak("pelanggan_id");
    for (const b of (cocok.baris ?? []) as { satuan_jual_id: string; harga: number }[]) {
      if (b.satuan_jual_id !== r.satuan_jual_id || !(b.harga >= Number(r.harga))) throw tidak("harga");
    }
    x.dipakai = true;
  }

  private harga(s: SatuanPalsu, t: TingkatHarga): { harga: number; standar: boolean } {
    const h = s.harga[t];
    if (h !== undefined) return { harga: h, standar: false };
    if (s.harga.standar === undefined) throw new Tolak("HARGA_TIDAK_ADA");
    return { harga: s.harga.standar, standar: t !== "standar" };
  }

  private simpanNota(c: Ctx, m: M, per: (k: string, r?: unknown) => void) {
    const toko = this.tokoDari(c.toko);
    if (c.tanggal < toko.mulaiJual) throw new Tolak("BELUM_MULAI_JUAL", { mulai_jual: toko.mulaiJual });
    const pel = this.pelanggan.find((p) => p.id === ((m.pelanggan_id as string | null) ?? PELANGGAN_UMUM_ID));
    if (!pel) throw new Tolak("PELANGGAN_TIDAK_DITEMUKAN");
    const syarat = pel.syarat[c.toko];
    const sendiri: TingkatHarga = syarat?.tingkat ?? "standar";
    const tingkat = ((m.tingkat_harga as TingkatHarga | null) ?? sendiri);
    const pajak = PAJAK[c.toko]!;
    if (m.jenis_nota === "faktur_pajak") {
      if (!pajak.pkp) throw new Tolak("FAKTUR_TOKO_NON_PKP");
      if (pel.id === PELANGGAN_UMUM_ID) throw new Tolak("FAKTUR_PERLU_PELANGGAN");
      if (!pel.nomorIdentitas || !/^[0-9]{16}$/.test(pel.nomorIdentitas)) throw new Tolak("FAKTUR_IDENTITAS_KURANG");
      if (!pel.alamat) throw new Tolak("FAKTUR_ALAMAT_KURANG");
    }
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
      let { harga, standar } = this.harga(s, tingkat);
      if (standar) per("HARGA_STANDAR_DIPAKAI", { baris: i + 1 });
      if (tingkat !== sendiri && harga < this.harga(s, sendiri).harga && !m.persetujuan_tingkat_id) {
        throw new Tolak("TINGKAT_PERLU_PERSETUJUAN", { baris: i + 1, harga_tingkat: harga, harga_sendiri: this.harga(s, sendiri).harga });
      }
      const hm = b.harga_manual as { harga: number; persetujuan_id: string | null } | null | undefined;
      if (hm) {
        if (!hm.persetujuan_id) throw new Tolak("HARGA_MANUAL_PERLU_PERSETUJUAN", { baris: i + 1 });
        harga = hm.harga;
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
    const bayar = m.pembayaran as { metode: string; jumlah: number; uang_diterima?: number | null; referensi?: string | null }[];
    if (bayar.length > 1) throw new Tolak("BAYAR_CAMPUR_BELUM");
    const p0 = bayar[0]!;
    if ((p0.metode === "transfer" && !toko.transferAktif) || (p0.metode === "tempo" && !toko.tempoAktif)) throw new Tolak("METODE_TIDAK_AKTIF", { metode: p0.metode });
    if (p0.jumlah !== h.total) throw new Tolak("BAYAR_TIDAK_SAMA_TOTAL", { total: h.total, dibayar: p0.jumlah });
    let sesi: SesiPalsu | undefined;
    let jatuhTempo: string | null = null;
    if (p0.metode === "tunai") {
      const terima = p0.uang_diterima ?? p0.jumlah;
      if (terima < p0.jumlah) throw new Tolak("UANG_KURANG");
      sesi = this.sesiTerbuka(c.toko);
      if (!sesi) throw new Tolak("SESI_KAS_BELUM_DIBUKA");
      if (sesi.tanggal < c.tanggal) throw new Tolak("SESI_KAS_HARI_LALU", { tanggal: sesi.tanggal });
    }
    if (p0.metode === "tempo") {
      if (pel.id === PELANGGAN_UMUM_ID) throw new Tolak("TEMPO_PERLU_PELANGGAN");
      const { saldo, lewat } = this.saldoTempo(c.toko, pel.id);
      if (!m.persetujuan_tempo_id) {
        if (!syarat?.tempoBoleh) throw new Tolak("TEMPO_TIDAK_DIIZINKAN");
        if (lewat > 0) throw new Tolak("TEMPO_JATUH_TEMPO", { saldo_lewat: lewat });
        if (saldo + p0.jumlah > syarat.limit) throw new Tolak("TEMPO_LEWAT_LIMIT", { limit: syarat.limit, saldo, jumlah: p0.jumlah });
      }
      const d = new Date(`${c.tanggal}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + (syarat?.hari ?? 0));
      jatuhTempo = d.toISOString().slice(0, 10);
    }
    // approvals are used only after every check passed (5.3 step 7 from the approval build)
    const baru = { nota_id: null };
    if (m.persetujuan_tingkat_id) this.pakai(c, String(m.persetujuan_tingkat_id), "tingkat_murah", h.total, { ...baru, tingkat_harga: tingkat });
    const hmIds = [...new Set(baris.flatMap((b) => (b.hm?.persetujuan_id ? [b.hm.persetujuan_id] : [])))];
    for (const id of hmIds) {
      this.pakai(c, id, "harga_manual", h.total, { ...baru, baris: baris.filter((b) => b.hm?.persetujuan_id === id).map((b) => ({ satuan_jual_id: b.s.id, harga: b.harga })) });
    }
    if (dn?.persetujuan_id) this.pakai(c, dn.persetujuan_id, "diskon", h.total, { ...baru, diskon });
    if (m.persetujuan_ongkir_id) this.pakai(c, String(m.persetujuan_ongkir_id), "ongkir", h.total, { ...baru, ongkir });
    if (m.persetujuan_tempo_id) this.pakai(c, String(m.persetujuan_tempo_id), "tempo_lewat", h.total, { ...baru, pelanggan_id: pel.id });
    // number
    const yymmdd = c.tanggal.slice(2).replaceAll("-", "");
    const kunciHit = `${c.toko}|${c.tanggal}`;
    const urut = (this.penghitung.get(kunciHit) ?? 0) + 1;
    this.penghitung.set(kunciHit, urut);
    const nomor = `${c.toko === CV ? "INV" : "TK2"}-${yymmdd}-${String(urut).padStart(3, "0")}`;
    for (const b of baris) {
      b.br.stokMilli -= b.dasar / 1000n;
      b.br.diubah = c.waktu;
      if (b.br.stokMilli < 0n) per("STOK_MINUS", { barang_id: b.br.id, kode: b.br.kode });
    }
    const idNota = this.idBaru("a");
    const terima = p0.metode === "tunai" ? (p0.uang_diterima ?? p0.jumlah) : null;
    const pb: PembayaranNota = {
      id: this.idBaru("p"), jenis: "pada_nota", metode: p0.metode as PembayaranNota["metode"], jumlah: p0.jumlah,
      uang_diterima: terima, kembalian: terima === null ? null : terima - p0.jumlah, referensi: p0.metode === "transfer" ? (p0.referensi ?? null) : null, nota_asal_id: null,
    };
    if (sesi) this.mutasi.push({ tokoId: c.toko, tempat: "laci", sesiId: sesi.id, jenis: "penjualan", jumlah: p0.jumlah, catatan: nomor, waktu: c.waktu, dibuatOleh: c.nama });
    if (p0.metode === "transfer") this.mutasi.push({ tokoId: c.toko, tempat: "rekening", sesiId: null, jenis: "penjualan", jumlah: p0.jumlah, catatan: nomor, waktu: c.waktu, dibuatOleh: c.nama });
    const nota: NotaLengkap = {
      id: idNota, nomor, tanggal: c.tanggal, waktu: c.waktu, toko_id: c.toko, asal: "kasir", jenis_nota: m.jenis_nota as NotaLengkap["jenis_nota"],
      kode_transaksi: pajak.pkp ? "04" : null, nomor_kertas: null, tanggal_dimasukkan: null, mengganti_nota_id: null, kasir_uid: c.uid, kasir_nama: c.nama,
      toko: { nama_nota: toko.namaNota, alamat: "Jl. Contoh Raya No. 10, Kota Contoh", npwp: pajak.pkp ? "0000000000000000" : null, telepon: "0800-0000-000", rekening_bank: "Bank Contoh 000-000-0000 a.n. " + toko.nama, pkp: pajak.pkp },
      pelanggan_id: pel.id,
      pembeli: pel.id === PELANGGAN_UMUM_ID ? { nama: "Umum", alamat: null, jenis_identitas: null, nomor_identitas: null } : { nama: pel.nama, alamat: pel.alamat, jenis_identitas: pel.jenisIdentitas, nomor_identitas: pel.nomorIdentitas },
      tingkat_harga: tingkat, subtotal: h.subtotal, diskon: h.diskon, ongkir: h.ongkir, total: h.total, harga_jual: h.harga_jual,
      dpp_nilai_lain: h.dpp_nilai_lain, ppn: h.ppn, pembulatan: h.pembulatan, jatuh_tempo: jatuhTempo, pembayaran: [pb],
      komisi: (m.komisi as NotaLengkap["komisi"]) ?? null,
      baris: h.baris.map((x) => {
        const b = x.jenis_baris === "barang" ? baris[x.no_baris - 1]! : null;
        return {
          no_baris: x.no_baris, jenis_baris: x.jenis_baris, barang_id: b?.br.id ?? null, satuan_jual_id: b?.s.id ?? null, kode_barang: b?.br.kode ?? null,
          nama_barang: b ? b.br.nama : "Ongkos kirim", satuan: b?.s.satuan ?? null, isi: b ? teksTanpa(b.s.isi) : null, qty: x.qty, harga_satuan: x.harga_satuan,
          sumber_harga: b ? (b.hm ? "manual" : "tingkat") : "ongkir", tingkat_dipakai: b ? tingkat : null, bruto: x.bruto, diskon_bagian: x.diskon_bagian,
          jumlah: x.jumlah, harga_jual: x.harga_jual, dpp_nilai_lain: x.dpp_nilai_lain, ppn: x.ppn, pembulatan: x.pembulatan,
        };
      }),
    };
    this.nota.push({ ...structuredClone(nota), kunci: c.kunci, status: "aktif" });
    const ac = m.minta_cetak ? this.antre(c, "nota", { notaId: idNota }, m) : null;
    return { nota, antrian_cetak_id: ac };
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
      id: this.idBaru("p"), tokoId: c.toko, notaId: n.id, jenis: "pelunasan", metode: String(m.metode), jumlah, uangDiterima: terima,
      kembalian: terima === null ? null : terima - jumlah, referensi: (m.referensi as string) ?? null, tanggal: c.tanggal, waktu: c.waktu,
      kasirNama: c.nama, notaNomor: n.nomor, piutangNomor: null, pelangganNama: n.pembeli.nama, sisaSesudah: sisa - jumlah,
      tokoNamaNota: this.tokoDari(c.toko).namaNota,
    };
    this.pelunasan.push(p);
    this.mutasi.push({ tokoId: c.toko, tempat: sesi ? "laci" : "rekening", sesiId: sesi?.id ?? null, jenis: "pelunasan_tempo", jumlah, catatan: n.nomor, waktu: c.waktu, dibuatOleh: c.nama });
    const ac = m.minta_cetak ? this.antre(c, "kwitansi", { pembayaranId: p.id }, m) : null;
    return { pembayaran: { id: p.id, sisa_sesudah: sisa - jumlah }, antrian_cetak_id: ac };
  }

  async putuskanPersetujuan(x: MasukanPutusan) {
    this.jaringan();
    const asker = this.saya();
    const amplop = (ok: boolean, kode: string, data: unknown): Jawaban<never> => ({
      ok, kode, pesan: PESAN_KODE[kode] ?? kode, aksi: "putuskan_persetujuan", kunci: x.kunci, ulangan: false, ref_galat: null, data: data as never, rincian: null, peringatan: [],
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
    if (r.jenisAksi === "tempo_lewat" && x.keputusan === "disetujui" && !x.catatan?.trim()) return amplop(false, "ALASAN_WAJIB", null);
    r.putusan = { keputusan: x.keputusan, oleh: penyetuju.uid, cara: x.cara };
    return amplop(true, "OK", { cocok: x.cara === "pin_di_kasir" ? true : undefined, putusan: { id: this.idBaru("9"), sendiri: penyetuju.uid === r.dimintaOleh } });
  }
}

interface Ctx {
  uid: string;
  nama: string;
  peran: Peran;
  toko: string;
  kunci: string;
  waktu: string;
  tanggal: string;
}

const teksTanpa = (isi: string): string => `${isi.split(".")[0]}.${((isi.split(".")[1] ?? "") + "000").slice(0, 3)}`;
