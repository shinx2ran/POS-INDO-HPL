// The tab "Pembayaran" of "Proyek & Komisi" (owner only; [rev 3.53], decisions 389-392; BayarKomisi): the commission payments of a period with the
// PPh 21 withheld, as the owner's withholding record, as a detail table ("Rincian") or one row per day / week / month / year (optionally per
// tukang or per cashier), and the cancellation of a paid one ("Batalkan", batalkan_bayar_komisi). A cancelled payment is only listed (status "Dibatalkan" with its
// reason): it is in no total and no period row. The filters and the choice of view are applied at "Muat", as in the commission report. The tab
// "Saldo" is in KomisiSaldo.tsx.
import type { Jawaban } from "@pos/kontrak";
import { type ReactNode, useCallback, useRef, useState } from "react";
import { type BarisPeriodeBayar, dppBayar, type KelompokBayar, kelompokBayar, ringkasBayar } from "../data/bayar-komisi-laporan.ts";
import { dariBawaan, type TampilanKomisi } from "../data/komisi-laporan.ts";
import type { BarisBayarKomisi } from "../data/jenis-laporan.ts";
import { BATAS_BARIS_LAPORAN, type KolomLap, muatSemua, type RingkasanLap } from "../data/laporan.ts";
import { persenDariBp } from "../data/pengaturan.ts";
import { angkaBesar, rupiah, tanggalTampil, tanggalWib } from "../data/waktu.ts";
import { Bingkai } from "../komponen/ProyekKomisi.tsx";
import { IsianLaporan, PanelLaporan } from "../komponen/Laporan.tsx";
import { type HasilTulis, type PenulisNiat, useNiat } from "../komponen/niat.ts";
import { PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { jumlah, kotak, Periode, useRentang, useToko } from "./Laporan.tsx";
import type { DataBatalkanBayarKomisi } from "@pos/kontrak";

export { TabSaldoKomisi } from "./KomisiSaldo.tsx";

/** The place of a payment as the screens say it. */
export const TEMPAT_KOMISI: Record<string, string> = { laci: "Laci", kas: "Kas", rekening: "Rekening" };
const STATUS_BAYAR: Record<string, string> = { dibayar: "Dibayar", dibatalkan: "Dibatalkan" };

const ORANG_BADAN: Record<string, string> = { orang_pribadi: "Orang pribadi", badan: "Badan usaha" };
const STATUS_AKHIR_NOTA: Record<string, string> = { diganti: "diganti", dibatalkan: "dibatalkan" };

/** The nota a payment names, marked when that nota has ended since. */
const teksNota = (r: BarisBayarKomisi): string =>
  (r.notaNomor ? `${r.notaNomor}${r.notaStatus && STATUS_AKHIR_NOTA[r.notaStatus] ? ` (nota ${STATUS_AKHIR_NOTA[r.notaStatus]})` : ""}` : "");
const batal = (r: BarisBayarKomisi): boolean => r.status === "dibatalkan";

const KOLOM_RINCIAN: KolomLap<BarisBayarKomisi>[] = [
  { judul: "Tanggal", jenis: "tanggal", nilai: (r) => r.tanggal },
  { judul: "Tukang", jenis: "teks", nilai: (r) => r.penerimaNama, lebar: 24 },
  { judul: "Orang/Badan", jenis: "teks", nilai: (r) => ORANG_BADAN[r.orangBadan] ?? r.orangBadan, lebar: 14 },
  { judul: "Jenis identitas", jenis: "teks", nilai: (r) => r.jenisIdentitas?.toUpperCase() ?? "", lebar: 10 },
  { judul: "NIK/NPWP", jenis: "teks", nilai: (r) => r.nomorIdentitas ?? "", lebar: 20 },
  { judul: "Kode objek", jenis: "teks", nilai: (r) => r.kodeObjek ?? "", lebar: 14 },
  { judul: "Komisi bruto", jenis: "rupiah", nilai: (r) => r.bruto },
  { judul: "Dasar (%)", jenis: "teks", nilai: (r) => String(r.dasarPersen), urut: (r) => r.dasarPersen, lebar: 10 },
  { judul: "Tarif (%)", jenis: "teks", nilai: (r) => persenDariBp(r.tarifBp), urut: (r) => r.tarifBp, lebar: 10 },
  { judul: "DPP", jenis: "rupiah", nilai: dppBayar },
  { judul: "PPh 21", jenis: "rupiah", nilai: (r) => r.pph21 },
  { judul: "Diterima", jenis: "rupiah", nilai: (r) => r.neto },
  { judul: "Tempat", jenis: "teks", nilai: (r) => TEMPAT_KOMISI[r.tempat] ?? r.tempat, lebar: 12 },
  { judul: "Nota", jenis: "teks", nilai: teksNota, lebar: 30 },
  { judul: "Dibayar oleh", jenis: "teks", nilai: (r) => r.dibuatOlehNama ?? "", lebar: 18 },
  { judul: "Status", jenis: "teks", nilai: (r) => STATUS_BAYAR[r.status] ?? r.status, lebar: 12 },
  { judul: "Tanggal batal", jenis: "tanggal", nilai: (r) => (batal(r) && r.dibatalkanPada ? tanggalWib(new Date(r.dibatalkanPada)) : null) },
  { judul: "Dibatalkan oleh", jenis: "teks", nilai: (r) => (batal(r) ? (r.dibatalkanOlehNama ?? "") : ""), lebar: 18 },
  { judul: "Alasan batal", jenis: "teks", nilai: (r) => (batal(r) ? (r.alasanBatal ?? "") : ""), lebar: 30 },
];

/**
 * The columns of a period view: Periode (sorted by its time key), [Tukang with its identity] or [Dibayar oleh], Jumlah pembayaran, Komisi bruto,
 * PPh 21, Diterima.
 */
function kolomPeriode(kelompok: KelompokBayar): KolomLap<BarisPeriodeBayar>[] {
  const k: KolomLap<BarisPeriodeBayar>[] = [{ judul: "Periode", jenis: "teks", nilai: (r) => r.periode, urut: (r) => r.kunciPeriode, lebar: 24 }];
  if (kelompok === "tukang") {
    k.push(
      { judul: "Tukang", jenis: "teks", nilai: (r) => r.tukang ?? "", lebar: 24 },
      { judul: "Orang/Badan", jenis: "teks", nilai: (r) => ORANG_BADAN[r.orangBadan ?? ""] ?? r.orangBadan ?? "", lebar: 14 },
      { judul: "Jenis identitas", jenis: "teks", nilai: (r) => r.jenisIdentitas?.toUpperCase() ?? "", lebar: 10 },
      { judul: "NIK/NPWP", jenis: "teks", nilai: (r) => r.nomorIdentitas ?? "", lebar: 20 },
      { judul: "Kode objek", jenis: "teks", nilai: (r) => r.kodeObjek ?? "", lebar: 14 },
    );
  }
  if (kelompok === "kasir") k.push({ judul: "Dibayar oleh", jenis: "teks", nilai: (r) => r.kasir ?? "", lebar: 18 });
  k.push(
    { judul: "Jumlah pembayaran", jenis: "rupiah", nilai: (r) => BigInt(r.jumlahBayar), tampil: (r) => angkaBesar(BigInt(r.jumlahBayar)) },
    { judul: "Komisi bruto", jenis: "rupiah", nilai: (r) => r.bruto },
    { judul: "PPh 21", jenis: "rupiah", nilai: (r) => r.pph21 },
    { judul: "Diterima", jenis: "rupiah", nilai: (r) => r.neto },
  );
  return k;
}

const RINGKAS = (bruto: bigint, pph21: bigint, neto: bigint): RingkasanLap[] => [
  { label: "Total komisi bruto", nilai: bruto }, { label: "Total PPh 21 dipotong", nilai: pph21 }, { label: "Total diterima tukang", nilai: neto },
];

const TAMPILAN: { nilai: TampilanKomisi; teks: string }[] = [
  { nilai: "rincian", teks: "Rincian" }, { nilai: "hari", teks: "Per hari" }, { nilai: "minggu", teks: "Per minggu" }, { nilai: "bulan", teks: "Per bulan" }, { nilai: "tahun", teks: "Per tahun" },
];
const KELOMPOK: { nilai: KelompokBayar; teks: string }[] = [{ nilai: "tanpa", teks: "Tanpa" }, { nilai: "tukang", teks: "Per tukang" }, { nilai: "kasir", teks: "Per kasir" }];

type Opsi = Map<string, string>;

export function TabPembayaranKomisi() {
  const { adapter, toko } = useToko();
  const [tampilan, setTampilan] = useState<TampilanKomisi>("rincian");
  const rt = useRentang((hari) => dariBawaan(tampilan, hari));
  const [tukang, setTukang] = useState("");
  const [status, setStatus] = useState("dibayar");
  const [kelompokPilih, setKelompokPilih] = useState<KelompokBayar>("tanpa");
  // the tukang met in the rows loaded so far (the choices of the filter)
  const [opsiTukang, setOpsiTukang] = useState<Opsi>(new Map());
  // the payment being cancelled, the answer of the last cancellation, and the count that reads the list again
  const [batal, setBatal] = useState<BarisBayarKomisi | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [versi, setVersi] = useState(0);
  const niat = useNiat(toko);
  const rincian = tampilan === "rincian";
  const kelompok: KelompokBayar = rincian ? "tanpa" : kelompokPilih;
  const filter = { dari: rt.dari, sampai: rt.sampai, penerima: tukang || null, status: status || null };
  // what was asked at "Muat": a read repeated after a cancellation uses it, not the boxes as they may have been changed since
  const terapan = useRef(filter);
  const ulang = useRef(false);

  const catat = useCallback((rows: BarisBayarKomisi[]) => {
    const t: [string, string][] = rows.map((r) => [r.penerimaId, r.penerimaNama]);
    if (t.length) setOpsiTukang((o) => new Map([...o, ...t]));
  }, []);
  const ambilMentah = async (b: number, l: number): Promise<BarisBayarKomisi[]> => {
    if (l === 0) {
      if (ulang.current) ulang.current = false;
      else terapan.current = filter;
    }
    const hal = await adapter.bayarKomisi(toko, terapan.current, b, l);
    catat(hal);
    return hal;
  };
  // a period view reads every page of the payments at the first call and serves the grouped rows in pages after that
  const kelompokan = useRef<BarisPeriodeBayar[]>([]);
  const ambilPeriode = async (b: number, l: number): Promise<BarisPeriodeBayar[]> => {
    if (l === 0) {
      const h = await muatSemua(ambilMentah);
      // more than the cap: hand the shell more rows than it accepts, so that it shows its "narrow the dates" message
      if (h.terlalu) return Array.from({ length: BATAS_BARIS_LAPORAN + 1 }, () => ({ kunciPeriode: "", periode: "", tukang: null, jumlahBayar: 0, bruto: 0n, pph21: 0n, neto: 0n }));
      kelompokan.current = kelompokBayar(h.baris, tampilan, kelompok, terapan.current);
    }
    return kelompokan.current.slice(l, l + b);
  };

  const saring: ReactNode = (
    <>
      <Periode dari={rt.dari} sampai={rt.sampai} setDari={rt.setDari} setSampai={rt.setSampai} />
      <IsianLaporan label="Tukang">
        <select aria-label="Tukang" className={kotak} value={tukang} onChange={(e) => setTukang(e.target.value)}>
          <option value="">Semua</option>
          {[...opsiTukang].sort((a, b) => a[1].localeCompare(b[1], "id")).map(([id, nama]) => <option key={id} value={id}>{nama}</option>)}
        </select>
      </IsianLaporan>
      <IsianLaporan label="Status">
        <select aria-label="Status" className={kotak} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Semua</option><option value="dibayar">Dibayar</option><option value="dibatalkan">Dibatalkan</option>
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
        <select aria-label="Kelompok" className={kotak} value={kelompok} disabled={rincian} onChange={(e) => setKelompokPilih(e.target.value as KelompokBayar)}>
          {KELOMPOK.map((t) => <option key={t.nilai} value={t.nilai}>{t.teks}</option>)}
        </select>
      </IsianLaporan>
      <span className="pb-1 text-sm text-slate-600">Menurut tanggal bayar</span>
    </div>
  );
  // the filters in use, in words: in the print heading, the file name and the Excel sheet (the default status "Dibayar" is the normal view)
  const dipakai: [string, string][] = [
    ...(tukang ? [["Tukang", opsiTukang.get(tukang) ?? ""] as [string, string]] : []),
    ...(status !== "dibayar" ? [["Status", STATUS_BAYAR[status] ?? "Semua"] as [string, string]] : []),
  ];
  const umum = {
    berkas: "pembayaran-komisi", lembar: "Pembayaran komisi", belumSiap: rt.belumSiap, saring, kosong: "Tidak ada pembayaran", bisaUrut: true,
    periode: [rt.periode, ...dipakai.map(([l, n]) => `${l}: ${n}`)].join(" · "),
    bagianBerkas: [...rt.bagian, ...dipakai.map(([l, n]) => `${l} ${n}`.replace(/\s+/g, "-").slice(0, 40))],
    keterangan: dipakai.map(([l, n]) => `Saringan ${l}: ${n}`), versiMuat: versi, muatUlangTetap: true,
  };
  return (
    <div>
      {pilihTampilan}
      {info ? <div className="mb-2"><PesanInfo warna="hijau">{info}</PesanInfo></div> : null}
      {/* a change of view or grouping remounts the shell: the rows and the sort of the other view are not carried over */}
      {rincian ? (
        <PanelLaporan<BarisBayarKomisi> key="rincian" {...umum} judul="Laporan pembayaran komisi" arah="datar" kolom={KOLOM_RINCIAN} ambil={ambilMentah}
          ringkasan={(r) => { const x = ringkasBayar(r); return RINGKAS(x.bruto, x.pph21, x.neto); }}
          aksiBaris={(r) => (r.status === "dibayar" ? <Tombol varian="kedua" className="px-2 py-0.5" onClick={() => { setInfo(null); setBatal(r); }}>Batalkan</Tombol> : null)} />
      ) : (
        <PanelLaporan<BarisPeriodeBayar> key={`${tampilan}|${kelompok}`} {...umum} judul={`Laporan pembayaran komisi ${TAMPILAN.find((t) => t.nilai === tampilan)!.teks.toLowerCase()}`} arah="tegak"
          kolom={kolomPeriode(kelompok)} ambil={ambilPeriode}
          ringkasan={(r) => RINGKAS(jumlah(r, (x) => x.bruto), jumlah(r, (x) => x.pph21), jumlah(r, (x) => x.neto))} />
      )}
      {batal ? (
        <DialogBatalBayar baris={batal} niat={niat} tutup={() => setBatal(null)}
          muatUlang={() => { ulang.current = true; setVersi((v) => v + 1); }}
          selesai={(teks) => { setBatal(null); setInfo(teks); }} />
      ) : null}
    </div>
  );
}

/**
 * "Batalkan pembayaran komisi?": the payment's figures, the required reason and where the money returns to. The request key is kept by the tab's
 * `niat` until the database answers ok (an answer that is lost is a resend of the same request, never a second cancellation).
 */
function DialogBatalBayar({ baris, niat, tutup, muatUlang, selesai }: {
  baris: BarisBayarKomisi; niat: PenulisNiat; tutup: () => void; muatUlang: () => void; selesai: (teks: string) => void;
}) {
  const nama = `batal:${baris.bayarKomisiId}`;
  const beku = niat.tidakPasti(nama);
  const [alasan, setAlasan] = useState(() => (beku ? String(niat.tertahan(nama)?.muatan.alasan ?? "") : ""));
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const tempat = TEMPAT_KOMISI[baris.tempat] ?? baris.tempat;

  const urus = (h: HasilTulis<DataBatalkanBayarKomisi>) => {
    if (h.jenis === "ok") {
      niat.selesai(nama);
      muatUlang();
      selesai(`Pembayaran komisi ${baris.penerimaNama} ${rupiah(Number(baris.bruto))} dibatalkan. Uang kembali ke ${tempat}.`);
    } else if (h.jenis === "tolak") {
      const j = h.jawaban;
      if (j.kode === "BAYAR_KOMISI_SUDAH_BATAL") { niat.selesai(nama); muatUlang(); }   // someone else did it: the list shows it as cancelled
      setTolak(j);
    } else if (h.jenis === "periksa") {
      setPesan("Belum pasti apakah pembatalan sudah tercatat (tidak ada koneksi). Tekan Batalkan pembayaran lagi: permintaan yang sama dikirim ulang, jadi tidak dibatalkan dua kali.");
    } else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
  };
  const kirim = async () => {
    setTolak(null);
    setPesan(null);
    urus(await niat.tulis<DataBatalkanBayarKomisi>(nama, "batalkan_bayar_komisi", { versi: 1, bayar_komisi_id: baris.bayarKomisiId, alasan: alasan.trim() },
      `Batal pembayaran komisi ${baris.penerimaNama}`));
  };

  return (
    <Bingkai judul="Batalkan pembayaran komisi?" tutup={tutup}>
      <div className="flex flex-col gap-2 text-sm">
        <dl className="flex flex-col gap-0.5" aria-label="Pembayaran yang dibatalkan">
          {([
            ["Tukang", baris.penerimaNama], ["Tanggal", tanggalTampil(baris.tanggal)], ["Komisi bruto", rupiah(Number(baris.bruto))],
            ["PPh 21", rupiah(Number(baris.pph21))], ["Diterima", rupiah(Number(baris.neto))], ["Tempat", tempat],
          ] as const).map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className="text-slate-600">{k}</dt><dd className="font-semibold">{v}</dd></div>)}
        </dl>
        <label className="flex flex-col gap-1">Alasan
          <input aria-label="Alasan" className="rounded border border-slate-300 px-2 py-1" maxLength={200} value={alasan} disabled={beku} autoFocus
            onChange={(e) => setAlasan(e.target.value)} />
        </label>
        <p>Uang kembali ke {tempat}.</p>
        {pesan ? <div className="text-amber-900" role="status">{pesan}</div> : null}
        <PesanTolak jawaban={tolak} />
        <div className="flex justify-end gap-2">
          <Tombol varian="kedua" onClick={tutup}>Tutup</Tombol>
          <Tombol varian="bahaya" disabled={niat.sibuk || (!beku && alasan.trim() === "")} onClick={() => void kirim()}>Batalkan pembayaran</Tombol>
        </div>
      </div>
    </Bingkai>
  );
}
