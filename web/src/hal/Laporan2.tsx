// The report screens, second half (8.4): Laporan pembelian (purchases, lines, freight, PPN decisions: class
// pembelian), PPN masukan (class pajak; "Perlu keputusan" is the owner's), Laporan pengeluaran and Laporan stok
// opname (class laporan; the all-money-out view and the value of the differences are the owner's, own tabs).
// All of them use the shared shell (komponen/Laporan.tsx), like the first half (hal/Laporan.tsx).
import { type ReactNode, useEffect, useRef, useState } from "react";
import type {
  BarisKeputusanPpn, BarisOngkir, BarisOpname, BarisOpnameBaris, BarisOpnameNilai, BarisPembelian, BarisPembelianBaris, BarisPengeluaran, BarisPerluKeputusan, BarisPpnMasukan,
} from "../data/jenis-laporan.ts";
import { STATUS_PPN_MASUKAN } from "../data/jenis-laporan.ts";
import { labelJenisKeluar, labelJenisOpname, labelKeputusanPpn, labelStatusBeli, labelStatusOpname, labelStatusPpn, labelSumberOpname, labelTempat } from "../data/label-laporan.ts";
import type { Supplier } from "../data/jenis.ts";
import { type KolomLap, muatSemua, type RingkasanLap } from "../data/laporan.ts";
import { tanggalTampil, tanggalWib, waktuTampil } from "../data/waktu.ts";
import { IsianLaporan, PanelLaporan, TabLaporan } from "../komponen/Laporan.tsx";
import { jumlah, kotak, Periode, useRentang, useToko } from "./Laporan.tsx";

const YA = (b: boolean | null) => (b ? "Ya" : "");
const JENIS_BELI: Record<string, string> = { pembelian: "Pembelian", pembalikan: "Pembalikan", ongkir: "Ongkir" };

function PilihStatusPpn({ nilai, ubah }: { nilai: string; ubah: (s: string) => void }) {
  return (
    <IsianLaporan label="Status PPN masukan">
      <select aria-label="Status PPN masukan" className={kotak} value={nilai} onChange={(e) => ubah(e.target.value)}>
        <option value="">Semua</option>
        {STATUS_PPN_MASUKAN.map((s) => <option key={s} value={s}>{labelStatusPpn(s)}</option>)}
      </select>
    </IsianLaporan>
  );
}

/** The three period totals of 8.4 over rows that carry a PPN amount and a status_ppn_masukan (decisions 263, 268). */
export function ringkasanPpnMasukan<T extends { statusPpnMasukan: string }>(r: T[], ppn: (x: T) => bigint): RingkasanLap[] {
  const per = (s: string[]) => jumlah(r.filter((x) => s.includes(x.statusPpnMasukan)), ppn);
  return [
    { label: "PPN masukan dikreditkan", nilai: per(["dikreditkan"]) },
    { label: "PPN masukan belum dapat dikreditkan (menunggu faktur)", nilai: per(["menunggu_faktur"]) },
    { label: "PPN masukan tidak dapat dikreditkan (dibebankan)", nilai: per(["dibebankan", "biaya"]) },
  ];
}

// ---------------------------------------------------------------------------------------------- Pembelian

type TabBeli = "pembelian" | "baris" | "ongkir" | "keputusan";

const KOLOM_PEMBELIAN: KolomLap<BarisPembelian>[] = [
  { judul: "Tanggal", jenis: "tanggal", nilai: (r) => r.tanggal },
  { judul: "Nomor nota", jenis: "teks", nilai: (r) => r.nomorNota, lebar: 20 },
  { judul: "Tanggal nota", jenis: "tanggal", nilai: (r) => r.tanggalNota },
  { judul: "Supplier", jenis: "teks", nilai: (r) => r.supplierNama, lebar: 28 },
  { judul: "Jenis", jenis: "teks", nilai: (r) => JENIS_BELI[r.jenis] ?? r.jenis, lebar: 12 },
  { judul: "Status", jenis: "teks", nilai: (r) => labelStatusBeli(r.status), lebar: 10 },
  { judul: "Cara bayar", jenis: "teks", nilai: (r) => r.caraBayar, lebar: 10 },
  { judul: "Harga jual", jenis: "rupiah", nilai: (r) => r.hargaJual },
  { judul: "PPN", jenis: "rupiah", nilai: (r) => r.ppn },
  { judul: "PPN faktur", jenis: "rupiah", nilai: (r) => r.ppnFaktur },
  { judul: "Pembulatan pajak", jenis: "rupiah", nilai: (r) => r.pembulatanPajak },
  { judul: "Total", jenis: "rupiah", nilai: (r) => r.total },
  { judul: "Dasar biaya", jenis: "rupiah", nilai: (r) => r.dasarBiaya },
  { judul: "Ongkir", jenis: "rupiah", nilai: (r) => r.ongkir },
  { judul: "Nomor faktur", jenis: "teks", nilai: (r) => r.nomorFaktur, lebar: 22 },
  { judul: "Status PPN masukan", jenis: "teks", nilai: (r) => labelStatusPpn(r.statusPpnMasukan), lebar: 30 },
  { judul: "Umur (hari)", jenis: "qty", nilai: (r) => (r.umurHari === null ? null : String(r.umurHari)) },
  { judul: "Perlu keputusan", jenis: "teks", nilai: (r) => YA(r.perluKeputusan), lebar: 12 },
  { judul: "Sisa utang", jenis: "rupiah", nilai: (r) => r.sisaUtang },
];

