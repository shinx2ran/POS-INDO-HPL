// Bayar tempo: a later payment of a tempo nota (or an opening receivable) by cash or transfer, with a
// kwitansi. Only the store in the top bar: its customers, its receivables, its drawer. The screen is keyed by store (a switch
// reopens it empty), and the top bar does not allow a switch while a payment is frozen or on its way (komponen/niat.ts).
// One request key per payment (useNiat): kept after a refusal (for the same payment sent again), ended at ok. When the
// outcome is unknown the payment is FROZEN with its key: the amount, the bill, the method and the customer cannot change what
// is sent; only "Kirim ulang" (the same request) or "Periksa" (what the database stored under the key) is possible.
// The payment survives leaving the screen (useNiat `simpan`, as Penyesuaian does): it comes back frozen with the same key and a
// banner naming the customer, the bill, the amount and the method (the intent's display copy), and the top bar locks the store
// again. An ok that landed while the screen was closed is shown once when it is opened (decision 281).
// [rev 3.56] A refusal that landed meanwhile is told once too. From its ok on a payment is closed: Bayar sends nothing until the cashier
// starts a new one (another bill or customer, or the amount, method or reference edited), because a second partial payment by accident
// cannot be told from one on purpose. After a refusal only the very same payment goes under the kept key; any other gets its own.
// The list without a search is every (active) customer of the store who owes: the customers are read page by page, all of them,
// before any is shown (the balance is not something the read can filter on).
import type { Jawaban, Kwitansi } from "@pos/kontrak";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import type { PelangganToko, Tagihan } from "../data/jenis.ts";
import { rupiah, tanggalTampil } from "../data/waktu.ts";
import { useBaca } from "../komponen/kirim.ts";
import { type HasilTulis, useNiat } from "../komponen/niat.ts";
import { InputUang, Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

type DataBayar = { pembayaran: { id: string; sisa_sesudah: number }; kwitansi?: Kwitansi };
const NAMA = "bayar";
/** What a payment is for: the bill and the amount, as in the request. */
type Pokok = { nota_id?: unknown; piutang_awal_id?: unknown; jumlah?: unknown };
/** The display copy of a payment, kept with its intent. */
type Tampil = Pokok & { teks: string; pelanggan_id: string };
/** The display copy; one kept before [rev 3.56] is only its text. */
const bacaTampil = (x: unknown): Partial<Tampil> => (typeof x === "string" ? { teks: x } : x && typeof x === "object" ? x : {});
/** [rev 3.56] Whether a stored ok answer is this payment's: the same bill and the same amount (without a kwitansi, or in a copy of before, there is nothing to compare). */
const jawabanMilik = (jawaban: Jawaban<DataBayar>, p: Pokok): boolean => {
  const k = jawaban.data?.kwitansi;
  if (!k || p.jumlah === undefined) return true;
  return (k.nota_id ?? null) === (p.nota_id ?? null) && (k.piutang_awal_id ?? null) === (p.piutang_awal_id ?? null) && Number(k.jumlah) === Number(p.jumlah);
};
/** [rev 3.56] Whether two requests are the same payment: the bill (so also the customer), the amount, the method and the reference. The cash handed over is not part of it. */
const pembayaranSama = (a: Record<string, unknown>, b: Record<string, unknown>) =>
  ["nota_id", "piutang_awal_id", "jumlah", "metode", "referensi"].every((k) => (a[k] ?? null) === (b[k] ?? null));
/** The customers are read this many at a time. */
const HALAMAN_BACA = 500;

/** Keyed by store: a switch reopens the screen empty, so no customer, bill, amount, method or reference of the other store stays. */
export function Tempo() {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  return <TempoToko key={tokoAktif.toko.id} toko={tokoAktif.toko} />;
}

function TempoToko({ toko }: { toko: { id: string; transferAktif: boolean } }) {
  const { adapter, perangkat, aturCetakan } = useApp();
  const baca = useBaca();
  const navigate = useNavigate();
  const niat = useNiat(toko.id, { simpan: "tempo", tutupSetelahOk: true, simpanTolak: true });
  const [cari, setCari] = useState("");
  /** the customers read last, with the search text they answer; `galat`: that read failed, no row is kept */
  const [bacaan, setBacaan] = useState<{ cari: string; baris: PelangganToko[]; galat: string | null } | null>(null);
  const [pelanggan, setPelanggan] = useState<PelangganToko | null>(null);
  const [tagihan, setTagihan] = useState<Tagihan[] | null>(null);
  const [pilih, setPilih] = useState<Tagihan | null>(null);
  const [metode, setMetode] = useState<"tunai" | "transfer">("tunai");
  const [jumlah, setJumlah] = useState(0);
  const [diterima, setDiterima] = useState(0);
  const [referensi, setReferensi] = useState("");
  const [pesan, setPesan] = useState<string | null>(null);
  /** the refusal shown, with the display copy of the payment it answers; `lain`: no refusal, but the stored answer under this payment's key is that of another payment */
  const [tolak, setTolak] = useState<{ jawaban: Pick<Jawaban, "kode" | "pesan" | "ref_galat">; tampil: unknown; lain?: Kwitansi } | null>(null);
  /** the number of the last read of bills: only the newest one may fill the list */
  const bacaTagihan = useRef(0);

  useEffect(() => {
    let batal = false;
    const t = setTimeout(async () => {
      const semua: PelangganToko[] = [];
      for (let lewati = 0; ; lewati += HALAMAN_BACA) {
        const h = await baca(() => adapter.daftarPelanggan(toko.id, cari, HALAMAN_BACA, lewati));
        if (batal) return;
        // one failed page and no part of the list is shown (a missing row would read as "owes nothing")
        if (!h.ok) return setBacaan({ cari, baris: [], galat: h.pesan });
        semua.push(...h.nilai);
        if (h.nilai.length < HALAMAN_BACA) break;
      }
      // a search also finds a tempo customer who owes nothing (its bills say "Tidak ada tagihan")
      setBacaan({ cari, baris: semua.filter((p) => p.saldoTempo > 0 || (cari.trim() !== "" && p.tempoAktif)), galat: null });
    }, 150);
    return () => { batal = true; clearTimeout(t); };
  }, [adapter, baca, toko.id, cari]);
  const memuat = bacaan?.cari !== cari;

  const bukaPelanggan = async (p: PelangganToko) => {
    // [rev 3.56] the bills on screen are always those of the customer named above them: the list is emptied before the read (so
    // nothing can be chosen or paid until the answer is there), and an answer or error of an earlier tap is dropped
    const nomor = ++bacaTagihan.current;
    // a refusal names its payment; it stays when its customer is opened (again), not when the cashier moves on to another one
    // [rev 3.56] (told by the payment's own customer: after coming back to the screen no customer was open before)
    setTolak((t) => (t && bacaTampil(t.tampil).pelanggan_id === p.pelangganId ? t : null));
    niat.bukaLagi(NAMA);
    if (pelanggan && pelanggan.pelangganId !== p.pelangganId) {
      // [rev 3.56] a transfer reference typed for one customer never rides along on the next customer's payment
      setReferensi("");
      setMetode("tunai");
    }
    setPelanggan(p);
    setTagihan(null);
    setPilih(null);
    setPesan(null);
    const h = await baca(() => adapter.tagihanPelanggan(toko.id, p.pelangganId));
    if (nomor !== bacaTagihan.current) return;
    if (h.ok) setTagihan(h.nilai);
    else setPesan(h.pesan);
  };

  /** Show the ok answer of a payment (also one that landed while this screen was closed). */
  const tampilkanHasil = (jawaban: Jawaban<DataBayar>) => {
    // [rev 3.7] the kwitansi is the answer's own (the database's snapshot, time and number), printed through
    // kontrak's kwitansiUntukCetak like every reprint from the print list (1.6)
    const d = jawaban.data;
    if (!d) return;
    if (!d.kwitansi) return setPesan(`Pembayaran tersimpan, sisa ${rupiah(d.pembayaran.sisa_sesudah)}`);
    aturCetakan({ jenis: "kwitansi", kwitansi: d.kwitansi, salinan: 1, kembaliKe: "/tempo" });
    navigate("/cetak");
  };
  /** The payment is done (the answer is ok, from the send or from Periksa): its key ends here. */
  const selesai = (jawaban: Jawaban<DataBayar>) => {
    niat.selesai(NAMA);
    tampilkanHasil(jawaban);
  };
  /** [rev 3.56] The answer stored under this payment's key is that of another payment. A key belongs to one request, so this payment was not
   *  and will never be recorded under it: say so, show the payment, and let it be made again under a new key. */
  const bukanMilik = (jawaban: Jawaban<DataBayar>, tampil: unknown) =>
    setTolak({ jawaban: { kode: "KUNCI_SUDAH_DIPAKAI", pesan: "", ref_galat: null }, tampil, lain: jawaban.data!.kwitansi! });
  // an answer that arrived while this screen was closed (decision 281; [rev 3.56] also a refusal): shown once as a finished result, then dropped
  useEffect(() => {
    const x = niat.hasilTertunda(NAMA);
    if (!x) return;
    niat.buangHasilTertunda(NAMA);
    const j = x.jawaban as Jawaban<DataBayar>;
    if (x.tolak) setTolak({ jawaban: j, tampil: x.tampil });
    else if (!jawabanMilik(j, bacaTampil(x.tampil))) bukanMilik(j, x.tampil);
    else tampilkanHasil(j);
    // once, when the screen is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const urus = (h: HasilTulis<DataBayar>) => {
    if (h.jenis === "ok") selesai(h.jawaban);
    else if (h.jenis === "tolak") setTolak({ jawaban: h.jawaban, tampil: niat.tampilnya(NAMA) });
    else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
    // [rev 3.56] the key was used by another request: sending again can only say so again; what is stored under it tells which payment it was
    else if (h.jenis === "periksa" && h.kunciDipakai) void periksa();
    // "tertunda": the screen was left before the ok landed; the kwitansi is shown once when it is opened again (nothing here)
    // "periksa": the payment is frozen; the banner offers the same request again
  };

  const bayar = async () => {
    // [rev 3.56] a press right after the ok, before the kwitansi is on screen, is not a second payment
    if (!pilih || niat.tertutup(NAMA)) return;
    setTolak(null);
    setPesan(null);
    if (jumlah <= 0 || jumlah > pilih.sisa) return setPesan(`Jumlah 1 sampai ${rupiah(pilih.sisa)}`);
    if (metode === "tunai" && diterima && diterima < jumlah) return setPesan("Uang kurang");
    if (metode === "transfer" && !referensi.trim()) return setPesan("Isi referensi transfer");
    const muatan = {
      versi: 1, ...(pilih.notaId ? { nota_id: pilih.notaId } : { piutang_awal_id: pilih.piutangAwalId }),
      metode, jumlah, uang_diterima: metode === "tunai" ? diterima || jumlah : null, referensi: metode === "transfer" ? referensi.trim() : null,
      minta_cetak: perangkat !== "PC kasir", perangkat,
    };
    const tampil: Tampil = {
      teks: `${pelanggan ? `${pelanggan.nama}, ` : ""}${pilih.nomor} ${rupiah(jumlah)}${metode === "transfer" ? " (transfer)" : " (tunai)"}`,
      pelanggan_id: pilih.pelangganId, nota_id: pilih.notaId, piutang_awal_id: pilih.piutangAwalId, jumlah,
    };
    // [rev 3.56] the key kept after a refusal is only for the same payment again (a late try of it may still arrive under it); another
    // payment gets a new key
    const lama = niat.tertahan(NAMA);
    if (lama && !niat.tidakPasti(NAMA) && !niat.sibuk && !pembayaranSama(lama.muatan, muatan)) niat.selesai(NAMA);
    urus(await niat.tulis<DataBayar>(NAMA, "terima_pembayaran_tempo", muatan, tampil));
  };

  const ulang = async () => {
    if (niat.tertutup(NAMA)) return;
    setPesan(null);
    setTolak(null);
    urus(await niat.ulang<DataBayar>(NAMA, "terima_pembayaran_tempo"));
  };
  /** After an unknown outcome: what the database stored under the kept key (only an ok answer counts as arrived). */
  const periksa = async () => {
    if (niat.tertutup(NAMA)) return;
    setPesan(null);
    setTolak(null);
    const p = niat.tertahan(NAMA);
    const tampil = niat.tampilnya(NAMA);
    try {
      const j = (await niat.periksa(NAMA)) as Jawaban<DataBayar> | null | "sibuk";
      // a send is on its way (the buttons are off then): nothing is asked, nothing is said
      if (j === "sibuk") return;
      if (j?.data && p && !jawabanMilik(j, p.muatan)) {
        // the key is spent on the other payment: the frozen one ends here, and the next press of Bayar is a new payment
        niat.selesai(NAMA);
        niat.bukaLagi(NAMA);
        return bukanMilik(j, tampil);
      }
      if (j?.data) return selesai(j);
      setPesan("Belum tercatat di server. Aman dikirim ulang (permintaan yang sama).");
    } catch {
      setPesan("Tidak ada koneksi");
    }
  };

  const beku = niat.tidakPasti(NAMA);
  const kunciForm = beku || niat.sibuk;
  const gantiMetode = (m: "tunai" | "transfer") => {
    if (m !== metode) niat.bukaLagi(NAMA);
    setMetode(m);
  };
  const teksTolak = bacaTampil(tolak?.tampil).teks;

  return (
    <div className="max-w-5xl">
      <Judul>Bayar tempo</Judul>
      <div className="grid gap-4 md:grid-cols-2">
      <section className="rounded bg-white p-3">
        <input aria-label="Cari pelanggan" placeholder="Cari pelanggan" className="mb-2 w-full rounded border px-2 py-1" value={cari} onChange={(e) => setCari(e.target.value)} />
        {memuat ? <p className="text-sm text-slate-500">Memuat…</p> : null}
        {!memuat && bacaan?.galat ? <PesanInfo warna="kuning">{bacaan.galat}</PesanInfo> : null}
        {/* scrolls by itself: with many debtors the bills stay within reach */}
        <ul aria-label="Daftar pelanggan" className="max-h-96 overflow-auto">
          {bacaan?.baris.map((p) => (
            <li key={p.pelangganId}>
              {/* [rev 3.56] while a new search loads, the rows of the old one cannot be tapped (they change under the finger) */}
              <button type="button" className={`w-full px-2 py-1 text-left hover:bg-blue-50 ${pelanggan?.pelangganId === p.pelangganId ? "bg-blue-100" : ""} ${memuat ? "opacity-50" : ""}`} disabled={kunciForm || memuat} onClick={() => bukaPelanggan(p)}>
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
                disabled={kunciForm} onClick={() => { niat.bukaLagi(NAMA); setPesan(null); setPilih(t); setJumlah(t.sisa); setDiterima(0); }}>
                <span>{t.nomor} · {tanggalTampil(t.tanggal)} · jatuh tempo {tanggalTampil(t.jatuhTempo)}</span><b>{rupiah(t.sisa)}</b>
              </button>
            </li>
          ))}
        </ul>
        {beku ? (
          <div className="mt-3">
            <PesanInfo warna="kuning">
              <div className="mb-1 font-semibold">Pembayaran: {bacaTampil(niat.tampilnya(NAMA)).teks}</div>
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
              <Tombol varian={metode === "tunai" ? "utama" : "kedua"} disabled={kunciForm} onClick={() => gantiMetode("tunai")}>Tunai</Tombol>
              <Tombol varian={metode === "transfer" ? "utama" : "kedua"} disabled={!toko.transferAktif || kunciForm} onClick={() => gantiMetode("transfer")}>Transfer</Tombol>
            </div>
            <InputUang id="jumlah-bayar" label="Jumlah dibayar" nilai={jumlah} ubah={(n) => { niat.bukaLagi(NAMA); setJumlah(n); }} disabled={kunciForm} />
            {metode === "tunai" ? <>
              <InputUang id="uang-diterima-tempo" label="Uang diterima" nilai={diterima} ubah={setDiterima} disabled={kunciForm} />
              <p className="text-sm">Kembali <b>{diterima ? rupiah(diterima - jumlah) : "-"}</b></p>
            </> : <label className="text-sm">Referensi <input aria-label="Referensi transfer" disabled={kunciForm} className="w-full rounded border px-2 py-1" value={referensi} onChange={(e) => { niat.bukaLagi(NAMA); setReferensi(e.target.value); }} /></label>}
            {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
            {beku ? null : <Tombol disabled={niat.sibuk || niat.tertutup(NAMA)} onClick={bayar}>Bayar</Tombol>}
          </div>
        ) : null}
        {/* [rev 3.56] outside the form: a payment sent again after coming back to the screen is refused with no bill chosen */}
        {tolak ? (
          <div className="mt-3">
            <PesanTolak jawaban={tolak.jawaban} judul={tolak.lain ? "Pembayaran belum tercatat" : undefined}>
              {teksTolak ? <div className="mt-1 text-sm">Pembayaran ini belum tercatat: {teksTolak}</div> : null}
              {tolak.lain ? <div className="mt-1 text-sm">Yang tercatat di server pembayaran lain: {tolak.lain.pembeli_nama}, {tolak.lain.nomor} {rupiah(tolak.lain.jumlah)}. Pilih tagihannya lalu tekan Bayar lagi.</div> : null}
            </PesanTolak>
          </div>
        ) : null}
      </section>
      </div>
    </div>
  );
}
