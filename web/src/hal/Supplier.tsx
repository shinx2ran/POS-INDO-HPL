// Supplier (4.6): the supplier list (shared by both stores) with this store's terms, the owner's edit
// form (simpan_supplier), this store's tempo (simpan_syarat_supplier) and the import of the template
// sheet "Supplier" (impor_supplier). Reading is class pembelian; every write here is the owner's.
// [rev 3.13 re-check] (decision 281) The saves keep one request key per intent (useNiat, storage names `supplier` and `supplier-impor`):
// kept after a refusal, ended at ok. When the outcome is unknown the request is FROZEN with its key: the form and the store select are
// locked; only "Kirim ulang" (the same request) or "Periksa" (what the database stored) is possible. It comes back frozen after leaving
// the screen, and an ok that landed meanwhile is shown once on return.
import type { Aksi, DataImporSupplier, DataSimpanSupplier, Jawaban } from "@pos/kontrak";
import { useCallback, useEffect, useState } from "react";
import type { Supplier } from "../data/jenis.ts";
import { barisImporSupplier } from "../data/pembelian.ts";
import { tanggalWib } from "../data/waktu.ts";
import { bacaLembar, GalatXlsx } from "../data/xlsx.ts";
import { BannerBelumPasti, DaftarPeringatan, GerbangPembelian, judulTolakSupplier, periksaNiat } from "../komponen/beli.tsx";
import { useBaca } from "../komponen/kirim.ts";
import { PilihBerkas } from "../komponen/PilihBerkas.tsx";
import { BelumTercatat, type UntukTolak, untukTolak } from "../komponen/BelumTercatat.tsx";
import { type HasilTulis, useNiat } from "../komponen/niat.ts";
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

type M = Record<string, unknown>;
/** The intents of this screen: a supplier's save and this store's tempo for a supplier. */
type Nama = "simpan" | "syarat";
const NAMA_NIAT: readonly Nama[] = ["simpan", "syarat"];
const AKSI_NIAT: Record<Nama, Aksi> = { simpan: "simpan_supplier", syarat: "simpan_syarat_supplier" };
const SEBUTAN: Record<Nama, string> = { simpan: "supplier", syarat: "tempo toko" };
type Syarat = { supplier: Supplier; hari: string; catatan: string };
/** The display copy kept with an intent: the banner's label, the answer's text of a tempo, and the form as it was sent. */
interface Tampil { label: string; teks?: string; form?: FormSupplier | null; syarat?: Syarat | null }

export function HalSupplier() {
  return <GerbangPembelian><IsiSupplier /></GerbangPembelian>;
}