const KOLOM_BELI_BARIS: KolomLap<BarisPembelianBaris>[] = [
  { judul: "Tanggal", jenis: "tanggal", nilai: (r) => r.tanggal },
  { judul: "Nomor nota", jenis: "teks", nilai: (r) => r.nomorNota, lebar: 20 },
  { judul: "Supplier", jenis: "teks", nilai: (r) => r.supplierNama, lebar: 28 },
  { judul: "No", jenis: "qty", nilai: (r) => String(r.noBaris) },
  { judul: "Kode", jenis: "teks", nilai: (r) => r.kodeBarang, lebar: 14 },
  { judul: "Barang", jenis: "teks", nilai: (r) => r.namaBarang, lebar: 32 },
  { judul: "Qty", jenis: "qty", nilai: (r) => r.qty },
  { judul: "Satuan", jenis: "teks", nilai: (r) => r.satuan, lebar: 10 },
  { judul: "Qty dasar", jenis: "qty", nilai: (r) => r.qtyDasar },
  { judul: "Harga satuan", jenis: "rupiah", nilai: (r) => r.hargaSatuan },
  { judul: "Jumlah", jenis: "rupiah", nilai: (r) => r.jumlah },
  { judul: "PPN", jenis: "rupiah", nilai: (r) => r.ppn },
  { judul: "Biaya satuan", jenis: "rupiah", nilai: (r) => r.biayaSatuan },
  { judul: "Ongkir satuan", jenis: "rupiah", nilai: (r) => r.ongkirSatuan },
  { judul: "Modal", jenis: "rupiah", nilai: (r) => r.modal },
  { judul: "Qty sisa", jenis: "qty", nilai: (r) => r.qtySisa },
];

const KOLOM_ONGKIR: KolomLap<BarisOngkir>[] = [
  { judul: "Tanggal", jenis: "tanggal", nilai: (r) => r.tanggal },
  { judul: "Nomor tagihan", jenis: "teks", nilai: (r) => r.nomorTagihan, lebar: 20 },
  { judul: "Supplier", jenis: "teks", nilai: (r) => r.supplierNama, lebar: 28 },
  { judul: "Jenis", jenis: "teks", nilai: (r) => JENIS_BELI[r.jenis] ?? r.jenis, lebar: 12 },
  { judul: "Status", jenis: "teks", nilai: (r) => labelStatusBeli(r.status), lebar: 10 },
  { judul: "Jumlah tagihan", jenis: "rupiah", nilai: (r) => r.jumlah },
  { judul: "PPN tertera", jenis: "rupiah", nilai: (r) => r.ppnTertera },
  { judul: "PPN faktur", jenis: "rupiah", nilai: (r) => r.ppnFaktur },
  { judul: "Nilai dibagi", jenis: "rupiah", nilai: (r) => r.nilaiDibagi },
  { judul: "Status PPN masukan", jenis: "teks", nilai: (r) => labelStatusPpn(r.statusPpnMasukan), lebar: 30 },
  { judul: "Baris ke", jenis: "qty", nilai: (r) => String(r.barisKe) },
  { judul: "Nomor nota beli", jenis: "teks", nilai: (r) => r.nomorNota, lebar: 20 },
  { judul: "Kode", jenis: "teks", nilai: (r) => r.kodeBarang, lebar: 14 },
  { judul: "Barang", jenis: "teks", nilai: (r) => r.namaBarang, lebar: 32 },
  { judul: "Bobot", jenis: "teks", nilai: (r) => r.bobot, lebar: 10 },
  { judul: "Bagian", jenis: "rupiah", nilai: (r) => r.bagian },
  { judul: "Ongkir satuan", jenis: "rupiah", nilai: (r) => r.ongkirSatuan },
  { judul: "Sisa utang", jenis: "rupiah", nilai: (r) => r.sisaUtang },
];

const KOLOM_KEPUTUSAN: KolomLap<BarisKeputusanPpn>[] = [
  { judul: "Tanggal", jenis: "tanggal", nilai: (r) => r.tanggal },
  { judul: "Keputusan", jenis: "teks", nilai: (r) => labelKeputusanPpn(r.jenis), lebar: 14 },
  { judul: "Dokumen", jenis: "teks", nilai: (r) => JENIS_BELI[r.jenisDokumen] ?? r.jenisDokumen, lebar: 12 },
  { judul: "Nomor", jenis: "teks", nilai: (r) => r.nomor, lebar: 20 },
  { judul: "Supplier", jenis: "teks", nilai: (r) => r.supplierNama, lebar: 28 },
  { judul: "Jumlah", jenis: "rupiah", nilai: (r) => r.jumlah },
  { judul: "Biaya", jenis: "rupiah", nilai: (r) => r.biaya },
  { judul: "Alasan", jenis: "teks", nilai: (r) => r.alasan, lebar: 36 },
];

