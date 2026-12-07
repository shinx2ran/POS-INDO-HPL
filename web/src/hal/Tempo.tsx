// Bayar tempo: a later payment of a tempo nota (or an opening receivable) by cash or transfer, with a
// kwitansi. Only the store in the top bar: its customers, its receivables, its drawer.
import type { Jawaban, Kwitansi } from "@pos/kontrak";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import type { PelangganToko, PembayaranKwitansi, Tagihan } from "../data/jenis.ts";
import { kunciBaru } from "../data/kirim.ts";
import { rupiah, tanggalTampil, tanggalWib } from "../data/waktu.ts";
import { useBaca, useKirim } from "../komponen/kirim.ts";
import { InputUang, Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

export function Tempo() {
  const { adapter, tokoAktif, saya, perangkat, aturCetakan } = useApp();
  const baca = useBaca();
  const kirim = useKirim();
  const navigate = useNavigate();
  const toko = tokoAktif?.toko ?? null;
  const [cari, setCari] = useState("");
  const [daftar, setDaftar] = useState<PelangganToko[]>([]);
  const [pelanggan, setPelanggan] = useState<PelangganToko | null>(null);
  const [tagihan, setTagihan] = useState<Tagihan[] | null>(null);
  const [pilih, setPilih] = useState<Tagihan | null>(null);
  const [metode, setMetode] = useState<"tunai" | "transfer">("tunai");
  const [jumlah, setJumlah] = useState(0);
  const [diterima, setDiterima] = useState(0);
  const [referensi, setReferensi] = useState("");
  const [kunci, setKunci] = useState(kunciBaru);
  const [pesan, setPesan] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);

  useEffect(() => {
    if (!toko) return;
    const t = setTimeout(() => {
      void baca(() => adapter.daftarPelanggan(toko.id, cari, 20, 0)).then((h) => h.ok && setDaftar(h.nilai.filter((p) => p.tempoAktif || p.saldoTempo > 0)));
    }, 150);
    return () => clearTimeout(t);
  }, [adapter, baca, toko, cari]);

  const bukaPelanggan = async (p: PelangganToko) => {
    if (!toko) return;
    setPelanggan(p);
    setPilih(null);
    const h = await baca(() => adapter.tagihanPelanggan(toko.id, p.pelangganId));
    if (h.ok) setTagihan(h.nilai);
    else setPesan(h.pesan);
  };

  const bayar = async () => {
    if (!toko || !pilih) return;
    setTolak(null);
    setPesan(null);
    if (jumlah <= 0 || jumlah > pilih.sisa) return setPesan(`Jumlah 1 sampai ${rupiah(pilih.sisa)}`);
    if (metode === "tunai" && diterima && diterima < jumlah) return setPesan("Uang kurang");
    if (metode === "transfer" && !referensi.trim()) return setPesan("Isi referensi transfer");
    const h = await kirim<{ pembayaran: { id: string; sisa_sesudah: number }; kwitansi?: Kwitansi }>("terima_pembayaran_tempo", toko.id, kunci, {
      versi: 1, ...(pilih.notaId ? { nota_id: pilih.notaId } : { piutang_awal_id: pilih.piutangAwalId }),
      metode, jumlah, uang_diterima: metode === "tunai" ? diterima || jumlah : null, referensi: metode === "transfer" ? referensi.trim() : null,
      minta_cetak: perangkat !== "PC kasir", perangkat,
    });
    if (h.jenis === "jawaban" && h.jawaban.ok && h.jawaban.data) {
      const d = h.jawaban.data.pembayaran;
      const kw = h.jawaban.data.kwitansi;
      const terima = metode === "tunai" ? diterima || jumlah : null;
      // The kwitansi comes from the answer's `kwitansi` (the database's own snapshot, time and number).
      // [Builder decision] Without it (the fake backend), it is laid out from the bill on screen.
      const k: PembayaranKwitansi = kw ? {
        id: kw.pembayaran_id, jenis: "pelunasan", metode: kw.metode, jumlah: kw.jumlah, uangDiterima: kw.uang_diterima, kembalian: kw.kembalian,
        referensi: kw.referensi, tanggal: kw.tanggal, waktu: kw.waktu, kasirNama: kw.kasir_nama, notaNomor: kw.nota_id ? kw.nomor : null,
        piutangNomor: kw.piutang_awal_id ? kw.nomor : null, pelangganNama: kw.pembeli_nama, sisaSesudah: kw.sisa_sesudah, tokoNamaNota: kw.toko.nama_nota,
      } : {
        id: d.id, jenis: "pelunasan", metode, jumlah, uangDiterima: terima, kembalian: terima === null ? null : terima - jumlah,
        referensi: metode === "transfer" ? referensi.trim() : null, tanggal: tanggalWib(new Date()), waktu: new Date().toISOString(),
        kasirNama: saya?.nama ?? "", notaNomor: pilih.notaId ? pilih.nomor : null, piutangNomor: pilih.piutangAwalId ? pilih.nomor : null,
        pelangganNama: pelanggan?.nama ?? null, sisaSesudah: d.sisa_sesudah, tokoNamaNota: toko.namaNota,
      };
      setKunci(kunciBaru());
      aturCetakan({ jenis: "kwitansi", pembayaran: k, kwitansi: kw ?? null, salinan: 1, kembaliKe: "/tempo" });
      navigate("/cetak");
    } else if (h.jenis === "jawaban") setTolak(h.jawaban);
    else setPesan(h.jenis === "masuk_ulang" ? "Masuk ulang" : "Periksa nota ini: hasil belum diketahui, tekan Bayar lagi (kunci yang sama).");
  };

  if (!toko) return null;
  return (
    <div className="grid max-w-5xl gap-4 md:grid-cols-2">
      <section className="rounded bg-white p-3">
        <Judul>Bayar tempo</Judul>
        <input aria-label="Cari pelanggan" placeholder="Cari pelanggan" className="mb-2 w-full rounded border px-2 py-1" value={cari} onChange={(e) => setCari(e.target.value)} />
        <ul>
          {daftar.map((p) => (
            <li key={p.pelangganId}>
              <button type="button" className={`w-full px-2 py-1 text-left hover:bg-blue-50 ${pelanggan?.pelangganId === p.pelangganId ? "bg-blue-100" : ""}`} onClick={() => bukaPelanggan(p)}>
                {p.nama} <span className="text-xs text-slate-500">{p.kode} · saldo {rupiah(p.saldoTempo)}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section className="rounded bg-white p-3">
        {pelanggan ? <h2 className="font-semibold">{pelanggan.nama}</h2> : <p className="text-slate-400">Pilih pelanggan</p>}
        {tagihan?.length === 0 ? <p className="text-slate-500">Tidak ada tagihan</p> : null}
        <ul aria-label="Tagihan">
          {tagihan?.map((t) => (
            <li key={t.notaId ?? t.piutangAwalId}>
              <button type="button" className={`flex w-full justify-between px-2 py-1 text-left hover:bg-blue-50 ${pilih === t ? "bg-blue-100" : ""} ${t.lewat ? "text-red-700" : ""}`}
                onClick={() => { setPilih(t); setJumlah(t.sisa); setDiterima(0); setKunci(kunciBaru()); }}>
                <span>{t.nomor} · {tanggalTampil(t.tanggal)} · jatuh tempo {tanggalTampil(t.jatuhTempo)}</span><b>{rupiah(t.sisa)}</b>
              </button>
            </li>
          ))}
        </ul>
        {pilih ? (
          <div className="mt-3 flex flex-col gap-2 border-t pt-2">
            <div className="flex gap-2">
              <Tombol varian={metode === "tunai" ? "utama" : "kedua"} onClick={() => setMetode("tunai")}>Tunai</Tombol>
              <Tombol varian={metode === "transfer" ? "utama" : "kedua"} disabled={!toko.transferAktif} onClick={() => setMetode("transfer")}>Transfer</Tombol>
            </div>
            <InputUang id="jumlah-bayar" label="Jumlah dibayar" nilai={jumlah} ubah={(n) => { setJumlah(n); setKunci(kunciBaru()); }} />
            {metode === "tunai" ? <>
              <InputUang id="uang-diterima-tempo" label="Uang diterima" nilai={diterima} ubah={setDiterima} />
              <p className="text-sm">Kembali <b>{diterima ? rupiah(diterima - jumlah) : "-"}</b></p>
            </> : <label className="text-sm">Referensi <input aria-label="Referensi transfer" className="w-full rounded border px-2 py-1" value={referensi} onChange={(e) => setReferensi(e.target.value)} /></label>}
            {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
            <PesanTolak jawaban={tolak} />
            <Tombol onClick={bayar}>Bayar</Tombol>
          </div>
        ) : null}
      </section>
    </div>
  );
}
