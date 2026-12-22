// The report screens (8.4), first half: Laporan stok, Laporan penjualan and Piutang (umur). Everything that
// carries cost (the …Nilai stock reads and the margin) is its own tab and only the owner gets that tab; the
// server refuses it for anyone else anyway (8.1 class pemilik). The reads, the paging, the totals' layout, the
// Excel export and the A4 print are the shared pieces in komponen/Laporan.tsx and data/laporan.ts.
import { type ReactNode, useRef, useState } from "react";
import { Navigate, NavLink, Outlet, useLocation } from "react-router";
import type { BarisHarian, BarisMargin, BarisPenjualan, BarisPiutang, BarisStok, BarisStokBulan, BarisStokBulanNilai, BarisStokNilai, KelompokUmur } from "../data/jenis-laporan.ts";
import { KELOMPOK_UMUR } from "../data/jenis-laporan.ts";
import { metodeGanda, metodeTampil } from "../data/metode.ts";
import { HALAMAN_LAPORAN, type KolomLap, type RingkasanLap } from "../data/laporan.ts";
import { tanggalTampil, tanggalWib, waktuTampil } from "../data/waktu.ts";
import { bolehAdaLaporan, bolehLaporan, bolehPajak, bolehPembelian } from "../komponen/Kerangka.tsx";
import { IsianLaporan, PanelLaporan, TabLaporan } from "../komponen/Laporan.tsx";
import { Judul, PesanInfo } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

export const jumlah = <T,>(baris: T[], f: (r: T) => bigint): bigint => baris.reduce((a, r) => a + f(r), 0n);

type KelasLaporan = "laporan" | "pembelian" | "pajak";

/** The report groups of /laporan/*, each with the read class that decides who sees it (8.1; the server refuses the rest). */
const BAGIAN: { ke: string; teks: string; kelas: KelasLaporan }[] = [
  { ke: "stok", teks: "Stok", kelas: "laporan" },
  { ke: "penjualan", teks: "Penjualan", kelas: "laporan" },
  { ke: "piutang", teks: "Piutang", kelas: "laporan" },
  { ke: "pembelian", teks: "Pembelian", kelas: "pembelian" },
  { ke: "ppn", teks: "PPN masukan", kelas: "pajak" },
  { ke: "pengeluaran", teks: "Pengeluaran", kelas: "laporan" },
  { ke: "opname", teks: "Opname", kelas: "laporan" },
];

type Anggota = Parameters<typeof bolehAdaLaporan>[0];
const bolehKelas = (k: Anggota, kelas: KelasLaporan): boolean => (kelas === "laporan" ? bolehLaporan(k) : kelas === "pembelian" ? bolehPembelian(k) : bolehPajak(k));

/** /laporan: the first group the role may read. */
export function AwalLaporan() {
  const { tokoAktif } = useApp();
  const b = BAGIAN.find((x) => bolehKelas(tokoAktif, x.kelas));
  return b ? <Navigate to={b.ke} replace /> : null;
}

/** The frame of /laporan/*: the gate (the same rule the server applies, per group) and the sub-navigation. */
export function HalLaporan() {
  const { tokoAktif } = useApp();
  const { pathname } = useLocation();
  if (!tokoAktif) return null;
  const boleh = BAGIAN.filter((b) => bolehKelas(tokoAktif, b.kelas));
  if (!boleh.length) return <PesanInfo warna="kuning">Laporan hanya untuk pemilik.</PesanInfo>;
  const sekarang = BAGIAN.find((b) => b.ke === pathname.split("/")[2]);
  const ditolak = sekarang && !bolehKelas(tokoAktif, sekarang.kelas);
  return (
    <div>
      <div className="jangan-cetak">
        <Judul>Laporan</Judul>
        <nav aria-label="Jenis laporan" className="mb-3 flex flex-wrap gap-1 border-b text-sm">
          {boleh.map((b) => (
            <NavLink key={b.ke} to={b.ke} className={({ isActive }) => `rounded-t px-3 py-1 ${isActive ? "bg-white font-semibold text-blue-900" : "hover:bg-slate-200"}`}>{b.teks}</NavLink>
          ))}
        </nav>
      </div>
      {ditolak ? <PesanInfo warna="kuning">Laporan ini tidak boleh dibuka oleh peran Anda.</PesanInfo> : <Outlet key={tokoAktif.toko.id} />}
    </div>
  );
}

