// Daftar cetak (print list) on the counter PC: notas, kwitansi and closing summaries that a phone or
// tablet asked to print. Polled every 10 s while visible; after printing the PC marks the item done.
import type { Jawaban } from "@pos/kontrak";
import { useCallback, useEffect, useRef, useState } from "react";
import { kwitansiUntukCetak, notaUntukCetak } from "../data/cetak.ts";
import type { AntrianCetak as A } from "../data/jenis.ts";
import { kunciBaru } from "../data/kirim.ts";
import { saring } from "../data/saring.ts";
import { waktuTampil } from "../data/waktu.ts";
import { fontMerekSiap, Kertas, KertasKwitansi } from "../komponen/Kertas.tsx";
import { useBaca, useKirim } from "../komponen/kirim.ts";
import { SaringDaftar, TidakCocok } from "../komponen/SaringDaftar.tsx";
import { Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

export function AntrianCetak() {
  const { adapter, tokoAktif } = useApp();
  const baca = useBaca();
  const kirim = useKirim();
  const toko = tokoAktif?.toko.id ?? null;
  const [daftar, setDaftar] = useState<A[] | null>(null);
  const [cetak, setCetak] = useState<A | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [cari, setCari] = useState("");

  const muat = useCallback(async () => {
    if (!toko) return;
    const h = await baca(() => adapter.antrianCetak(toko));
    if (h.ok) setDaftar(h.nilai);
    else setPesan(h.pesan);
  }, [adapter, baca, toko]);
  useEffect(() => {
    void muat();
    const t = setInterval(() => { if (document.visibilityState === "visible") void muat(); }, 10_000);
    return () => clearInterval(t);
  }, [muat]);

  // [rev 3.56] a row is marked once: its buttons are still there while the answer is awaited and until the list is read again
  const ditandai = useRef(new Set<string>());
  const tandai = async (a: A, status: "dicetak" | "dibatalkan") => {
    if (!toko || ditandai.current.has(a.id)) return;
    ditandai.current.add(a.id);
    const h = await kirim("tandai_cetak", toko, kunciBaru(), { versi: 1, antrian_cetak_id: a.id, status });
    if (h.jenis !== "jawaban" || !h.jawaban.ok) ditandai.current.delete(a.id);
    if (h.jenis === "jawaban" && !h.jawaban.ok) setTolak(h.jawaban);
    setCetak(null);
    void muat();
  };

  if (!toko) return null;
  // [rev 3.13] a document with the store's brand waits for the brand font before the print dialog
  const merekDari = (a: A) => a.nota?.toko.merek ?? a.kwitansi?.toko.merek ?? null;
  const isi = (a: A) => a.nota ? Array.from({ length: a.salinan }, (_, i) => <Kertas key={i} c={notaUntukCetak(a.nota!)} />)
    : a.kwitansi ? <KertasKwitansi c={kwitansiUntukCetak(a.kwitansi)} /> : <p>Ringkasan kas: buka Kas harian untuk cetak.</p>;
  const tampil = saring(daftar ?? [], cari, (a) => [a.jenisDokumen, a.nota?.nomor ?? a.kwitansi?.nomor, a.cetakUlang ? "cetak ulang" : null, a.perangkat, waktuTampil(a.dimintaPada), `${a.salinan} salinan`]);
  return (
    <div>
      <div className="jangan-cetak">
        <Judul kanan={<Tombol varian="kedua" onClick={muat}>Muat ulang</Tombol>}>Daftar cetak</Judul>
        {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
        <PesanTolak jawaban={tolak} />
        {daftar?.length ? <SaringDaftar nilai={cari} ubah={setCari} placeholder="Cari jenis, nomor, perangkat, waktu" hasil={{ tampil: tampil.length, total: daftar.length }} /> : null}
        {daftar?.length === 0 ? <p className="text-slate-400">Daftar cetak kosong</p> : null}
        {!!daftar?.length && !tampil.length ? <TidakCocok onHapus={() => setCari("")} /> : null}
        <ul className="flex flex-col gap-2">
          {tampil.map((a) => (
            <li key={a.id} className="flex items-center gap-2 rounded bg-white p-2">
              <div className="flex-1">
                <b>{a.jenisDokumen}</b> {a.nota?.nomor ?? a.kwitansi?.nomor ?? ""} {a.cetakUlang ? "(cetak ulang)" : ""}
                <div className="text-xs text-slate-500">{a.perangkat ?? ""} · {waktuTampil(a.dimintaPada)} · {a.salinan} salinan</div>
              </div>
              <Tombol onClick={() => { setCetak(a); setTimeout(() => void fontMerekSiap(merekDari(a)).then(() => window.print()), 200); }}>Cetak</Tombol>
              <Tombol varian="kedua" onClick={() => tandai(a, "dibatalkan")}>Lewati</Tombol>
            </li>
          ))}
        </ul>
        {cetak ? <div className="mt-3 flex gap-2"><Tombol onClick={() => tandai(cetak, "dicetak")}>Sudah tercetak</Tombol><Tombol varian="kedua" onClick={() => window.print()}>Cetak lagi</Tombol></div> : null}
      </div>
      {cetak ? <div className="mt-3 flex justify-center bg-white">{isi(cetak)}</div> : null}
    </div>
  );
}
