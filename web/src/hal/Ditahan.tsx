// Nota ditahan (held carts): a cart put aside at the counter. "Lanjutkan" puts it back into Kasir (a new
// key; prices are the catalogue's of now), "Buang" drops it. A held cart is not a sale and has no number.
import type { Jawaban } from "@pos/kontrak";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import type { NotaDitahan } from "../data/jenis.ts";
import { kunciBaru } from "../data/kirim.ts";
import { saring } from "../data/saring.ts";
import { waktuTampil } from "../data/waktu.ts";
import { PesanKasirPenuh, usePenolakanKasir } from "../komponen/Kerangka.tsx";
import { useBaca, useKirim } from "../komponen/kirim.ts";
import { SaringDaftar, TidakCocok } from "../komponen/SaringDaftar.tsx";
import { Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

export function Ditahan() {
  const { adapter, tokoAktif } = useApp();
  const baca = useBaca();
  const kirim = useKirim();
  const { kasir, penuh: kasirPenuh, setPenuh: setKasirPenuh } = usePenolakanKasir();
  const sedang = useRef(false);   // a press is being answered (the state below is one render late)
  const navigate = useNavigate();
  const toko = tokoAktif?.toko.id ?? null;
  const [daftar, setDaftar] = useState<NotaDitahan[] | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [cari, setCari] = useState("");

  const muat = useCallback(async () => {
    if (!toko) return;
    const h = await baca(() => adapter.notaDitahan(toko));
    if (h.ok) setDaftar(h.nilai);
    else setPesan(h.pesan);
  }, [adapter, baca, toko]);
  useEffect(() => { void muat(); }, [muat]);

  const ubah = async (d: NotaDitahan, status: "dilanjutkan" | "dibuang") => {
    if (!toko || sedang.current || kasir.serah) return;
    setTolak(null);
    setKasirPenuh(false);
    // Kasir still holds work: the held cart is not taken (lanjutkan_nota_ditahan would use it up), so nothing is lost here
    if (status === "dilanjutkan" && kasir.belumSelesai) { setKasirPenuh(true); return; }
    // Kasir is free now and is reserved until the request has ended: nothing can be put into it meanwhile, so the cart that is used up
    // here always has an empty Kasir to land in. A refusal or failure releases it; on success Kerangka does once Kasir has taken the cart.
    sedang.current = true;
    const reservasi = status === "dilanjutkan";
    if (reservasi) kasir.setSerah(true);
    let diserahkan = false;
    try {
      const h = await kirim<{ nota_ditahan: { keranjang?: Record<string, unknown> } }>("lanjutkan_nota_ditahan", toko, kunciBaru(), { versi: 1, nota_ditahan_id: d.id, status });
      if (h.jenis === "jawaban" && h.jawaban.ok) {
        if (status === "dilanjutkan") {
          diserahkan = true;
          navigate("/kasir", { state: { keranjang: h.jawaban.data?.nota_ditahan.keranjang ?? d.muatan, toko } });
        } else void muat();
      } else if (h.jenis === "jawaban") setTolak(h.jawaban);
      else setPesan("Tidak ada koneksi");
    } finally {
      sedang.current = false;
      if (reservasi && !diserahkan) kasir.setSerah(false);
    }
  };

  if (!toko) return null;
  const jumlahBaris = (d: NotaDitahan) => ((d.muatan.baris as unknown[]) ?? []).length;
  const tampil = saring(daftar ?? [], cari, (d) => [d.namaTahan, waktuTampil(d.dibuatPada), d.dibuatPada.slice(0, 10), `${jumlahBaris(d)} baris`]);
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
            <div className="flex-1">
              <div className="font-semibold">{d.namaTahan}</div>
              <div className="text-xs text-slate-500">{waktuTampil(d.dibuatPada)} · {jumlahBaris(d)} baris</div>
            </div>
            <Tombol disabled={kasir.serah} onClick={() => ubah(d, "dilanjutkan")}>Lanjutkan</Tombol>
            <Tombol varian="kedua" disabled={kasir.serah} onClick={() => ubah(d, "dibuang")}>Buang</Tombol>
          </li>
        ))}
      </ul>
    </div>
  );
}
