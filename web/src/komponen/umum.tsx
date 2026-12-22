// Small shared pieces: the connection banner, answer messages, buttons, money inputs.
import type { Jawaban } from "@pos/kontrak";
import { type ReactNode, useState } from "react";
import { pesanJawaban } from "../data/kirim.ts";
import { angka, uangMasukan } from "../data/waktu.ts";
import { useApp } from "../konteks.tsx";
import { KotakUang } from "./KotakUang.tsx";

/** "Tidak ada koneksi" (proposal: a clear state; no offline selling). */
export function BannerKoneksi() {
  const { putus } = useApp();
  if (!putus) return null;
  return (
    <div role="alert" className="bg-red-700 px-4 py-2 text-center font-semibold text-white print:hidden">
      Tidak ada koneksi – nota tidak bisa disimpan sampai koneksi kembali. Pakai nota kertas bila perlu.
    </div>
  );
}

/**
 * A refusal or error answer: the code (read out to the owner), the Indonesian message and ref_galat. `judul`: the words a screen
 * gives one particular refusal in place of the code's generic message (the code is still shown).
 */
export function PesanTolak({ jawaban, judul, children }: { jawaban: Pick<Jawaban, "kode" | "pesan" | "ref_galat"> | null; judul?: string; children?: ReactNode }) {
  if (!jawaban) return null;
  return (
    <div role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-red-900">
      <div className="font-semibold">{judul ?? pesanJawaban(jawaban)}</div>
      <div className="text-xs text-red-700">
        Kode: <span className="font-mono">{jawaban.kode}</span>
        {jawaban.ref_galat ? <> · Ref: <span className="font-mono">{jawaban.ref_galat.slice(0, 8)}</span></> : null}
      </div>
      {children}
    </div>
  );
}

export function PesanInfo({ children, warna = "biru" }: { children: ReactNode; warna?: "biru" | "kuning" | "hijau" }) {
  const k = { biru: "border-blue-300 bg-blue-50 text-blue-900", kuning: "border-amber-300 bg-amber-50 text-amber-900", hijau: "border-green-300 bg-green-50 text-green-900" }[warna];
  return <div role="status" className={`rounded border p-3 ${k}`}>{children}</div>;
}

/**
 * `pilih` is a chosen option of a group (Tunai / Transfer / Tempo, "Nota kertas" while on): a green tint, a green border, dark
 * green text (all of it in `.tombol-pilih` in app.css, also its hover and disabled look) and a check mark (hidden from screen
 * readers; `aria-pressed` says it). The solid `utama` is for the one main action.
 */
export function Tombol({ children, varian = "utama", className = "", ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { varian?: "utama" | "kedua" | "bahaya" | "pilih"; ref?: React.Ref<HTMLButtonElement> }) {
  const v = {
    utama: "bg-blue-800 text-white hover:bg-blue-900 disabled:bg-slate-400",
    kedua: "border border-slate-300 bg-white text-slate-800 hover:bg-slate-100 disabled:text-slate-400",
    bahaya: "bg-red-700 text-white hover:bg-red-800 disabled:bg-slate-400",
    pilih: "tombol-pilih",
  }[varian];
  return (
    <button type="button" className={`rounded px-3 py-2 text-sm font-semibold ${v} ${className}`} {...p}>
      {varian === "pilih" ? <span aria-hidden="true" className="mr-1">{"\u2713"}</span> : null}
      {children}
    </button>
  );
}

/** A money box that takes "1.250.000" or "1250000" and shows the thousands dots while typing (KotakUang). */
export function InputUang({ nilai, ubah, label, id, disabled, autoFocus }: { nilai: number; ubah: (n: number) => void; label: string; id: string; disabled?: boolean; autoFocus?: boolean }) {
  const [teks, setTeks] = useState<string | null>(null);
  const tampil = teks ?? (nilai ? angka(nilai) : "");
  const salah = teks !== null && uangMasukan(teks) === null;
  return (
    <label htmlFor={id} className="flex flex-col gap-1 text-sm">
      <span>{label}</span>
      <KotakUang
        id={id}
        autoFocus={autoFocus}
        disabled={disabled}
        className={`rounded border px-2 py-1 text-right ${salah ? "border-red-500" : "border-slate-300"}`}
        value={tampil}
        onTeks={(t) => {
          setTeks(t);
          const n = uangMasukan(t);
          if (n !== null) ubah(n);
        }}
        onBlur={() => setTeks(null)}
      />
    </label>
  );
}

export function Judul({ children, kanan }: { children: ReactNode; kanan?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h1 className="text-xl font-bold">{children}</h1>
      {kanan}
    </div>
  );
}