/** Decision 264: "PPN masukan dibebankan" (+) and "PPN masukan dikreditkan kemudian" (-) are the cost rows; biaya carries the sign. */
export function ringkasanKeputusan(r: BarisKeputusanPpn[]): RingkasanLap[] {
  return [
    { label: "PPN masukan dibebankan", nilai: jumlah(r.filter((x) => x.biaya > 0n), (x) => x.biaya) },
    { label: "PPN masukan dikreditkan kemudian", nilai: jumlah(r.filter((x) => x.biaya < 0n), (x) => x.biaya) },
    { label: "Biaya PPN masukan bersih", nilai: jumlah(r, (x) => x.biaya) },
  ];
}

export function LaporanPembelian() {
  const [tab, setTab] = useState<TabBeli>("pembelian");
  const pilihan: { kunci: TabBeli; teks: string }[] = [
    { kunci: "pembelian", teks: "Pembelian" }, { kunci: "baris", teks: "Baris pembelian" }, { kunci: "ongkir", teks: "Ongkir" }, { kunci: "keputusan", teks: "Keputusan PPN" },
  ];
  return (
    <div>
      <TabLaporan nama="Tampilan pembelian" pilihan={pilihan} nilai={tab} ubah={setTab} />
      {tab === "pembelian" ? <BeliDaftar key="pembelian" /> : null}
      {tab === "baris" ? <BeliBaris key="baris" /> : null}
      {tab === "ongkir" ? <BeliOngkir key="ongkir" /> : null}
      {tab === "keputusan" ? <BeliKeputusan key="keputusan" /> : null}
    </div>
  );
}

/** The supplier, faktur and status boxes of the purchase filters; the supplier list is the purchase screens' own read. */
function useSaringBeli(opsiPpn: boolean) {
  const { adapter, toko } = useToko();
  const [supplier, setSupplier] = useState("");
  const [faktur, setFaktur] = useState<"" | "ya" | "tidak">("");
  const [statusPpn, setStatusPpn] = useState("");
  const [daftar, setDaftar] = useState<Supplier[]>([]);
  useEffect(() => {
    let batal = false;
    adapter.daftarSupplier(toko, "", 1000, 0).then((s) => { if (!batal) setDaftar(s); }, () => undefined);
    return () => { batal = true; };
  }, [adapter, toko]);
  const kotakSaring: ReactNode = (
    <>
      <IsianLaporan label="Supplier">
        <select aria-label="Supplier" className={kotak} value={supplier} onChange={(e) => setSupplier(e.target.value)}>
          <option value="">Semua</option>
          {daftar.map((s) => <option key={s.id} value={s.id}>{s.nama}</option>)}
        </select>
      </IsianLaporan>
      <IsianLaporan label="Faktur">
        <select aria-label="Faktur" className={kotak} value={faktur} onChange={(e) => setFaktur(e.target.value as typeof faktur)}>
          <option value="">Semua</option><option value="ya">Sudah diterima</option><option value="tidak">Belum diterima</option>
        </select>
      </IsianLaporan>
      {opsiPpn ? <PilihStatusPpn nilai={statusPpn} ubah={setStatusPpn} /> : null}
    </>
  );
  return { supplier: supplier || null, fakturDiterima: faktur === "" ? undefined : faktur === "ya", statusPpn: statusPpn || null, kotakSaring };
}

function BeliDaftar() {
  const { adapter, toko } = useToko();
  const rt = useRentang();
  const s = useSaringBeli(true);
  const filter = { dari: rt.dari, sampai: rt.sampai, supplier: s.supplier, fakturDiterima: s.fakturDiterima, statusPpn: s.statusPpn };
  return (
    <PanelLaporan<BarisPembelian> berkas="pembelian" judul="Laporan pembelian" lembar="Pembelian" periode={rt.periode} bagianBerkas={rt.bagian} belumSiap={rt.belumSiap} arah="datar"
      kolom={KOLOM_PEMBELIAN} kosong="Tidak ada pembelian" ambil={(b, l) => adapter.laporanPembelian(toko, filter, b, l)}
      saring={<><Periode dari={rt.dari} sampai={rt.sampai} setDari={rt.setDari} setSampai={rt.setSampai} />{s.kotakSaring}</>}
      ringkasan={(r) => [{ label: "Total pembelian", nilai: jumlah(r, (x) => x.total) }, ...ringkasanPpnMasukan(r, (x) => x.ppnFaktur ?? x.ppn)]} />
  );
}

function BeliBaris() {
  const { adapter, toko } = useToko();
  const rt = useRentang();
  const s = useSaringBeli(false);
  const filter = { dari: rt.dari, sampai: rt.sampai, supplier: s.supplier, fakturDiterima: s.fakturDiterima };
  return (
    <PanelLaporan<BarisPembelianBaris> berkas="pembelian-baris" judul="Laporan baris pembelian" lembar="Baris pembelian" periode={rt.periode} bagianBerkas={rt.bagian} belumSiap={rt.belumSiap}
      arah="datar" kolom={KOLOM_BELI_BARIS} kosong="Tidak ada baris pembelian" ambil={(b, l) => adapter.laporanPembelianBaris(toko, filter, b, l)}
      saring={<><Periode dari={rt.dari} sampai={rt.sampai} setDari={rt.setDari} setSampai={rt.setSampai} />{s.kotakSaring}</>}
      ringkasan={(r) => [{ label: "Jumlah baris", nilai: jumlah(r, (x) => x.jumlah) }, { label: "Ongkir", nilai: jumlah(r, (x) => x.ongkir) }]} />
  );
}

