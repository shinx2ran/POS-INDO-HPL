// The tab "Komisi" of "Proyek & Komisi" (owner only; [rev 3.52], KomisiNota): the notas that name a commission recipient or a project in a
// period, as a detail table ("Rincian") or one row per day / week / month / year, optionally per tukang and/or project (data/komisi-laporan.ts).
// Only active notas count in the period views and in every total. The filters and the choice of view are applied at "Muat", as in the other
// reports; the lists of tukang and projects to choose from are the ones met in the rows loaded so far.
import { type ReactNode, useCallback, useRef, useState } from "react";
import type { BarisKomisiNota } from "../data/jenis-laporan.ts";
import { BATAS_BARIS_LAPORAN, type KolomLap, muatSemua, type RingkasanLap } from "../data/laporan.ts";
import { type BarisPeriodeKomisi, type KelompokKomisi, kelompokKomisi, ringkasKomisi, type TampilanKomisi } from "../data/komisi-laporan.ts";
import { angkaBesar } from "../data/waktu.ts";
import { IsianLaporan, PanelLaporan } from "../komponen/Laporan.tsx";
import { jumlah, kotak, Periode, useRentang, useToko } from "./Laporan.tsx";

const STATUS_NOTA: Record<string, string> = { aktif: "Aktif", diganti: "Diganti", dibatalkan: "Dibatalkan" };

const KOLOM_RINCIAN: KolomLap<BarisKomisiNota>[] = [
  { judul: "Tanggal", jenis: "tanggal", nilai: (r) => r.tanggal },
  { judul: "Nomor nota", jenis: "teks", nilai: (r) => r.nomor, lebar: 20 },
  { judul: "Status", jenis: "teks", nilai: (r) => STATUS_NOTA[r.status] ?? r.status, lebar: 12 },
  { judul: "Pembeli", jenis: "teks", nilai: (r) => r.pembeliNama, lebar: 24 },
  { judul: "Proyek", jenis: "teks", nilai: (r) => r.proyekNama ?? "", lebar: 24 },
  { judul: "Tukang", jenis: "teks", nilai: (r) => r.penerimaNama ?? "", lebar: 24 },
  { judul: "Total nota", jenis: "rupiah", nilai: (r) => r.total },
  { judul: "Komisi", jenis: "rupiah", nilai: (r) => r.komisiJumlah },
  { judul: "Kasir", jenis: "teks", nilai: (r) => r.kasirNama, lebar: 18 },
];

/** The columns of a period view: Periode (sorted by its time key), [Tukang], [Proyek], Jumlah nota, Total nota, Komisi. */
function kolomPeriode(kelompok: KelompokKomisi): KolomLap<BarisPeriodeKomisi>[] {
  const k: KolomLap<BarisPeriodeKomisi>[] = [{ judul: "Periode", jenis: "teks", nilai: (r) => r.periode, urut: (r) => r.kunciPeriode, lebar: 24 }];
  if (kelompok === "tukang" || kelompok === "tukangProyek") k.push({ judul: "Tukang", jenis: "teks", nilai: (r) => r.tukang, lebar: 24 });
  if (kelompok === "proyek" || kelompok === "tukangProyek") k.push({ judul: "Proyek", jenis: "teks", nilai: (r) => r.proyek, lebar: 24 });
  k.push(
    { judul: "Jumlah nota", jenis: "rupiah", nilai: (r) => BigInt(r.jumlahNota), tampil: (r) => angkaBesar(BigInt(r.jumlahNota)) },
    { judul: "Total nota", jenis: "rupiah", nilai: (r) => r.total },
    { judul: "Komisi", jenis: "rupiah", nilai: (r) => r.komisi },
  );
  return k;
}

const RINGKAS_KOSONG = (jmlNota: bigint, total: bigint, komisi: bigint): RingkasanLap[] => [
  { label: "Jumlah nota", nilai: jmlNota, hitungan: true }, { label: "Total nota", nilai: total }, { label: "Total komisi", nilai: komisi },
];

const TAMPILAN: { nilai: TampilanKomisi; teks: string }[] = [
  { nilai: "rincian", teks: "Rincian" }, { nilai: "hari", teks: "Per hari" }, { nilai: "minggu", teks: "Per minggu" }, { nilai: "bulan", teks: "Per bulan" }, { nilai: "tahun", teks: "Per tahun" },
];
const KELOMPOK: { nilai: KelompokKomisi; teks: string }[] = [
  { nilai: "tanpa", teks: "Tanpa" }, { nilai: "tukang", teks: "Per tukang" }, { nilai: "proyek", teks: "Per proyek" }, { nilai: "tukangProyek", teks: "Per tukang dan proyek" },
];

type Opsi = Map<string, string>;

