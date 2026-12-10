// Tugas Coretax (owner only; decision 299, TugasCoretax): the faktur pajak notas whose Coretax record still needs the owner's work after a
// Koreksi or a Batalkan. The faktur itself is made in Coretax, outside this app; here the owner types back what Coretax gave (Catat Coretax).
// Open or done, and what is to be done ("perlu_pengganti" or "perlu_pembatalan"), come from the database as they are: nothing is worked out here.
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { kerjaanTugas } from "../data/coretax.ts";
import type { TugasCoretax as Tugas } from "../data/jenis.ts";
import { rupiah, tanggalTampil, waktuTampil } from "../data/waktu.ts";
import { CatatCoretax } from "../komponen/CatatCoretax.tsx";
import { useBaca } from "../komponen/kirim.ts";
import { Judul, PesanInfo, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

/** Tasks asked per read (the first page and each "Muat lagi"). */
export const HALAMAN_TUGAS = 50;
const PILIHAN = [
  { nilai: "belum", label: "Belum selesai", selesai: false },
  { nilai: "selesai", label: "Selesai", selesai: true },
  { nilai: "semua", label: "Semua", selesai: null },
] as const;
type Pilih = (typeof PILIHAN)[number]["nilai"];

export function TugasCoretax() {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  if (tokoAktif.peran !== "pemilik") return <PesanInfo warna="kuning">Tugas Coretax hanya untuk pemilik.</PesanInfo>;
  return <TugasToko key={tokoAktif.toko.id} toko={tokoAktif.toko.id} />;
}

function TugasToko({ toko }: { toko: string }) {
  const { adapter } = useApp();
  const baca = useBaca();
  const [pilih, setPilih] = useState<Pilih>("belum");
  const [baris, setBaris] = useState<Tugas[] | null>(null);
  const [adaLagi, setAdaLagi] = useState(false);
  const [pesan, setPesan] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [memuatLagi, setMemuatLagi] = useState(false);
  /** the form: the nota to record (the task's target), and the status it starts with */
  const [form, setForm] = useState<{ nota: { id: string; nomor: string; tanggal: string }; statusAwal: string } | null>(null);
  const minta = useRef(0);
  const selesai = PILIHAN.find((p) => p.nilai === pilih)!.selesai;

  const muat = useCallback(async () => {
    const n = ++minta.current;
    setAdaLagi(false);
    setPesan(null);
    const h = await baca(() => adapter.tugasCoretax(toko, selesai, HALAMAN_TUGAS, 0));
    if (n !== minta.current) return;
    if (h.ok) { setBaris(h.nilai); setAdaLagi(h.nilai.length >= HALAMAN_TUGAS); }
    else { setBaris(null); setPesan(h.pesan); }
  }, [adapter, baca, toko, selesai]);
  useEffect(() => { void muat(); }, [muat]);

  const muatLagi = async () => {
    if (!baris || memuatLagi) return;
    const n = minta.current;
    setMemuatLagi(true);
    const h = await baca(() => adapter.tugasCoretax(toko, selesai, HALAMAN_TUGAS, baris.length));
    if (n !== minta.current) return;
    setMemuatLagi(false);
    if (!h.ok) { setPesan(h.pesan); return; }
    // a task that shifted into this page because another changed meanwhile must not show twice
    setBaris((lama) => {
      const ada = new Set((lama ?? []).map((x) => x.tugasId));
      return [...(lama ?? []), ...h.nilai.filter((x) => !ada.has(x.tugasId))];
    });
    setAdaLagi(h.nilai.length >= HALAMAN_TUGAS);
  };

  /** The row's action: the form on the target nota (its date is needed for the date check, so the nota is read first). */
  const bukaForm = async (t: Tugas) => {
    if (!t.notaTujuanId) return;
    setInfo(null);
    const h = await baca(() => adapter.notaById(toko, t.notaTujuanId!));
    if (!h.ok) return setPesan(h.pesan);
    if (!h.nilai) return setPesan("Nota tidak ditemukan");
    setPesan(null);
    setForm({ nota: { id: h.nilai.id, nomor: h.nilai.nomor, tanggal: h.nilai.tanggal }, statusAwal: t.jenisEfektif === "perlu_pembatalan" ? "dibatalkan" : "" });
  };

  return (
    <div className="max-w-6xl">
      <Judul kanan={<Tombol varian="kedua" onClick={() => void muat()}>Muat ulang</Tombol>}>Tugas Coretax</Judul>
      <p className="mb-2 text-sm text-slate-600">Faktur pajak yang berubah setelah dicatat di Coretax. Faktur dibuat atau dibatalkan di Coretax; di sini Anda mencatat nomor, tanggal dan statusnya.</p>
      <div role="group" aria-label="Tampilkan tugas" className="mb-2 flex gap-2">
        {PILIHAN.map((p) => <Tombol key={p.nilai} varian={pilih === p.nilai ? "pilih" : "kedua"} aria-pressed={pilih === p.nilai} onClick={() => setPilih(p.nilai)}>{p.label}</Tombol>)}
      </div>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {info ? <PesanInfo warna="hijau">{info}</PesanInfo> : null}
      <div className="overflow-x-auto rounded bg-white">
        <table className="tabel-daftar w-full text-sm" aria-label="Daftar tugas Coretax">
          <thead><tr className="border-b text-left"><th>Nota</th><th>Tanggal</th><th>Pembeli</th><th className="text-right">Total</th><th>Yang perlu dilakukan</th><th>Catatan Coretax terakhir</th><th /></tr></thead>
          <tbody>
            {(baris ?? []).map((t) => (
              <tr key={t.tugasId} className="border-b align-top" data-testid={`tugas-${t.tugasId}`} data-selesai={t.selesai ? "ya" : "tidak"}>
                <td className="whitespace-nowrap font-mono"><Link className="underline" to={`/riwayat?nota=${encodeURIComponent(t.nomor)}`}>{t.nomor}</Link></td>
                <td className="whitespace-nowrap">{tanggalTampil(t.tanggal)}</td>
                <td>{t.pembeliNama}</td>
                <td className="whitespace-nowrap text-right">{rupiah(t.total)}</td>
                <td>
                  {kerjaanTugas(t)}
                  {t.selesai ? <div className="text-xs text-green-800">Selesai {waktuTampil(t.selesaiPada)}</div> : null}
                </td>
                <td>{t.coretaxNomor ? <><span className="font-mono">{t.coretaxNomor}</span> · {tanggalTampil(t.coretaxTanggal)} · {t.coretaxStatus}</> : <span className="text-slate-500">Belum ada</span>}</td>
                <td>{t.selesai ? null : <Tombol varian="kedua" disabled={!t.notaTujuanId} aria-label={`Catat Coretax ${t.notaTujuanNomor ?? t.nomor}`} onClick={() => void bukaForm(t)}>Catat Coretax</Tombol>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {baris?.length === 0 ? <p className="p-4 text-center text-slate-400">{pilih === "belum" ? "Tidak ada tugas Coretax yang belum selesai" : pilih === "selesai" ? "Belum ada tugas Coretax yang selesai" : "Belum ada tugas Coretax"}</p> : null}
      {adaLagi ? <div className="mt-2"><Tombol varian="kedua" disabled={memuatLagi} onClick={() => void muatLagi()}>Muat lagi</Tombol></div> : null}
      {form ? (
        <CatatCoretax key={form.nota.id} toko={toko} nota={form.nota} statusAwal={form.statusAwal} onTutup={() => setForm(null)}
          onSelesai={(_j, n) => { setForm(null); setInfo(`Catatan Coretax nota ${n.nomor} disimpan`); void muat(); }} />
      ) : null}
    </div>
  );
}