function BeliOngkir() {
  const { adapter, toko } = useToko();
  const rt = useRentang();
  const s = useSaringBeli(true);
  const filter = { dari: rt.dari, sampai: rt.sampai, supplier: s.supplier, fakturDiterima: s.fakturDiterima, statusPpn: s.statusPpn };
  return (
    <PanelLaporan<BarisOngkir> berkas="ongkir" judul="Laporan ongkir" lembar="Ongkir" periode={rt.periode} bagianBerkas={rt.bagian} belumSiap={rt.belumSiap} arah="datar"
      kolom={KOLOM_ONGKIR} kosong="Tidak ada tagihan ongkir" ambil={(b, l) => adapter.laporanOngkir(toko, filter, b, l)}
      saring={<><Periode dari={rt.dari} sampai={rt.sampai} setDari={rt.setDari} setSampai={rt.setSampai} />{s.kotakSaring}</>}
      // a bill's totals are on its first line (baris_ke 1): the bill amounts are summed from those rows only
      ringkasan={(r) => {
        const tagihan = r.filter((x) => x.barisKe === 1);
        return [
          { label: "Nilai dibagi", nilai: jumlah(tagihan, (x) => x.nilaiDibagi) },
          { label: "Bagian ke baris pembelian", nilai: jumlah(r, (x) => x.bagian) },
          ...ringkasanPpnMasukan(tagihan, (x) => x.ppnFaktur ?? x.ppnTertera),
        ];
      }} />
  );
}

function BeliKeputusan() {
  const { adapter, toko } = useToko();
  const rt = useRentang();
  return (
    <PanelLaporan<BarisKeputusanPpn> berkas="keputusan-ppn" judul="Laporan keputusan PPN masukan" lembar="Keputusan PPN" periode={rt.periode} bagianBerkas={rt.bagian} belumSiap={rt.belumSiap}
      arah="tegak" kolom={KOLOM_KEPUTUSAN} kosong="Tidak ada keputusan PPN" ambil={(b, l) => adapter.laporanKeputusanPpn(toko, { dari: rt.dari, sampai: rt.sampai }, b, l)}
      saring={<Periode dari={rt.dari} sampai={rt.sampai} setDari={rt.setDari} setSampai={rt.setSampai} />} ringkasan={ringkasanKeputusan} />
  );
}

// ---------------------------------------------------------------------------------------------- PPN masukan

type TabPpn = "daftar" | "perlu";

const KOLOM_PPN: KolomLap<BarisPpnMasukan>[] = [
  { judul: "Dokumen", jenis: "teks", nilai: (r) => JENIS_BELI[r.jenisDokumen] ?? r.jenisDokumen, lebar: 12 },
  { judul: "Supplier", jenis: "teks", nilai: (r) => r.supplierNama, lebar: 28 },
  { judul: "NPWP supplier", jenis: "teks", nilai: (r) => r.supplierNpwp, lebar: 20 },
  { judul: "Nomor nota", jenis: "teks", nilai: (r) => r.nomorNota, lebar: 20 },
  { judul: "Tanggal nota", jenis: "tanggal", nilai: (r) => r.tanggalNota },
  { judul: "Nomor faktur", jenis: "teks", nilai: (r) => r.nomorFaktur, lebar: 22 },
  { judul: "Tanggal faktur", jenis: "tanggal", nilai: (r) => r.tanggalFaktur },
  { judul: "DPP faktur", jenis: "rupiah", nilai: (r) => r.dppFaktur },
  { judul: "PPN faktur", jenis: "rupiah", nilai: (r) => r.ppnFaktur },
  { judul: "PPN dihitung", jenis: "rupiah", nilai: (r) => r.ppnDihitung },
  { judul: "Faktur diterima", jenis: "teks", nilai: (r) => YA(r.fakturDiterima), lebar: 10 },
  { judul: "Status PPN masukan", jenis: "teks", nilai: (r) => labelStatusPpn(r.statusPpnMasukan), lebar: 30 },
  { judul: "Keputusan", jenis: "teks", nilai: (r) => (r.keputusanPpn ? labelKeputusanPpn(r.keputusanPpn) : null), lebar: 14 },
  { judul: "Jumlah keputusan", jenis: "rupiah", nilai: (r) => r.keputusanPpnJumlah },
  { judul: "Umur (hari)", jenis: "qty", nilai: (r) => (r.umurHari === null ? null : String(r.umurHari)) },
  { judul: "Perlu keputusan", jenis: "teks", nilai: (r) => YA(r.perluKeputusan), lebar: 12 },
];

/** PerluKeputusanPpn reads at most this many purchases and this many freight bills. */
const BATAS_PERLU = 500;

const KOLOM_PERLU: KolomLap<BarisPerluKeputusan>[] = [
  { judul: "Dokumen", jenis: "teks", nilai: (r) => JENIS_BELI[r.jenisDokumen] ?? r.jenisDokumen, lebar: 12 },
  { judul: "Supplier", jenis: "teks", nilai: (r) => r.supplierNama, lebar: 28 },
  { judul: "Nomor", jenis: "teks", nilai: (r) => r.nomor, lebar: 20 },
  { judul: "Tanggal nota", jenis: "tanggal", nilai: (r) => r.tanggalNota },
  { judul: "PPN", jenis: "rupiah", nilai: (r) => r.ppn },
  { judul: "Dapat dikreditkan", jenis: "teks", nilai: (r) => YA(r.ppnDapatDikreditkan), lebar: 12 },
  { judul: "Nomor faktur", jenis: "teks", nilai: (r) => r.nomorFaktur, lebar: 22 },
  { judul: "Status PPN masukan", jenis: "teks", nilai: (r) => labelStatusPpn(r.statusPpnMasukan), lebar: 30 },
  { judul: "Beda PKP", jenis: "teks", nilai: (r) => YA(r.bedaPkp), lebar: 10 },
  { judul: "Umur (hari)", jenis: "qty", nilai: (r) => (r.umurHari === null ? null : String(r.umurHari)) },
];

