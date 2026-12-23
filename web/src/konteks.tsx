// App-wide state: the adapter, the signed-in user (SiapaSaya), the store in the top bar, the device
// copy of the catalogue, and the connection state ("Tidak ada koneksi").
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Kwitansi } from "@pos/kontrak";
import type { Adapter, PenggunaAuth } from "./data/adapter.ts";
import type { Keanggotaan, NotaLengkap, Saya } from "./data/jenis.ts";
import type { KomisiBayar } from "./data/keranjang.ts";
import { Katalog, type PenyimpanKatalog } from "./data/katalog.ts";
import { tanggalWib } from "./data/waktu.ts";

// ---- connection ----
/**
 * Online unless the browser says offline or the last call failed in transport. Any later call that
 * succeeds clears the failed flag (tandai(false)), and so does the browser's 'online' event, so a screen
 * never stays "Tidak ada koneksi" after the connection is back (review of the cashier core).
 */
class Koneksi {
  private gagal = false;
  private pendengar = new Set<() => void>();
  constructor() {
    if (typeof window !== "undefined") window.addEventListener("online", () => this.tandai(false));
  }
  dengar = (f: () => void) => {
    this.pendengar.add(f);
    const ubah = () => f();
    window.addEventListener("online", ubah);
    window.addEventListener("offline", ubah);
    return () => {
      this.pendengar.delete(f);
      window.removeEventListener("online", ubah);
      window.removeEventListener("offline", ubah);
    };
  };
  putus = (): boolean => (typeof navigator !== "undefined" && navigator.onLine === false) || this.gagal;
  tandai(gagal: boolean): void {
    if (this.gagal === gagal) return;
    this.gagal = gagal;
    for (const f of this.pendengar) f();
  }
}

/** Something to print right now (the print view), kept in memory only. */
export type Cetakan =
  /** `lain`: the second nota of a two-store cart, printed after the first in the same print view (each with its own copies).
   *  `baruDibayar` (display only): set by the till right after it saved the nota (a sale or a Koreksi), so the print view may show
   *  the change to hand over; a reprint never sets it. */
  | { jenis: "nota"; nota: NotaLengkap; salinan: number; kembaliKe: string; lain?: { nota: NotaLengkap; salinan: number }; baruDibayar?: true;
      /** [rev 3.53] the saved notas with a commission, for the "Untuk tukang" panel of the print view (never printed) */
      komisi?: readonly KomisiBayar[];
      /** [rev 3.54] after a Koreksi with a commission: the sentence that says where it can be paid (no amount; never printed) */
      sisaTukang?: string }
  /** kwitansi: kontrak's Kwitansi (the answer's, or kwitansiDariBaca of a payment read), printed by kwitansiUntukCetak */
  | { jenis: "kwitansi"; kwitansi: Kwitansi; salinan: number; kembaliKe: string }
  | { jenis: "ringkasan_kas"; ringkasan: Record<string, unknown>; salinan: number; kembaliKe: string; judul: string };

interface NilaiApp {
  adapter: Adapter;
  katalog: Katalog;
  auth: PenggunaAuth | null | undefined; // undefined: not known yet
  saya: Saya | null;
  galatSaya: string | null;
  muatUlangSaya: () => Promise<void>;
  tokoAktif: Keanggotaan | null;
  pilihToko: (id: string) => void;
  /** member stores whose selling has started (device date, display only), not as konsultan or admin: searched by Kasir (8.5.3) */
  tokoJual: Keanggotaan[];
  putus: boolean;
  tandaiKoneksi: (gagal: boolean) => void;
  cetakan: Cetakan | null;
  aturCetakan: (c: Cetakan | null) => void;
  perangkat: string;
}

const Konteks = createContext<NilaiApp | null>(null);

export function useApp(): NilaiApp {
  const k = useContext(Konteks);
  if (!k) throw new Error("useApp outside <PenyediaApp>");
  return k;
}

export const VERSI_APP = "1";

