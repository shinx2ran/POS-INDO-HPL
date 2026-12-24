// The print view: the 80 mm nota / kwitansi / closing summary, printed with the browser's print dialog
// (Windows driver of the thermal printer). `salinan` copies are laid out one per page.
import { useEffect, useRef } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";
import { kwitansiUntukCetak, notaUntukCetak, type NotaCetak } from "../data/cetak.ts";
import { PanelBayarKomisi, panelMenunggu } from "../komponen/BayarKomisi.tsx";
import { fontMerekSiap, Kertas, KertasKwitansi, KertasRingkasan } from "../komponen/Kertas.tsx";
import { KELAS_TERKUNCI } from "../komponen/KunciLayar.tsx";
import { PesanInfo, Tombol } from "../komponen/umum.tsx";
import { useLayarTerkunci } from "../komponen/useLayarTerkunci.ts";
import { useApp } from "../konteks.tsx";

/** [Builder decision] The print dialog opens by itself once per print view unless VITE_CETAK_OTOMATIS=0
 *  (the smoke test and demos turn it off). */
export const cetakOtomatis = (): boolean => import.meta.env.VITE_CETAK_OTOMATIS !== "0" && import.meta.env.MODE !== "test";

/** The cetakan objects whose print dialog already opened by itself. Module level, so it survives the remount when the
 *  cashier goes Cetak → Surat jalan → Back; a new cetakan is a new object and prints by itself again. */
const sudahOtomatis = new WeakSet<object>();

/** The change as the paper nota prints it ("Kembali"), read from the printed layout: nothing is computed here. Null for a nota without one. */
const kembaliCetak = (c: NotaCetak): string | null => {
  const p = c.pembayaran.find((x) => x.label === "Kembali");
  return p ? `Rp ${p.nilai}` : null;
};