export function LaporanPpn() {
  const { pemilik } = useToko();
  const [tab, setTab] = useState<TabPpn>("daftar");
  const pilihan: { kunci: TabPpn; teks: string }[] = [{ kunci: "daftar", teks: "Daftar PPN masukan" }];
  if (pemilik) pilihan.push({ kunci: "perlu", teks: "Perlu keputusan" });
  return (
    <div>
      <TabLaporan nama="Tampilan PPN masukan" pilihan={pilihan} nilai={tab} ubah={setTab} />
      {tab === "daftar" ? <PpnDaftar key="daftar" /> : null}
      {tab === "perlu" && pemilik ? <PpnPerlu key="perlu" /> : null}
    </div>
  );
}

function PpnDaftar() {
  const { adapter, toko } = useToko();
  const rt = useRentang();
  const [statusPpn, setStatusPpn] = useState("");
  const filter = { dari: rt.dari, sampai: rt.sampai, statusPpn: statusPpn || null };
  return (
    <PanelLaporan<BarisPpnMasukan> berkas="ppn-masukan" judul="Laporan PPN masukan" lembar="PPN masukan" periode={rt.periode} bagianBerkas={rt.bagian} belumSiap={rt.belumSiap} arah="datar"
      kolom={KOLOM_PPN} kosong="Tidak ada dokumen" ambil={(b, l) => adapter.ppnMasukan(toko, filter, b, l)}
      saring={<><Periode dari={rt.dari} sampai={rt.sampai} setDari={rt.setDari} setSampai={rt.setSampai} /><PilihStatusPpn nilai={statusPpn} ubah={setStatusPpn} /></>}
      ringkasan={(r) => ringkasanPpnMasukan(r, (x) => x.ppnFaktur ?? x.ppnDihitung ?? 0n)} />
  );
}

function PpnPerlu() {
  const { adapter, toko } = useToko();
  const hari = tanggalWib(new Date());
  return (
    <PanelLaporan<BarisPerluKeputusan> berkas="perlu-keputusan-ppn" judul="Dokumen PPN masukan yang perlu keputusan" lembar="Perlu keputusan" periode={`Per ${tanggalTampil(hari)}`} bagianBerkas={[hari]}
      arah="datar" kolom={KOLOM_PERLU} kosong="Tidak ada dokumen yang perlu keputusan"
      catatan={(r) => (r.filter((x) => x.jenisDokumen === "pembelian").length >= BATAS_PERLU || r.filter((x) => x.jenisDokumen === "ongkir").length >= BATAS_PERLU
        ? <p className="mt-1 text-sm text-amber-800">Daftar dibatasi 500; selesaikan yang ada dulu.</p> : null)}
      // one answer, not paged (at most 500 purchases and 500 freight bills): the second page is empty
      ambil={async (_b, l) => (l > 0 ? [] : adapter.perluKeputusanPpn(toko))} />
  );
}

// ---------------------------------------------------------------------------------------------- Pengeluaran

type TabKeluar = "kasir" | "semua";
const JENIS_KELUAR_KASIR = ["biaya", "pembelian_tunai", "pengembalian", "komisi_dibayar", "kas_keluar_lain"];
const JENIS_KELUAR_SEMUA = [...JENIS_KELUAR_KASIR, "bayar_supplier", "prive"];

const kolomKeluar = (nilai: boolean): KolomLap<BarisPengeluaran>[] => [
  { judul: "Tanggal", jenis: "tanggal", nilai: (r) => r.tanggal },
  { judul: "Waktu", jenis: "teks", nilai: (r) => waktuTampil(r.waktu), lebar: 18 },
  ...(nilai ? [{ judul: "Tempat", jenis: "teks" as const, nilai: (r: BarisPengeluaran) => labelTempat(r.tempat), lebar: 10 }] : []),
  { judul: "Jenis", jenis: "teks", nilai: (r) => labelJenisKeluar(r.jenis), lebar: 18 },
  { judul: "Jumlah", jenis: "rupiah", nilai: (r) => r.jumlah },
  { judul: "Catatan", jenis: "teks", nilai: (r) => r.catatan, lebar: 36 },
  { judul: "Nomor nota", jenis: "teks", nilai: (r) => r.nomorNota, lebar: 20 },
  { judul: "Kategori", jenis: "teks", nilai: (r) => r.kategoriBiaya, lebar: 18 },
  ...(nilai ? [{ judul: "Supplier", jenis: "teks" as const, nilai: (r: BarisPengeluaran) => r.supplierNama, lebar: 28 }] : []),
  { judul: "Dibuat oleh", jenis: "teks", nilai: (r) => r.dibuatOleh, lebar: 18 },
  { judul: "Retur Toqoo", jenis: "teks", nilai: (r) => YA(r.returToqoo), lebar: 10 },
  { judul: "Utang supplier lama", jenis: "teks", nilai: (r) => YA(r.utangSupplierLama), lebar: 12 },
];