export function PenyediaApp({ adapter, penyimpan, children, projek = "pos" }: { adapter: Adapter; penyimpan?: PenyimpanKatalog; children: ReactNode; projek?: string }) {
  const katalog = useMemo(() => new Katalog(adapter, { projek, versiApp: VERSI_APP, penyimpan }), [adapter, penyimpan, projek]);
  const koneksi = useMemo(() => new Koneksi(), []);
  const putus = useSyncExternalStore(koneksi.dengar, koneksi.putus, () => false);
  const [auth, setAuth] = useState<PenggunaAuth | null | undefined>(undefined);
  const [sayaTermuat, setSaya] = useState<Saya | null>(null);
  const [galatTermuat, setGalat] = useState<{ uid: string | null; pesan: string } | null>(null);
  const [tokoId, setTokoId] = useState<string | null>(() => (typeof localStorage !== "undefined" ? localStorage.getItem("pos:toko") : null));
  // [rev 3.54] (PLAN.md R2g, finding 44) what is printed belongs to the user who made it: with another user in the same tab neither the nota nor
  // its "Untuk tukang" panel is there; the same user signing in again still has it (uid null: made before the sign-in was known, nobody's in particular)
  const uidMasuk = auth?.uid ?? null;
  // [rev 3.56] who is signed in and the error of reading it count only for the uid signed in now: when another user takes over the tab without a
  // sign-out in between (a second tab), the gate takes the old user's pages away at once and shows "Memuat…" or that user's own error with "Coba lagi"
  const saya = sayaTermuat && sayaTermuat.uid === uidMasuk ? sayaTermuat : null;
  const galatSaya = galatTermuat && galatTermuat.uid === uidMasuk ? galatTermuat.pesan : null;
  const [milikCetakan, setMilikCetakan] = useState<{ uid: string | null; isi: Cetakan } | null>(null);
  const cetakan = milikCetakan && (milikCetakan.uid === null || milikCetakan.uid === uidMasuk) ? milikCetakan.isi : null;
  // what a screen of an earlier user finishes late (a sale answered after somebody else signed in) neither replaces nor clears the print of the user now
  const uidKini = useRef(uidMasuk);
  uidKini.current = uidMasuk;
  const aturCetakan = useCallback((c: Cetakan | null) => {
    if (uidKini.current !== null && uidKini.current !== uidMasuk) return;
    setMilikCetakan(c ? { uid: uidMasuk, isi: c } : null);
  }, [uidMasuk]);
  useEffect(() => { if (uidMasuk) setMilikCetakan((x) => (x && x.uid !== null && x.uid !== uidMasuk ? null : x)); }, [uidMasuk]);
  const perangkat = useMemo(() => {
    if (typeof localStorage === "undefined") return "Perangkat";
    return localStorage.getItem("pos:perangkat") ?? (/Mobi|Android/i.test(navigator.userAgent) ? "Ponsel" : "PC kasir");
  }, []);

  useEffect(() => adapter.pantauMasuk(setAuth), [adapter]);

  const muatUlangSaya = useCallback(async () => {
    const uid = adapter.penggunaKini();
    try {
      const s = await adapter.siapaSaya();
      // [rev 3.56] a slow answer (or error, below) asked for an earlier user is dropped: the user signed in now has a request of its own
      if (adapter.penggunaKini() !== uid || (s && s.uid !== uid)) return;
      setSaya(s);
      setGalat(s ? null : { uid, pesan: "Akun ini belum terdaftar di toko mana pun" });
      koneksi.tandai(false);
      if (s) await katalog.bersihkan(s.keanggotaan.map((k) => k.toko.id));
    } catch (e) {
      if (adapter.penggunaKini() !== uid) return;
      setGalat({ uid, pesan: e instanceof Error ? e.message : String(e) });
      koneksi.tandai(true);
    }
  }, [adapter, katalog, koneksi]);

  useEffect(() => {
    // what is kept of another user goes too, so that it cannot come back when that user signs in again
    setSaya((s) => (s && s.uid === auth?.uid ? s : null));
    setGalat((g) => (g && g.uid === auth?.uid ? g : null));
    if (auth) void muatUlangSaya();
  }, [auth, muatUlangSaya]);

  // [rev 3.56] A till left open across a store's start date: nothing else renders the app at midnight, so the day is watched here (as Kasir's
  // hariPajak) and a new day renders it. The date itself is read at each render, so any other render has the right day too.
  const hari = tanggalWib(new Date());
  const [, setHari] = useState(hari);
  useEffect(() => {
    const lihatHari = () => setHari(tanggalWib(new Date()));
    const t = setInterval(lihatHari, 30_000);
    window.addEventListener("focus", lihatHari);
    document.addEventListener("visibilitychange", lihatHari);
    return () => { clearInterval(t); window.removeEventListener("focus", lihatHari); document.removeEventListener("visibilitychange", lihatHari); };
  }, []);
  const anggota = saya?.keanggotaan.filter((k) => k.toko.aktif) ?? [];
  const tokoAktif = anggota.find((k) => k.toko.id === tokoId) ?? anggota.find((k) => k.toko.mulaiJual <= hari) ?? anggota[0] ?? null;
  // [rev 3.47] (decision 328) an admin is never at the till, as a konsultan
  const tokoJual = anggota.filter((k) => k.toko.mulaiJual <= hari && k.peran !== "konsultan" && k.peran !== "admin");
  const pilihToko = useCallback((id: string) => {
    setTokoId(id);
    if (typeof localStorage !== "undefined") localStorage.setItem("pos:toko", id);
  }, []);

  const tandaiKoneksi = useCallback((g: boolean) => koneksi.tandai(g), [koneksi]);   // stable: a dependency of screen callbacks
  const nilai: NilaiApp = {
    adapter, katalog, auth, saya, galatSaya, muatUlangSaya, tokoAktif, pilihToko, tokoJual, putus,
    tandaiKoneksi, cetakan, aturCetakan, perangkat,
  };
  return <Konteks.Provider value={nilai}>{children}</Konteks.Provider>;
}
