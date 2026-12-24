// [rev 3.48] (decisions 332-335) "Cek faktur pajak" (8.4): the admin (where admin_penuh) and the owner confirm each received faktur pajak
// masukan against the supplier's or the ekspedisi's invoice (cek_faktur_masukan), record a faktur still awaited (catat_faktur_masukan,
// also for a freight bill: pembagian_ongkir_id) and cancel a standing one with a reason. The consultant of a store that is not
// laporanPemilikSaja reads it only. Tabs "Supplier" (purchases) and "Ekspedisi" (freight bills), a month (posting date) and a status
// filter; every figure, difference and status is the read's (VCekFaktur); the database decides. The PPN decision stays on the owner's
// Keputusan PPN screen.
// Every write sends under ONE request key per intent (useNiat, storage name `cek-faktur`): kept after a refusal, ended at ok. When the
// outcome is unknown the request is FROZEN with its key: the screen and the store select are locked; only "Kirim ulang" (the same
// request) or "Periksa" (what the database stored) is possible. It comes back frozen after leaving the screen, and an ok that landed
// meanwhile is shown once on return, on its row's tab with the row open.
// [rev 3.48] (decision 336) The period is a month or "4 bulan terakhir" (URL parameter `periode`, used by the admin home's tiles); a
// cancellation names the faktur shown (faktur_masukan_id): one replaced meanwhile is refused FAKTUR_SUDAH_DIGANTI and the list is read again.
import type { Aksi, DataCekFakturMasukan, Jawaban } from "@pos/kontrak";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import {
  adalahStatusCek, bacaCekFaktur, catatanWajib, LABEL_STATUS_CEK, muatanCek, muatanFakturBatal, muatanFakturDiterima, PETUNJUK_CATATAN,
  PERIODE_EMPAT_BULAN, PILIHAN_STATUS_CEK, rentangBulan, rentangEmpatBulan, TAB_CEK,
} from "../data/cek-faktur.ts";
import type { BarisCekFaktur, JenisCekFaktur, StatusCekFaktur } from "../data/jenis-laporan.ts";
import { jawabanLokal } from "../data/kirim.ts";
import type { FakturForm } from "../data/pembelian.ts";
import { rupiahBesar, tanggalTampil, tanggalWib, waktuTampil } from "../data/waktu.ts";
import { BannerBelumPasti, DaftarPeringatan, IsianFaktur, judulDppKosong, periksaNiat, tolakDppKosong } from "../komponen/beli.tsx";
import { bolehPajak } from "../komponen/Kerangka.tsx";
import { useBaca } from "../komponen/kirim.ts";
import { BelumTercatat, type UntukTolak, untukTolak } from "../komponen/BelumTercatat.tsx";
import { type HasilTulis, useNiat } from "../komponen/niat.ts";
import { adaUangSalah, fokusUangSalah, Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

type M = Record<string, unknown>;

/** Who may check, record and cancel here: the owner, and the admin of a store whose admin_penuh is on (the consultant reads only). */
export function bolehCekFaktur(k: { peran: string; toko: { adminPenuh?: boolean } } | null | undefined): boolean {
  return !!k && (k.peran === "pemilik" || (k.peran === "admin" && k.toko.adminPenuh === true));
}

export function HalCekFaktur() {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  if (!bolehPajak(tokoAktif)) {
    const lain = tokoAktif.peran === "admin" ? " (admin bila pemilik mengizinkan di pengaturan toko)" : "";
    return <PesanInfo warna="kuning">Cek faktur pajak hanya untuk pemilik{lain}.</PesanInfo>;
  }
  // keyed by store: a switch reopens the screen empty (no row, form or request key of the other store stays)
  return <CekFakturToko key={tokoAktif.toko.id} />;
}

/** The intents of this screen: the check, recording a faktur, cancelling the standing one. */
type NamaCek = "cek" | "faktur" | "faktur-batal";
const NAMA_CEK: readonly NamaCek[] = ["cek", "faktur", "faktur-batal"];
const AKSI_CEK: Record<NamaCek, Aksi> = { cek: "cek_faktur_masukan", faktur: "catat_faktur_masukan", "faktur-batal": "catat_faktur_masukan" };
const SEBUTAN_CEK: Record<NamaCek, string> = { cek: "pemeriksaan faktur", faktur: "faktur masukan", "faktur-batal": "pembatalan faktur" };
/** The display copy kept with an intent: the banner's label, the row it was for, and the form as it was sent. */
/** [rev 3.56] The faktur form of this screen: the DPP box starts empty (null) and has to be typed; a typed 0 is 0. */
type IsiFakturCek = Pick<FakturForm, "nomor" | "tanggal" | "ppn" | "npwp"> & { dpp: number | null };
interface TampilCek { label: string; jenis: JenisCekFaktur; dokumenId: string; catatan?: string; faktur?: IsiFakturCek | null; alasanFaktur?: string }

function teksHasil(nama: NamaCek, jawaban: Jawaban): string {
  if (nama === "faktur") return "Faktur masukan dicatat";
  if (nama === "faktur-batal") return "Faktur masukan dibatalkan";
  const d = jawaban.data as DataCekFakturMasukan | null;
  return d?.cek_faktur_masukan.hasil === "beda" ? "Faktur ditandai beda" : "Faktur ditandai cocok";
}

const bulanIni = () => tanggalWib(new Date()).slice(0, 7);
const kunciBaris = (r: Pick<BarisCekFaktur, "jenis" | "dokumenId">) => `${r.jenis}:${r.dokumenId}`;

function CekFakturToko() {
  const { adapter, tokoAktif } = useApp();
  const baca = useBaca();
  const toko = tokoAktif!.toko.id;
  const tulis = bolehCekFaktur(tokoAktif);
  const niat = useNiat(toko, { simpan: "cek-faktur", tutupSetelahOk: "sampai-bersih", simpanTolak: true });
  const [param, aturParam] = useSearchParams();
  // a request restored frozen (this screen was left and opened again) shows its row and form, locked, as they were sent
  const [pulih] = useState<TampilCek | null>(() => {
    const n = NAMA_CEK.find((x) => niat.tidakPasti(x));
    return n ? ((niat.tampilnya(n) as TampilCek | undefined) ?? null) : null;
  });
  const jenis: JenisCekFaktur = param.get("jenis") === "ongkir" ? "ongkir" : "pembelian";
  const statusParam = param.get("status");
  const status: StatusCekFaktur | "" = adalahStatusCek(statusParam) ? statusParam : "";
  const bulanParam = param.get("bulan") ?? "";
  const bulan = rentangBulan(bulanParam) ? bulanParam : bulanIni();
  const empatBulan = param.get("periode") === PERIODE_EMPAT_BULAN;
  const ubahParam = (k: string, v: string) => {
    const p = new URLSearchParams(param);
    if (v) p.set(k, v); else p.delete(k);
    aturParam(p, { replace: true });
  };

  // a restored request opens on its own tab
  useEffect(() => {
    if (pulih && pulih.jenis !== jenis) ubahParam("jenis", pulih.jenis === "ongkir" ? "ongkir" : "");
    // once, when the screen is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [daftar, setDaftar] = useState<BarisCekFaktur[] | null>(null);
  const [terpotong, setTerpotong] = useState(false);
  const [pesan, setPesan] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  /** [rev 3.56] what a refusal that landed while this screen was closed was about */
  const [tolakUntuk, setTolakUntuk] = useState<UntukTolak | null>(null);
  const [usang, setUsang] = useState(false);   // [rev 3.56] just saved and not read again yet: the opened row still shows its old buttons
  const [hasil, setHasil] = useState<{ teks: string; peringatan: Jawaban["peringatan"] } | null>(null);
  const [pilih, setPilih] = useState<string | null>(pulih ? kunciBaris(pulih) : null);
  const [catatan, setCatatan] = useState(pulih?.catatan ?? "");
  /** the Catatan hint is on for this row although the read saw no difference: "Tandai beda" was pressed, or the database asked for it */
  const [mintaCatatan, setMintaCatatan] = useState(false);
  const [faktur, setFaktur] = useState<IsiFakturCek | null>(pulih?.faktur ?? null);
  const [alasanFaktur, setAlasanFaktur] = useState(pulih?.alasanFaktur ?? "");
  /** The request whose outcome is unknown, if any: while there is one the screen is locked and nothing else may be sent. */
  const beku = NAMA_CEK.find((n) => niat.tidakPasti(n)) ?? null;
  const kunciForm = beku !== null || niat.sibuk;

  const minta = useRef(0);
  const muat = useCallback(async () => {
    const n = ++minta.current;
    const r = empatBulan ? rentangEmpatBulan(bulanIni())! : rentangBulan(bulan)!;
    const h = await baca(() => bacaCekFaktur(adapter, toko, { dari: r.dari, sampai: r.sampai, jenis, status: status || null }));
    if (n !== minta.current) return;
    if (!h.ok) { setDaftar(null); setTerpotong(false); setPesan(h.pesan); return; }
    setPesan(null);
    setDaftar(h.nilai.baris);
    setTerpotong(h.nilai.terpotong);
  }, [adapter, baca, toko, bulan, empatBulan, jenis, status]);
  useEffect(() => { void muat(); }, [muat]);

  /** Open a row (or close it): its forms start empty. */
  const bukaBaris = (k: string | null) => {
    setPilih(k);
    setCatatan("");
    setMintaCatatan(false);
    setFaktur(null);
    setAlasanFaktur("");
    setTolak(null);
  };

  const tampilkanHasil = (nama: NamaCek, jawaban: Jawaban) => {
    setHasil({ teks: teksHasil(nama, jawaban), peringatan: jawaban.peringatan });
    setCatatan("");
    setMintaCatatan(false);
    if (nama === "faktur") setFaktur(null);
    else if (nama === "faktur-batal") setAlasanFaktur("");
    setUsang(true);
    void muat().finally(() => setUsang(false));
  };
  const selesai = (nama: NamaCek, jawaban: Jawaban) => {
    niat.selesai(nama);
    tampilkanHasil(nama, jawaban);
  };
  // an ok answer that arrived while this screen was closed: shown once as a finished result, on its row's tab with the row open, then dropped
  useEffect(() => {
    for (const nama of NAMA_CEK) {
      const x = niat.hasilTertunda(nama);
      if (!x) continue;
      niat.buangHasilTertunda(nama);
      const t = x.tampil as TampilCek | undefined;
      if (t) {
        setPilih(kunciBaris(t));
        if (t.jenis !== jenis) ubahParam("jenis", t.jenis === "ongkir" ? "ongkir" : "");
      }
      if (x.tolak) {
        setTolak(x.jawaban as Jawaban);
        setTolakUntuk(untukTolak(x.jawaban as Jawaban, t?.label));
        continue;
      }
      tampilkanHasil(nama, x.jawaban as Jawaban);
    }
    // once, when the screen is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const urus = (nama: NamaCek, h: HasilTulis<M>) => {
    if (h.jenis === "ok") selesai(nama, h.jawaban);
    else if (h.jenis === "tolak") {
      setTolak(h.jawaban);
      const r = (h.jawaban.rincian ?? {}) as { kolom?: unknown };
      if (h.jawaban.kode === "ALASAN_WAJIB" && r.kolom === "catatan") setMintaCatatan(true);
      // the faktur was cancelled or replaced meanwhile (or the document reversed): the list is read again
      if (["FAKTUR_SUDAH_DIGANTI", "FAKTUR_SUDAH_DITERIMA", "FAKTUR_BELUM_DITERIMA", "PEMBELIAN_SUDAH_DIBALIK", "PEMBAGIAN_ONGKIR_SUDAH_DIBALIK"].includes(h.jawaban.kode)) void muat();
    } else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
    // "periksa": the request is frozen; the banner offers the same request again
  };

  const jalankan = async (nama: NamaCek, r: BarisCekFaktur, muatan: M, label: string) => {
    if (niat.tertutup(nama)) return;
    setTolak(null);
    setHasil(null);
    setPesan(null);
    const salinan: TampilCek = { label, jenis: r.jenis, dokumenId: r.dokumenId, catatan, faktur, alasanFaktur };
    urus(nama, await niat.tulis(nama, AKSI_CEK[nama], muatan, salinan));
  };
  /** [rev 3.56] An empty DPP box sends nothing (it was recorded as a DPP of Rp 0); a typed 0 goes to the database. As on Pembelian. */
  const simpanFaktur = (r: BarisCekFaktur, f: IsiFakturCek) => {
    if (niat.tertutup("faktur")) return;
    if (f.dpp === null) {
      setHasil(null);
      setPesan(null);
      if (!adaUangSalah()) return setTolak(tolakDppKosong("catat_faktur_masukan"));
      fokusUangSalah();
      return setTolak(jawabanLokal("catat_faktur_masukan", "", "MUATAN_TIDAK_VALID", { kolom: "uang", lokal: true }));
    }
    void jalankan("faktur", r, muatanFakturDiterima(r, { ...f, dpp: f.dpp }), `Faktur masukan ${f.nomor.trim()}`);
  };
  const ulangKirim = async () => {
    if (!beku || niat.tertutup(beku)) return;
    setPesan(null);
    setTolak(null);
    urus(beku, await niat.ulang(beku, AKSI_CEK[beku]));
  };
  const periksa = async () => {
    if (!beku || niat.tertutup(beku)) return;
    setPesan(null);
    setTolak(null);
    const j = await periksaNiat(niat, beku);
    if (j === null) return;
    if (typeof j === "string") return setPesan(j);
    selesai(beku, j);
  };

  const tandai = (r: BarisCekFaktur, h: "cocok" | "beda") => {
    if (!r.fakturMasukanId || niat.tertutup("cek")) return;
    // the device's check is a convenience (the database refuses with ALASAN_WAJIB all the same): nothing is sent without a required Catatan
    if (catatanWajib(r, h) && !catatan.trim()) { setMintaCatatan(true); return; }
    void jalankan("cek", r, muatanCek(r.fakturMasukanId, h, catatan), `${h === "cocok" ? "Tandai cocok" : "Tandai beda"} faktur ${r.nomorFaktur ?? ""}`);
  };

  const label = TAB_CEK.find((t) => t.jenis === jenis)!.label;
  const terpilih = daftar?.find((r) => kunciBaris(r) === pilih) ?? null;
  const banner = beku ? (
    <BannerBelumPasti label={(niat.tampilnya(beku) as TampilCek | undefined)?.label} sebutan={SEBUTAN_CEK[beku]} sibuk={niat.sibuk}
      onUlang={() => void ulangKirim()} onPeriksa={() => void periksa()} />
  ) : null;

  return (
    <div className="flex max-w-7xl flex-col gap-3">
      <Judul>Cek faktur pajak</Judul>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {hasil ? <div><PesanInfo warna="hijau">{hasil.teks}</PesanInfo><DaftarPeringatan peringatan={hasil.peringatan} /></div> : null}
      {banner}
      <PesanTolak jawaban={tolak} judul={judulDppKosong(tolak)}><BelumTercatat untuk={tolakUntuk} tolak={tolak} /></PesanTolak>
      <fieldset disabled={kunciForm} className="flex flex-col gap-3">
        <div role="tablist" aria-label="Jenis dokumen" className="flex gap-2">
          {TAB_CEK.map((t) => (
            <Tombol key={t.jenis} role="tab" aria-selected={t.jenis === jenis} varian={t.jenis === jenis ? "pilih" : "kedua"}
              onClick={() => { if (t.jenis !== jenis) { bukaBaris(null); ubahParam("jenis", t.jenis === "ongkir" ? "ongkir" : ""); } }}>{t.label}</Tombol>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label className="flex flex-col">Bulan
            <input type="month" aria-label="Bulan" className="rounded border border-slate-300 px-2 py-1" value={empatBulan ? "" : bulan}
              onChange={(e) => {
                if (!rentangBulan(e.target.value)) return;
                const p = new URLSearchParams(param);
                p.set("bulan", e.target.value);
                p.delete("periode");
                aturParam(p, { replace: true });
              }} />
          </label>
          <Tombol varian={empatBulan ? "pilih" : "kedua"} aria-pressed={empatBulan}
            onClick={() => ubahParam("periode", empatBulan ? "" : PERIODE_EMPAT_BULAN)}>4 bulan terakhir</Tombol>
          <label className="flex flex-col">Status
            <select aria-label="Status" className="rounded border border-slate-300 px-2 py-1" value={status} onChange={(e) => ubahParam("status", e.target.value)}>
              <option value="">Semua</option>
              {PILIHAN_STATUS_CEK.map((s) => <option key={s} value={s}>{LABEL_STATUS_CEK[s]}</option>)}
            </select>
          </label>
          <Tombol varian="kedua" onClick={() => void muat()}>Muat ulang</Tombol>
        </div>
        {daftar === null && !pesan ? <p className="text-slate-500">Memuat…</p> : null}
        {daftar !== null ? (
          <TabelCek daftar={daftar} label={label} pilih={pilih} buka={(k) => bukaBaris(k === pilih ? null : k)} />
        ) : null}
        {terpotong ? <PesanInfo warna="kuning">Daftar terlalu panjang: hanya sebagian yang tampil. Pilih status untuk mempersempit.</PesanInfo> : null}
        {terpilih ? (
          <RincianCek r={terpilih} label={label} tulis={tulis} catatan={catatan} setCatatan={setCatatan}
            petunjuk={!catatan.trim() && (terpilih.adaSelisih === true || mintaCatatan)} tandai={(h) => tandai(terpilih, h)}
            faktur={faktur} setFaktur={setFaktur} alasanFaktur={alasanFaktur} setAlasanFaktur={setAlasanFaktur}
            simpanFaktur={() => { if (faktur) simpanFaktur(terpilih, faktur); }}
            batalFaktur={() => void jalankan("faktur-batal", terpilih, muatanFakturBatal(terpilih, alasanFaktur), "Pembatalan faktur masukan")} usang={usang} />
        ) : null}
      </fieldset>
    </div>
  );
}

/** A difference cell: marked when the database says it differs. */
function Beda({ beda, children, uji }: { beda: boolean | null; children: React.ReactNode; uji?: string }) {
  return (
    <td data-testid={uji} data-beda={beda ? "ya" : undefined} className={`whitespace-nowrap ${beda ? "bg-red-100 font-semibold text-red-800" : ""}`}>{children}</td>
  );
}
const selisihUang = (n: bigint | null) => (n === null ? "–" : n > 0n ? `+${rupiahBesar(n)}` : rupiahBesar(n));
const teksNpwp = (r: BarisCekFaktur) => (r.npwpBeda === null || !r.fakturMasukanId ? "–" : r.npwpBeda ? "Beda" : r.npwpPenjual && r.supplierNpwp ? "Sama" : "–");
const teksTanggal = (r: BarisCekFaktur) => (r.fakturSetelahInvoice === null ? "–" : r.fakturSetelahInvoice ? "Setelah invoice" : "Sesuai");

function TabelCek({ daftar, label, pilih, buka }: { daftar: BarisCekFaktur[]; label: string; pilih: string | null; buka: (k: string) => void }) {
  if (daftar.length === 0) return <p className="text-sm text-slate-500">Tidak ada dokumen pada bulan dan status ini.</p>;
  return (
    <div className="overflow-x-auto rounded bg-white">
      <table className="tabel-daftar w-full text-sm" aria-label="Daftar cek faktur">
        <thead>
          <tr className="text-left">
            <th rowSpan={2}>{label}</th>
            <th colSpan={5} className="border-l text-center">Invoice</th>
            <th colSpan={5} className="border-l text-center">Faktur pajak</th>
            <th colSpan={4} className="border-l text-center">Selisih</th>
            <th rowSpan={2} className="border-l">Status</th>
            <th rowSpan={2} />
          </tr>
          <tr className="border-b text-left">
            <th className="border-l">Nomor</th><th>Tanggal</th><th className="text-right">DPP</th><th className="text-right">PPN</th><th className="text-right">Total</th>
            <th className="border-l">Nomor</th><th>Tanggal</th><th>NPWP</th><th className="text-right">DPP</th><th className="text-right">PPN</th>
            <th className="border-l">NPWP</th><th>DPP</th><th>PPN</th><th>Tanggal</th>
          </tr>
        </thead>
        <tbody>
          {daftar.map((r) => {
            const k = kunciBaris(r);
            return (
              <tr key={k} data-testid={`cek-${r.nomor}`} className={`border-b align-top ${k === pilih ? "bg-blue-50" : ""}`}>
                <td>{r.supplierNama}</td>
                <td className="border-l font-mono">{r.nomor}</td>
                <td className="whitespace-nowrap">{tanggalTampil(r.tanggalDokumen)}</td>
                <td className="whitespace-nowrap text-right">{r.dppInvoice === null ? "–" : rupiahBesar(r.dppInvoice)}</td>
                <td className="whitespace-nowrap text-right">{rupiahBesar(r.ppnInvoice)}</td>
                <td className="whitespace-nowrap text-right">{rupiahBesar(r.totalInvoice)}</td>
                <td className="border-l font-mono">{r.nomorFaktur ?? "–"}</td>
                <td className="whitespace-nowrap">{r.tanggalFaktur ? tanggalTampil(r.tanggalFaktur) : "–"}</td>
                <td className="font-mono">{r.npwpPenjual ?? "–"}</td>
                <td className="whitespace-nowrap text-right">{r.dppFaktur === null ? "–" : rupiahBesar(r.dppFaktur)}</td>
                <td className="whitespace-nowrap text-right">{r.ppnFaktur === null ? "–" : rupiahBesar(r.ppnFaktur)}</td>
                <Beda beda={r.npwpBeda}>{teksNpwp(r)}</Beda>
                <Beda beda={r.dppBeda}>{selisihUang(r.selisihDpp)}</Beda>
                <Beda beda={r.ppnBeda}>{selisihUang(r.selisihPpn)}</Beda>
                <Beda beda={r.fakturSetelahInvoice}>{teksTanggal(r)}</Beda>
                <td className="whitespace-nowrap border-l" data-testid="status-cek">{LABEL_STATUS_CEK[r.status]}</td>
                <td><Tombol varian="kedua" aria-label={`Buka ${r.nomor}`} aria-expanded={k === pilih} onClick={() => buka(k)}>{k === pilih ? "Tutup" : "Buka"}</Tombol></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** One row opened: "Invoice" beside "Faktur pajak", the "Selisih", the newest check, and what the owner or the admin may do. */
function RincianCek(p: {
  r: BarisCekFaktur; label: string; tulis: boolean; catatan: string; setCatatan: (s: string) => void; petunjuk: boolean; tandai: (h: "cocok" | "beda") => void;
  faktur: IsiFakturCek | null; setFaktur: (f: IsiFakturCek | null) => void; alasanFaktur: string; setAlasanFaktur: (s: string) => void;
  simpanFaktur: () => void; batalFaktur: () => void; usang: boolean;
}) {
  const { r } = p;
  const hari = tanggalWib(new Date());
  const baris = (judul: string, isi: React.ReactNode, beda?: boolean | null) => (
    <Fragment key={judul}>
      <dt className="text-slate-500">{judul}</dt>
      <dd data-beda={beda ? "ya" : undefined} className={beda ? "rounded bg-red-100 px-1 font-semibold text-red-800" : ""}>{isi}</dd>
    </Fragment>
  );
  return (
    <section aria-label={`Dokumen ${r.nomor}`} className="flex flex-col gap-3 rounded bg-white p-3 text-sm">
      <h2 className="font-semibold">{r.jenis === "ongkir" ? "Tagihan ongkir" : "Pembelian"} {r.nomor} · {r.supplierNama}</h2>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div aria-label="Invoice" role="group" className="rounded border p-2">
          <h3 className="mb-1 font-semibold">Invoice</h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            {baris("Nomor", <span className="font-mono">{r.nomor}</span>)}
            {baris("Tanggal", tanggalTampil(r.tanggalDokumen))}
            {baris(p.label, r.supplierNama)}
            {baris("NPWP", <span className="font-mono">{r.supplierNpwp ?? "–"}</span>, r.npwpBeda)}
            {baris("DPP", r.dppInvoice === null ? "–" : rupiahBesar(r.dppInvoice), r.dppBeda)}
            {baris("PPN", rupiahBesar(r.ppnInvoice), r.ppnBeda)}
            {baris("Total", rupiahBesar(r.totalInvoice))}
          </dl>
        </div>
        <div aria-label="Faktur pajak" role="group" className="rounded border p-2">
          <h3 className="mb-1 font-semibold">Faktur pajak</h3>
          {r.fakturMasukanId ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              {baris("Nomor", <span className="font-mono">{r.nomorFaktur}</span>)}
              {baris("Tanggal", tanggalTampil(r.tanggalFaktur), r.fakturSetelahInvoice)}
              {baris("NPWP", <span className="font-mono">{r.npwpPenjual ?? "–"}</span>, r.npwpBeda)}
              {baris("DPP", r.dppFaktur === null ? "–" : rupiahBesar(r.dppFaktur), r.dppBeda)}
              {baris("PPN", r.ppnFaktur === null ? "–" : rupiahBesar(r.ppnFaktur), r.ppnBeda)}
            </dl>
          ) : <p className="text-slate-500">Belum ada faktur pajak.</p>}
        </div>
      </div>
      {r.fakturMasukanId ? (
        <div aria-label="Selisih" role="group" className="rounded border p-2">
          <h3 className="mb-1 font-semibold">Selisih</h3>
          {r.adaSelisih ? (
            <ul className="list-disc pl-5" data-testid="daftar-selisih">
              {r.npwpBeda ? <li data-beda="ya" className="font-semibold text-red-800">NPWP faktur berbeda dengan NPWP {p.label.toLowerCase()}</li> : null}
              {r.dppBeda ? <li data-beda="ya" className="font-semibold text-red-800">DPP {selisihUang(r.selisihDpp)}</li> : null}
              {r.ppnBeda ? <li data-beda="ya" className="font-semibold text-red-800">PPN {selisihUang(r.selisihPpn)}</li> : null}
              {r.fakturSetelahInvoice ? <li data-beda="ya" className="font-semibold text-red-800">Tanggal faktur setelah tanggal invoice</li> : null}
            </ul>
          ) : <p data-testid="daftar-selisih">Tidak ada selisih.</p>}
        </div>
      ) : null}
      <div data-testid="status-rincian">
        Status: <span className="font-semibold">{LABEL_STATUS_CEK[r.status]}</span>
        {r.cekId ? <> · dicek {r.cekOlehNama ?? r.cekOleh ?? ""}, {waktuTampil(r.cekPada)}{r.cekCatatan ? <> · Catatan: {r.cekCatatan}</> : null}</> : null}
      </div>

      {p.tulis && r.fakturMasukanId ? (
        <div className="flex flex-col gap-2 rounded border p-2">
          <label className="flex flex-col">Catatan
            <textarea aria-label="Catatan" maxLength={200} rows={2} className="rounded border px-2 py-1" value={p.catatan} onChange={(e) => p.setCatatan(e.target.value)} />
          </label>
          {p.petunjuk ? <p role="note" className="text-amber-800">{PETUNJUK_CATATAN}</p> : null}
          <div className="flex gap-2">
            <Tombol disabled={p.usang} onClick={() => p.tandai("cocok")}>Tandai cocok</Tombol>
            <Tombol varian="bahaya" disabled={p.usang} onClick={() => p.tandai("beda")}>Tandai beda</Tombol>
          </div>
        </div>
      ) : null}

      {p.tulis && !r.fakturMasukanId ? (p.faktur ? (
        <div className="flex flex-col gap-2 rounded border p-2">
          <IsianFaktur dppBolehKosong nilai={p.faktur} ubah={p.setFaktur} />
          <div className="flex gap-2">
            <Tombol onClick={p.simpanFaktur}>Simpan faktur</Tombol>
            <Tombol varian="kedua" onClick={() => p.setFaktur(null)}>Batal</Tombol>
          </div>
        </div>
      ) : (
        <div><Tombol varian="kedua" disabled={p.usang} onClick={() => p.setFaktur({ nomor: "", tanggal: hari, dpp: null, ppn: Number(r.ppnInvoice), npwp: "" })}>Catat faktur diterima</Tombol></div>
      )) : null}

      {p.tulis && r.fakturMasukanId ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col">Alasan membatalkan faktur
            <input aria-label="Alasan batal faktur" maxLength={200} className="rounded border px-2 py-1" value={p.alasanFaktur} onChange={(e) => p.setAlasanFaktur(e.target.value)} />
          </label>
          <Tombol varian="kedua" disabled={p.usang} onClick={p.batalFaktur}>Batalkan faktur</Tombol>
        </div>
      ) : null}
    </section>
  );
}
