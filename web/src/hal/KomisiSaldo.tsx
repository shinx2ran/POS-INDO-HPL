// The tab "Saldo" of "Proyek & Komisi" (owner only; [rev 3.53], decisions 389-391; SaldoKomisi): per tukang the commission recorded (accrued on the
// notas that have not ended), what was paid (bruto), the PPh 21 withheld and the balance. A negative balance (a nota ended after its commission was
// paid) is an over-payment: it is shown as such and is taken off the next payments by the database's rule. A tukang with a balance of at least
// Rp 1 has the button "Bayar": the dialog pays any amount up to the balance from the drawer, the office cash or the account (bayar_komisi), with
// the PPh 21 withheld by potongKomisi from the tax row in force, as the after-save panel of the till does (komponen/BayarKomisi.tsx).
// [rev 3.54] The dialog is also the one of the cashier's tab "Belum dibayar" (KomisiBelumDibayar.tsx), there from the drawer only.
import { potongKomisi } from "@pos/hitung";
import type { DataBayarKomisi, Jawaban } from "@pos/kontrak";
import { useEffect, useRef, useState } from "react";
import { ringkasSaldo } from "../data/bayar-komisi-laporan.ts";
import type { BarisSaldoKomisi } from "../data/jenis-laporan.ts";
import { adaTarifKomisi, pajakKomisiDari, type PajakKomisi } from "../data/keranjang.ts";
import { NIAT_SALDO, type TampilBayarKomisi, bunyikan, titipTolak } from "../data/kabar-komisi.ts";
import type { KolomLap, RingkasanLap } from "../data/laporan.ts";
import { bacaDenganUlang } from "../data/ulang.ts";
import { jamTampil, rupiah, rupiahBesar, tanggalTampil, tanggalWib } from "../data/waktu.ts";
import { AngkaKomisi, TEKS_TANPA_IDENTITAS } from "../komponen/BayarKomisi.tsx";
import { FormIdentitas } from "../komponen/IsiIdentitas.tsx";
import { akhirBayar, KabarBayar, teksDibayar, TEKS_PASTIKAN_DULU, useKabarBayar } from "../komponen/KabarBayar.tsx";
import { PanelLaporan } from "../komponen/Laporan.tsx";
import { type HasilTulis, type PenulisNiat, useNiat } from "../komponen/niat.ts";
import { Bingkai } from "../komponen/Bingkai.tsx";
import { InputUang, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useTerpasang } from "../komponen/useTerpasang.ts";
import { useApp } from "../konteks.tsx";
import { useToko } from "./Laporan.tsx";

type Tempat = "laci" | "kas" | "rekening";
const NAMA_TEMPAT: Record<Tempat, string> = { laci: "Laci", kas: "Kas", rekening: "Rekening" };
const PERINGATAN = "bg-amber-50 font-semibold text-amber-900";

const KOLOM_SALDO: KolomLap<BarisSaldoKomisi>[] = [
  { judul: "Tukang", jenis: "teks", nilai: (r) => r.nama, lebar: 26 },
  { judul: "Komisi dari nota", jenis: "rupiah", nilai: (r) => r.akrual },
  { judul: "Sudah dibayar (sebelum PPh 21)", jenis: "rupiah", nilai: (r) => r.dibayar },
  { judul: "PPh 21 dipotong", jenis: "rupiah", nilai: (r) => r.pph21 },
  { judul: "Saldo", jenis: "rupiah", nilai: (r) => r.saldo, tampil: (r) => (r.saldo < 0n ? `${rupiahBesar(r.saldo)} Lebih bayar` : rupiahBesar(r.saldo)),
    kelas: (r) => (r.saldo < 0n ? PERINGATAN : "") },
  { judul: "Identitas", jenis: "teks", nilai: (r) => (r.identitasLengkap ? "Lengkap" : "Belum ada NIK/NPWP"), lebar: 22 },
];

const ringkasan = (r: BarisSaldoKomisi[]): RingkasanLap[] => {
  const x = ringkasSaldo(r);
  return [{ label: "Total saldo komisi", nilai: x.saldo }, { label: "Total lebih bayar", nilai: x.lebihBayar }];
};

/** The intent of a payment made from a balance (stored under NIAT_SALDO): one per tukang, whichever tab sent it, so an unanswered one is never sent twice. */
export const namaNiatSaldo = (penerimaId: string): string => `bayar:${penerimaId}`;

