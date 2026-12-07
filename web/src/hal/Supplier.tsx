// Supplier (4.6): the supplier list (shared by both stores) with this store's terms, the owner's edit
// form (simpan_supplier), this store's tempo (simpan_syarat_supplier) and the import of the template
// sheet "Supplier" (impor_supplier). Reading is class pembelian; every write here is the owner's.
import type { DataImporSupplier, DataSimpanSupplier, Jawaban } from "@pos/kontrak";
import { useCallback, useEffect, useState } from "react";
import type { Supplier } from "../data/jenis.ts";
import { kunciBaru } from "../data/kirim.ts";
import { barisImporSupplier } from "../data/pembelian.ts";
import { tanggalWib } from "../data/waktu.ts";
import { bacaLembar, GalatXlsx } from "../data/xlsx.ts";
import { DaftarPeringatan, GerbangPembelian } from "../komponen/beli.tsx";
import { useBaca, useKirim } from "../komponen/kirim.ts";
import { Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

interface FormSupplier {
  id: string | null;
  nama: string;
  npwp: string;
  pkp: "" | "ya" | "tidak";
  hargaTermasukPpn: "" | "ya" | "tidak";
  alamat: string;
  telepon: string;
  tempoHari: string;
  ekspedisi: boolean;
  catatan: string;
  aktif: boolean;
}

const kosong: FormSupplier = { id: null, nama: "", npwp: "", pkp: "", hargaTermasukPpn: "", alamat: "", telepon: "", tempoHari: "0", ekspedisi: false, catatan: "", aktif: true };
const keYa = (b: boolean | null): "" | "ya" | "tidak" => (b === null ? "" : b ? "ya" : "tidak");
const dariYa = (s: "" | "ya" | "tidak"): boolean | null => (s === "" ? null : s === "ya");
const teks = (s: string) => (s.trim() ? s.trim() : null);

export function HalSupplier() {
  return <GerbangPembelian><IsiSupplier /></GerbangPembelian>;
}

function IsiSupplier() {
  const { adapter, tokoAktif } = useApp();
  const baca = useBaca();
  const kirim = useKirim();
  const toko = tokoAktif!.toko.id;
  const pemilik = tokoAktif!.peran === "pemilik";
  const [cari, setCari] = useState("");
  const [daftar, setDaftar] = useState<Supplier[] | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [form, setForm] = useState<FormSupplier | null>(null);
  const [kunci, setKunci] = useState(kunciBaru);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [hasil, setHasil] = useState<{ teks: string; peringatan: Jawaban["peringatan"] } | null>(null);
  const [syarat, setSyarat] = useState<{ supplier: Supplier; hari: string; catatan: string } | null>(null);
  const [sibuk, setSibuk] = useState(false);

  const muat = useCallback(async () => {
    const h = await baca(() => adapter.daftarSupplier(toko, cari.trim(), 500, 0));
    if (h.ok) setDaftar(h.nilai);
    else setPesan(h.pesan);
  }, [adapter, baca, toko, cari]);
  useEffect(() => { void muat(); }, [muat]);

  const ubah = (s: Supplier) => {
    setTolak(null);
    setHasil(null);
    setForm({ id: s.id, nama: s.nama, npwp: s.npwp ?? "", pkp: keYa(s.pkp), hargaTermasukPpn: keYa(s.hargaTermasukPpn), alamat: s.alamat ?? "",
      telepon: s.telepon ?? "", tempoHari: String(s.tempoHari), ekspedisi: s.ekspedisi, catatan: s.catatan ?? "", aktif: s.aktif });
  };

  const simpan = async () => {
    if (!form) return;
    setTolak(null);
    const hari = Number(form.tempoHari);
    if (!Number.isInteger(hari) || hari < 0 || hari > 365) return setPesan("Tempo 0–365 hari");
    setSibuk(true);
    const h = await kirim<DataSimpanSupplier>("simpan_supplier", toko, kunci, {
      versi: 1,
      supplier: {
        id: form.id, nama: form.nama.trim(), npwp: teks(form.npwp), pkp: dariYa(form.pkp), harga_termasuk_ppn: dariYa(form.hargaTermasukPpn),
        alamat: teks(form.alamat), telepon: teks(form.telepon), tempo_hari: hari, ekspedisi: form.ekspedisi, catatan: teks(form.catatan), aktif: form.aktif,
      },
    });
    setSibuk(false);
    if (h.jenis === "jawaban" && h.jawaban.ok) {
      setKunci(kunciBaru());
      setHasil({ teks: `Supplier ${h.jawaban.data!.supplier.nama} disimpan`, peringatan: h.jawaban.peringatan });
      setForm(null);
      void muat();
    } else if (h.jenis === "jawaban") setTolak(h.jawaban);
    else setPesan(h.jenis === "masuk_ulang" ? "Masuk ulang" : "Tidak ada koneksi – periksa daftar supplier sebelum menyimpan lagi");
  };

  const simpanSyarat = async () => {
    if (!syarat) return;
    setTolak(null);
    const hari = Number(syarat.hari);
    if (!Number.isInteger(hari) || hari < 0 || hari > 365) return setPesan("Tempo 0–365 hari");
    setSibuk(true);
    const h = await kirim("simpan_syarat_supplier", toko, kunci, { versi: 1, supplier_id: syarat.supplier.id, tempo_hari: hari, catatan: teks(syarat.catatan) });
    setSibuk(false);
    if (h.jenis === "jawaban" && h.jawaban.ok) {
      setKunci(kunciBaru());
      setHasil({ teks: `Tempo di ${tokoAktif!.toko.nama} untuk ${syarat.supplier.nama} disimpan`, peringatan: [] });
      setSyarat(null);
      void muat();
    } else if (h.jenis === "jawaban") setTolak(h.jawaban);
    else setPesan("Tidak ada koneksi");
  };

  return (
    <div className="max-w-5xl">
      <Judul kanan={pemilik ? <Tombol onClick={() => { setForm({ ...kosong }); setHasil(null); setTolak(null); }}>Supplier baru</Tombol> : undefined}>Supplier</Judul>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {hasil ? <div className="mb-2 flex flex-col gap-1"><PesanInfo warna="hijau">{hasil.teks}</PesanInfo><DaftarPeringatan peringatan={hasil.peringatan} /></div> : null}
      <PesanTolak jawaban={tolak} />
      {form ? (
        <section aria-label="Form supplier" className="my-3 grid grid-cols-1 gap-2 rounded bg-white p-4 sm:grid-cols-2">
          <label className="flex flex-col text-sm">Nama<input aria-label="Nama supplier" maxLength={100} className="rounded border px-2 py-1" value={form.nama} onChange={(e) => setForm({ ...form, nama: e.target.value })} /></label>
          <label className="flex flex-col text-sm">NPWP (15 atau 16 angka)<input aria-label="NPWP" maxLength={30} className="rounded border px-2 py-1" value={form.npwp} onChange={(e) => setForm({ ...form, npwp: e.target.value })} /></label>
          <label className="flex flex-col text-sm">PKP
            <select aria-label="PKP" className="rounded border px-2 py-1" value={form.pkp} onChange={(e) => setForm({ ...form, pkp: e.target.value as FormSupplier["pkp"] })}>
              <option value="">Belum diketahui</option><option value="ya">Ya</option><option value="tidak">Tidak</option>
            </select>
          </label>
          <label className="flex flex-col text-sm">Harga di nota sudah termasuk PPN
            <select aria-label="Harga termasuk PPN" className="rounded border px-2 py-1" value={form.hargaTermasukPpn} onChange={(e) => setForm({ ...form, hargaTermasukPpn: e.target.value as FormSupplier["pkp"] })}>
              <option value="">Belum diketahui</option><option value="ya">Ya</option><option value="tidak">Tidak</option>
            </select>
          </label>
          <label className="flex flex-col text-sm">Alamat<input aria-label="Alamat" maxLength={200} className="rounded border px-2 py-1" value={form.alamat} onChange={(e) => setForm({ ...form, alamat: e.target.value })} /></label>
          <label className="flex flex-col text-sm">Telepon<input aria-label="Telepon" maxLength={40} className="rounded border px-2 py-1" value={form.telepon} onChange={(e) => setForm({ ...form, telepon: e.target.value })} /></label>
          <label className="flex flex-col text-sm">Tempo (hari, berlaku di kedua toko)<input aria-label="Tempo hari" inputMode="numeric" className="rounded border px-2 py-1" value={form.tempoHari} onChange={(e) => setForm({ ...form, tempoHari: e.target.value.replace(/\D/g, "") })} /></label>
          <label className="flex flex-col text-sm">Catatan<input aria-label="Catatan supplier" maxLength={200} className="rounded border px-2 py-1" value={form.catatan} onChange={(e) => setForm({ ...form, catatan: e.target.value })} /></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" aria-label="Ekspedisi" checked={form.ekspedisi} onChange={(e) => setForm({ ...form, ekspedisi: e.target.checked })} />Ekspedisi (penagih ongkos angkut)</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" aria-label="Aktif" checked={form.aktif} onChange={(e) => setForm({ ...form, aktif: e.target.checked })} />Aktif (nonaktif: tidak bisa dibeli lagi, utang lama tetap bisa dibayar)</label>
          <div className="flex gap-2 sm:col-span-2">
            <Tombol disabled={sibuk} onClick={simpan}>Simpan supplier</Tombol>
            <Tombol varian="kedua" onClick={() => setForm(null)}>Batal</Tombol>
          </div>
        </section>
      ) : null}
      {syarat ? (
        <section aria-label="Tempo toko ini" className="my-3 flex flex-wrap items-end gap-2 rounded bg-white p-4">
          <b className="w-full">Tempo {syarat.supplier.nama} khusus di {tokoAktif!.toko.nama}</b>
          <label className="flex flex-col text-sm">Tempo (hari)<input aria-label="Tempo toko ini" inputMode="numeric" className="rounded border px-2 py-1" value={syarat.hari} onChange={(e) => setSyarat({ ...syarat, hari: e.target.value.replace(/\D/g, "") })} /></label>
          <label className="flex flex-col text-sm">Catatan<input aria-label="Catatan tempo toko" maxLength={200} className="rounded border px-2 py-1" value={syarat.catatan} onChange={(e) => setSyarat({ ...syarat, catatan: e.target.value })} /></label>
          <Tombol disabled={sibuk} onClick={simpanSyarat}>Simpan tempo</Tombol>
          <Tombol varian="kedua" onClick={() => setSyarat(null)}>Batal</Tombol>
        </section>
      ) : null}
      <div className="mb-2 flex gap-2">
        <input aria-label="Cari supplier" placeholder="Cari nama (huruf besar/kecil sesuai)" className="w-72 rounded border px-2 py-1" value={cari} onChange={(e) => setCari(e.target.value)} />
      </div>
      <table className="w-full bg-white text-sm" aria-label="Daftar supplier">
        <thead><tr className="border-b text-left"><th className="p-1">Nama</th><th>NPWP</th><th>PKP</th><th>Harga termasuk PPN</th><th>Tempo</th><th>Ekspedisi</th><th>Status</th><th /></tr></thead>
        <tbody>
          {daftar?.map((s) => (
            <tr key={s.id} className="border-b">
              <td className="p-1">{s.nama}</td>
              <td className="font-mono text-xs">{s.npwp ?? "–"}</td>
              <td>{s.pkp === null ? "?" : s.pkp ? "Ya" : "Tidak"}</td>
              <td>{s.hargaTermasukPpn === null ? "?" : s.hargaTermasukPpn ? "Ya" : "Tidak"}</td>
              <td>{s.syaratToko ? `${s.syaratToko.tempoHari} hari (toko ini)` : `${s.tempoHari} hari`}</td>
              <td>{s.ekspedisi ? "Ya" : ""}</td>
              <td>{s.aktif ? "Aktif" : "Nonaktif"}</td>
              <td className="whitespace-nowrap">
                {pemilik ? <>
                  <Tombol varian="kedua" onClick={() => ubah(s)}>Ubah</Tombol>{" "}
                  <Tombol varian="kedua" onClick={() => setSyarat({ supplier: s, hari: String(s.syaratToko?.tempoHari ?? s.tempoHari), catatan: s.syaratToko?.catatan ?? "" })}>Tempo toko</Tombol>
                </> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {daftar?.length === 0 ? <p className="text-slate-400">Belum ada supplier</p> : null}
      {pemilik ? <ImporSupplier toko={toko} selesai={() => void muat()} /> : null}
    </div>
  );
}

/** Import of the template sheet "Supplier" (impor_supplier, all or nothing). */
function ImporSupplier({ toko, selesai }: { toko: string; selesai: () => void }) {
  const kirim = useKirim();
  const [berkas, setBerkas] = useState<{ nama: string; baris: Record<string, unknown>[] } | null>(null);
  const [kunci, setKunci] = useState(kunciBaru);
  const [pesan, setPesan] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [laporan, setLaporan] = useState<DataImporSupplier["laporan"] | null>(null);
  const [sibuk, setSibuk] = useState(false);

  const pilih = async (f: File | undefined) => {
    setPesan(null);
    setTolak(null);
    setLaporan(null);
    setBerkas(null);
    if (!f) return;
    try {
      const sel = await bacaLembar(await f.arrayBuffer(), "Supplier");
      const baris = barisImporSupplier(sel);
      setBerkas({ nama: f.name, baris });
      setKunci(kunciBaru());
    } catch (e) {
      setPesan(e instanceof GalatXlsx ? e.message : "Berkas tidak bisa dibaca");
    }
  };

  const impor = async () => {
    if (!berkas) return;
    setSibuk(true);
    setTolak(null);
    const h = await kirim<DataImporSupplier>("impor_supplier", toko, kunci, {
      versi: 1, batch_impor: `${berkas.nama.slice(0, 80)} ${tanggalWib(new Date())}`, supplier: berkas.baris,
    });
    setSibuk(false);
    if (h.jenis === "jawaban" && h.jawaban.ok) {
      setLaporan(h.jawaban.data!.laporan);
      setBerkas(null);
      setKunci(kunciBaru());
      selesai();
    } else if (h.jenis === "jawaban") setTolak(h.jawaban);
    else setPesan("Tidak ada koneksi – periksa daftar supplier sebelum mengimpor lagi");
  };

  const galat = (tolak?.kode === "IMPOR_ADA_GALAT" ? ((tolak.rincian?.baris ?? []) as { lembar: string; baris: number; kolom: string; kode: string; pesan: string }[]) : []);
  return (
    <section aria-label="Impor supplier" className="mt-6 flex flex-col gap-2 rounded bg-white p-4">
      <h2 className="font-semibold">Impor dari templat (lembar “Supplier”)</h2>
      <p className="text-xs text-slate-500">Baris 1 judul, data mulai baris 2. Kolom A Nama, B NPWP (ketik sebagai teks), C PKP Ya/Tidak, D Alamat, E Telepon, F Tempo, G Harga sudah termasuk PPN, H Ekspedisi, I Catatan. Semua baris benar atau tidak ada yang disimpan.</p>
      <input aria-label="Berkas templat" type="file" accept=".xlsx" onChange={(e) => void pilih(e.target.files?.[0])} />
      {berkas ? <p className="text-sm">{berkas.baris.length} baris berisi di “{berkas.nama}”.</p> : null}
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      <PesanTolak jawaban={tolak} />
      {galat.length ? (
        <table className="text-sm" aria-label="Baris salah">
          <thead><tr className="text-left"><th>Baris</th><th>Kolom</th><th>Masalah</th></tr></thead>
          <tbody>{galat.map((g, i) => <tr key={i}><td>{g.baris}</td><td>{g.kolom}</td><td>{g.pesan} <span className="font-mono text-xs">({g.kode})</span></td></tr>)}</tbody>
        </table>
      ) : null}
      {laporan ? (
        <PesanInfo warna="hijau">
          <div>Supplier baru {laporan.supplier_baru}, diubah {laporan.supplier_diubah}, barang ditautkan {laporan.barang_ditautkan}.</div>
          {laporan.mirip.length ? <div>Nama mirip: {laporan.mirip.map((m) => `${m.nama} ≈ ${m.mirip_dengan}`).join("; ")}</div> : null}
          {laporan.npwp_15.length ? <div>NPWP 15 angka: {laporan.npwp_15.map((m) => m.nama).join(", ")}</div> : null}
          {laporan.tidak_ada_di_berkas.length ? <div>Tidak ada di berkas (tetap aktif): {laporan.tidak_ada_di_berkas.map((m) => m.nama).join(", ")}</div> : null}
          {laporan.barang_belum_cocok.length ? <div>Nama supplier di Barang yang belum cocok: {laporan.barang_belum_cocok.join(", ")}</div> : null}
        </PesanInfo>
      ) : null}
      <div><Tombol disabled={!berkas || sibuk || berkas.baris.length === 0} onClick={impor}>Impor</Tombol></div>
    </section>
  );
}