/** Totals per jenis and per kategori; the "utang supplier lama" and "retur Toqoo" rows are totalled apart (8.4), so they are left out of those. */
export function ringkasanPengeluaran(r: BarisPengeluaran[]): RingkasanLap[] {
  const biasa = r.filter((x) => !x.utangSupplierLama && !x.returToqoo);
  const peta = (kunci: (x: BarisPengeluaran) => string) => {
    const m = new Map<string, bigint>();
    for (const x of biasa) m.set(kunci(x), (m.get(kunci(x)) ?? 0n) + x.jumlah);
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  };
  return [
    ...peta((x) => x.jenis).map(([k, v]) => ({ label: `Jenis ${labelJenisKeluar(k)}`, nilai: v })),
    ...peta((x) => x.kategoriBiaya ?? "Tanpa kategori").map(([k, v]) => ({ label: `Kategori ${k}`, nilai: v })),
    { label: "Utang supplier lama (terpisah)", nilai: jumlah(r.filter((x) => x.utangSupplierLama), (x) => x.jumlah) },
    { label: "Retur Toqoo (terpisah)", nilai: jumlah(r.filter((x) => x.returToqoo), (x) => x.jumlah) },
    { label: "Total pengeluaran", nilai: jumlah(r, (x) => x.jumlah) },
  ];
}

export function LaporanPengeluaran() {
  const { pemilik } = useToko();
  const [tab, setTab] = useState<TabKeluar>("kasir");
  const pilihan: { kunci: TabKeluar; teks: string }[] = [{ kunci: "kasir", teks: "Pengeluaran kasir" }];
  if (pemilik) pilihan.push({ kunci: "semua", teks: "Semua pengeluaran" });
  return (
    <div>
      <TabLaporan nama="Tampilan pengeluaran" pilihan={pilihan} nilai={tab} ubah={setTab} />
      {tab === "kasir" ? <KeluarDaftar key="kasir" nilai={false} /> : null}
      {tab === "semua" && pemilik ? <KeluarDaftar key="semua" nilai /> : null}
    </div>
  );
}

function KeluarDaftar({ nilai }: { nilai: boolean }) {
  const { adapter, toko } = useToko();
  const rt = useRentang();
  const [jenis, setJenis] = useState("");
  const [tempat, setTempat] = useState("");
  const filter = { dari: rt.dari, sampai: rt.sampai, jenis: jenis || null, tempat: tempat || null };
  const saring: ReactNode = (
    <>
      <Periode dari={rt.dari} sampai={rt.sampai} setDari={rt.setDari} setSampai={rt.setSampai} />
      <IsianLaporan label="Jenis">
        <select aria-label="Jenis" className={kotak} value={jenis} onChange={(e) => setJenis(e.target.value)}>
          <option value="">Semua</option>
          {(nilai ? JENIS_KELUAR_SEMUA : JENIS_KELUAR_KASIR).map((j) => <option key={j} value={j}>{labelJenisKeluar(j)}</option>)}
        </select>
      </IsianLaporan>
      {nilai ? (
        <IsianLaporan label="Tempat">
          <select aria-label="Tempat" className={kotak} value={tempat} onChange={(e) => setTempat(e.target.value)}>
            <option value="">Semua</option><option value="laci">Laci</option><option value="kas">Kas kantor</option><option value="rekening">Rekening</option>
          </select>
        </IsianLaporan>
      ) : null}
    </>
  );
  return (
    <PanelLaporan<BarisPengeluaran> berkas={nilai ? "pengeluaran-semua" : "pengeluaran"} judul={nilai ? "Laporan semua pengeluaran" : "Laporan pengeluaran"} lembar="Pengeluaran"
      periode={rt.periode} bagianBerkas={rt.bagian} belumSiap={rt.belumSiap} arah="datar" kolom={kolomKeluar(nilai)} saring={saring} kosong="Tidak ada pengeluaran"
      ambil={(b, l) => (nilai ? adapter.laporanPengeluaranNilai(toko, filter, b, l) : adapter.laporanPengeluaran(toko, { dari: filter.dari, sampai: filter.sampai, jenis: filter.jenis }, b, l))}
      ringkasan={ringkasanPengeluaran} />
  );
}

// ---------------------------------------------------------------------------------------------- Opname

type TabOpname = "daftar" | "barang" | "nilai";
const STATUS_OPNAME = ["dibuka", "ditutup", "disetujui", "dibatalkan"];