export function TabSaldoKomisi() {
  const { adapter, toko } = useToko();
  const hari = tanggalWib(new Date());
  const [bayar, setBayar] = useState<BarisSaldoKomisi | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [versi, setVersi] = useState(0);
  // kept across leaving the tab: an unknown outcome comes back frozen (same key, same payload) when the tab is opened again
  const niat = useNiat(toko, { simpan: NIAT_SALDO, tutupSetelahOk: "sampai-bersih" });
  const muatUlang = () => setVersi((v) => v + 1);
  /** closes the dialog of that person only: another one opened meanwhile stays, with what was typed in it (finding 55) */
  const tutupMilik = (penerimaId: string) => setBayar((x) => (x?.penerimaId === penerimaId ? null : x));
  const kabar = useKabarBayar(toko, niat, muatUlang, (nama) => tutupMilik(nama.slice(namaNiatSaldo("").length)));
  const ambil = async (b: number, l: number) => adapter.saldoKomisi(toko, null, b, l);
  return (
    <div>
      {info ? <div className="mb-2"><PesanInfo warna="hijau">{info}</PesanInfo></div> : null}
      <KabarBayar k={kabar} />
      <PanelLaporan<BarisSaldoKomisi> berkas="saldo-komisi" judul="Saldo komisi per tukang" lembar="Saldo komisi" periode={`Per ${tanggalTampil(hari)}`} bagianBerkas={[hari]}
        arah="datar" kolom={KOLOM_SALDO} ambil={ambil} ringkasan={ringkasan} kosong="Belum ada komisi" bisaUrut muatOtomatis versiMuat={versi}
        catatanBawah={(r) => (r.some((x) => x.saldo < 0n) ? <p className="text-sm">Lebih bayar dipotong dari komisi berikutnya.</p> : null)}
        aksiBaris={(r) => {
          // an unanswered payment stays reachable even when it emptied the balance: its dialog opens frozen and resends the same request
          const beku = niat.tidakPasti(namaNiatSaldo(r.penerimaId));
          if (r.saldo < 1n && !beku) return null;
          if (kabar.tertahan(r.penerimaId)) return <span className="text-amber-900">{TEKS_PASTIKAN_DULU}</span>;
          return <Tombol varian="kedua" className="px-2 py-0.5" onClick={() => { setInfo(null); kabar.bersihkan(); setBayar(r); }}>{beku ? "Pastikan pembayaran" : "Bayar"}</Tombol>;
        }} />
      {bayar ? (
        <DialogBayarKomisi key={bayar.penerimaId} baris={bayar} niat={niat} tutup={() => setBayar(null)} muatUlang={muatUlang}
          selesai={(teks) => { tutupMilik(bayar.penerimaId); setInfo(teks); }} />
      ) : null}
    </div>
  );
}

type Pajak = PajakKomisi | "memuat" | "gagal" | "tidak-ada";

/** Who is paid, from which store, his balance there and (when the list knows it) his newest payment. */
export type BarisBayarKomisi = Pick<BarisSaldoKomisi, "tokoId" | "penerimaId" | "nama" | "saldo" | "identitasLengkap"> & Partial<Pick<BarisSaldoKomisi, "terakhirBayarPada" | "terakhirBayarBruto">>;
/**
 * The payments being sent by a dialog of this tab ("<toko>|<person>" -> who sends it): the dialog opened again meanwhile shows what was sent, locked.
 * Another user who signed in meanwhile holds no copy of that request: he is told to wait and is offered no payment beside it.
 */
const sedangBayar = new Map<string, string>();

/**
 * "Bayar komisi <nama>": the amount (bruto, 1 to the balance), the place, a note, and the live figures (PPh 21 and what the tukang receives). The
 * request key is kept by the tab's `niat` until the database answers ok; a refusal is shown as the till's panel shows it: KOMISI_BERUBAH puts the
 * database's figures on screen, KOMISI_SALDO_BERUBAH the balance, every other code its own message. `hanyaLaci`: a cashier pays from the drawer
 * only, so there is no choice of the place (decision 391). [rev 3.54] (PLAN.md R2g) It may be closed while its payment is on its way: the ok is then
 * told by the tab (`selesai`, or KabarBayar when the tab is gone too), a refusal through `titipTolak`; opened again it is locked and says why.
 * (decision 412) His newest payment is named, in amber when it was today: one that nobody remembers is seen before it is made a second time.
 * (decision 413) The balance on screen goes with the payment: another till, tab or user that paid him since makes the database refuse it
 * (KOMISI_SALDO_BERUBAH), also a request that was held back, was never recorded and is sent again.
 */
