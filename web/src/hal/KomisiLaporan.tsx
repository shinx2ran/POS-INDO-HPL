// The tab "Komisi" of "Proyek & Komisi" (owner only; [rev 3.52], KomisiNota): the notas that name a commission recipient or a project in a
// period, as a detail table ("Rincian") or one row per day / week / month / year, optionally per tukang and/or project or per cashier
// (data/komisi-laporan.ts). "Tukang" is the recipient, else the project's tukang ([rev 3.54] decision 405). Only active notas count in the period
// views and in every total. The filters and the choice of view are applied at "Muat", as in the other reports; the lists of tukang and projects
// to choose from are read when the tab opens (SaldoKomisi, DaftarProyek) and joined by the ones met in the rows.
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BarisKomisiNota } from "../data/jenis-laporan.ts";
import { BATAS_BARIS_LAPORAN, type KolomLap, muatSemua, type RingkasanLap } from "../data/laporan.ts";
import { type BarisPeriodeKomisi, dariBawaan, type KelompokKomisi, kelompokKomisi, labelProyek, ringkasKomisi, type TampilanKomisi } from "../data/komisi-laporan.ts";
import { angkaBesar } from "../data/waktu.ts";
import { IsianLaporan, PanelLaporan } from "../komponen/Laporan.tsx";
import { jumlah, kotak, Periode, useRentang, useToko } from "./Laporan.tsx";

const STATUS_NOTA: Record<string, string> = { aktif: "Aktif", diganti: "Diganti", dibatalkan: "Dibatalkan" };

type Proyek = Map<string, { nama: string; tukangNama: string }>;
type LabelProyek = (id: string, nama: string) => string;

const kolomRincian = (proyek: LabelProyek): KolomLap<BarisKomisiNota>[] => [
  { judul: "Tanggal", jenis: "tanggal", nilai: (r) => r.tanggal },
  { judul: "Nomor nota", jenis: "teks", nilai: (r) => r.nomor, lebar: 20 },
  { judul: "Status", jenis: "teks", nilai: (r) => STATUS_NOTA[r.status] ?? r.status, lebar: 12 },
  { judul: "Pembeli", jenis: "teks", nilai: (r) => r.pembeliNama, lebar: 24 },
  { judul: "Proyek", jenis: "teks", nilai: (r) => (r.proyekId ? proyek(r.proyekId, r.proyekNama ?? "") : ""), lebar: 24 },
  { judul: "Tukang", jenis: "teks", nilai: (r) => r.tukangNama, lebar: 24 },
  { judul: "Total nota", jenis: "rupiah", nilai: (r) => r.total },
  { judul: "Komisi", jenis: "rupiah", nilai: (r) => r.komisiJumlah },
  { judul: "Dibayar di kasir", jenis: "rupiah", nilai: (r) => (r.dibayarNota > 0n ? r.dibayarNota : null) },
  { judul: "Kasir", jenis: "teks", nilai: (r) => r.kasirNama, lebar: 18 },
];

/** The columns of a period view: Periode (sorted by its time key), [Tukang], [Proyek], [Kasir], Jumlah nota, Total nota, Komisi. */
function kolomPeriode(kelompok: KelompokKomisi): KolomLap<BarisPeriodeKomisi>[] {
  const k: KolomLap<BarisPeriodeKomisi>[] = [{ judul: "Periode", jenis: "teks", nilai: (r) => r.periode, urut: (r) => r.kunciPeriode, lebar: 24 }];
  if (kelompok === "tukang" || kelompok === "tukangProyek") k.push({ judul: "Tukang", jenis: "teks", nilai: (r) => r.tukang, lebar: 24 });
  if (kelompok === "proyek" || kelompok === "tukangProyek") k.push({ judul: "Proyek", jenis: "teks", nilai: (r) => r.proyek, lebar: 24 });
  if (kelompok === "kasir") k.push({ judul: "Kasir", jenis: "teks", nilai: (r) => r.kasir ?? "", lebar: 18 });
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
  { nilai: "kasir", teks: "Per kasir" },
];

type Opsi = Map<string, string>;

