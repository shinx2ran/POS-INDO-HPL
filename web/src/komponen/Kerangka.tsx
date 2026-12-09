// The frame around every signed-in screen: the left sidebar (store, the menu by role, user and Keluar; narrow or drawer), the catalogue
// copy-age badge (8.5.2), "Tidak ada koneksi" and Keluar.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import { useApp } from "../konteks.tsx";
import { adaNiatTerbuka, useAdaNiatTerbuka } from "./niat.ts";
import { KunciLayar } from "./KunciLayar.tsx";
import { useGerak } from "./useGerak.ts";
import { BannerKoneksi } from "./umum.tsx";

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

/** [rev 3.8] 4.6 Roles: the purchase screens are the owner's, and a senior's while the store's pembelian_oleh_senior is on. */
export function bolehPembelian(k: { peran: string; toko: { pembelianOlehSenior: boolean } } | null | undefined): boolean {
  return !!k && (k.peran === "pemilik" || (k.peran === "kasir_senior" && k.toko.pembelianOlehSenior));
}

/** 8.1 class laporan: the owner, and every member of a store whose laporanPemilikSaja is false (the server refuses anyone else). */
export function bolehLaporan(k: { peran: string; toko: { laporanPemilikSaja: boolean } } | null | undefined): boolean {
  return !!k && (k.peran === "pemilik" || !k.toko.laporanPemilikSaja);
}

/** 8.1 class pajak (PpnMasukan): the owner, and the konsultan of a store that is not laporanPemilikSaja. */
export function bolehPajak(k: { peran: string; toko: { laporanPemilikSaja: boolean } } | null | undefined): boolean {
  return !!k && (k.peran === "pemilik" || (k.peran === "konsultan" && !k.toko.laporanPemilikSaja));
}

/** The Laporan entry shows when any of its reports may be read by the role (laporan, pembelian or pajak class). */
export function bolehAdaLaporan(k: { peran: string; toko: { laporanPemilikSaja: boolean; pembelianOlehSenior: boolean } } | null | undefined): boolean {
  return bolehLaporan(k) || bolehPembelian(k) || bolehPajak(k);
}

const MENU: { ke: string; tanda: string; teks: string; peran?: string[]; pembelian?: boolean; laporan?: boolean }[] = [
  { ke: "/kasir", tanda: "Ks", teks: "Kasir" },
  { ke: "/riwayat", tanda: "Rw", teks: "Riwayat" },
  { ke: "/kas", tanda: "KH", teks: "Kas harian" },
  { ke: "/tempo", tanda: "BT", teks: "Bayar tempo" },
  { ke: "/ditahan", tanda: "Dt", teks: "Ditahan" },
  { ke: "/persetujuan", tanda: "Ps", teks: "Persetujuan" },
  { ke: "/daftar-cetak", tanda: "DC", teks: "Daftar cetak" },
  { ke: "/pembelian", tanda: "Pb", teks: "Pembelian", pembelian: true },
  { ke: "/utang", tanda: "US", teks: "Utang supplier", pembelian: true },
  { ke: "/supplier", tanda: "Sp", teks: "Supplier", pembelian: true },
  { ke: "/barang", tanda: "Br", teks: "Barang", peran: ["pemilik"] },
  { ke: "/opname", tanda: "SO", teks: "Stok opname", peran: ["pemilik"] },
  { ke: "/stok/penyesuaian", tanda: "Py", teks: "Penyesuaian stok", peran: ["kasir_senior", "pemilik"] },
  { ke: "/laporan", tanda: "Lp", teks: "Laporan", laporan: true },
  { ke: "/galat", tanda: "Gl", teks: "Galat", peran: ["pemilik"] },
  { ke: "/riwayat-perubahan", tanda: "RP", teks: "Riwayat perubahan", peran: ["pemilik"] },
  { ke: "/pengaturan-nota", tanda: "PN", teks: "Pengaturan nota", peran: ["pemilik"] },
];

/** Shown beside the store select, and as its title, while a request of a screen is unknown or on its way. */
const CATATAN_TOKO = "Selesaikan pengiriman yang belum pasti dulu";

