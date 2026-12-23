// Nota ditahan (held carts): a cart put aside at the counter. "Lanjutkan" puts it back into Kasir (a new
// key; prices are the catalogue's of now), "Buang" drops it. A held cart is not a sale and has no number.
import { useState } from "react";
import { useNavigate } from "react-router";
import { saring } from "../data/saring.ts";
import { waktuTampil } from "../data/waktu.ts";
import { IsiBarisDitahan, jumlahBarisDitahan, useDaftarDitahan, useUbahDitahan } from "../komponen/DaftarDitahan.tsx";
import { PesanKasirPenuh, usePenolakanKasir } from "../komponen/Kerangka.tsx";
import { SaringDaftar, TidakCocok } from "../komponen/SaringDaftar.tsx";
import { Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

/** [rev 3.56] Keyed by store: a switch reopens the screen empty, so no held cart, message or search of the other store stays. */
export function Ditahan() {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  return <DitahanToko key={tokoAktif.toko.id} toko={tokoAktif.toko.id} />;
}

function DitahanToko({ toko }: { toko: string }) {
  const { kasir, penuh: kasirPenuh, setPenuh: setKasirPenuh } = usePenolakanKasir();
  const navigate = useNavigate();
  const { daftar, pesan, setPesan, muat } = useDaftarDitahan(toko);
  const [cari, setCari] = useState("");
  // the request, its key and the refusals are the shared code (komponen/DaftarDitahan.tsx), also used by the list inside Kasir
  const { ubah, tolak } = useUbahDitahan({
    toko, kasir, muat, setPesan, setPenuh: setKasirPenuh,
    serahkan: (keranjang, t) => navigate("/kasir", { state: { keranjang, toko: t } }),
  });

  const tampil = saring(daftar ?? [], cari, (d) => [d.namaTahan, waktuTampil(d.dibuatPada), d.dibuatPada.slice(0, 10), `${jumlahBarisDitahan(d)} baris`]);
  return (
    <div className="max-w-5xl">
      <Judul kanan={<Tombol varian="kedua" onClick={muat}>Muat ulang</Tombol>}>Nota ditahan</Judul>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      <PesanTolak jawaban={tolak} />
      {kasirPenuh ? <PesanKasirPenuh /> : null}
      {daftar?.length ? <SaringDaftar nilai={cari} ubah={setCari} placeholder="Cari nama atau waktu" hasil={{ tampil: tampil.length, total: daftar.length }} /> : null}
      {daftar?.length === 0 ? <p className="text-slate-400">Tidak ada nota ditahan</p> : null}
      {!!daftar?.length && !tampil.length ? <TidakCocok onHapus={() => setCari("")} /> : null}
      <ul className="flex flex-col gap-2">
        {tampil.map((d) => (
          <li key={d.id} className="flex items-center gap-2 rounded bg-white p-3">
            <IsiBarisDitahan d={d} />
            <Tombol disabled={kasir.serah} onClick={() => ubah(d, "dilanjutkan")}>Lanjutkan</Tombol>
            <Tombol varian="kedua" disabled={kasir.serah} onClick={() => ubah(d, "dibuang")}>Buang</Tombol>
          </li>
        ))}
      </ul>
    </div>
  );
}