export function DialogBayarKomisi(p: {
  baris: BarisBayarKomisi; niat: PenulisNiat; hanyaLaci?: boolean; tutup: () => void; muatUlang: () => void; selesai: (teks: string) => void;
}) {
  const { saya } = useApp();
  // looked at once, when the dialog is opened: after that payment has landed the balance shown here is an old one, so the list is read again first
  const [orangLain] = useState(() => { const x = sedangBayar.get(`${p.baris.tokoId}|${p.baris.penerimaId}`); return x !== undefined && x !== (saya?.uid ?? ""); });
  if (!orangLain) return <FormBayarKomisi {...p} />;
  const tutup = () => { p.muatUlang(); p.tutup(); };
  return (
    <Bingkai judul={`Bayar komisi ${p.baris.nama}`} tutup={tutup}>
      <p role="status" className="text-sm text-amber-900">Pembayaran untuk {p.baris.nama} dari pengguna sebelumnya masih dikirim. Tutup, tunggu sebentar, lalu buka lagi.</p>
      <div className="mt-3 flex justify-end"><Tombol varian="kedua" autoFocus onClick={tutup}>Tutup</Tombol></div>
    </Bingkai>
  );
}

/** His newest payment, before another one is made. */
function TerakhirDibayar({ baris }: { baris: Pick<BarisBayarKomisi, "terakhirBayarPada" | "terakhirBayarBruto"> }) {
  if (!baris.terakhirBayarPada || baris.terakhirBayarBruto == null) return null;
  const tanggal = tanggalWib(new Date(baris.terakhirBayarPada));
  const jumlah = rupiahBesar(baris.terakhirBayarBruto);
  return tanggal === tanggalWib(new Date())
    ? <div className="font-semibold text-amber-900" role="status" data-testid="terakhir-dibayar">{`Hari ini sudah dibayar ${jumlah} (jam ${jamTampil(baris.terakhirBayarPada)}). Bayar lagi hanya kalau memang masih kurang.`}</div>
    : <div className="text-slate-600" data-testid="terakhir-dibayar">{`Terakhir dibayar ${tanggalTampil(tanggal)}: ${jumlah}`}</div>;
}

/** The payment is refused because the balance is another one now: the new balance and his newest payment, as the database gave them. */
const saldoBaru = (r: Record<string, unknown>) => ({
  saldo: typeof r.saldo === "number" && Number.isSafeInteger(r.saldo) ? r.saldo : 0,
  pada: typeof r.terakhir_bayar_pada === "string" ? r.terakhir_bayar_pada : null,
  bruto: typeof r.terakhir_bayar_bruto === "number" && Number.isSafeInteger(r.terakhir_bayar_bruto) ? BigInt(r.terakhir_bayar_bruto) : null,
});