export const kotak = "rounded border border-slate-300 bg-white px-1 py-0.5";

export function useToko() {
  const { adapter, tokoAktif } = useApp();
  return { adapter, toko: tokoAktif!.toko.id, pemilik: tokoAktif!.peran === "pemilik" };
}

export function Periode({ dari, sampai, setDari, setSampai }: { dari: string; sampai: string; setDari: (s: string) => void; setSampai: (s: string) => void }) {
  return (
    <>
      <IsianLaporan label="Dari"><input type="date" aria-label="Dari" className={kotak} value={dari} onChange={(e) => setDari(e.target.value)} /></IsianLaporan>
      <IsianLaporan label="Sampai"><input type="date" aria-label="Sampai" className={kotak} value={sampai} onChange={(e) => setSampai(e.target.value)} /></IsianLaporan>
    </>
  );
}

export const periodeTeks = (dari: string, sampai: string) => `${tanggalTampil(dari)} s/d ${tanggalTampil(sampai)}`;
const awalBulan = (hari: string) => `${hari.slice(0, 7)}-01`;

const HINT_TANGGAL = "Isi tanggal dulu";
const HINT_URUTAN = "Tanggal awal harus sebelum tanggal akhir";
/** A real calendar date "YYYY-MM-DD" (a cleared or half-typed box is not). */
export function tanggalSah(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === s;
}
export const bulanSah = (s: string): boolean => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
/** The hint that keeps "Muat" off while a required date is empty or the range is backwards; null when ready. */
const hintRentang = (dari: string, sampai: string): string | null => (!tanggalSah(dari) || !tanggalSah(sampai) ? HINT_TANGGAL : dari > sampai ? HINT_URUTAN : null);

