// The tab "Saldo" of "Proyek & Komisi" (owner only; [rev 3.53], decisions 389-391; SaldoKomisi): per tukang the commission recorded (accrued on the
// notas that have not ended), what was paid (bruto), the PPh 21 withheld and the balance. A negative balance (a nota ended after its commission was
// paid) is an over-payment: it is shown as such and is taken off the next payments by the database's rule. A tukang with a balance of at least
// Rp 1 has the button "Bayar": the dialog pays any amount up to the balance from the drawer, the office cash or the account (bayar_komisi), with
// the PPh 21 withheld by potongKomisi from the tax row in force, as the after-save panel of the till does (komponen/BayarKomisi.tsx).
import { potongKomisi } from "@pos/hitung";
import type { DataBayarKomisi, Jawaban } from "@pos/kontrak";
import { useEffect, useState } from "react";
import { ringkasSaldo } from "../data/bayar-komisi-laporan.ts";
import type { BarisSaldoKomisi } from "../data/jenis-laporan.ts";
import { pajakKomisiDari, type PajakKomisi } from "../data/keranjang.ts";
import type { KolomLap, RingkasanLap } from "../data/laporan.ts";
import { bacaDenganUlang } from "../data/ulang.ts";
import { rupiah, rupiahBesar, tanggalTampil, tanggalWib } from "../data/waktu.ts";
import { AngkaKomisi } from "../komponen/BayarKomisi.tsx";
import { PanelLaporan } from "../komponen/Laporan.tsx";
import { type HasilTulis, type PenulisNiat, useNiat } from "../komponen/niat.ts";
import { Bingkai } from "../komponen/ProyekKomisi.tsx";
import { InputUang, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";
import { useToko } from "./Laporan.tsx";

type Tempat = "laci" | "kas" | "rekening";
const NAMA_TEMPAT: Record<Tempat, string> = { laci: "Laci", kas: "Kas", rekening: "Rekening" };
const PERINGATAN = "bg-amber-50 font-semibold text-amber-900";

const KOLOM_SALDO: KolomLap<BarisSaldoKomisi>[] = [
  { judul: "Tukang", jenis: "teks", nilai: (r) => r.nama, lebar: 26 },
  { judul: "Komisi tercatat (akrual)", jenis: "rupiah", nilai: (r) => r.akrual },
  { judul: "Sudah dibayar (bruto)", jenis: "rupiah", nilai: (r) => r.dibayar },
  { judul: "PPh 21 dipotong", jenis: "rupiah", nilai: (r) => r.pph21 },
  { judul: "Saldo", jenis: "rupiah", nilai: (r) => r.saldo, tampil: (r) => (r.saldo < 0n ? `${rupiahBesar(r.saldo)} Lebih bayar` : rupiahBesar(r.saldo)),
    kelas: (r) => (r.saldo < 0n ? PERINGATAN : "") },
  { judul: "Identitas", jenis: "teks", nilai: (r) => (r.identitasLengkap ? "Lengkap" : "Belum ada NIK/NPWP"), lebar: 22 },
];

const ringkasan = (r: BarisSaldoKomisi[]): RingkasanLap[] => {
  const x = ringkasSaldo(r);
  return [{ label: "Total saldo komisi", nilai: x.saldo }, { label: "Total lebih bayar", nilai: x.lebihBayar }];
};

export function TabSaldoKomisi() {
  const { adapter, toko } = useToko();
  const hari = tanggalWib(new Date());
  const [bayar, setBayar] = useState<BarisSaldoKomisi | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [versi, setVersi] = useState(0);
  // kept across leaving the tab: an unknown outcome comes back frozen (same key, same payload) when the tab is opened again
  const niat = useNiat(toko, { simpan: "saldo-komisi" });
  const ambil = async (b: number, l: number) => adapter.saldoKomisi(toko, null, b, l);
  return (
    <div>
      {info ? <div className="mb-2"><PesanInfo warna="hijau">{info}</PesanInfo></div> : null}
      <PanelLaporan<BarisSaldoKomisi> berkas="saldo-komisi" judul="Saldo komisi per tukang" lembar="Saldo komisi" periode={`Per ${tanggalTampil(hari)}`} bagianBerkas={[hari]}
        arah="datar" kolom={KOLOM_SALDO} ambil={ambil} ringkasan={ringkasan} kosong="Belum ada komisi" bisaUrut muatOtomatis versiMuat={versi}
        aksiBaris={(r) => {
          // an unanswered payment stays reachable even when it emptied the balance: its dialog opens frozen and resends the same request
          const beku = niat.tidakPasti(`bayar:${r.penerimaId}`);
          if (r.saldo < 1n && !beku) return null;
          return <Tombol varian="kedua" className="px-2 py-0.5" onClick={() => { setInfo(null); setBayar(r); }}>{r.saldo >= 1n ? "Bayar" : "Pastikan pembayaran"}</Tombol>;
        }} />
      {bayar ? (
        <DialogBayarKomisi baris={bayar} niat={niat} tutup={() => setBayar(null)} muatUlang={() => setVersi((v) => v + 1)}
          selesai={(teks) => { setBayar(null); setInfo(teks); }} />
      ) : null}
    </div>
  );
}

type Pajak = PajakKomisi | "memuat" | "gagal" | "tidak-ada";

/**
 * "Bayar komisi <nama>": the amount (bruto, 1 to the balance), the place, a note, and the live figures (PPh 21 and what the tukang receives). The
 * request key is kept by the tab's `niat` until the database answers ok; a refusal is shown as the till's panel shows it: KOMISI_BERUBAH puts the
 * database's figures on screen, KOMISI_MELEBIHI_SALDO the balance, every other code its own message.
 */
function DialogBayarKomisi({ baris, niat, tutup, muatUlang, selesai }: {
  baris: BarisSaldoKomisi; niat: PenulisNiat; tutup: () => void; muatUlang: () => void; selesai: (teks: string) => void;
}) {
  const { adapter } = useApp();
  const toko = baris.tokoId;
  const nama = `bayar:${baris.penerimaId}`;
  const beku = niat.tidakPasti(nama);
  const kept = beku ? niat.tertahan(nama)?.muatan : null;
  const [saldo, setSaldo] = useState(Number(baris.saldo));
  const [bruto, setBruto] = useState(() => (typeof kept?.bruto === "number" ? kept.bruto : Number(baris.saldo)));
  const [laci, setLaci] = useState(false);
  const [tempat, setTempat] = useState<Tempat>(() => (kept?.tempat === "laci" || kept?.tempat === "kas" || kept?.tempat === "rekening" ? kept.tempat : "kas"));
  const [disentuh, setDisentuh] = useState(beku);
  const [catatan, setCatatan] = useState(() => (typeof kept?.catatan === "string" ? kept.catatan : ""));
  const [pajak, setPajak] = useState<Pajak>("memuat");
  /** the database's own figures of the last KOMISI_BERUBAH, used while the local arithmetic does not agree with them */
  const [angka, setAngka] = useState<{ pph21: number; neto: number } | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [cobaLagi, setCobaLagi] = useState(0);

  // the drawer is offered only while the store has an open session of today
  useEffect(() => {
    let batal = false;
    void adapter.sesiKasAktif(toko).then((k) => {
      if (batal) return;
      const buka = !!k.sesi && k.sesi.terbuka && k.sesi.tanggal === tanggalWib(new Date());
      setLaci(buka);
      if (buka && !disentuh) setTempat("laci");
    }).catch(() => undefined);
    return () => { batal = true; };
    // once, when the dialog is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let batal = false;
    setPajak("memuat");
    void bacaDenganUlang(() => adapter.pajakKasir(toko), () => !batal).then((r) => {
      if (batal || (!r.ok && r.batal)) return;
      if (!r.ok) return setPajak("gagal");
      setPajak(pajakKomisiDari(r.nilai, tanggalWib(new Date())) ?? "tidak-ada");
    });
    return () => { batal = true; };
  }, [adapter, toko, cobaLagi]);

  // a frozen (unanswered) request is resent as it was: the balance shown may already be lower because that payment arrived
  const jumlahSah = Number.isSafeInteger(bruto) && bruto >= 1 && (beku || bruto <= saldo);
  /** potongKomisi with the tax row read; the database's own figures stand in while they disagree with it (after KOMISI_BERUBAH). */
  let potong: { pph21: number; neto: number } | null = null;
  if (typeof pajak === "object" && jumlahSah) {
    try { potong = potongKomisi(bruto, pajak.dasarPersen, pajak.tarifBp); } catch { potong = null; }
    if (angka) potong = angka;
  }

  const urus = (h: HasilTulis<DataBayarKomisi>) => {
    if (h.jenis === "ok") {
      niat.selesai(nama);
      muatUlang();
      selesai(`Komisi ${baris.nama} dibayar: ${rupiah(h.jawaban.data?.bayar_komisi.neto ?? potong?.neto ?? 0)} diterima tukang, dari ${NAMA_TEMPAT[tempat].toLowerCase()}.`);
    } else if (h.jenis === "tolak") {
      const j = h.jawaban;
      const r = (j.rincian ?? {}) as Record<string, unknown>;
      if (j.kode === "KOMISI_BERUBAH") {
        // the database's figures: shown at once, the tax row is read again, and the next press is a new request (new payload, new key)
        niat.selesai(nama);
        const baru = typeof r.pph21 === "number" && typeof r.neto === "number" ? { pph21: r.pph21, neto: r.neto } : null;
        setAngka(baru);
        setTolak(j);
        void bacaDenganUlang(() => adapter.pajakKasir(toko), () => true).then((x) => {
          if (!x.ok) return;
          const p = pajakKomisiDari(x.nilai, tanggalWib(new Date()));
          if (!p) return;
          setPajak(p);
          // the new row explains the database's figures: the local arithmetic stands again
          try { if (potongKomisi(bruto, p.dasarPersen, p.tarifBp).neto === baru?.neto) setAngka(null); } catch { /* keep the figures */ }
        });
      } else if (j.kode === "KOMISI_MELEBIHI_SALDO") {
        niat.selesai(nama);
        const s = typeof r.saldo === "number" && Number.isSafeInteger(r.saldo) ? r.saldo : 0;
        setTolak(null);
        setAngka(null);
        setSaldo(Math.max(s, 0));
        if (s >= 1) { setBruto(s); setInfo(`Saldo komisi ${baris.nama} hanya ${rupiah(s)}.`); } else setInfo("Tidak ada saldo komisi yang bisa dibayar.");
        muatUlang();   // the list shows the balance as it is now
      } else setTolak(j);   // KOMISI_PERLU_IDENTITAS and every other code: its own message; the key is kept for the same intent
    } else if (h.jenis === "periksa") {
      setPesan("Belum pasti apakah pembayaran sudah tercatat (tidak ada koneksi). Tekan Bayar lagi: permintaan yang sama dikirim ulang, jadi tidak terbayar dua kali.");
    } else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
  };
  const kirim = async () => {
    if (!potong) return;
    setTolak(null);
    setPesan(null);
    setInfo(null);
    urus(await niat.tulis<DataBayarKomisi>(nama, "bayar_komisi", {
      versi: 1, penerima_id: baris.penerimaId, bruto, tempat, nota_id: null, catatan: catatan.trim() || null, neto_tampil: potong.neto,
    }, `Komisi ${baris.nama} ${rupiah(bruto)}`));
  };

  const tempatPilihan: Tempat[] = laci || tempat === "laci" ? ["laci", "kas", "rekening"] : ["kas", "rekening"];
  return (
    <Bingkai judul={`Bayar komisi ${baris.nama}`} tutup={tutup}>
      <div className="flex flex-col gap-2 text-sm">
        <div>Saldo komisi: <span className="font-semibold" data-testid="saldo-dialog">{rupiah(saldo)}</span></div>
        <InputUang id="bayar-komisi-jumlah" label="Jumlah (bruto)" nilai={bruto} ubah={(n) => { setBruto(n); setAngka(null); }} disabled={beku} autoFocus />
        {!jumlahSah ? <div className="text-xs text-red-700">Jumlah harus antara {rupiah(1)} dan {rupiah(saldo)}.</div> : null}
        <label className="flex flex-col gap-1">Dibayar dari
          <select aria-label="Dibayar dari" className="rounded border border-slate-300 px-2 py-1" value={tempat} disabled={beku}
            onChange={(e) => { setTempat(e.target.value as Tempat); setDisentuh(true); }}>
            {tempatPilihan.map((t) => <option key={t} value={t}>{NAMA_TEMPAT[t]}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">Catatan
          <input aria-label="Catatan" className="rounded border border-slate-300 px-2 py-1" maxLength={200} value={catatan} disabled={beku} onChange={(e) => setCatatan(e.target.value)} />
        </label>
        {pajak === "memuat" ? <div className="text-slate-600">Memuat pengaturan pajak komisi…</div> : null}
        {pajak === "gagal" || pajak === "tidak-ada" ? (
          <div className="flex items-center gap-2 text-amber-900" role="status">
            <span>Pengaturan pajak komisi belum terbaca, jadi komisi belum bisa dibayar dari sini.</span>
            <Tombol varian="kedua" className="px-2 py-1" onClick={() => setCobaLagi((n) => n + 1)}>Coba lagi</Tombol>
          </div>
        ) : null}
        {potong && typeof pajak === "object" ? <AngkaKomisi tanpaBruto bruto={bruto} pph21={potong.pph21} neto={potong.neto} dasarPersen={pajak.dasarPersen} tarifBp={pajak.tarifBp} /> : null}
        {info ? <div className="text-amber-900" role="status">{info}</div> : null}
        {pesan ? <div className="text-amber-900" role="status">{pesan}</div> : null}
        <PesanTolak jawaban={tolak} />
        <div className="flex justify-end gap-2">
          <Tombol varian="kedua" onClick={tutup}>Batal</Tombol>
          <Tombol disabled={!potong || niat.sibuk} onClick={() => void kirim()}>Bayar</Tombol>
        </div>
      </div>
    </Bingkai>
  );
}
