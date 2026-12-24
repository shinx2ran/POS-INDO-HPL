// [rev 3.50] (decisions 352-357) "Pesanan pembelian (PO)" (8.4): the list (`/po`, DaftarPo: a status filter, a month, pages), the entry form
// "PO baru" (`/po/baru`, simpan_po: the purchase form without dates, payment and faktur; the supplier, the price basis, the lines from the
// device catalogue's search, a note; the estimate from @pos/hitung as the database computes it), and the detail (`/po/:id`, DetailPo: the
// lines "Dipesan", "Diterima", "Sisa", the decision and ending, "Batalkan PO" and "Tutup PO" with "Alasan", "Cetak PO" on A4 with the
// store's letterhead and the total in words). The pages open for class pembelian (the owner; the admin where admin_penuh; the senior where
// pembelian_oleh_senior, who only reads: the senior never writes a PO, decision 354). The owner's PO is approved in the same action; an
// admin's waits for the owner.
// [A4 web 2] The owner decides a waiting PO ("Setujui"/"Tolak" with a note, putuskan_po; `KeputusanPo`, also in the "PO menunggu" section of
// /persetujuan), under one key per PO kept in the tab (storage `po-putus-<id>`, so a frozen decision comes back on either page). "Terima
// barang" on an approved, open PO opens the purchase form pre-filled from the open lines (`/pembelian/baru?po=<id>`, FormPembelian) for
// whoever may enter purchases (the senior too: a purchase is not a PO write). The list takes `status` and `periode=semua` (every month) from
// the address, as the admin's home tiles link to it.
// Every write goes under ONE request key per intent (useNiat; storage `po-baru`, or `po-<id>` on the detail): kept after a refusal, ended at
// ok. When the outcome is unknown the request is FROZEN with its key: the form and the store select are locked; only "Kirim ulang" (the same
// request) or "Periksa" (what the database stored) is possible. It comes back frozen after leaving the screen, and an ok that landed
// meanwhile is shown once.
import { cari as cariBarang } from "@pos/cari";
import { type DataPo, type Jawaban, PESAN_KODE } from "@pos/kontrak";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { rentangBulan } from "../data/cek-faktur.ts";
import type { BarisKatalog, PengaturanPajakBaris, Supplier } from "../data/jenis.ts";
import { kunciBaru } from "../data/kirim.ts";
import { mulaiCetakLaporan, selesaiCetakLaporan } from "../data/laporan.ts";
import { pratinjauPembelian } from "../data/pembelian.ts";
import {
  adalahStatusPo, bacaDaftarPo, bolehBatalPo, bolehTulisPo, bolehTutupPo, type FormPo, LABEL_STATUS_PO, muatanAkhirPo, muatanPo, muatanPutuskanPo, PILIHAN_STATUS_PO,
  type PoDetail, type PoRingkas, type StatusPo, terbilangRupiah, WARNA_STATUS_PO,
} from "../data/po.ts";
import { qtyMasukan, qtyTampil, rupiah, tanggalTampil, tanggalWib, waktuTampil } from "../data/waktu.ts";
import { BannerBelumPasti, DaftarPeringatan, GerbangPembelian, PilihSupplier, periksaNiat } from "../komponen/beli.tsx";
import { useBaca } from "../komponen/kirim.ts";
import { KotakQty } from "../komponen/KotakQty.tsx";
import { BelumTercatat, type UntukTolak, untukTolak } from "../komponen/BelumTercatat.tsx";
import { type HasilTulis, niatTerbukaTersimpan, useNiat } from "../komponen/niat.ts";
import { Kartu, Lencana } from "../komponen/tampil.tsx";
import { InputUang, Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

type M = Record<string, unknown>;
/** Rows of one list page. */
export const BATAS_HALAMAN_PO = 50;
const bulanIni = () => tanggalWib(new Date()).slice(0, 7);
/** The address value of `periode` for every month (the admin's tiles count every open or waiting PO, whatever its month). */
export const PERIODE_SEMUA_PO = "semua";
/** The first date of "every month" (no PO is older than the app). */
export const AWAL_SEMUA_PO = "2000-01-01";

export function HalDaftarPo() {
  return <GerbangPembelian><DaftarPo /></GerbangPembelian>;
}
export function HalPoBaru() {
  return <GerbangPembelian><GerbangTulisPo><FormPoBaru /></GerbangTulisPo></GerbangPembelian>;
}
export function HalPoDetail() {
  return <GerbangPembelian><MuatPo /></GerbangPembelian>;
}

/** "PO baru": the owner and the admin only (the senior reads the POs but never writes one, decision 354). */
function GerbangTulisPo({ children }: { children: React.ReactNode }) {
  const { tokoAktif } = useApp();
  if (!bolehTulisPo(tokoAktif!.peran)) return <PesanInfo warna="kuning">PO baru hanya oleh pemilik atau admin.</PesanInfo>;
  return <>{children}</>;
}

function LencanaStatus({ status }: { status: StatusPo }) {
  return <Lencana warna={WARNA_STATUS_PO[status]}>{LABEL_STATUS_PO[status]}</Lencana>;
}

// ------------------------------------------------------------------------------------------------ the list

function DaftarPo() {
  const { adapter, tokoAktif } = useApp();
  const baca = useBaca();
  const navigate = useNavigate();
  const toko = tokoAktif!.toko.id;
  const tulis = bolehTulisPo(tokoAktif!.peran);
  const [param] = useSearchParams();
  // the address gives the first filter (the admin's home tiles); the screen's own choices are kept on the screen
  const [status, setStatus] = useState<StatusPo | "">(() => { const x = param.get("status"); return adalahStatusPo(x) ? x : ""; });
  const [bulan, setBulan] = useState(bulanIni);
  const [semua, setSemua] = useState(() => param.get("periode") === PERIODE_SEMUA_PO);
  const [halaman, setHalaman] = useState(0);
  const [daftar, setDaftar] = useState<PoRingkas[] | null>(null);
  const [lagi, setLagi] = useState(false);
  const [pesan, setPesan] = useState<string | null>(null);
  const urut = useRef(0);
  const muat = useCallback(async () => {
    const n = ++urut.current;
    const r = semua ? { dari: AWAL_SEMUA_PO, sampai: rentangBulan(bulanIni())!.sampai } : (rentangBulan(bulan) ?? rentangBulan(bulanIni())!);
    setPesan(null);
    const h = await baca(() => bacaDaftarPo(adapter, toko, { status: status || null, dari: r.dari, sampai: r.sampai }, BATAS_HALAMAN_PO, halaman * BATAS_HALAMAN_PO));
    if (n !== urut.current) return;
    if (!h.ok) { setPesan(h.pesan); return; }
    setDaftar(h.nilai.baris);
    setLagi(h.nilai.lagi);
  }, [adapter, baca, toko, status, bulan, semua, halaman]);
  useEffect(() => { void muat(); }, [muat]);

  return (
    <div className="flex max-w-6xl flex-col gap-3">
      <Judul kanan={tulis ? <Tombol onClick={() => navigate("/po/baru")}>PO baru</Tombol> : undefined}>Pesanan pembelian (PO)</Judul>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col text-sm">Status
          <select aria-label="Status" className="rounded border border-slate-300 px-2 py-1" value={status}
            onChange={(e) => { setStatus(adalahStatusPo(e.target.value) ? e.target.value : ""); setHalaman(0); }}>
            <option value="">Semua status</option>
            {PILIHAN_STATUS_PO.map((s) => <option key={s} value={s}>{LABEL_STATUS_PO[s]}</option>)}
          </select>
        </label>
        <label className="flex flex-col text-sm">Bulan
          <input type="month" aria-label="Bulan" className="rounded border border-slate-300 px-2 py-1" value={semua ? "" : bulan}
            onChange={(e) => { if (rentangBulan(e.target.value)) { setBulan(e.target.value); setSemua(false); setHalaman(0); } }} />
        </label>
        <Tombol varian={semua ? "pilih" : "kedua"} aria-pressed={semua} onClick={() => { setSemua((x) => !x); setHalaman(0); }}>Semua bulan</Tombol>
        <Tombol varian="kedua" onClick={() => void muat()}>Muat ulang</Tombol>
      </div>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {daftar === null && !pesan ? <p className="text-slate-500">Memuat…</p> : null}
      {daftar !== null && daftar.length === 0 ? <p className="ds-keterangan p-3 text-center">Belum ada PO</p> : null}
      {daftar?.length ? (
        <div className="overflow-x-auto">
          <table className="ds-tabel" aria-label="Daftar PO">
            <thead><tr><th>Nomor</th><th>Tanggal</th><th>Supplier</th><th>Status</th><th className="text-right">Total</th><th className="text-right">Diterima</th><th className="text-right">Baris selesai</th></tr></thead>
            <tbody>
              {daftar.map((p) => (
                <tr key={p.id}>
                  <td><Link className="text-blue-700 underline" to={`/po/${p.id}`}>{p.nomor}</Link></td>
                  <td>{tanggalTampil(p.tanggal)}</td>
                  <td>{p.supplierNama}</td>
                  <td><LencanaStatus status={p.status} /></td>
                  <td className="ds-angka-kolom">{rupiah(p.total)}</td>
                  <td className="ds-angka-kolom">{rupiah(p.totalDiterima)}</td>
                  <td className="ds-angka-kolom">{p.barisSelesai}/{p.jumlahBaris}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {halaman > 0 || lagi ? (
        <div className="flex items-center gap-2 text-sm">
          <Tombol varian="kedua" disabled={halaman === 0} onClick={() => setHalaman((x) => Math.max(0, x - 1))}>Sebelumnya</Tombol>
          <span>Halaman {halaman + 1}</span>
          <Tombol varian="kedua" disabled={!lagi} onClick={() => setHalaman((x) => x + 1)}>Berikutnya</Tombol>
        </div>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ "PO baru"

const formKosong = (): FormPo => ({ supplierId: "", hargaTermasukPpn: false, baris: [], catatan: "" });
/** The one intent of the form; its display copy is the banner's label and the form as it was sent. */
const NAMA_SIMPAN = "simpan";
interface TampilPo { label: string; f: FormPo }
interface HasilPo { id: string; nomor: string; status: StatusPo; peringatan: Jawaban["peringatan"] }
/** Items the picker lists at most (each with its units). */
const BATAS_PILIHAN = 15;

function FormPoBaru() {
  const { adapter, tokoAktif, katalog: kat } = useApp();
  const baca = useBaca();
  const navigate = useNavigate();
  const toko = tokoAktif!.toko.id;
  const niat = useNiat(toko, { simpan: "po-baru", tutupSetelahOk: "sampai-bersih", simpanTolak: true });
  const hari = tanggalWib(new Date());
  const [supplier, setSupplier] = useState<Supplier[]>([]);
  const [pajak, setPajak] = useState<PengaturanPajakBaris[]>([]);
  useSyncExternalStore((f) => kat.dengar(f), () => kat.nomorVersi);
  const [katMuat, setKatMuat] = useState<"memuat" | "siap" | "gagal">("memuat");
  const [katUlang, setKatUlang] = useState(0);
  const [pesan, setPesan] = useState<string | null>(null);
  // a PO restored frozen (this screen was left and opened again) shows its form, locked, as it was sent
  const [pulih] = useState<TampilPo | null>(() => (niat.tidakPasti(NAMA_SIMPAN) ? ((niat.tampilnya(NAMA_SIMPAN) as TampilPo | undefined) ?? null) : null));
  const [f, setF] = useState<FormPo>(() => pulih?.f ?? formKosong());
  const [cari, setCari] = useState("");
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  /** [rev 3.56] what a refusal that landed while this screen was closed was about */
  const [tolakUntuk, setTolakUntuk] = useState<UntukTolak | null>(null);
  const [hasil, setHasil] = useState<HasilPo | null>(null);
  const beku = niat.tidakPasti(NAMA_SIMPAN);
  const kunciForm = beku || niat.sibuk;

  useEffect(() => {
    void (async () => {
      const h = await baca(() => Promise.all([adapter.daftarSupplier(toko, "", 500, 0), adapter.pengaturanPajak(toko)]));
      if (!h.ok) return setPesan(h.pesan);
      setSupplier(h.nilai[0]);
      setPajak(h.nilai[1]);
    })();
  }, [adapter, baca, toko]);
  // the catalogue copy of this store, brought up to date (as the purchase form); a copy already on the device is searched if that fails
  useEffect(() => {
    let batal = false;
    setKatMuat("memuat");
    void baca(() => kat.pastikan(toko)).then((h) => {
      if (batal) return;
      if (h.ok) return setKatMuat("siap");
      if (h.masukUlang) setPesan("Masuk ulang");
      setKatMuat(kat.adaSalinan(toko) ? "siap" : "gagal");
    });
    return () => { batal = true; };
  }, [kat, toko, katUlang, baca]);

  const sup = supplier.find((s) => s.id === f.supplierId) ?? null;
  // the estimate as simpan_po computes it: the tax settings in force today and the supplier's PKP (unknown: refused, shown as such)
  const pratinjau = useMemo(() => (f.baris.length && sup ? pratinjauPembelian(pajak, { tanggalNota: hari, hargaTermasukPpn: f.hargaTermasukPpn, baris: f.baris }, sup.pkp) : null),
    [pajak, f, sup, hari]);
  const versiKat = kat.nomorVersi;
  const teksCari = cari.trim();
  const hasilCari = useMemo(
    () => (teksCari && katMuat === "siap" ? cariBarang(kat.indeksCari, teksCari, { batas: BATAS_PILIHAN, toko: [toko] }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kat, versiKat, teksCari, toko, katMuat],
  );
  const cocok = useMemo(
    () => (hasilCari?.hasil ?? []).map((h) => ({ h, satuan: kat.satuan(h.item.id) })).filter((x) => x.satuan.length),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hasilCari, versiKat],
  );

  const ubah = (p: Partial<FormPo>) => { setF((x) => ({ ...x, ...p })); setTolak(null); };
  const pilihSupplier = (idS: string) => {
    const s = supplier.find((x) => x.id === idS);
    ubah({ supplierId: idS, hargaTermasukPpn: s?.hargaTermasukPpn ?? false });
  };
  const tambahBaris = (b: BarisKatalog) => {
    ubah({ baris: [...f.baris, { kunci: kunciBaru(), barangId: b.barangId, satuanJualId: b.satuanJualId, kode: b.kode, nama: b.nama, satuan: b.satuan,
      isi: b.isi, qty: "1", qtyTeks: "1", harga: 0 }] });
    setCari("");
  };
  const ubahBaris = (i: number, p: Partial<FormPo["baris"][number]>) => ubah({ baris: f.baris.map((b, k) => (k === i ? { ...b, ...p } : b)) });

  const tampilkanHasil = (j: Jawaban) => {
    const d = j.data as DataPo;
    setHasil({ id: d.pesanan_pembelian.id, nomor: d.pesanan_pembelian.nomor, status: d.pesanan_pembelian.status, peringatan: j.peringatan });
  };
  const selesai = (j: Jawaban) => { niat.selesai(NAMA_SIMPAN); tampilkanHasil(j); };
  // an ok answer that arrived while this screen was closed (decision 281): shown once as a finished result, then dropped
  useEffect(() => {
    const x = niat.hasilTertunda(NAMA_SIMPAN);
    if (!x) return;
    niat.buangHasilTertunda(NAMA_SIMPAN);
    if (x.tolak) {
      setTolak(x.jawaban as Jawaban);
      return setTolakUntuk(untukTolak(x.jawaban as Jawaban, (x.tampil as TampilPo | undefined)?.label));
    }
    tampilkanHasil(x.jawaban as Jawaban);
    // once, when the screen is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const urus = (h: HasilTulis<M>) => {
    if (h.jenis === "ok") selesai(h.jawaban);
    else if (h.jenis === "tolak") setTolak(h.jawaban);
    else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
    // "periksa": frozen, the banner offers the same request again; "tertunda": shown when the screen is opened again
  };
  const simpan = async () => {
    if (niat.tertutup(NAMA_SIMPAN)) return;   // [rev 3.56] a press right after the ok, while the old form is still there, is not a second PO
    setPesan(null);
    if (!sup) return setPesan("Pilih supplier");
    if (!f.baris.length) return setPesan("Tambahkan barang");
    if (!pratinjau?.ok) return setPesan("Periksa baris yang salah");
    setTolak(null);
    const tampil: TampilPo = { label: `PO ${sup.nama}, ${rupiah(pratinjau.hasil.total)}`, f };
    urus(await niat.tulis(NAMA_SIMPAN, "simpan_po", muatanPo(f), tampil));
  };
  const ulang = async () => { setPesan(null); setTolak(null); urus(await niat.ulang(NAMA_SIMPAN, "simpan_po")); };
  const periksa = async () => {
    setPesan(null);
    setTolak(null);
    const j = await periksaNiat(niat, NAMA_SIMPAN);
    if (j === null) return;
    if (typeof j === "string") return setPesan(j);
    selesai(j);
  };

  if (hasil) {
    return (
      <div className="flex max-w-3xl flex-col gap-2">
        <Judul>PO baru</Judul>
        <PesanInfo warna="hijau">PO {hasil.nomor} disimpan. Status: {LABEL_STATUS_PO[hasil.status]}.</PesanInfo>
        <DaftarPeringatan peringatan={hasil.peringatan} />
        <div className="flex gap-2">
          <Tombol onClick={() => navigate(`/po/${hasil.id}`)}>Buka PO</Tombol>
          <Tombol varian="kedua" onClick={() => { setHasil(null); setF(formKosong()); }}>PO baru</Tombol>
        </div>
      </div>
    );
  }
  return (
    <div className="flex max-w-6xl flex-col gap-3">
      <Judul kanan={<Link className="text-sm text-blue-700 underline" to="/po">Kembali</Link>}>PO baru</Judul>
      {tokoAktif!.peran === "admin" ? <PesanInfo>Admin: PO disimpan dan menunggu persetujuan pemilik.</PesanInfo> : null}
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {beku ? (
        <BannerBelumPasti label={(niat.tampilnya(NAMA_SIMPAN) as TampilPo | undefined)?.label} sebutan="PO" sibuk={niat.sibuk}
          onUlang={() => void ulang()} onPeriksa={() => void periksa()} />
      ) : null}
      <fieldset disabled={kunciForm} className="flex flex-col gap-3">
        <section aria-label="Supplier PO" className="grid grid-cols-1 gap-2 rounded bg-white p-3 sm:grid-cols-3">
          <PilihSupplier daftar={supplier.filter((s) => s.aktif && !s.ekspedisi)} nilai={f.supplierId} ubah={pilihSupplier} />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" aria-label="Harga termasuk PPN" checked={f.hargaTermasukPpn}
            onChange={(e) => ubah({ hargaTermasukPpn: e.target.checked })} />Harga sudah termasuk PPN</label>
          <label className="flex flex-col text-sm">Catatan<input aria-label="Catatan PO" maxLength={200} className="rounded border px-2 py-1" value={f.catatan}
            onChange={(e) => ubah({ catatan: e.target.value })} /></label>
        </section>
        <section aria-label="Barang dipesan" className="rounded bg-white p-3">
          <div className="relative mb-2 w-96">
            {katMuat === "gagal" ? (
              <PesanInfo warna="kuning">
                <div>Katalog barang tidak bisa dimuat, jadi barang belum bisa dicari.</div>
                <Tombol varian="kedua" className="mt-1" onClick={() => setKatUlang((x) => x + 1)}>Coba lagi</Tombol>
              </PesanInfo>
            ) : (
              <>
                <input aria-label="Cari barang" placeholder="Cari kode atau nama barang toko ini" autoComplete="off" className="w-full rounded border px-2 py-1"
                  value={cari} onChange={(e) => setCari(e.target.value)} />
                {katMuat === "memuat" ? <div className="text-xs text-slate-500">Memuat katalog…</div> : null}
              </>
            )}
            {cocok.length ? (
              <ul className="absolute z-10 max-h-96 w-full overflow-auto rounded border bg-white shadow" aria-label="Pilihan barang">
                {cocok.map(({ h, satuan }) => (
                  <li key={h.item.id}>
                    {satuan.map((b) => (
                      <button key={b.satuanJualId} type="button" className="block w-full px-2 py-1 text-left text-sm hover:bg-slate-100" onClick={() => tambahBaris(b)}>
                        {b.kode} · {b.nama} · {b.satuan}{Number(b.isi) !== 1 ? ` (isi ${qtyTampil(b.isi)} ${b.satuanDasar})` : ""}
                      </button>
                    ))}
                  </li>
                ))}
              </ul>
            ) : null}
            {hasilCari && !cocok.length ? <div className="mt-1 text-sm text-slate-600" role="status">Barang tidak ditemukan di toko ini</div> : null}
          </div>
          <table className="w-full text-sm" aria-label="Baris PO">
            <thead><tr className="border-b text-left"><th>#</th><th>Barang</th><th>Satuan</th><th>Qty</th><th>Harga satuan</th><th className="text-right">Jumlah</th><th className="text-right">PPN</th><th /></tr></thead>
            <tbody>
              {f.baris.map((b, i) => {
                const hb = pratinjau?.ok ? pratinjau.hasil.baris[i] : undefined;
                return (
                  <tr key={b.kunci} className="border-b align-top">
                    <td>{i + 1}</td>
                    <td>{b.kode} · {b.nama}</td>
                    <td>{b.satuan}</td>
                    <td><KotakQty titikKoma aria-label={`Qty baris ${i + 1}`} className={`w-20 rounded border px-1 ${b.qty === null ? "border-red-500" : ""}`} value={b.qtyTeks}
                      onTeks={(t) => ubahBaris(i, { qtyTeks: t, qty: qtyMasukan(t) })} /></td>
                    <td className="w-40"><InputUang id={`harga-po-${b.kunci}`} label={`Harga baris ${i + 1}`} nilai={b.harga} ubah={(n) => ubahBaris(i, { harga: n })} /></td>
                    <td className="text-right">{hb ? rupiah(hb.jumlah) : "–"}</td>
                    <td className="text-right">{hb ? rupiah(hb.ppn) : "–"}</td>
                    <td><Tombol varian="kedua" aria-label={`Hapus baris ${i + 1}`} onClick={() => ubah({ baris: f.baris.filter((_, k) => k !== i) })}>×</Tombol></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {pratinjau && !pratinjau.ok ? (
            <PesanInfo warna="kuning">
              <div>Belum bisa dihitung: {PESAN_KODE[pratinjau.kode] ?? pratinjau.kode}{pratinjau.rincian?.baris ? ` (baris ${String(pratinjau.rincian.baris)})` : ""}</div>
              <div className="text-xs">Kode: <span className="font-mono">{pratinjau.kode}</span></div>
            </PesanInfo>
          ) : null}
          {pratinjau?.ok ? (
            <dl aria-label="Ringkasan PO" className="mt-2 grid w-80 grid-cols-2 gap-x-4 text-sm">
              <dt>Harga barang</dt><dd className="text-right">{rupiah(pratinjau.hasil.harga_jual)}</dd>
              <dt>PPN</dt><dd className="text-right">{rupiah(pratinjau.hasil.ppn)}</dd>
              <dt className="font-bold">Total</dt><dd className="text-right font-bold" data-testid="total-po">{rupiah(pratinjau.hasil.total)}</dd>
            </dl>
          ) : null}
        </section>
        <PesanTolak jawaban={tolak}><BelumTercatat untuk={tolakUntuk} tolak={tolak} /></PesanTolak>
        <div className="flex gap-2">
          <Tombol disabled={!pratinjau?.ok} onClick={() => void simpan()}>Simpan PO</Tombol>
        </div>
      </fieldset>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ the detail

type NamaAkhir = "batal" | "tutup";
const NAMA_AKHIR: readonly NamaAkhir[] = ["batal", "tutup"];
const JUDUL_AKHIR: Record<NamaAkhir, string> = { batal: "Batalkan PO", tutup: "Tutup PO" };
const HASIL_AKHIR: Record<NamaAkhir, string> = { batal: "PO dibatalkan", tutup: "PO ditutup" };
interface TampilAkhir { label: string; alasan: string }

function MuatPo() {
  const { id = "" } = useParams();
  // keyed by PO: another PO opened from here starts with nothing of this one
  return <DetailPo key={id} id={id} />;
}

function DetailPo({ id }: { id: string }) {
  const { adapter, tokoAktif } = useApp();
  const baca = useBaca();
  const navigate = useNavigate();
  const toko = tokoAktif!.toko.id;
  const pemilik = tokoAktif!.peran === "pemilik";
  const tulis = bolehTulisPo(tokoAktif!.peran);
  const niat = useNiat(toko, { simpan: `po-${id}`, tutupSetelahOk: "sampai-bersih", simpanTolak: true });
  const [detail, setDetail] = useState<PoDetail | null | undefined>(undefined);
  const [pesan, setPesan] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  /** [rev 3.56] what a refusal that landed while this screen was closed was about */
  const [tolakUntuk, setTolakUntuk] = useState<UntukTolak | null>(null);
  const [hasil, setHasil] = useState<string | null>(null);
  const [pulih] = useState<{ nama: NamaAkhir; t: TampilAkhir | null } | null>(() => {
    const n = NAMA_AKHIR.find((x) => niat.tidakPasti(x));
    return n ? { nama: n, t: (niat.tampilnya(n) as TampilAkhir | undefined) ?? null } : null;
  });
  const [akhir, setAkhir] = useState<{ nama: NamaAkhir; alasan: string } | null>(pulih ? { nama: pulih.nama, alasan: pulih.t?.alasan ?? "" } : null);
  const beku = NAMA_AKHIR.find((n) => niat.tidakPasti(n)) ?? null;
  const kunci = beku !== null || niat.sibuk;

  const muat = useCallback(async () => {
    const h = await baca(() => adapter.detailPo(toko, id));
    if (!h.ok) { setPesan(h.pesan); return; }
    setDetail(h.nilai);
  }, [adapter, baca, toko, id]);
  useEffect(() => { void muat(); }, [muat]);

  // Ctrl+P on this page prints the PO sheet too (the same A4 switch as "Cetak PO"), undone after the print
  useEffect(() => {
    const sebelum = () => mulaiCetakLaporan("tegak");
    const sesudah = () => selesaiCetakLaporan();
    window.addEventListener("beforeprint", sebelum);
    window.addEventListener("afterprint", sesudah);
    return () => { window.removeEventListener("beforeprint", sebelum); window.removeEventListener("afterprint", sesudah); selesaiCetakLaporan(); };
  }, []);

  const tampilkanHasil = (nama: NamaAkhir) => { setHasil(HASIL_AKHIR[nama]); setAkhir(null); void muat(); };
  const selesai = (nama: NamaAkhir) => { niat.selesai(nama); tampilkanHasil(nama); };
  useEffect(() => {
    for (const nama of NAMA_AKHIR) {
      const x = niat.hasilTertunda(nama);
      if (!x) continue;
      niat.buangHasilTertunda(nama);
      if (x.tolak) {
        setTolak(x.jawaban as Jawaban);
        setTolakUntuk(untukTolak(x.jawaban as Jawaban, (x.tampil as TampilAkhir | undefined)?.label, (x.tampil as TampilAkhir | undefined)?.alasan));
        continue;
      }
      tampilkanHasil(nama);
    }
    // once, when the screen is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const urus = (nama: NamaAkhir, h: HasilTulis<M>) => {
    if (h.jenis === "ok") selesai(nama);
    else if (h.jenis === "tolak") { setTolak(h.jawaban); void muat(); }
    else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
  };
  const mulai = () => { setTolak(null); setHasil(null); setPesan(null); };
  const kirimAkhir = async () => {
    if (!akhir || !detail || niat.tertutup(akhir.nama)) return;
    mulai();
    if (!akhir.alasan.trim()) { setPesan("Alasan wajib diisi"); return; }
    const aksi = akhir.nama === "batal" ? "batalkan_po" : "tutup_po";
    urus(akhir.nama, await niat.tulis(akhir.nama, aksi, muatanAkhirPo(detail.po.id, akhir.alasan),
      { label: `${JUDUL_AKHIR[akhir.nama]} ${detail.po.nomor}`, alasan: akhir.alasan } satisfies TampilAkhir));
  };
  const ulangKirim = async () => {
    if (!beku || niat.tertutup(beku)) return;
    mulai();
    urus(beku, await niat.ulang(beku, beku === "batal" ? "batalkan_po" : "tutup_po"));
  };
  const periksa = async () => {
    if (!beku || niat.tertutup(beku)) return;
    mulai();
    const j = await periksaNiat(niat, beku);
    if (j === null) return;
    if (typeof j === "string") return setPesan(j);
    selesai(beku);
  };
  const cetak = () => {
    flushSync(() => setHasil(null));
    mulaiCetakLaporan("tegak");
    setTimeout(() => { window.print(); selesaiCetakLaporan(); }, 50);
  };

  if (detail === undefined) return pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : <p className="text-slate-500">Memuat…</p>;
  if (detail === null) return <PesanInfo warna="kuning">PO tidak ditemukan.</PesanInfo>;
  const p = detail.po;
  return (
    <div className="flex max-w-6xl flex-col gap-3">
      <div className="jangan-cetak flex flex-col gap-3">
        <Judul kanan={<Link className="text-sm text-blue-700 underline" to="/po">Kembali</Link>}>PO {p.nomor}</Judul>
        {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
        {hasil ? <PesanInfo warna="hijau">{hasil}</PesanInfo> : null}
        {beku ? (
          <BannerBelumPasti label={(niat.tampilnya(beku) as TampilAkhir | undefined)?.label} sebutan={beku === "batal" ? "pembatalan PO" : "penutupan PO"}
            sibuk={niat.sibuk} onUlang={() => void ulangKirim()} onPeriksa={() => void periksa()} />
        ) : null}
        <PesanTolak jawaban={tolak}><BelumTercatat untuk={tolakUntuk} tolak={tolak} /></PesanTolak>
        <Kartu aria-label="Data PO">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
            <dt className="text-slate-500">Status</dt><dd data-testid="status-po"><LencanaStatus status={p.status} /></dd>
            <dt className="text-slate-500">Tanggal</dt><dd>{tanggalTampil(p.tanggal)}</dd>
            <dt className="text-slate-500">Supplier</dt><dd>{p.supplierNama}</dd>
            <dt className="text-slate-500">Harga</dt><dd>{p.hargaTermasukPpn ? "Termasuk PPN" : "Belum termasuk PPN"}</dd>
            <dt className="text-slate-500">Total</dt><dd data-testid="total-po">{rupiah(p.total)}</dd>
            <dt className="text-slate-500">Diterima</dt><dd>{rupiah(p.totalDiterima)}</dd>
            {p.catatan ? <><dt className="text-slate-500">Catatan</dt><dd className="sm:col-span-3">{p.catatan}</dd></> : null}
          </dl>
        </Kartu>
        <Kartu aria-label="Riwayat PO" judul="Riwayat">
          <ul className="text-sm" aria-label="Riwayat PO">
            {riwayatPo(p).map((r, i) => <li key={i}>{r}</li>)}
          </ul>
        </Kartu>
        <Kartu aria-label="Barang PO" judul="Barang">
          <div className="overflow-x-auto">
            <table className="ds-tabel" aria-label="Barang PO">
              <thead><tr><th>#</th><th>Barang</th><th>Satuan</th><th className="text-right">Dipesan</th><th className="text-right">Diterima</th><th className="text-right">Sisa</th><th className="text-right">Harga satuan</th><th className="text-right">Jumlah</th></tr></thead>
              <tbody>
                {detail.baris.map((b) => (
                  <tr key={b.id}>
                    <td>{b.urutan}</td>
                    <td>{b.kode} · {b.nama}</td>
                    <td>{b.satuan}</td>
                    <td className="ds-angka-kolom">{qtyTampil(b.qty)}</td>
                    <td className="ds-angka-kolom">{qtyTampil(b.qtyDiterima)}</td>
                    <td className="ds-angka-kolom">{qtyTampil(b.qtySisa)}</td>
                    <td className="ds-angka-kolom">{rupiah(b.hargaSatuan)}</td>
                    <td className="ds-angka-kolom">{rupiah(b.jumlah)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Kartu>
        <div className="flex flex-wrap gap-2">
          <Tombol varian="kedua" onClick={cetak}>Cetak PO</Tombol>
          {tulis && bolehBatalPo(p) ? <Tombol varian="bahaya" disabled={kunci} onClick={() => { mulai(); setAkhir({ nama: "batal", alasan: "" }); }}>Batalkan PO</Tombol> : null}
          {tulis && bolehTutupPo(p) ? <Tombol varian="kedua" disabled={kunci} onClick={() => { mulai(); setAkhir({ nama: "tutup", alasan: "" }); }}>Tutup PO</Tombol> : null}
          {bolehTerimaPo(p) ? <Tombol disabled={kunci} onClick={() => navigate(`/pembelian/baru?po=${p.id}`)}>Terima barang</Tombol> : null}
        </div>
        {pemilik ? <KeputusanPo toko={toko} po={p} onSelesai={(teks) => { mulai(); setHasil(teks); void muat(); }} onTolak={(j, untuk) => { setTolak(j); setTolakUntuk(untuk ?? null); void muat(); }} /> : null}
        {akhir && tulis ? (
          <fieldset disabled={kunci} aria-label={JUDUL_AKHIR[akhir.nama]} className="flex max-w-md flex-col gap-2 rounded bg-white p-3">
            <h3 className="font-semibold">{JUDUL_AKHIR[akhir.nama]}</h3>
            <label className="text-sm">Alasan <input aria-label="Alasan" maxLength={200} className="w-full rounded border px-2 py-1" value={akhir.alasan}
              onChange={(e) => setAkhir({ ...akhir, alasan: e.target.value })} /></label>
            <div className="flex gap-2">
              <Tombol varian={akhir.nama === "batal" ? "bahaya" : "utama"} onClick={() => void kirimAkhir()}>{JUDUL_AKHIR[akhir.nama]}</Tombol>
              <Tombol varian="kedua" onClick={() => { setAkhir(null); setTolak(null); setPesan(null); }}>Kembali</Tombol>
            </div>
          </fieldset>
        ) : null}
      </div>
      <LembarPo detail={detail} />
    </div>
  );
}

/** The decision and ending of a PO, oldest first, as lines of words. */
export function riwayatPo(p: PoRingkas): string[] {
  const oleh = (nama: string | null, uid: string | null) => nama ?? uid ?? "";
  const r = [`Dibuat oleh ${oleh(p.dibuatOlehNama, p.dibuatOleh)} · ${waktuTampil(p.dibuatPada)}`];
  if (p.keputusan) {
    r.push(`${p.keputusan === "disetujui" ? "Disetujui" : "Ditolak"} oleh ${oleh(p.keputusanOlehNama, p.keputusanOleh)} · ${waktuTampil(p.keputusanPada)}`
      + (p.keputusanCatatan ? ` · Catatan: ${p.keputusanCatatan}` : ""));
  }
  if (p.akhir && p.akhir !== "ditolak") {
    r.push(`${p.akhir === "dibatalkan" ? "Dibatalkan" : "Ditutup"} oleh ${oleh(p.akhirOlehNama, p.akhirOleh)} · ${waktuTampil(p.akhirPada)}`
      + (p.akhirCatatan ? ` · Alasan: ${p.akhirCatatan}` : ""));
  }
  return r;
}

/**
 * The A4 sheet "PESANAN PEMBELIAN": the store's letterhead (nama nota, alamat, telepon, NPWP while PKP: as DetailPo gives it), Nomor,
 * Tanggal, Kepada (the supplier), the lines, Total (the database's estimate) and Terbilang, and two signature spaces. Shown only while it
 * prints (app.css: `.lembar-po` under html.cetak-laporan); in the page for the screen readers and the tests.
 * [rev 3.50] (decision 366) Prices before PPN from a supplier that was PKP at the PO: Subtotal (the lines' Jumlah summed) and PPN (Total minus
 * Subtotal) above Total, so the sheet adds up. Exact, in whole rupiah: with prices before PPN hitung_pembelian (3.7) gives each line
 * harga_jual = its Jumlah and no rounding, so Total = the Jumlah summed + the PPN. Otherwise Total is the lines' sum and nothing is added.
 */
export function LembarPo({ detail }: { detail: PoDetail }) {
  const { po: p, kop, baris } = detail;
  const subtotal = baris.reduce((a, b) => a + BigInt(b.jumlah), 0n);
  const ppn = BigInt(p.total) - subtotal;
  const rincianPpn = !p.hargaTermasukPpn && p.supplierPkp && ppn >= 0n;
  return (
    <section className="lembar-po" aria-label="Lembar PO">
      <div className="lembar-po-kop">
        <div className="font-bold">{kop.namaNota}</div>
        {kop.alamat ? <div>{kop.alamat}</div> : null}
        {kop.telepon ? <div>Telp. {kop.telepon}</div> : null}
        {kop.npwp ? <div>NPWP {kop.npwp}</div> : null}
      </div>
      <h1 className="lembar-po-judul">PESANAN PEMBELIAN</h1>
      {/* [rev 3.56] a PO that is not in force says so on paper */}
      {p.status !== "disetujui" && p.status !== "selesai" ? <div className="text-center text-lg font-bold" data-testid="cetak-status-po">{LABEL_STATUS_PO[p.status]}</div> : null}
      <table className="lembar-po-data">
        <tbody>
          <tr><th>Nomor</th><td>{p.nomor}</td></tr>
          <tr><th>Tanggal</th><td>{tanggalTampil(p.tanggal)}</td></tr>
          <tr><th>Kepada</th><td>
            <div>{p.supplierNama}</div>
            {p.supplierAlamat ? <div>{p.supplierAlamat}</div> : null}
            {p.supplierTelepon ? <div>Telp. {p.supplierTelepon}</div> : null}
          </td></tr>
        </tbody>
      </table>
      <table className="lembar-po-baris">
        <thead><tr><th>No</th><th>Kode</th><th>Barang</th><th>Qty</th><th>Satuan</th><th>Harga satuan</th><th>Jumlah</th></tr></thead>
        <tbody>
          {baris.map((b) => (
            <tr key={b.id}>
              <td>{b.urutan}</td><td>{b.kode}</td><td>{b.nama}</td><td className="angka">{qtyTampil(b.qty)}</td><td>{b.satuan}</td>
              <td className="angka">{rupiah(b.hargaSatuan)}</td><td className="angka">{rupiah(b.jumlah)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="lembar-po-ppn">{p.hargaTermasukPpn ? "Harga termasuk PPN" : "Harga belum termasuk PPN"}</div>
      <table className="lembar-po-total">
        <tbody>
          {rincianPpn ? (
            <>
              <tr><th>Subtotal</th><td className="angka" data-testid="cetak-subtotal-po">{rupiah(Number(subtotal))}</td></tr>
              <tr><th>PPN</th><td className="angka" data-testid="cetak-ppn-po">{rupiah(Number(ppn))}</td></tr>
            </>
          ) : null}
          <tr><th>Total</th><td className="angka" data-testid="cetak-total-po">{rupiah(p.total)}</td></tr>
          <tr><th>Terbilang</th><td data-testid="cetak-terbilang-po">{terbilangRupiah(p.total)}</td></tr>
        </tbody>
      </table>
      {p.catatan ? <div className="lembar-po-catatan">Catatan: {p.catatan}</div> : null}
      <div className="lembar-po-tanda">
        <div><div>Dibuat oleh</div><div className="ruang-tanda-tangan" /><div>{p.dibuatOlehNama ?? ""}</div></div>
        <div><div>Disetujui oleh</div><div className="ruang-tanda-tangan" /><div>{p.keputusan === "disetujui" ? (p.keputusanOlehNama ?? "") : ""}</div></div>
      </div>
    </section>
  );
}

/** "Terima barang" is offered on an approved PO with something still open (the page itself opens only for whoever may enter purchases). */
export const bolehTerimaPo = (p: Pick<PoRingkas, "status">): boolean => p.status === "disetujui";

const NAMA_PUTUS = "putus";
/** The storage name of a PO's decision (`po-putus-<id>`); [rev 3.50] (decision 365) /persetujuan lists the open ones by this prefix. */
export const SIMPAN_PUTUS_PO = "po-putus-";
/** [rev 3.50] (decision 365) `po`: the PO as shown when the decision was sent, so a list that no longer has it can still show it frozen */
interface TampilPutus { label: string; keputusan: "disetujui" | "ditolak"; catatan: string; po?: PoRingkas }

/** [rev 3.50] (decision 365) The POs whose decision is still open in this tab (on its way or frozen), as shown when it was sent;
 *  [rev 3.50] (decision 369) also those whose ok answer landed after the screen was left (a finished result not shown yet): KeputusanPo
 *  mounted for one shows "PO X disetujui/ditolak" once and drops it, without sending anything. */
export function poPutusTerbuka(uid: string, toko: string): PoRingkas[] {
  return niatTerbukaTersimpan(uid, toko, SIMPAN_PUTUS_PO, true).flatMap((x) => {
    const po = x.nama === NAMA_PUTUS ? (x.tampil as TampilPutus | undefined)?.po : undefined;
    return po && x.simpan === `${SIMPAN_PUTUS_PO}${po.id}` ? [po] : [];
  });
}

/**
 * The owner's decision of a waiting PO (putuskan_po, decision 354: no expiry, from the phone): a note, "Setujui" or "Tolak". One request key per
 * PO kept in the tab (storage `po-putus-<id>`): kept after a refusal, ended at ok; an unknown outcome freezes it (only "Kirim ulang" or
 * "Periksa"), here and on the other page that shows the same PO. Shown while the PO waits, or while a decision of it is frozen.
 * `onSelesai` gets the sentence to show (the PO leaves the waiting list). [rev 3.50] (decision 365) `onTolak` gets the refusal and the
 * caller shows it (a refused decision usually means the PO is no longer waiting, so this part is gone after the read again); without
 * `onTolak` it is shown here. [rev 3.56] One decision for one PO: from the ok on nothing more is sent; a refusal that landed after the screen was
 * left is told when it is opened again (`untuk`: which decision it was).
 */
export function KeputusanPo({ toko, po, onSelesai, onTolak }: { toko: string; po: PoRingkas; onSelesai: (teks: string) => void; onTolak?: (j: Jawaban, untuk?: UntukTolak) => void }) {
  const niat = useNiat(toko, { simpan: `${SIMPAN_PUTUS_PO}${po.id}`, tutupSetelahOk: true, simpanTolak: true });
  const [pulih] = useState(() => (niat.tidakPasti(NAMA_PUTUS) ? ((niat.tampilnya(NAMA_PUTUS) as TampilPutus | undefined) ?? null) : null));
  const [catatan, setCatatan] = useState(pulih?.catatan ?? "");
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  /** [rev 3.56] what a refusal that landed while this screen was closed was about */
  const [tolakUntuk, setTolakUntuk] = useState<UntukTolak | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const beku = niat.tidakPasti(NAMA_PUTUS);
  const kunci = beku || niat.sibuk || niat.tertutup(NAMA_PUTUS);
  const teksHasil = (j: Jawaban) => {
    const d = j.data as DataPo;
    return `PO ${d.pesanan_pembelian.nomor} ${d.pesanan_pembelian.status === "ditolak" ? "ditolak" : "disetujui"}`;
  };
  const selesai = (j: Jawaban) => { niat.selesai(NAMA_PUTUS); setCatatan(""); onSelesai(teksHasil(j)); };
  // an ok answer that arrived while this screen was closed: shown once
  useEffect(() => {
    const x = niat.hasilTertunda(NAMA_PUTUS);
    if (!x) return;
    niat.buangHasilTertunda(NAMA_PUTUS);
    if (x.tolak) {
      const untuk = untukTolak(x.jawaban as Jawaban, (x.tampil as TampilPutus | undefined)?.label);
      if (onTolak) return onTolak(x.jawaban as Jawaban, untuk);
      setTolak(x.jawaban as Jawaban);
      return setTolakUntuk(untuk);
    }
    onSelesai(teksHasil(x.jawaban as Jawaban));
    // once, when shown
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const urus = (h: HasilTulis<M>) => {
    if (h.jenis === "ok") selesai(h.jawaban);
    else if (h.jenis === "tolak") { if (onTolak) onTolak(h.jawaban); else setTolak(h.jawaban); }
    else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
  };
  const putuskan = async (keputusan: "disetujui" | "ditolak") => {
    if (niat.tertutup(NAMA_PUTUS)) return;
    setTolak(null);
    setPesan(null);
    const tampil: TampilPutus = { label: `${keputusan === "disetujui" ? "Setujui" : "Tolak"} PO ${po.nomor}`, keputusan, catatan, po };
    urus(await niat.tulis(NAMA_PUTUS, "putuskan_po", muatanPutuskanPo(po.id, keputusan, catatan), tampil));
  };
  const ulang = async () => { setTolak(null); setPesan(null); urus(await niat.ulang(NAMA_PUTUS, "putuskan_po")); };
  const periksa = async () => {
    setTolak(null);
    setPesan(null);
    const j = await periksaNiat(niat, NAMA_PUTUS);
    if (j === null) return;
    if (typeof j === "string") return setPesan(j);
    selesai(j);
  };
  if (!beku && po.status !== "menunggu") return null;
  return (
    <div className="flex flex-col gap-2" aria-label={`Keputusan PO ${po.nomor}`} role="group">
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {beku ? (
        <BannerBelumPasti label={(niat.tampilnya(NAMA_PUTUS) as TampilPutus | undefined)?.label} sebutan="keputusan PO" sibuk={niat.sibuk}
          onUlang={() => void ulang()} onPeriksa={() => void periksa()} />
      ) : null}
      <PesanTolak jawaban={tolak}><BelumTercatat untuk={tolakUntuk} tolak={tolak} /></PesanTolak>
      <fieldset disabled={kunci} className="flex flex-wrap items-center gap-2">
        <input aria-label="Catatan" placeholder="Catatan" maxLength={200} className="rounded border px-2 py-1 text-sm" value={catatan} onChange={(e) => setCatatan(e.target.value)} />
        <Tombol onClick={() => void putuskan("disetujui")}>Setujui</Tombol>
        <Tombol varian="bahaya" onClick={() => void putuskan("ditolak")}>Tolak</Tombol>
      </fieldset>
    </div>
  );
}
