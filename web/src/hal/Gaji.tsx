// [rev 3.51] (decisions 372-380) "Gaji karyawan": one payroll period of the store ("Periode", from Desember 2026 to the month after today).
// Each active employee (and an inactive one with a slip of the period) with its slip's status ("Belum ada slip", "Belum dibayar", "Dibayar"),
// read from DaftarKaryawan and SlipGajiPeriode (class penggajian: the owner, or ANY admin of the store, also where admin_penuh is off).
// "Buat slip" opens the slip form pre-filled from the employee (gaji pokok, uang hadir per hari; the days typed; PPh 21 typed, default 0) with
// the live total in BigInt, the database's formula, sent as total_tampil (simpan_slip_gaji). "Lihat slip" shows one slip (DetailSlipGaji) with
// "Cetak slip" (the A4 sheet: the store's letterhead, the period, the lines, Total, Terbilang, "Diterima oleh" / "Disetujui oleh") and
// "Batalkan slip" with "Alasan" (batalkan_slip_gaji: an unpaid slip the owner or the admin; a paid slip the owner only, and the money goes back
// to where it was paid from). "Cetak semua" prints every slip of the period that is not cancelled, one per page.
// "Bayar gaji" (bayar_gaji, decisions 378, 379): the unpaid slips of the period with a total above 0 (this store's only: the list is the
// store's read), ticked (all at first), paid from "Kas kantor" or "Rekening", with their total. The owner pays directly. An admin's payment
// is refused by the database for want of the owner's approval (MUATAN_TIDAK_VALID {kolom: 'persetujuan_id'}); the screen then asks the
// owner's approval of kind 'gaji' (keterangan "Gaji <periode> · N slip · Rp <total> · <tempat>"), whose rincian is the payload without
// versi, and sends that same payload with the approved persetujuan_id under the same request key (as Biaya).
// Every write goes under ONE request key per intent (useNiat, storage name `gaji`): kept after a refusal, ended at ok. When the outcome is
// unknown the request is FROZEN with its key: the forms, the period and the store select are locked; only "Kirim ulang" (the same request) or
// "Periksa" (what the database stored) is possible. It comes back frozen after leaving the screen, and an ok that landed meanwhile is shown once.
import type { Jawaban } from "@pos/kontrak";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  BATAS_SLIP_BAYAR, bolehBatalSlip, bolehPenggajian, type FormSlip, formSlipDari, hitungSlip, judulTolakGaji, jumlahSlip, type Karyawan, keteranganBayar,
  keteranganBayarGaji, LABEL_STATUS_SLIP, LABEL_TEMPAT_GAJI, muatanBatalSlip, muatanBayarGaji, muatanSlip, namaPeriode, PERIODE_AWAL, periodeAkhir,
  periodeBoleh, periodeDari, perluPersetujuanGaji, type SlipGaji, slipAktif, slipBisaDibayar, terbilangRupiah, WARNA_STATUS_SLIP,
} from "../data/gaji.ts";
import { mulaiCetakLaporan, selesaiCetakLaporan } from "../data/laporan.ts";
import { rupiah, rupiahBesar, tanggalTampil, tanggalWib, waktuTampil } from "../data/waktu.ts";
import { BannerBelumPasti, periksaNiat } from "../komponen/beli.tsx";
import { useBaca } from "../komponen/kirim.ts";
import { BelumTercatat, type UntukTolak, untukTolak } from "../komponen/BelumTercatat.tsx";
import { type HasilTulis, useNiat } from "../komponen/niat.ts";
import { DialogPersetujuan } from "../komponen/Persetujuan.tsx";
import { Kartu, Lencana } from "../komponen/tampil.tsx";
import { InputUang, Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

type M = Record<string, unknown>;

export function HalGaji() {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  if (!bolehPenggajian(tokoAktif)) return <PesanInfo warna="kuning">Gaji karyawan hanya untuk pemilik dan admin.</PesanInfo>;
  // keyed by store: a switch reopens the screen empty (no row, form or request key of the other store stays)
  return <GajiToko key={tokoAktif.toko.id} />;
}

/** The intents of this screen: a new slip, the cancellation of a slip, and the payment of slips. */
type Nama = "slip" | "batal" | "bayar";
const NAMA_NIAT: readonly Nama[] = ["slip", "batal", "bayar"];
const AKSI_NIAT = { slip: "simpan_slip_gaji", batal: "batalkan_slip_gaji", bayar: "bayar_gaji" } as const;
const SEBUTAN: Record<Nama, string> = { slip: "slip gaji", batal: "pembatalan slip gaji", bayar: "pembayaran gaji" };
const HASIL: Record<Nama, string> = { slip: "Slip gaji disimpan", batal: "Slip gaji dibatalkan", bayar: "Gaji dibayar" };
type TempatGaji = "kas" | "rekening";
/** "Bayar gaji": the slips ticked (ids) and where the money comes from. */
interface FormBayar { ids: string[]; tempat: TempatGaji }
/** The display copy kept with an intent: the banner's label, the period, and the form, the slip and reason, or the payment as sent. */
interface Tampil { label: string; periode: string; hasil: string; form?: FormSlip; nama?: string; slipId?: string; alasan?: string; bayar?: FormBayar }

const PERIODE = /^[0-9]{4}-(0[1-9]|1[0-2])$/;

function GajiToko() {
  const { adapter, tokoAktif } = useApp();
  const baca = useBaca();
  const toko = tokoAktif!.toko.id;
  const peran = tokoAktif!.peran;
  const niat = useNiat(toko, { simpan: "gaji", tutupSetelahOk: "sampai-bersih", simpanTolak: true });
  const hariIni = tanggalWib(new Date());
  // a request restored frozen (this screen was left and opened again) shows its form or slip, locked, as it was sent
  const [pulih] = useState<{ nama: Nama; t: Tampil | null } | null>(() => {
    const n = NAMA_NIAT.find((x) => niat.tidakPasti(x));
    return n ? { nama: n, t: (niat.tampilnya(n) as Tampil | undefined) ?? null } : null;
  });
  const [periode, setPeriode] = useState(() => pulih?.t?.periode ?? periodeDari(hariIni));
  const [karyawan, setKaryawan] = useState<Karyawan[] | null>(null);
  /** the slips read, with the period they were read for: a list of another period is never shown or paid (null until this period's read has answered) */
  const [slipBaca, setSlipBaca] = useState<{ periode: string; daftar: SlipGaji[] } | null>(null);
  const slip = slipBaca?.periode === periode ? slipBaca.daftar : null;
  const [form, setForm] = useState<{ f: FormSlip; nama: string } | null>(pulih?.nama === "slip" && pulih.t?.form ? { f: pulih.t.form, nama: pulih.t.nama ?? "" } : null);
  /** the slip shown ("Lihat slip"), read with DetailSlipGaji */
  const [lihatId, setLihatId] = useState<string | null>(pulih?.nama === "batal" ? (pulih.t?.slipId ?? null) : null);
  const [lihat, setLihat] = useState<SlipGaji | null | undefined>(undefined);
  const [batal, setBatal] = useState<{ alasan: string } | null>(pulih?.nama === "batal" ? { alasan: pulih.t?.alasan ?? "" } : null);
  const [bayar, setBayar] = useState<FormBayar | null>(pulih?.nama === "bayar" && pulih.t?.bayar ? pulih.t.bayar : null);
  /** an admin's payment waiting for the owner's approval: the payload without versi (the approval's rincian) and its display copy */
  const [minta, setMinta] = useState<{ rincian: M; t: Tampil } | null>(null);
  /** the slips on the print sheets (the last "Cetak slip" or "Cetak semua") */
  const [cetakan, setCetakan] = useState<SlipGaji[]>([]);
  const [pesan, setPesan] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  /** [rev 3.56] what a refusal that landed while this screen was closed was about */
  const [tolakUntuk, setTolakUntuk] = useState<UntukTolak | null>(null);
  const [hasil, setHasil] = useState<string | null>(null);
  const beku = NAMA_NIAT.find((n) => niat.tidakPasti(n)) ?? null;
  const kunci = beku !== null || niat.sibuk;

  const mintaMuat = useRef(0);
  const muat = useCallback(async () => {
    const n = ++mintaMuat.current;
    const h = await baca(() => Promise.all([adapter.daftarKaryawan(toko), adapter.slipGajiPeriode(toko, periode)]));
    if (n !== mintaMuat.current) return;
    if (!h.ok) { setPesan(h.pesan); return; }
    setKaryawan(h.nilai[0]);
    setSlipBaca({ periode, daftar: h.nilai[1] });
  }, [adapter, baca, toko, periode]);
  useEffect(() => { void muat(); }, [muat]);

  const mintaLihat = useRef(0);
  const muatLihat = useCallback(async () => {
    const n = ++mintaLihat.current;
    if (lihatId === null) { setLihat(undefined); return; }
    const h = await baca(() => adapter.detailSlipGaji(toko, lihatId));
    if (n !== mintaLihat.current) return;
    if (!h.ok) { setPesan(h.pesan); return; }
    setLihat(h.nilai);
  }, [adapter, baca, toko, lihatId]);
  useEffect(() => { void muatLihat(); }, [muatLihat]);

  // a print left half way (the screen closed) does not leave the A4 switch on
  useEffect(() => () => selesaiCetakLaporan(), []);

  const tampilkanHasil = (nama: Nama, t: Tampil | undefined) => {
    setHasil(t?.hasil ?? HASIL[nama]);
    if (nama === "slip") setForm(null);
    else if (nama === "batal") setBatal(null);
    else { setBayar(null); setMinta(null); }
    void muat();
    void muatLihat();
  };
  const selesai = (nama: Nama) => {
    const t = niat.tampilnya(nama) as Tampil | undefined;
    niat.selesai(nama);
    tampilkanHasil(nama, t);
  };
  // an ok answer that arrived while this screen was closed (decision 281): shown once as a finished result, then dropped
  useEffect(() => {
    for (const nama of NAMA_NIAT) {
      const x = niat.hasilTertunda(nama);
      if (!x) continue;
      niat.buangHasilTertunda(nama);
      if (x.tolak) {
        setTolak(x.jawaban as Jawaban);
        setTolakUntuk(untukTolak(x.jawaban as Jawaban, (x.tampil as Tampil | undefined)?.label));
        continue;
      }
      tampilkanHasil(nama, x.tampil as Tampil | undefined);
    }
    // once, when the screen is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** `dikirim`, `t`: the bayar_gaji payload of this request and its display copy (an admin's refusal for want of an approval opens the owner's
   *  approval on it). */
  const urus = (nama: Nama, h: HasilTulis<M>, dikirim: M | null = null, t: Tampil | null = null) => {
    if (h.jenis === "ok") selesai(nama);
    else if (h.jenis === "tolak") {
      if (nama === "bayar" && peran === "admin" && dikirim && t && dikirim.persetujuan_id == null && perluPersetujuanGaji(h.jawaban)) {
        const { versi: _v, persetujuan_id: _p, ...rincian } = dikirim;
        setMinta({ rincian, t });
        return;
      }
      setTolak(h.jawaban);
      // decision 382: the slip was paid after the cancel dialog showed it unpaid; the dialog closes so that it is opened again on the slip
      // read anew (with the money-back line)
      // (also an admin refused on a slip paid meanwhile: the read-anew dialog would otherwise promise a refund the admin cannot make)
      if (nama === "batal" && (h.jawaban.kode === "SLIP_GAJI_SUDAH_DIBAYAR" || h.jawaban.kode === "PERAN_TIDAK_BOLEH")) setBatal(null);
      // the employee, the slips or their status moved meanwhile: read again
      void muat();
      void muatLihat();
    } else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
  };
  const mulai = () => { setTolak(null); setHasil(null); setPesan(null); };

  const simpanSlip = async () => {
    if (!form || niat.tertutup("slip")) return;   // [rev 3.56] a press right after the ok, while the old form is still there, sends nothing and wipes no message
    mulai();
    const m = muatanSlip(form.f);
    if (!m.ok) { setPesan(m.pesan); return; }
    const t: Tampil = { label: `Slip gaji ${form.nama} · ${namaPeriode(form.f.periode)}`, periode: form.f.periode, hasil: `Slip gaji ${form.nama} disimpan`, form: form.f, nama: form.nama };
    urus("slip", await niat.tulis("slip", "simpan_slip_gaji", m.muatan, t));
  };
  const kirimBatal = async () => {
    if (!batal || !lihat || niat.tertutup("batal")) return;
    mulai();
    if (!batal.alasan.trim()) { setPesan("Alasan wajib diisi"); return; }
    const t: Tampil = { label: `Pembatalan slip ${lihat.nomor}`, periode: lihat.periode, hasil: `Slip ${lihat.nomor} dibatalkan`, slipId: lihat.id, alasan: batal.alasan };
    // sudah_dibayar: the status of the same slip copy the dialog's money-back line is drawn from (decision 382)
    urus("batal", await niat.tulis("batal", "batalkan_slip_gaji", muatanBatalSlip(lihat.id, batal.alasan, lihat.status === "dibayar"), t));
  };
  /** "Bayar gaji": the ticked slips that may still be paid, in the list's order; the owner directly, an admin through the approval. */
  const kirimBayar = async (m: M, t: Tampil) => {
    if (niat.tertutup("bayar")) return;
    mulai();
    urus("bayar", await niat.tulis("bayar", "bayar_gaji", m, t), m, t);
  };
  const bayarSekarang = () => {
    if (!bayar || niat.tertutup("bayar")) return;
    const pilih = (slip ?? []).filter((s) => slipBisaDibayar(s) && bayar.ids.includes(s.id));
    mulai();
    if (pilih.length === 0) { setPesan("Pilih slip yang dibayar."); return; }
    if (pilih.length > BATAS_SLIP_BAYAR) { setPesan(`Paling banyak ${BATAS_SLIP_BAYAR} slip sekali bayar.`); return; }
    const ids = pilih.map((s) => s.id);
    const total = jumlahSlip(pilih);
    const t: Tampil = {
      label: keteranganBayarGaji(periode, ids.length, total, bayar.tempat), periode,
      hasil: `Gaji ${namaPeriode(periode)} dibayar: ${ids.length} slip, ${rupiah(total)} dari ${LABEL_TEMPAT_GAJI[bayar.tempat]}`, bayar: { ids, tempat: bayar.tempat },
    };
    void kirimBayar(muatanBayarGaji(ids, bayar.tempat), t);
  };
  const disetujui = (pid: string) => {
    const x = minta;
    setMinta(null);
    if (x) void kirimBayar({ versi: 1, ...x.rincian, persetujuan_id: pid }, x.t);
  };

  const ulangKirim = async () => {
    if (!beku || niat.tertutup(beku)) return;
    mulai();
    const dikirim = niat.tertahan(beku)?.muatan ?? null;
    urus(beku, await niat.ulang(beku, AKSI_NIAT[beku]), dikirim, (niat.tampilnya(beku) as Tampil | undefined) ?? null);
  };
  const periksa = async () => {
    if (!beku || niat.tertutup(beku)) return;
    mulai();
    const j = await periksaNiat(niat, beku);
    if (j === null) return;
    if (typeof j === "string") return setPesan(j);
    selesai(beku);
  };
  const cetak = (daftar: SlipGaji[]) => {
    flushSync(() => { setHasil(null); setCetakan(daftar); });
    mulaiCetakLaporan("tegak");
    setTimeout(() => { window.print(); selesaiCetakLaporan(); }, 50);
  };

  const baris = (karyawan ?? []).filter((k) => k.aktif || (slip ?? []).some((s) => s.karyawanId === k.id));
  const dibatalkan = (slip ?? []).filter((s) => s.status === "dibatalkan");
  const semua = (slip ?? []).filter((s) => s.status !== "dibatalkan");
  const bolehBuat = periodeBoleh(periode, hariIni);
  const bisaBayar = (slip ?? []).filter(slipBisaDibayar);
  const sibukForm = kunci || form !== null || batal !== null || bayar !== null;
  return (
    <div className="flex max-w-6xl flex-col gap-3">
      <div className="jangan-cetak flex flex-col gap-3">
        <Judul kanan={<Tombol varian="kedua" onClick={() => { void muat(); void muatLihat(); }}>Muat ulang</Tombol>}>Gaji karyawan</Judul>
        {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
        {hasil ? <PesanInfo warna="hijau">{hasil}</PesanInfo> : null}
        {beku ? (
          <BannerBelumPasti label={(niat.tampilnya(beku) as Tampil | undefined)?.label} sebutan={SEBUTAN[beku]} sibuk={niat.sibuk}
            onUlang={() => void ulangKirim()} onPeriksa={() => void periksa()} />
        ) : null}
        <PesanTolak jawaban={tolak} judul={judulTolakGaji(tolak)}><BelumTercatat untuk={tolakUntuk} tolak={tolak} /></PesanTolak>

        {form ? (
          <Kartu aria-label="Form slip gaji">
            <FormSlipGaji f={form.f} nama={form.nama} ubah={(f) => setForm({ ...form, f })} kunci={kunci} onSimpan={() => void simpanSlip()}
              onBatal={() => { setForm(null); setTolak(null); setPesan(null); }} />
          </Kartu>
        ) : null}

        {bayar ? (
          <Kartu aria-label="Bayar gaji">
            <FormBayarGaji f={bayar} ubah={setBayar} periode={periode} admin={peran === "admin"} kunci={kunci || minta !== null}
              slip={(slip ?? []).filter((s) => slipBisaDibayar(s) || (beku === "bayar" && bayar.ids.includes(s.id)))}
              onBayar={bayarSekarang} onBatal={() => { setBayar(null); setTolak(null); setPesan(null); }} />
          </Kartu>
        ) : null}

        <Kartu aria-label="Slip gaji periode" judul={`Slip gaji ${namaPeriode(periode)}`}
          kanan={<div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-sm">Periode
              <input type="month" aria-label="Periode" className="rounded border border-slate-300 px-2 py-1" value={periode} min={PERIODE_AWAL} max={periodeAkhir(hariIni)}
                disabled={sibukForm} onChange={(e) => { if (PERIODE.test(e.target.value)) { mulai(); setLihatId(null); setPeriode(e.target.value); } }} />
            </label>
            <Tombol varian="kedua" disabled={semua.length === 0} onClick={() => cetak(semua)}>Cetak semua</Tombol>
            <Tombol disabled={sibukForm || bisaBayar.length === 0}
              onClick={() => { mulai(); setLihatId(null); setBayar({ ids: bisaBayar.map((s) => s.id), tempat: "kas" }); }}>Bayar gaji</Tombol>
          </div>}>
          {(karyawan === null || slip === null) && !pesan ? <p className="text-slate-500">Memuat…</p> : null}
          {karyawan !== null && slip !== null && baris.length === 0 ? <p className="ds-keterangan p-3 text-center">Belum ada karyawan aktif</p> : null}
          {slip !== null && baris.length ? (
            <div className="overflow-x-auto">
              <table className="ds-tabel" aria-label="Karyawan dan slip gaji">
                <thead><tr><th>Nama</th><th>Jabatan</th><th>Nomor slip</th><th>Status</th><th className="text-right">Total</th><th /></tr></thead>
                <tbody>
                  {baris.map((k) => {
                    const s = slipAktif(slip ?? [], k.id);
                    return (
                      <tr key={k.id} data-testid={`gaji-${k.id}`}>
                        <td>{k.nama}{!k.aktif ? <span className="ml-1"><Lencana>Nonaktif</Lencana></span> : null}</td>
                        <td>{k.jabatan ?? ""}</td>
                        <td>{s?.nomor ?? ""}</td>
                        <td>
                          {s ? <Lencana warna={WARNA_STATUS_SLIP[s.status]}>{LABEL_STATUS_SLIP[s.status]}</Lencana> : <Lencana>Belum ada slip</Lencana>}
                          {s?.status === "dibayar" ? <span className="block text-xs">{keteranganBayar(s)}</span> : null}
                        </td>
                        <td className="ds-angka-kolom">{s ? rupiah(s.total) : ""}</td>
                        <td className="whitespace-nowrap">
                          {s ? <Tombol varian="kedua" disabled={sibukForm} aria-label={`Lihat slip ${k.nama}`} onClick={() => { mulai(); setLihatId(s.id); }}>Lihat slip</Tombol>
                            : k.aktif ? <Tombol disabled={sibukForm || !bolehBuat} aria-label={`Buat slip ${k.nama}`}
                              onClick={() => { mulai(); setLihatId(null); setForm({ f: formSlipDari(k, periode), nama: k.nama }); }}>Buat slip</Tombol> : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
          {dibatalkan.length ? (
            <div className="mt-3">
              <h3 className="text-sm font-semibold">Slip dibatalkan</h3>
              <table className="ds-tabel" aria-label="Slip dibatalkan">
                <thead><tr><th>Nomor slip</th><th>Nama</th><th className="text-right">Total</th><th>Alasan</th><th /></tr></thead>
                <tbody>
                  {dibatalkan.map((s) => (
                    <tr key={s.id} className="text-slate-500">
                      <td>{s.nomor}</td><td>{s.karyawanNama}</td><td className="ds-angka-kolom">{rupiah(s.total)}</td><td>{s.batalAlasan ?? ""}</td>
                      <td><Tombol varian="kedua" disabled={sibukForm} aria-label={`Lihat slip ${s.nomor}`} onClick={() => { mulai(); setLihatId(s.id); }}>Lihat slip</Tombol></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </Kartu>

        {lihatId !== null ? (
          <Kartu aria-label="Slip gaji" judul={lihat ? `Slip ${lihat.nomor}` : "Slip gaji"}
            kanan={<Tombol varian="kedua" disabled={kunci || batal !== null} onClick={() => setLihatId(null)}>Tutup</Tombol>}>
            {lihat === undefined ? <p className="text-slate-500">Memuat…</p> : null}
            {lihat === null ? <PesanInfo warna="kuning">Slip gaji tidak ditemukan.</PesanInfo> : null}
            {lihat ? (
              <div className="flex flex-col gap-3">
                <RincianSlip s={lihat} />
                <div className="flex flex-wrap gap-2">
                  {lihat.status !== "dibatalkan" ? <Tombol varian="kedua" disabled={batal !== null} onClick={() => cetak([lihat])}>Cetak slip</Tombol> : null}
                  {bolehBatalSlip(lihat, peran) && !batal ? <Tombol varian="bahaya" disabled={kunci} onClick={() => { mulai(); setBatal({ alasan: "" }); }}>Batalkan slip</Tombol> : null}
                </div>
                {lihat.status === "dibayar" && peran !== "pemilik" ? <p className="text-sm text-slate-600">Slip yang sudah dibayar hanya bisa dibatalkan pemilik.</p> : null}
                {batal ? (
                  <fieldset disabled={kunci} aria-label="Batalkan slip" className="flex max-w-md flex-col gap-2">
                    <h3 className="font-semibold">Batalkan slip {lihat.nomor}</h3>
                    {lihat.status === "dibayar" && lihat.bayarTempat
                      ? <p className="text-sm">Gaji yang sudah dibayar {rupiah(lihat.total)} kembali ke {LABEL_TEMPAT_GAJI[lihat.bayarTempat]}.</p> : null}
                    <label className="text-sm">Alasan <input aria-label="Alasan" maxLength={200} autoFocus className="w-full rounded border px-2 py-1" value={batal.alasan}
                      onChange={(e) => setBatal({ alasan: e.target.value })} /></label>
                    <div className="flex gap-2">
                      <Tombol varian="bahaya" onClick={() => void kirimBatal()}>Batalkan slip</Tombol>
                      <Tombol varian="kedua" onClick={() => { setBatal(null); setTolak(null); setPesan(null); }}>Kembali</Tombol>
                    </div>
                  </fieldset>
                ) : null}
              </div>
            ) : null}
          </Kartu>
        ) : null}
      </div>
      {minta ? (
        <DialogPersetujuan toko={toko} jenisAksi="gaji" rincian={minta.rincian} alasanAwal={`Gaji ${namaPeriode(minta.t.periode)}`} keterangan={minta.t.label}
          onTutup={() => setMinta(null)} onDisetujui={disetujui} />
      ) : null}
      <div className="cetak-slip">
        {cetakan.map((s) => <LembarSlipGaji key={s.id} s={s} />)}
      </div>
    </div>
  );
}

/** "Bayar gaji": each payable slip of the period with a tick ("Pilih semua" too), "Bayar dari" (Kas kantor or Rekening) and the ticked total. */
function FormBayarGaji({ f, ubah, slip, periode, admin, kunci, onBayar, onBatal }: {
  f: FormBayar; ubah: (f: FormBayar) => void; slip: SlipGaji[]; periode: string; admin: boolean; kunci: boolean; onBayar: () => void; onBatal: () => void;
}) {
  const pilih = slip.filter((s) => f.ids.includes(s.id));
  const semua = slip.length > 0 && pilih.length === slip.length;
  const tanda = (id: string, on: boolean) => ubah({ ...f, ids: on ? [...f.ids.filter((x) => x !== id), id] : f.ids.filter((x) => x !== id) });
  return (
    <fieldset disabled={kunci} className="flex flex-col gap-2" aria-label="Bayar gaji">
      <h3 className="font-semibold">Bayar gaji · {namaPeriode(periode)}</h3>
      {slip.length === 0 ? <p className="ds-keterangan">Tidak ada slip yang belum dibayar.</p> : (
        <div className="overflow-x-auto">
          <table className="ds-tabel" aria-label="Slip yang dibayar">
            <thead><tr>
              <th><input type="checkbox" aria-label="Pilih semua" checked={semua} onChange={(e) => ubah({ ...f, ids: e.target.checked ? slip.map((s) => s.id) : [] })} /></th>
              <th>Nomor slip</th><th>Nama</th><th className="text-right">Total</th>
            </tr></thead>
            <tbody>
              {slip.map((s) => (
                <tr key={s.id}>
                  <td><input type="checkbox" aria-label={`Bayar ${s.nomor}`} checked={f.ids.includes(s.id)} onChange={(e) => tanda(s.id, e.target.checked)} /></td>
                  <td>{s.nomor}</td>
                  <td>{s.karyawanNama}{s.status !== "belum_dibayar" ? <span className="ml-1"><Lencana warna={WARNA_STATUS_SLIP[s.status]}>{LABEL_STATUS_SLIP[s.status]}</Lencana></span> : null}</td>
                  <td className="ds-angka-kolom">{rupiah(s.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <label className="text-sm">Bayar dari{" "}
        <select aria-label="Bayar dari" className="rounded border px-1" value={f.tempat} onChange={(e) => ubah({ ...f, tempat: e.target.value as TempatGaji })}>
          {(["kas", "rekening"] as const).map((t) => <option key={t} value={t}>{LABEL_TEMPAT_GAJI[t]}</option>)}
        </select>
      </label>
      <div className="text-base">{pilih.length} slip · Total <span className="font-semibold" data-testid="total-bayar-gaji">{rupiah(jumlahSlip(pilih))}</span></div>
      {admin ? <p className="text-sm text-slate-600">Admin: pembayaran gaji perlu persetujuan pemilik.</p> : null}
      <div className="flex gap-2">
        <Tombol disabled={pilih.length === 0} onClick={onBayar}>Bayar</Tombol>
        <Tombol varian="kedua" onClick={onBatal}>Batal</Tombol>
      </div>
    </fieldset>
  );
}

/** "Buat slip": the days, the amounts (pre-filled from the employee), the notes, PPh 21 and the live total (BigInt, the database's formula). */
function FormSlipGaji({ f, nama, ubah, kunci, onSimpan, onBatal }: {
  f: FormSlip; nama: string; ubah: (f: FormSlip) => void; kunci: boolean; onSimpan: () => void; onBatal: () => void;
}) {
  const { uangKehadiran, total } = hitungSlip(f);
  const angkaHari = (s: string) => s.replace(/\D/g, "").slice(0, 2);
  return (
    <fieldset disabled={kunci} className="flex max-w-md flex-col gap-2" aria-label="Buat slip">
      <h3 className="font-semibold">Buat slip · {nama} · {namaPeriode(f.periode)}</h3>
      <div className="flex gap-3">
        <label className="text-sm">Hari kerja <input aria-label="Hari kerja" inputMode="numeric" maxLength={2} autoFocus className="w-20 rounded border px-2 py-1" value={f.hariKerja}
          onChange={(e) => ubah({ ...f, hariKerja: angkaHari(e.target.value) })} /></label>
        <label className="text-sm">Hari hadir <input aria-label="Hari hadir" inputMode="numeric" maxLength={2} className="w-20 rounded border px-2 py-1" value={f.hariHadir}
          onChange={(e) => ubah({ ...f, hariHadir: angkaHari(e.target.value) })} /></label>
      </div>
      <InputUang id="gaji-pokok-slip" label="Gaji pokok" nilai={f.gajiPokok} ubah={(n) => ubah({ ...f, gajiPokok: n })} disabled={kunci} />
      <InputUang id="uang-hadir-slip" label="Uang hadir per hari" nilai={f.uangHadirPerHari} ubah={(n) => ubah({ ...f, uangHadirPerHari: n })} disabled={kunci} />
      <div className="text-sm">Uang kehadiran <span className="font-semibold" data-testid="uang-kehadiran">{rupiahBesar(uangKehadiran)}</span></div>
      <InputUang id="insentif-slip" label="Insentif" nilai={f.insentif} ubah={(n) => ubah({ ...f, insentif: n })} disabled={kunci} />
      <InputUang id="tambahan-slip" label="Tambahan" nilai={f.tambahan} ubah={(n) => ubah({ ...f, tambahan: n })} disabled={kunci} />
      <label className="text-sm">Keterangan tambahan <input aria-label="Keterangan tambahan" maxLength={200} className="w-full rounded border px-2 py-1" value={f.tambahanCatatan}
        onChange={(e) => ubah({ ...f, tambahanCatatan: e.target.value })} /></label>
      <InputUang id="potongan-slip" label="Potongan" nilai={f.potongan} ubah={(n) => ubah({ ...f, potongan: n })} disabled={kunci} />
      <label className="text-sm">Keterangan potongan <input aria-label="Keterangan potongan" maxLength={200} placeholder="mis. kasbon" className="w-full rounded border px-2 py-1"
        value={f.potonganCatatan} onChange={(e) => ubah({ ...f, potonganCatatan: e.target.value })} /></label>
      <InputUang id="pph21-slip" label="PPh 21" nilai={f.pph21} ubah={(n) => ubah({ ...f, pph21: n })} disabled={kunci} />
      <label className="text-sm">Catatan <input aria-label="Catatan" maxLength={200} className="w-full rounded border px-2 py-1" value={f.catatan} onChange={(e) => ubah({ ...f, catatan: e.target.value })} /></label>
      <div className="text-base">Total <span className={`font-semibold ${total < 0n ? "text-red-700" : ""}`} data-testid="total-slip">{rupiahBesar(total)}</span></div>
      <div className="flex gap-2">
        <Tombol onClick={onSimpan}>Simpan</Tombol>
        <Tombol varian="kedua" onClick={onBatal}>Batal</Tombol>
      </div>
    </fieldset>
  );
}

/** The lines of a slip, as the sheet prints them: Gaji pokok, Uang kehadiran, Insentif, Tambahan, Potongan, PPh 21 (minus), Total. */
function barisSlip(s: SlipGaji): { label: string; jumlah: number }[] {
  const r = [
    { label: "Gaji pokok", jumlah: s.gajiPokok },
    { label: `Uang kehadiran (${s.hariHadir} hari × ${rupiah(s.uangHadirPerHari)})`, jumlah: s.uangKehadiran },
  ];
  if (s.insentif > 0) r.push({ label: "Insentif", jumlah: s.insentif });
  if (s.tambahan > 0) r.push({ label: `Tambahan${s.tambahanCatatan ? ` (${s.tambahanCatatan})` : ""}`, jumlah: s.tambahan });
  if (s.potongan > 0) r.push({ label: `Potongan${s.potonganCatatan ? ` (${s.potonganCatatan})` : ""}`, jumlah: -s.potongan });
  if (s.pph21 > 0) r.push({ label: "PPh 21", jumlah: -s.pph21 });
  return r;
}

/** One slip on the screen: the lines, its status, who made it, its payment and its cancellation. */
function RincianSlip({ s }: { s: SlipGaji }) {
  return (
    <div className="flex flex-col gap-2 text-sm" data-testid="rincian-slip">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{s.karyawanNama}</span>{s.karyawanJabatan ? <span>· {s.karyawanJabatan}</span> : null}
        <span>· {namaPeriode(s.periode)}</span>
        <Lencana warna={WARNA_STATUS_SLIP[s.status]}>{LABEL_STATUS_SLIP[s.status]}</Lencana>
      </div>
      <div>Hari kerja {s.hariKerja} · Hari hadir {s.hariHadir}</div>
      <table className="ds-tabel max-w-lg" aria-label="Rincian slip">
        <tbody>
          {barisSlip(s).map((b) => <tr key={b.label}><td>{b.label}</td><td className="ds-angka-kolom">{rupiah(b.jumlah)}</td></tr>)}
          <tr><td className="font-semibold">Total</td><td className="ds-angka-kolom font-semibold" data-testid="total-rincian-slip">{rupiah(s.total)}</td></tr>
        </tbody>
      </table>
      {s.catatan ? <div>Catatan: {s.catatan}</div> : null}
      <div className="text-slate-600">Dibuat oleh {s.dibuatOlehNama ?? s.dibuatOleh} · {waktuTampil(s.dibuatPada)}</div>
      {s.bayarMutasiUangId ? <div className="text-slate-600">Dibayar {keteranganBayar(s)}{s.bayarOlehNama ? ` · oleh ${s.bayarOlehNama}` : ""}</div> : null}
      {s.status === "dibatalkan" ? (
        <div className="text-slate-600">Dibatalkan oleh {s.batalOlehNama ?? s.batalOleh ?? ""} · {waktuTampil(s.batalPada)}{s.batalAlasan ? ` · Alasan: ${s.batalAlasan}` : ""}</div>
      ) : null}
    </div>
  );
}

/**
 * The A4 sheet "SLIP GAJI": the store's letterhead (nama nota, alamat, telepon, NPWP while PKP: as VSlipGaji gives it), Nomor, Periode, Nama,
 * Jabatan, the days, the lines, Total and Terbilang, a note, and two signature spaces ("Diterima oleh" with the employee's name, "Disetujui
 * oleh"). Shown only while it prints (app.css: `.lembar-slip` under html.cetak-laporan, one sheet per page); in the page for the screen
 * readers and the tests.
 */
export function LembarSlipGaji({ s }: { s: SlipGaji }) {
  const { kop } = s;
  return (
    <section className="lembar-slip" aria-label="Lembar slip gaji">
      <div className="lembar-slip-kop">
        <div className="font-bold">{kop.namaNota}</div>
        {kop.alamat ? <div>{kop.alamat}</div> : null}
        {kop.telepon ? <div>Telp. {kop.telepon}</div> : null}
        {kop.npwp ? <div>NPWP {kop.npwp}</div> : null}
      </div>
      <h1 className="lembar-slip-judul">SLIP GAJI</h1>
      <table className="lembar-slip-data">
        <tbody>
          <tr><th>Nomor</th><td>{s.nomor}</td></tr>
          <tr><th>Tanggal</th><td>{tanggalTampil(s.tanggal)}</td></tr>
          <tr><th>Periode</th><td>{namaPeriode(s.periode)}</td></tr>
          <tr><th>Nama</th><td>{s.karyawanNama}</td></tr>
          {s.karyawanJabatan ? <tr><th>Jabatan</th><td>{s.karyawanJabatan}</td></tr> : null}
          <tr><th>Hari kerja</th><td>{s.hariKerja} hari · hadir {s.hariHadir} hari</td></tr>
        </tbody>
      </table>
      <table className="lembar-slip-baris">
        <tbody>
          {barisSlip(s).map((b) => <tr key={b.label}><td>{b.label}</td><td className="angka">{rupiah(b.jumlah)}</td></tr>)}
          <tr className="lembar-slip-total"><th>Total</th><td className="angka" data-testid="cetak-total-slip">{rupiah(s.total)}</td></tr>
          <tr><th>Terbilang</th><td data-testid="cetak-terbilang-slip">{terbilangRupiah(s.total)}</td></tr>
        </tbody>
      </table>
      {s.catatan ? <div className="lembar-slip-catatan">Catatan: {s.catatan}</div> : null}
      <div className="lembar-slip-tanda">
        <div><div>Diterima oleh</div><div className="ruang-tanda-tangan" /><div>{s.karyawanNama}</div></div>
        <div><div>Disetujui oleh</div><div className="ruang-tanda-tangan" /><div /></div>
      </div>
    </section>
  );
}
