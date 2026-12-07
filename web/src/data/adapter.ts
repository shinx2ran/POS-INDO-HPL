// The one data layer the screens talk to (proposal: "the screens never call SQL Connect themselves").
// Two implementations: `firebase.ts` (Firebase Auth, SQL Connect operations of dataconnect/connector,
// the functions aksiPos and pinPos) and `palsu.ts` (an in-memory fake used by the UI tests, the
// Playwright smoke test and demos). Switching the route (7.5) or the backend changes only this layer.
import type { Jawaban } from "@pos/kontrak";
import type {
  AntrianCetak,
  BarisKatalog,
  BarisRiwayat,
  Galat,
  KeadaanLaci,
  NotaDitahan,
  NotaLengkap,
  PelangganToko,
  Penyetuju,
  Persetujuan,
  Saya,
  SlipAksi,
  Tagihan,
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
  daftarPelanggan(toko: string, cari: string, batas: number, lewati: number): Promise<PelangganToko[]>;
  /** [rev 3.7] One customer of the store by id, active or not (PelangganById); null when the store has none. */
  pelangganById(toko: string, id: string): Promise<PelangganToko | null>;
  notaById(toko: string, id: string): Promise<NotaLengkap | null>;
  notaByKunci(toko: string, kunci: string): Promise<NotaLengkap[]>;
  notaByNomor(toko: string, nomor: string): Promise<NotaLengkap | null>;
  riwayat(toko: string, dari: string, sampai: string, batas: number, lewati: number): Promise<BarisRiwayat[]>;
  riwayatHariIni(toko: string, batas: number, lewati: number): Promise<BarisRiwayat[]>;
  tagihanPelanggan(toko: string, pelanggan: string): Promise<Tagihan[]>;
  sesiKasAktif(toko: string): Promise<KeadaanLaci>;
  antrianCetak(toko: string): Promise<AntrianCetak[]>;
  persetujuanMenunggu(toko: string): Promise<Persetujuan[]>;
  penyetuju(toko: string): Promise<Penyetuju[]>;
  daftarGalat(toko: string, dari: string, sampai: string): Promise<Galat[]>;
  notaDitahan(toko: string): Promise<NotaDitahan[]>;
  jawabanAksi(toko: string, kunci: string): Promise<SlipAksi[]>;
  // Writes: one transport call, no retry (kirim.ts retries). Throws GalatTransport when the outcome is unknown.
  aksiSekali(aksi: string, toko: string, kunci: string, muatan: Record<string, unknown>): Promise<Jawaban>;
  /** The PIN function (pinPos): decides an approval request after checking the approver (7.4). */
  putuskanPersetujuan(m: MasukanPutusan): Promise<Jawaban<{ putusan?: { id: string; sendiri: boolean }; terkunci?: boolean; cocok?: boolean }>>;
}
