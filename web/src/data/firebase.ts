// The Firebase adapter: Firebase Auth (email and password, Lupa sandi), the SQL Connect operations of
// dataconnect/connector (connector "kasir", service "pos"), and the functions aksiPos (route C) and
// pinPos (PIN and approvals, 7.4).
// [Builder decision] Operations are called by name through `queryRef` / `mutationRef` (what the
// generated SDK does inside), not through the generated SDK's typed functions. Reason: the read
// operations of 8.2 are being written in parallel, and a name call lets this layer build and be tested
// now; connector.yaml generates the SDK into web/sdk for when the operations settle. The answer of
// each read is taken from its data field named in 8.2 (e.g. `vKatalogs`), or else the first list field
// that is not one of the membership checks (`anggota`, `wewenang`, `laporan`).
import type { HasilBacaBaris, Jawaban } from "@pos/kontrak";
import { kwitansiDariBaca, normalUuid, type PembayaranKwitansiBaca } from "@pos/kontrak";
import { type FirebaseApp, initializeApp } from "firebase/app";
import {
  type Auth,
  connectAuthEmulator,
  EmailAuthProvider,
  getAuth,
  onAuthStateChanged,
  sendPasswordResetEmail,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";
import {
  connectDataConnectEmulator,
  type DataConnect,
  executeMutation,
  executeQuery,
  getDataConnect,
  mutationRef,
  queryRef,
} from "firebase/data-connect";
import { connectFunctionsEmulator, type Functions, getFunctions, httpsCallable } from "firebase/functions";
import { type Adapter, GalatMasuk, GalatTransport, type MasukanPutusan, type PenggunaAuth } from "./adapter.ts";
import { notaDariBaca } from "./cetak.ts";
import type { FilterCekFaktur, FilterKeputusanPpn, FilterOngkir, FilterOpname, FilterOpnameBaris, FilterPembelian, FilterPembelianBaris, FilterPengeluaran, FilterPengeluaranNilai, FilterPpnMasukan, FilterBayarKomisi, FilterHarian, FilterKomisiMargin, FilterKomisiNota, FilterMargin, FilterPenjualan, FilterPiutang, FilterStok, FilterStokBulan } from "./jenis-laporan.ts";
import { keAnggotaToko } from "./anggota.ts";
import { keKartuStok } from "./kartu-stok.ts";
import { keAsetTetap, kePinjaman, keSaldoAwal, type AsetTetap, type Pinjaman, type SaldoAwal } from "./keuangan.ts";
import { keMutasiKasKantor, keSaldoKasKantor, type MutasiKasKantorBaris, type SaldoKasKantor } from "./kas-kantor.ts";
import { keBiayaKantor, keKategoriBiaya, type BiayaKantorBaris, type KategoriBiaya } from "./biaya.ts";
import { type FilterPo, keKopPo, kePo, kePoBaris, type PoDetail, type PoRingkas } from "./po.ts";
import { type Karyawan, keKaryawan, keSlipGaji, type SlipGaji } from "./gaji.ts";
import { keMutasiSesiKas, keSesiKasTutup } from "./sesi-kas.ts";
import { peta, polaCari, tanpaKosong } from "./laporan-peta.ts";
import type { HasilBukaTautan, HasilKirimTautan, MasukanKirimTautan } from "./hitung.ts";
import { type DataHitungPc, type HasilBuatTautan, type MasukanBuatTautan, petaOpname } from "./opname.ts";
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
  SesiKas,
  SlipAksi,
  Supplier,
  Tagihan,
  TagihanSupplier,
  AnggotaToko,
} from "./jenis.ts";

type R = Record<string, unknown>;

export type Rute = "A" | "A_DML" | "B" | "C";

export interface KonfigFirebase {
  apiKey: string;
  authDomain?: string;
  projectId: string;
  appId?: string;
  /** 7.5: from the build config; B is preferred */
  rute: Rute;
  /** connect to the local emulators (firebase.json ports) */
  emulator: boolean;
}

export function konfigDariEnv(env: Record<string, string | undefined>): KonfigFirebase {
  const rute = (env.VITE_RUTE ?? "B") as Rute;
  return {
    apiKey: env.VITE_FIREBASE_API_KEY ?? "demo-kunci",
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: env.VITE_FIREBASE_PROJECT_ID ?? "demo-pos",
    appId: env.VITE_FIREBASE_APP_ID,
    rute: ["A", "A_DML", "B", "C"].includes(rute) ? rute : "B",
    emulator: env.VITE_EMULATOR === "1",
  };
}

const u = (v: unknown): string => String(normalUuid(v));
const uN = (v: unknown): string | null => (v === null || v === undefined ? null : u(v));
const n = (v: unknown): number => (v === null || v === undefined ? 0 : typeof v === "string" ? Number(v) : (v as number));
const nN = (v: unknown): number | null => (v === null || v === undefined ? null : n(v));
const s = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));
const PEMERIKSA = new Set(["anggota", "wewenang", "laporan", "pembeli", "pajak", "kantor", "penggajian"]);

/** The list `data[nama]` only: nothing when it is missing (a read with two aliased lists must never take the other one). */
const daftarPersis = (data: unknown, nama: string): R[] => {
  const x = ((data ?? {}) as R)[nama];
  return Array.isArray(x) ? (x as R[]) : [];
};

/** The list a read answered with: `data[nama]`, or the first array field that is not a membership check. */
export function ambilDaftar(data: unknown, nama: string): R[] {
  const d = (data ?? {}) as R;
  if (Array.isArray(d[nama])) return d[nama] as R[];
  for (const [k, v] of Object.entries(d)) if (!PEMERIKSA.has(k) && Array.isArray(v)) return v as R[];
  return [];
}

