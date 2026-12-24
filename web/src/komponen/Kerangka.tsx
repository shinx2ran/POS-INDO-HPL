// The frame around every signed-in screen: the left sidebar (store, the menu by role, user and Keluar; narrow or drawer), the catalogue
// copy-age badge (8.5.2), "Tidak ada koneksi" and Keluar.
// [quick Kasir] The one Kasir lives here, not in a route: on /kasir it is the page, on every other page except the print view it
// is a slide-over panel opened by the floating "Kasir" button (or F7). One instance only, so the cart is the same in both and
// survives closing; while it is not on show it is hidden and its keys are off (Kasir's `aktif`).
// The practice copy and the dress rehearsal carry a bar with their nota header; the Persetujuan entry carries the number waiting.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { NavLink, Outlet, useLocation, useNavigate, useOutletContext } from "react-router";
import { useApp } from "../konteks.tsx";
import { Kasir, pesanKasirPenuh, type SebabKasir } from "../hal/Kasir.tsx";
import { adaNiatTerbuka, useAdaNiatTerbuka } from "./niat.ts";
import { BannerVersi } from "./BannerVersi.tsx";
import { adaRagu, dengarRagu, PESAN_KELUAR_RAGU } from "../data/ragu.ts";
import { teksVersi } from "../data/versi.ts";
import { KasirDipesan } from "./DaftarDitahan.tsx";
import { KunciLayar } from "./KunciLayar.tsx";
import { useGerak } from "./useGerak.ts";
import { jebakTab } from "./useJebakFokus.ts";
import { useJumlahPersetujuan } from "./useJumlahPersetujuan.ts";
import { BannerKoneksi, PesanInfo, Tombol } from "./umum.tsx";
import {
  type Ikon, IkonCetak, IkonArsipNota, IkonArsipSuratJalan, IkonDaftarWaktu, IkonDitahan, IkonGalat, IkonGedung, IkonGembok, IkonGigi, IkonKas, IkonKasir, IkonKeluar, IkonKeranjang, IkonKeuangan,
  IkonHitungStok, IkonKotak, IkonLabel, IkonLaporan, IkonNota, IkonOpname, IkonPanah, IkonPelanggan, IkonPenjualan, IkonPenyesuaian, IkonPersetujuan, IkonRiwayat, IkonTempo, IkonTruk, IkonUtang,
} from "./ikon.tsx";

/** 8.5.2: "Data N mnt lalu" after 3 minutes, "Data lama (N mnt) – harga & stok bisa berubah" after 15. */
export function teksUmur(ms: number | null): { teks: string; lama: boolean } | null {
  if (ms === null) return null;
  const mnt = Math.floor(ms / 60_000);
  if (mnt > 15) return { teks: `Data lama (${mnt} mnt) – harga & stok bisa berubah`, lama: true };
  if (mnt > 3) return { teks: `Data ${mnt} mnt lalu`, lama: false };
  return null;
}

