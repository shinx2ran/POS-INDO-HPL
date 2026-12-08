// Daftar galat (owner only, 8.2 DaftarGalat): refusals and errors of the store in the top bar, with the
// code the cashier reads out and ref_galat, so the owner can find what happened.
import { useCallback, useEffect, useRef, useState } from "react";
import type { Galat } from "../data/jenis.ts";
import { rentangWib } from "../data/log-audit.ts";
import { tanggalWib, waktuTampil } from "../data/waktu.ts";
import { useBaca } from "../komponen/kirim.ts";
import { Judul, PesanInfo, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

export function DaftarGalat() {
  const { adapter, tokoAktif } = useApp();
  const baca = useBaca();
  const toko = tokoAktif?.toko.id ?? null;
  const hari = tanggalWib(new Date());
  const [dari, setDari] = useState(hari);
  const [sampai, setSampai] = useState(hari);
  const [daftar, setDaftar] = useState<Galat[] | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [cari, setCari] = useState("");
  const urut = useRef(0);

  const muat = useCallback(async () => {
    if (!toko) return;
    const no = ++urut.current;   // only the newest request is shown: an older answer landing late is dropped
    const r = rentangWib(dari, sampai);
    if (!r.ok) { setDaftar(null); setPesan(r.pesan); return; }   // no read: a throwing read would mark the app offline
    setPesan(null);
    const h = await baca(() => adapter.daftarGalat(toko, r.dari, r.sampai));
    if (no !== urut.current) return;
    if (h.ok) setDaftar(h.nilai);
    else { setDaftar(null); setPesan(h.pesan); }
  }, [adapter, baca, toko, dari, sampai]);
  useEffect(() => { void muat(); }, [muat]);

  if (!toko) return null;
  const q = cari.trim().toLowerCase();
  const tampil = daftar?.filter((g) => !q || g.id.startsWith(q) || g.kode.toLowerCase().includes(q) || (g.aksi ?? "").includes(q)) ?? [];
  return (
    <div>
      <Judul kanan={<Tombol varian="kedua" onClick={muat}>Muat ulang</Tombol>}>Daftar galat</Judul>
      <div className="mb-2 flex flex-wrap items-end gap-2 text-sm">
        <label className="flex flex-col">Dari<input type="date" aria-label="Dari" className="rounded border px-1" value={dari} onChange={(e) => setDari(e.target.value)} /></label>
        <label className="flex flex-col">Sampai<input type="date" aria-label="Sampai" className="rounded border px-1" value={sampai} onChange={(e) => setSampai(e.target.value)} /></label>
        <input aria-label="Cari kode atau ref" placeholder="Kode / Ref" className="rounded border px-2 py-1" value={cari} onChange={(e) => setCari(e.target.value)} />
      </div>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      <table className="w-full bg-white text-sm" aria-label="Galat">
        <thead><tr className="border-b text-left text-xs text-slate-500"><th>Waktu</th><th>Ref</th><th>Aksi</th><th>Jenis</th><th>Kode</th><th>Pesan</th></tr></thead>
        <tbody>
          {tampil.map((g) => (
            <tr key={g.id} className="border-b align-top">
              <td>{waktuTampil(g.waktu)}</td><td className="font-mono">{g.id.slice(0, 8)}</td><td>{g.aksi}</td>
              <td className={g.jenis === "galat" ? "text-red-700" : ""}>{g.jenis}</td><td className="font-mono">{g.kode}</td><td>{g.pesan}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {daftar && !tampil.length ? <p className="p-4 text-center text-slate-400">Tidak ada galat</p> : null}
    </div>
  );
}