/** Map a thrown SDK error to GalatTransport (status 401/403 means "Masuk ulang", 6.3 rule 5). */
export function keGalatTransport(e: unknown): GalatTransport {
  if (e instanceof GalatTransport) return e;
  const o = (e ?? {}) as { code?: string; message?: string; status?: number; customData?: { status?: number } };
  const kode = String(o.code ?? "other").replace(/^functions\//, "");
  const status = o.status ?? o.customData?.status ?? (kode === "unauthorized" || kode === "unauthenticated" ? 401 : kode === "permission-denied" ? 403 : null);
  // A membership @check failure is a read refusal, not a sign-in problem: keep it 403 but say so.
  return new GalatTransport(o.message ?? String(e), kode, status);
}

const keKatalog = (r: R): BarisKatalog => ({
  barangId: u(r.barangId), satuanJualId: u(r.satuanJualId), kode: String(r.kode), nama: String(r.nama), kategori: s(r.kategori), merek: s(r.merek),
  satuanDasar: String(r.satuanDasar ?? ""), tebalMm: s(r.tebalMm), ukuranLembar: s(r.ukuranLembar), satuan: String(r.satuan ?? ""),
  isi: String(r.isi ?? "1"), urutan: n(r.urutan), aktif: r.aktif === true, hargaStandar: nN(r.hargaStandar), hargaTukang: nN(r.hargaTukang),
  hargaLangganan: nN(r.hargaLangganan), stokDasar: String(r.stokDasar ?? "0"), stokMinimum: s(r.stokMinimum), qtyPecahanBoleh: r.qtyPecahanBoleh === true,
  kodeToqoo: s(r.kodeToqoo), namaToqoo: s(r.namaToqoo), kembaranId: uN(r.kembaranId), diubahTerakhir: String(r.diubahTerakhir ?? ""),
});

const kePelanggan = (r: R, toko: string): PelangganToko => ({
  tokoId: u(r.tokoId ?? toko), pelangganId: u(r.pelangganId), kode: String(r.kode), nama: String(r.nama), telepon: s(r.telepon), alamat: s(r.alamat),
  jenis: s(r.jenis), orangBadan: s(r.orangBadan), jenisIdentitas: s(r.jenisIdentitas), identitasAkhir: s(r.identitasAkhir),
  identitasLengkap: r.identitasLengkap === true, jenisNotaBiasa: r.jenisNotaBiasa === "faktur_pajak" ? "faktur_pajak" : "eceran",
  terimaKomisi: r.terimaKomisi === true, catatanKasir: s(r.catatanKasir), aktif: r.aktif !== false,
  tingkatHarga: (s(r.tingkatHarga) as PelangganToko["tingkatHarga"]) ?? null, tempoAktif: r.tempoAktif === true, limitTempo: nN(r.limitTempo),
  lamaTempoHari: nN(r.lamaTempoHari), saldoTempo: n(r.saldoTempo), saldoLewat: n(r.saldoLewat),
});

const keProyek = (r: R): ProyekToko => ({
  proyekId: u(r.proyekId), nama: String(r.nama), tukangId: u(r.tukangId), tukangNama: String(r.tukangNama ?? ""), tukangTerimaKomisi: r.tukangTerimaKomisi === true,
  tukangAktif: r.tukangAktif === true, pemilikRumah: s(r.pemilikRumah), alamat: s(r.alamat), catatan: s(r.catatan), aktif: r.aktif !== false,
});

const keRiwayat = (r: R, toko: string): BarisRiwayat => ({
  tokoId: u(r.tokoId ?? toko), notaId: u(r.notaId), nomor: String(r.nomor), tanggal: String(r.tanggal), hariIni: r.hariIni === true, waktu: String(r.waktu),
  asal: String(r.asal), jenisNota: String(r.jenisNota), pelangganId: u(r.pelangganId), pembeliNama: String(r.pembeliNama), kasirUid: String(r.kasirUid),
  kasirNama: String(r.kasirNama), total: n(r.total), ppn: n(r.ppn), metode: String(r.metode ?? ""), status: (r.status as BarisRiwayat["status"]) ?? "aktif",
  notaPenggantiId: uN(r.notaPenggantiId), sisaTempo: n(r.sisaTempo), kunciPerangkat: uN(r.kunciPerangkat),
});

const keSesi = (r: R, toko: string): SesiKas => ({
  tokoId: u(r.tokoId ?? toko), sesiKasId: u(r.sesiKasId), tanggal: String(r.tanggal), terbuka: r.terbuka === true, dibukaOleh: String(r.dibukaOleh ?? ""),
  dibukaPada: String(r.dibukaPada ?? ""), modalAwal: n(r.modalAwal), uangSeharusnya: n(r.uangSeharusnya), penjualanTunai: n(r.penjualanTunai),
  pelunasan: n(r.pelunasan), kasMasuk: n(r.kasMasuk), kasKeluar: n(r.kasKeluar), setorBank: n(r.setorBank), pindah: n(r.pindah), ditutupPada: s(r.ditutupPada),
  ditutupOleh: s(r.ditutupOleh), uangDihitung: nN(r.uangDihitung), selisih: nN(r.selisih),
});

const bN = (v: unknown): boolean | null => (v === null || v === undefined ? null : v === true);
const qty = (v: unknown): string => String(v ?? "0");

const kePersetujuan = (r: R): Persetujuan => ({
  id: u(r.permintaanId), jenisAksi: String(r.jenisAksi), notaId: uN(r.notaId), notaNomor: s(r.notaNomor),
  nilaiBanding: nN(r.nilaiBanding), nilaiSelisih: nN(r.nilaiSelisih), alasan: s(r.alasan), rincian: (r.rincian as R) ?? null,
  dimintaOleh: s(r.dimintaOleh), dimintaOlehNama: s(r.dimintaNama), kedaluwarsaPada: String(r.kedaluwarsaPada), dibuatPada: String(r.dibuatPada),
  rujukanId: uN(r.rujukanId),
});

/** A VUtangSupplier row (TagihanSupplier, DaftarPembelian). */
export const keTagihanSupplier = (r: R): TagihanSupplier => ({
  supplierId: u(r.supplierId), supplierNama: String(r.supplierNama ?? ""), jenis: r.jenis === "ongkir" ? "ongkir" : "pembelian",
  tagihanId: u(r.tagihanId), pembelianId: uN(r.pembelianId), pembagianOngkirId: uN(r.pembagianOngkirId), nomor: String(r.nomor ?? ""),
  tanggalDokumen: String(r.tanggalDokumen ?? ""), jatuhTempo: s(r.jatuhTempo), total: n(r.total), dibalik: r.dibalik === true,
  dibayar: n(r.dibayar), sisa: n(r.sisa), lewat: r.lewat === true, umurHari: nN(r.umurHari),
});

const keSupplier = (r: R): Supplier => {
  const st = ((r.syaratSupplierTokos_on_supplier as R[] | undefined) ?? [])[0];
  return {
    id: u(r.id), nama: String(r.nama), npwp: s(r.npwp), pkp: bN(r.pkp), alamat: s(r.alamat), telepon: s(r.telepon), tempoHari: n(r.tempoHari),
    hargaTermasukPpn: bN(r.hargaTermasukPpn), ekspedisi: r.ekspedisi === true, catatan: s(r.catatan), aktif: r.aktif !== false,
    syaratToko: st ? { tempoHari: n(st.tempoHari), catatan: s(st.catatan) } : null,
  };
};

const kePembelian = (r: R): PembelianDetail => ({
  id: u(r.id), supplierId: u(r.supplierId), supplierNama: String((r.supplier as R | undefined)?.nama ?? ""),
  jenis: r.jenis === "pembalikan" ? "pembalikan" : "pembelian", nomorNota: String(r.nomorNota), tanggalNota: String(r.tanggalNota),
  tanggalTerima: String(r.tanggalTerima), tanggal: String(r.tanggal), caraBayar: r.caraBayar === "tunai" ? "tunai" : "tempo",
  jatuhTempo: String(r.jatuhTempo), hargaTermasukPpn: r.hargaTermasukPpn === true, supplierPkp: r.supplierPkp === true,
  pkpPembeli: r.pkpPembeli === true, ppnDapatDikreditkan: r.ppnDapatDikreditkan === true, hargaJual: n(r.hargaJual), ppn: n(r.ppn),
  pembulatanPajak: n(r.pembulatanPajak), total: n(r.total), dasarBiaya: n(r.dasarBiaya), menggantiPembelianId: uN(r.menggantiPembelianId),
  catatan: s(r.catatan), poId: uN(r.poId),
  baris: ((r.barisPembelians_on_pembelian as R[] | undefined) ?? []).map((b) => ({
    id: u(b.id), noBaris: n(b.noBaris), barangId: u(b.barangId), satuanJualId: u(b.satuanJualId), kodeBarang: String(b.kodeBarang),
    namaBarang: String(b.namaBarang), satuan: String(b.satuan), isi: qty(b.isi), qty: qty(b.qty), qtyDasar: qty(b.qtyDasar),
    hargaSatuan: n(b.hargaSatuan), jumlah: n(b.jumlah), hargaJual: n(b.hargaJual), ppn: n(b.ppn), pembulatan: n(b.pembulatan),
    dasarBiaya: n(b.dasarBiaya), biayaSatuan: n(b.biayaSatuan), poBarisId: uN(b.poBarisId),
    ongkir: ((b.barisPembagianOngkirs_on_barisPembelian as R[] | undefined) ?? []).map((o) => {
      const po = (o.pembagianOngkir as R | undefined) ?? {};
      return { pembagianOngkirId: u(po.id), nomorTagihan: String(po.nomorTagihan ?? ""), jenis: String(po.jenis ?? ""), bagian: n(o.bagian), ongkirSatuan: n(o.ongkirSatuan) };
    }),
  })),
  faktur: ((r.fakturMasukans_on_pembelian as R[] | undefined) ?? []).map((f) => ({
    id: u(f.id), jenis: f.jenis === "dibatalkan" ? "dibatalkan" : "diterima", nomorFaktur: s(f.nomorFaktur), tanggalFaktur: s(f.tanggalFaktur),
    dpp: nN(f.dpp), ppn: nN(f.ppn), dapatDikreditkan: f.dapatDikreditkan === true, tanggal: String(f.tanggal), alasan: s(f.alasan),
    dibuatPada: String(f.dibuatPada),
  })),
});

/** A refused Firebase Auth sign-in as the device's text (7.1). */
function galatMasuk(e: unknown): GalatMasuk {
  const kode = String((e as { code?: string }).code ?? "");
  if (kode === "auth/network-request-failed") return new GalatMasuk("TIDAK_ADA_KONEKSI", "Tidak ada koneksi");
  if (kode === "auth/too-many-requests") return new GalatMasuk("TERLALU_SERING", "Terlalu sering mencoba, tunggu sebentar");
  if (["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-email", "auth/user-disabled", "auth/user-mismatch"].includes(kode)) {
    return new GalatMasuk("SANDI_SALAH", "Email atau sandi salah");
  }
  return new GalatMasuk("LAIN", "Gagal masuk, coba lagi");
}

export class AdapterFirebase implements Adapter {
  readonly jenis = "firebase" as const;
  private readonly app: FirebaseApp;
  private readonly auth: Auth;
  private readonly dc: DataConnect;
  private readonly fungsi: Functions;
  private readonly rute: Rute;

  constructor(k: KonfigFirebase) {
    this.app = initializeApp({ apiKey: k.apiKey, authDomain: k.authDomain, projectId: k.projectId, appId: k.appId });
    this.auth = getAuth(this.app);
    this.dc = getDataConnect(this.app, { location: "asia-southeast2", service: "pos", connector: "kasir" });
    this.fungsi = getFunctions(this.app, "asia-southeast2");
    this.rute = k.rute;
    if (k.emulator) {
      connectAuthEmulator(this.auth, "http://127.0.0.1:9099", { disableWarnings: true });
      connectDataConnectEmulator(this.dc, "127.0.0.1", 9399);
      connectFunctionsEmulator(this.fungsi, "127.0.0.1", 5001);
    }
  }

  private async baca(nama: string, vars?: R): Promise<R> {
    try {
      // Always from the server: the SDK's cache would answer a repeated read (the drawer, Riwayat,
      // the print list) with old data.
      const r = await executeQuery(queryRef<R, R | undefined>(this.dc, nama, vars), { fetchPolicy: "SERVER_ONLY" });
      return (r.data ?? {}) as R;
    } catch (e) {
      throw keGalatTransport(e);
    }
  }

  // ---- sign-in (7.1) ----
  pantauMasuk(cb: (u: PenggunaAuth | null) => void): () => void {
    return onAuthStateChanged(this.auth, (p) => cb(p ? { uid: p.uid, email: p.email } : null));
  }
  penggunaKini(): string | null {
    return this.auth.currentUser?.uid ?? null;
  }
  async masuk(email: string, sandi: string): Promise<void> {
    try {
      await signInWithEmailAndPassword(this.auth, email.trim(), sandi);
    } catch (e) {
      throw galatMasuk(e);
    }
  }
  /** [rev 3.7] The lock screen: the same user's password, checked by Firebase Auth without a new session. */
  async bukaKunci(sandi: string): Promise<void> {
    const u = this.auth.currentUser;
    if (!u?.email) throw new GalatMasuk("LAIN", "Silakan masuk dulu");
    try {
      await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, sandi));
    } catch (e) {
      throw galatMasuk(e);
    }
  }
  async lupaSandi(email: string): Promise<void> {
    try {
      await sendPasswordResetEmail(this.auth, email.trim());
    } catch (e) {
      const kode = String((e as { code?: string }).code ?? "");
      if (kode === "auth/network-request-failed") throw new GalatMasuk("TIDAK_ADA_KONEKSI", "Tidak ada koneksi");
      // Any other answer (an unknown address included) is not shown: the screen says the same either way (7.1).
    }
  }
  async keluar(): Promise<void> {
    await signOut(this.auth);
  }

  // ---- reads (8.2) ----
  async siapaSaya(): Promise<Saya | null> {
    const d = await this.baca("SiapaSaya");
    const p = d.pengguna as R | null;
    if (!p) return null;
    return {
      uid: String(p.uid), nama: String(p.nama), aktif: p.aktif === true,
      keanggotaan: ((p.keanggotaanTokos_on_pengguna as R[]) ?? []).map((k) => {
        const t = k.toko as R;
        return {
          peran: k.peran as Saya["keanggotaan"][number]["peran"],
          toko: {
            id: u(t.id), kode: String(t.kode), nama: String(t.nama), namaNota: String(t.namaNota), mulaiJual: String(t.mulaiJual),
            salinanCetak: n(t.salinanCetak), kunciLayarMenit: n(t.kunciLayarMenit), stokMinus: t.stokMinus === "blokir" ? "blokir" : "peringatan",
            transferAktif: t.transferAktif === true, tempoAktif: t.tempoAktif === true, bayarCampurBoleh: t.bayarCampurBoleh === true,
            laporanPemilikSaja: t.laporanPemilikSaja === true,
            batasDiskonBebas: n(t.batasDiskonBebas), batasDiskonBebasPersen: n(t.batasDiskonBebasPersen), batasOngkirBebas: n(t.batasOngkirBebas),
            ongkirCepat: n(t.ongkirCepat), pembelianOlehSenior: t.pembelianOlehSenior === true, adminPenuh: t.adminPenuh === true,
            merekCetak: typeof t.merekCetak === "string" ? t.merekCetak : null, pesanNota: typeof t.pesanNota === "string" ? t.pesanNota : null,
            aktif: t.aktif === true,
          },
        };
      }),
    };
  }
  async katalogKasir(toko: string, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("KatalogKasir", { toko, batas, lewati }), "vKatalogs").map(keKatalog);
  }
  async katalogKasirSejak(toko: string, sejak: string, batas: number) {
    return ambilDaftar(await this.baca("KatalogKasirSejak", { toko, sejak, batas }), "vKatalogs").map(keKatalog);
  }
  async biayaTerakhirBarang(toko: string, batas: number, lewati: number): Promise<BiayaTerakhirBarang[]> {
    return ambilDaftar(await this.baca("BiayaTerakhirBarang", { toko, batas, lewati }), "vBiayaTerakhirBarangs").map((r) => ({
      barangId: u(r.barangId), biayaSatuan: n(r.biayaSatuan), biayaTambahan: n(r.biayaTambahan), biayaTerakhir: n(r.biayaTerakhir), tanggalMasuk: String(r.tanggalMasuk ?? ""),
    }));
  }
  async daftarPelanggan(toko: string, cari: string, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("CariPelanggan", { toko, pola: polaCari(cari), batas, lewati }), "vPelangganTokos").map((r) => kePelanggan(r, toko));
  }
  async cariPenerimaKomisi(toko: string, cari: string, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("CariPenerimaKomisi", { toko, pola: polaCari(cari), batas, lewati }), "vPelangganTokos").map((r) => kePelanggan(r, toko));
  }
  async pelangganById(toko: string, id: string) {
    const r = ambilDaftar(await this.baca("PelangganById", { toko, id }), "vPelangganTokos")[0];
    return r ? kePelanggan(r, toko) : null;
  }
  async daftarProyek(toko: string, cari: string, batas: number, lewati: number,
    opsi?: { tukang?: string | null; aktif?: boolean | null; tukangAktif?: boolean | null }) {
    // a filter not used is left out, never sent as null: `{ eq: null }` means IS NULL in SQL Connect and would find nothing
    const aktif = opsi?.aktif === undefined ? true : opsi.aktif;
    const saring = tanpaKosong({ tukang: opsi?.tukang, aktif, tukangAktif: opsi?.tukangAktif });
    return ambilDaftar(await this.baca("DaftarProyek", { toko, pola: polaCari(cari), ...saring, batas, lewati }), "vProyeks").map(keProyek);
  }
  async proyekById(toko: string, id: string) {
    const r = ambilDaftar(await this.baca("ProyekById", { toko, id }), "vProyeks")[0];
    return r ? keProyek(r) : null;
  }
  async notaById(toko: string, id: string) {
    const r = ambilDaftar(await this.baca("NotaById", { toko, id }), "notas")[0];
    return r ? notaDariBaca(r) : null;
  }
  async notaByKunci(toko: string, kunci: string) {
    return ambilDaftar(await this.baca("NotaByKunci", { toko, kunci }), "notas").map(notaDariBaca);
  }
  async notaByNomor(toko: string, nomor: string) {
    const r = ambilDaftar(await this.baca("NotaByNomor", { toko, nomor }), "notas")[0];
    return r ? notaDariBaca(r) : null;
  }
  async riwayat(toko: string, dari: string, sampai: string, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("Riwayat", { toko, dari, sampai, batas, lewati }), "vRiwayatNotas").map((r) => keRiwayat(r, toko));
  }
  async riwayatHariIni(toko: string, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("RiwayatHariIni", { toko, batas, lewati }), "vRiwayatNotas").map((r) => keRiwayat(r, toko));
  }
  async riwayatNota(toko: string, notaId: string) {
    const r = ambilDaftar(await this.baca("RiwayatNota", { toko, nota: notaId }), "vRiwayatNotas")[0];
    return r ? keRiwayat(r, toko) : null;
  }
  async tagihanPelanggan(toko: string, pelanggan: string): Promise<Tagihan[]> {
    return ambilDaftar(await this.baca("TagihanPelanggan", { toko, pelanggan }), "vTagihanTerbukas").map((r) => ({
      tokoId: u(r.tokoId ?? toko), pelangganId: u(r.pelangganId ?? pelanggan), jenis: r.jenis === "piutang_awal" ? "piutang_awal" : "nota", notaId: uN(r.notaId),
      piutangAwalId: uN(r.piutangAwalId), nomor: String(r.nomor), tanggal: String(r.tanggal), jatuhTempo: s(r.jatuhTempo),
      jumlahAwal: n(r.jumlahAwal), sisa: n(r.sisa), lewat: r.lewat === true,
    }));
  }
  async sesiKasAktif(toko: string): Promise<KeadaanLaci> {
    const d = await this.baca("SesiKasAktif", { toko });
    const sesi = ((d.vSesiKases as R[] | undefined) ?? [])[0];
    return {
      sesi: sesi ? keSesi(sesi, toko) : null,
      mutasi: ((d.mutasiUangs as R[] | undefined) ?? []).map((m) => {
        const nota = (m.nota ?? null) as R | null;
        return {
          jenis: String(m.jenis), jumlah: n(m.jumlah), catatan: s(m.catatan), waktu: String(m.waktu), dibuatOleh: String(m.dibuatOleh ?? ""),
          notaNomor: nota ? s(nota.nomor) : null,
        };
      }),
    };
  }
  async sesiKasTutup(toko: string, dari: string, sampai: string, batas: number, lewati: number): Promise<SesiKasTutup[]> {
    return ambilDaftar(await this.baca("SesiKasTutup", { toko, dari, sampai, batas, lewati }), "vSesiKases").map(keSesiKasTutup);
  }
  async mutasiSesiKas(toko: string, sesi: string): Promise<MutasiSesiKasBaris[]> {
    return ambilDaftar(await this.baca("MutasiSesiKas", { toko, sesi }), "mutasiUangs").map(keMutasiSesiKas);
  }
  // [rev 3.45] (decision 325) The three reads of the Keuangan screen (pemilik): AsetTetapToko, PinjamanToko (the view VPinjaman, `sisa` = the balance) and
  // SaldoAwalNeracaToko (the highest versi with its lines). These reads carry no dibuat_pada / dibuat_oleh of a loan or an asset (the mapping leaves them empty).
  async daftarAsetTetap(toko: string): Promise<AsetTetap[]> {
    return ambilDaftar(await this.baca("AsetTetapToko", { toko }), "asetTetaps").map(keAsetTetap);
  }
  async daftarPinjaman(toko: string): Promise<Pinjaman[]> {
    return ambilDaftar(await this.baca("PinjamanToko", { toko }), "vPinjamen").map((r) => kePinjaman({ ...r, id: u(r.pinjamanId) }));
  }
  async saldoAwalNeraca(toko: string): Promise<SaldoAwal | null> {
    const r = ambilDaftar(await this.baca("SaldoAwalNeracaToko", { toko }), "saldoAwalNeracas")[0];
    return r ? keSaldoAwal({ ...r, id: u(r.id) }, (r.posisiAwalLains_on_saldoAwalNeraca as R[] | undefined) ?? []) : null;
  }
  // [rev 3.49] (decisions 341, 347) class admin (check field `kantor`): the office cash and the office expenses
  async saldoKasKantor(toko: string): Promise<SaldoKasKantor> {
    return keSaldoKasKantor(ambilDaftar(await this.baca("SaldoKasKantor", { toko }), "vSaldoKases")[0], toko);
  }
  async mutasiKasKantor(toko: string, dari: string, sampai: string, batas: number, lewati: number): Promise<MutasiKasKantorBaris[]> {
    return ambilDaftar(await this.baca("MutasiKasKantor", { toko, dari, sampai, batas, lewati }), "mutasiUangs").map(keMutasiKasKantor);
  }
  async biayaKantor(toko: string, dari: string, sampai: string, batas: number, lewati: number): Promise<BiayaKantorBaris[]> {
    return ambilDaftar(await this.baca("BiayaKantor", { toko, dari, sampai, batas, lewati }), "vBiayas").map(keBiayaKantor);
  }
  async kategoriBiayaToko(toko: string): Promise<KategoriBiaya[]> {
    return ambilDaftar(await this.baca("KategoriBiayaToko", { toko }), "kategoriBiayas").map(keKategoriBiaya);
  }
  async catatanCoretax(toko: string, notaId: string): Promise<CatatanCoretax[]> {
    const nota = ambilDaftar(await this.baca("NotaById", { toko, id: notaId }), "notas")[0];
    return ((nota?.kejadianNotas_on_nota as R[] | undefined) ?? []).filter((k) => k.jenis === "coretax").map((k) => ({
      id: u(k.id), nomor: String(k.coretaxNomor ?? ""), tanggal: String(k.coretaxTanggal ?? ""), status: String(k.coretaxStatus ?? ""),
      dibuatPada: String(k.dibuatPada ?? k.waktu ?? ""), dibuatOleh: String(k.dibuatOleh ?? ""),
    })).sort((x, y) => y.dibuatPada.localeCompare(x.dibuatPada) || y.id.localeCompare(x.id));
  }
  async tugasCoretax(toko: string, selesai: boolean | null, batas: number, lewati: number): Promise<TugasCoretax[]> {
    return ambilDaftar(await this.baca("TugasCoretax", { toko, ...tanpaKosong({ selesai }), batas, lewati }), "vTugasCoretaxes").map((r) => ({
      tugasId: u(r.tugasId), notaId: u(r.notaId), nomor: String(r.nomor), tanggal: String(r.tanggal), total: n(r.total), pelangganId: u(r.pelangganId),
      pembeliNama: String(r.pembeliNama ?? ""), jenisTugas: String(r.jenisTugas ?? ""), jenisEfektif: r.jenisEfektif === "perlu_pengganti" ? "perlu_pengganti" : "perlu_pembatalan",
      dibukaPada: String(r.dibukaPada), coretaxNomor: s(r.coretaxNomor), coretaxTanggal: s(r.coretaxTanggal), coretaxStatus: s(r.coretaxStatus),
      notaPenggantiId: uN(r.notaPenggantiId), notaPenggantiNomor: s(r.notaPenggantiNomor), notaTujuanId: uN(r.notaTujuanId), notaTujuanNomor: s(r.notaTujuanNomor),
      selesai: r.selesai === true, selesaiPada: s(r.selesaiPada),
    }));
  }
  async kartuStok(toko: string, barang: string, batas: number, lewati: number): Promise<KartuStokBaris[]> {
    return ambilDaftar(await this.baca("KartuStok", { toko, barang, batas, lewati }), "mutasiStoks").map(keKartuStok);
  }
  async antrianCetak(toko: string): Promise<AntrianCetak[]> {
    return ambilDaftar(await this.baca("AntrianCetak", { toko }), "antrianCetaks").map((r) => {
      const p = r.pembayaran as R | null;
      return {
        id: u(r.id), jenisDokumen: r.jenisDokumen as AntrianCetak["jenisDokumen"], salinan: n(r.salinan) || 1, cetakUlang: r.cetakUlang === true,
        perangkat: s(r.perangkat), dimintaPada: String(r.dimintaPada), nota: r.nota ? notaDariBaca(r.nota as R) : null,
        // [rev 3.7] kontrak's kwitansiDariBaca: the same Kwitansi as the answer of terima_pembayaran_tempo
        kwitansi: p ? kwitansiDariBaca(p as unknown as PembayaranKwitansiBaca) : null,
        sesiKasId: uN(r.sesiKasId ?? (r.sesiKas as R | null)?.id),
      };
    });
  }
  async persetujuanMenunggu(toko: string): Promise<Persetujuan[]> {
    return ambilDaftar(await this.baca("PersetujuanMenunggu", { toko }), "vPersetujuanMenunggus").map(kePersetujuan);
  }
  async persetujuanMenungguPemilik(toko: string): Promise<Persetujuan[]> {
    return ambilDaftar(await this.baca("PersetujuanMenungguPemilik", { toko }), "vPersetujuanMenunggus").map(kePersetujuan);
  }
  // ---- Supplier and Pembelian (class pembelian) ----
  async daftarSupplier(toko: string, cari: string, batas: number, lewati: number): Promise<Supplier[]> {
    return ambilDaftar(await this.baca("DaftarSupplier", { toko, cari, batas, lewati }), "suppliers").map(keSupplier);
  }
  async pajakKasir(toko: string): Promise<PajakKasirBaris[]> {
    return ambilDaftar(await this.baca("PajakKasir", { toko }), "vPajakKasirs").map((r) => ({
      berlakuMulai: String(r.berlakuMulai), dibuatPada: String(r.dibuatPada ?? ""), pkp: r.pkp === true,
      aturanPembulatan: r.aturanPembulatan === "urutan_brief" ? "urutan_brief" : "urutan_coretax",
      tarifPpnBp: n(r.tarifPpnBp), dppPembilang: n(r.dppPembilang), dppPenyebut: n(r.dppPenyebut),
      komisiSelisihPenuh: r.komisiSelisihPenuh === true, komisiDasarPersen: n(r.komisiDasarPersen), komisiTarifBp: n(r.komisiTarifBp),
    }));
  }
  async pengaturanPajak(toko: string): Promise<PengaturanPajakBaris[]> {
    return ambilDaftar(await this.baca("PengaturanPajakToko", { toko }), "pengaturanPajaks").map((r) => ({
      id: u(r.id), berlakuMulai: String(r.berlakuMulai), pkp: r.pkp === true, tarifPpnBp: n(r.tarifPpnBp), dppPembilang: n(r.dppPembilang),
      dppPenyebut: n(r.dppPenyebut), aturanPembulatan: r.aturanPembulatan === "urutan_brief" ? "urutan_brief" : "urutan_coretax",
      ppnOngkirDikreditkan: r.ppnOngkirDikreditkan === true, dibuatPada: String(r.dibuatPada ?? ""),
      hargaTermasukPpn: r.hargaTermasukPpn !== false, dasarPpnFaktur: r.dasarPpnFaktur === "total" ? "total" : "per_baris",
      dasarPpnEceran: r.dasarPpnEceran === "per_baris" ? "per_baris" : "total", koreksiBulanLaluKurangiPpn: r.koreksiBulanLaluKurangiPpn === true,
      komisiDasarPersen: n(r.komisiDasarPersen), komisiTarifBp: n(r.komisiTarifBp), komisiKodeObjek: s(r.komisiKodeObjek),
      kodeTransaksiDefault: String(r.kodeTransaksiDefault ?? "04"), catatan: s(r.catatan), berlakuSurut: r.berlakuSurut === true,
      komisiSelisihPenuh: r.komisiSelisihPenuh === true,
    }));
  }
  async pengaturanToko(toko: string): Promise<PengaturanTokoBaris | null> {
    const t = (await this.baca("PengaturanToko", { toko })).toko as R | null | undefined;
    if (!t) return null;
    return {
      id: u(t.id), kode: String(t.kode), nama: String(t.nama), namaNota: String(t.namaNota), npwp: s(t.npwp), alamat: s(t.alamat), telepon: s(t.telepon),
      rekeningBank: s(t.rekeningBank), awalanNota: String(t.awalanNota), mulaiJual: String(t.mulaiJual), modalAwalDefault: n(t.modalAwalDefault),
      batasPersetujuanSenior: n(t.batasPersetujuanSenior), batasKasKeluarBebas: n(t.batasKasKeluarBebas), batasDiskonBebas: n(t.batasDiskonBebas),
      batasDiskonBebasPersen: n(t.batasDiskonBebasPersen), batasOngkirBebas: n(t.batasOngkirBebas), ongkirCepat: n(t.ongkirCepat),
      stokMinus: t.stokMinus === "blokir" ? "blokir" : "peringatan", kunciLayarMenit: n(t.kunciLayarMenit), bayarCampurBoleh: t.bayarCampurBoleh === true,
      transferAktif: t.transferAktif === true, tempoAktif: t.tempoAktif === true, laporanPemilikSaja: t.laporanPemilikSaja === true,
      pembelianOlehSenior: t.pembelianOlehSenior === true, adminPenuh: t.adminPenuh === true, diubahPada: String(t.diubahPada ?? ""),
    };
  }
  async daftarPembelian(toko: string, dari: string, sampai: string, batas: number, lewati: number): Promise<TagihanSupplier[]> {
    return ambilDaftar(await this.baca("DaftarPembelian", { toko, dari, sampai, batas, lewati }), "vUtangSuppliers").map(keTagihanSupplier);
  }
  async pembelianById(toko: string, id: string): Promise<PembelianDetail | null> {
    const r = ambilDaftar(await this.baca("PembelianById", { toko, id }), "pembelians")[0];
    return r ? kePembelian(r) : null;
  }
  async pembelianByNomor(toko: string, supplier: string, nomorKunci: string): Promise<PembelianNomor[]> {
    return ambilDaftar(await this.baca("PembelianByNomor", { toko, supplier, nomor: nomorKunci }), "pembelians").map((r) => ({
      id: u(r.id), jenis: r.jenis === "pembalikan" ? "pembalikan" : "pembelian", nomorNota: String(r.nomorNota), tanggalNota: String(r.tanggalNota),
      tanggal: String(r.tanggal), total: n(r.total), membalikPembelianId: uN(r.membalikPembelianId),
    }));
  }
  async kasPembelianTunai(toko: string, dari: string): Promise<KasPembelianTunai[]> {
    return ambilDaftar(await this.baca("KasPembelianTunai", { toko, dari }), "vKasPembelianTunais").map((r) => ({
      mutasiUangId: u(r.mutasiUangId), tanggal: String(r.tanggal), waktu: String(r.waktu ?? ""), jumlah: n(r.jumlah), catatan: s(r.catatan),
      dibuatOleh: String(r.dibuatOleh ?? ""), dikaitkan: n(r.dikaitkan), sisa: n(r.sisa),
    }));
  }
  async tagihanSupplier(toko: string, supplier: string): Promise<TagihanSupplier[]> {
    return ambilDaftar(await this.baca("TagihanSupplier", { toko, supplier }), "vUtangSuppliers").map(keTagihanSupplier);
  }
  async tagihanSupplierSemua(toko: string, supplier: string): Promise<TagihanSupplier[]> {
    return ambilDaftar(await this.baca("TagihanSupplierSemua", { toko, supplier }), "vUtangSuppliers").map(keTagihanSupplier);
  }
  async saldoSupplier(toko: string): Promise<SaldoSupplier[]> {
    return ambilDaftar(await this.baca("SaldoSupplier", { toko }), "vSaldoSuppliers").map((r) => ({
      supplierId: u(r.supplierId), supplierNama: String(r.supplierNama ?? ""), utang: n(r.utang), kredit: n(r.kredit), lewat: n(r.lewat),
      jumlahTagihan: n(r.jumlahTagihan), jatuhTempoTerdekat: s(r.jatuhTempoTerdekat),
    }));
  }
  async daftarPembayaranSupplier(toko: string, dari: string): Promise<PembayaranSupplierBaris[]> {
    return ambilDaftar(await this.baca("DaftarPembayaranSupplier", { toko, dari }), "pembayaranSuppliers").map((r) => ({
      id: u(r.id), supplierId: u(r.supplierId), supplierNama: String((r.supplier as R | undefined)?.nama ?? ""),
      jenis: r.jenis === "pembalikan" ? "pembalikan" : "bayar", tempat: r.tempat === "rekening" ? "rekening" : r.tempat === "kas" ? "kas" : "laci", jumlah: n(r.jumlah),
      referensi: s(r.referensi), catatan: s(r.catatan), tanggal: String(r.tanggal), waktu: String(r.waktu), membalikPembayaranId: uN(r.membalikPembayaranId),
      alasan: s(r.alasan),
      alokasi: ((r.alokasiUtangSuppliers_on_pembayaranSupplier as R[] | undefined) ?? []).map((a) => ({
        pembelianId: uN(a.pembelianId), pembagianOngkirId: uN(a.pembagianOngkirId), jumlah: n(a.jumlah),
      })),
    }));
  }
  // [rev 3.50] (decision 356) the purchase orders (class pembelian)
  async daftarPo(toko: string, f: FilterPo, batas: number, lewati: number): Promise<PoRingkas[]> {
    return ambilDaftar(await this.baca("DaftarPo", { toko, ...tanpaKosong({ status: f.status }), dari: f.dari, sampai: f.sampai, batas, lewati }), "vPos").map(kePo);
  }
  async detailPo(toko: string, id: string): Promise<PoDetail | null> {
    const d = await this.baca("DetailPo", { toko, id });
    const r = daftarPersis(d, "vPos")[0];
    return r ? { po: kePo(r), kop: keKopPo(r), baris: daftarPersis(d, "vPoBarises").map(kePoBaris) } : null;
  }
  async poMenunggu(toko: string): Promise<PoRingkas[]> {
    return ambilDaftar(await this.baca("PoMenunggu", { toko }), "vPos").map(kePo);
  }
  // [rev 3.51] (decision 376) the payroll (class penggajian)
  async daftarKaryawan(toko: string): Promise<Karyawan[]> {
    return daftarPersis(await this.baca("DaftarKaryawan", { toko }), "karyawans").map(keKaryawan);
  }
  async slipGajiPeriode(toko: string, periode: string): Promise<SlipGaji[]> {
    return daftarPersis(await this.baca("SlipGajiPeriode", { toko, periode }), "vSlipGajis").map(keSlipGaji);
  }
  async detailSlipGaji(toko: string, id: string): Promise<SlipGaji | null> {
    const r = daftarPersis(await this.baca("DetailSlipGaji", { toko, id }), "vSlipGajis")[0];
    return r ? keSlipGaji(r) : null;
  }
  // ---- reports (8.4) ----
  async laporanStok(toko: string, f: FilterStok, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("LaporanStok", { toko, ...tanpaKosong({ ...f }), batas, lewati }), "vLaporanStoks").map(peta.stok);
  }
  async laporanStokNilai(toko: string, f: FilterStok, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("LaporanStokNilai", { toko, ...tanpaKosong({ ...f }), batas, lewati }), "vLaporanStokNilais").map(peta.stokNilai);
  }
  async stokAkhirBulan(toko: string, f: FilterStokBulan, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("StokAkhirBulan", { toko, ...tanpaKosong({ ...f }), batas, lewati }), "vStokAkhirBulans").map(peta.stokBulan);
  }
  async stokAkhirBulanNilai(toko: string, f: FilterStokBulan, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("StokAkhirBulanNilai", { toko, ...tanpaKosong({ ...f }), batas, lewati }), "vStokAkhirBulanNilais").map(peta.stokBulanNilai);
  }
  async laporanPenjualan(toko: string, f: FilterPenjualan, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("LaporanPenjualan", { toko, ...tanpaKosong({ ...f }), batas, lewati }), "vLaporanPenjualans").map(peta.penjualan);
  }
  async penjualanHarian(toko: string, f: FilterHarian, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("PenjualanHarian", { toko, ...tanpaKosong({ ...f }), batas, lewati }), "vPenjualanHarians").map(peta.harian);
  }
  async komisiNota(toko: string, f: FilterKomisiNota, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("KomisiNota", { toko, ...tanpaKosong({ ...f }), batas, lewati }), "vKomisiNotas").map(peta.komisiNota);
  }
  async bayarKomisi(toko: string, f: FilterBayarKomisi, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("BayarKomisi", { toko, ...tanpaKosong({ ...f }), batas, lewati }), "vBayarKomisis").map(peta.bayarKomisi);
  }
  async komisiMargin(toko: string, f: FilterKomisiMargin, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("KomisiMargin", { toko, dari: f.dari, sampai: f.sampai, batas, lewati }), "vKomisiMargins").map(peta.komisiMargin);
  }
  async komisiBelumDibayar(toko: string, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("KomisiBelumDibayar", { toko, batas, lewati }), "vKomisiBelumDibayars").map(peta.komisiBelumDibayar);
  }
  async saldoKomisi(toko: string, penerima: string | null, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("SaldoKomisi", { toko, ...tanpaKosong({ penerima }), batas, lewati }), "vSaldoKomisis").map(peta.saldoKomisi);
  }
  async penjualanMargin(toko: string, f: FilterMargin, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("PenjualanMargin", { toko, ...tanpaKosong({ ...f }), batas, lewati }), "vPenjualanMargins").map(peta.margin);
  }
  async piutangUmur(toko: string, f: FilterPiutang, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("PiutangUmur", { toko, ...tanpaKosong({ ...f }), batas, lewati }), "vPiutangUmurs").map(peta.piutang);
  }
  async laporanPembelian(toko: string, f: FilterPembelian, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("LaporanPembelian", { toko, ...tanpaKosong({ ...f }), batas, lewati }), "vLaporanPembelians").map(peta.pembelian);
  }
  async laporanPembelianBaris(toko: string, f: FilterPembelianBaris, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("LaporanPembelianBaris", { toko, ...tanpaKosong({ ...f }), batas, lewati }), "vLaporanPembelianBarises").map(peta.pembelianBaris);
  }
  async laporanOngkir(toko: string, f: FilterOngkir, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("LaporanOngkir", { toko, ...tanpaKosong({ ...f }), batas, lewati }), "vLaporanOngkirs").map(peta.ongkir);
  }
  async laporanKeputusanPpn(toko: string, f: FilterKeputusanPpn, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("LaporanKeputusanPpn", { toko, ...tanpaKosong({ ...f }), batas, lewati }), "vKeputusanPpns").map(peta.keputusanPpn);
  }
  async ppnMasukan(toko: string, f: FilterPpnMasukan, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("PpnMasukan", { toko, ...tanpaKosong({ ...f }), batas, lewati }), "vPpnMasukans").map(peta.ppnMasukan);
  }
  async cekFaktur(toko: string, f: FilterCekFaktur, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("CekFaktur", { toko, ...tanpaKosong({ ...f }), batas, lewati }), "vCekFakturs").map(peta.cekFaktur);
  }
  async perluKeputusanPpn(toko: string) {
    const d = await this.baca("PerluKeputusanPpn", { toko });
    const daftar = (k: string): R[] => (Array.isArray(d[k]) ? (d[k] as R[]) : []);
    return [...daftar("vLaporanPembelians").map(peta.perluPembelian), ...daftar("vLaporanOngkirs").map(peta.perluOngkir)];
  }
  async laporanPengeluaran(toko: string, f: FilterPengeluaran, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("LaporanPengeluaran", { toko, ...tanpaKosong({ ...f }), batas, lewati }), "vLaporanPengeluarans").map(peta.pengeluaran);
  }
  async laporanPengeluaranNilai(toko: string, f: FilterPengeluaranNilai, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("LaporanPengeluaranNilai", { toko, ...tanpaKosong({ ...f }), batas, lewati }), "vLaporanPengeluaranNilais").map(peta.pengeluaran);
  }
  async laporanOpname(toko: string, f: FilterOpname, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("LaporanOpname", { toko, ...tanpaKosong({ ...f }), batas, lewati }), "vLaporanOpnames").map(peta.opname);
  }
  async laporanOpnameBaris(toko: string, f: FilterOpnameBaris, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("LaporanOpnameBaris", { toko, ...tanpaKosong({ ...f }), batas, lewati }), "vLaporanOpnameBarises").map(peta.opnameBaris);
  }
  async laporanOpnameNilai(toko: string, f: FilterOpnameBaris, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("LaporanOpnameNilai", { toko, ...tanpaKosong({ ...f }), batas, lewati }), "vLaporanOpnameNilais").map(peta.opnameNilai);
  }
  async namaAnggota(toko: string): Promise<{ uid: string; nama: string }[]> {
    return ambilDaftar(await this.baca("NamaAnggota", { toko }), "keanggotaanTokos")
      .map((r) => ({ uid: String((r.pengguna as R | undefined)?.uid ?? ""), nama: String((r.pengguna as R | undefined)?.nama ?? "") }))
      .filter((x) => x.uid);
  }
  async anggotaToko(toko: string): Promise<AnggotaToko[]> {
    return ambilDaftar(await this.baca("NamaAnggota", { toko }), "keanggotaanTokos")
      .map(keAnggotaToko)
      .filter((x) => x.uid);
  }
  /** [Builder decision] `PenyetujuToko($toko)` (operasional, baca.gql): the active kasir_senior and pemilik
   *  of the store with their names, so the PIN dialog can name the approver. Not in 8.2. */
  async penyetuju(toko: string): Promise<Penyetuju[]> {
    return ambilDaftar(await this.baca("PenyetujuToko", { toko }), "keanggotaanTokos")
      .filter((r) => (r.pengguna as R | undefined)?.aktif !== false)
      .map((r) => ({
        uid: String((r.pengguna as R | undefined)?.uid ?? r.penggunaUid), nama: String((r.pengguna as R | undefined)?.nama ?? ""),
        peran: r.peran as Penyetuju["peran"],
      }));
  }
  async daftarGalat(toko: string, dari: string, sampai: string): Promise<Galat[]> {
    return ambilDaftar(await this.baca("DaftarGalat", { toko, dari, sampai }), "daftarGalats").map((r) => ({
      id: u(r.id), waktu: String(r.waktu), uid: s(r.uid), aksi: s(r.aksi), jenis: r.jenis === "galat" ? "galat" : "penolakan",
      kode: String(r.kode), pesan: String(r.pesan), rincian: r.rincian ?? null, kunci: uN(r.kunci),
    }));
  }
  async logAudit(toko: string, dari: string, sampai: string, tabel: string[], batas: number, lewati: number): Promise<BarisAudit[]> {
    return ambilDaftar(await this.baca("LogAudit", { toko, dari, sampai, tabel, batas, lewati }), "logAudits").map((r) => ({
      id: u(r.id), waktu: String(r.waktu), uid: s(r.uid), aksi: String(r.aksi), tabel: String(r.tabel), rekamanId: String(r.rekamanId),
      sebelum: r.sebelum ?? null, sesudah: r.sesudah ?? null, jalur: s(r.jalur), tokoId: uN(r.tokoId), tokoLihat: uN(r.tokoLihat),
    }));
  }
  /** NotaDitahan($toko) (operasional, baca.gql): the store's held carts with status 'ditahan'. */
  async notaDitahan(toko: string): Promise<NotaDitahan[]> {
    return ambilDaftar(await this.baca("NotaDitahan", { toko }), "notaDitahans").map((r) => ({
      id: u(r.id), kasirUid: String(r.kasirUid), namaTahan: String(r.namaTahan), muatan: (r.muatan as R) ?? {},
      status: r.status as NotaDitahan["status"], dibuatPada: String(r.dibuatPada),
    }));
  }
  async jawabanAksi(toko: string, kunci: string): Promise<SlipAksi[]> {
    return ambilDaftar(await this.baca("JawabanAksi", { toko, kunci }), "permintaanAksis").map((r) => ({
      id: u(r.id), hasil: String(r.hasil), kode: s(r.kode), jawaban: r.jawaban, dibuatPada: String(r.dibuatPada),
    }));
  }

  // ---- the owner's stock counts (4.9, 8.2 class pemilik) ----
  async daftarOpname(toko: string, batas: number, lewati: number) {
    return ambilDaftar(await this.baca("DaftarOpname", { toko, batas, lewati }), "vStokOpnames").map(petaOpname.ringkas);
  }
  async tinjauOpname(toko: string, opname: string) {
    return ambilDaftar(await this.baca("TinjauOpname", { toko, opname }), "vTinjauOpnames").map(petaOpname.tinjau);
  }
  async tautanOpname(toko: string, opname: string) {
    return ambilDaftar(await this.baca("TautanOpname", { toko, opname }), "vTautanHitungs").map(petaOpname.tautan);
  }
  async hitungPc(toko: string): Promise<DataHitungPc> {
    const d = await this.baca("HitungPc", { toko });
    return {
      opname: ambilDaftar(d, "vStokOpnames").map(petaOpname.opnamePc), barang: ambilDaftar(d, "barangs").map(petaOpname.barangPc),
      // read by exact name: ambilDaftar falls back to any list when its name is missing, which would show another list as the sends
      kiriman: [...daftarPersis(d, "pcs").map((r) => petaOpname.kirimanPc(r, true)), ...daftarPersis(d, "ponsels").map((r) => petaOpname.kirimanPc(r, false))]
        .sort((x, y) => (y.dipakaiPada ?? "").localeCompare(x.dipakaiPada ?? "") || y.id.localeCompare(x.id)),
    };
  }
  async riwayatStokOpname(toko: string, opname: string) {
    return ambilDaftar(await this.baca("RiwayatStokOpname", { toko, opname }), "vRiwayatStokOpnames").map(petaOpname.riwayat);
  }

  // ---- writes (7.5) ----
  async aksiSekali(aksi: string, toko: string, kunci: string, muatan: R): Promise<Jawaban> {
    const vars = { aksi, toko, kunci, muatan };
    try {
      if (this.rute === "C") {
        const r = await httpsCallable<R, Jawaban>(this.fungsi, "aksiPos")(vars);
        return r.data;
      }
      const nama = this.rute === "B" ? "AjukanAksi" : this.rute === "A" ? "AksiLangsung" : "AksiLangsungDml";
      const r = await executeMutation(mutationRef<R, R>(this.dc, nama, vars));
      const d = r.data as R;
      const j = this.rute === "B" ? ((d.query as R | undefined)?.permintaanAksi as R | undefined)?.jawaban : (d.hasil as R | undefined)?.jawaban;
      if (!j) throw new GalatTransport("jawaban kosong", "other", null);
      return j as unknown as Jawaban;
    } catch (e) {
      throw keGalatTransport(e);
    }
  }
  /** [Builder decision] The approval decision goes to the PIN function as method `putuskan` (7.4: the
   *  function checks the PIN, or the phone sign-in, and files putuskan_persetujuan on jalur S). */
  async putuskanPersetujuan(m: MasukanPutusan) {
    try {
      const r = await httpsCallable<R, Jawaban<never>>(this.fungsi, "pinPos")({ metode: "putuskan", ...m });
      return r.data;
    } catch (e) {
      throw keGalatTransport(e);
    }
  }
  /** [rev 3.23] (decision 294) Setting a PIN: pinPos method `atur`, which hashes the PIN and files simpan_pin. */
  async aturPin(m: { toko: string; kunci: string; pin: string; pengguna_uid?: string }): Promise<Jawaban> {
    try {
      const r = await httpsCallable<R, Jawaban>(this.fungsi, "pinPos")({ metode: "atur", ...m });
      if (!r.data) throw new GalatTransport("jawaban kosong", "other", null);
      return r.data;
    } catch (e) {
      throw keGalatTransport(e);
    }
  }
  /** The signed-in link maker (7.6): the function makes the code, so the code travels only in its reply. */
  async buatTautanHitung(m: MasukanBuatTautan): Promise<HasilBuatTautan> {
    try {
      const r = await httpsCallable<R, HasilBuatTautan>(this.fungsi, "buatTautanHitung")({ ...m });
      return r.data;
    } catch (e) {
      throw keGalatTransport(e);
    }
  }
  /** The public count-link function: method `buka` (7.6). The code travels in the POST body only. */
  async bukaTautanHitung(kode: string, perangkat: string): Promise<HasilBukaTautan> {
    try {
      const r = await httpsCallable<R, HasilBukaTautan>(this.fungsi, "tautanHitung")({ metode: "buka", kode, perangkat });
      return r.data;
    } catch (e) {
      throw keGalatTransport(e);
    }
  }
  /** The same function, method `kirim`: `kunci` is the phone's own key, kept until an ok answer. */
  async kirimTautanHitung(m: MasukanKirimTautan): Promise<HasilKirimTautan> {
    try {
      const r = await httpsCallable<R, HasilKirimTautan>(this.fungsi, "tautanHitung")({ metode: "kirim", ...m });
      return r.data;
    } catch (e) {
      throw keGalatTransport(e);
    }
  }
  /** The count assistant function (decisions 277, 278): the lines the phone could not read; proposals come back. */
  async bacaBarisHitung(kode: string, perangkat: string, baris: string[]): Promise<HasilBacaBaris> {
    try {
      const r = await httpsCallable<R, HasilBacaBaris>(this.fungsi, "bacaBarisHitung")({ kode, perangkat, baris });
      return r.data;
    } catch (e) {
      throw keGalatTransport(e);
    }
  }
}
