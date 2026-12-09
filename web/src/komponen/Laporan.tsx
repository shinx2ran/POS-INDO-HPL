// The shared shell of the report screens (8.4): the filters row, the "Muat" step that reads every page of the
// query (up to 20.000 rows), the table, the totals under it, "Unduh Excel" and "Cetak" (A4). The next reports
// (pembelian, PPN masukan, pengeluaran, opname) reuse it with their own columns and filters.
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { BATAS_BARIS_LAPORAN, BATAS_TAMPIL_LAPORAN, bukuXlsx, type KolomLap, mulaiCetakLaporan, muatSemua, namaBerkas, PESAN_TERLALU_BANYAK, type RingkasanLap, selesaiCetakLaporan, unduhBerkas } from "../data/laporan.ts";
import { angka, qtyTampil, rupiahBesar, tanggalTampil, waktuTampil } from "../data/waktu.ts";
import { useApp } from "../konteks.tsx";
import { useBaca } from "./kirim.ts";
import { PesanInfo, Tombol } from "./umum.tsx";

/** A tab row (role tab) for the views of one report. */
export function TabLaporan<K extends string>({ nama, pilihan, nilai, ubah }: { nama: string; pilihan: { kunci: K; teks: string }[]; nilai: K; ubah: (k: K) => void }) {
  return (
    <div role="tablist" aria-label={nama} className="jangan-cetak mb-2 flex flex-wrap gap-1 text-sm">
      {pilihan.map((p) => (
        <button key={p.kunci} type="button" role="tab" aria-selected={p.kunci === nilai}
          className={`pil-laporan rounded border px-3 py-1 ${p.kunci === nilai ? "border-blue-700 bg-blue-100 font-semibold text-blue-950" : "border-slate-300 bg-white hover:bg-slate-100"}`}
          onClick={() => ubah(p.kunci)}>{p.teks}</button>
      ))}
    </div>
  );
}

/** A labelled filter box of the filters row. */
export function IsianLaporan({ label, children }: { label: string; children: ReactNode }) {
  return <label className="flex flex-col text-sm">{label}{children}</label>;
}

function teksSel<T>(k: KolomLap<T>, r: T): string {
  if (k.tampil) return k.tampil(r);
  const v = k.nilai(r);
  if (v === null) return "";
  if (k.jenis === "rupiah") return rupiahBesar(v as bigint);
  if (k.jenis === "qty") return qtyTampil(v as string);
  if (k.jenis === "tanggal") return tanggalTampil(v as string);
  return String(v);
}

interface Hasil<T> {
  /** the store the rows were read for: the header and the file name follow it, never the store chosen since */
  tokoId: string;
  tokoNama: string;
  tokoKode: string;
  baris: T[];
  terlalu: boolean;
  /** what was asked at "Muat": the header of the print and the name of the file follow it, not the boxes now */
  judul: string;
  periode: string;
  bagian: string[];
}

export interface PropsLaporan<T> {
  /** the file name part after "laporan-": "penjualan" */
  berkas: string;
  /** the title printed on the page and used as the table's name */
  judul: string;
  /** the Excel sheet name of the rows */
  lembar: string;
  /** the period line of the printed header ("01-12-2026 s/d 07-12-2026") */
  periode: string;
  /** more file name parts (the dates) */
  bagianBerkas: string[];
  arah: "tegak" | "datar";
  kolom: KolomLap<T>[];
  /** one page of the query as the boxes are now; called at "Muat" */
  ambil: (batas: number, lewati: number) => Promise<T[]>;
  ringkasan?: (baris: T[]) => RingkasanLap[];
  saring?: ReactNode;
  kosong?: string;
  /** a note under the table (screen and print), from the loaded rows */
  catatan?: (baris: T[]) => ReactNode;
  /** printed after the table only (the opname report: the approver and the signature line) */
  kaki?: ReactNode;
  /** a short hint while a required box (a date, a month) is empty or not valid: "Muat" stays disabled */
  belumSiap?: string | null;
}

