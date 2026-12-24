// Routes and the sign-in gate (7.1): nothing but the sign-in screen until Firebase Auth knows the user
// and SiapaSaya has answered.
import { type ReactNode, useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router";
import type { Adapter } from "./data/adapter.ts";
import { adaRagu, dengarRagu, PESAN_KELUAR_RAGU } from "./data/ragu.ts";
import { adalahAdmin, Kerangka } from "./komponen/Kerangka.tsx";
import { BannerKoneksi, PesanInfo, Tombol } from "./komponen/umum.tsx";
import { PenyediaApp, useApp } from "./konteks.tsx";
import { AntrianCetak } from "./hal/AntrianCetak.tsx";
import { HalBarang } from "./hal/Barang.tsx";
import { Cetak } from "./hal/Cetak.tsx";
import { SuratJalan } from "./hal/SuratJalan.tsx";
import { DaftarGalat } from "./hal/DaftarGalat.tsx";
import { RiwayatPerubahan } from "./hal/RiwayatPerubahan.tsx";
import { Ditahan } from "./hal/Ditahan.tsx";
import { AwalLaporan, HalLaporan, LaporanPenjualan, LaporanPiutang, LaporanStok } from "./hal/Laporan.tsx";
import { LaporanOpname, LaporanPembelian, LaporanPengeluaran, LaporanPpn } from "./hal/Laporan2.tsx";
import { Hitung } from "./hal/Hitung.tsx";
import { KasHarian } from "./hal/KasHarian.tsx";
import { Masuk } from "./hal/Masuk.tsx";
import { HalKoreksiPembelian, HalPembelianBaru } from "./hal/FormPembelian.tsx";
import { HalKomisi } from "./hal/Komisi.tsx";
import { HalPelanggan } from "./hal/Pelanggan.tsx";
import { HalPelangganImpor } from "./hal/PelangganImpor.tsx";
import { HalOpname } from "./hal/Opname.tsx";
import { HalOpnameDetail } from "./hal/OpnameDetail.tsx";
import { HalHitungPc } from "./hal/HitungPc.tsx";
import { HalOngkir, HalPembelian, HalPembelianDetail } from "./hal/Pembelian.tsx";
import { Anggota } from "./hal/Anggota.tsx";
import { BerandaAdmin } from "./hal/BerandaAdmin.tsx";
import { HalCekFaktur } from "./hal/CekFaktur.tsx";
import { HalKasKantor } from "./hal/KasKantor.tsx";
import { HalBiaya } from "./hal/Biaya.tsx";
import { HalDaftarPo, HalPoBaru, HalPoDetail } from "./hal/Po.tsx";
import { HalKaryawan } from "./hal/Karyawan.tsx";
import { HalGaji } from "./hal/Gaji.tsx";
import { Pin } from "./hal/Pin.tsx";
import { PengaturanNota } from "./hal/PengaturanNota.tsx";
import { PengaturanPajak } from "./hal/PengaturanPajak.tsx";
import { PengaturanToko } from "./hal/PengaturanToko.tsx";
import { HalPenyesuaian } from "./hal/Penyesuaian.tsx";
import { HalPersetujuan } from "./hal/Persetujuan.tsx";
import { Riwayat } from "./hal/Riwayat.tsx";
import { KartuStok } from "./hal/KartuStok.tsx";
import { Keuangan } from "./hal/Keuangan.tsx";
import { SesiKas } from "./hal/SesiKas.tsx";
import { TugasCoretax } from "./hal/TugasCoretax.tsx";
import { KeputusanPpn } from "./hal/KeputusanPpn.tsx";
import { HalSupplier } from "./hal/Supplier.tsx";
import { Tempo } from "./hal/Tempo.tsx";
import { UjiSerentak } from "./hal/UjiSerentak.tsx";
import { HalUtangSupplier } from "./hal/UtangSupplier.tsx";

function Gerbang({ children }: { children: ReactNode }) {
  const { auth, saya, galatSaya, muatUlangSaya, adapter } = useApp();
  // [rev 3.56] Keluar pressed while a sale of this user has an unknown outcome (data/ragu.ts): the uid it was asked for, so the
  // question never shows to the next user
  const [tanyaKeluar, setTanyaKeluar] = useState<string | null>(null);
  // [rev 3.56] ... and it does not outlive the page it was asked on (the app loaded after "Coba lagi"), and shows only while such a
  // sale exists: drawn again when a record goes, here or in another tab
  const [, tik] = useState(0);
  useEffect(() => { if (saya) setTanyaKeluar(null); }, [saya]);
  useEffect(() => dengarRagu(() => tik((x) => x + 1)), []);
  // [rev 3.56] ... nor the sign-in it was asked in (signed out elsewhere, the same user back: plain again), and once it went because
  // nothing is in doubt any more it is over: a later record does not bring it back by itself (re-check 4, k4K-3)
  const uidMasuk = auth?.uid ?? null;
  useEffect(() => { setTanyaKeluar(null); }, [uidMasuk]);
  const raguTanya = tanyaKeluar !== null && adaRagu(tanyaKeluar);
  useEffect(() => { if (tanyaKeluar !== null && !raguTanya) setTanyaKeluar(null); }, [tanyaKeluar, raguTanya]);
  if (auth === undefined) return <p className="p-6 text-center text-slate-500">Memuat…</p>;
  if (auth === null) return <Masuk />;
  if (!saya) {
    const tanya = tanyaKeluar === auth.uid && adaRagu(auth.uid);
    const keluar = () => { setTanyaKeluar(null); void adapter.keluar(); };
    return (
      <div className="flex min-h-screen flex-col">
        <BannerKoneksi />
        <div className="m-auto flex max-w-sm flex-col gap-2 p-6">
          {galatSaya ? <PesanInfo warna="kuning">{galatSaya}</PesanInfo> : <p className="text-slate-500">Memuat…</p>}
          {galatSaya ? <Tombol onClick={() => void muatUlangSaya()}>Coba lagi</Tombol> : null}
          {tanya ? (
            <>
              <PesanInfo warna="kuning">{PESAN_KELUAR_RAGU}</PesanInfo>
              <div className="flex gap-2">
                <Tombol varian="kedua" className="flex-1" onClick={() => setTanyaKeluar(null)}>Batal</Tombol>
                <Tombol varian="kedua" className="flex-1" onClick={keluar}>Keluar saja</Tombol>
              </div>
            </>
          ) : (
            <Tombol varian="kedua" onClick={() => { if (adaRagu(auth.uid)) setTanyaKeluar(auth.uid); else keluar(); }}>Keluar</Tombol>
          )}
        </div>
      </div>
    );
  }
  return <>{children}</>;
}

/**
 * [rev 3.47] (decision 328) Where an unknown address (and /kasir) lands: an admin has no till, so its home is /admin; everyone else
 * lands on Kasir. `kasir`: on /kasir itself the page is Kerangka's Kasir (nothing here) unless the member is an admin.
 */
function Beranda({ kasir = false }: { kasir?: boolean }) {
  const { tokoAktif } = useApp();
  if (adalahAdmin(tokoAktif)) return <Navigate to="/admin" replace />;
  return kasir ? null : <Navigate to="/kasir" replace />;
}

/**
 * [rev 3.47] (decision 331) The till's pages, opened by an admin (a typed or remembered address): none of them is shown and none of their reads
 * (which the database refuses an admin) is made; the admin goes to its home.
 */
function Jual({ children }: { children: ReactNode }) {
  const { tokoAktif } = useApp();
  return adalahAdmin(tokoAktif) ? <Navigate to="/admin" replace /> : <>{children}</>;
}

export function App() {
  return (
    <Gerbang>
      <Routes>
        <Route element={<Kerangka />}>
          {/* Kasir itself is mounted by Kerangka (one instance for the page and the quick-Kasir panel), not here */}
          <Route path="/kasir" element={<Beranda kasir />} />
          <Route path="/admin" element={<BerandaAdmin />} />
          <Route path="/cetak" element={<Cetak />} />
          <Route path="/surat-jalan" element={<SuratJalan />} />
          <Route path="/riwayat" element={<Jual><Riwayat /></Jual>} />
          <Route path="/arsip-nota" element={<Jual><Riwayat arsip="nota" /></Jual>} />
          <Route path="/arsip-surat-jalan" element={<Jual><Riwayat arsip="surat_jalan" /></Jual>} />
          <Route path="/kas" element={<Jual><KasHarian /></Jual>} />
          <Route path="/tempo" element={<Jual><Tempo /></Jual>} />
          <Route path="/sesi-kas" element={<Jual><SesiKas /></Jual>} />
          <Route path="/keuangan" element={<Keuangan />} />
          <Route path="/tugas-coretax" element={<TugasCoretax />} />
          <Route path="/keputusan-ppn" element={<KeputusanPpn />} />
          <Route path="/pajak/cek-faktur" element={<HalCekFaktur />} />
          <Route path="/kas-kantor" element={<HalKasKantor />} />
          <Route path="/biaya" element={<HalBiaya />} />
          <Route path="/kartu-stok" element={<KartuStok />} />
          <Route path="/ditahan" element={<Jual><Ditahan /></Jual>} />
          <Route path="/persetujuan" element={<Jual><HalPersetujuan /></Jual>} />
          <Route path="/daftar-cetak" element={<Jual><AntrianCetak /></Jual>} />
          <Route path="/galat" element={<DaftarGalat />} />
          <Route path="/riwayat-perubahan" element={<RiwayatPerubahan />} />
          <Route path="/pengaturan-toko" element={<PengaturanToko />} />
          <Route path="/pengaturan-pajak" element={<PengaturanPajak />} />
          <Route path="/pin" element={<Pin />} />
          <Route path="/anggota" element={<Anggota />} />
          <Route path="/pengaturan-nota" element={<PengaturanNota />} />
          <Route path="/supplier" element={<HalSupplier />} />
          <Route path="/pelanggan" element={<Jual><HalPelanggan /></Jual>} />
          <Route path="/komisi" element={<Jual><HalKomisi /></Jual>} />
          <Route path="/pelanggan/impor" element={<Jual><HalPelangganImpor /></Jual>} />
          <Route path="/barang" element={<HalBarang />} />
          <Route path="/pembelian" element={<HalPembelian />} />
          <Route path="/pembelian/baru" element={<HalPembelianBaru />} />
          <Route path="/pembelian/ongkir" element={<HalOngkir />} />
          <Route path="/pembelian/:id" element={<HalPembelianDetail />} />
          <Route path="/pembelian/:id/koreksi" element={<HalKoreksiPembelian />} />
          <Route path="/po" element={<HalDaftarPo />} />
          <Route path="/po/baru" element={<HalPoBaru />} />
          <Route path="/po/:id" element={<HalPoDetail />} />
          <Route path="/karyawan" element={<HalKaryawan />} />
          <Route path="/gaji" element={<HalGaji />} />
          <Route path="/utang" element={<HalUtangSupplier />} />
          <Route path="/opname" element={<HalOpname />} />
          <Route path="/opname/hitung" element={<Jual><HalHitungPc /></Jual>} />
          <Route path="/opname/:id" element={<HalOpnameDetail />} />
          <Route path="/stok/penyesuaian" element={<HalPenyesuaian />} />
          <Route path="/uji-serentak" element={<UjiSerentak />} />
          <Route path="/laporan" element={<HalLaporan />}>
            <Route index element={<AwalLaporan />} />
            <Route path="stok" element={<LaporanStok />} />
            <Route path="penjualan" element={<LaporanPenjualan />} />
            <Route path="piutang" element={<LaporanPiutang />} />
            <Route path="pembelian" element={<LaporanPembelian />} />
            <Route path="ppn" element={<LaporanPpn />} />
            <Route path="pengeluaran" element={<LaporanPengeluaran />} />
            <Route path="opname" element={<LaporanOpname />} />
          </Route>
          <Route path="*" element={<Beranda />} />
        </Route>
      </Routes>
    </Gerbang>
  );
}

/**
 * The root: the count-link page (7.6) is the one route served without a sign-in, so it is outside Gerbang and
 * also outside PenyediaApp, which starts watching the sign-in and loads the user and the catalogue copy.
 * The link is /hitung#k=<code>: the code is in the fragment, which no server or log sees (spec 7.6).
 */
export function Akar({ adapter, projek }: { adapter: Adapter; projek?: string }) {
  return (
    <Routes>
      <Route path="/hitung" element={<Hitung adapter={adapter} />} />
      <Route path="*" element={<PenyediaApp adapter={adapter} projek={projek}><App /></PenyediaApp>} />
    </Routes>
  );
}