export function Cetak() {
  const { cetakan, perangkat, saya } = useApp();
  const navigate = useNavigate();
  const untuk = (useLocation().state as { untuk?: unknown } | null)?.untuk;
  const merek = cetakan?.jenis === "nota" ? cetakan.nota.toko.merek : cetakan?.jenis === "kwitansi" ? cetakan.kwitansi.toko.merek : null;
  const merekLain = cetakan?.jenis === "nota" ? (cetakan.lain?.nota.toko.merek ?? null) : null;
  // [rev 3.56] While the screen lock shows, print gives an empty page (KunciLayar; gaya/app.css): a nota that was answered under
  // the lock waits, and its print dialog opens by itself once the lock is gone.
  const terkunci = useLayarTerkunci(saya?.uid ?? null);
  useEffect(() => {
    if (!cetakan || terkunci || sudahOtomatis.has(cetakan) || !cetakOtomatis()) return;
    let batal = false;
    // [rev 3.13] with a brand, the print waits for its font as well
    const t = setTimeout(() => void Promise.all([fontMerekSiap(merek), fontMerekSiap(merekLain)]).then(() => {
      // (the lock's own mark is looked at once more: it is on the page a moment before `terkunci` here follows)
      if (batal || sudahOtomatis.has(cetakan) || document.documentElement.classList.contains(KELAS_TERKUNCI)) return;
      sudahOtomatis.add(cetakan);
      window.print();
    }), 300);
    return () => { batal = true; clearTimeout(t); };
  }, [cetakan, merek, merekLain, terkunci]);

  const kembali = useRef<HTMLSpanElement>(null);
  // a sale answered while nobody was signed in brought the tab here; its print belongs to the one who made it, and the next user starts at the till
  if (!cetakan && typeof untuk === "string" && saya && saya.uid !== untuk) return <Navigate to="/kasir" replace />;
  if (!cetakan) return <PesanInfo>Tidak ada yang dicetak. <Tombol varian="kedua" onClick={() => navigate("/kasir")}>Kembali</Tombol></PesanInfo>;
  const n = Math.max(1, Math.min(5, cetakan.salinan));
  const halaman = Array.from({ length: n }, (_, i) =>
    cetakan.jenis === "nota" ? <Kertas key={i} c={notaUntukCetak(cetakan.nota)} />
      : cetakan.jenis === "kwitansi" ? <KertasKwitansi key={i} c={kwitansiUntukCetak(cetakan.kwitansi)} />
        : <KertasRingkasan key={i} judul={cetakan.judul} r={cetakan.ringkasan} />);
  // a two-store cart: the second nota follows the first, each with its own number of copies
  if (cetakan.jenis === "nota" && cetakan.lain) {
    const lain = cetakan.lain;
    const nLain = Math.max(1, Math.min(5, lain.salinan));
    for (let i = 0; i < nLain; i++) halaman.push(<Kertas key={`lain-${i}`} c={notaUntukCetak(lain.nota)} />);
  }
  // The change is shown only right after the till saved the nota (a sale or a Koreksi: `baruDibayar`); a reprint from Riwayat or
  // the print list must not look as if change were still owed.
  const baruDisimpan = cetakan.jenis === "nota" && cetakan.baruDibayar === true;
  const kembali1 = baruDisimpan && cetakan.jenis === "nota" ? kembaliCetak(notaUntukCetak(cetakan.nota)) : null;
  const kembali2 = baruDisimpan && cetakan.jenis === "nota" && cetakan.lain ? kembaliCetak(notaUntukCetak(cetakan.lain.nota)) : null;
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="jangan-cetak flex flex-wrap items-center justify-center gap-2">
        {cetakan.jenis === "nota" ? <span className="font-semibold" data-testid="nomor-nota">{cetakan.lain ? `${cetakan.nota.toko.nama_nota}: ` : ""}{cetakan.nota.nomor}</span> : null}
        {cetakan.jenis === "nota" && cetakan.lain ? <span className="font-semibold" data-testid="nomor-nota-2">{cetakan.lain.nota.toko.nama_nota}: {cetakan.lain.nota.nomor}</span> : null}
        {cetakan.jenis === "nota" && kembali1 ? <span className="text-lg font-bold tabular-nums" data-testid="kembali-cetak">{cetakan.lain ? `${cetakan.nota.toko.nama_nota}: ` : ""}Kembali {kembali1}</span> : null}
        {cetakan.jenis === "nota" && cetakan.lain && kembali2 ? <span className="text-lg font-bold tabular-nums" data-testid="kembali-cetak-2">{cetakan.lain.nota.toko.nama_nota}: Kembali {kembali2}</span> : null}
        <Tombol onClick={() => void Promise.all([fontMerekSiap(merek), fontMerekSiap(merekLain)]).then(() => window.print())}>Cetak</Tombol>
        {cetakan.jenis === "nota" && perangkat === "PC kasir" ? <Tombol varian="kedua" onClick={() => navigate("/surat-jalan")}>Surat jalan</Tombol> : null}
        {/* [rev 3.54] no focus here while the panel below still waits: an Enter too many must not leave an unpaid tukang behind unseen */}
        <span ref={kembali}><Tombol varian="kedua" autoFocus={!(baruDisimpan && panelMenunggu(cetakan.komisi))} onClick={() => navigate(cetakan.kembaliKe)}>Kembali</Tombol></span>
        <label className="text-sm">Salinan <span>{n}</span>{cetakan.jenis === "nota" && cetakan.lain ? <> dan <span>{Math.max(1, Math.min(5, cetakan.lain.salinan))}</span></> : null}</label>
      </div>
      {/* [rev 3.53] pay the tukang at once: beside the nota, never on it */}
      {cetakan.jenis === "nota" && cetakan.baruDibayar === true && cetakan.komisi?.length ? <PanelBayarKomisi items={cetakan.komisi} selesai={() => kembali.current?.querySelector("button")?.focus()} /> : null}
      {baruDisimpan && cetakan.jenis === "nota" && cetakan.sisaTukang ? <div className="jangan-cetak w-full max-w-md" data-testid="tukang-nanti"><PesanInfo warna="kuning">{cetakan.sisaTukang}</PesanInfo></div> : null}
      <div className="bg-white shadow print:shadow-none">{halaman}</div>
    </div>
  );
}