export function PanelLaporan<T>(p: PropsLaporan<T>) {
  const { tokoAktif } = useApp();
  const baca = useBaca();
  const [hasil, setHasil] = useState<Hasil<T> | null>(null);
  const [memuat, setMemuat] = useState(false);
  const [pesan, setPesan] = useState<string | null>(null);
  const [dicetak, setDicetak] = useState("");
  // The screen shows the first rows only (a table of 20.000 rows is slow on the till PC); a print shows them all.
  const [semuaBaris, setSemuaBaris] = useState(false);
  const toko = tokoAktif?.toko ?? null;
  const tokoId = toko?.id ?? "";
  // The store now chosen: an answer that arrives after the store changed is dropped, and the rows of the old store go.
  const tokoSekarang = useRef(tokoId);
  tokoSekarang.current = tokoId;
  useEffect(() => { setHasil(null); setPesan(null); setMemuat(false); }, [tokoId]);

  const muat = useCallback(async () => {
    if (!toko) return;
    const { id, nama, kode } = toko;
    setMemuat(true);
    setPesan(null);
    const h = await baca(() => muatSemua(p.ambil));
    if (tokoSekarang.current !== id) return;
    setMemuat(false);
    if (h.ok) setHasil({ ...h.nilai, tokoId: id, tokoNama: nama, tokoKode: kode, judul: p.judul, periode: p.periode, bagian: p.bagianBerkas });
    else setPesan(h.pesan);
  }, [baca, toko, p.ambil, p.judul, p.periode, p.bagianBerkas]);

  // Ctrl+P on the page prints the report too: the same switch as the Cetak button, undone after the print.
  useEffect(() => {
    const sebelum = () => { flushSync(() => { setDicetak(waktuTampil(new Date().toISOString())); setSemuaBaris(true); }); mulaiCetakLaporan(p.arah); };
    const sesudah = () => { selesaiCetakLaporan(); setSemuaBaris(false); };
    window.addEventListener("beforeprint", sebelum);
    window.addEventListener("afterprint", sesudah);
    return () => { window.removeEventListener("beforeprint", sebelum); window.removeEventListener("afterprint", sesudah); selesaiCetakLaporan(); };
  }, [p.arah]);

  if (!toko) return null;
  const ringkas = hasil && !hasil.terlalu ? (p.ringkasan?.(hasil.baris) ?? []) : [];

  const unduh = () => {
    if (!hasil) return;
    try {
      unduhBerkas(namaBerkas(p.berkas, hasil.tokoKode, hasil.bagian), bukuXlsx(p.lembar, p.kolom, hasil.baris, ringkas));
    } catch {
      setPesan("Berkas Excel gagal dibuat");
    }
  };
  const cetak = () => {
    // every row and the header text are in the page before the print dialog freezes it
    flushSync(() => { setDicetak(waktuTampil(new Date().toISOString())); setSemuaBaris(true); });
    mulaiCetakLaporan(p.arah);
    setTimeout(() => { window.print(); selesaiCetakLaporan(); setSemuaBaris(false); }, 50);
  };

  return (
    <section aria-label={p.judul}>
      <div className="jangan-cetak mb-2 flex flex-wrap items-end gap-2">
        {p.saring}
        <Tombol onClick={() => void muat()} disabled={memuat || !!p.belumSiap}>{memuat ? "Memuat…" : "Muat"}</Tombol>
        {p.belumSiap ? <span className="text-sm text-amber-700">{p.belumSiap}</span> : null}
        <span className="ml-auto flex gap-2">
          <Tombol varian="kedua" disabled={!hasil || hasil.terlalu} onClick={unduh}>Unduh Excel</Tombol>
          <Tombol varian="kedua" disabled={!hasil || hasil.terlalu} onClick={cetak}>Cetak</Tombol>
        </span>
      </div>
      {pesan ? <div className="jangan-cetak mb-2"><PesanInfo warna="kuning">{pesan}</PesanInfo></div> : null}
      {hasil?.terlalu ? <div className="jangan-cetak mb-2"><PesanInfo warna="kuning">{PESAN_TERLALU_BANYAK}</PesanInfo></div> : null}
      {hasil && !hasil.terlalu ? (
        <div>
          <div className="mb-1 text-xs text-slate-500 jangan-cetak">{angka(hasil.baris.length)} baris (maksimum {angka(BATAS_BARIS_LAPORAN)})</div>
          <div className="overflow-x-auto">
            <table className="tabel-laporan w-full bg-white text-xs" aria-label={hasil.judul}>
              <thead>
                {/* the print header: rows of the thead repeat on every printed page */}
                <tr className="kepala-cetak-baris" aria-hidden="true"><th colSpan={p.kolom.length} className="text-left text-base font-bold">{hasil.tokoNama}</th></tr>
                <tr className="kepala-cetak-baris" aria-hidden="true"><th colSpan={p.kolom.length} className="text-left font-semibold">{hasil.judul}</th></tr>
                <tr className="kepala-cetak-baris" aria-hidden="true"><th colSpan={p.kolom.length} className="text-left font-normal">{hasil.periode}</th></tr>
                <tr className="kepala-cetak-baris" aria-hidden="true"><th colSpan={p.kolom.length} className="text-left font-normal">Dicetak: {dicetak}</th></tr>
                <tr className="border-b text-left text-slate-500">
                  {p.kolom.map((k) => <th key={k.judul} className={k.jenis === "rupiah" || k.jenis === "qty" ? "px-1 text-right" : "px-1"}>{k.judul}</th>)}
                </tr>
              </thead>
              <tbody>
                {(semuaBaris ? hasil.baris : hasil.baris.slice(0, BATAS_TAMPIL_LAPORAN)).map((r, i) => (
                  <tr key={i} className="border-b">
                    {p.kolom.map((k) => <td key={k.judul} className={`px-1 ${k.jenis === "rupiah" || k.jenis === "qty" ? "text-right" : ""}`}>{teksSel(k, r)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!semuaBaris && hasil.baris.length > BATAS_TAMPIL_LAPORAN ? (
            <p className="jangan-cetak mt-1 text-xs text-slate-600" data-testid="catatan-tampil">
              Menampilkan {angka(BATAS_TAMPIL_LAPORAN)} dari {angka(hasil.baris.length)} baris. Semua baris ada di Excel dan cetakan.
            </p>
          ) : null}
          {!hasil.baris.length ? <p className="p-4 text-center text-slate-400">{p.kosong ?? "Tidak ada data"}</p> : null}
          {p.catatan?.(hasil.baris)}
          {p.kaki ? <div className="kaki-cetak">{p.kaki}</div> : null}
          {ringkas.length ? (
            <dl aria-label={`Total ${hasil.judul}`} className="ringkasan-laporan mt-3 max-w-xl text-sm">
              {ringkas.map((r) => (
                <div key={r.label} className="flex justify-between gap-4 border-b py-0.5">
                  <dt>{r.label}</dt>
                  <dd className="font-semibold" data-testid={`total-${r.label}`}>{rupiahBesar(r.nilai)}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
