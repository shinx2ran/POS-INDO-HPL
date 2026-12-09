// The frame around every signed-in screen: the left sidebar (store, the menu by role, user and Keluar; narrow or drawer), the catalogue
// copy-age badge (8.5.2), "Tidak ada koneksi" and Keluar.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import { useApp } from "../konteks.tsx";
import { adaNiatTerbuka, useAdaNiatTerbuka } from "./niat.ts";
import { KunciLayar } from "./KunciLayar.tsx";
import { useGerak } from "./useGerak.ts";
import { BannerKoneksi } from "./umum.tsx";
import {
  type Ikon, IkonCetak, IkonDaftarWaktu, IkonDitahan, IkonGalat, IkonGedung, IkonGigi, IkonKas, IkonKasir, IkonKeluar, IkonKeranjang, IkonKeuangan,
  IkonKotak, IkonLabel, IkonLaporan, IkonNota, IkonOpname, IkonPanah, IkonPenjualan, IkonPenyesuaian, IkonPersetujuan, IkonRiwayat, IkonTempo, IkonTruk, IkonUtang,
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

type Butir = { ke: string; teks: string; Ikon: Ikon; peran?: string[]; pembelian?: boolean; laporan?: boolean };
type Entri = ({ id?: undefined } & Butir) | { id: string; teks: string; Ikon: Ikon; butir: Butir[] };

/** The menu: top-level links and collapsible groups (the ids are kept in localStorage "pos:menu:grup"). Role rules are per item. */
const MENU: Entri[] = [
  { ke: "/kasir", teks: "Kasir", Ikon: IkonKasir },
  { ke: "/persetujuan", teks: "Persetujuan", Ikon: IkonPersetujuan },
  { id: "penjualan", teks: "PENJUALAN", Ikon: IkonPenjualan, butir: [
    { ke: "/riwayat", teks: "Riwayat", Ikon: IkonRiwayat },
    { ke: "/ditahan", teks: "Ditahan", Ikon: IkonDitahan },
    { ke: "/daftar-cetak", teks: "Daftar cetak", Ikon: IkonCetak },
  ] },
  { id: "keuangan", teks: "KEUANGAN", Ikon: IkonKeuangan, butir: [
    { ke: "/kas", teks: "Kas harian", Ikon: IkonKas },
    { ke: "/tempo", teks: "Bayar tempo", Ikon: IkonTempo },
    { ke: "/utang", teks: "Utang supplier", Ikon: IkonUtang, pembelian: true },
  ] },
  { id: "pembelian", teks: "PEMBELIAN", Ikon: IkonTruk, butir: [
    { ke: "/pembelian", teks: "Pembelian", Ikon: IkonKeranjang, pembelian: true },
    { ke: "/supplier", teks: "Supplier", Ikon: IkonGedung, pembelian: true },
  ] },
  { id: "barang", teks: "BARANG & STOK", Ikon: IkonKotak, butir: [
    { ke: "/barang", teks: "Barang", Ikon: IkonLabel, peran: ["pemilik"] },
    { ke: "/opname", teks: "Stok opname", Ikon: IkonOpname, peran: ["pemilik"] },
    { ke: "/stok/penyesuaian", teks: "Penyesuaian stok", Ikon: IkonPenyesuaian, peran: ["kasir_senior", "pemilik"] },
  ] },
  { ke: "/laporan", teks: "Laporan", Ikon: IkonLaporan, laporan: true },
  { id: "pengaturan", teks: "PENGATURAN", Ikon: IkonGigi, butir: [
    { ke: "/pengaturan-nota", teks: "Pengaturan nota", Ikon: IkonNota, peran: ["pemilik"] },
    { ke: "/riwayat-perubahan", teks: "Riwayat perubahan", Ikon: IkonDaftarWaktu, peran: ["pemilik"] },
    { ke: "/galat", teks: "Galat", Ikon: IkonGalat, peran: ["pemilik"] },
  ] },
];

type Keanggotaan = Parameters<typeof bolehPembelian>[0] & Parameters<typeof bolehAdaLaporan>[0];
const terlihat = (m: Butir, k: Keanggotaan) =>
  (!m.peran || m.peran.includes(k?.peran ?? "")) && (!m.pembelian || bolehPembelian(k)) && (!m.laporan || bolehAdaLaporan(k));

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
  const [bukaGrup, setBukaGrup] = useState(bacaGrup); // which groups are open, remembered
  const aturGrup = (id: string, nilai: boolean) => {
    const baru = { ...bukaGrup, [id]: nilai };
    setBukaGrup(baru);
    try { localStorage.setItem(KUNCI_GRUP, JSON.stringify(baru)); } catch { /* private mode: not remembered */ }
  };
  const entri = menuUntuk(tokoAktif);
  const jalur = lokasi.pathname;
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
          <button type="button" className="app-sisi-keluar" title="Keluar" aria-label="Keluar" onClick={() => void adapter.keluar()}>
            <span className="app-sisi-ikon" aria-hidden="true"><IkonKeluar /></span>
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
