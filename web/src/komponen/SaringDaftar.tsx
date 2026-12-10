// The one search/filter bar of the list screens: a search box (debounced, "/" focuses it, Esc clears it), an optional date
// range with quick buttons, an optional status select and a result line. It only filters rows the screen has already loaded;
// it never reads or writes anything. The screen keeps the typed text and runs `saring` / `cocok` (data/saring.ts) over its rows.
import { type ReactNode, useEffect, useRef, useState } from "react";
import { rentangCepat } from "../data/saring.ts";
import { tanggalWib } from "../data/waktu.ts";
import { Tombol } from "./umum.tsx";

const KOTAK = "rounded border border-slate-300 px-2 py-1";
const TOMBOL_CEPAT = "rounded border border-slate-300 bg-white px-3 py-1 text-sm font-semibold text-slate-800 hover:bg-slate-100";
const TUNDA_MS = 150;

export interface TanggalSaring {
  dari: string;
  sampai: string;
  ubahDari: (t: string) => void;
  ubahSampai: (t: string) => void;
  /** the aria-labels of the two date boxes (screens keep the ones their tests and guides know) */
  ariaDari?: string;
  ariaSampai?: string;
}

export interface StatusSaring {
  label: string;
  /** "" is the choice that shows everything ("Semua") */
  nilai: string;
  ubah: (n: string) => void;
  pilihan: readonly { nilai: string; label: string }[];
}

export interface SaringProps {
  /** the text the screen filters by */
  nilai: string;
  ubah: (teks: string) => void;
  placeholder: string;
  tanggal?: TanggalSaring;
  status?: StatusSaring;
  /**
   * Several selects (each "Semua" first, "" = everything), shown after the dates. When given, a "Hapus saringan" button
   * appears while the search or one of them is not at its default and resets them (not the dates).
   */
  saringan?: readonly StatusSaring[];
  /** called by "Hapus saringan" after the resets, so the screen can also clear choices of selects that are hidden right now */
  sesudahHapus?: () => void;
  /** "N dari M baris" is shown while a filter is on */
  hasil?: { tampil: number; total: number };
  /** another filter of the screen is on (counts as "a filter is on" for the result line) */
  aktifLain?: boolean;
  /** screen-specific boxes next to the others (a select of its own) */
  ekstra?: ReactNode;
  /** a line under the bar, such as "Mencari di 200 baris yang sudah dimuat" */
  catatan?: ReactNode;
}

/** True while the focus is in something the user types into. */
function sedangMengetik(e: EventTarget | null): boolean {
  if (!(e instanceof HTMLElement)) return false;
  return e.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(e.tagName);
}

