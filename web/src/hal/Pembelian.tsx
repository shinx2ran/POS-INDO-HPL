// Purchases (4.6, 4.7): the list of bills of a date range (purchases and freight bills, this store only),
// one purchase with its lines, freight shares, faktur masukan rows and what is left to pay, and the
// owner's follow-ups: record or cancel the faktur, attach counter cash already paid out, Koreksi and
// Batalkan (each with the owner's own approval at the till, 6.2), and the freight bill entry and reversal.
// [rev 3.13 re-check] (decision 281) Every write here sends under ONE request key per intent (useNiat: kept after a refusal, ended at
// ok; storage names `daftar-beli`, `pembelian-<id>`, `ongkir`). When the outcome is unknown the request is FROZEN with its key: the
// form and the store select are locked; only "Kirim ulang" (the same request) or "Periksa" (what the database stored) is possible. It
// comes back frozen after leaving the screen, and an ok that landed meanwhile is shown once on return. An approval decided after the
// screen was left sends nothing.
import type { Aksi, DataBatalkanPembelian, DataKaitkanKasPembelian, DataSimpanPembagianOngkir, Jawaban } from "@pos/kontrak";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import type { KasPembelianTunai, PembelianDetail, Supplier, TagihanSupplier } from "../data/jenis.ts";
import { jawabanLokal } from "../data/kirim.ts";
import type { FakturForm } from "../data/pembelian.ts";
import { bidangTanggal, saring } from "../data/saring.ts";
import { qtyTampil, rupiah, tanggalTampil, tanggalWib } from "../data/waktu.ts";
import { BannerBelumPasti, DaftarPeringatan, GerbangPembelian, geserHari, IsianFaktur, judulDppKosong, PILIHAN_STATUS_TAGIHAN, PilihSupplier, cocokStatusTagihan, periksaNiat, statusTagihan, tolakDppKosong, uang } from "../komponen/beli.tsx";
import { useBaca } from "../komponen/kirim.ts";
import { BelumTercatat, type UntukTolak, untukTolak } from "../komponen/BelumTercatat.tsx";
import { type HasilTulis, useNiat } from "../komponen/niat.ts";
import { DialogPersetujuan } from "../komponen/Persetujuan.tsx";
import { SaringDaftar, TidakCocok } from "../komponen/SaringDaftar.tsx";
import { adaUangSalah, fokusUangSalah, InputUang, Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

type Peringatan = Jawaban["peringatan"];
type M = Record<string, unknown>;

export function HalPembelian() {
  return <GerbangPembelian><DaftarBeli /></GerbangPembelian>;
}

/** The one intent of the list: the reversal of a freight bill. Its display copy names the bill. */
const NAMA_BATAL_ONGKIR = "batal";
interface TampilOngkir { label: string; nomor: string }

/** The most rows one read of the list brings (the read and the "Hanya N baris" note both use it). */
export const BATAS_PEMBELIAN = 500;

/** What the search box looks at in a bill row: what the table shows (dates in both styles) and the plain kind. */
const bidangTagihan = (t: TagihanSupplier) => [
  ...bidangTanggal(t.tanggalDokumen), t.jenis === "pembelian" ? "Pembelian" : "Ongkir", t.nomor, t.supplierNama, t.total, t.sisa,
  ...bidangTanggal(t.jatuhTempo), statusTagihan(t),
];

function DaftarBeli() {
  const { adapter, tokoAktif } = useApp();
  const baca = useBaca();
  const navigate = useNavigate();
  const toko = tokoAktif!.toko.id;
  const niat = useNiat(toko, { simpan: "daftar-beli", tutupSetelahOk: "sampai-bersih", simpanTolak: true });
  const pemilik = tokoAktif!.peran === "pemilik";
  const hari = tanggalWib(new Date());
  const [dari, setDari] = useState(`${hari.slice(0, 8)}01`);
  const [sampai, setSampai] = useState(hari);
  const [daftar, setDaftar] = useState<TagihanSupplier[] | null>(null);
  const [cari, setCari] = useState("");
  const [statusPilih, setStatusPilih] = useState("");
  const [jenisPilih, setJenisPilih] = useState("");
  const [supplierPilih, setSupplierPilih] = useState("");
  const [pesan, setPesan] = useState<string | null>(null);
  const [batal, setBatal] = useState<{ t: TagihanSupplier; alasan: string; minta: boolean; kirim?: boolean } | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  /** [rev 3.56] what a refusal that landed while this screen was closed was about */
  const [tolakUntuk, setTolakUntuk] = useState<UntukTolak | null>(null);
  const [hasil, setHasil] = useState<{ teks: string; peringatan: Peringatan } | null>(null);

  // a chosen supplier that no longer occurs in the loaded rows is cleared for good, so it cannot come back with a later reload
  useEffect(() => {
    if (!daftar) return;
    const ids = new Set(daftar.map((t) => t.supplierId));
    setSupplierPilih((s) => (s === "" || (ids.size > 1 && ids.has(s)) ? s : ""));
  }, [daftar]);

  const muat = useCallback(async () => {
    const h = await baca(() => adapter.daftarPembelian(toko, dari, sampai, BATAS_PEMBELIAN, 0));
    if (h.ok) setDaftar(h.nilai);
    else setPesan(h.pesan);
  }, [adapter, baca, toko, dari, sampai]);
  useEffect(() => { void muat(); }, [muat]);

  /** Show the ok answer of the reversal (also one that landed while this screen was closed). */
  const tampilkanHasil = (jawaban: Jawaban, t: TampilOngkir | undefined) => {
    setHasil({ teks: `Tagihan ongkir ${t?.nomor ?? ""} dibatalkan`, peringatan: jawaban.peringatan });
    setBatal(null);
    void muat();
  };
  /** The reversal is done (the answer is ok, from the send or from Periksa): its key ends here. */
  const selesai = (jawaban: Jawaban) => {
    const t = niat.tampilnya(NAMA_BATAL_ONGKIR) as TampilOngkir | undefined;
    niat.selesai(NAMA_BATAL_ONGKIR);
    tampilkanHasil(jawaban, t);
  };
  // an ok answer that arrived while this screen was closed (decision 281): shown once as a finished result, then dropped
  useEffect(() => {
    const x = niat.hasilTertunda(NAMA_BATAL_ONGKIR);
    if (!x) return;
    niat.buangHasilTertunda(NAMA_BATAL_ONGKIR);
    if (x.tolak) {
      setTolak(x.jawaban as Jawaban);
      return setTolakUntuk(untukTolak(x.jawaban as Jawaban, (x.tampil as TampilOngkir | undefined)?.label));
    }
    tampilkanHasil(x.jawaban as Jawaban, x.tampil as TampilOngkir | undefined);
    // once, when the screen is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const urus = (h: HasilTulis<M>) => {
    if (h.jenis === "ok") selesai(h.jawaban);
    else if (h.jenis === "tolak") { setTolak(h.jawaban); setBatal((b) => (b ? { ...b, minta: false, kirim: false } : b)); }
    else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
    else if (h.jenis === "sibuk") setBatal((b) => (b ? { ...b, minta: false, kirim: false } : b));
    // "periksa": the reversal is frozen; the banner offers the same request again
  };

  const batalkanOngkir = async (pid: string) => {
    if (!batal || niat.tertutup(NAMA_BATAL_ONGKIR)) return;
    setTolak(null);
    setPesan(null);
    // the approval dialog gives way to the banner while the request is on its way or frozen
    setBatal({ ...batal, minta: false, kirim: true });
    urus(await niat.tulis(NAMA_BATAL_ONGKIR, "batalkan_pembagian_ongkir",
      { versi: 1, pembagian_ongkir_id: batal.t.pembagianOngkirId, alasan: batal.alasan.trim(), persetujuan_id: pid },
      { label: `Pembatalan tagihan ongkir ${batal.t.nomor}`, nomor: batal.t.nomor } satisfies TampilOngkir));
  };
  const ulang = async () => {
    setPesan(null);
    setTolak(null);
    urus(await niat.ulang(NAMA_BATAL_ONGKIR, "batalkan_pembagian_ongkir"));
  };
  /** After an unknown outcome: what the database stored under the kept key (only an ok answer counts as arrived). */
  const periksa = async () => {
    setPesan(null);
    setTolak(null);
    const j = await periksaNiat(niat, NAMA_BATAL_ONGKIR);
    if (j === null) return;
    if (typeof j === "string") return setPesan(j);
    selesai(j);
  };
  const beku = niat.tidakPasti(NAMA_BATAL_ONGKIR);
  const kunciForm = beku || niat.sibuk;
  // suppliers named in the loaded rows; a chosen one that no longer occurs (after a reload) counts as "Semua"
  const pemasok = [...new Map((daftar ?? []).map((t) => [t.supplierId, t.supplierNama])).entries()].sort((a, b) => a[1].localeCompare(b[1], "id"));
  const adaPemasok = pemasok.length > 1;
  const supplierEf = adaPemasok && pemasok.some(([id]) => id === supplierPilih) ? supplierPilih : "";
  const tampil = saring((daftar ?? []).filter((t) => cocokStatusTagihan(t, statusPilih) && (!jenisPilih || t.jenis === jenisPilih) && (!supplierEf || t.supplierId === supplierEf)), cari, bidangTagihan);
  // totals leave out reversed bills (dibalik)
  const dihitung = tampil.filter((t) => !t.dibalik);
  const jumlahDibalik = tampil.length - dihitung.length;
  const saringan = [
    { label: "Status", nilai: statusPilih, ubah: setStatusPilih, pilihan: PILIHAN_STATUS_TAGIHAN },
    { label: "Jenis", nilai: jenisPilih, ubah: setJenisPilih, pilihan: [{ nilai: "", label: "Semua" }, { nilai: "pembelian", label: "Pembelian" }, { nilai: "ongkir", label: "Ongkir" }] },
    ...(adaPemasok ? [{ label: "Supplier", nilai: supplierEf, ubah: setSupplierPilih, pilihan: [{ nilai: "", label: "Semua" }, ...pemasok.map(([id, nama]) => ({ nilai: id, label: nama }))] }] : []),
  ];

  return (
    <div className="max-w-6xl">
      <Judul kanan={<div className="flex gap-2">
        <Tombol onClick={() => navigate("/pembelian/baru")}>Pembelian baru</Tombol>
        <Tombol varian="kedua" onClick={() => navigate("/pembelian/ongkir")}>Tagihan ongkir baru</Tombol>
      </div>}>Pembelian</Judul>
      <SaringDaftar nilai={cari} ubah={setCari} placeholder="Cari nomor, supplier, jumlah, status, jatuh tempo"
        tanggal={{ dari, sampai, ubahDari: setDari, ubahSampai: setSampai, ariaDari: "Dari tanggal", ariaSampai: "Sampai tanggal" }}
        saringan={saringan} sesudahHapus={() => { setStatusPilih(""); setJenisPilih(""); setSupplierPilih(""); }} hasil={{ tampil: tampil.length, total: daftar?.length ?? 0 }} />
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {daftar && daftar.length >= BATAS_PEMBELIAN ? <PesanInfo warna="kuning">Hanya {daftar.length} baris pertama yang dimuat. Persempit tanggal untuk melihat sisanya.</PesanInfo> : null}
      {hasil ? <div className="mb-2"><PesanInfo warna="hijau">{hasil.teks}</PesanInfo><DaftarPeringatan peringatan={hasil.peringatan} /></div> : null}
      {beku ? (
        <BannerBelumPasti label={(niat.tampilnya(NAMA_BATAL_ONGKIR) as TampilOngkir | undefined)?.label} sebutan="pembatalan tagihan ongkir" sibuk={niat.sibuk}
          onUlang={() => void ulang()} onPeriksa={() => void periksa()} />
      ) : null}
      <PesanTolak jawaban={tolak}><BelumTercatat untuk={tolakUntuk} tolak={tolak} /></PesanTolak>
      <div className="overflow-x-auto rounded bg-white">
        <table className="tabel-daftar w-full text-sm" aria-label="Daftar pembelian">
          <thead><tr className="border-b text-left"><th>Tanggal</th><th>Jenis</th><th>Nomor</th><th>Supplier</th><th className="text-right">Total</th><th className="text-right">Sisa</th><th>Jatuh tempo</th><th>Status</th><th /></tr></thead>
          <tbody>
            {tampil.map((t) => (
              <tr key={t.tagihanId} className="border-b">
                <td className="whitespace-nowrap">{tanggalTampil(t.tanggalDokumen)}</td>
                <td>{t.jenis === "pembelian" ? "Pembelian" : "Ongkir"}</td>
                <td className="whitespace-nowrap">{t.pembelianId ? <Link className="text-blue-700 underline" to={`/pembelian/${t.pembelianId}`}>{t.nomor}</Link> : t.nomor}</td>
                <td>{t.supplierNama}</td>
                <td className="whitespace-nowrap text-right">{rupiah(t.total)}</td>
                <td className="whitespace-nowrap text-right">{rupiah(t.sisa)}</td>
                <td className="whitespace-nowrap">{tanggalTampil(t.jatuhTempo)}</td>
                <td>{statusTagihan(t)}</td>
                <td>{pemilik && t.pembagianOngkirId && !t.dibalik ? <Tombol varian="bahaya" disabled={kunciForm} onClick={() => { setTolak(null); niat.selesai(NAMA_BATAL_ONGKIR); setBatal({ t, alasan: "", minta: false }); }}>Batalkan</Tombol> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {tampil.length ? (
        <p className="mt-1 text-right text-sm" data-testid="jumlah-tagihan">
          {dihitung.length} tagihan · Total {rupiah(dihitung.reduce((a, t) => a + t.total, 0))} · Sisa {rupiah(dihitung.reduce((a, t) => a + Math.max(t.sisa, 0), 0))}
          {dihitung.some((t) => t.sisa < 0) ? ` · Lebih bayar ${rupiah(dihitung.reduce((a, t) => a + Math.max(-t.sisa, 0), 0))}` : ""}
          {jumlahDibalik ? ` · ${jumlahDibalik} dibalik tidak dihitung` : ""}
          {daftar && daftar.length >= BATAS_PEMBELIAN ? " · hanya dari baris yang dimuat" : ""}
        </p>
      ) : null}
      {daftar?.length === 0 ? <p className="text-slate-400">Tidak ada pembelian pada tanggal ini</p> : null}
      {!!daftar?.length && !tampil.length ? <TidakCocok onHapus={() => { setCari(""); setStatusPilih(""); setJenisPilih(""); setSupplierPilih(""); }} /> : null}
      {batal && !batal.minta && !batal.kirim ? (
        <section aria-label="Batalkan tagihan ongkir" className="mt-3 flex items-end gap-2 rounded bg-white p-3">
          <label className="flex flex-col text-sm">Alasan membatalkan ongkir {batal.t.nomor}<input aria-label="Alasan batal ongkir" maxLength={200} className="rounded border px-2 py-1" value={batal.alasan} onChange={(e) => setBatal({ ...batal, alasan: e.target.value })} /></label>
          <Tombol varian="bahaya" disabled={!batal.alasan.trim() || kunciForm} onClick={() => setBatal({ ...batal, minta: true })}>Batalkan ongkir</Tombol>
          <Tombol varian="kedua" onClick={() => setBatal(null)}>Tutup</Tombol>
        </section>
      ) : null}
      {batal?.minta ? (
        <DialogPersetujuan toko={toko} jenisAksi="batalkan_pembagian_ongkir" rujukanId={batal.t.pembagianOngkirId} rincian={{ nomor: batal.t.nomor, jumlah: batal.t.total }}
          alasanAwal={batal.alasan} keterangan={`Tagihan ongkir ${batal.t.nomor} · ${rupiah(batal.t.total)}`} onTutup={() => setBatal({ ...batal, minta: false })}
          onDisetujui={(pid) => void batalkanOngkir(pid)} />
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- detail

export function HalPembelianDetail() {
  const { id = "" } = useParams();
  // keyed by the purchase: a link to another purchase (the old one of a Koreksi) is a new screen, so its requests and form are its own
  return <GerbangPembelian><DetailBeli key={id} /></GerbangPembelian>;
}

/** The intents of one purchase: recording and cancelling its faktur masukan, attaching counter cash, and cancelling the purchase. */
type NamaBeli = "faktur" | "faktur-batal" | "kait" | "batal";
const NAMA_BELI: readonly NamaBeli[] = ["faktur", "faktur-batal", "kait", "batal"];
const AKSI_BELI: Record<NamaBeli, Aksi> = { faktur: "catat_faktur_masukan", "faktur-batal": "catat_faktur_masukan", kait: "kaitkan_kas_pembelian", batal: "batalkan_pembelian" };
const SEBUTAN_BELI: Record<NamaBeli, string> = { faktur: "faktur masukan", "faktur-batal": "pembatalan faktur", kait: "kaitan kas", batal: "pembatalan pembelian" };
/** [rev 3.56] The faktur form of one purchase: `dpp` null = the box is empty. The DPP is not proposed (the read of a purchase does not carry it). */
type IsiFakturBeli = Pick<FakturForm, "nomor" | "tanggal" | "ppn" | "npwp"> & { dpp: number | null };
/** The display copy kept with an intent: the banner's label and the form as it was sent. */
interface TampilBeli { label: string; faktur?: IsiFakturBeli | null; alasanFaktur?: string; kait?: { mutasiUangId: string; jumlah: number } | null }
/** The text of an ok answer. */
function teksBeli(nama: NamaBeli, jawaban: Jawaban): string {
  if (nama === "faktur") return "Faktur masukan dicatat";
  if (nama === "faktur-batal") return "Faktur masukan dibatalkan";
  if (nama === "kait") return `Kas dikaitkan, sisa utang ${rupiah((jawaban.data as DataKaitkanKasPembelian).sisa_utang)}`;
  const d = jawaban.data as DataBatalkanPembelian;
  return `Pembelian dibatalkan${d.kredit_supplier ? `, kredit supplier ${rupiah(d.kredit_supplier)}` : ""}`;
}

const fakturBerlaku = (p: PembelianDetail) => p.faktur.filter((x) => x.jenis === "diterima").length > p.faktur.filter((x) => x.jenis === "dibatalkan").length;
/** [rev 3.48] (decision 336) The standing faktur's id as _faktur_berlaku picks it: the newest 'diterima' row (the read lists the rows
 *  newest first; a stable sort on dibuat_pada keeps that order on a tie), null while none stands. A cancellation names it, so a faktur
 *  replaced meanwhile is refused FAKTUR_SUDAH_DIGANTI, not cancelled unseen. */
const idFakturBerlaku = (p: PembelianDetail): string | null => (!fakturBerlaku(p) ? null
  : [...p.faktur].filter((x) => x.jenis === "diterima").sort((a, b) => (a.dibuatPada < b.dibuatPada ? 1 : a.dibuatPada > b.dibuatPada ? -1 : 0))[0]?.id ?? null);

function DetailBeli() {
  const { adapter, tokoAktif } = useApp();
  const baca = useBaca();
  const navigate = useNavigate();
  const { id = "" } = useParams();
  const toko = tokoAktif!.toko.id;
  const niat = useNiat(toko, { simpan: `pembelian-${id}`, tutupSetelahOk: "sampai-bersih", simpanTolak: true });
  const pemilik = tokoAktif!.peran === "pemilik";
  const hari = tanggalWib(new Date());
  const [p, setP] = useState<PembelianDetail | null | undefined>(undefined);
  const [tagihan, setTagihan] = useState<TagihanSupplier | null>(null);
  const [kas, setKas] = useState<KasPembelianTunai[]>([]);
  const [pesan, setPesan] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  /** [rev 3.56] what a refusal that landed while this screen was closed was about */
  const [tolakUntuk, setTolakUntuk] = useState<UntukTolak | null>(null);
  const [hasil, setHasil] = useState<{ teks: string; peringatan: Peringatan } | null>(null);
  // a request restored frozen (this screen was left and opened again) shows its form, locked, as it was sent
  const [pulih] = useState<TampilBeli | null>(() => {
    const n = NAMA_BELI.find((x) => niat.tidakPasti(x));
    return n ? ((niat.tampilnya(n) as TampilBeli | undefined) ?? null) : null;
  });
  const [faktur, setFaktur] = useState<IsiFakturBeli | null>(pulih?.faktur ?? null);
  const [alasanFaktur, setAlasanFaktur] = useState(pulih?.alasanFaktur ?? "");
  const [kait, setKait] = useState<{ mutasiUangId: string; jumlah: number } | null>(pulih?.kait ?? null);
  const [batal, setBatal] = useState<{ alasan: string; minta: boolean } | null>(null);
  /** The request whose outcome is unknown, if any: while there is one the forms are locked and nothing else may be sent. */
  const beku = NAMA_BELI.find((n) => niat.tidakPasti(n)) ?? null;
  const kunciForm = beku !== null || niat.sibuk;

  const muat = useCallback(async () => {
    const h = await baca(async () => {
      const d = await adapter.pembelianById(toko, id);
      // VUtangSupplier lists open bills only (sisa <> 0); a settled one is Lunas, or Dibalik when a reversal names it
      const t = d ? (await adapter.tagihanSupplier(toko, d.supplierId)).find((x) => x.pembelianId === d.id) ?? null : null;
      const balik = d && !t ? (await adapter.pembelianByNomor(toko, d.supplierId, d.nomorNota.trim().toLowerCase())).some((x) => x.membalikPembelianId === d.id) : false;
      const k = pemilik ? await adapter.kasPembelianTunai(toko, geserHari(hari, -31)) : [];
      return { d, t, k, balik };
    });
    if (!h.ok) return setPesan(h.pesan);
    const { d, t, balik } = h.nilai;
    setP(d);
    setTagihan(t ?? (d ? { supplierId: d.supplierId, supplierNama: d.supplierNama, jenis: "pembelian", tagihanId: d.id, pembelianId: d.id, pembagianOngkirId: null,
      nomor: d.nomorNota, tanggalDokumen: d.tanggalNota, jatuhTempo: d.jatuhTempo, total: d.total, dibalik: balik, dibayar: balik ? 0 : d.total, sisa: 0, lewat: false, umurHari: null } : null));
    setKas(h.nilai.k.filter((x) => x.sisa > 0));
  }, [adapter, baca, toko, id, pemilik, hari]);
  useEffect(() => { void muat(); }, [muat]);

  /** Show the ok answer of a request (also one that landed while this screen was closed). */
  const tampilkanHasil = (nama: NamaBeli, jawaban: Jawaban) => {
    setHasil({ teks: teksBeli(nama, jawaban), peringatan: jawaban.peringatan });
    if (nama === "faktur") setFaktur(null);
    else if (nama === "faktur-batal") setAlasanFaktur("");
    else if (nama === "kait") setKait(null);
    void muat();
  };
  /** The request is done (the answer is ok, from the send or from Periksa): its key ends here. */
  const selesai = (nama: NamaBeli, jawaban: Jawaban) => {
    niat.selesai(nama);
    tampilkanHasil(nama, jawaban);
  };
  // an ok answer that arrived while this screen was closed (decision 281): shown once as a finished result, then dropped
  useEffect(() => {
    for (const nama of NAMA_BELI) {
      const x = niat.hasilTertunda(nama);
      if (!x) continue;
      niat.buangHasilTertunda(nama);
      if (x.tolak) {
        setTolak(x.jawaban as Jawaban);
        setTolakUntuk(untukTolak(x.jawaban as Jawaban, (x.tampil as TampilBeli | undefined)?.label));
        continue;
      }
      tampilkanHasil(nama, x.jawaban as Jawaban);
    }
    // once, when the screen is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const urus = (nama: NamaBeli, h: HasilTulis<M>) => {
    if (h.jenis === "ok") selesai(nama, h.jawaban);
    else if (h.jenis === "tolak") {
      setTolak(h.jawaban);
      // [rev 3.48] (decision 336) the faktur shown was cancelled or replaced meanwhile: the purchase is read again (the refusal says so)
      if (h.jawaban.kode === "FAKTUR_SUDAH_DIGANTI") void muat();
    } else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
    // "periksa": the request is frozen; the banner offers the same request again
  };

  const jalankan = async (nama: NamaBeli, muatan: M, label: string) => {
    if (niat.tertutup(nama)) return;   // [rev 3.56] a press right after the ok, while the old form is still there, sends nothing and wipes no message
    setTolak(null);
    setHasil(null);
    setPesan(null);
    // the form as it is now is kept with the intent: a screen opened again shows it, locked, if the outcome is unknown
    const salinan: TampilBeli = { label, faktur, alasanFaktur, kait };
    urus(nama, await niat.tulis(nama, AKSI_BELI[nama], muatan, salinan));
  };
  /** [rev 3.56] An empty DPP box sends nothing (it was recorded as a DPP of Rp 0); a typed 0 goes to the database. */
  const simpanFaktur = async (idBeli: string, x: IsiFakturBeli) => {
    if (niat.tertutup("faktur")) return;
    if (x.dpp === null) {
      setHasil(null);
      setPesan(null);
      if (!adaUangSalah()) return setTolak(tolakDppKosong("catat_faktur_masukan"));
      fokusUangSalah();
      return setTolak(jawabanLokal("catat_faktur_masukan", "", "MUATAN_TIDAK_VALID", { kolom: "uang", lokal: true }));
    }
    await jalankan("faktur", {
      versi: 1, pembelian_id: idBeli, jenis: "diterima", nomor_faktur: x.nomor.trim(), tanggal_faktur: x.tanggal, dpp: x.dpp, ppn: x.ppn,
      ...(x.npwp.trim() ? { npwp_penjual: x.npwp.trim() } : {}), alasan: null,
    }, `Faktur masukan ${x.nomor.trim()}`);
  };
  const ulangKirim = async () => {
    if (!beku) return;
    setPesan(null);
    setTolak(null);
    urus(beku, await niat.ulang(beku, AKSI_BELI[beku]));
  };
  /** After an unknown outcome: what the database stored under the kept key (only an ok answer counts as arrived). */
  const periksa = async () => {
    if (!beku) return;
    setPesan(null);
    setTolak(null);
    const j = await periksaNiat(niat, beku);
    if (j === null) return;
    if (typeof j === "string") return setPesan(j);
    selesai(beku, j);
  };
  const banner = beku ? (
    <BannerBelumPasti label={(niat.tampilnya(beku) as TampilBeli | undefined)?.label} sebutan={SEBUTAN_BELI[beku]} sibuk={niat.sibuk}
      onUlang={() => void ulangKirim()} onPeriksa={() => void periksa()} />
  ) : null;

  if (pesan && p === undefined) return <div>{banner}<PesanInfo warna="kuning">{pesan}</PesanInfo></div>;
  if (p === undefined) return <div>{banner}<p className="text-slate-500">Memuat…</p></div>;
  if (p === null) return <div>{banner}<PesanInfo warna="kuning">Pembelian tidak ditemukan di toko ini.</PesanInfo></div>;
  const dibalik = tagihan?.dibalik ?? false;
  const berlaku = fakturBerlaku(p);

  return (
    <div className="flex max-w-6xl flex-col gap-3">
      <Judul kanan={<Link className="text-sm text-blue-700 underline" to="/pembelian">Daftar pembelian</Link>}>Pembelian {p.nomorNota}</Judul>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {hasil ? <div><PesanInfo warna="hijau">{hasil.teks}</PesanInfo><DaftarPeringatan peringatan={hasil.peringatan} /></div> : null}
      {banner}
      <PesanTolak jawaban={tolak} judul={judulDppKosong(tolak)}><BelumTercatat untuk={tolakUntuk} tolak={tolak} /></PesanTolak>
      <section aria-label="Ringkasan" className="grid grid-cols-2 gap-x-6 gap-y-1 rounded bg-white p-3 text-sm sm:grid-cols-4">
        <div>Supplier<div className="font-semibold">{p.supplierNama}</div></div>
        <div>Tanggal nota<div>{tanggalTampil(p.tanggalNota)}</div></div>
        <div>Diterima<div>{tanggalTampil(p.tanggalTerima)}</div></div>
        <div>Cara bayar<div>{p.caraBayar === "tunai" ? "Tunai" : `Tempo, jatuh tempo ${tanggalTampil(p.jatuhTempo)}`}</div></div>
        <div>Harga barang<div>{rupiah(p.hargaJual)}</div></div>
        <div>PPN<div data-testid="ppn-detail">{rupiah(p.ppn)}{p.ppn ? (p.ppnDapatDikreditkan ? " (dapat dikreditkan)" : " (masuk modal)") : ""}</div></div>
        <div>Total<div className="font-bold" data-testid="total-detail">{rupiah(p.total)}</div></div>
        <div>Status<div data-testid="status-tagihan">{tagihan ? `${statusTagihan(tagihan)} · dibayar ${rupiah(tagihan.dibayar)} · sisa ${rupiah(tagihan.sisa)}` : "–"}</div></div>
        {p.menggantiPembelianId ? <div className="sm:col-span-4">Pengganti dari <Link className="text-blue-700 underline" to={`/pembelian/${p.menggantiPembelianId}`}>pembelian lama</Link></div> : null}
        {p.catatan ? <div className="sm:col-span-4">Catatan: {p.catatan}</div> : null}
      </section>
      <div className="overflow-x-auto rounded bg-white">
        <table className="tabel-daftar w-full text-sm" aria-label="Baris pembelian">
          <thead><tr className="border-b text-left"><th>#</th><th>Barang</th><th>Qty</th><th className="text-right">Harga</th><th className="text-right">Jumlah</th><th className="text-right">PPN</th><th className="text-right">Modal / {""}satuan dasar</th><th>Ongkir</th></tr></thead>
          <tbody>
            {p.baris.map((b) => (
              <tr key={b.id} className="border-b align-top">
                <td>{b.noBaris}</td>
                <td>{b.kodeBarang} · {b.namaBarang}</td>
                <td className="whitespace-nowrap">{qtyTampil(b.qty)} {b.satuan}</td>
                <td className="whitespace-nowrap text-right">{rupiah(b.hargaSatuan)}</td>
                <td className="whitespace-nowrap text-right">{rupiah(b.jumlah)}</td>
                <td className="whitespace-nowrap text-right">{rupiah(b.ppn)}</td>
                <td className="whitespace-nowrap text-right">{rupiah(b.biayaSatuan)}</td>
                <td className="text-xs">{b.ongkir.map((o) => `${o.nomorTagihan}${o.jenis === "pembalikan" ? " (dibalik)" : ""}: ${rupiah(o.bagian)}`).join("; ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <fieldset disabled={kunciForm} className="flex flex-col gap-3">
        <section aria-label="Faktur masukan" className="flex flex-col gap-2 rounded bg-white p-3 text-sm">
          <h2 className="font-semibold">Faktur pajak masukan</h2>
          {!p.supplierPkp ? <p className="text-slate-500">Supplier bukan PKP: tidak ada faktur pajak.</p> : null}
          {p.faktur.map((x) => (
            <div key={x.id}>{x.jenis === "diterima" ? `Diterima ${x.nomorFaktur} (${tanggalTampil(x.tanggalFaktur)}), DPP ${uang(x.dpp)}, PPN ${uang(x.ppn)}${x.dapatDikreditkan ? ", dapat dikreditkan" : ""}` : `Dibatalkan: ${x.alasan ?? ""}`}</div>
          ))}
          {p.supplierPkp && !dibalik && !berlaku ? (faktur ? (
            <div className="flex flex-col gap-2">
              <IsianFaktur dppBolehKosong nilai={faktur} ubah={setFaktur} />
              <div className="flex gap-2">
                <Tombol onClick={() => void simpanFaktur(p.id, faktur)}>Simpan faktur</Tombol>
                <Tombol varian="kedua" onClick={() => setFaktur(null)}>Batal</Tombol>
              </div>
            </div>
          ) : <div><Tombol varian="kedua" onClick={() => setFaktur({ nomor: "", tanggal: hari, dpp: null, ppn: p.ppn, npwp: "" })}>Catat faktur diterima</Tombol></div>) : null}
          {berlaku && !dibalik ? (
            <div className="flex items-end gap-2">
              <label className="flex flex-col">Alasan membatalkan faktur<input aria-label="Alasan batal faktur" maxLength={200} className="rounded border px-2 py-1" value={alasanFaktur} onChange={(e) => setAlasanFaktur(e.target.value)} /></label>
              <Tombol varian="kedua" onClick={() => void jalankan("faktur-batal",
                { versi: 1, pembelian_id: p.id, jenis: "dibatalkan", faktur_masukan_id: idFakturBerlaku(p), alasan: alasanFaktur.trim() || null },
                "Pembatalan faktur masukan")}>Batalkan faktur</Tombol>
            </div>
          ) : null}
        </section>

        {pemilik && !dibalik && tagihan && tagihan.sisa > 0 && kas.length ? (
          <section aria-label="Kaitkan kas" className="flex flex-wrap items-end gap-2 rounded bg-white p-3 text-sm">
            <label className="flex flex-col">Uang laci yang sudah keluar untuk nota ini
              <select aria-label="Kas pembelian tunai" className="rounded border px-2 py-1" value={kait?.mutasiUangId ?? ""}
                onChange={(e) => { const k = kas.find((x) => x.mutasiUangId === e.target.value); setKait(k ? { mutasiUangId: k.mutasiUangId, jumlah: Math.min(k.sisa, tagihan.sisa) } : null); }}>
                <option value="">– pilih –</option>
                {kas.map((k) => <option key={k.mutasiUangId} value={k.mutasiUangId}>{tanggalTampil(k.tanggal)} · {k.catatan ?? "tanpa catatan"} · sisa {rupiah(k.sisa)}</option>)}
              </select>
            </label>
            {kait ? <InputUang id="jumlah-kait" label="Jumlah dikaitkan" nilai={kait.jumlah} ubah={(n) => setKait({ ...kait, jumlah: n })} /> : null}
            <Tombol disabled={!kait} onClick={() => void jalankan("kait",
              { versi: 1, mutasi_uang_id: kait!.mutasiUangId, pembelian_id: p.id, jumlah: kait!.jumlah }, `Kaitan kas ${rupiah(kait!.jumlah)}`)}>Kaitkan</Tombol>
          </section>
        ) : null}

        {pemilik && !dibalik && p.jenis === "pembelian" ? (
          <section aria-label="Koreksi atau batalkan" className="flex flex-wrap items-end gap-2 rounded bg-white p-3 text-sm">
            <Tombol varian="kedua" onClick={() => navigate(`/pembelian/${p.id}/koreksi`)}>Koreksi</Tombol>
            {batal && !batal.minta ? <>
              <label className="flex flex-col">Alasan membatalkan<input aria-label="Alasan batal pembelian" maxLength={200} className="rounded border px-2 py-1" value={batal.alasan} onChange={(e) => setBatal({ ...batal, alasan: e.target.value })} /></label>
              <Tombol varian="bahaya" disabled={!batal.alasan.trim()} onClick={() => setBatal({ ...batal, minta: true })}>Batalkan pembelian</Tombol>
              <Tombol varian="kedua" onClick={() => setBatal(null)}>Tutup</Tombol>
            </> : <Tombol varian="bahaya" onClick={() => setBatal({ alasan: "", minta: false })}>Batalkan…</Tombol>}
            <p className="w-full text-xs text-slate-500">Membatalkan mengeluarkan barang dari stok; yang sudah dibayar menjadi kredit supplier. Pembelian yang sudah kena tagihan ongkir: batalkan ongkirnya dulu.</p>
          </section>
        ) : null}
      </fieldset>
      {batal?.minta ? (
        <DialogPersetujuan toko={toko} jenisAksi="batalkan_pembelian" rujukanId={p.id} rincian={{ nomor_nota: p.nomorNota, total: p.total }} alasanAwal={batal.alasan}
          keterangan={`Pembelian ${p.nomorNota} · ${rupiah(p.total)}`} onTutup={() => setBatal({ ...batal, minta: false })}
          onDisetujui={(pid) => {
            const a = batal.alasan.trim();
            setBatal(null);
            void jalankan("batal", { versi: 1, pembelian_id: p.id, alasan: a, persetujuan_id: pid }, `Pembatalan pembelian ${p.nomorNota}`);
          }} />
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- freight

export function HalOngkir() {
  return <GerbangPembelian><FormOngkir /></GerbangPembelian>;
}

interface FormOngkirIsi { supplierId: string; nomor: string; tanggal: string; jumlah: number; ppn: "" | number; metode: "" | "volume" | "nilai" | "qty";
  caraBayar: "tunai" | "tempo"; jatuhTempo: string; catatan: string; pembelian: string[]; bayar: "" | "laci" | "rekening"; referensi: string }
/** The display copy kept with the freight bill intent: the banner's label, the number for the answer's text, and the form as it was sent. */
interface TampilFormOngkir { label: string; nomor: string; f: FormOngkirIsi; pkp?: boolean }
const NAMA_FORM_ONGKIR = "simpan";

/** simpan_pembagian_ongkir (4.7): a freight bill split over whole purchases of this store. */
function FormOngkir() {
  const { adapter, tokoAktif } = useApp();
  const baca = useBaca();
  const toko = tokoAktif!.toko.id;
  const niat = useNiat(toko, { simpan: "ongkir", tutupSetelahOk: "sampai-bersih", simpanTolak: true });
  // [rev 3.47] (decision 330) the admin is the non-owner path too (the owner's approval first), and never pays from the drawer
  const admin = tokoAktif!.peran === "admin";
  const senior = tokoAktif!.peran === "kasir_senior" || admin;
  const hari = tanggalWib(new Date());
  // a bill restored frozen (this screen was left and opened again) shows its form, locked, as it was sent
  const [pulih] = useState<TampilFormOngkir | null>(() => (niat.tidakPasti(NAMA_FORM_ONGKIR) ? ((niat.tampilnya(NAMA_FORM_ONGKIR) as TampilFormOngkir | undefined) ?? null) : null));
  const [supplier, setSupplier] = useState<Supplier[]>([]);
  const [beli, setBeli] = useState<TagihanSupplier[]>([]);
  const [pesan, setPesan] = useState<string | null>(null);
  const [f, setF] = useState<FormOngkirIsi>(() => pulih?.f ?? { supplierId: "", nomor: "", tanggal: hari, jumlah: 0, ppn: "", metode: "",
    caraBayar: "tempo", jatuhTempo: "", catatan: "", pembelian: [], bayar: "", referensi: "" });
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  /** [rev 3.56] what a refusal that landed while this screen was closed was about */
  const [tolakUntuk, setTolakUntuk] = useState<UntukTolak | null>(null);
  const [hasil, setHasil] = useState<{ teks: string; peringatan: Peringatan; pkp: boolean } | null>(null);
  const [minta, setMinta] = useState<Record<string, unknown> | null>(null);
  // a changed form is not what was refused: the refusal, and with it "Ini nota berbeda", goes
  useEffect(() => { setTolak(null); }, [f]);
  const beku = niat.tidakPasti(NAMA_FORM_ONGKIR);
  const kunciForm = beku || niat.sibuk;

  useEffect(() => {
    void (async () => {
      const h = await baca(() => Promise.all([adapter.daftarSupplier(toko, "", 500, 0), adapter.daftarPembelian(toko, geserHari(hari, -90), hari, 500, 0)]));
      if (!h.ok) return setPesan(h.pesan);
      setSupplier(h.nilai[0].filter((s) => s.aktif && s.ekspedisi));
      setBeli(h.nilai[1].filter((t) => t.jenis === "pembelian" && !t.dibalik));
    })();
  }, [adapter, baca, toko, hari]);
  const sup = supplier.find((s) => s.id === f.supplierId);

  const muatan = (dokumenLain = false): Record<string, unknown> => ({
    versi: 1, supplier_id: f.supplierId, nomor_tagihan: f.nomor.trim(), tanggal_tagihan: f.tanggal, jumlah: f.jumlah,
    ppn_tertera: f.ppn === "" ? null : f.ppn, metode: f.metode || null, cara_bayar: f.caraBayar,
    jatuh_tempo: f.caraBayar === "tempo" && f.jatuhTempo ? f.jatuhTempo : null, catatan: f.catatan.trim() || null, pembelian_id: f.pembelian,
    // [rev 3.56] simpan_pembagian_ongkir stores no faktur: the freight bill's faktur is recorded on "Cek faktur pajak"
    faktur: null,
    kas_tunai: [], bayar: f.bayar ? { tempat: f.bayar, jumlah: f.jumlah, referensi: f.referensi.trim() || null } : null,
    ...(dokumenLain ? { dokumen_lain_dikonfirmasi: true } : {}),
  });

  /** Show the ok answer of the bill (also one that landed while this screen was closed). */
  const tampilkanHasil = (jawaban: Jawaban, t: TampilFormOngkir | undefined) => {
    const d = (jawaban.data as DataSimpanPembagianOngkir).pembagian_ongkir;
    setHasil({ teks: `Tagihan ongkir ${t?.nomor ?? ""} disimpan: ${rupiah(d.jumlah)} dibagi ke ${d.baris.length} baris, sisa utang ${rupiah(d.sisa_utang)}`, peringatan: jawaban.peringatan,
      pkp: !!t?.pkp });
  };
  /** The bill is done (the answer is ok, from the send or from Periksa): its key ends here. */
  const selesai = (jawaban: Jawaban) => {
    const t = niat.tampilnya(NAMA_FORM_ONGKIR) as TampilFormOngkir | undefined;
    niat.selesai(NAMA_FORM_ONGKIR);
    tampilkanHasil(jawaban, t);
  };
  // an ok answer that arrived while this screen was closed (decision 281): shown once as a finished result, then dropped
  useEffect(() => {
    const x = niat.hasilTertunda(NAMA_FORM_ONGKIR);
    if (!x) return;
    niat.buangHasilTertunda(NAMA_FORM_ONGKIR);
    if (x.tolak) {
      setTolak(x.jawaban as Jawaban);
      return setTolakUntuk(untukTolak(x.jawaban as Jawaban, (x.tampil as TampilFormOngkir | undefined)?.label));
    }
    tampilkanHasil(x.jawaban as Jawaban, x.tampil as TampilFormOngkir | undefined);
    // once, when the screen is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const urus = (h: HasilTulis<M>) => {
    if (h.jenis === "ok") selesai(h.jawaban);
    else if (h.jenis === "tolak") setTolak(h.jawaban);
    else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
    // "periksa": the bill is frozen; the banner offers the same request again
  };
  const kirimOngkir = async (m: Record<string, unknown>) => {
    setTolak(null);
    setPesan(null);
    // the form as it is now is kept with the intent: a screen opened again shows it, locked, if the outcome is unknown
    const salinan: TampilFormOngkir = { label: `Tagihan ongkir ${f.nomor.trim()}, ${rupiah(f.jumlah)}`, nomor: f.nomor.trim(), f, pkp: !!sup?.pkp };
    urus(await niat.tulis(NAMA_FORM_ONGKIR, "simpan_pembagian_ongkir", m, salinan));
  };
  const ulang = async () => {
    setPesan(null);
    setTolak(null);
    urus(await niat.ulang(NAMA_FORM_ONGKIR, "simpan_pembagian_ongkir"));
  };
  /** After an unknown outcome: what the database stored under the kept key (only an ok answer counts as arrived). */
  const periksa = async () => {
    setPesan(null);
    setTolak(null);
    const j = await periksaNiat(niat, NAMA_FORM_ONGKIR);
    if (j === null) return;
    if (typeof j === "string") return setPesan(j);
    selesai(j);
  };
  const simpan = (dokumenLain = false) => {
    if (niat.tertutup(NAMA_FORM_ONGKIR)) return;   // [rev 3.56] a press right after the ok, while the old form is still there, is not a second bill
    setPesan(null);
    if (!f.supplierId || !f.nomor.trim() || f.jumlah <= 0 || !f.pembelian.length) return setPesan("Isi supplier, nomor tagihan, jumlah, dan pilih pembelian");
    const m = muatan(dokumenLain);
    // [rev 3.56] an unreadable amount is refused before the owner is asked (the same rule as Pembelian baru)
    if (senior && adaUangSalah()) {
      fokusUangSalah();
      return setTolak(jawabanLokal("simpan_pembagian_ongkir", "", "MUATAN_TIDAK_VALID", { kolom: "uang", lokal: true }));
    }
    if (senior) { const { versi: _v, ...r } = m; setMinta(r); return; }
    void kirimOngkir(m);
  };

  if (hasil) {
    return (
      <div className="flex max-w-3xl flex-col gap-2">
        <Judul>Tagihan ongkir</Judul>
        <PesanInfo warna="hijau">{hasil.teks}</PesanInfo>
        <DaftarPeringatan peringatan={hasil.peringatan} />
        {hasil.pkp ? <PesanInfo>Faktur pajak ongkir dicatat lewat menu Cek faktur pajak.</PesanInfo> : null}
        <Link className="text-blue-700 underline" to="/pembelian">Daftar pembelian</Link>
      </div>
    );
  }
  return (
    <div className="flex max-w-4xl flex-col gap-3">
      <Judul kanan={<Link className="text-sm text-blue-700 underline" to="/pembelian">Kembali</Link>}>Tagihan ongkir baru</Judul>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {beku ? (
        <BannerBelumPasti label={(niat.tampilnya(NAMA_FORM_ONGKIR) as TampilFormOngkir | undefined)?.label} sebutan="tagihan ongkir" sibuk={niat.sibuk}
          onUlang={() => void ulang()} onPeriksa={() => void periksa()} />
      ) : null}
      <fieldset disabled={kunciForm} className="flex flex-col gap-3">
        <section className="grid grid-cols-2 gap-2 rounded bg-white p-3 sm:grid-cols-3">
          <PilihSupplier label="Ekspedisi" daftar={supplier} nilai={f.supplierId} ubah={(v) => setF({ ...f, supplierId: v })} />
          <label className="flex flex-col text-sm">Nomor tagihan<input aria-label="Nomor tagihan" maxLength={60} className="rounded border px-2 py-1" value={f.nomor} onChange={(e) => setF({ ...f, nomor: e.target.value })} /></label>
          <label className="flex flex-col text-sm">Tanggal tagihan<input aria-label="Tanggal tagihan" type="date" max={hari} className="rounded border px-2 py-1" value={f.tanggal} onChange={(e) => setF({ ...f, tanggal: e.target.value })} /></label>
          <InputUang id="jumlah-ongkir" label="Jumlah tagihan" nilai={f.jumlah} ubah={(n) => setF({ ...f, jumlah: n })} />
          <InputUang id="ppn-ongkir" label="PPN tertera (kosong bila tidak ada)" bolehKosong nilai={f.ppn === "" ? null : f.ppn} ubah={(n) => setF({ ...f, ppn: n ?? "" })} />
          <label className="flex flex-col text-sm">Dibagi menurut
            <select aria-label="Metode bagi" className="rounded border px-2 py-1" value={f.metode} onChange={(e) => setF({ ...f, metode: e.target.value as typeof f.metode })}>
              <option value="">Otomatis (volume bila lengkap)</option><option value="volume">Volume</option><option value="nilai">Nilai barang</option><option value="qty">Jumlah barang</option>
            </select>
          </label>
          <label className="flex flex-col text-sm">Cara bayar
            <select aria-label="Cara bayar ongkir" className="rounded border px-2 py-1" value={f.caraBayar} onChange={(e) => setF({ ...f, caraBayar: e.target.value as "tunai" | "tempo" })}>
              <option value="tempo">Tempo</option><option value="tunai">Tunai</option>
            </select>
          </label>
          {f.caraBayar === "tempo" ? <label className="flex flex-col text-sm">Jatuh tempo (kosong = tempo ekspedisi)<input aria-label="Jatuh tempo ongkir" type="date" className="rounded border px-2 py-1" value={f.jatuhTempo} onChange={(e) => setF({ ...f, jatuhTempo: e.target.value })} /></label> : null}
          <label className="flex flex-col text-sm">Bayar sekarang
            <select aria-label="Bayar ongkir sekarang" className="rounded border px-2 py-1" value={f.bayar} onChange={(e) => setF({ ...f, bayar: e.target.value as typeof f.bayar })}>
              <option value="">Tidak</option>{admin ? null : <option value="laci">Dari laci</option>}<option value="rekening">Dari rekening</option>
            </select>
          </label>
          <label className="flex flex-col text-sm">Catatan<input aria-label="Catatan ongkir" maxLength={200} className="rounded border px-2 py-1" value={f.catatan} onChange={(e) => setF({ ...f, catatan: e.target.value })} /></label>
        </section>
        <section aria-label="Pembelian yang diangkut" className="rounded bg-white p-3 text-sm">
          <p className="mb-1 font-semibold">Pembelian yang diangkut (90 hari terakhir, toko ini)</p>
          {beli.map((t) => (
            <label key={t.tagihanId} className="flex items-center gap-2">
              <input type="checkbox" aria-label={`Angkut ${t.nomor}`} checked={f.pembelian.includes(t.pembelianId!)}
                onChange={(e) => setF({ ...f, pembelian: e.target.checked ? [...f.pembelian, t.pembelianId!] : f.pembelian.filter((x) => x !== t.pembelianId) })} />
              {tanggalTampil(t.tanggalDokumen)} · {t.supplierNama} · {t.nomor} · {rupiah(t.total)}
            </label>
          ))}
          {beli.length === 0 ? <p className="text-slate-400">Belum ada pembelian</p> : null}
        </section>
        <PesanTolak jawaban={tolak}><BelumTercatat untuk={tolakUntuk} tolak={tolak} /></PesanTolak>
        {tolak?.kode === "DOKUMEN_ADA_DI_TOKO_LAIN" && !senior ? (
          <PesanInfo warna="kuning">
            Nomor tagihan ini sudah tercatat di toko lain{tolak.rincian?.toko_kode ? ` (${String(tolak.rincian.toko_kode)})` : ""}. Utang tiap toko terpisah; simpan di toko ini hanya bila memang nota yang berbeda.
            <div className="mt-1"><Tombol varian="kedua" onClick={() => simpan(true)}>Ini nota berbeda, simpan</Tombol></div>
          </PesanInfo>
        ) : null}
        <div><Tombol onClick={() => simpan()}>{senior ? "Minta persetujuan & simpan" : "Simpan tagihan ongkir"}</Tombol></div>
      </fieldset>
      {minta ? (
        <DialogPersetujuan toko={toko} jenisAksi="pembagian_ongkir" rincian={minta} alasanAwal={admin ? "Tagihan ongkir oleh admin" : "Tagihan ongkir oleh kasir senior"} keterangan={`${sup?.nama ?? ""} · ${f.nomor} · ${rupiah(f.jumlah)}`}
          onTutup={() => setMinta(null)} onDisetujui={(pid) => { const r = minta; setMinta(null); void kirimOngkir({ versi: 1, ...r, persetujuan_id: pid }); }} />
      ) : null}
    </div>
  );
}
