// The shared shell of the report screens (8.4): the filters row, the "Muat" step that reads every page of the
// query (up to 20.000 rows), the table, the totals under it, "Unduh Excel" and "Cetak" (A4). The next reports
// (pembelian, PPN masukan, pengeluaran, opname) reuse it with their own columns and filters.
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { BATAS_BARIS_LAPORAN, BATAS_TAMPIL_LAPORAN, bukuXlsx, type KolomLap, mulaiCetakLaporan, muatSemua, namaBerkas, PESAN_TERLALU_BANYAK, type RingkasanLap, selesaiCetakLaporan, unduhBerkas, urutkanBaris } from "../data/laporan.ts";
import { angka, angkaBesar, qtyTampil, rupiahBesar, tanggalTampil, waktuTampil } from "../data/waktu.ts";
import { useApp } from "../konteks.tsx";
import { useBaca } from "./kirim.ts";
import { PesanInfo, Tombol } from "./umum.tsx";

/** Dates and amounts stay on one line on the screen (the table scrolls in its box); on paper they may wrap, as the A4 width is fixed. */
const TAK_PATAH = "whitespace-nowrap print:whitespace-normal";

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

/** What was asked at "Muat": the header of the print, the name of the file and the read itself follow it, not the boxes now. */
interface Minta<T, X> {
  ambil: (batas: number, lewati: number) => Promise<T[]>;
  bacaTambahan: (() => Promise<X>) | undefined;
  judul: string;
  periode: string;
  bagian: string[];
  keterangan: string[];
  /** the values of the filter boxes at "Muat", to see that they were changed since */
  saring: string;
}

interface Hasil<T, X> extends Minta<T, X> {
  /** the store the rows were read for: the header and the file name follow it, never the store chosen since */
  tokoId: string;
  tokoNama: string;
  tokoKode: string;
  baris: T[];
  terlalu: boolean;
  tambahan: X | undefined;
}

export interface PropsLaporan<T, X = undefined> {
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
  /** a second figure of the same period, read with the rows: it is kept with them, so a read that fails never mixes two periods */
  bacaTambahan?: () => Promise<X>;
  ringkasan?: (baris: T[], tambahan: X | undefined) => RingkasanLap[];
  saring?: ReactNode;
  /** the active filters in words: extra rows of the Excel sheet "Ringkasan" */
  keterangan?: string[];
  /** a re-read asked by `versiMuat` repeats the last "Muat" (its filters, header and file name), whatever the boxes say now */
  muatUlangTetap?: boolean;
  kosong?: string;
  /** a note under the table (screen and print), from the loaded rows */
  catatan?: (baris: T[]) => ReactNode;
  /** an extra last column of the screen table with a control per row (a button); not in Excel or print */
  aksiBaris?: (baris: T) => ReactNode;
  /** read the rows when the tab is opened too, without waiting for "Muat" (a report with no boxes to fill) */
  muatOtomatis?: boolean;
  /** change it to read the rows again with the boxes as they are (after an action on a row); the first value is not a change */
  versiMuat?: number;
  /** a note under the totals (screen and print), from the loaded rows */
  catatanBawah?: (baris: T[], tambahan: X | undefined) => ReactNode;
  /** printed after the table only (the opname report: the approver and the signature line) */
  kaki?: ReactNode;
  /** a short hint while a required box (a date, a month) is empty or not valid: "Muat" stays disabled */
  belumSiap?: string | null;
  /** the column headers are buttons that sort the table (ascending, then descending); Excel and print follow the order shown. Off: the table is as before. */
  bisaUrut?: boolean;
}

