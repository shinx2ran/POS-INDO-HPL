// "Versi baru tersedia.": a new version of the app is installed and waiting. Never reloads by itself: the cashier taps the button when no
// sale is under way (the cart is only in this page's memory: a reload would empty it). While a send is in doubt or a form is frozen (an open intent) the button is off, so the unsent work is not lost.
import { muatUlangSekarang, useKabarVersi } from "../data/versi.ts";
import { useAdaNiatTerbuka } from "./niat.ts";
import { Tombol } from "./umum.tsx";

export function BannerVersi({ barisKeranjang = 0 }: { barisKeranjang?: number }) {
  const kabar = useKabarVersi();
  const tahan = useAdaNiatTerbuka();
  if (kabar === "tidak") return null;
  return (
    <div role="status" data-testid="banner-versi" className="jangan-cetak flex flex-wrap items-center justify-center gap-2 bg-blue-800 px-4 py-2 text-white">
      <span className="font-semibold">{kabar === "lain" ? "Versi baru sudah dipasang di tab lain. Muat ulang tab ini bila sudah selesai." : "Versi baru tersedia."}</span>
      <Tombol varian="kedua" disabled={tahan || barisKeranjang > 0} onClick={muatUlangSekarang}>Muat ulang sekarang</Tombol>
      {tahan ? <span className="text-sm">Selesaikan pengiriman yang belum pasti dulu.</span>
        : barisKeranjang > 0 ? <span className="text-sm">Selesaikan atau tahan nota ini dulu.</span> : null}
    </div>
  );
}