const KOLOM_OPNAME: KolomLap<BarisOpname>[] = [
  { judul: "Tanggal", jenis: "tanggal", nilai: (r) => r.tanggal },
  { judul: "Judul", jenis: "teks", nilai: (r) => r.judul, lebar: 32 },
  { judul: "Jenis", jenis: "teks", nilai: (r) => labelJenisOpname(r.jenis), lebar: 8 },
  { judul: "Area", jenis: "teks", nilai: (r) => r.area, lebar: 24 },
  { judul: "Status", jenis: "teks", nilai: (r) => labelStatusOpname(r.status), lebar: 12 },
  { judul: "Dimulai oleh", jenis: "teks", nilai: (r) => r.dimulaiOlehNama, lebar: 18 },
  { judul: "Disetujui oleh", jenis: "teks", nilai: (r) => r.disetujuiOlehNama, lebar: 18 },
  { judul: "Tanggal disetujui", jenis: "tanggal", nilai: (r) => r.tanggalDisetujui },
  { judul: "Jumlah barang", jenis: "qty", nilai: (r) => (r.jumlahBarang === null ? null : String(r.jumlahBarang)) },
  { judul: "Jumlah selisih", jenis: "qty", nilai: (r) => (r.jumlahSelisih === null ? null : String(r.jumlahSelisih)) },
  { judul: "Alasan batal", jenis: "teks", nilai: (r) => r.alasanDibatalkan, lebar: 30 },
];

/** rincian_area as one text, "Gudang A: 30 (Sari Kasir); Rak 2: 8 (Budi Senior)" (quantities as the view's text, trimmed by qtyTampil elsewhere). */
const teksArea = (r: BarisOpnameBaris): string =>
  r.rincianArea.map((a) => `${a.area}: ${a.qty.replace(/\.?0+$/, "")}${a.penghitung ? ` (${a.penghitung})` : ""}`).join("; ");

const kolomOpnameBaris = (nilai: boolean): KolomLap<BarisOpnameNilai>[] => [
  { judul: "Tanggal disetujui", jenis: "tanggal", nilai: (r) => r.tanggalDisetujui },
  { judul: "Opname", jenis: "teks", nilai: (r) => r.judul, lebar: 28 },
  { judul: "Kode", jenis: "teks", nilai: (r) => r.kode, lebar: 14 },
  { judul: "Barang", jenis: "teks", nilai: (r) => r.nama, lebar: 32 },
  { judul: "Kategori", jenis: "teks", nilai: (r) => r.kategori, lebar: 16 },
  { judul: "Satuan", jenis: "teks", nilai: (r) => r.satuanDasar, lebar: 10 },
  { judul: "Sumber", jenis: "teks", nilai: (r) => labelSumberOpname(r.sumber), lebar: 18 },
  { judul: "Qty hitung", jenis: "qty", nilai: (r) => r.qtyHitung },
  { judul: "Qty sistem", jenis: "qty", nilai: (r) => r.qtySistem },
  { judul: "Selisih", jenis: "qty", nilai: (r) => r.selisih },
  { judul: "Penghitung", jenis: "teks", nilai: (r) => r.penghitung, lebar: 18 },
  { judul: "Per area", jenis: "teks", nilai: (r) => teksArea(r), lebar: 50 },
  ...(nilai ? [{ judul: "Nilai selisih", jenis: "rupiah" as const, nilai: (r: BarisOpnameNilai) => r.nilaiSelisih }] : []),
];

/** The count's own totals, read from its first row (they repeat on every row of the count: never summed, decision 273).
 *  A label names the count by its title and date; two counts that share both get a number, so no label repeats. */
export function ringkasanOpnameNilai(r: BarisOpnameNilai[]): RingkasanLap[] {
  const lihat = new Set<string>();
  const dipakai = new Map<string, number>();
  const hasil: RingkasanLap[] = [];
  for (const x of r) {
    if (lihat.has(x.stokOpnameId)) continue;
    lihat.add(x.stokOpnameId);
    if (x.nilaiPlus === null || x.nilaiMinus === null || x.nilaiSelisihOpname === null) continue;
    const dasar = `${x.judul} (${tanggalTampil(x.tanggalDisetujui)})`;
    const n = (dipakai.get(dasar) ?? 0) + 1;
    dipakai.set(dasar, n);
    const nama = n > 1 ? `${dasar} #${n}` : dasar;
    hasil.push(
      { label: `${nama}: nilai plus`, nilai: x.nilaiPlus }, { label: `${nama}: nilai minus`, nilai: x.nilaiMinus },
      { label: `${nama}: selisih nilai (plus - minus)`, nilai: x.nilaiSelisihOpname },
    );
  }
  return hasil;
}

/** One approved count for the print foot: "Opname contoh (05-12-2026): Pemilik Contoh, 06-12-2026". */
const barisPersetujuan = (c: BarisOpname): string => `${c.judul} (${tanggalTampil(c.tanggal)}): ${c.disetujuiOlehNama}, ${tanggalTampil(c.tanggalDisetujui)}`;