export function TabKomisi() {
  const { adapter, toko } = useToko();
  const rt = useRentang();
  const [tukang, setTukang] = useState("");
  const [proyek, setProyek] = useState("");
  const [status, setStatus] = useState("aktif");
  const [tampilan, setTampilan] = useState<TampilanKomisi>("rincian");
  const [kelompokPilih, setKelompokPilih] = useState<KelompokKomisi>("tanpa");
  // the tukang and projects met in the rows loaded so far (the choices of the two filters)
  const [opsiTukang, setOpsiTukang] = useState<Opsi>(new Map());
  const [opsiProyek, setOpsiProyek] = useState<Opsi>(new Map());
  const rincian = tampilan === "rincian";
  const kelompok: KelompokKomisi = rincian ? "tanpa" : kelompokPilih;
  const filter = { dari: rt.dari, sampai: rt.sampai, penerima: tukang || null, proyek: proyek || null, status: status || null };

  const catat = useCallback((rows: BarisKomisiNota[]) => {
    const t: [string, string][] = rows.flatMap((r) => (r.penerimaId ? [[r.penerimaId, r.penerimaNama ?? ""] as [string, string]] : []));
    const p: [string, string][] = rows.flatMap((r) => (r.proyekId ? [[r.proyekId, r.proyekNama ?? ""] as [string, string]] : []));
    if (t.length) setOpsiTukang((o) => new Map([...o, ...t]));
    if (p.length) setOpsiProyek((o) => new Map([...o, ...p]));
  }, []);
  const ambilMentah = async (b: number, l: number): Promise<BarisKomisiNota[]> => {
    const hal = await adapter.komisiNota(toko, filter, b, l);
    catat(hal);
    return hal;
  };
  // a period view reads every page of the notas at the first call and serves the grouped rows in pages after that
  const kelompokan = useRef<BarisPeriodeKomisi[]>([]);
  const ambilPeriode = async (b: number, l: number): Promise<BarisPeriodeKomisi[]> => {
    if (l === 0) {
      const h = await muatSemua(ambilMentah);
      // more than the cap: hand the shell more rows than it accepts, so that it shows its "narrow the dates" message
      if (h.terlalu) return Array.from({ length: BATAS_BARIS_LAPORAN + 1 }, () => ({ kunciPeriode: "", periode: "", tukang: null, proyek: null, jumlahNota: 0, total: 0n, komisi: 0n }));
      kelompokan.current = kelompokKomisi(h.baris, tampilan, kelompok);
    }
    return kelompokan.current.slice(l, l + b);
  };

  const pilihanSaring = (nilai: string, ubah: (s: string) => void, label: string, opsi: Opsi): ReactNode => (
    <IsianLaporan label={label}>
      <select aria-label={label} className={kotak} value={nilai} onChange={(e) => ubah(e.target.value)}>
        <option value="">Semua</option>
        {[...opsi].sort((a, b) => a[1].localeCompare(b[1], "id")).map(([id, nama]) => <option key={id} value={id}>{nama}</option>)}
      </select>
    </IsianLaporan>
  );
  const saring: ReactNode = (
    <>
      <Periode dari={rt.dari} sampai={rt.sampai} setDari={rt.setDari} setSampai={rt.setSampai} />
      {pilihanSaring(tukang, setTukang, "Tukang", opsiTukang)}
      {pilihanSaring(proyek, setProyek, "Proyek", opsiProyek)}
      <IsianLaporan label="Status">
        <select aria-label="Status" className={kotak} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Semua</option><option value="aktif">Aktif</option><option value="diganti">Diganti</option><option value="dibatalkan">Dibatalkan</option>
        </select>
      </IsianLaporan>
    </>
  );
  const pilihTampilan: ReactNode = (
    <div className="jangan-cetak mb-2 flex flex-wrap items-end gap-2">
      <IsianLaporan label="Tampilan">
        <select aria-label="Tampilan" className={kotak} value={tampilan} onChange={(e) => setTampilan(e.target.value as TampilanKomisi)}>
          {TAMPILAN.map((t) => <option key={t.nilai} value={t.nilai}>{t.teks}</option>)}
        </select>
      </IsianLaporan>
      <IsianLaporan label="Kelompok">
        <select aria-label="Kelompok" className={kotak} value={kelompok} disabled={rincian} onChange={(e) => setKelompokPilih(e.target.value as KelompokKomisi)}>
          {KELOMPOK.map((t) => <option key={t.nilai} value={t.nilai}>{t.teks}</option>)}
        </select>
      </IsianLaporan>
    </div>
  );
  const umum = { berkas: "komisi", lembar: "Komisi", periode: rt.periode, bagianBerkas: rt.bagian, belumSiap: rt.belumSiap, saring, kosong: "Tidak ada nota", bisaUrut: true };
  return (
    <div>
      {pilihTampilan}
      {/* a change of view or grouping remounts the shell: the rows and the sort of the other view are not carried over */}
      {rincian ? (
        <PanelLaporan<BarisKomisiNota> key="rincian" {...umum} judul="Laporan komisi" arah="datar" kolom={KOLOM_RINCIAN} ambil={ambilMentah}
          ringkasan={(r) => { const x = ringkasKomisi(r); return RINGKAS_KOSONG(x.jumlahNota, x.total, x.komisi); }} />
      ) : (
        <PanelLaporan<BarisPeriodeKomisi> key={`${tampilan}|${kelompok}`} {...umum} judul={`Laporan komisi ${TAMPILAN.find((t) => t.nilai === tampilan)!.teks.toLowerCase()}`} arah="tegak"
          kolom={kolomPeriode(kelompok)} ambil={ambilPeriode}
          ringkasan={(r) => RINGKAS_KOSONG(r.reduce((a, x) => a + BigInt(x.jumlahNota), 0n), jumlah(r, (x) => x.total), jumlah(r, (x) => x.komisi))} />
      )}
    </div>
  );
}