export function PanelLaporan<T, X = undefined>(p: PropsLaporan<T, X>) {
  const { tokoAktif } = useApp();
  const baca = useBaca();
  const [hasil, setHasil] = useState<Hasil<T, X> | null>(null);
  const [memuat, setMemuat] = useState(false);
  const [pesan, setPesan] = useState<string | null>(null);
  const [dicetak, setDicetak] = useState("");
  // The screen shows the first rows only (a table of 20.000 rows is slow on the till PC); a print shows them all.
  const [semuaBaris, setSemuaBaris] = useState(false);
  // the clicked column (an index into p.kolom) and its direction; null = the order the rows were read in
  const [urut, setUrut] = useState<{ kolom: number; arah: "naik" | "turun" } | null>(null);
  const toko = tokoAktif?.toko ?? null;
  const tokoId = toko?.id ?? "";
  // The store now chosen: an answer that arrives after the store changed is dropped, and the rows of the old store go.
  const tokoSekarang = useRef(tokoId);
  tokoSekarang.current = tokoId;
  // Every filter of every report is an input or a select inside `saring`: their values tell whether the rows shown still match the boxes.
  const kotakSaring = useRef<HTMLDivElement>(null);
  const bacaSaring = () => Array.from(kotakSaring.current?.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select, textarea") ?? [])
    .map((e) => (e.type === "checkbox" || e.type === "radio" ? String((e as HTMLInputElement).checked) : e.value)).join("\u0001");
  const [berubah, setBerubah] = useState(false);
  useLayoutEffect(() => { setBerubah(hasil !== null && bacaSaring() !== hasil.saring); });
  // Only the newest read counts: an answer overtaken by another read (or by a change of store) is dropped. `berjalan` is what that read asks.
  const urutan = useRef(0);
  const berjalan = useRef<Minta<T, X> | null>(null);
  useEffect(() => { urutan.current += 1; berjalan.current = null; setHasil(null); setPesan(null); setMemuat(false); setUrut(null); }, [tokoId]);
  const kolomUrut = p.bisaUrut && urut ? p.kolom[urut.kolom] : undefined;
  // the rows in the order shown (the screen, the Excel file and the print all use it); the totals do not depend on the order
  const barisTampil = useMemo(() => (hasil && kolomUrut && urut ? urutkanBaris(hasil.baris, kolomUrut, urut.arah) : (hasil?.baris ?? [])), [hasil, kolomUrut, urut]);
  const klikKepala = (i: number) => setUrut((u) => (u && u.kolom === i ? { kolom: i, arah: u.arah === "naik" ? "turun" : "naik" } : { kolom: i, arah: "naik" }));

  const muat = useCallback(async (ulangi: Minta<T, X> | null = null) => {
    if (!toko) return;
    const { id, nama, kode } = toko;
    const minta: Minta<T, X> = ulangi ?? { ambil: p.ambil, bacaTambahan: p.bacaTambahan, judul: p.judul, periode: p.periode, bagian: p.bagianBerkas, keterangan: p.keterangan ?? [], saring: bacaSaring() };
    const nomor = ++urutan.current;
    berjalan.current = minta;
    setMemuat(true);
    setPesan(null);
    const h = await baca(async () => {
      const tambahan = await minta.bacaTambahan?.();
      return { ...(await muatSemua(minta.ambil)), tambahan };
    });
    if (tokoSekarang.current !== id || urutan.current !== nomor) return;
    berjalan.current = null;
    setMemuat(false);
    if (h.ok) setHasil({ ...minta, ...h.nilai, tokoId: id, tokoNama: nama, tokoKode: kode });
    else setPesan(h.pesan);
  }, [baca, toko, p.ambil, p.bacaTambahan, p.judul, p.periode, p.bagianBerkas, p.keterangan]);

  // read at once when asked to, and again when `versiMuat` changes (the closure of the latest render is the one called)
  const muatTerakhir = useRef(muat);
  muatTerakhir.current = muat;
  const versiTerakhir = useRef(p.versiMuat);
  useEffect(() => {
    if (p.muatOtomatis && tokoId && !p.belumSiap) void muatTerakhir.current();
    // when the store changes (the panel is keyed by it in practice) or the tab is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokoId]);
  useEffect(() => {
    if (versiTerakhir.current === p.versiMuat) return;
    versiTerakhir.current = p.versiMuat;
    // the read under way, else the one on show: neither needs the boxes to be filled in
    const tetap = p.muatUlangTetap ? (berjalan.current ?? hasil) : null;
    if (tokoId && (tetap || !p.belumSiap)) void muatTerakhir.current(tetap);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.versiMuat]);

  // Ctrl+P on the page prints the report too: the same switch as the Cetak button, undone after the print.
  useEffect(() => {
    const sebelum = () => { flushSync(() => { setDicetak(waktuTampil(new Date().toISOString())); setSemuaBaris(true); }); mulaiCetakLaporan(p.arah); };
    const sesudah = () => { selesaiCetakLaporan(); setSemuaBaris(false); };
    window.addEventListener("beforeprint", sebelum);
    window.addEventListener("afterprint", sesudah);
    return () => { window.removeEventListener("beforeprint", sebelum); window.removeEventListener("afterprint", sesudah); selesaiCetakLaporan(); };
  }, [p.arah]);

  if (!toko) return null;
  const ringkas = hasil && !hasil.terlalu ? (p.ringkasan?.(hasil.baris, hasil.tambahan) ?? []) : [];

  // the columns drawn, each with its index in p.kolom (what `urut` names)
  const kolomTampil = p.kolom.map((k, i) => ({ k, i })).filter(({ k }) => !k.sembunyiBilaKosong || !!hasil?.baris.some((r) => { const n = k.nilai(r); return n !== null && n !== ""; }));

  const unduh = () => {
    if (!hasil) return;
    try {
      unduhBerkas(namaBerkas(p.berkas, hasil.tokoKode, hasil.bagian), bukuXlsx(p.lembar, p.kolom, barisTampil, ringkas, hasil.keterangan));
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
        <div ref={kotakSaring} className="contents">{p.saring}</div>
        <Tombol onClick={() => void muat()} disabled={memuat || !!p.belumSiap}>{memuat ? "Memuat…" : "Muat"}</Tombol>
        {p.belumSiap ? <span className="text-sm text-amber-700">{p.belumSiap}</span> : null}
        <span className="ml-auto flex gap-2">
          <Tombol varian="kedua" disabled={!hasil || hasil.terlalu} onClick={unduh}>Unduh Excel</Tombol>
          <Tombol varian="kedua" disabled={!hasil || hasil.terlalu} onClick={cetak}>Cetak</Tombol>
        </span>
      </div>
      {pesan ? <div className="jangan-cetak mb-2"><PesanInfo warna="kuning">{pesan}</PesanInfo></div> : null}
      {hasil?.terlalu ? <div className="jangan-cetak mb-2"><PesanInfo warna="kuning">{PESAN_TERLALU_BANYAK}</PesanInfo></div> : null}
      {berubah ? <div className="jangan-cetak mb-2"><PesanInfo warna="kuning">Saringan berubah, tekan Muat</PesanInfo></div> : null}
      {hasil && !hasil.terlalu ? (
        // the rows of the old filters are dimmed on the screen (not on paper: a print shows every row, see `semuaBaris`)
        <div className={berubah && !semuaBaris ? "opacity-50" : undefined} data-basi={berubah ? "ya" : undefined}>
          <div className="mb-1 text-xs text-slate-500 jangan-cetak">{angka(hasil.baris.length)} baris (maksimum {angka(BATAS_BARIS_LAPORAN)})</div>
          {p.bisaUrut ? <p className="jangan-cetak mb-1 text-xs text-slate-500">Tekan judul kolom untuk mengurutkan</p> : null}
          <div className="overflow-x-auto">
            <table className="tabel-laporan w-full bg-white text-xs" aria-label={hasil.judul}>
              <thead>
                {/* the print header: rows of the thead repeat on every printed page */}
                <tr className="kepala-cetak-baris" aria-hidden="true"><th colSpan={kolomTampil.length} className="text-left text-base font-bold">{hasil.tokoNama}</th></tr>
                <tr className="kepala-cetak-baris" aria-hidden="true"><th colSpan={kolomTampil.length} className="text-left font-semibold">{hasil.judul}</th></tr>
                <tr className="kepala-cetak-baris" aria-hidden="true"><th colSpan={kolomTampil.length} className="text-left font-normal">{hasil.periode}</th></tr>
                <tr className="kepala-cetak-baris" aria-hidden="true"><th colSpan={kolomTampil.length} className="text-left font-normal">Dicetak: {dicetak}</th></tr>
                <tr className="border-b text-left text-slate-500">
                  {kolomTampil.map(({ k, i }) => {
                    const kelas = k.jenis === "rupiah" || k.jenis === "qty" ? "px-1 text-right" : "px-1";
                    if (!p.bisaUrut) return <th key={k.judul} className={kelas}>{k.judul}</th>;
                    const arah = urut?.kolom === i ? urut.arah : null;
                    return (
                      <th key={k.judul} className={kelas} aria-sort={arah === "naik" ? "ascending" : arah === "turun" ? "descending" : "none"}>
                        <button type="button" className="font-semibold hover:underline" onClick={() => klikKepala(i)}>{k.judul}{arah
                          ? <span aria-hidden="true"> {arah === "naik" ? "▲" : "▼"}</span>
                          : <span aria-hidden="true" className="jangan-cetak font-normal text-slate-300"> ▲▼</span>}</button>
                      </th>
                    );
                  })}
                  {p.aksiBaris ? <th className="jangan-cetak px-1"><span className="sr-only">Aksi</span></th> : null}
                </tr>
              </thead>
              <tbody>
                {(semuaBaris ? barisTampil : barisTampil.slice(0, BATAS_TAMPIL_LAPORAN)).map((r, i) => (
                  <tr key={i} className="border-b">
                    {kolomTampil.map(({ k }) => <td key={k.judul} className={`px-1 ${k.jenis === "rupiah" || k.jenis === "qty" ? "text-right" : ""} ${k.jenis === "teks" ? "" : TAK_PATAH} ${k.kelas ? k.kelas(r) : ""}`}>{teksSel(k, r)}</td>)}
                    {p.aksiBaris ? <td className="jangan-cetak whitespace-nowrap px-1 py-0.5">{p.aksiBaris(r)}</td> : null}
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
                  <dd className="font-semibold" data-testid={`total-${r.label}`}>{r.hitungan ? angkaBesar(r.nilai) : rupiahBesar(r.nilai)}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {p.catatanBawah?.(hasil.baris, hasil.tambahan)}
        </div>
      ) : null}
    </section>
  );
}