/** The printed opname report names who approved each count shown and carries the signature line (8.4, decision 271, 9B-25). */
function KakiOpname({ disetujui }: { disetujui: string[] }) {
  return (
    <div>
      {disetujui.length ? (
        <div>
          <p>Disetujui oleh:</p>
          <ul>{disetujui.map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
      ) : null}
      <div className="mt-10 flex justify-between gap-8">
        <div className="w-56 border-t border-black pt-1">Penghitung</div>
        <div className="w-56 border-t border-black pt-1">Disetujui oleh (pemilik), tanggal</div>
      </div>
    </div>
  );
}

export function LaporanOpname() {
  const { pemilik } = useToko();
  const [tab, setTab] = useState<TabOpname>("daftar");
  const pilihan: { kunci: TabOpname; teks: string }[] = [{ kunci: "daftar", teks: "Daftar opname" }, { kunci: "barang", teks: "Barang opname" }];
  if (pemilik) pilihan.push({ kunci: "nilai", teks: "Nilai opname" });
  return (
    <div>
      <TabLaporan nama="Tampilan opname" pilihan={pilihan} nilai={tab} ubah={setTab} />
      {tab === "daftar" ? <OpnameDaftar key="daftar" /> : null}
      {tab === "barang" ? <OpnameBaris key="barang" nilai={false} /> : null}
      {tab === "nilai" && pemilik ? <OpnameBaris key="nilai" nilai /> : null}
    </div>
  );
}

function OpnameDaftar() {
  const { adapter, toko } = useToko();
  const rt = useRentang();
  const [status, setStatus] = useState("");
  const [jenis, setJenis] = useState("");
  const filter = { dari: rt.dari, sampai: rt.sampai, status: status || null, jenis: jenis || null };
  // the approvers of the loaded counts are named at the foot of the print; they come with the rows
  const [disetujui, setDisetujui] = useState<string[]>([]);
  return (
    <PanelLaporan<BarisOpname> berkas="opname" judul="Laporan stok opname" lembar="Opname" periode={rt.periode} bagianBerkas={rt.bagian} belumSiap={rt.belumSiap} arah="datar"
      kolom={KOLOM_OPNAME} kosong="Tidak ada opname" kaki={<KakiOpname disetujui={disetujui} />}
      ambil={async (b, l) => {
        const h = await adapter.laporanOpname(toko, filter, b, l);
        if (l === 0) setDisetujui([]);
        setDisetujui((d) => [...new Set([...d, ...h.filter((x) => x.disetujuiOlehNama).map(barisPersetujuan)])]);
        return h;
      }}
      saring={(
        <>
          <Periode dari={rt.dari} sampai={rt.sampai} setDari={rt.setDari} setSampai={rt.setSampai} />
          <IsianLaporan label="Status opname">
            <select aria-label="Status opname" className={kotak} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Semua</option>{STATUS_OPNAME.map((s) => <option key={s} value={s}>{labelStatusOpname(s)}</option>)}
            </select>
          </IsianLaporan>
          <IsianLaporan label="Jenis opname">
            <select aria-label="Jenis opname" className={kotak} value={jenis} onChange={(e) => setJenis(e.target.value)}>
              <option value="">Semua</option><option value="stok">{labelJenisOpname("stok")}</option><option value="awal">{labelJenisOpname("awal")}</option>
            </select>
          </IsianLaporan>
        </>
      )} />
  );
}

function OpnameBaris({ nilai }: { nilai: boolean }) {
  const { adapter, toko } = useToko();
  const rt = useRentang();
  const [selisih, setSelisih] = useState(false);
  const [kategori, setKategori] = useState("");
  const filter = { dari: rt.dari, sampai: rt.sampai, kategori: kategori.trim() || null, adaSelisih: selisih || undefined };
  // The approver of each count shown comes from LaporanOpname (the item rows carry none): the approved counts up to the
  // end of the period, read once per "Muat", then the ones the loaded rows belong to.
  const [disetujui, setDisetujui] = useState<string[]>([]);
  const lihat = useRef(new Set<string>());
  const disetujuiSemua = useRef<Promise<BarisOpname[]> | null>(null);
  const ambil = async (b: number, l: number) => {
    const h = await (nilai ? adapter.laporanOpnameNilai(toko, filter, b, l) : (adapter.laporanOpnameBaris(toko, filter, b, l) as Promise<BarisOpnameNilai[]>));
    if (l === 0) { lihat.current = new Set(); disetujuiSemua.current = null; setDisetujui([]); }
    for (const x of h) lihat.current.add(x.stokOpnameId);
    disetujuiSemua.current ??= muatSemua((bb, ll) => adapter.laporanOpname(toko, { dari: "2020-01-01", sampai: filter.sampai, status: "disetujui" }, bb, ll)).then((r) => r.baris).catch(() => []);
    const semua = await disetujuiSemua.current;
    setDisetujui(semua.filter((c) => lihat.current.has(c.stokOpnameId) && c.disetujuiOlehNama).map(barisPersetujuan));
    return h;
  };
  const saring: ReactNode = (
    <>
      <Periode dari={rt.dari} sampai={rt.sampai} setDari={rt.setDari} setSampai={rt.setSampai} />
      <IsianLaporan label="Kategori"><input aria-label="Kategori" className={kotak} value={kategori} onChange={(e) => setKategori(e.target.value)} /></IsianLaporan>
      <label className="flex items-center gap-1 text-sm"><input type="checkbox" aria-label="Hanya yang selisih" checked={selisih} onChange={(e) => setSelisih(e.target.checked)} />Hanya yang selisih</label>
    </>
  );
  return (
    <PanelLaporan<BarisOpnameNilai> berkas={nilai ? "nilai-opname" : "opname-barang"} judul={nilai ? "Laporan nilai opname" : "Laporan barang opname"} lembar={nilai ? "Nilai opname" : "Barang opname"}
      periode={rt.periode} bagianBerkas={rt.bagian} belumSiap={rt.belumSiap} arah="datar" kolom={kolomOpnameBaris(nilai)} saring={saring} kosong="Tidak ada barang opname"
      kaki={<KakiOpname disetujui={disetujui} />} ambil={ambil}
      ringkasan={nilai ? ringkasanOpnameNilai : undefined} />
  );
}