export function SaringDaftar({ nilai, ubah, placeholder, tanggal, status, saringan, sesudahHapus, hasil, aktifLain = false, ekstra, catatan }: SaringProps) {
  const [teks, setTeks] = useState(nilai);
  const kotak = useRef<HTMLInputElement>(null);
  const tunda = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // the screen cleared or changed the text itself (the clear button of an empty result)
  useEffect(() => { setTeks(nilai); }, [nilai]);
  useEffect(() => () => clearTimeout(tunda.current), []);

  // "/" jumps to the box, unless the user is typing somewhere or a dialog is open
  useEffect(() => {
    const tekan = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || sedangMengetik(e.target)) return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      kotak.current?.focus();
    };
    document.addEventListener("keydown", tekan);
    return () => document.removeEventListener("keydown", tekan);
  }, []);

  const ketik = (v: string) => {
    setTeks(v);
    clearTimeout(tunda.current);
    tunda.current = setTimeout(() => ubah(v), TUNDA_MS);
  };
  const hapus = () => {
    clearTimeout(tunda.current);
    setTeks("");
    ubah("");
    kotak.current?.focus();
  };
  const cepat = (jenis: "hari" | "tujuh" | "bulan") => {
    if (!tanggal) return;
    const r = rentangCepat(jenis, tanggalWib(new Date()));
    tanggal.ubahDari(r.dari);
    tanggal.ubahSampai(r.sampai);
  };

  const saringanAktif = (saringan ?? []).some((x) => x.nilai !== "");
  const aktif = nilai.trim() !== "" || (status?.nilai ?? "") !== "" || saringanAktif || aktifLain;
  const hapusSaringan = () => {
    clearTimeout(tunda.current);
    setTeks("");
    ubah("");
    saringan?.forEach((x) => x.ubah(""));
    sesudahHapus?.();
  };
  return (
    <div className="mb-2 flex flex-col gap-1">
      <div role="search" aria-label="Saring daftar" className="flex flex-wrap items-end gap-2 rounded bg-white p-2 text-sm">
        <label className="flex min-w-48 flex-1 flex-col">Cari
          <span className="relative flex">
            <input ref={kotak} type="search" aria-label="Cari" placeholder={placeholder} autoComplete="off" value={teks}
              className={`${KOTAK} w-full pr-8 [&::-webkit-search-cancel-button]:appearance-none`}
              onChange={(e) => ketik(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape" && teks) { e.preventDefault(); hapus(); } }} />
            {teks ? (
              <button type="button" aria-label="Hapus pencarian" className="absolute inset-y-0 right-0 px-2 text-slate-500 hover:text-slate-900" onClick={hapus}>
                <span aria-hidden="true">{"×"}</span>
              </button>
            ) : null}
          </span>
        </label>
        {tanggal ? (
          <>
            <label className="flex flex-col">Dari<input type="date" aria-label={tanggal.ariaDari ?? "Dari"} className={KOTAK} value={tanggal.dari} onChange={(e) => tanggal.ubahDari(e.target.value)} /></label>
            <label className="flex flex-col">Sampai<input type="date" aria-label={tanggal.ariaSampai ?? "Sampai"} className={KOTAK} value={tanggal.sampai} onChange={(e) => tanggal.ubahSampai(e.target.value)} /></label>
            <div className="flex gap-1">
              {/* the same height as the inputs: py-1 like KOTAK, not the larger Tombol padding */}
              <button type="button" className={TOMBOL_CEPAT} onClick={() => cepat("hari")}>Hari ini</button>
              <button type="button" className={TOMBOL_CEPAT} onClick={() => cepat("tujuh")}>7 hari</button>
              <button type="button" className={TOMBOL_CEPAT} onClick={() => cepat("bulan")}>Bulan ini</button>
            </div>
          </>
        ) : null}
        {status ? (
          <label className="flex flex-col">{status.label}
            <select aria-label={status.label} className={KOTAK} value={status.nilai} onChange={(e) => status.ubah(e.target.value)}>
              {status.pilihan.map((p) => <option key={p.nilai} value={p.nilai}>{p.label}</option>)}
            </select>
          </label>
        ) : null}
        {saringan?.length ? (
          <div className="flex flex-wrap items-end gap-2 max-sm:w-full">
            {saringan.map((x) => (
              <label key={x.label} className="flex flex-col">{x.label}
                <select aria-label={x.label} className={KOTAK} value={x.nilai} onChange={(e) => x.ubah(e.target.value)}>
                  {x.pilihan.map((p) => <option key={p.nilai} value={p.nilai}>{p.label}</option>)}
                </select>
              </label>
            ))}
            {nilai.trim() !== "" || saringanAktif ? <button type="button" className={TOMBOL_CEPAT} onClick={hapusSaringan}>Hapus saringan</button> : null}
          </div>
        ) : null}
        {ekstra}
        {aktif && hasil ? <span className="ml-auto text-slate-600" aria-live="polite" data-testid="hasil-saring">{hasil.tampil} dari {hasil.total} baris</span> : null}
      </div>
      {catatan ? <div className="px-1 text-xs text-slate-600">{catatan}</div> : null}
    </div>
  );
}

/** What a list shows when rows are loaded but none matches the filter. */
export function TidakCocok({ onHapus }: { onHapus: () => void }) {
  return (
    <div className="flex flex-col items-center gap-2 p-4 text-slate-500">
      <p>Tidak ada baris yang cocok</p>
      <Tombol varian="kedua" onClick={onHapus}>Hapus pencarian</Tombol>
    </div>
  );
}
