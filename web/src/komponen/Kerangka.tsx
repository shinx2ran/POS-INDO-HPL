// The frame around every signed-in screen: the store in the top bar, the menu by role, the catalogue
// copy-age badge (8.5.2), "Tidak ada koneksi" and Keluar.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { NavLink, Outlet } from "react-router";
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
  return <span data-testid="umur-data" className={`rounded px-2 py-0.5 text-xs ${u.lama ? "bg-red-600 text-white" : "bg-amber-200"}`}>{u.teks}</span>;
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

const MENU: { ke: string; teks: string; peran?: string[]; pembelian?: boolean; laporan?: boolean }[] = [
  { ke: "/kasir", teks: "Kasir" },
  { ke: "/riwayat", teks: "Riwayat" },
  { ke: "/kas", teks: "Kas harian" },
  { ke: "/tempo", teks: "Bayar tempo" },
  { ke: "/ditahan", teks: "Ditahan" },
  { ke: "/persetujuan", teks: "Persetujuan" },
  { ke: "/daftar-cetak", teks: "Daftar cetak" },
  { ke: "/pembelian", teks: "Pembelian", pembelian: true },
  { ke: "/utang", teks: "Utang supplier", pembelian: true },
  { ke: "/supplier", teks: "Supplier", pembelian: true },
  { ke: "/opname", teks: "Stok opname", peran: ["pemilik"] },
  { ke: "/stok/penyesuaian", teks: "Penyesuaian stok", peran: ["kasir_senior", "pemilik"] },
  { ke: "/laporan", teks: "Laporan", laporan: true },
  { ke: "/galat", teks: "Galat", peran: ["pemilik"] },
  { ke: "/riwayat-perubahan", teks: "Riwayat perubahan", peran: ["pemilik"] },
  { ke: "/pengaturan-nota", teks: "Pengaturan nota", peran: ["pemilik"] },
];

/** Shown beside the store select, and as its title, while a request of a screen is unknown or on its way. */
const CATATAN_TOKO = "Selesaikan pengiriman yang belum pasti dulu";

export function Kerangka() {
  const { saya, tokoAktif, pilihToko, adapter } = useApp();
  // the store cannot be switched while a request is frozen or on its way (komponen/niat.ts): nothing of one store may end in the other
  const tokoTerkunci = useAdaNiatTerbuka();
  const isi = useRef<HTMLElement>(null);
  useGerak(isi);
  const anggota = saya?.keanggotaan.filter((k) => k.toko.aktif) ?? [];
  return (
    <div className="flex min-h-screen flex-col overflow-x-clip bg-slate-100">
      {/* overflow-x-clip: a page sliding in (useGerak) never widens the document */}
      <BannerKoneksi />
      <header className="jangan-cetak flex flex-wrap items-center gap-2 bg-blue-900 px-3 py-2 text-white">
        <select aria-label="Toko" className="rounded bg-blue-800 px-2 py-1 font-semibold disabled:opacity-60" value={tokoAktif?.toko.id ?? ""}
          disabled={tokoTerkunci} title={tokoTerkunci ? CATATAN_TOKO : undefined} aria-describedby={tokoTerkunci ? "catatan-toko" : undefined}
          onChange={(e) => { if (!adaNiatTerbuka()) pilihToko(e.target.value); }}>
          {anggota.map((k) => <option key={k.toko.id} value={k.toko.id}>{k.toko.nama}</option>)}
        </select>
        {tokoTerkunci ? <span id="catatan-toko" role="status" className="text-xs text-yellow-200">{CATATAN_TOKO}</span> : null}
        <nav className="flex flex-wrap gap-1">
          {MENU.filter((m) => (!m.peran || m.peran.includes(tokoAktif?.peran ?? "")) && (!m.pembelian || bolehPembelian(tokoAktif)) && (!m.laporan || bolehAdaLaporan(tokoAktif))).map((m) => (
            <NavLink key={m.ke} to={m.ke} className={({ isActive }) => `rounded px-2 py-1 text-sm ${isActive ? "bg-white text-blue-900" : "hover:bg-blue-800"}`}>{m.teks}</NavLink>
          ))}
        </nav>
        <span className="ml-auto flex items-center gap-2 text-sm">
          <LencanaUmur />
          <span>{saya?.nama} · {tokoAktif?.peran.replace("_", " ")}</span>
          <button type="button" className="rounded border border-white/40 px-2 py-0.5" onClick={() => void adapter.keluar()}>Keluar</button>
        </span>
      </header>
      <main ref={isi} className="flex-1 p-3"><Outlet /></main>
      <KunciLayar key={saya?.uid ?? ""} />
    </div>
  );
}