function IsiSupplier() {
  const { adapter, tokoAktif } = useApp();
  const baca = useBaca();
  const toko = tokoAktif!.toko.id;
  const niat = useNiat(toko, { simpan: "supplier", tutupSetelahOk: "sampai-bersih", simpanTolak: true });
  const pemilik = tokoAktif!.peran === "pemilik";
  // [rev 3.47] (decision 329) an admin adds and edits suppliers too (GerbangPembelian lets it in only where admin_penuh); the import stays the owner's
  const ubahBoleh = pemilik || tokoAktif!.peran === "admin";
  const [cari, setCari] = useState("");
  const [daftar, setDaftar] = useState<Supplier[] | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  // a save restored frozen (this screen was left and opened again) shows its form, locked, as it was sent
  const [pulih] = useState<Tampil | null>(() => {
    const n = NAMA_NIAT.find((x) => niat.tidakPasti(x));
    return n ? ((niat.tampilnya(n) as Tampil | undefined) ?? null) : null;
  });
  const [form, setForm] = useState<FormSupplier | null>(pulih?.form ?? null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  /** [rev 3.56] what a refusal that landed while this screen was closed was about */
  const [tolakUntuk, setTolakUntuk] = useState<UntukTolak | null>(null);
  const [hasil, setHasil] = useState<{ teks: string; peringatan: Jawaban["peringatan"] } | null>(null);
  const [syarat, setSyarat] = useState<Syarat | null>(pulih?.syarat ?? null);
  /** The save whose outcome is unknown, if any: while there is one the forms are locked and nothing else may be sent. */
  const beku = NAMA_NIAT.find((n) => niat.tidakPasti(n)) ?? null;
  const kunciForm = beku !== null || niat.sibuk;

  const muat = useCallback(async () => {
    const h = await baca(() => adapter.daftarSupplier(toko, cari.trim(), 500, 0));
    if (h.ok) setDaftar(h.nilai);
    else setPesan(h.pesan);
  }, [adapter, baca, toko, cari]);
  useEffect(() => { void muat(); }, [muat]);

  const ubah = (s: Supplier) => {
    niat.selesai("simpan");
    setTolak(null);
    setHasil(null);
    setForm({ id: s.id, nama: s.nama, npwp: s.npwp ?? "", pkp: keYa(s.pkp), hargaTermasukPpn: keYa(s.hargaTermasukPpn), alamat: s.alamat ?? "",
      telepon: s.telepon ?? "", tempoHari: String(s.tempoHari), ekspedisi: s.ekspedisi, catatan: s.catatan ?? "", aktif: s.aktif });
  };

  /** Show the ok answer of a save (also one that landed while this screen was closed). */
  const tampilkanHasil = (nama: Nama, jawaban: Jawaban, t: Tampil | undefined) => {
    if (nama === "simpan") {
      setHasil({ teks: `Supplier ${(jawaban.data as DataSimpanSupplier).supplier.nama} disimpan`, peringatan: jawaban.peringatan });
      setForm(null);
    } else {
      setHasil({ teks: t?.teks ?? "Tempo disimpan", peringatan: [] });
      setSyarat(null);
    }
    void muat();
  };
  /** The save is done (the answer is ok, from the send or from Periksa): its key ends here. */
  const selesai = (nama: Nama, jawaban: Jawaban) => {
    const t = niat.tampilnya(nama) as Tampil | undefined;
    niat.selesai(nama);
    tampilkanHasil(nama, jawaban, t);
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
      tampilkanHasil(nama, x.jawaban as Jawaban, x.tampil as Tampil | undefined);
    }
    // once, when the screen is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const urus = (nama: Nama, h: HasilTulis<M>) => {
    if (h.jenis === "ok") selesai(nama, h.jawaban);
    else if (h.jenis === "tolak") setTolak(h.jawaban);
    else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
    // "periksa": the save is frozen; the banner offers the same request again
  };

  const simpan = async () => {
    if (!form || niat.tertutup("simpan")) return;   // [rev 3.56] a press right after the ok, while the old form is still there, is not a second supplier
    setTolak(null);
    setPesan(null);
    const hari = Number(form.tempoHari);
    if (!Number.isInteger(hari) || hari < 0 || hari > 365) return setPesan("Tempo 0–365 hari");
    // the form as it is now is kept with the intent: a screen opened again shows it, locked, if the outcome is unknown
    urus("simpan", await niat.tulis("simpan", "simpan_supplier", {
      versi: 1,
      supplier: {
        id: form.id, nama: form.nama.trim(), npwp: teks(form.npwp), pkp: dariYa(form.pkp), harga_termasuk_ppn: dariYa(form.hargaTermasukPpn),
        alamat: teks(form.alamat), telepon: teks(form.telepon), tempo_hari: hari, ekspedisi: form.ekspedisi, catatan: teks(form.catatan), aktif: form.aktif,
      },
    }, { label: `Supplier ${form.nama.trim()}`, form } satisfies Tampil));
  };

  const simpanSyarat = async () => {
    if (!syarat || niat.tertutup("syarat")) return;
    setTolak(null);
    setPesan(null);
    const hari = Number(syarat.hari);
    if (!Number.isInteger(hari) || hari < 0 || hari > 365) return setPesan("Tempo 0–365 hari");
    urus("syarat", await niat.tulis("syarat", "simpan_syarat_supplier", { versi: 1, supplier_id: syarat.supplier.id, tempo_hari: hari, catatan: teks(syarat.catatan) },
      { label: `Tempo ${syarat.supplier.nama}, ${hari} hari`, teks: `Tempo di ${tokoAktif!.toko.nama} untuk ${syarat.supplier.nama} disimpan`, syarat } satisfies Tampil));
  };

  const ulang = async () => {
    if (!beku || niat.tertutup(beku)) return;
    setPesan(null);
    setTolak(null);
    urus(beku, await niat.ulang(beku, AKSI_NIAT[beku]));
  };
  /** After an unknown outcome: what the database stored under the kept key (only an ok answer counts as arrived). */
  const periksa = async () => {
    if (!beku || niat.tertutup(beku)) return;
    setPesan(null);
    setTolak(null);
    const j = await periksaNiat(niat, beku);
    if (j === null) return;
    if (typeof j === "string") return setPesan(j);
    selesai(beku, j);
  };

  return (
    <div className="max-w-5xl">
      <Judul kanan={ubahBoleh ? <Tombol disabled={kunciForm} onClick={() => { setForm({ ...kosong }); setHasil(null); setTolak(null); niat.selesai("simpan"); }}>Supplier baru</Tombol> : undefined}>Supplier</Judul>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {hasil ? <div className="mb-2 flex flex-col gap-1"><PesanInfo warna="hijau">{hasil.teks}</PesanInfo><DaftarPeringatan peringatan={hasil.peringatan} /></div> : null}
      {beku ? (
        <BannerBelumPasti label={(niat.tampilnya(beku) as Tampil | undefined)?.label} sebutan={SEBUTAN[beku]} sibuk={niat.sibuk}
          onUlang={() => void ulang()} onPeriksa={() => void periksa()} />
      ) : null}
      <PesanTolak jawaban={tolak} judul={judulTolakSupplier(tolak)}><BelumTercatat untuk={tolakUntuk} tolak={tolak} /></PesanTolak>
      {form ? (
        <section aria-label="Form supplier" className="my-3 rounded bg-white p-4">
          <fieldset disabled={kunciForm} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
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
              <Tombol onClick={simpan}>Simpan supplier</Tombol>
              <Tombol varian="kedua" onClick={() => setForm(null)}>Batal</Tombol>
            </div>
          </fieldset>
        </section>
      ) : null}
      {syarat ? (
        <section aria-label="Tempo toko ini" className="my-3 rounded bg-white p-4">
          <fieldset disabled={kunciForm} className="flex flex-wrap items-end gap-2">
            <b className="w-full">Tempo {syarat.supplier.nama} khusus di {tokoAktif!.toko.nama}</b>
            <label className="flex flex-col text-sm">Tempo (hari)<input aria-label="Tempo toko ini" inputMode="numeric" className="rounded border px-2 py-1" value={syarat.hari} onChange={(e) => setSyarat({ ...syarat, hari: e.target.value.replace(/\D/g, "") })} /></label>
            <label className="flex flex-col text-sm">Catatan<input aria-label="Catatan tempo toko" maxLength={200} className="rounded border px-2 py-1" value={syarat.catatan} onChange={(e) => setSyarat({ ...syarat, catatan: e.target.value })} /></label>
            <Tombol onClick={simpanSyarat}>Simpan tempo</Tombol>
            <Tombol varian="kedua" onClick={() => setSyarat(null)}>Batal</Tombol>
          </fieldset>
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
                {ubahBoleh ? <>
                  <Tombol varian="kedua" disabled={kunciForm} onClick={() => ubah(s)}>Ubah</Tombol>{" "}
                  <Tombol varian="kedua" disabled={kunciForm} onClick={() => { niat.selesai("syarat"); setSyarat({ supplier: s, hari: String(s.syaratToko?.tempoHari ?? s.tempoHari), catatan: s.syaratToko?.catatan ?? "" }); }}>Tempo toko</Tombol>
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
const NAMA_IMPOR = "impor";
function ImporSupplier({ toko, selesai }: { toko: string; selesai: () => void }) {
  const niat = useNiat(toko, { simpan: "supplier-impor", tutupSetelahOk: "sampai-bersih", simpanTolak: true });
  const [berkas, setBerkas] = useState<{ nama: string; baris: Record<string, unknown>[] } | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  /** [rev 3.56] what a refusal that landed while this screen was closed was about */
  const [tolakUntuk, setTolakUntuk] = useState<UntukTolak | null>(null);
  const [laporan, setLaporan] = useState<DataImporSupplier["laporan"] | null>(null);
  const beku = niat.tidakPasti(NAMA_IMPOR);
  const kunciForm = beku || niat.sibuk;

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
      // a new file is a new import: it gets a new key
      niat.selesai(NAMA_IMPOR);
    } catch (e) {
      setPesan(e instanceof GalatXlsx ? e.message : "Berkas tidak bisa dibaca");
    }
  };

  /** Show the ok answer of the import (also one that landed while this screen was closed). */
  const tampilkanHasil = (jawaban: Jawaban) => {
    setLaporan((jawaban.data as DataImporSupplier).laporan);
    setBerkas(null);
    selesai();
  };
  /** The import is done (the answer is ok, from the send or from Periksa): its key ends here. */
  const beres = (jawaban: Jawaban) => {
    niat.selesai(NAMA_IMPOR);
    tampilkanHasil(jawaban);
  };
  // an ok answer that arrived while this screen was closed (decision 281): shown once as a finished result, then dropped
  useEffect(() => {
    const x = niat.hasilTertunda(NAMA_IMPOR);
    if (!x) return;
    niat.buangHasilTertunda(NAMA_IMPOR);
    if (x.tolak) {
      setTolak(x.jawaban as Jawaban);
      return setTolakUntuk(untukTolak(x.jawaban as Jawaban, (x.tampil as Tampil | undefined)?.label));
    }
    tampilkanHasil(x.jawaban as Jawaban);
    // once, when the screen is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const urus = (h: HasilTulis<M>) => {
    if (h.jenis === "ok") beres(h.jawaban);
    else if (h.jenis === "tolak") setTolak(h.jawaban);
    else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
    // "periksa": the import is frozen; the banner offers the same request again
  };

  const impor = async () => {
    if (!berkas || niat.tertutup(NAMA_IMPOR)) return;
    setTolak(null);
    setPesan(null);
    urus(await niat.tulis(NAMA_IMPOR, "impor_supplier", {
      versi: 1, batch_impor: `${berkas.nama.slice(0, 80)} ${tanggalWib(new Date())}`, supplier: berkas.baris,
    }, { label: `Impor supplier “${berkas.nama}”, ${berkas.baris.length} baris` } satisfies Tampil));
  };
  const ulang = async () => {
    setPesan(null);
    setTolak(null);
    urus(await niat.ulang(NAMA_IMPOR, "impor_supplier"));
  };
  /** After an unknown outcome: what the database stored under the kept key (only an ok answer counts as arrived). */
  const periksa = async () => {
    setPesan(null);
    setTolak(null);
    const j = await periksaNiat(niat, NAMA_IMPOR);
    if (j === null) return;
    if (typeof j === "string") return setPesan(j);
    beres(j);
  };

  const galat = (tolak?.kode === "IMPOR_ADA_GALAT" ? ((tolak.rincian?.baris ?? []) as { lembar: string; baris: number; kolom: string; kode: string; pesan: string }[]) : []);
  return (
    <section aria-label="Impor supplier" className="mt-6 flex flex-col gap-2 rounded bg-white p-4">
      <h2 className="font-semibold">Impor dari templat (lembar “Supplier”)</h2>
      <p className="text-xs text-slate-500">Baris 1 judul, data mulai baris 2. Kolom A Nama, B NPWP (ketik sebagai teks), C PKP Ya/Tidak, D Alamat, E Telepon, F Tempo, G Harga sudah termasuk PPN, H Ekspedisi, I Catatan. Semua baris benar atau tidak ada yang disimpan.</p>
      <PilihBerkas label="Berkas templat" accept=".xlsx" disabled={kunciForm} onPilih={(b) => void pilih(b)} />
      {berkas ? <p className="text-sm">{berkas.baris.length} baris berisi di “{berkas.nama}”.</p> : null}
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {beku ? (
        <BannerBelumPasti label={(niat.tampilnya(NAMA_IMPOR) as Tampil | undefined)?.label} sebutan="impor supplier" sibuk={niat.sibuk}
          onUlang={() => void ulang()} onPeriksa={() => void periksa()} />
      ) : null}
      <PesanTolak jawaban={tolak}><BelumTercatat untuk={tolakUntuk} tolak={tolak} /></PesanTolak>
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
      <div><Tombol disabled={!berkas || kunciForm || berkas.baris.length === 0} onClick={impor}>Impor</Tombol></div>
    </section>
  );
}
