// Bayar tempo: a later payment of a tempo nota (or an opening receivable) by cash or transfer, with a
// kwitansi. Only the store in the top bar: its customers, its receivables, its drawer.
// One request key per payment (useNiat): kept after a refusal (the form may be edited and sent again), ended at ok. When the
// outcome is unknown the payment is FROZEN with its key: the amount, the bill, the method and the customer cannot change what
// is sent; only "Kirim ulang" (the same request) or "Periksa" (what the database stored under the key) is possible.
import type { Jawaban, Kwitansi } from "@pos/kontrak";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import type { PelangganToko, Tagihan } from "../data/jenis.ts";
import { rupiah, tanggalTampil } from "../data/waktu.ts";
import { useBaca } from "../komponen/kirim.ts";
import { type HasilTulis, sebutTokoNiat, useNiat } from "../komponen/niat.ts";
import { InputUang, Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

type DataBayar = { pembayaran: { id: string; sisa_sesudah: number }; kwitansi?: Kwitansi };
const NAMA = "bayar";

export function Tempo() {
  const { adapter, saya, tokoAktif, perangkat, aturCetakan } = useApp();
  const baca = useBaca();
  const navigate = useNavigate();
  const toko = tokoAktif?.toko ?? null;
  const niat = useNiat(toko?.id ?? "");
  const [cari, setCari] = useState("");
  const [daftar, setDaftar] = useState<PelangganToko[]>([]);
  const [pelanggan, setPelanggan] = useState<PelangganToko | null>(null);
  const [tagihan, setTagihan] = useState<Tagihan[] | null>(null);
  const [pilih, setPilih] = useState<Tagihan | null>(null);
  const [metode, setMetode] = useState<"tunai" | "transfer">("tunai");
  const [jumlah, setJumlah] = useState(0);
  const [diterima, setDiterima] = useState(0);
  const [referensi, setReferensi] = useState("");
  const [pesan, setPesan] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);

  // The store shown now: an answer asked for another store is dropped when it lands.
  const tokoKini = useRef(toko?.id ?? null);
  const kosongkanPilihan = () => {
    setPelanggan(null);
    setTagihan(null);
    setPilih(null);
    setJumlah(0);
    setDiterima(0);
  };
  // A switch leaves no customer, bill or amount of the other store on screen. A frozen payment keeps its form (it belongs to
  // the store it was made in; its banner names that store) and is cleared when it ends.
  useEffect(() => {
    tokoKini.current = toko?.id ?? null;
    setDaftar([]);
    if (niat.tidakPasti(NAMA)) return;
    kosongkanPilihan();
    setPesan(null);
    setTolak(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toko?.id]);

  useEffect(() => {
    if (!toko) return;
    const t = setTimeout(() => {
      void baca(() => adapter.daftarPelanggan(toko.id, cari, 20, 0)).then((h) => h.ok && tokoKini.current === toko.id && setDaftar(h.nilai.filter((p) => p.tempoAktif || p.saldoTempo > 0)));
    }, 150);
    return () => clearTimeout(t);
  }, [adapter, baca, toko, cari]);

  const bukaPelanggan = async (p: PelangganToko) => {
    if (!toko) return;
    setPelanggan(p);
    setPilih(null);
    const h = await baca(() => adapter.tagihanPelanggan(toko.id, p.pelangganId));
    if (tokoKini.current !== toko.id) return;
    if (h.ok) setTagihan(h.nilai);
    else setPesan(h.pesan);
  };

  /** The payment is done (the answer is ok, from the send or from Periksa): its key ends here. */
  const selesai = (jawaban: Jawaban<DataBayar>) => {
    // read before the intent ends; the store shown now is the ref (this closure may be older than a switch)
    const tokoNiat = niat.tokoNiat(NAMA);
    const tokoSebut = sebutTokoNiat(tokoNiat, tokoKini.current, saya?.keanggotaan);
    niat.selesai(NAMA);
    // a payment of the other store is done: its customer and bill do not stay under this store
    if (tokoNiat !== tokoKini.current) kosongkanPilihan();
    // [rev 3.7] the kwitansi is the answer's own (the database's snapshot, time and number), printed through
    // kontrak's kwitansiUntukCetak like every reprint from the print list (1.6)
    const d = jawaban.data;
    if (!d) return;
    if (!d.kwitansi) return setPesan(`Pembayaran tersimpan, sisa ${rupiah(d.pembayaran.sisa_sesudah)}${tokoSebut}`);
    aturCetakan({ jenis: "kwitansi", kwitansi: d.kwitansi, salinan: 1, kembaliKe: "/tempo" });
    navigate("/cetak");
  };

  const urus = (h: HasilTulis<DataBayar>) => {
    if (h.jenis === "ok") selesai(h.jawaban);
    else if (h.jenis === "tolak") setTolak(h.jawaban);
    else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
    // "periksa": the payment is frozen; the banner offers the same request again
  };

  const bayar = async () => {
    if (!toko || !pilih) return;
    setTolak(null);
    setPesan(null);
    if (jumlah <= 0 || jumlah > pilih.sisa) return setPesan(`Jumlah 1 sampai ${rupiah(pilih.sisa)}`);
    if (metode === "tunai" && diterima && diterima < jumlah) return setPesan("Uang kurang");
    if (metode === "transfer" && !referensi.trim()) return setPesan("Isi referensi transfer");
    urus(await niat.tulis<DataBayar>(NAMA, "terima_pembayaran_tempo", {
      versi: 1, ...(pilih.notaId ? { nota_id: pilih.notaId } : { piutang_awal_id: pilih.piutangAwalId }),
      metode, jumlah, uang_diterima: metode === "tunai" ? diterima || jumlah : null, referensi: metode === "transfer" ? referensi.trim() : null,
      minta_cetak: perangkat !== "PC kasir", perangkat,
    }, `${pilih.nomor} ${rupiah(jumlah)}${metode === "transfer" ? " (transfer)" : " (tunai)"}`));
  };

  const ulang = async () => {
    setPesan(null);
    setTolak(null);
    urus(await niat.ulang<DataBayar>(NAMA, "terima_pembayaran_tempo"));
  };
  /** After an unknown outcome: what the database stored under the kept key (only an ok answer counts as arrived). */
  const periksa = async () => {
    setPesan(null);
    setTolak(null);
    try {
      const j = (await niat.periksa(NAMA)) as Jawaban<DataBayar> | null | "sibuk";
      // a send is on its way (the buttons are off then): nothing is asked, nothing is said
      if (j === "sibuk") return;
      if (j?.data) return selesai(j);
      setPesan("Belum tercatat di server. Aman dikirim ulang (permintaan yang sama).");
    } catch {
      setPesan("Tidak ada koneksi");
    }
  };

  const beku = niat.tidakPasti(NAMA);
  const kunciForm = beku || niat.sibuk;

  if (!toko) return null;
  return (
    <div className="grid max-w-5xl gap-4 md:grid-cols-2">
      <section className="rounded bg-white p-3">
        <Judul>Bayar tempo</Judul>
        <input aria-label="Cari pelanggan" placeholder="Cari pelanggan" className="mb-2 w-full rounded border px-2 py-1" value={cari} onChange={(e) => setCari(e.target.value)} />
        <ul>
          {daftar.map((p) => (
            <li key={p.pelangganId}>
              <button type="button" className={`w-full px-2 py-1 text-left hover:bg-blue-50 ${pelanggan?.pelangganId === p.pelangganId ? "bg-blue-100" : ""}`} disabled={kunciForm} onClick={() => bukaPelanggan(p)}>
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
                disabled={kunciForm} onClick={() => { setPilih(t); setJumlah(t.sisa); setDiterima(0); }}>
                <span>{t.nomor} · {tanggalTampil(t.tanggal)} · jatuh tempo {tanggalTampil(t.jatuhTempo)}</span><b>{rupiah(t.sisa)}</b>
              </button>
            </li>
          ))}
        </ul>
        {beku ? (
          <div className="mt-3">
            <PesanInfo warna="kuning">
              <div className="mb-1 font-semibold">Pembayaran: {niat.tampilnya(NAMA) as string}{sebutTokoNiat(niat.tokoNiat(NAMA), toko.id, saya?.keanggotaan)}</div>
              {niat.sibuk
                ? <div>Permintaan sebelumnya masih dikirim. Tunggu sebentar.</div>
                : <div>Pengiriman belum pasti: tidak ada koneksi atau jawaban tidak sampai. Isian dikunci. Kirim ulang permintaan yang sama, atau periksa apakah pembayaran sudah tercatat.</div>}
              <div className="mt-2 flex gap-2">
                <Tombol disabled={niat.sibuk} onClick={() => void ulang()}>Kirim ulang</Tombol>
                <Tombol varian="kedua" disabled={niat.sibuk} onClick={() => void periksa()}>Periksa</Tombol>
              </div>
            </PesanInfo>
          </div>
        ) : null}
        {!pilih && pesan ? <div className="mt-3"><PesanInfo warna="kuning">{pesan}</PesanInfo></div> : null}
        {pilih ? (
          <div className="mt-3 flex flex-col gap-2 border-t pt-2">
            <div className="flex gap-2">
              <Tombol varian={metode === "tunai" ? "utama" : "kedua"} disabled={kunciForm} onClick={() => setMetode("tunai")}>Tunai</Tombol>
              <Tombol varian={metode === "transfer" ? "utama" : "kedua"} disabled={!toko.transferAktif || kunciForm} onClick={() => setMetode("transfer")}>Transfer</Tombol>
            </div>
            <InputUang id="jumlah-bayar" label="Jumlah dibayar" nilai={jumlah} ubah={setJumlah} disabled={kunciForm} />
            {metode === "tunai" ? <>
              <InputUang id="uang-diterima-tempo" label="Uang diterima" nilai={diterima} ubah={setDiterima} disabled={kunciForm} />
              <p className="text-sm">Kembali <b>{diterima ? rupiah(diterima - jumlah) : "-"}</b></p>
            </> : <label className="text-sm">Referensi <input aria-label="Referensi transfer" disabled={kunciForm} className="w-full rounded border px-2 py-1" value={referensi} onChange={(e) => setReferensi(e.target.value)} /></label>}
            {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
            <PesanTolak jawaban={tolak} />
            {beku ? null : <Tombol disabled={niat.sibuk} onClick={bayar}>Bayar</Tombol>}
          </div>
        ) : null}
      </section>
    </div>
  );
}