function LencanaUmur() {
  const { katalog, tokoJual } = useApp();
  useSyncExternalStore((f) => katalog.dengar(f), () => katalog.nomorVersi);
  const [, detak] = useState(0);
  useEffect(() => {
    const t = setInterval(() => detak((x) => x + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  const umur = tokoJual.map((t) => katalog.umur(t.toko.id)).filter((x): x is number => x !== null);
  const u = teksUmur(umur.length ? Math.max(...umur) : null);
  if (!u) return null;
  return <div className="jangan-cetak px-3 pt-2"><span data-testid="umur-data" className={`rounded px-2 py-0.5 text-xs ${u.lama ? "bg-red-600 text-white" : "bg-amber-200"}`}>{u.teks}</span></div>;
}

/**
 * [rev 3.8] 4.6 Roles: the purchase screens are the owner's, and a senior's while the store's pembelian_oleh_senior is on.
 * [rev 3.47] (decision 329) And an admin's while the store's admin_penuh is on.
 */
export function bolehPembelian(k: { peran: string; toko: { pembelianOlehSenior: boolean; adminPenuh?: boolean } } | null | undefined): boolean {
  return !!k && (k.peran === "pemilik" || (k.peran === "kasir_senior" && k.toko.pembelianOlehSenior) || (k.peran === "admin" && k.toko.adminPenuh === true));
}

/** [rev 3.47] (decision 328) The back-office role: never at the till (no Kasir, no quick Kasir, none of the till's reads). */
export function adalahAdmin(k: { peran: string } | null | undefined): boolean {
  return k?.peran === "admin";
}

/**
 * 8.1 class laporan: the owner, and every member of a store whose laporanPemilikSaja is false (the server refuses anyone else).
 * [rev 3.47] (decision 331) Never an admin.
 */
export function bolehLaporan(k: { peran: string; toko: { laporanPemilikSaja: boolean } } | null | undefined): boolean {
  return !!k && k.peran !== "admin" && (k.peran === "pemilik" || !k.toko.laporanPemilikSaja);
}

/**
 * [rev 3.41] Decision 304's rule as a screen needs it: may this member open ANY nota of the store, not only the ones they saved? The
 * owner and a senior always; everyone in a store whose laporanPemilikSaja is false. (The reads decide; this only keeps a screen from
 * offering a link that would answer "Nota tidak ditemukan".)
 */
export function bolehSemuaNota(k: { peran: string; toko: { laporanPemilikSaja: boolean } } | null | undefined): boolean {
  return !!k && k.peran !== "admin" && (k.peran === "pemilik" || k.peran === "kasir_senior" || !k.toko.laporanPemilikSaja);
}

/**
 * 8.1 class pajak (PpnMasukan): the owner, and the konsultan of a store that is not laporanPemilikSaja.
 * [rev 3.47] (decision 331) And the admin of a store whose admin_penuh is on.
 */
export function bolehPajak(k: { peran: string; toko: { laporanPemilikSaja: boolean; adminPenuh?: boolean } } | null | undefined): boolean {
  return !!k && (k.peran === "pemilik" || (k.peran === "konsultan" && !k.toko.laporanPemilikSaja) || (k.peran === "admin" && k.toko.adminPenuh === true));
}

/**
 * [rev 3.49] (decision 341) 8.1 class admin (check field `kantor`): the back office's own money (Kas kantor, Biaya): the owner, and the
 * admin of a store whose admin_penuh is on. Never the senior, the kasir or the consultant.
 */
export function bolehKantor(k: { peran: string; toko: { adminPenuh?: boolean } } | null | undefined): boolean {
  return !!k && (k.peran === "pemilik" || (k.peran === "admin" && k.toko.adminPenuh === true));
}

/** The Laporan entry shows when any of its reports may be read by the role (laporan, pembelian or pajak class). */
export function bolehAdaLaporan(k: { peran: string; toko: { laporanPemilikSaja: boolean; pembelianOlehSenior: boolean } } | null | undefined): boolean {
  return bolehLaporan(k) || bolehPembelian(k) || bolehPajak(k);
}

/** `admin`: [rev 3.47] the item is in an admin's menu (an admin sees only these, and each one's other rules still apply); `pajak`: class pajak;
 *  `kantor`: [rev 3.49] class admin (bolehKantor). */
type Butir = { ke: string; teks: string; Ikon: Ikon; peran?: string[]; pembelian?: boolean; laporan?: boolean; pajak?: boolean; admin?: boolean; kantor?: boolean };
type Entri = ({ id?: undefined } & Butir) | { id: string; teks: string; Ikon: Ikon; butir: Butir[] };

/** The menu: top-level links and collapsible groups (the ids are kept in localStorage "pos:menu:grup"). Role rules are per item. */
const MENU: Entri[] = [
  { ke: "/admin", teks: "Beranda admin", Ikon: IkonGedung, peran: ["admin"], admin: true },
  { ke: "/kasir", teks: "Kasir", Ikon: IkonKasir },
  { ke: "/persetujuan", teks: "Persetujuan", Ikon: IkonPersetujuan },
  { id: "penjualan", teks: "PENJUALAN", Ikon: IkonPenjualan, butir: [
    { ke: "/riwayat", teks: "Riwayat", Ikon: IkonRiwayat },
    { ke: "/arsip-nota", teks: "Arsip nota", Ikon: IkonArsipNota },
    { ke: "/arsip-surat-jalan", teks: "Arsip surat jalan", Ikon: IkonArsipSuratJalan },
    { ke: "/ditahan", teks: "Ditahan", Ikon: IkonDitahan },
    { ke: "/daftar-cetak", teks: "Daftar cetak", Ikon: IkonCetak },
    { ke: "/pelanggan", teks: "Pelanggan", Ikon: IkonPelanggan, peran: ["kasir", "kasir_senior", "pemilik"] },
    { ke: "/komisi", teks: "Proyek & Komisi", Ikon: IkonPelanggan, peran: ["kasir", "kasir_senior", "pemilik"] },
  ] },
  { id: "keuangan", teks: "KEUANGAN", Ikon: IkonKeuangan, butir: [
    { ke: "/kas", teks: "Kas harian", Ikon: IkonKas },
    { ke: "/tempo", teks: "Bayar tempo", Ikon: IkonTempo },
    { ke: "/utang", teks: "Utang supplier", Ikon: IkonUtang, pembelian: true, admin: true },
    // [rev 3.49] (decisions 337-342) the office cash: the owner, and the admin where the store's admin_penuh is on (class admin)
    { ke: "/kas-kantor", teks: "Kas kantor", Ikon: IkonKas, kantor: true, admin: true },
    // [rev 3.49] (decisions 343-347) the office expenses and their categories: the same class admin
    { ke: "/biaya", teks: "Biaya", Ikon: IkonKeuangan, kantor: true, admin: true },
    // [rev 3.51] (decision 372) the payroll (class penggajian): the owner and EVERY admin, also where admin_penuh is off (there the admin sees
    // only these and its home)
    { ke: "/karyawan", teks: "Karyawan", Ikon: IkonPelanggan, peran: ["pemilik", "admin"], admin: true },
    { ke: "/gaji", teks: "Gaji karyawan", Ikon: IkonKas, peran: ["pemilik", "admin"], admin: true },
    { ke: "/sesi-kas", teks: "Sesi kas", Ikon: IkonDaftarWaktu, peran: ["pemilik"] },
    { ke: "/tugas-coretax", teks: "Tugas Coretax", Ikon: IkonNota, peran: ["pemilik"] },
    { ke: "/keputusan-ppn", teks: "Keputusan PPN masukan", Ikon: IkonNota, peran: ["pemilik"] },
    { ke: "/keuangan", teks: "Keuangan", Ikon: IkonKeuangan, peran: ["pemilik"] },
  ] },
  { id: "pembelian", teks: "PEMBELIAN", Ikon: IkonTruk, butir: [
    { ke: "/pembelian", teks: "Pembelian", Ikon: IkonKeranjang, pembelian: true, admin: true },
    // [rev 3.50] (decision 357) the purchase orders: the owner, and the admin where the store's admin_penuh is on (class pembelian)
    { ke: "/po", teks: "Pesanan pembelian (PO)", Ikon: IkonNota, peran: ["pemilik", "admin"], pembelian: true, admin: true },
    // [rev 3.47] the admin has no Laporan: its freight bills and the input tax list are linked here
    { ke: "/pembelian/ongkir", teks: "Tagihan ongkir", Ikon: IkonTruk, peran: ["admin"], pembelian: true, admin: true },
    { ke: "/supplier", teks: "Supplier", Ikon: IkonGedung, pembelian: true, admin: true },
    { ke: "/laporan/ppn", teks: "PPN masukan", Ikon: IkonNota, peran: ["admin"], pajak: true, admin: true },
    // [rev 3.48] (decisions 332-335) the faktur check: the owner, and the admin where the store's admin_penuh is on (class pajak);
    // (decision 336) the consultant too where class pajak lets it read (the page is read only for it)
    { ke: "/pajak/cek-faktur", teks: "Cek faktur pajak", Ikon: IkonNota, peran: ["pemilik", "admin", "konsultan"], pajak: true, admin: true },
  ] },
  { id: "barang", teks: "BARANG & STOK", Ikon: IkonKotak, butir: [
    { ke: "/barang", teks: "Barang", Ikon: IkonLabel, peran: ["pemilik"] },
    { ke: "/opname", teks: "Stok opname", Ikon: IkonOpname, peran: ["pemilik"] },
    { ke: "/kartu-stok", teks: "Kartu stok", Ikon: IkonDaftarWaktu, peran: ["pemilik"] },
    { ke: "/opname/hitung", teks: "Hitung stok", Ikon: IkonHitungStok, peran: ["kasir", "kasir_senior", "pemilik"] },
    { ke: "/stok/penyesuaian", teks: "Penyesuaian stok", Ikon: IkonPenyesuaian, peran: ["kasir_senior", "pemilik"] },
  ] },
  { ke: "/laporan", teks: "Laporan", Ikon: IkonLaporan, laporan: true },
  { id: "pengaturan", teks: "PENGATURAN", Ikon: IkonGigi, butir: [
    { ke: "/pengaturan-toko", teks: "Pengaturan toko", Ikon: IkonGedung, peran: ["pemilik"] },
    { ke: "/pengaturan-pajak", teks: "Pengaturan pajak", Ikon: IkonKeuangan, peran: ["pemilik"] },
    { ke: "/pengaturan-nota", teks: "Pengaturan nota", Ikon: IkonNota, peran: ["pemilik"] },
    { ke: "/anggota", teks: "Anggota toko", Ikon: IkonPelanggan, peran: ["pemilik"] },
    { ke: "/pin", teks: "PIN", Ikon: IkonGembok, peran: ["kasir", "kasir_senior", "pemilik"] },
    { ke: "/riwayat-perubahan", teks: "Riwayat perubahan", Ikon: IkonDaftarWaktu, peran: ["pemilik"] },
    { ke: "/galat", teks: "Galat", Ikon: IkonGalat, peran: ["pemilik"] },
  ] },
];

type Keanggotaan = Parameters<typeof bolehPembelian>[0] & Parameters<typeof bolehAdaLaporan>[0];
const terlihat = (m: Butir, k: Keanggotaan) =>
  (!adalahAdmin(k) || m.admin === true)
  && (!m.peran || m.peran.includes(k?.peran ?? "")) && (!m.pembelian || bolehPembelian(k)) && (!m.laporan || bolehAdaLaporan(k)) && (!m.pajak || bolehPajak(k))
  && (!m.kantor || bolehKantor(k));

/** What the role sees: a group without a visible item is dropped, a group with exactly one shows as that item. */
function menuUntuk(k: Keanggotaan): ({ tipe: "tautan"; b: Butir } | { tipe: "grup"; id: string; teks: string; Ikon: Ikon; butir: Butir[] })[] {
  const hasil: ReturnType<typeof menuUntuk> = [];
  for (const e of MENU) {
    if (e.id === undefined) { if (terlihat(e, k)) hasil.push({ tipe: "tautan", b: e }); continue; }
    const lihat = e.butir.filter((b) => terlihat(b, k));
    if (lihat.length === 1) hasil.push({ tipe: "tautan", b: lihat[0]! });
    else if (lihat.length > 1) hasil.push({ tipe: "grup", id: e.id, teks: e.teks, Ikon: e.Ikon, butir: lihat });
  }
  return hasil;
}

/** The page is the item's, or one below it (as NavLink matches). */
const dihalaman = (jalur: string, ke: string) => jalur === ke || jalur.startsWith(`${ke}/`);

/** The nota headers of the two copies that are not the real app (practice; the production dress rehearsal, 11.2). Exact, so a real
 *  store's header never gets the bar. */
const TANDA_SALINAN: readonly string[] = ["LATIHAN - BUKAN NOTA ASLI", "GLADI - BUKAN NOTA ASLI"];

/** The key that opens the quick Kasir from any page (no other screen of the app uses F7; F2 is the item search's star, F4/F9 are Kasir's). */
export const KUNCI_KASIR_CEPAT = "F7";
/**
 * What Kerangka tells the pages (outlet context): why the kept Kasir still holds work (null: free), how to open the quick-Kasir panel,
 * and the reservation `serah`: a page that takes something out of the database for Kasir (Ditahan's Lanjutkan uses the held cart up)
 * reserves Kasir for the length of the request, so nothing can be put into Kasir meanwhile (the panel and its keys are off, Kasir's place
 * is inert). It is released by the page when the request failed, and by Kerangka once the arrival has been applied and cleared.
 * [rev 3.56] `terisi`: whether Kasir holds work now, for an answer that lands after the page was drawn last (or was left).
 */
interface KasirUntukHalaman { sebab: SebabKasir | null; belumSelesai: boolean; terisi: () => boolean; buka: () => void; serah: boolean; setSerah: (b: boolean) => void }
/** Outside Kerangka (a page rendered alone) Kasir is never unfinished. */
export function useKasirUntukHalaman(): KasirUntukHalaman {
  return useOutletContext<KasirUntukHalaman | null | undefined>() ?? { sebab: null, belumSelesai: false, terisi: () => false, buka: () => {}, serah: false, setSerah: () => {} };
}
/**
 * For a page that refuses something while Kasir holds work: `penuh` is set by the page when it refuses and goes by itself when Kasir
 * is free again (it is not shown again when Kasir gets new work).
 */
export function usePenolakanKasir() {
  const kasir = useKasirUntukHalaman();
  const [penuh, setPenuh] = useState(false);
  useEffect(() => { if (!kasir.sebab) setPenuh(false); }, [kasir.sebab]);
  return { kasir, penuh, setPenuh };
}
/** The refusal, on the page where the cashier pressed the button, in words that fit the cause. "Buka Kasir" opens the panel. */
export function PesanKasirPenuh() {
  const { sebab, buka } = useKasirUntukHalaman();
  if (!sebab) return null;
  return (
    <PesanInfo warna="kuning">
      <div>{pesanKasirPenuh(sebab)}</div>
      <Tombol varian="kedua" className="mt-2" onClick={buka}>Buka Kasir</Tombol>
    </PesanInfo>
  );
}

/** What can take the focus inside the panel (Tab wraps around them). */
const BISA_FOKUS = 'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])';

/** Shown beside the store select, and as its title, while a request of a screen is unknown or on its way. */
const CATATAN_TOKO = "Selesaikan pengiriman yang belum pasti dulu";

const KUNCI_CIUT = "pos:menu:ciut";
const KUNCI_GRUP = "pos:menu:grup";
/** Nothing stored yet: the cashier's daily groups are open. */
const GRUP_AWAL: Record<string, boolean> = { penjualan: true, keuangan: true };
const SEMPIT = "(max-width: 799px)";

function bacaCiut(): boolean {
  try { return localStorage.getItem(KUNCI_CIUT) === "1"; } catch { return false; }
}

function bacaGrup(): Record<string, boolean> {
  try {
    const o: unknown = JSON.parse(localStorage.getItem(KUNCI_GRUP) ?? "null");
    if (o && typeof o === "object" && !Array.isArray(o)) {
      return Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === "boolean"));
    }
  } catch { /* unreadable: the defaults */ }
  return { ...GRUP_AWAL };
}

/** True on a phone-width screen (the menu is then an off-canvas drawer); false where matchMedia is missing (tests). */
function useSempit(): boolean {
  return useSyncExternalStore(
    (f) => {
      if (typeof matchMedia !== "function") return () => {};
      const m = matchMedia(SEMPIT);
      m.addEventListener("change", f);
      return () => m.removeEventListener("change", f);
    },
    () => typeof matchMedia === "function" && matchMedia(SEMPIT).matches,
    () => false,
  );
}

export function Kerangka() {
  const { saya, tokoAktif, pilihToko, adapter, tokoJual } = useApp();
  // the store cannot be switched while a request is frozen or on its way (komponen/niat.ts): nothing of one store may end in the other
  const tokoTerkunci = useAdaNiatTerbuka();
  const tanda = tokoAktif && TANDA_SALINAN.includes(tokoAktif.toko.namaNota) ? tokoAktif.toko.namaNota : null;
  const menunggu = useJumlahPersetujuan();
  const isi = useRef<HTMLElement>(null);
  const sempit = useSempit();
  const [ciutPc, setCiutPc] = useState(bacaCiut); // PC: narrow or full sidebar, remembered
  const [bukaHp, setBukaHp] = useState(false); // phone: the drawer is open
  const [tanyaKeluar, setTanyaKeluar] = useState(false); // [rev 3.56] Keluar pressed while a sale is in doubt
  const navigate = useNavigate();
  const lokasi = useLocation();
  const jalur = lokasi.pathname;
  // [rev 3.47] (decision 328) an admin is never at the till: no Kasir page and no quick Kasir in an admin store. A user who sells in another
  // store keeps Kasir mounted there (hidden and inert, its cart kept for the way back; it reads nothing of the admin store, see Kasir);
  // in an admin store a user who sells nowhere never has it mounted (none of its reads)
  const admin = adalahAdmin(tokoAktif);
  const halKasir = !admin && dihalaman(jalur, "/kasir");
  const bolehCepat = !admin && !halKasir && !dihalaman(jalur, "/cetak");   // the quick Kasir is offered on every other page
  const [cepatBuka, setCepatBuka] = useState(false);
  const cepat = cepatBuka && bolehCepat;   // another page (a saved sale goes to the print view) closes it at once
  const [jumlahBaris, setJumlahBaris] = useState(0);
  /** [rev 3.46] (decision 327) the stores of the cart's lines, as Kasir reports them (display only) */
  const [tokoKeranjang, setTokoKeranjang] = useState<string[]>([]);
  // [rev 3.56] Undefined until Kasir was mounted and has reported. Until then a sale in doubt of this user counts as its work: Kasir will open
  // blocked by it, and would refuse a held cart that the database has used up by then.
  const [laporanKasir, setLaporanKasir] = useState<SebabKasir | null>();
  const ragu = useSyncExternalStore(dengarRagu, () => adaRagu(saya?.uid));
  const kasirSebab = laporanKasir === undefined ? (ragu ? "menunggu" : null) : laporanKasir;
  const kasirSebabRef = useRef(kasirSebab);
  kasirSebabRef.current = kasirSebab;
  const [serah, setSerah] = useState(false);   // Kasir is reserved for a request of a page (see KasirUntukHalaman)
  const serahRef = useRef(serah);
  serahRef.current = serah;
  const tombolCepat = useRef<HTMLButtonElement>(null);
  const tempatKasir = useRef<HTMLDivElement>(null);
  const balikFokus = useRef(false);
  const kasirPernah = useRef(false);   // Kasir is mounted the first time it is needed (the page or the panel) and then kept
  if (halKasir || cepat) kasirPernah.current = true;
  const bukaCepat = useCallback(() => { if (serahRef.current) return; setBukaHp(false); setCepatBuka(true); }, []);
  const tutupCepat = useCallback(() => { balikFokus.current = true; setCepatBuka(false); }, []);
  const untukHalaman = useMemo<KasirUntukHalaman>(
    () => ({ sebab: kasirSebab, belumSelesai: kasirSebab !== null, terisi: () => kasirSebabRef.current !== null, buka: bukaCepat, serah, setSerah }), [kasirSebab, bukaCepat, serah]);
  // the reservation ends when the held cart that was reserved for has reached Kasir and Kasir has taken it (the state is cleared again)
  const serahDatang = useRef(false);
  useEffect(() => {
    if (!serah) { serahDatang.current = false; return; }
    const st = lokasi.state as { keranjang?: unknown } | null;
    if (st?.keranjang) serahDatang.current = true;
    else if (serahDatang.current) { serahDatang.current = false; setSerah(false); }
  }, [serah, lokasi.state]);
  useEffect(() => { setCepatBuka(false); }, [jalur]);
  // the entering animation (useGerak) belongs to the element that is the page: `main`, or Kasir's own place on /kasir
  const halKasirRef = useRef(halKasir);
  halKasirRef.current = halKasir;
  const isiGerak = useMemo(() => ({ get current() { return halKasirRef.current ? tempatKasir.current : isi.current; } }), []);
  useGerak(isiGerak);
  useEffect(() => { setBukaHp(false); }, [jalur]);
  useEffect(() => {
    if (!bukaHp) return;
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") setBukaHp(false); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [bukaHp]);
  // F7 opens the quick Kasir from any page that offers it (Ctrl, Alt, Meta and Shift keep their own meaning)
  useEffect(() => {
    if (!bolehCepat) return;
    const f = (e: KeyboardEvent) => {
      if (e.key !== KUNCI_KASIR_CEPAT || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      // a modal of a page (a form, an approval, the screen lock) is open: the panel would open under it and leave the keyboard stuck
      if (document.querySelector('[role="dialog"][aria-modal="true"]:not([data-kasir-cepat])')) return;
      if (!cepat && !serahRef.current) bukaCepat();
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [bolehCepat, cepat, bukaCepat]);
  // on open the focus goes to the item search; on a close by the cashier it returns to the button
  useLayoutEffect(() => {
    if (cepat) tempatKasir.current?.querySelector<HTMLElement>('input[aria-label="Cari barang"]')?.focus();
    else if (balikFokus.current) { balikFokus.current = false; tombolCepat.current?.focus(); }
  }, [cepat]);
  // the focus stays inside the panel (the page under it is inert); a modal above it (the screen lock) keeps the focus it was given
  useEffect(() => {
    if (!cepat) return;
    const f = (e: FocusEvent) => {
      const p = tempatKasir.current;
      if (!p || !(e.target instanceof Node) || p.contains(e.target)) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]:not([data-kasir-cepat])')) return;
      p.querySelector<HTMLElement>('input[aria-label="Cari barang"]')?.focus();
    };
    document.addEventListener("focusin", f);
    return () => document.removeEventListener("focusin", f);
  }, [cepat]);
  /**
   * Keys inside the open panel. Tab wraps around. Escape closes the panel only when nothing inside takes it: an approval dialog, the
   * customer list, text in the search box, or its list (Escape there clears the text, then closes the list: 8.5.5); anywhere else
   * Kasir's own Escape returns to the search box first. Decided on the capture phase, before the inner handlers change anything.
   */
  const tekanCepat = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const p = e.currentTarget;
    if (!cepat || e.nativeEvent.isComposing) return;
    if (e.key === "Tab") {
      const f = [...p.querySelectorAll<HTMLElement>(BISA_FOKUS)].filter((x) => !x.matches(":disabled") && !x.closest("[hidden]"));
      const awal = f[0];
      const akhir = f[f.length - 1];
      if (e.shiftKey && document.activeElement === awal) { e.preventDefault(); akhir?.focus(); }
      else if (!e.shiftKey && document.activeElement === akhir) { e.preventDefault(); awal?.focus(); }
      return;
    }
    if (e.key !== "Escape") return;
    const cari = document.activeElement;
    const dalamTerbuka = p.querySelector('[role="dialog"], input[aria-label="Cari pelanggan"]') !== null;
    const cariKosong = cari instanceof HTMLInputElement && cari.getAttribute("aria-label") === "Cari barang" && p.contains(cari) && cari.value === ""
      && p.querySelector('[role="listbox"] [role="option"]') === null;
    if (dalamTerbuka || !cariKosong) return;
    e.preventDefault();
    tutupCepat();
  };
  const ciut = !sempit && ciutPc;
  const terbuka = sempit ? bukaHp : !ciutPc;
  const ubah = () => {
    if (sempit) { setBukaHp((x) => !x); return; }
    const baru = !ciutPc;
    setCiutPc(baru);
    try { localStorage.setItem(KUNCI_CIUT, baru ? "1" : "0"); } catch { /* private mode: the choice just isn't remembered */ }
  };
  const [bukaGrup, setBukaGrup] = useState(bacaGrup); // which groups are open, remembered
  const aturGrup = (id: string, nilai: boolean) => {
    const baru = { ...bukaGrup, [id]: nilai };
    setBukaGrup(baru);
    try { localStorage.setItem(KUNCI_GRUP, JSON.stringify(baru)); } catch { /* private mode: not remembered */ }
  };
  const entri = menuUntuk(tokoAktif);
  let idAktif: string | undefined;
  for (const e of entri) if (e.tipe === "grup" && e.butir.some((b) => dihalaman(jalur, b.ke))) idAktif = e.id;
  // the group of the current page opens on load and when the page changes (a group the user closes meanwhile stays closed)
  useLayoutEffect(() => {
    if (idAktif && !bukaGrup[idAktif]) aturGrup(idAktif, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idAktif]);
  const bukaDariIkon = (id: string) => {
    // icon-only sidebar: a click on a group icon widens the sidebar and opens that group
    setCiutPc(false);
    try { localStorage.setItem(KUNCI_CIUT, "0"); } catch { /* private mode */ }
    aturGrup(id, true);
  };
  const tautan = (b: Butir, sub = false) => (
    <NavLink key={b.ke} to={b.ke} title={b.teks} className={({ isActive }) => `app-sisi-tautan${sub ? " app-sisi-sub" : ""}${isActive ? " aktif" : ""}`}>
      <span className="app-sisi-ikon" aria-hidden="true"><b.Ikon /></span>
      <span className="app-sisi-teks">{b.teks}</span>
      {b.ke === "/persetujuan" && menunggu > 0 ? <span className="app-sisi-angka" data-testid="angka-persetujuan">{menunggu}</span> : null}
    </NavLink>
  );
  const anggota = saya?.keanggotaan.filter((k) => k.toko.aktif) ?? [];
  const namaToko = tokoAktif?.toko.nama ?? "";
  const peran = tokoAktif?.peran.replace("_", " ") ?? "";
  const tombol = (cls: string) => (
    <button type="button" className={cls} aria-label={terbuka ? "Tutup menu" : "Buka menu"} aria-expanded={terbuka} aria-controls="menu-samping" onClick={ubah}>
      <span aria-hidden="true">{terbuka && !sempit ? "\u2039" : sempit && terbuka ? "\u00d7" : sempit ? "\u2630" : "\u203a"}</span>
    </button>
  );
  return (
    <div className="app-rangka" data-ciut={ciut ? "ya" : undefined} data-buka={sempit && bukaHp ? "ya" : undefined} data-tanda={tanda ? "ya" : undefined}>
      {tanda ? <div className="app-tanda jangan-cetak" data-testid="tanda-salinan">{tanda}</div> : null}
      {/* overflow-x-clip (in .app-rangka): a page sliding in (useGerak) never widens the document */}
      <aside id="menu-samping" className="app-sisi jangan-cetak" aria-label="Menu samping" inert={cepat}>
        <div className="app-sisi-kepala">
          {ciut ? (
            <button type="button" className="app-sisi-tanda" title={namaToko} aria-label={`Toko: ${namaToko}`} onClick={ubah}>{namaToko.slice(0, 1).toUpperCase()}</button>
          ) : (
            <select aria-label="Toko" className="app-sisi-toko disabled:opacity-60" value={tokoAktif?.toko.id ?? ""}
              disabled={tokoTerkunci} title={tokoTerkunci ? CATATAN_TOKO : undefined} aria-describedby={tokoTerkunci ? "catatan-toko" : undefined}
              onChange={(e) => { if (!adaNiatTerbuka()) pilihToko(e.target.value); }}>
              {anggota.map((k) => <option key={k.toko.id} value={k.toko.id}>{k.toko.nama}</option>)}
            </select>
          )}
          {tombol("app-sisi-ubah")}
        </div>
        {tokoTerkunci && !ciut ? <span id="catatan-toko" role="status" className="app-sisi-catatan">{CATATAN_TOKO}</span> : null}
        <nav className="app-sisi-menu" onClick={(e) => { if ((e.target as HTMLElement).closest("a")) setBukaHp(false); }}>
          {entri.map((e) => {
            if (e.tipe === "tautan") return tautan(e.b);
            const terbukaIni = !ciut && bukaGrup[e.id] === true;
            const berisiAktif = e.butir.some((b) => dihalaman(jalur, b.ke));
            return (
              <div key={e.id} className="app-sisi-grup">
                <button type="button" className={`app-sisi-grup-tombol${berisiAktif ? " berisi-aktif" : ""}`} title={e.teks}
                  aria-expanded={terbukaIni} aria-controls={`menu-grup-${e.id}`}
                  onClick={() => (ciut ? bukaDariIkon(e.id) : aturGrup(e.id, !terbukaIni))}>
                  <span className="app-sisi-ikon" aria-hidden="true"><e.Ikon /></span>
                  <span className="app-sisi-teks app-sisi-grup-teks">{e.teks}</span>
                  <span className="app-sisi-panah" aria-hidden="true"><IkonPanah /></span>
                </button>
                <div id={`menu-grup-${e.id}`}>
                  {terbukaIni ? <div className="app-sisi-grup-gerak"><div className="app-sisi-grup-dalam">{e.butir.map((b) => tautan(b, true))}</div></div> : null}
                </div>
              </div>
            );
          })}
        </nav>
        <div className="app-sisi-kaki">
          <span className="app-sisi-pengguna" title={`${saya?.nama ?? ""} · ${peran}`}>{saya?.nama} · {peran}</span>
          <button type="button" className="app-sisi-keluar" title="Keluar" aria-label="Keluar" onClick={() => {
            // [rev 3.56] a sale whose outcome is unknown: the cashier is asked first (it stays on this device either way, data/ragu.ts)
            if (adaRagu(saya?.uid)) { setBukaHp(false); setTanyaKeluar(true); } else void adapter.keluar();
          }}>
            <span className="app-sisi-ikon" aria-hidden="true"><IkonKeluar /></span>
            <span className="app-sisi-teks">Keluar</span>
          </button>
          {ciut ? null : <span className="app-sisi-versi block px-2 text-xs opacity-60" data-testid="teks-versi">{teksVersi()}</span>}
        </div>
      </aside>
      <div className="app-latar jangan-cetak" aria-hidden="true" onClick={() => setBukaHp(false)} />
      <div className="app-kolom">
        <BannerVersi barisKeranjang={jumlahBaris} />
        <div className="app-strip jangan-cetak" inert={cepat}>
          {sempit ? tombol("app-sisi-ubah") : null}
          <span className="app-strip-toko">{namaToko}</span>
        </div>
        <BannerKoneksi />
        <LencanaUmur />
        {/* on /kasir the page is Kasir's place below; a page of its own has room under it for the quick-Kasir button */}
        <main ref={isi} hidden={halKasir} inert={cepat} className={`flex-1 p-3${bolehCepat ? " pb-20" : ""}`}><Outlet context={untukHalaman} /></main>
        {kasirPernah.current && (!admin || tokoJual.length > 0) ? (
          <div ref={tempatKasir} data-mode={halKasir ? "halaman" : cepat ? "panel" : "tutup"} hidden={!halKasir && !cepat} inert={serah || admin}
            className={halKasir ? "kasir-tempat flex-1 p-3" : "kasir-tempat jangan-cetak"} onKeyDownCapture={tekanCepat}
            {...(cepat ? { role: "dialog", "aria-modal": true, "aria-label": "Kasir cepat", "data-kasir-cepat": "" } : {})}>
            {cepat ? (
              <div className="kasir-cepat-kepala">
                <b>Kasir cepat</b>
                {/* [rev 3.46] (decision 327) the till sells for every store the user sells in; each item belongs to its own store and a
                    cart of two stores saves two notas. So the header names the stores truthfully, coloured (the CV blue, any other amber):
                    the cart's stores once it has lines ("Nota untuk"), else every selling store ("Menjual untuk"). */}
                {(() => {
                  const ids = tokoKeranjang.length ? tokoKeranjang : tokoJual.map((t) => t.toko.id);
                  const toko = ids.map((id) => tokoJual.find((t) => t.toko.id === id)?.toko).filter((t) => t !== undefined);
                  if (!toko.length) return null;
                  return (
                    <span className="kasir-cepat-toko-daftar" data-testid="kasir-cepat-toko">
                      <span className="kasir-cepat-petunjuk">{tokoKeranjang.length ? "Nota untuk" : "Menjual untuk"}</span>
                      {toko.map((t) => (
                        <span key={t.id} className="kasir-cepat-toko" data-toko={t.kode === "CV" ? "cv" : "lain"}>{t.nama}</span>
                      ))}
                    </span>
                  );
                })()}
                <span className="kasir-cepat-petunjuk">Esc menutup</span>
                <Tombol varian="kedua" className="ml-auto" onClick={tutupCepat}>Tutup</Tombol>
              </div>
            ) : null}
            <div className="kasir-tempat-isi"><KasirDipesan value={serah}><Kasir key={saya?.uid ?? ""} aktif={(halKasir || cepat) && !serah} kembaliKe={halKasir ? undefined : jalur + lokasi.search} onBaris={setJumlahBaris} onSebab={setLaporanKasir} onToko={setTokoKeranjang} /></KasirDipesan></div>
          </div>
        ) : null}
      </div>
      {bolehCepat ? (
        <>
          {cepat ? <div className="kasir-cepat-latar jangan-cetak" aria-hidden="true" onClick={tutupCepat} /> : null}
          <button ref={tombolCepat} type="button" className="kasir-cepat-tombol jangan-cetak" aria-label="Buka Kasir cepat" inert={cepat} disabled={serah}
            title={`Kasir cepat (${KUNCI_KASIR_CEPAT})${jumlahBaris ? ` · ${jumlahBaris} baris di keranjang` : ""}`} onClick={bukaCepat}>
            <span aria-hidden="true" className="flex"><IkonKasir /></span>
            <span aria-hidden="true">Kasir</span>
            {jumlahBaris ? <span className="kasir-cepat-lencana" data-testid="lencana-kasir-cepat" aria-hidden="true">{jumlahBaris}</span> : null}
          </button>
        </>
      ) : null}
      {tanyaKeluar ? (
        <div role="dialog" aria-modal="true" aria-label="Keluar" className="dialog-latar jangan-cetak fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4"
          onKeyDown={(e) => {
            e.nativeEvent.stopPropagation();   // no key of the till (F9) acts under it
            if (e.key === "Escape") setTanyaKeluar(false); else jebakTab(e);
          }}>
          <div className="dialog-panel w-full max-w-sm rounded bg-white p-4 shadow-xl">
            <p>{PESAN_KELUAR_RAGU}</p>
            <div className="mt-3 flex gap-2">
              <Tombol autoFocus onClick={() => { setTanyaKeluar(false); navigate("/kasir"); }}>Periksa di Kasir</Tombol>
              <Tombol varian="kedua" onClick={() => { setTanyaKeluar(false); void adapter.keluar(); }}>Keluar saja</Tombol>
            </div>
          </div>
        </div>
      ) : null}
      <KunciLayar key={saya?.uid ?? ""} />
    </div>
  );
}
