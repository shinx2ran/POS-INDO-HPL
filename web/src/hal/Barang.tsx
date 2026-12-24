// Barang (the item master, owner only): the store's items with their units, brand, current prices and the latest cost, searchable by code, name,
// category or brand and filtered by brand; the owner's add and change of one item (simpan_barang), the grid of its selling prices (ubah_harga,
// confirmed cell by cell before it is sent) and the import of the item template (BarangImpor.tsx, impor_barang). Nothing is ever deleted (an item
// that should go is made inactive, 2.3.7). The list is the device copy of the Kasir catalogue (8.5), brought up to date when the screen opens, after
// every load and after every save here (kirim.ts refreshes it at an ok of simpan_barang and ubah_harga, so Kasir sees the new price or brand at once).
// Cost is display only: "Modal terakhir" is the newest stock layer's cost (BiayaTerakhirBarang, owner only, loaded page by page); no box here takes a cost.
// [rev 3.13 re-check] (decision 281) The saves keep one request key per intent as Supplier.tsx does (useNiat, storage name `barang`, intents `simpan`
// and `harga`): kept after a refusal, ended at ok. When the outcome is unknown the request is FROZEN with its key: the form is locked; only "Kirim ulang"
// (the same request) or "Periksa" (what the database stored) is possible, also after leaving the screen; an ok that landed meanwhile is shown once on return.
import type { Aksi, Jawaban } from "@pos/kontrak";
import { Fragment, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Link } from "react-router";
import {
  type FormBarang, formBaru, formDari, hitungPerubahan, muatanHarga, muatanSimpan, type PerubahanHarga, rapikanGrid, type SatuanHarga, satuanHargaDari,
} from "../data/barang-form.ts";
import type { BarisKatalog, BiayaTerakhirBarang, Supplier } from "../data/jenis.ts";
import { angka, rupiah, tanggalTampil } from "../data/waktu.ts";
import { BannerBelumPasti, DaftarPeringatan, periksaNiat } from "../komponen/beli.tsx";
import { useBaca } from "../komponen/kirim.ts";
import { BelumTercatat, type UntukTolak, untukTolak } from "../komponen/BelumTercatat.tsx";
import { type HasilTulis, useNiat } from "../komponen/niat.ts";
import { Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";
import { ImporBarang } from "./BarangImpor.tsx";
import { FormBarangUI, PanelHargaUI } from "./BarangForm.tsx";

/** The items of the owner's list are drawn this many at a time (a search narrows them). */
const HALAMAN = 200;
/** The latest costs are read this many rows at a time. */
const HALAMAN_BIAYA = 1000;

export function HalBarang() {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  if (tokoAktif.peran !== "pemilik") return <PesanInfo warna="kuning">Halaman barang hanya untuk pemilik.</PesanInfo>;
  // keyed by store: a switch of the store reopens the screen empty (no file, no part of the other store's load, no form, no request key)
  return <Fragment key={tokoAktif.toko.id}><IsiBarang /></Fragment>;
}

interface ItemDaftar {
  id: string;
  kode: string;
  nama: string;
  kategori: string;
  merek: string;
  satuanDasar: string;
  stokDasar: string;
  /** some unit is active (the catalogue's flag is the item's AND the unit's): false says only that the item or all its units are off */
  aktif: boolean;
  teks: string;
  satuan: BarisKatalog[];
}

/** The rows of the store's copy grouped by item, by code. */
function kelompok(baris: readonly BarisKatalog[]): ItemDaftar[] {
  const per = new Map<string, BarisKatalog[]>();
  for (const b of baris) per.set(b.barangId, [...(per.get(b.barangId) ?? []), b]);
  return [...per.values()].map((rows) => {
    const r = rows[0]!;
    const satuan = [...rows].sort((a, b) => a.urutan - b.urutan);
    return {
      id: r.barangId, kode: r.kode, nama: r.nama, kategori: r.kategori ?? "", merek: r.merek ?? "", satuanDasar: r.satuanDasar, stokDasar: r.stokDasar, aktif: rows.some((x) => x.aktif), satuan,
      teks: `${r.kode} ${r.nama} ${r.kategori ?? ""} ${r.merek ?? ""} ${r.namaToqoo ?? ""}`.toLowerCase(),
    };
  }).sort((a, b) => a.kode.localeCompare(b.kode, "id", { numeric: true }));
}

const harga = (n: number | null) => (n === null ? "–" : angka(n));
/** The distinct values of a text field of the items, without case (the first spelling met is shown), sorted. */
function berbeda(nilai: readonly string[]): string[] {
  const m = new Map<string, string>();
  for (const v of nilai) if (v !== "" && !m.has(v.toLowerCase())) m.set(v.toLowerCase(), v);
  return [...m.values()].sort((a, b) => a.localeCompare(b, "id"));
}

type M = Record<string, unknown>;
/** The intents of this screen: an item's save and a price change. */
type Nama = "simpan" | "harga";
const NAMA_NIAT: readonly Nama[] = ["simpan", "harga"];
const AKSI_NIAT: Record<Nama, Aksi> = { simpan: "simpan_barang", harga: "ubah_harga" };
const SEBUTAN: Record<Nama, string> = { simpan: "barang", harga: "perubahan harga" };

/** The price grid being edited: its units as loaded, the text of every cell touched, and the stage. */
interface PanelHarga {
  barangId: string;
  kode: string;
  nama: string;
  /** the units with the prices as they are now (renewed at "Tinjau") */
  satuan: SatuanHarga[];
  /** the units with the prices the owner was shown when the grid opened: an edited cell is compared with these (a restored older copy has none) */
  dibuka?: SatuanHarga[];
  /** the names of the units dropped at "Tinjau" because they went off or away while the grid was open */
  dibuang?: string[];
  teks: Record<string, string>;
  tahap: "isi" | "konfirmasi";
  perubahan: PerubahanHarga[];
}
/** The display copy kept with an intent: the banner's label and the form or grid as it was sent. */
interface Tampil { label: string; form?: FormBarang | null; panel?: PanelHarga | null }
/** What a finished save leaves on screen: its text, the warnings, and (an item with a unit that has no price yet) the way to the price grid. */
interface Hasil { teks: string; peringatan: Jawaban["peringatan"]; isiHarga: { barangId: string; kode: string; nama: string; satuan: SatuanHarga[] } | null }
interface DataSimpan { barang: { id: string; kode: string; nama: string }; satuan: { id: string; satuan: string; isi: string; aktif: boolean }[] }

function IsiBarang() {
  const { adapter, katalog, tokoAktif, saya } = useApp();
  const baca = useBaca();
  const toko = tokoAktif!.toko.id;
  const niat = useNiat(toko, { simpan: "barang", tutupSetelahOk: "sampai-bersih", simpanTolak: true });
  const versi = useSyncExternalStore((f) => katalog.dengar(f), () => katalog.nomorVersi);
  const [cari, setCari] = useState("");
  const [merekPilih, setMerekPilih] = useState("");
  const [banyak, setBanyak] = useState(HALAMAN);
  const [memuat, setMemuat] = useState(!katalog.adaSalinan(toko));
  const [galat, setGalat] = useState<string | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  /** [rev 3.56] what a refusal that landed while this screen was closed was about */
  const [tolakUntuk, setTolakUntuk] = useState<UntukTolak | null>(null);
  const [hasil, setHasil] = useState<Hasil | null>(null);
  // a save restored frozen (this screen was left and opened again) shows its form or grid, locked, as it was sent
  const [pulih] = useState<{ nama: Nama; tampil: Tampil | null } | null>(() => {
    const n = NAMA_NIAT.find((x) => niat.tidakPasti(x));
    return n ? { nama: n, tampil: (niat.tampilnya(n) as Tampil | undefined) ?? null } : null;
  });
  const [form, setForm] = useState<FormBarang | null>(pulih?.nama === "simpan" ? (pulih.tampil?.form ?? null) : null);
  const [panel, setPanel] = useState<PanelHarga | null>(pulih?.nama === "harga" ? (pulih.tampil?.panel ?? null) : null);
  /** the base unit was refused (SATUAN_DASAR_TERKUNCI): it stays read-only for this form */
  const [dasarTertolak, setDasarTertolak] = useState(false);
  const [supplier, setSupplier] = useState<Supplier[] | null>(null);
  const [supplierGalat, setSupplierGalat] = useState(false);
  /** the latest costs by item id: null until loaded; `biayaGalat` after a failed load (then no cost is shown, never a part of them) */
  const [biaya, setBiaya] = useState<Map<string, BiayaTerakhirBarang> | null>(null);
  const [biayaGalat, setBiayaGalat] = useState(false);
  /** bumped to read the latest costs again (after a save found by "Periksa") */
  const [biayaUlang, setBiayaUlang] = useState(0);
  /** "Tinjau" is checking the newest prices */
  const [meninjau, setMeninjau] = useState(false);

  /** The save whose outcome is unknown, if any: while there is one the forms are locked and nothing else may be sent. */
  const beku = NAMA_NIAT.find((n) => niat.tidakPasti(n)) ?? null;
  const kunciForm = beku !== null || niat.sibuk;

  useEffect(() => {
    let batal = false;
    void (async () => {
      try {
        await katalog.pastikan(toko);
        if (!batal) setGalat(null);
      } catch {
        if (!batal) setGalat("Katalog tidak bisa dimuat");
      } finally {
        if (!batal) setMemuat(false);
      }
    })();
    return () => { batal = true; };
  }, [katalog, toko]);

  // "Modal terakhir": the latest layer costs, page by page; one failed page and none is shown (a missing row would read as "no cost yet")
  useEffect(() => {
    let batal = false;
    void (async () => {
      const peta = new Map<string, BiayaTerakhirBarang>();
      for (let lewati = 0; ; lewati += HALAMAN_BIAYA) {
        const h = await baca(() => adapter.biayaTerakhirBarang(toko, HALAMAN_BIAYA, lewati));
        if (batal) return;
        if (!h.ok) { setBiaya(null); setBiayaGalat(true); return; }
        for (const b of h.nilai) peta.set(b.barangId, b);
        if (h.nilai.length < HALAMAN_BIAYA) break;
      }
      setBiaya(peta);
      setBiayaGalat(false);
    })();
    return () => { batal = true; };
  }, [adapter, baca, toko, biayaUlang]);

  const semua = useMemo(() => kelompok(katalog.semuaBaris(toko)),
    // the copy changes under the same object: `versi` says when to read it again
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [katalog, toko, versi]);
  const daftarMerek = useMemo(() => berbeda(semua.map((x) => x.merek)), [semua]);
  const daftarKategori = useMemo(() => berbeda(semua.map((x) => x.kategori)), [semua]);
  const kata = cari.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const cocok = useMemo(() => semua.filter((x) => (merekPilih === "" || x.merek.toLowerCase() === merekPilih.toLowerCase()) && kata.every((k) => x.teks.includes(k))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [semua, merekPilih, kata.join(" ")]);
  const tampil = cocok.slice(0, banyak);

  const pemilik: Record<string, string> = {};
  const namaToko: Record<string, string> = {};
  for (const k of saya?.keanggotaan ?? []) {
    if (!k.toko.aktif) continue;
    namaToko[k.toko.kode] = k.toko.nama;
    if (k.peran === "pemilik") pemilik[k.toko.kode] = k.toko.nama;
  }

  // the supplier choice is read when a form is opened (the item's own supplier is not in the catalogue, so an existing item says "tidak diubah")
  const adaForm = form !== null;
  useEffect(() => {
    if (!adaForm || supplier !== null) return;
    let batal = false;
    void (async () => {
      const h = await baca(() => adapter.daftarSupplier(toko, "", 500, 0));
      if (batal) return;
      if (h.ok) { setSupplier(h.nilai); setSupplierGalat(false); } else { setSupplier([]); setSupplierGalat(true); }
    })();
    return () => { batal = true; };
  }, [adaForm, supplier, adapter, baca, toko]);

  // ---- opening and closing the forms
  const tutupSemua = () => {
    niat.selesai("simpan");
    niat.selesai("harga");
    setForm(null);
    setPanel(null);
    setTolak(null);
    setPesan(null);
    setHasil(null);
    setDasarTertolak(false);
  };
  const bukaBaru = () => { tutupSemua(); setForm(formBaru()); };
  const bukaUbah = (x: ItemDaftar) => { tutupSemua(); setForm(formDari(x.satuan)); };
  const bukaHarga = (barangId: string, kode: string, nama: string, satuan: SatuanHarga[]) => {
    tutupSemua();
    setPanel({ barangId, kode, nama, satuan, dibuka: satuan, dibuang: [], teks: {}, tahap: "isi", perubahan: [] });
  };
  const bukaHargaDari = (x: ItemDaftar) => bukaHarga(x.id, x.kode, x.nama, satuanHargaDari(x.satuan));

  // ---- the answers
  /** Show the ok answer of a save (also one that landed while this screen was closed). */
  const tampilkanHasil = (nama: Nama, jawaban: Jawaban, t: Tampil | undefined) => {
    if (nama === "simpan") {
      const d = jawaban.data as DataSimpan;
      // a unit of the saved item that has no Standar price (a new unit): the way to the grid is offered
      const satuan: SatuanHarga[] = d.satuan.map((s) => {
        const lama = katalog.barisSatuan(s.id);
        return {
          satuanJualId: s.id, satuan: s.satuan, isi: s.isi, aktif: s.aktif,
          lama: { standar: lama?.hargaStandar ?? null, tukang: lama?.hargaTukang ?? null, langganan: lama?.hargaLangganan ?? null },
        };
      });
      const perluHarga = satuan.some((s) => s.aktif && s.lama.standar === null);
      setHasil({
        teks: `Barang ${d.barang.kode} disimpan`, peringatan: jawaban.peringatan,
        isiHarga: perluHarga ? { barangId: d.barang.id, kode: d.barang.kode, nama: d.barang.nama, satuan } : null,
      });
      setForm(null);
      setDasarTertolak(false);
    } else {
      const p = t?.panel;
      setHasil({ teks: p ? `Harga ${p.kode} disimpan (${p.perubahan.length} perubahan)` : "Harga disimpan", peringatan: jawaban.peringatan, isiHarga: null });
      setPanel(null);
    }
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
    else if (h.jenis === "tolak") {
      setTolak(h.jawaban);
      // the action refused a change of the base unit: it is read-only from now on, and the form goes back to the stored one
      if (h.jawaban.kode === "SATUAN_DASAR_TERKUNCI") {
        setDasarTertolak(true);
        setForm((f) => (f && f.awal ? { ...f, satuanDasar: f.awal.satuanDasar } : f));
      }
    } else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
    // "periksa": the save is frozen; the banner offers the same request again
  };

  const simpan = async () => {
    if (!form || kunciForm || niat.tertutup("simpan")) return;   // [rev 3.56] a press right after the ok, while the old form is still there, is not a second save
    setTolak(null);
    setPesan(null);
    const m = muatanSimpan(form);
    if (m.muatan === null) return setPesan(m.masalah);
    // the form as it is now is kept with the intent: a screen opened again shows it, locked, if the outcome is unknown
    urus("simpan", await niat.tulis("simpan", AKSI_NIAT.simpan, m.muatan, { label: `Barang ${form.kode.trim()} ${form.nama.trim()}`, form } satisfies Tampil));
  };

  /**
   * "Tinjau": the newest prices first (a price may have been changed from another device or an import since the grid opened). The changes are
   * worked out against the CURRENT prices; an edited cell whose current price is not the one the grid showed is marked, and a cell that was not
   * edited is never sent. If the newest prices cannot be read, nothing is reviewed.
   */
  const tinjauHarga = async () => {
    if (!panel || meninjau) return;
    setTolak(null);
    setPesan(null);
    setMeninjau(true);
    try {
      try {
        await katalog.segarkan(toko);
      } catch {
        setPesan("Tidak bisa memeriksa harga terbaru. Coba lagi.");
        return;
      }
      const dibuka = panel.dibuka ?? panel.satuan;
      const kini = satuanHargaDari(katalog.semuaBaris(toko).filter((b) => b.barangId === panel.barangId));
      const h = hitungPerubahan(kini, panel.teks, dibuka);
      const r = rapikanGrid(dibuka, kini, panel.teks);
      const segar = { ...panel, dibuka, satuan: r.satuan, teks: r.teks, dibuang: r.dibuang };
      if (h.masalah) { setPanel(segar); return setPesan(h.masalah); }
      if (h.perubahan.length === 0) { setPanel(segar); return setPesan("Tidak ada harga yang berubah"); }
      setPanel({ ...segar, tahap: "konfirmasi", perubahan: h.perubahan });
    } finally {
      setMeninjau(false);
    }
  };
  const simpanHarga = async () => {
    if (!panel || kunciForm || panel.perubahan.length === 0 || niat.tertutup("harga")) return;
    setTolak(null);
    setPesan(null);
    urus("harga", await niat.tulis("harga", AKSI_NIAT.harga, muatanHarga(panel.perubahan), { label: `Harga ${panel.kode}, ${panel.perubahan.length} perubahan`, panel } satisfies Tampil));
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
    // the save landed without its answer, so nothing has refreshed the copy yet (the send path does it at the ok): the list and the costs are read again
    setBiayaUlang((n) => n + 1);
    await katalog.segarkan(toko).catch(() => undefined);
  };

  // ---- what the form shows
  const itemForm = form?.id ? semua.find((x) => x.id === form.id) : undefined;
  const modalDari = (x: ItemDaftar | undefined): { teks: string; judul?: string } => {
    if (!x || biaya === null) return { teks: "–", judul: biayaGalat ? "Modal terakhir tidak bisa dimuat" : undefined };
    const b = biaya.get(x.id);
    return b ? { teks: `${rupiah(b.biayaTerakhir)} per ${x.satuanDasar}`, judul: judulModal(b) } : { teks: "–", judul: "Belum ada stok masuk" };
  };
  const dasarTerkunci = !!form?.id && (dasarTertolak || (itemForm !== undefined && Number(itemForm.stokDasar) !== 0));

  return (
    <div className="max-w-6xl">
      <Judul kanan={<Tombol disabled={kunciForm} onClick={bukaBaru}>Tambah barang</Tombol>}>Barang</Judul>
      {galat ? <PesanInfo warna="kuning">{galat}</PesanInfo> : null}
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {hasil ? (
        <div className="mb-2 flex flex-col gap-1">
          <PesanInfo warna="hijau">{hasil.teks}</PesanInfo>
          <DaftarPeringatan peringatan={hasil.peringatan} />
          {hasil.isiHarga ? (
            <div className="flex items-center gap-2 text-sm">
              <span>Ada satuan yang belum punya harga Standar.</span>
              <Tombol varian="kedua" disabled={kunciForm} onClick={() => { const h = hasil.isiHarga!; bukaHarga(h.barangId, h.kode, h.nama, h.satuan); }}>Isi harga</Tombol>
            </div>
          ) : null}
        </div>
      ) : null}
      {beku ? (
        <BannerBelumPasti label={(niat.tampilnya(beku) as Tampil | undefined)?.label} sebutan={SEBUTAN[beku]} sibuk={niat.sibuk}
          onUlang={() => void ulang()} onPeriksa={() => void periksa()} />
      ) : null}
      <PesanTolak jawaban={tolak}><BelumTercatat untuk={tolakUntuk} tolak={tolak} /></PesanTolak>
      {form ? (
        <FormBarangUI form={form} ubah={setForm} kunci={kunciForm} dasarTerkunci={dasarTerkunci} namaToko={tokoAktif!.toko.nama} supplier={supplier} supplierGalat={supplierGalat}
          modal={modalDari(itemForm)} kategori={daftarKategori} merek={daftarMerek} onSimpan={() => void simpan()}
          onBatal={() => { niat.selesai("simpan"); setForm(null); setTolak(null); setPesan(null); setDasarTertolak(false); }}
          onHarga={itemForm ? () => bukaHargaDari(itemForm) : undefined} />
      ) : null}
      {panel ? (
        <PanelHargaUI kode={panel.kode} nama={panel.nama} satuan={panel.satuan} teks={panel.teks} tahap={panel.tahap} perubahan={panel.perubahan} kunci={kunciForm || meninjau}
          catatan={panel.dibuang && panel.dibuang.length > 0 ? [`Satuan ${panel.dibuang.join(", ")} tidak aktif lagi atau sudah tidak ada: harga yang diisi untuk satuan itu tidak dikirim.`] : []}
          ubahTeks={(k, t) => setPanel((p) => (p ? { ...p, teks: { ...p.teks, [k]: t } } : p))}
          onTinjau={() => void tinjauHarga()} onSimpan={() => void simpanHarga()}
          onKembali={() => { setTolak(null); setPesan(null); setPanel((p) => (p ? { ...p, tahap: "isi", perubahan: [] } : p)); }}
          onTutup={() => { niat.selesai("harga"); setPanel(null); setTolak(null); setPesan(null); }} />
      ) : null}
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <input aria-label="Cari barang" placeholder="Cari kode, nama, kategori, merek" className="w-80 rounded border px-2 py-1" value={cari}
          onChange={(e) => { setCari(e.target.value); setBanyak(HALAMAN); }} />
        <select aria-label="Filter merek" className="rounded border px-2 py-1" value={merekPilih} onChange={(e) => { setMerekPilih(e.target.value); setBanyak(HALAMAN); }}>
          <option value="">Semua merek</option>
          {daftarMerek.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        <span className="text-sm text-slate-500" data-testid="jumlah-barang">{memuat ? "Memuat…" : `${cocok.length} barang di ${tokoAktif!.toko.nama}`}</span>
        {biayaGalat ? <span className="text-xs text-amber-800" data-testid="catatan-modal">Modal terakhir tidak bisa dimuat</span> : null}
      </div>
      <div className="overflow-x-auto rounded bg-white">
        <table className="tabel-daftar w-full text-sm" aria-label="Daftar barang">
          <thead>
            <tr className="border-b text-left">
              <th>Kode</th><th>Nama</th><th>Kategori</th><th>Merek</th><th>Satuan dasar</th><th className="min-w-64">Satuan jual dan harga (Standar / Tukang / Langganan)</th>
              <th className="text-right">Modal terakhir</th><th>Status</th><th />
            </tr>
          </thead>
          <tbody>
            {tampil.map((x) => {
              const b = biaya?.get(x.id);
              return (
                <tr key={x.id} className="border-b align-top" data-testid={`barang-${x.kode}`}>
                  <td className="whitespace-nowrap font-mono text-xs">{x.kode}</td>
                  <td>{x.nama}</td>
                  <td>{x.kategori || "–"}</td>
                  <td>{x.merek || "–"}</td>
                  <td>{x.satuanDasar}</td>
                  <td>
                    {x.satuan.map((s) => (
                      <div key={s.satuanJualId}>
                        {s.satuan}{s.isi !== "1" ? ` (isi ${s.isi})` : ""}{s.aktif || !x.aktif ? "" : " (nonaktif)"}: {harga(s.hargaStandar)} / {harga(s.hargaTukang)} / {harga(s.hargaLangganan)}
                      </div>
                    ))}
                  </td>
                  <td className="whitespace-nowrap text-right" data-testid={`modal-${x.kode}`} title={b ? judulModal(b) : undefined}>
                    {biaya === null && !biayaGalat ? "…" : b ? rupiah(b.biayaTerakhir) : "–"}
                  </td>
                  <td>{x.aktif ? "Aktif" : "Nonaktif (barang atau satuannya)"}</td>
                  <td className="whitespace-nowrap">
                    <Tombol varian="kedua" disabled={kunciForm} aria-label={`Ubah ${x.kode}`} onClick={() => bukaUbah(x)}>Ubah</Tombol>{" "}
                    <Tombol varian="kedua" disabled={kunciForm} aria-label={`Ubah harga ${x.kode}`} onClick={() => bukaHargaDari(x)}>Ubah harga</Tombol>{" "}
                    <Link className="text-sm text-blue-700 underline" aria-label={`Kartu stok ${x.kode}`} to={`/kartu-stok?barang=${x.id}`}>Kartu stok</Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!memuat && cocok.length === 0 ? <p className="text-slate-400">{semua.length === 0 ? "Belum ada barang" : "Tidak ada barang yang cocok"}</p> : null}
      {cocok.length > tampil.length ? (
        <p className="mt-1 text-sm text-slate-500">
          Menampilkan {tampil.length} dari {cocok.length}.{" "}
          <button type="button" className="underline" onClick={() => setBanyak((n) => n + HALAMAN)}>Tampilkan lebih banyak</button>
        </p>
      ) : null}
      <ImporBarang toko={toko} pemilik={pemilik} namaToko={namaToko} />
    </div>
  );
}

/** The tooltip of a latest cost: its split and the layer's date. */
function judulModal(b: BiayaTerakhirBarang): string {
  const bagi = b.biayaTambahan > 0 ? ` (barang ${angka(b.biayaSatuan)} + ongkos ${angka(b.biayaTambahan)})` : "";
  return `Lapisan stok masuk ${tanggalTampil(b.tanggalMasuk)}${bagi}`;
}
