// The print view: the 80 mm nota / kwitansi / closing summary, printed with the browser's print dialog
// (Windows driver of the thermal printer). `salinan` copies are laid out one per page.
import { useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import { kwitansiDariBaca, kwitansiUntukCetak, notaUntukCetak } from "../data/cetak.ts";
import { Kertas, KertasKwitansi, KertasRingkasan } from "../komponen/Kertas.tsx";
import { PesanInfo, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

/** [Builder decision] The print dialog opens by itself once per print view unless VITE_CETAK_OTOMATIS=0
 *  (the smoke test and demos turn it off). */
export const cetakOtomatis = (): boolean => import.meta.env.VITE_CETAK_OTOMATIS !== "0" && import.meta.env.MODE !== "test";

export function Cetak() {
  const { cetakan } = useApp();
  const navigate = useNavigate();
  const sudah = useRef(false);
  useEffect(() => {
    if (!cetakan || sudah.current || !cetakOtomatis()) return;
    sudah.current = true;
    const t = setTimeout(() => window.print(), 300);
    return () => clearTimeout(t);
  }, [cetakan]);

  if (!cetakan) return <PesanInfo>Tidak ada yang dicetak. <Tombol varian="kedua" onClick={() => navigate("/kasir")}>Kembali</Tombol></PesanInfo>;
  const n = Math.max(1, Math.min(5, cetakan.salinan));
  const halaman = Array.from({ length: n }, (_, i) =>
    cetakan.jenis === "nota" ? <Kertas key={i} c={notaUntukCetak(cetakan.nota)} />
      : cetakan.jenis === "kwitansi" ? <KertasKwitansi key={i} c={cetakan.kwitansi ? kwitansiUntukCetak(cetakan.kwitansi) : kwitansiDariBaca(cetakan.pembayaran)} />
        : <KertasRingkasan key={i} judul={cetakan.judul} r={cetakan.ringkasan} />);
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="jangan-cetak flex items-center gap-2">
        {cetakan.jenis === "nota" ? <span className="font-semibold" data-testid="nomor-nota">{cetakan.nota.nomor}</span> : null}
        <Tombol onClick={() => window.print()}>Cetak</Tombol>
        <Tombol varian="kedua" autoFocus onClick={() => navigate(cetakan.kembaliKe)}>Kembali</Tombol>
        <label className="text-sm">Salinan <span>{n}</span></label>
      </div>
      <div className="bg-white shadow print:shadow-none">{halaman}</div>
    </div>
  );
}