export function TabKomisi() {
  const { adapter, toko } = useToko();
  const [tampilan, setTampilan] = useState<TampilanKomisi>("rincian");
  const rt = useRentang((hari) => dariBawaan(tampilan, hari));
  const [tukang, setTukang] = useState("");
  const [proyek, setProyek] = useState("");
  const [status, setStatus] = useState("aktif");
  const [kelompokPilih, setKelompokPilih] = useState<KelompokKomisi>("tanpa");
  const [opsiTukang, setOpsiTukang] = useState<Opsi>(new Map());
  const [daftarProyek, setDaftarProyek] = useState<Proyek>(new Map());
  // the projects as last known, also for an `ambil` that runs before the state above has been rendered
  const proyekKini = useRef<Proyek>(new Map());
  const rincian = tampilan === "rincian";
  const kelompok: KelompokKomisi = rincian ? "tanpa" : kelompokPilih;
  const filter = { dari: rt.dari, sampai: rt.sampai, penerima: tukang || null, proyek: proyek || null, status: status || null };

  const labelPerProyek = useMemo(() => labelProyek(daftarProyek), [daftarProyek]);
  const labelDari = (peta: Opsi): LabelProyek => (id, nama) => peta.get(id) ?? nama;

  /** Add projects to the known ones; `utama` (the project list itself) overrides what a row said. */
  const tambahProyek = useCallback((baru: [string, { nama: string; tukangNama: string }][], utama = false) => {
    proyekKini.current = utama ? new Map([...proyekKini.current, ...baru]) : new Map([...baru, ...proyekKini.current]);
    setDaftarProyek(proyekKini.current);
  }, []);

  // the choices of the two filters, as soon as the tab opens
  const siap = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    let batal = false;
    siap.current = Promise.all([
      muatSemua((b, l) => adapter.saldoKomisi(toko, null, b, l)),
      muatSemua((b, l) => adapter.daftarProyek(toko, "", b, l, { aktif: null })),
    ]).then(([saldo, daftar]) => {
      if (batal) return;
      setOpsiTukang((o) => new Map([...o, ...saldo.baris.map((r) => [r.penerimaId, r.nama] as [string, string]),
        ...daftar.baris.map((p) => [p.tukangId, p.tukangNama] as [string, string])]));
      tambahProyek(daftar.baris.map((p) => [p.proyekId, { nama: p.nama, tukangNama: p.tukangNama }]), true);
    }).catch(() => { /* the choices are then the ones met in the rows; "Muat" shows what is wrong */ });
    return () => { batal = true; };
  }, [adapter, toko, tambahProyek]);

  const catat = useCallback((rows: BarisKomisiNota[]) => {
    const t: [string, string][] = rows.flatMap((r) => (r.tukangId ? [[r.tukangId, r.tukangNama] as [string, string]] : []));
    if (t.length) setOpsiTukang((o) => new Map([...o, ...t]));
    const p = rows.flatMap((r) => (r.proyekId ? [[r.proyekId, { nama: r.proyekNama ?? "", tukangNama: r.tukangNama }] as [string, { nama: string; tukangNama: string }]] : []));
    if (p.length) tambahProyek(p);
  }, [tambahProyek]);
  const ambilMentah = async (b: number, l: number): Promise<BarisKomisiNota[]> => {
    if (l === 0) await siap.current;
    const hal = await adapter.komisiNota(toko, filter, b, l);
    catat(hal);
    return hal;
  };
  // a period view reads every page of the notas at the first call and serves the grouped rows in pages after that
  let kelompokan: BarisPeriodeKomisi[] = [];   // of this `ambilPeriode` only: the shell keeps the function of the "Muat" it belongs to
  const ambilPeriode = async (b: number, l: number): Promise<BarisPeriodeKomisi[]> => {
    if (l === 0) {
      const h = await muatSemua(ambilMentah);
      // more than the cap: hand the shell more rows than it accepts, so that it shows its "narrow the dates" message
      if (h.terlalu) return Array.from({ length: BATAS_BARIS_LAPORAN + 1 }, () => ({ kunciPeriode: "", periode: "", tukang: null, proyek: null, jumlahNota: 0, total: 0n, komisi: 0n }));
      kelompokan = kelompokKomisi(h.baris, tampilan, kelompok, { rentang: filter, proyek: labelDari(labelProyek(proyekKini.current)) });
    }
    return kelompokan.slice(l, l + b);
  };

  // the filters in use, in words: in the print heading, the file name and the Excel sheet (the default status "Aktif" is the normal view)
  const dipakai: [string, string][] = [
    ...(tukang ? [["Tukang", opsiTukang.get(tukang) ?? ""] as [string, string]] : []),
    ...(proyek ? [["Proyek", labelPerProyek.get(proyek) ?? ""] as [string, string]] : []),
    ...(status !== "aktif" ? [["Status", STATUS_NOTA[status] ?? "Semua"] as [string, string]] : []),
  ];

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
      {pilihanSaring(proyek, setProyek, "Proyek", labelPerProyek)}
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
      <span className="pb-1 text-sm text-slate-600">Menurut tanggal nota</span>
    </div>
  );
  const umum = {
    berkas: "komisi", lembar: "Komisi", belumSiap: rt.belumSiap, saring, kosong: "Tidak ada nota", bisaUrut: true,
    periode: [rt.periode, ...dipakai.map(([l, n]) => `${l}: ${n}`)].join(" · "),
    bagianBerkas: [...rt.bagian, ...dipakai.map(([l, n]) => `${l} ${n}`.replace(/\s+/g, "-").slice(0, 40))],
    keterangan: dipakai.map(([l, n]) => `Saringan ${l}: ${n}`),
  };
  return (
    <div>
      {pilihTampilan}
      {/* a change of view or grouping remounts the shell: the rows and the sort of the other view are not carried over */}
      {rincian ? (
        <PanelLaporan<BarisKomisiNota> key="rincian" {...umum} judul="Laporan komisi" arah="datar" kolom={kolomRincian(labelDari(labelPerProyek))} ambil={ambilMentah}
          ringkasan={(r) => { const x = ringkasKomisi(r); return RINGKAS_KOSONG(x.jumlahNota, x.total, x.komisi); }}
          catatanBawah={(baris) => (
            <p className="mt-1 text-xs text-slate-600">
              Dibayar di kasir: pembayaran yang mencatat nomor nota ini. Pembayaran dari Saldo tidak menyebut nota, jadi kolom kosong belum tentu belum dibayar.
              {baris.every((r) => r.status === "aktif") ? null : " Nota yang dikoreksi dan penggantinya menampilkan pembayaran yang sama, jadi kolom ini jangan dijumlahkan."}
            </p>
          )} />
      ) : (
        <PanelLaporan<BarisPeriodeKomisi> key={`${tampilan}|${kelompok}`} {...umum} judul={`Laporan komisi ${TAMPILAN.find((t) => t.nilai === tampilan)!.teks.toLowerCase()}`} arah="tegak"
          kolom={kolomPeriode(kelompok)} ambil={ambilPeriode}
          ringkasan={(r) => RINGKAS_KOSONG(r.reduce((a, x) => a + BigInt(x.jumlahNota), 0n), jumlah(r, (x) => x.total), jumlah(r, (x) => x.komisi))} />
      )}
    </div>
  );
}