function FormBayarKomisi({ baris, niat, tutup, muatUlang, selesai, hanyaLaci = false }: Parameters<typeof DialogBayarKomisi>[0]) {
  const { adapter, saya } = useApp();
  const terpasang = useTerpasang();
  const toko = baris.tokoId;
  const nama = namaNiatSaldo(baris.penerimaId);
  const idKirim = `${toko}|${baris.penerimaId}`;
  /** opened while the payment is still on its way (from this dialog, closed meanwhile) */
  const [dibukaSaatKirim] = useState(() => sedangBayar.has(idKirim));
  const masihDikirim = dibukaSaatKirim && sedangBayar.has(idKirim);
  const beku = niat.tidakPasti(nama) || masihDikirim;
  /** what is sent stays on screen as it was sent, until the answer */
  const [mengirim, setMengirim] = useState(false);
  const kunci = beku || mengirim;
  const kept = beku ? niat.tertahan(nama)?.muatan : null;
  /** the balance on screen; it goes with the payment (`saldo_tampil`, decision 413): the database refuses when it is another one by now */
  const [saldo, setSaldo] = useState(Number(baris.saldo));
  const [terakhir, setTerakhir] = useState<Pick<BarisBayarKomisi, "terakhirBayarPada" | "terakhirBayarBruto">>(baris);
  const [bruto, setBruto] = useState(() => (typeof kept?.bruto === "number" ? kept.bruto : Number(baris.saldo)));
  const [laci, setLaci] = useState(false);
  /** the drawer's state was read (only then "not open" is said) */
  const [laciTerbaca, setLaciTerbaca] = useState(false);
  const [tempat, setTempat] = useState<Tempat>(() => (kept?.tempat === "laci" || kept?.tempat === "kas" || kept?.tempat === "rekening" ? kept.tempat : hanyaLaci ? "laci" : "kas"));
  /** the place was chosen by hand (or belongs to the frozen request): the drawer's state, read a moment later, no longer sets it */
  const disentuh = useRef(beku);
  const [catatan, setCatatan] = useState(() => (typeof kept?.catatan === "string" ? kept.catatan : ""));
  const [pajak, setPajak] = useState<Pajak>("memuat");
  /** the database's own figures of the last KOMISI_BERUBAH, used while the local arithmetic does not agree with them */
  const [angka, setAngka] = useState<{ pph21: number; neto: number } | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [cobaLagi, setCobaLagi] = useState(0);
  const [identitas, setIdentitas] = useState(baris.identitasLengkap);
  const [isiNomor, setIsiNomor] = useState(false);

  // the drawer is offered only while the store has an open session of today
  useEffect(() => {
    let batal = false;
    void adapter.sesiKasAktif(toko).then((k) => {
      if (batal) return;
      const buka = !!k.sesi && k.sesi.terbuka && k.sesi.tanggal === tanggalWib(new Date());
      setLaci(buka);
      setLaciTerbaca(true);
      if (buka && !disentuh.current) setTempat("laci");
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
      selesai(teksDibayar(baris.nama, h.jawaban.data?.bayar_komisi.neto ?? potong?.neto ?? 0, h.jawaban.data?.bayar_komisi.tempat ?? tempat, h.jawaban.ulangan));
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
      } else if (j.kode === "KOMISI_SALDO_BERUBAH") {
        // paid from another screen, a sale or a cancellation since: nothing was written; what is new is shown and decided anew
        niat.selesai(nama);
        const b = saldoBaru(r);
        setTolak(null);
        setAngka(null);
        setSaldo(Math.max(b.saldo, 0));
        setTerakhir({ terakhirBayarPada: b.pada, terakhirBayarBruto: b.bruto });
        // a part that was typed stays; the whole balance follows the new one
        setBruto((x) => (x === saldo || x > b.saldo ? Math.max(b.saldo, 0) : x));
        setInfo(b.saldo >= 1 ? `Saldo ini sudah berubah, sekarang ${rupiah(b.saldo)}. Pembayaran tadi tidak tercatat. Periksa lagi, lalu bayar.`
          : `Saldo komisi ${baris.nama} sekarang tidak ada lagi. Pembayaran tadi tidak tercatat.`);   // paid, or the nota was cancelled: the line of his newest payment tells
        muatUlang();
      } else setTolak(j);   // KOMISI_PERLU_IDENTITAS and every other code: its own message; the key is kept for the same intent
    } else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");   // (an unknown outcome is said below, as long as it lasts)
  };
  const kirim = async () => {
    if (!potong || niat.tertutup(nama)) return;   // [rev 3.56] a press right after the ok, while the dialog is still there, is not a second payment
    setTolak(null);
    setPesan(null);
    setInfo(null);
    sedangBayar.set(idKirim, saya?.uid ?? "");
    setMengirim(true);
    let h: HasilTulis<DataBayarKomisi>;
    try {
      h = await akhirBayar(niat, nama, await niat.tulis<DataBayarKomisi>(nama, "bayar_komisi", {
        versi: 1, penerima_id: baris.penerimaId, bruto, tempat, nota_id: null, catatan: catatan.trim() || null, neto_tampil: potong.neto, saldo_tampil: saldo,
      }, { nama: baris.nama, label: `Komisi ${baris.nama} ${rupiah(bruto)}`, penerimaId: baris.penerimaId, bruto } satisfies TampilBayarKomisi));
    } finally { sedangBayar.delete(idKirim); setMengirim(false); }
    // the dialog is still open, or the tab is and hears of the payment
    if (terpasang.current || h.jenis === "ok") return urus(h);
    // closed meanwhile (finding 56): a refusal is told by the tab, now or when it is opened again; an ok of a left tab waits in the storage
    if (h.jenis === "tolak") titipTolak({ uid: saya?.uid ?? "", toko, simpan: NIAT_SALDO, nama, tukang: baris.nama, penerimaId: baris.penerimaId, jawaban: h.jawaban });
    else bunyikan();
  };

  // KOMISI_BADAN_DITAHAN: held whatever is pressed, so nothing is offered to press again
  const ditahan = tolak?.kode === "KOMISI_BADAN_DITAHAN";
  const laciTutup = hanyaLaci && laciTerbaca && !laci && !beku;
  const tanpaIdentitas = !identitas && ((typeof pajak === "object" && adaTarifKomisi(pajak)) || tolak?.kode === "KOMISI_PERLU_IDENTITAS");
  const tempatPilihan: Tempat[] = laci || tempat === "laci" ? ["laci", "kas", "rekening"] : ["kas", "rekening"];
  return (
    <Bingkai judul={`Bayar komisi ${baris.nama}`} tutup={tutup}>
      <div className="flex flex-col gap-2 text-sm">
        <div>Saldo komisi: <span className="font-semibold" data-testid="saldo-dialog">{rupiah(saldo)}</span></div>
        {beku ? null : <TerakhirDibayar baris={terakhir} />}
        <InputUang id="bayar-komisi-jumlah" label="Jumlah (bruto)" nilai={bruto} ubah={(n) => { setBruto(n); setAngka(null); }} disabled={kunci} autoFocus />
        {!jumlahSah && saldo >= 1 ? <div className="text-xs text-red-700">Jumlah harus antara {rupiah(1)} dan {rupiah(saldo)}.</div> : null}
        {hanyaLaci ? <div>Dibayar dari laci</div> : <label className="flex flex-col gap-1">Dibayar dari
          <select aria-label="Dibayar dari" className="rounded border border-slate-300 px-2 py-1" value={tempat} disabled={kunci}
            onChange={(e) => { setTempat(e.target.value as Tempat); disentuh.current = true; }}>
            {tempatPilihan.map((t) => <option key={t} value={t}>{NAMA_TEMPAT[t]}</option>)}
          </select>
        </label>}
        <label className="flex flex-col gap-1">Catatan
          <input aria-label="Catatan" className="rounded border border-slate-300 px-2 py-1" maxLength={200} value={catatan} disabled={kunci} onChange={(e) => setCatatan(e.target.value)} />
        </label>
        {pajak === "memuat" ? <div className="text-slate-600">Memuat pengaturan pajak komisi…</div> : null}
        {pajak === "gagal" || pajak === "tidak-ada" ? (
          <div className="flex items-center gap-2 text-amber-900" role="status">
            <span>Pengaturan pajak komisi belum terbaca, jadi komisi belum bisa dibayar dari sini.</span>
            <Tombol varian="kedua" className="px-2 py-1" onClick={() => setCobaLagi((n) => n + 1)}>Coba lagi</Tombol>
          </div>
        ) : null}
        {potong && typeof pajak === "object" ? <AngkaKomisi tanpaBruto bruto={bruto} pph21={potong.pph21} neto={potong.neto} dasarPersen={pajak.dasarPersen} tarifBp={pajak.tarifBp} /> : null}
        {laciTutup ? <div className="text-amber-900" role="status">Laci belum dibuka hari ini. Buka kas dulu, lalu bayar.</div> : null}
        {info ? <div className="text-amber-900" role="status">{info}</div> : null}
        {pesan ? <div className="text-amber-900" role="status">{pesan}</div> : null}
        {beku ? <div className="text-amber-900" role="status">{niat.sibuk ? "Pembayaran ini masih dikirim. Tunggu sebentar."
          : niat.tertahan(nama) ? "Belum pasti apakah pembayaran sudah tercatat (tidak ada koneksi). Tekan Bayar lagi: permintaan yang sama dikirim ulang, jadi tidak terbayar dua kali." : null}</div> : null}
        <PesanTolak jawaban={tolak} />
        {tanpaIdentitas && !isiNomor ? (
          <div className="flex flex-wrap items-center gap-2 text-amber-900">
            {tolak?.kode === "KOMISI_PERLU_IDENTITAS" ? null : <span>{TEKS_TANPA_IDENTITAS}</span>}
            <Tombol varian="kedua" className="px-2 py-1" onClick={() => setIsiNomor(true)}>Isi NIK/NPWP</Tombol>
          </div>
        ) : null}
        {isiNomor ? (
          <div role="group" aria-label="Isi NIK/NPWP" className="rounded border border-slate-300 p-2">
            <FormIdentitas toko={toko} pelangganId={baris.penerimaId} nama={baris.nama} batal={() => setIsiNomor(false)}
              tersimpan={() => { setIdentitas(true); setTolak(null); muatUlang(); }} berhasil={() => setIsiNomor(false)} />
          </div>
        ) : null}
        <div className="flex justify-end gap-2">
          <Tombol varian="kedua" onClick={tutup}>Batal</Tombol>
          {ditahan ? null : <Tombol disabled={!potong || niat.sibuk || laciTutup} onClick={() => void kirim()}>Bayar</Tombol>}
        </div>
      </div>
    </Bingkai>
  );
}
