// "Catat Coretax": the owner types back what Coretax gave for a faktur pajak nota (catat_coretax, 4.5): the faktur number, its date and
// its status. The app only stores them; the faktur itself is made in Coretax, outside. One request key per entry (useNiat): kept after a
// refusal, and when the answer is lost the form is locked and only "Kirim ulang" (the same request) or "Periksa" is possible.
import type { Jawaban } from "@pos/kontrak";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { bersihNomor, pesanCatatCoretax, periksaCoretax } from "../data/coretax.ts";
import { tanggalWib } from "../data/waktu.ts";
import { BannerBelumPasti, periksaNiat } from "./beli.tsx";
import { type HasilTulis, useNiat } from "./niat.ts";
import { PesanInfo, Tombol } from "./umum.tsx";
import { jebakTab, useBelakangInert } from "./useJebakFokus.ts";

type M = Record<string, unknown>;
/** What is kept with the intent: the line of the banner, and the form as it was sent (a form opened again after an unknown outcome shows it, locked). */
interface Tampil { label: string; nomor: string; tanggal: string; status: string; notaNomor: string }

export function CatatCoretax({ toko, nota, statusAwal = "", onTutup, onSelesai }: {
  toko: string;
  nota: { id: string; nomor: string; tanggal: string };
  /** a status filled in when the form opens (a pembatalan task starts with "dibatalkan") */
  statusAwal?: string;
  onTutup: () => void;
  /** the owner's record is stored: the answer, so the screen can reload */
  onSelesai: (j: Jawaban, nota: { id: string; nomor: string }) => void;
}) {
  // one intent per nota, kept across leaving the screen: an unknown outcome is not dropped, and the form of that nota opened again
  // sends the same request under the same key
  const navigasi = useNavigate();
  const niat = useNiat(toko, { simpan: "coretax", tutupSetelahOk: "sampai-bersih", simpanTolak: true });
  const NAMA = `catat-${nota.id}`;
  const hari = tanggalWib(new Date());
  const [pulih] = useState<Tampil | null>(() => (niat.tidakPasti(NAMA) ? ((niat.tampilnya(NAMA) as Tampil | undefined) ?? null) : null));
  const [nomor, setNomor] = useState(pulih?.nomor ?? "");
  const [tanggal, setTanggal] = useState(pulih?.tanggal ?? hari);
  const [status, setStatus] = useState(pulih?.status ?? statusAwal);
  const dialog = useRef<HTMLDivElement>(null);
  useBelakangInert(dialog);
  const [galat, setGalat] = useState<{ kolom: "nomor" | "tanggal" | "status"; pesan: string } | null>(null);
  const [tolak, setTolak] = useState<string | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const kotakNomor = useRef<HTMLInputElement>(null);
  const beku = niat.tidakPasti(NAMA);
  const kunci = beku || niat.sibuk;

  const urus = (h: HasilTulis<M>) => {
    if (h.jenis === "ok") { niat.selesai(NAMA); onSelesai(h.jawaban as Jawaban, nota); }
    else if (h.jenis === "tolak") setTolak(pesanCatatCoretax(h.jawaban));
    else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
    // "periksa": the form is locked and the banner offers the same request again
  };
  const simpan = async () => {
    if (niat.tertutup(NAMA)) return;   // [rev 3.56] a press right after the ok, while the form is still there, is not a second record
    setTolak(null);
    setPesan(null);
    const p = periksaCoretax({ nomor, tanggal, status }, nota.tanggal, hari);
    if (!p.ok) { setGalat({ kolom: p.kolom, pesan: p.pesan }); return; }
    setGalat(null);
    const salinan: Tampil = { label: `Catat Coretax nota ${nota.nomor}, nomor ${p.muatan.coretax_nomor}`, nomor, tanggal, status, notaNomor: nota.nomor };
    urus(await niat.tulis<M>(NAMA, "catat_coretax", { versi: 1, nota_id: nota.id, ...p.muatan }, salinan));
  };
  const ulang = async () => { if (niat.tertutup(NAMA)) return; setPesan(null); setTolak(null); urus(await niat.ulang<M>(NAMA, "catat_coretax")); };
  const periksa = async () => {
    if (niat.tertutup(NAMA)) return;
    setPesan(null);
    setTolak(null);
    const j = await periksaNiat(niat, NAMA);
    if (j === null) return;
    if (typeof j === "string") return setPesan(j);
    niat.selesai(NAMA);
    onSelesai(j, nota);
  };
  // an ok answer that arrived while this form was closed (decision 281): shown once as a finished result, then dropped
  useEffect(() => {
    const x = niat.hasilTertunda(NAMA);
    if (!x) return;
    niat.buangHasilTertunda(NAMA);
    if (x.tolak) {
      // [rev 3.56] a refusal that landed meanwhile: told with what was typed back in the form
      const t = x.tampil as Tampil | undefined;
      if (t) { setNomor(t.nomor); setTanggal(t.tanggal); setStatus(t.status); }
      return setTolak(pesanCatatCoretax(x.jawaban as Jawaban));
    }
    onSelesai(x.jawaban as Jawaban, nota);
    // once, when the form is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const kesalahan = (k: "nomor" | "tanggal" | "status") => (galat?.kolom === k ? <div role="alert" className="text-xs text-red-700">{galat.pesan}</div> : null);
  return (
    <div ref={dialog} role="dialog" aria-modal="true" aria-label="Catat Coretax" className="jangan-cetak dialog-latar fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4"
      onKeyDown={(e) => { if (jebakTab(e)) return; if (e.key === "Escape" && !kunci) onTutup(); }}>
      <div className="dialog-panel flex w-full max-w-md flex-col gap-2 rounded bg-white p-4 shadow-lg">
        <h2 className="text-lg font-bold">Catat Coretax</h2>
        <p className="text-sm text-slate-600">Nota {nota.nomor}, tanggal {nota.tanggal}. Isi dengan yang tertera di Coretax.</p>
        <label className="flex flex-col text-sm">Nomor faktur Coretax
          <input ref={kotakNomor} aria-label="Nomor Coretax" autoFocus autoComplete="off" disabled={kunci} className={`rounded border px-2 py-1 ${galat?.kolom === "nomor" ? "border-red-500" : "border-slate-300"}`}
            value={nomor} onChange={(e) => setNomor(e.target.value)} onBlur={() => setNomor(bersihNomor(nomor))} />
          {kesalahan("nomor")}
        </label>
        <label className="flex flex-col text-sm">Tanggal faktur
          <input aria-label="Tanggal Coretax" type="date" disabled={kunci} min={nota.tanggal} max={hari} className={`rounded border px-2 py-1 ${galat?.kolom === "tanggal" ? "border-red-500" : "border-slate-300"}`}
            value={tanggal} onChange={(e) => setTanggal(e.target.value)} />
          {kesalahan("tanggal")}
        </label>
        <label className="flex flex-col text-sm">Status di Coretax
          <input aria-label="Status Coretax" autoComplete="off" disabled={kunci} className={`rounded border px-2 py-1 ${galat?.kolom === "status" ? "border-red-500" : "border-slate-300"}`}
            value={status} onChange={(e) => setStatus(e.target.value)} />
          {kesalahan("status")}
        </label>
        <div className="flex gap-2 text-sm">
          <Tombol varian="kedua" className="px-2 py-1" disabled={kunci} onClick={() => setStatus("Approved")}>Approved</Tombol>
          <Tombol varian="kedua" className="px-2 py-1" disabled={kunci} onClick={() => setStatus("dibatalkan")}>dibatalkan</Tombol>
        </div>
        {tolak ? <div role="alert" className="rounded border border-red-300 bg-red-50 p-2 text-sm text-red-900">{tolak}</div> : null}
        {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
        {beku ? <BannerBelumPasti label={(niat.tampilnya(NAMA) as Tampil | undefined)?.label} sebutan="catatan Coretax ini" sibuk={niat.sibuk} onUlang={() => void ulang()} onPeriksa={() => void periksa()} /> : null}
        {/* a frozen form cannot be closed: the page itself can be left (the kept request is still here when the form is opened again) */}
        {beku ? <Tombol varian="kedua" onClick={() => navigasi("/kasir")}>Tinggalkan halaman ini</Tombol> : null}
        <div className="flex justify-end gap-2">
          <Tombol varian="kedua" disabled={kunci} onClick={onTutup}>Batal</Tombol>
          {beku ? null : <Tombol disabled={niat.sibuk} onClick={() => void simpan()}>{niat.sibuk ? "Menyimpan…" : "Simpan catatan"}</Tombol>}
        </div>
      </div>
    </div>
  );
}