/** "YYYY-MM" n months before the given one. */
function bulanLalu(ym: string, n: number): string {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 - n, 1));
  return d.toISOString().slice(0, 7);
}
/** The last day of "YYYY-MM". */
function akhirBulan(ym: string): string {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------------------------- Stok

type TabStok = "sekarang" | "bulan" | "nilai" | "nilaiBulan";
const YA = (b: boolean) => (b ? "Ya" : "");

const KOLOM_STOK: KolomLap<BarisStok>[] = [
  { judul: "Kode", jenis: "teks", nilai: (r) => r.kode, lebar: 14 },
  { judul: "Nama", jenis: "teks", nilai: (r) => r.nama, lebar: 36 },
  { judul: "Kategori", jenis: "teks", nilai: (r) => r.kategori, lebar: 16 },
  { judul: "Satuan", jenis: "teks", nilai: (r) => r.satuanDasar, lebar: 10 },
  { judul: "Stok", jenis: "qty", nilai: (r) => r.stok },
  { judul: "Stok minimum", jenis: "qty", nilai: (r) => r.stokMinimum },
  { judul: "Di bawah minimum", jenis: "teks", nilai: (r) => YA(r.diBawahMinimum), lebar: 12 },
  { judul: "Stok minus", jenis: "qty", nilai: (r) => r.qtyTerbuka },
  { judul: "Supplier utama", jenis: "teks", nilai: (r) => r.supplierUtama, lebar: 24 },
  { judul: "Status", jenis: "teks", nilai: (r) => (r.aktif ? "Aktif" : "Tidak aktif"), lebar: 12 },
];

const KOLOM_STOK_NILAI: KolomLap<BarisStokNilai>[] = [
  ...(KOLOM_STOK as KolomLap<BarisStokNilai>[]),
  { judul: "Nilai stok", jenis: "rupiah", nilai: (r) => r.nilaiStok },
  { judul: "Nilai lapisan", jenis: "rupiah", nilai: (r) => r.nilaiLapisan },
  { judul: "Nilai stok minus (sementara)", jenis: "rupiah", nilai: (r) => r.nilaiTerbukaSementara },
  { judul: "Biaya terakhir", jenis: "rupiah", nilai: (r) => r.biayaTerakhir },
];

const KOLOM_BULAN: KolomLap<BarisStokBulan>[] = [
  { judul: "Kode", jenis: "teks", nilai: (r) => r.kode, lebar: 14 },
  { judul: "Nama", jenis: "teks", nilai: (r) => r.nama, lebar: 36 },
  { judul: "Kategori", jenis: "teks", nilai: (r) => r.kategori, lebar: 16 },
  { judul: "Satuan", jenis: "teks", nilai: (r) => r.satuanDasar, lebar: 10 },
  { judul: "Akhir bulan", jenis: "tanggal", nilai: (r) => r.akhirBulan },
  { judul: "Stok akhir", jenis: "qty", nilai: (r) => r.stokAkhir },
];

const KOLOM_BULAN_NILAI: KolomLap<BarisStokBulanNilai>[] = [
  ...(KOLOM_BULAN as KolomLap<BarisStokBulanNilai>[]),
  { judul: "Nilai akhir", jenis: "rupiah", nilai: (r) => r.nilaiAkhir },
];

export function LaporanStok() {
  const { pemilik } = useToko();
  const [tab, setTab] = useState<TabStok>("sekarang");
  const pilihan: { kunci: TabStok; teks: string }[] = [{ kunci: "sekarang", teks: "Stok sekarang" }, { kunci: "bulan", teks: "Stok akhir bulan" }];
  if (pemilik) pilihan.push({ kunci: "nilai", teks: "Nilai stok" }, { kunci: "nilaiBulan", teks: "Nilai akhir bulan" });
  return (
    <div>
      <TabLaporan nama="Tampilan stok" pilihan={pilihan} nilai={tab} ubah={setTab} />
      {tab === "sekarang" ? <StokSekarang key="sekarang" nilai={false} /> : null}
      {tab === "nilai" && pemilik ? <StokSekarang key="nilai" nilai /> : null}
      {tab === "bulan" ? <StokBulan key="bulan" nilai={false} /> : null}
      {tab === "nilaiBulan" && pemilik ? <StokBulan key="nilaiBulan" nilai /> : null}
    </div>
  );
}

function StokSekarang({ nilai }: { nilai: boolean }) {
  const { adapter, toko } = useToko();
  const hari = tanggalWib(new Date());
  const [kategori, setKategori] = useState("");
  const [bawah, setBawah] = useState(false);
  const [minus, setMinus] = useState(false);
  const [aktif, setAktif] = useState<"" | "ya" | "tidak">("");
  const filter = { kategori: kategori.trim() || null, diBawahMinimum: bawah || undefined, adaStokMinus: minus || undefined, aktif: aktif === "" ? undefined : aktif === "ya" };
  const saring: ReactNode = (
    <>
      <IsianLaporan label="Kategori"><input aria-label="Kategori" className={kotak} value={kategori} onChange={(e) => setKategori(e.target.value)} /></IsianLaporan>
      <label className="flex items-center gap-1 text-sm"><input type="checkbox" aria-label="Di bawah minimum" checked={bawah} onChange={(e) => setBawah(e.target.checked)} />Di bawah minimum</label>
      <label className="flex items-center gap-1 text-sm"><input type="checkbox" aria-label="Ada stok minus" checked={minus} onChange={(e) => setMinus(e.target.checked)} />Ada stok minus</label>
      <IsianLaporan label="Status barang">
        <select aria-label="Status barang" className={kotak} value={aktif} onChange={(e) => setAktif(e.target.value as typeof aktif)}>
          <option value="">Semua</option><option value="ya">Aktif</option><option value="tidak">Tidak aktif</option>
        </select>
      </IsianLaporan>
    </>
  );
  const umum = { berkas: nilai ? "nilai-stok" : "stok", arah: (nilai ? "datar" : "tegak") as "datar" | "tegak", periode: `Per ${tanggalTampil(hari)}`, bagianBerkas: [hari], saring, kosong: "Belum ada barang" };
  return nilai ? (
    <PanelLaporan<BarisStokNilai> {...umum} judul="Laporan nilai stok" lembar="Nilai stok" kolom={KOLOM_STOK_NILAI}
      ambil={(b, l) => adapter.laporanStokNilai(toko, filter, b, l)}
      ringkasan={(r): RingkasanLap[] => [
        { label: "Total nilai stok", nilai: jumlah(r, (x) => x.nilaiStok) },
        { label: "Total nilai lapisan", nilai: jumlah(r, (x) => x.nilaiLapisan) },
        { label: "Total nilai stok minus (sementara)", nilai: jumlah(r, (x) => x.nilaiTerbukaSementara) },
      ]} />
  ) : (
    <PanelLaporan<BarisStok> {...umum} judul="Laporan stok" lembar="Stok" kolom={KOLOM_STOK} ambil={(b, l) => adapter.laporanStok(toko, filter, b, l)} />
  );
}

function StokBulan({ nilai }: { nilai: boolean }) {
  const { adapter, toko } = useToko();
  const bulanIni = tanggalWib(new Date()).slice(0, 7);
  const [dari, setDari] = useState(bulanLalu(bulanIni, 2));
  const [sampai, setSampai] = useState(bulanIni);
  const [kategori, setKategori] = useState("");
  const [aktif, setAktif] = useState<"" | "ya" | "tidak">("");
  const siapBulan = bulanSah(dari) && bulanSah(sampai);
  const belumSiap = !siapBulan ? HINT_TANGGAL : dari > sampai ? HINT_URUTAN : null;
  const filter = { dari: siapBulan ? `${dari}-01` : "", sampai: siapBulan ? akhirBulan(sampai) : "", kategori: kategori.trim() || null, aktif: aktif === "" ? undefined : aktif === "ya" };
  const saring: ReactNode = (
    <>
      <IsianLaporan label="Dari bulan"><input type="month" aria-label="Dari bulan" className={kotak} value={dari} onChange={(e) => setDari(e.target.value)} /></IsianLaporan>
      <IsianLaporan label="Sampai bulan"><input type="month" aria-label="Sampai bulan" className={kotak} value={sampai} onChange={(e) => setSampai(e.target.value)} /></IsianLaporan>
      <IsianLaporan label="Kategori"><input aria-label="Kategori" className={kotak} value={kategori} onChange={(e) => setKategori(e.target.value)} /></IsianLaporan>
      <IsianLaporan label="Status barang">
        <select aria-label="Status barang" className={kotak} value={aktif} onChange={(e) => setAktif(e.target.value as typeof aktif)}>
          <option value="">Semua</option><option value="ya">Aktif</option><option value="tidak">Tidak aktif</option>
        </select>
      </IsianLaporan>
    </>
  );
  const umum = { arah: (nilai ? "datar" : "tegak") as "datar" | "tegak", periode: periodeTeks(filter.dari, filter.sampai), bagianBerkas: [dari, sampai], saring, kosong: "Tidak ada data", belumSiap };
  return nilai ? (
    <PanelLaporan<BarisStokBulanNilai> {...umum} berkas="nilai-akhir-bulan" judul="Laporan nilai stok akhir bulan" lembar="Nilai akhir bulan" kolom={KOLOM_BULAN_NILAI}
      ambil={(b, l) => adapter.stokAkhirBulanNilai(toko, filter, b, l)} />
  ) : (
    <PanelLaporan<BarisStokBulan> {...umum} berkas="stok-akhir-bulan" judul="Laporan stok akhir bulan" lembar="Stok akhir bulan" kolom={KOLOM_BULAN}
      ambil={(b, l) => adapter.stokAkhirBulan(toko, filter, b, l)} />
  );
}

// ---------------------------------------------------------------------------------------------- Penjualan

type TabJual = "baris" | "harian" | "margin";

const ARAH_JUAL: Record<string, string> = { jual: "Jual", balik: "Balik" };

const KOLOM_JUAL: KolomLap<BarisPenjualan>[] = [
  { judul: "Tanggal", jenis: "tanggal", nilai: (r) => r.tanggal },
  { judul: "Nomor", jenis: "teks", nilai: (r) => r.nomor, lebar: 20 },
  { judul: "Arah", jenis: "teks", nilai: (r) => ARAH_JUAL[r.arah] ?? r.arah, lebar: 8 },
  { judul: "Kasir", jenis: "teks", nilai: (r) => r.kasirNama, lebar: 18 },
  { judul: "Pembeli", jenis: "teks", nilai: (r) => r.pembeliNama, lebar: 24 },
  { judul: "Metode", jenis: "teks", nilai: (r) => metodeTampil(r.metode), lebar: 16 },
  { judul: "Kode", jenis: "teks", nilai: (r) => r.kodeBarang, lebar: 14 },
  { judul: "Barang", jenis: "teks", nilai: (r) => r.namaBarang, lebar: 32 },
  { judul: "Qty", jenis: "qty", nilai: (r) => r.qty },
  { judul: "Satuan", jenis: "teks", nilai: (r) => r.satuan, lebar: 10 },
  { judul: "Harga jual", jenis: "rupiah", nilai: (r) => r.hargaJual },
  { judul: "DPP nilai lain", jenis: "rupiah", nilai: (r) => r.dppNilaiLain },
  { judul: "PPN", jenis: "rupiah", nilai: (r) => r.ppn },
  { judul: "PPN tidak dikurangi", jenis: "rupiah", nilai: (r) => r.ppnTidakDikurangi },
  { judul: "Pembulatan", jenis: "rupiah", nilai: (r) => r.pembulatan },
  { judul: "Jumlah", jenis: "rupiah", nilai: (r) => r.jumlah },
];

const KOLOM_HARIAN: KolomLap<BarisHarian>[] = [
  { judul: "Tanggal", jenis: "tanggal", nilai: (r) => r.tanggal },
  { judul: "Metode", jenis: "teks", nilai: (r) => r.metode, lebar: 14 },
  { judul: "Masuk", jenis: "rupiah", nilai: (r) => r.masuk },
  { judul: "Kembali", jenis: "rupiah", nilai: (r) => r.kembali },
  { judul: "Jumlah", jenis: "rupiah", nilai: (r) => r.jumlah },
  { judul: "Pindahan", jenis: "rupiah", nilai: (r) => r.pindahan },
  { judul: "Pelunasan", jenis: "rupiah", nilai: (r) => r.pelunasan },
];

const ARAH_MARGIN: Record<string, string> = {
  jual: "Jual", balik: "Balik", pindah_lapisan: "Pindah lapisan", penyesuaian_hpp: "Koreksi biaya stok minus / ongkir susulan", selisih_stok: "Selisih stok",
};

const KOLOM_MARGIN: KolomLap<BarisMargin>[] = [
  { judul: "Tanggal", jenis: "tanggal", nilai: (r) => r.tanggal },
  { judul: "Jenis", jenis: "teks", nilai: (r) => ARAH_MARGIN[r.arah] ?? r.arah, lebar: 36 },
  { judul: "Nomor", jenis: "teks", nilai: (r) => r.nomor, lebar: 20 },
  { judul: "Kode", jenis: "teks", nilai: (r) => r.kodeBarang, lebar: 14 },
  { judul: "Barang", jenis: "teks", nilai: (r) => r.namaBarang, lebar: 32 },
  { judul: "Qty dasar", jenis: "qty", nilai: (r) => r.qtyDasar },
  { judul: "Harga jual", jenis: "rupiah", nilai: (r) => r.hargaJual },
  { judul: "HPP", jenis: "rupiah", nilai: (r) => r.hpp },
  { judul: "Margin", jenis: "rupiah", nilai: (r) => r.margin },
  { judul: "Selisih stok", jenis: "rupiah", nilai: (r) => r.selisihStok },
];

export function LaporanPenjualan() {
  const { pemilik } = useToko();
  const [tab, setTab] = useState<TabJual>("baris");
  const pilihan: { kunci: TabJual; teks: string }[] = [{ kunci: "baris", teks: "Baris nota" }, { kunci: "harian", teks: "Harian" }];
  if (pemilik) pilihan.push({ kunci: "margin", teks: "Margin" });
  return (
    <div>
      <TabLaporan nama="Tampilan penjualan" pilihan={pilihan} nilai={tab} ubah={setTab} />
      {tab === "baris" ? <PenjualanBaris key="baris" /> : null}
      {tab === "harian" ? <PenjualanHarian key="harian" /> : null}
      {tab === "margin" && pemilik ? <PenjualanMargin key="margin" /> : null}
    </div>
  );
}

/** The dates of a report. `bawaan` gives "Dari" from today while the user has not chosen one (it may differ per view). */
export function useRentang(bawaan: (hari: string) => string = awalBulan) {
  const [hari] = useState(() => tanggalWib(new Date()));
  const [dariPilih, setDari] = useState<string | null>(null);
  const [sampai, setSampai] = useState(hari);
  const dari = dariPilih ?? bawaan(hari);
  return { dari, sampai, setDari, setSampai, periode: periodeTeks(dari, sampai), bagian: [dari, sampai], belumSiap: hintRentang(dari, sampai) };
}

function PenjualanBaris() {
  const { adapter, toko } = useToko();
  const rt = useRentang();
  const [metode, setMetode] = useState("");
  const [jenisNota, setJenisNota] = useState("");
  const [kategori, setKategori] = useState("");
  const filter = { dari: rt.dari, sampai: rt.sampai, metode: metode || null, jenisNota: jenisNota || null, kategori: kategori.trim() || null };
  const saring: ReactNode = (
    <>
      <Periode dari={rt.dari} sampai={rt.sampai} setDari={rt.setDari} setSampai={rt.setSampai} />
      <IsianLaporan label="Metode">
        <select aria-label="Metode" className={kotak} value={metode} onChange={(e) => setMetode(e.target.value)}>
          <option value="">Semua</option><option value="tunai">Tunai</option><option value="transfer">Transfer</option><option value="tempo">Tempo</option>
        </select>
      </IsianLaporan>
      <IsianLaporan label="Jenis nota">
        <select aria-label="Jenis nota" className={kotak} value={jenisNota} onChange={(e) => setJenisNota(e.target.value)}>
          <option value="">Semua</option><option value="eceran">Eceran</option><option value="faktur_pajak">Faktur pajak</option>
        </select>
      </IsianLaporan>
      <IsianLaporan label="Kategori"><input aria-label="Kategori" className={kotak} value={kategori} onChange={(e) => setKategori(e.target.value)} /></IsianLaporan>
    </>
  );
  return (
    <PanelLaporan<BarisPenjualan> berkas="penjualan" judul="Laporan penjualan" lembar="Penjualan" periode={rt.periode} bagianBerkas={rt.bagian} belumSiap={rt.belumSiap} arah="datar"
      kolom={KOLOM_JUAL} saring={saring} kosong="Tidak ada penjualan" ambil={(b, l) => adapter.laporanPenjualan(toko, filter, b, l)}
      catatan={(r) => (r.some((x) => metodeGanda(x.metode)) ? (
        // [rev 3.17] (decision 287) a line row carries its whole nota: a nota paid in more than one way is not split by method
        <p className="mt-1 text-xs text-slate-600" data-testid="catatan-campur">
          Nota dengan lebih dari satu cara bayar (mis. Tunai + Transfer) tampil dengan jumlah seluruh nota, juga saat disaring per cara bayar.
          Uang masuk per cara bayar ada di tab Harian.
        </p>) : null)}
      ringkasan={(r): RingkasanLap[] => [
        { label: "Harga jual", nilai: jumlah(r, (x) => x.hargaJual) },
        { label: "DPP nilai lain", nilai: jumlah(r, (x) => x.dppNilaiLain) },
        { label: "PPN", nilai: jumlah(r, (x) => x.ppn) },
        { label: "PPN tidak dikurangi", nilai: jumlah(r, (x) => x.ppnTidakDikurangi) },
        { label: "Pembulatan", nilai: jumlah(r, (x) => x.pembulatan) },
        { label: "Jumlah penjualan", nilai: jumlah(r, (x) => x.jumlah) },
      ]} />
  );
}

/** Decision 262: money in is tunai + transfer; tempo is credit sales; pindahan only information; pelunasan apart. */
export function ringkasanHarian(r: BarisHarian[]): RingkasanLap[] {
  const per = (m: string[]) => jumlah(r.filter((x) => m.includes(x.metode)), (x) => x.jumlah);
  return [
    { label: "Uang masuk (tunai + transfer)", nilai: per(["tunai", "transfer"]) },
    { label: "Penjualan tempo (kredit)", nilai: per(["tempo"]) },
    { label: "Pindahan (hanya informasi)", nilai: jumlah(r, (x) => x.pindahan) },
    { label: "Pelunasan tempo (terpisah)", nilai: jumlah(r, (x) => x.pelunasan) },
  ];
}

function PenjualanHarian() {
  const { adapter, toko } = useToko();
  const rt = useRentang();
  const [metode, setMetode] = useState("");
  const filter = { dari: rt.dari, sampai: rt.sampai, metode: metode || null };
  const saring: ReactNode = (
    <>
      <Periode dari={rt.dari} sampai={rt.sampai} setDari={rt.setDari} setSampai={rt.setSampai} />
      <IsianLaporan label="Metode">
        <select aria-label="Metode" className={kotak} value={metode} onChange={(e) => setMetode(e.target.value)}>
          <option value="">Semua</option><option value="tunai">Tunai</option><option value="transfer">Transfer</option><option value="tempo">Tempo</option>
          <option value="pindahan">Pindahan</option>
        </select>
      </IsianLaporan>
    </>
  );
  return (
    <PanelLaporan<BarisHarian> berkas="penjualan-harian" judul="Laporan penjualan harian" lembar="Harian" periode={rt.periode} bagianBerkas={rt.bagian} belumSiap={rt.belumSiap} arah="tegak"
      kolom={KOLOM_HARIAN} saring={saring} kosong="Tidak ada penjualan" ambil={(b, l) => adapter.penjualanHarian(toko, filter, b, l)} ringkasan={ringkasanHarian} />
  );
}

/** Decision 258: the day's settlement corrections and the stock differences are shown apart from the line margin. */
export function ringkasanMargin(r: BarisMargin[]): RingkasanLap[] {
  const garis = r.filter((x) => x.arah === "jual" || x.arah === "balik" || x.arah === "pindah_lapisan");
  const koreksi = jumlah(r.filter((x) => x.arah === "penyesuaian_hpp"), (x) => x.hpp);
  const marginGaris = jumlah(garis, (x) => x.margin);
  return [
    { label: "Harga jual", nilai: jumlah(garis, (x) => x.hargaJual) },
    { label: "HPP penjualan", nilai: jumlah(garis, (x) => x.hpp) },
    { label: "Margin penjualan", nilai: marginGaris },
    { label: "Koreksi biaya stok minus / ongkir susulan", nilai: koreksi },
    { label: "Margin setelah koreksi", nilai: marginGaris - koreksi },
    { label: "Selisih stok (terpisah)", nilai: jumlah(r, (x) => x.selisihStok) },
  ];
}

/**
 * [rev 3.52] (decision 386) The margin summary with the commission as its own deduction: "Komisi" and "Margin setelah komisi".
 * `komisi` is the period's commission ([rev 3.54] decision 404: notas sold in it less notas ended in it, so it is negative when more came back
 * than was given, and "Komisi" then shows a plus); null leaves the two lines out.
 */
export function ringkasanMarginKomisi(r: BarisMargin[], komisi: bigint | null): RingkasanLap[] {
  const dasar = ringkasanMargin(r);
  if (komisi === null) return dasar;
  const akhir = dasar.find((x) => x.label === "Margin setelah koreksi")!.nilai;
  return [...dasar, { label: "Komisi", nilai: -komisi }, { label: "Margin setelah komisi", nilai: akhir - komisi }];
}

function PenjualanMargin() {
  const { adapter, toko } = useToko();
  const rt = useRentang();
  const [kategori, setKategori] = useState("");
  const filter = { dari: rt.dari, sampai: rt.sampai, kategori: kategori.trim() || null };
  // the commission of the period (KomisiMargin: +on the sale's date, -on the date the nota ended), read with the first page of the margin rows; the lines
  // are left out while a category is chosen (a commission
  // belongs to a nota, not to a category) and the figure is the one of the read the table shows
  const komisiPeriode = useRef<bigint | null>(null);
  const ambilMargin = async (b: number, l: number): Promise<BarisMargin[]> => {
    if (l === 0) {
      if (filter.kategori) komisiPeriode.current = null;
      else {
        let total = 0n;
        for (let lewati = 0; ; lewati += HALAMAN_LAPORAN) {
          const hal = await adapter.komisiMargin(toko, { dari: rt.dari, sampai: rt.sampai }, HALAMAN_LAPORAN, lewati);
          total += jumlah(hal, (x) => x.jumlah);
          if (hal.length < HALAMAN_LAPORAN) break;
        }
        komisiPeriode.current = total;
      }
    }
    return adapter.penjualanMargin(toko, filter, b, l);
  };
  const saring: ReactNode = (
    <>
      <Periode dari={rt.dari} sampai={rt.sampai} setDari={rt.setDari} setSampai={rt.setSampai} />
      <IsianLaporan label="Kategori"><input aria-label="Kategori" className={kotak} value={kategori} onChange={(e) => setKategori(e.target.value)} /></IsianLaporan>
    </>
  );
  return (
    <PanelLaporan<BarisMargin> berkas="margin" judul="Laporan margin penjualan" lembar="Margin" periode={rt.periode} bagianBerkas={rt.bagian} belumSiap={rt.belumSiap} arah="datar"
      kolom={KOLOM_MARGIN} saring={saring} kosong="Tidak ada penjualan" ambil={ambilMargin} ringkasan={(r) => ringkasanMarginKomisi(r, komisiPeriode.current)}
      catatanBawah={() => (komisiPeriode.current !== null ? <p className="mt-1 text-xs text-slate-600" data-testid="catatan-komisi">Komisi dihitung saat nota terjual, dibayar atau belum. Nota yang dibatalkan atau dikoreksi belakangan mengambil kembali komisinya pada tanggal pembatalan.</p> : null)} />
  );
}

// ---------------------------------------------------------------------------------------------- Piutang

const LABEL_UMUR: Record<KelompokUmur, string> = {
  belum: "Belum jatuh tempo", "1-30": "1-30 hari", "31-60": "31-60 hari", "61-90": "61-90 hari", ">90": "Lebih dari 90 hari",
};

const ketDimuat = (r: BarisPiutang) =>
  r.dimuatKemudian ? `dimuat kemudian${r.dimuatPada ? ` ${waktuTampil(r.dimuatPada)}` : ""}${r.nomorBatch ? ` (batch ${r.nomorBatch})` : ""}` : "";

const KOLOM_PIUTANG: KolomLap<BarisPiutang>[] = [
  { judul: "Pelanggan", jenis: "teks", nilai: (r) => `${r.pelangganKode} ${r.pelangganNama}`.trim(), lebar: 30 },
  { judul: "Jenis", jenis: "teks", nilai: (r) => (r.jenis === "piutang_awal" ? "Piutang awal" : "Nota"), lebar: 14 },
  { judul: "Nomor", jenis: "teks", nilai: (r) => r.nomor, lebar: 20 },
  { judul: "Tanggal", jenis: "tanggal", nilai: (r) => r.tanggal },
  { judul: "Jatuh tempo", jenis: "tanggal", nilai: (r) => r.jatuhTempo },
  { judul: "Jumlah awal", jenis: "rupiah", nilai: (r) => r.jumlahAwal },
  { judul: "Sisa", jenis: "rupiah", nilai: (r) => r.sisa },
  { judul: "Umur (hari)", jenis: "qty", nilai: (r) => String(r.umurHari), tampil: (r) => String(r.umurHari) },
  { judul: "Kelompok umur", jenis: "teks", nilai: (r) => LABEL_UMUR[r.kelompokUmur] ?? r.kelompokUmur, lebar: 20 },
  { judul: "Keterangan", jenis: "teks", nilai: (r) => ketDimuat(r), lebar: 40 },
];

/** Decision 266: the five age buckets (without the rows loaded later), the rows "dimuat kemudian" totalled apart, and the total. */
export function ringkasanPiutang(r: BarisPiutang[]): RingkasanLap[] {
  const biasa = r.filter((x) => !x.dimuatKemudian);
  return [
    ...KELOMPOK_UMUR.map((k) => ({ label: LABEL_UMUR[k], nilai: jumlah(biasa.filter((x) => x.kelompokUmur === k), (x) => x.sisa) })),
    { label: "Dimuat kemudian (terpisah)", nilai: jumlah(r.filter((x) => x.dimuatKemudian), (x) => x.sisa) },
    { label: "Total piutang", nilai: jumlah(r, (x) => x.sisa) },
  ];
}

export function LaporanPiutang() {
  const { adapter, toko } = useToko();
  const hari = tanggalWib(new Date());
  const [umur, setUmur] = useState<"" | KelompokUmur>("");
  const filter = { kelompokUmur: umur || null };
  const saring: ReactNode = (
    <IsianLaporan label="Kelompok umur">
      <select aria-label="Kelompok umur" className={kotak} value={umur} onChange={(e) => setUmur(e.target.value as typeof umur)}>
        <option value="">Semua</option>
        {KELOMPOK_UMUR.map((k) => <option key={k} value={k}>{LABEL_UMUR[k]}</option>)}
      </select>
    </IsianLaporan>
  );
  return (
    <PanelLaporan<BarisPiutang> berkas="piutang" judul="Laporan piutang (umur)" lembar="Piutang" periode={`Per ${tanggalTampil(hari)}`} bagianBerkas={[hari]} arah="datar"
      kolom={KOLOM_PIUTANG} saring={saring} kosong="Tidak ada piutang" ambil={(b, l) => adapter.piutangUmur(toko, filter, b, l)} ringkasan={ringkasanPiutang} />
  );
}