const KUNCI_CIUT = "pos:menu:ciut";
const SEMPIT = "(max-width: 799px)";

function bacaCiut(): boolean {
  try { return localStorage.getItem(KUNCI_CIUT) === "1"; } catch { return false; }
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
  const { saya, tokoAktif, pilihToko, adapter } = useApp();
  // the store cannot be switched while a request is frozen or on its way (komponen/niat.ts): nothing of one store may end in the other
  const tokoTerkunci = useAdaNiatTerbuka();
  const isi = useRef<HTMLElement>(null);
  useGerak(isi);
  const sempit = useSempit();
  const [ciutPc, setCiutPc] = useState(bacaCiut); // PC: narrow or full sidebar, remembered
  const [bukaHp, setBukaHp] = useState(false); // phone: the drawer is open
  const lokasi = useLocation();
  useEffect(() => { setBukaHp(false); }, [lokasi.pathname]);
  useEffect(() => {
    if (!bukaHp) return;
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") setBukaHp(false); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [bukaHp]);
  const ciut = !sempit && ciutPc;
  const terbuka = sempit ? bukaHp : !ciutPc;
  const ubah = () => {
    if (sempit) { setBukaHp((x) => !x); return; }
    const baru = !ciutPc;
    setCiutPc(baru);
    try { localStorage.setItem(KUNCI_CIUT, baru ? "1" : "0"); } catch { /* private mode: the choice just isn't remembered */ }
  };
  const anggota = saya?.keanggotaan.filter((k) => k.toko.aktif) ?? [];
  const namaToko = tokoAktif?.toko.nama ?? "";
  const peran = tokoAktif?.peran.replace("_", " ") ?? "";
  const tombol = (cls: string) => (
    <button type="button" className={cls} aria-label={terbuka ? "Tutup menu" : "Buka menu"} aria-expanded={terbuka} aria-controls="menu-samping" onClick={ubah}>
      <span aria-hidden="true">{terbuka && !sempit ? "\u2039" : sempit && terbuka ? "\u00d7" : sempit ? "\u2630" : "\u203a"}</span>
    </button>
  );
  return (
    <div className="app-rangka" data-ciut={ciut ? "ya" : undefined} data-buka={sempit && bukaHp ? "ya" : undefined}>
      {/* overflow-x-clip (in .app-rangka): a page sliding in (useGerak) never widens the document */}
      <aside id="menu-samping" className="app-sisi jangan-cetak" aria-label="Menu samping">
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
          {MENU.filter((m) => (!m.peran || m.peran.includes(tokoAktif?.peran ?? "")) && (!m.pembelian || bolehPembelian(tokoAktif)) && (!m.laporan || bolehAdaLaporan(tokoAktif))).map((m) => (
            <NavLink key={m.ke} to={m.ke} title={m.teks} className={({ isActive }) => `app-sisi-tautan${isActive ? " aktif" : ""}`}>
              <span className="app-sisi-ikon" aria-hidden="true">{m.tanda}</span>
              <span className="app-sisi-teks">{m.teks}</span>
            </NavLink>
          ))}
        </nav>
        <div className="app-sisi-kaki">
          <span className="app-sisi-pengguna" title={`${saya?.nama ?? ""} · ${peran}`}>{saya?.nama} · {peran}</span>
          <button type="button" className="app-sisi-keluar" title="Keluar" aria-label="Keluar" onClick={() => void adapter.keluar()}>
            <span className="app-sisi-ikon" aria-hidden="true">{"\u21a9"}</span>
            <span className="app-sisi-teks">Keluar</span>
          </button>
        </div>
      </aside>
      <div className="app-latar jangan-cetak" aria-hidden="true" onClick={() => setBukaHp(false)} />
      <div className="app-kolom">
        <div className="app-strip jangan-cetak">
          {sempit ? tombol("app-sisi-ubah") : null}
          <span className="app-strip-toko">{namaToko}</span>
        </div>
        <BannerKoneksi />
        <LencanaUmur />
        <main ref={isi} className="flex-1 p-3"><Outlet /></main>
      </div>
      <KunciLayar key={saya?.uid ?? ""} />
    </div>
  );
}
