// "Versi baru tersedia.": a new version of the app is installed and waiting. Never reloads by itself: the cashier taps the button when no
// sale is under way. While a send is in doubt or a form is frozen (an open intent) the button is off, so the unsent work is not lost.
import { muatUlangSekarang, useVersiBaru } from "../data/versi.ts";
import { useAdaNiatTerbuka } from "./niat.ts";
import { Tombol } from "./umum.tsx";

export function BannerVersi() {
  const baru = useVersiBaru();
  const tahan = useAdaNiatTerbuka();
  if (!baru) return null;
  return (
    <div role="status" data-testid="banner-versi" className="jangan-cetak flex flex-wrap items-center justify-center gap-2 bg-blue-800 px-4 py-2 text-white">
      <span className="font-semibold">Versi baru tersedia.</span>
      <Tombol varian="kedua" disabled={tahan} onClick={muatUlangSekarang}>Muat ulang sekarang</Tombol>
      {tahan ? <span className="text-sm">Selesaikan pengiriman yang belum pasti dulu.</span> : null}
    </div>
  );
}
