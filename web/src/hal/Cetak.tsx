// The print view: the 80 mm nota / kwitansi / closing summary, printed with the browser's print dialog
// (Windows driver of the thermal printer). `salinan` copies are laid out one per page.
import { useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import { kwitansiUntukCetak, notaUntukCetak } from "../data/cetak.ts";
import { Kertas, KertasKwitansi, KertasRingkasan } from "../komponen/Kertas.tsx";
import { PesanInfo, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

/** [Builder decision] The print dialog opens by itself once per print view unless VITE_CETAK_OTOMATIS=0
 *  (the smoke test and demos turn it off). */
export const cetakOtomatis = (): boolean => import.meta.env.VITE_CETAK_OTOMATIS !== "0" && import.meta.env.MODE !== "test";

/** [rev 3.13] The family of the printed brand line (app.css .merek-cetak, @fontsource/racing-sans-one). */
export const FONT_MEREK = "Racing Sans One";

/**
 * [rev 3.13] Resolves once the brand font is ready to draw `merek`, so the first print of a nota with a brand
 * does not fall back to another font (the font file is bundled and precached; font-display swap would
 * otherwise print with the fallback while it loads). No brand, or no FontFace API: at once. A font that
 * does not load within `batasMs` does not hold the print back.
 */
export function fontMerekSiap(merek: string | null | undefined, batasMs = 3000): Promise<void> {
  const fonts = typeof document !== "undefined" ? document.fonts : undefined;
  if (!merek || !fonts) return Promise.resolve();
  const siap = fonts.load(`400 26px "${FONT_MEREK}"`, merek).then(() => fonts.ready).then(() => undefined);
  const batas = new Promise<void>((r) => setTimeout(r, batasMs));
  return Promise.race([siap, batas]).catch(() => undefined);
}

export function Cetak() {
  const { cetakan } = useApp();
  const navigate = useNavigate();
  const sudah = useRef(false);
  const merek = cetakan?.jenis === "nota" ? cetakan.nota.toko.merek : cetakan?.jenis === "kwitansi" ? cetakan.kwitansi.toko.merek : null;
  useEffect(() => {
    if (!cetakan || sudah.current || !cetakOtomatis()) return;
    sudah.current = true;
    let batal = false;
    // [rev 3.13] with a brand, the print waits for its font as well
    const t = setTimeout(() => void fontMerekSiap(merek).then(() => { if (!batal) window.print(); }), 300);
    return () => { batal = true; clearTimeout(t); };
  }, [cetakan, merek]);

  if (!cetakan) return <PesanInfo>Tidak ada yang dicetak. <Tombol varian="kedua" onClick={() => navigate("/kasir")}>Kembali</Tombol></PesanInfo>;
  const n = Math.max(1, Math.min(5, cetakan.salinan));
  const halaman = Array.from({ length: n }, (_, i) =>
    cetakan.jenis === "nota" ? <Kertas key={i} c={notaUntukCetak(cetakan.nota)} />
      : cetakan.jenis === "kwitansi" ? <KertasKwitansi key={i} c={kwitansiUntukCetak(cetakan.kwitansi)} />
        : <KertasRingkasan key={i} judul={cetakan.judul} r={cetakan.ringkasan} />);
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="jangan-cetak flex items-center gap-2">
        {cetakan.jenis === "nota" ? <span className="font-semibold" data-testid="nomor-nota">{cetakan.nota.nomor}</span> : null}
        <Tombol onClick={() => void fontMerekSiap(merek).then(() => window.print())}>Cetak</Tombol>
        <Tombol varian="kedua" autoFocus onClick={() => navigate(cetakan.kembaliKe)}>Kembali</Tombol>
        <label className="text-sm">Salinan <span>{n}</span></label>
      </div>
      <div className="bg-white shadow print:shadow-none">{halaman}</div>
    </div>
  );
}
