// Purchases (4.6, 4.7): the list of bills of a date range (purchases and freight bills, this store only),
// one purchase with its lines, freight shares, faktur masukan rows and what is left to pay, and the
// owner's follow-ups: record or cancel the faktur, attach counter cash already paid out, Koreksi and
// Batalkan (each with the owner's own approval at the till, 6.2), and the freight bill entry and reversal.
import type { DataBatalkanPembagianOngkir, DataBatalkanPembelian, DataCatatFakturMasukan, DataKaitkanKasPembelian, DataSimpanPembagianOngkir,
  Jawaban } from "@pos/kontrak";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import type { KasPembelianTunai, PembelianDetail, Supplier, TagihanSupplier } from "../data/jenis.ts";
import { kunciBaru } from "../data/kirim.ts";
import { qtyTampil, rupiah, tanggalTampil, tanggalWib } from "../data/waktu.ts";
import { DaftarPeringatan, GerbangPembelian, geserHari, IsianFaktur, PilihSupplier, statusTagihan, uang } from "../komponen/beli.tsx";
import { useBaca, useKirim } from "../komponen/kirim.ts";
import { DialogPersetujuan } from "../komponen/Persetujuan.tsx";
import { InputUang, Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

type Peringatan = Jawaban["peringatan"];

export function HalPembelian() {
  return <GerbangPembelian><DaftarBeli /></GerbangPembelian>;
}

function DaftarBeli() {
  const { adapter, tokoAktif } = useApp();
  const baca = useBaca();
  const kirim = useKirim();
  const navigate = useNavigate();
  const toko = tokoAktif!.toko.id;
  const pemilik = tokoAktif!.peran === "pemilik";
  const hari = tanggalWib(new Date());
  const [dari, setDari] = useState(`${hari.slice(0, 8)}01`);
  const [sampai, setSampai] = useState(hari);
  const [daftar, setDaftar] = useState<TagihanSupplier[] | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [batal, setBatal] = useState<{ t: TagihanSupplier; alasan: string; minta: boolean; kunci: string } | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [hasil, setHasil] = useState<{ teks: string; peringatan: Peringatan } | null>(null);

  const muat = useCallback(async () => {
    const h = await baca(() => adapter.daftarPembelian(toko, dari, sampai, 500, 0));
    if (h.ok) setDaftar(h.nilai);
    else setPesan(h.pesan);
  }, [adapter, baca, toko, dari, sampai]);
  useEffect(() => { void muat(); }, [muat]);

  const batalkanOngkir = async (pid: string) => {
    if (!batal) return;
    const h = await kirim<DataBatalkanPembagianOngkir>("batalkan_pembagian_ongkir", toko, batal.kunci,
      { versi: 1, pembagian_ongkir_id: batal.t.pembagianOngkirId, alasan: batal.alasan.trim(), persetujuan_id: pid });
    if (h.jenis === "jawaban" && h.jawaban.ok) {
      setHasil({ teks: `Tagihan ongkir ${batal.t.nomor} dibatalkan`, peringatan: h.jawaban.peringatan });
      setBatal(null);
      void muat();
    } else if (h.jenis === "jawaban") { setTolak(h.jawaban); setBatal({ ...batal, minta: false }); }
    else setPesan("Tidak ada koneksi – periksa daftar sebelum mencoba lagi");
  };

  return (
    <div className="max-w-6xl">
      <Judul kanan={<div className="flex gap-2">
        <Tombol onClick={() => navigate("/pembelian/baru")}>Pembelian baru</Tombol>
        <Tombol varian="kedua" onClick={() => navigate("/pembelian/ongkir")}>Tagihan ongkir baru</Tombol>
      </div>}>Pembelian</Judul>
      <div className="mb-2 flex items-end gap-2 text-sm">
        <label className="flex flex-col">Dari<input aria-label="Dari tanggal" type="date" className="rounded border px-2 py-1" value={dari} onChange={(e) => setDari(e.target.value)} /></label>
        <label className="flex flex-col">Sampai<input aria-label="Sampai tanggal" type="date" className="rounded border px-2 py-1" value={sampai} onChange={(e) => setSampai(e.target.value)} /></label>
      </div>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {hasil ? <div className="mb-2"><PesanInfo warna="hijau">{hasil.teks}</PesanInfo><DaftarPeringatan peringatan={hasil.peringatan} /></div> : null}
      <PesanTolak jawaban={tolak} />
      <table className="w-full bg-white text-sm" aria-label="Daftar pembelian">
        <thead><tr className="border-b text-left"><th className="p-1">Tanggal</th><th>Jenis</th><th>Nomor</th><th>Supplier</th><th className="text-right">Total</th><th className="text-right">Sisa</th><th>Jatuh tempo</th><th>Status</th><th /></tr></thead>
        <tbody>
          {daftar?.map((t) => (
            <tr key={t.tagihanId} className="border-b">
              <td className="p-1">{tanggalTampil(t.tanggalDokumen)}</td>
              <td>{t.jenis === "pembelian" ? "Pembelian" : "Ongkir"}</td>
              <td>{t.pembelianId ? <Link className="text-blue-700 underline" to={`/pembelian/${t.pembelianId}`}>{t.nomor}</Link> : t.nomor}</td>
              <td>{t.supplierNama}</td>
              <td className="text-right">{rupiah(t.total)}</td>
              <td className="text-right">{rupiah(t.sisa)}</td>
              <td>{tanggalTampil(t.jatuhTempo)}</td>
              <td>{statusTagihan(t)}</td>
              <td>{pemilik && t.pembagianOngkirId && !t.dibalik ? <Tombol varian="bahaya" onClick={() => { setTolak(null); setBatal({ t, alasan: "", minta: false, kunci: kunciBaru() }); }}>Batalkan</Tombol> : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {daftar?.length === 0 ? <p className="text-slate-400">Tidak ada pembelian pada tanggal ini</p> : null}
      {batal && !batal.minta ? (
        <section aria-label="Batalkan tagihan ongkir" className="mt-3 flex items-end gap-2 rounded bg-white p-3">
          <label className="flex flex-col text-sm">Alasan membatalkan ongkir {batal.t.nomor}<input aria-label="Alasan batal ongkir" maxLength={200} className="rounded border px-2 py-1" value={batal.alasan} onChange={(e) => setBatal({ ...batal, alasan: e.target.value })} /></label>
          <Tombol varian="bahaya" disabled={!batal.alasan.trim()} onClick={() => setBatal({ ...batal, minta: true })}>Batalkan ongkir</Tombol>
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
  return <GerbangPembelian><DetailBeli /></GerbangPembelian>;
}

const fakturBerlaku = (p: PembelianDetail) => p.faktur.filter((x) => x.jenis === "diterima").length > p.faktur.filter((x) => x.jenis === "dibatalkan").length;

function DetailBeli() {
  const { adapter, tokoAktif } = useApp();
  const baca = useBaca();
  const kirim = useKirim();
  const navigate = useNavigate();
  const { id = "" } = useParams();
  const toko = tokoAktif!.toko.id;
  const pemilik = tokoAktif!.peran === "pemilik";
  const hari = tanggalWib(new Date());
  const [p, setP] = useState<PembelianDetail | null | undefined>(undefined);
  const [tagihan, setTagihan] = useState<TagihanSupplier | null>(null);
  const [kas, setKas] = useState<KasPembelianTunai[]>([]);
  const [pesan, setPesan] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [hasil, setHasil] = useState<{ teks: string; peringatan: Peringatan } | null>(null);
  const [kunci, setKunci] = useState(kunciBaru);
  const [faktur, setFaktur] = useState<{ nomor: string; tanggal: string; dpp: number; ppn: number; npwp: string } | null>(null);
  const [alasanFaktur, setAlasanFaktur] = useState("");
  const [kait, setKait] = useState<{ mutasiUangId: string; jumlah: number } | null>(null);
  const [batal, setBatal] = useState<{ alasan: string; minta: boolean } | null>(null);
  const [sibuk, setSibuk] = useState(false);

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

  const jalankan = async <T,>(aksi: Parameters<typeof kirim>[0], muatan: Record<string, unknown>, teks: (d: T) => string, sesudah?: () => void) => {
    setSibuk(true);
    setTolak(null);
    setHasil(null);
    const h = await kirim<T>(aksi, toko, kunci, muatan);
    setSibuk(false);
    if (h.jenis === "jawaban" && h.jawaban.ok) {
      setKunci(kunciBaru());
      setHasil({ teks: teks(h.jawaban.data as T), peringatan: h.jawaban.peringatan });
      sesudah?.();
      void muat();
    } else if (h.jenis === "jawaban") setTolak(h.jawaban);
    else setPesan(h.jenis === "masuk_ulang" ? "Masuk ulang" : "Tidak ada koneksi – muat ulang halaman sebelum mencoba lagi");
  };

  if (pesan && p === undefined) return <PesanInfo warna="kuning">{pesan}</PesanInfo>;
  if (p === undefined) return <p className="text-slate-500">Memuat…</p>;
  if (p === null) return <PesanInfo warna="kuning">Pembelian tidak ditemukan di toko ini.</PesanInfo>;
  const dibalik = tagihan?.dibalik ?? false;
  const berlaku = fakturBerlaku(p);

  return (
    <div className="flex max-w-6xl flex-col gap-3">
      <Judul kanan={<Link className="text-sm text-blue-700 underline" to="/pembelian">Daftar pembelian</Link>}>Pembelian {p.nomorNota}</Judul>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {hasil ? <div><PesanInfo warna="hijau">{hasil.teks}</PesanInfo><DaftarPeringatan peringatan={hasil.peringatan} /></div> : null}
      <PesanTolak jawaban={tolak} />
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
      <table className="w-full bg-white text-sm" aria-label="Baris pembelian">
        <thead><tr className="border-b text-left"><th className="p-1">#</th><th>Barang</th><th>Qty</th><th className="text-right">Harga</th><th className="text-right">Jumlah</th><th className="text-right">PPN</th><th className="text-right">Modal / {""}satuan dasar</th><th>Ongkir</th></tr></thead>
        <tbody>
          {p.baris.map((b) => (
            <tr key={b.id} className="border-b align-top">
              <td className="p-1">{b.noBaris}</td>
              <td>{b.kodeBarang} · {b.namaBarang}</td>
              <td>{qtyTampil(b.qty)} {b.satuan}</td>
              <td className="text-right">{rupiah(b.hargaSatuan)}</td>
              <td className="text-right">{rupiah(b.jumlah)}</td>
              <td className="text-right">{rupiah(b.ppn)}</td>
              <td className="text-right">{rupiah(b.biayaSatuan)}</td>
              <td className="text-xs">{b.ongkir.map((o) => `${o.nomorTagihan}${o.jenis === "pembalikan" ? " (dibalik)" : ""}: ${rupiah(o.bagian)}`).join("; ")}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <section aria-label="Faktur masukan" className="flex flex-col gap-2 rounded bg-white p-3 text-sm">
        <h2 className="font-semibold">Faktur pajak masukan</h2>
        {!p.supplierPkp ? <p className="text-slate-500">Supplier bukan PKP: tidak ada faktur pajak.</p> : null}
        {p.faktur.map((x) => (
          <div key={x.id}>{x.jenis === "diterima" ? `Diterima ${x.nomorFaktur} (${tanggalTampil(x.tanggalFaktur)}), DPP ${uang(x.dpp)}, PPN ${uang(x.ppn)}${x.dapatDikreditkan ? ", dapat dikreditkan" : ""}` : `Dibatalkan: ${x.alasan ?? ""}`}</div>
        ))}
        {p.supplierPkp && !dibalik && !berlaku ? (faktur ? (
          <div className="flex flex-col gap-2">
            <IsianFaktur nilai={faktur} ubah={setFaktur} />
            <div className="flex gap-2">
              <Tombol disabled={sibuk} onClick={() => void jalankan<DataCatatFakturMasukan>("catat_faktur_masukan", {
                versi: 1, pembelian_id: p.id, jenis: "diterima", nomor_faktur: faktur.nomor.trim(), tanggal_faktur: faktur.tanggal, dpp: faktur.dpp, ppn: faktur.ppn,
                ...(faktur.npwp.trim() ? { npwp_penjual: faktur.npwp.trim() } : {}), alasan: null,
              }, () => "Faktur masukan dicatat", () => setFaktur(null))}>Simpan faktur</Tombol>
              <Tombol varian="kedua" onClick={() => setFaktur(null)}>Batal</Tombol>
            </div>
          </div>
        ) : <div><Tombol varian="kedua" onClick={() => setFaktur({ nomor: "", tanggal: hari, dpp: 0, ppn: p.ppn, npwp: "" })}>Catat faktur diterima</Tombol></div>) : null}
        {berlaku && !dibalik ? (
          <div className="flex items-end gap-2">
            <label className="flex flex-col">Alasan membatalkan faktur<input aria-label="Alasan batal faktur" maxLength={200} className="rounded border px-2 py-1" value={alasanFaktur} onChange={(e) => setAlasanFaktur(e.target.value)} /></label>
            <Tombol varian="kedua" disabled={sibuk} onClick={() => void jalankan<DataCatatFakturMasukan>("catat_faktur_masukan",
              { versi: 1, pembelian_id: p.id, jenis: "dibatalkan", alasan: alasanFaktur.trim() || null }, () => "Faktur masukan dibatalkan", () => setAlasanFaktur(""))}>Batalkan faktur</Tombol>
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
          <Tombol disabled={!kait || sibuk} onClick={() => void jalankan<DataKaitkanKasPembelian>("kaitkan_kas_pembelian",
            { versi: 1, mutasi_uang_id: kait!.mutasiUangId, pembelian_id: p.id, jumlah: kait!.jumlah }, (d) => `Kas dikaitkan, sisa utang ${rupiah(d.sisa_utang)}`, () => setKait(null))}>Kaitkan</Tombol>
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
      {batal?.minta ? (
        <DialogPersetujuan toko={toko} jenisAksi="batalkan_pembelian" rujukanId={p.id} rincian={{ nomor_nota: p.nomorNota, total: p.total }} alasanAwal={batal.alasan}
          keterangan={`Pembelian ${p.nomorNota} · ${rupiah(p.total)}`} onTutup={() => setBatal({ ...batal, minta: false })}
          onDisetujui={(pid) => {
            const a = batal.alasan.trim();
            setBatal(null);
            void jalankan<DataBatalkanPembelian>("batalkan_pembelian", { versi: 1, pembelian_id: p.id, alasan: a, persetujuan_id: pid },
              (d) => `Pembelian dibatalkan${d.kredit_supplier ? `, kredit supplier ${rupiah(d.kredit_supplier)}` : ""}`);
          }} />
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- freight

export function HalOngkir() {
  return <GerbangPembelian><FormOngkir /></GerbangPembelian>;
}

/** simpan_pembagian_ongkir (4.7): a freight bill split over whole purchases of this store. */
function FormOngkir() {
  const { adapter, tokoAktif } = useApp();
  const baca = useBaca();
  const kirim = useKirim();
  const toko = tokoAktif!.toko.id;
  const senior = tokoAktif!.peran === "kasir_senior";
  const hari = tanggalWib(new Date());
  const [supplier, setSupplier] = useState<Supplier[]>([]);
  const [beli, setBeli] = useState<TagihanSupplier[]>([]);
  const [pesan, setPesan] = useState<string | null>(null);
  const [f, setF] = useState({ supplierId: "", nomor: "", tanggal: hari, jumlah: 0, ppn: "" as "" | number, metode: "" as "" | "volume" | "nilai" | "qty",
    caraBayar: "tempo" as "tunai" | "tempo", jatuhTempo: "", catatan: "", pembelian: [] as string[], bayar: "" as "" | "laci" | "rekening", referensi: "" });
  const [fk, setFk] = useState<{ nomor: string; tanggal: string; dpp: number; ppn: number; npwp: string } | null>(null);
  const [kunci, setKunci] = useState(kunciBaru);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [hasil, setHasil] = useState<{ teks: string; peringatan: Peringatan } | null>(null);
  const [minta, setMinta] = useState<Record<string, unknown> | null>(null);
  const [sibuk, setSibuk] = useState(false);

  useEffect(() => {
    void (async () => {
      const h = await baca(() => Promise.all([adapter.daftarSupplier(toko, "", 500, 0), adapter.daftarPembelian(toko, geserHari(hari, -90), hari, 500, 0)]));
      if (!h.ok) return setPesan(h.pesan);
      setSupplier(h.nilai[0].filter((s) => s.aktif && s.ekspedisi));
      setBeli(h.nilai[1].filter((t) => t.jenis === "pembelian" && !t.dibalik));
    })();
  }, [adapter, baca, toko, hari]);
  const sup = supplier.find((s) => s.id === f.supplierId);

  const muatan = (): Record<string, unknown> => ({
    versi: 1, supplier_id: f.supplierId, nomor_tagihan: f.nomor.trim(), tanggal_tagihan: f.tanggal, jumlah: f.jumlah,
    ppn_tertera: f.ppn === "" ? null : f.ppn, metode: f.metode || null, cara_bayar: f.caraBayar,
    jatuh_tempo: f.caraBayar === "tempo" && f.jatuhTempo ? f.jatuhTempo : null, catatan: f.catatan.trim() || null, pembelian_id: f.pembelian,
    faktur: fk ? { nomor_faktur: fk.nomor.trim(), tanggal_faktur: fk.tanggal, dpp: fk.dpp, ppn: fk.ppn, npwp_penjual: fk.npwp.trim() || null } : null,
    kas_tunai: [], bayar: f.bayar ? { tempat: f.bayar, jumlah: f.jumlah, referensi: f.referensi.trim() || null } : null,
  });

  const kirimOngkir = async (m: Record<string, unknown>) => {
    setSibuk(true);
    setTolak(null);
    const h = await kirim<DataSimpanPembagianOngkir>("simpan_pembagian_ongkir", toko, kunci, m);
    setSibuk(false);
    if (h.jenis === "jawaban" && h.jawaban.ok) {
      const d = h.jawaban.data!.pembagian_ongkir;
      setKunci(kunciBaru());
      setHasil({ teks: `Tagihan ongkir ${f.nomor.trim()} disimpan: ${rupiah(d.jumlah)} dibagi ke ${d.baris.length} baris, sisa utang ${rupiah(d.sisa_utang)}`, peringatan: h.jawaban.peringatan });
    } else if (h.jenis === "jawaban") setTolak(h.jawaban);
    else setPesan("Tidak ada koneksi – periksa daftar pembelian sebelum menyimpan lagi");
  };
  const simpan = () => {
    setPesan(null);
    if (!f.supplierId || !f.nomor.trim() || f.jumlah <= 0 || !f.pembelian.length) return setPesan("Isi supplier, nomor tagihan, jumlah, dan pilih pembelian");
    const m = muatan();
    if (senior) { const { versi: _v, ...r } = m; setMinta(r); return; }
    void kirimOngkir(m);
  };

  if (hasil) {
    return (
      <div className="flex max-w-3xl flex-col gap-2">
        <Judul>Tagihan ongkir</Judul>
        <PesanInfo warna="hijau">{hasil.teks}</PesanInfo>
        <DaftarPeringatan peringatan={hasil.peringatan} />
        <Link className="text-blue-700 underline" to="/pembelian">Daftar pembelian</Link>
      </div>
    );
  }
  return (
    <div className="flex max-w-4xl flex-col gap-3">
      <Judul kanan={<Link className="text-sm text-blue-700 underline" to="/pembelian">Kembali</Link>}>Tagihan ongkir baru</Judul>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      <section className="grid grid-cols-2 gap-2 rounded bg-white p-3 sm:grid-cols-3">
        <PilihSupplier label="Ekspedisi" daftar={supplier} nilai={f.supplierId} ubah={(v) => { setF({ ...f, supplierId: v }); setFk(null); }} />
        <label className="flex flex-col text-sm">Nomor tagihan<input aria-label="Nomor tagihan" maxLength={60} className="rounded border px-2 py-1" value={f.nomor} onChange={(e) => setF({ ...f, nomor: e.target.value })} /></label>
        <label className="flex flex-col text-sm">Tanggal tagihan<input aria-label="Tanggal tagihan" type="date" max={hari} className="rounded border px-2 py-1" value={f.tanggal} onChange={(e) => setF({ ...f, tanggal: e.target.value })} /></label>
        <InputUang id="jumlah-ongkir" label="Jumlah tagihan" nilai={f.jumlah} ubah={(n) => setF({ ...f, jumlah: n })} />
        <label className="flex flex-col text-sm">PPN tertera (kosong bila tidak ada)<input aria-label="PPN tertera" inputMode="numeric" className="rounded border px-2 py-1" value={f.ppn === "" ? "" : String(f.ppn)}
          onChange={(e) => { const v = e.target.value.replace(/\D/g, ""); setF({ ...f, ppn: v === "" ? "" : Number(v) }); }} /></label>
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
            <option value="">Tidak</option><option value="laci">Dari laci</option><option value="rekening">Dari rekening</option>
          </select>
        </label>
        <label className="flex flex-col text-sm">Catatan<input aria-label="Catatan ongkir" maxLength={200} className="rounded border px-2 py-1" value={f.catatan} onChange={(e) => setF({ ...f, catatan: e.target.value })} /></label>
      </section>
      {sup?.pkp ? (
        <section className="rounded bg-white p-3 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" aria-label="Faktur ongkir diterima" checked={!!fk} onChange={(e) => setFk(e.target.checked ? { nomor: "", tanggal: f.tanggal, dpp: 0, ppn: f.ppn === "" ? 0 : f.ppn, npwp: sup.npwp ?? "" } : null)} />Faktur pajak ongkir diterima</label>
          {fk ? <IsianFaktur nilai={fk} ubah={setFk} awalan="Ongkir " /> : null}
        </section>
      ) : null}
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
      <PesanTolak jawaban={tolak} />
      <div><Tombol disabled={sibuk} onClick={simpan}>{senior ? "Minta persetujuan & simpan" : "Simpan tagihan ongkir"}</Tombol></div>
      {minta ? (
        <DialogPersetujuan toko={toko} jenisAksi="pembagian_ongkir" rincian={minta} alasanAwal="Tagihan ongkir oleh kasir senior" keterangan={`${sup?.nama ?? ""} · ${f.nomor} · ${rupiah(f.jumlah)}`}
          onTutup={() => setMinta(null)} onDisetujui={(pid) => { const r = minta; setMinta(null); void kirimOngkir({ versi: 1, ...r, persetujuan_id: pid }); }} />
      ) : null}
    </div>
  );
}
