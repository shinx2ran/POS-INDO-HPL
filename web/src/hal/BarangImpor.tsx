// Barang, the import of the item template (impor_barang, spec 4.5): the file is read and CHECKED on this device first (nothing is
// saved), the rows that are fine go to the database in parts, one request key per part (useNiat), one part at a time. When a part is
// refused or the connection breaks the screen stops, says what is loaded and what is left, and "Lanjutkan" sends the rest; a part
// that was sent twice is harmless (same key = replay), and so is a whole file sent twice (every rule of the action is a re-run rule),
// which is what the owner does after a reload. [Builder decision] Every part is sent in the envelope of the store in the top bar: the
// action puts each row in the store named by its column E (and checks pemilik of that store), not in the envelope's store, so a
// part holds one store's items and its answer says so. Harga modal (Satuan & Harga G) is never sent: no action takes it on this
// route; it comes with the opening stock (spec 4.5). Before "Muat" the file is also compared, price by price, with the device's copy of
// the catalogue: an OLD copy of the file would silently put old prices back, so every price that would change is listed and the owner
// ticks that the list was looked at. [rev 3.56] So is every Isi of a stored unit that would change (its own list and its own yes: a wrong Isi
// takes the wrong quantity from the stock at every later sale; a changed Satuan dasar is in that list too), and every Tukang or Langganan
// price of 0, which is only ever sent as an empty cell. A store whose catalogue the device does not hold is said to be unchecked, never "no changes".
// An optional second file, Toqoo's Laporan Stok Aktual, gives the items' names in Toqoo: they go as parts of their own after the item
// parts. It may be picked at any time (also after the items are loaded): only the name parts are then left to send.
// [rev 3.56] The opening load takes Toqoo sales out of the count by these names, so what is doubtful is listed before "Muat": an ID with two
// names (not sent), a name over 100 characters (stored cut), and per store the items with no name of their own and none of their twin, a name
// on two items, and a stored ID that is no longer in column C (it stays on its item; also in the end report). The IDs that moved to another
// item are shown as soon as their part is loaded, and stay on the page until a load is finished.
import type { Aksi, DataImporBarang, Jawaban } from "@pos/kontrak";
import { type ReactNode, useRef, useState } from "react";
import { type BacaToqoo, bacaNamaToqoo, type Bagian, bagiBagian, bagiBagianToqoo, bandingkanHarga, cekBarang, cocokkanToqoo, type CocokToqoo, type HasilBanding, type HasilCek, idToqooMenempel, type IdToqooBarang, JUDUL_BARANG, JUDUL_HARGA, JUDUL_TOQOO_ID, JUDUL_TOQOO_NAMA, type KatalogDikenal, LEMBAR_BARANG, LEMBAR_DAFTAR, LEMBAR_HARGA, muatanBagian, namaLembarTerlihat, type NamaToqooSama, namaToqooSama, pengaturanImporBarang, periksaJudul, ringkasNamaToqoo, type RingkasNamaToqoo, sel, tandaiUbahIsi } from "../data/barang-impor.ts";
import { buatDaftarHarga, namaDaftarHarga } from "../data/daftar-harga.ts";
import { unduhBerkas } from "../data/laporan.ts";
import { angka, qtyTampil, tanggalWib } from "../data/waktu.ts";
import { BATAS_BERKAS_BYTE, bacaXlsx, GalatXlsx, namaLembar } from "../data/xlsx.ts";
import { tulisXlsx } from "../data/xlsx-tulis.ts";
import { PilihBerkas } from "../komponen/PilihBerkas.tsx";
import { BannerBelumPasti, periksaNiat } from "../komponen/beli.tsx";
import { type HasilTulis, useNiat } from "../komponen/niat.ts";
import { PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

const AKSI: Aksi = "impor_barang";
/** satuan_diubah [rev 3.56]: absent in the answer of a database that is not updated yet */
type Laporan = DataImporBarang["laporan"] & { satuan_diubah?: number };
type Status = { s: "menunggu" } | { s: "kirim" } | { s: "ok"; laporan: Laporan } | { s: "tolak"; jawaban: Jawaban } | { s: "beku" };
interface Rencana {
  nama: string;
  batch: string;
  hasil: HasilCek;
  /** the item parts, then the parts of Toqoo names */
  bagian: Bagian[];
  /** null without a Toqoo file */
  cocok: CocokToqoo | null;
  /** [rev 3.56] per store kode, the items that will have no Toqoo name of their own; null without a Toqoo file */
  namaBarang: Record<string, RingkasNamaToqoo> | null;
  /** [rev 3.56] per store kode, the Toqoo names that several of its items go by; null without a Toqoo file */
  namaSama: Record<string, NamaToqooSama[]> | null;
  /** [rev 3.56] per store kode, the stored Toqoo IDs that are no longer in column C and stay on their item */
  menempel: Record<string, IdToqooBarang[]>;
  /** what the device knew of the catalogue when the file was checked */
  katalog: KatalogDikenal;
  /** the file against the catalogue as it was when the file was checked (not read again while the parts load) */
  banding: HasilBanding;
}
const nama = (i: number) => `bagian-${i + 1}`;
/** The item parts of the plan, with the name parts of this Toqoo file (none without one) after them. */
function denganToqoo(r: Rencana, toqoo: BacaToqoo | null): Rencana {
  const cocok = toqoo ? cocokkanToqoo(r.hasil.grup, toqoo) : null;
  const barang = r.bagian.filter((b) => !b.toqoo);
  const namaBarang = cocok ? ringkasNamaToqoo(r.hasil.grup, cocok, r.katalog) : null;
  const namaSama = cocok ? namaToqooSama(r.hasil.grup, cocok, r.katalog) : null;
  return { ...r, cocok, namaBarang, namaSama, bagian: cocok ? [...barang, ...bagiBagianToqoo(cocok.kirim, pengaturanImporBarang.batasByte)] : barang };
}
/** [rev 3.56] The Toqoo IDs that left another item in the parts that are loaded; the item they went to is the one of the part's row. */
interface IdPindah { id: string; dari: string; ke: string }
const idPindah = (bagian: readonly Bagian[], status: readonly Status[]): IdPindah[] =>
  status.flatMap((x, i) => (x.s !== "ok" ? [] : x.laporan.kode_toqoo_dipindah.map((p) => ({
    id: p.kode_toqoo, dari: p.dari_barang, ke: sel(bagian[i]?.barang.find((r) => r.baris === p.baris)?.a) ?? `baris ${p.baris}`,
  }))));
/** How many rows of the problem list are drawn (the rest is counted). */
const TAMPIL_MASALAH = 200;
/** How many brands of the file are listed in the preview (the rest is dots). */
const TAMPIL_MEREK = 10;
/** How many of the price changes, and of the prices of 0, are listed (the rest is counted). */
const TAMPIL_PERUBAHAN = 50;
/** How many of the IDs that Toqoo's file does not name are listed (the rest is counted). */
const TAMPIL_TANPA_NAMA = 20;
/** [rev 3.56] How many rows of the other Toqoo lists (two names, too long, items without a name, one name on two items, IDs that stay, moved IDs) are listed (the rest is counted). */
const TAMPIL_TOQOO = 50;
/** How many notes of the end report are listed, per list (the rest is counted). */
const TAMPIL_CATATAN = 20;

/** The first `batas` lines as a list, and how many more there are ("Dan 3 ID lainnya."). */
function DaftarPotong({ label, baris, batas, sebutan, warna = "" }: { label: string; baris: readonly ReactNode[]; batas: number; sebutan: string; warna?: string }) {
  return (
    <>
      <ul className={`list-disc pl-5 ${warna}`} aria-label={label}>{baris.slice(0, batas).map((x, i) => <li key={i}>{x}</li>)}</ul>
      {baris.length > batas ? <p className="text-xs">Dan {baris.length - batas} {sebutan} lainnya.</p> : null}
    </>
  );
}

/** [rev 3.56] The stored Toqoo IDs that stay on their item although column C no longer has them; `tanda` keeps the names of the lists apart. */
function IdMenempel({ daftar, namaToko, tanda = "" }: { daftar: Record<string, IdToqooBarang[]>; namaToko: Record<string, string>; tanda?: string }) {
  return (
    <>
      <p>ID Toqoo yang masih menempel pada barang (tidak ada lagi di kolom C): {Object.values(daftar).flat().length}</p>
      <p>Selama ID itu menempel, penjualan produk Toqoo itu setelah stok dihitung dikurangi dari stok awal barang ini. Kalau ID itu milik barang lain, isi ID itu di kolom C barang yang benar, lalu muat lagi: ID itu pindah ke sana.</p>
      {Object.entries(daftar).map(([kode, d]) => (
        <div key={kode}>
          {namaToko[kode] ?? kode}:
          <DaftarPotong label={`ID Toqoo yang masih menempel ${namaToko[kode] ?? kode}${tanda}`} batas={TAMPIL_TOQOO} sebutan="ID" baris={d.map((x) => `baris ${x.baris}: ${x.id} (${x.kode})`)} />
        </div>
      ))}
    </>
  );
}

export function ImporBarang({ toko, pemilik, namaToko }: { toko: string; pemilik: Record<string, string>; namaToko: Record<string, string> }) {
  const { saya, katalog } = useApp();
  const niat = useNiat(toko);
  const [rencana, setRencanaState] = useState<Rencana | null>(null);
  /** the same, for a file check that ends after the screen was drawn again */
  const rencanaRef = useRef<Rencana | null>(null);
  const toqooRef = useRef<BacaToqoo | null>(null);
  const pilihToqooKe = useRef(0);
  const [pesanToqoo, setPesanToqoo] = useState<string | null>(null);
  const [membacaToqoo, setMembacaToqoo] = useState(false);
  /** the sheets of the Toqoo file in use */
  const [lembarToqoo, setLembarToqoo] = useState<BacaToqoo["lembar"]>([]);
  /** [rev 3.56] the rows of that file whose ID is a number of 16 digits or more */
  const [idAngkaToqoo, setIdAngkaToqoo] = useState(0);
  /** [rev 3.56] the IDs that moved in the parts of earlier item files whose load did not finish */
  const [pindahLama, setPindahLama] = useState<IdPindah[]>([]);
  const [status, setStatusState] = useState<Status[]>([]);
  const statusRef = useRef<Status[]>([]);
  const [pesan, setPesan] = useState<string | null>(null);
  const [memeriksa, setMemeriksa] = useState(false);
  const [jalan, setJalan] = useState(false);
  const [mulai, setMulai] = useState(false);
  const [centang, setCentang] = useState(false);
  /** [rev 3.56] ticked: the listed Isi and Satuan dasar may change */
  const [setujuIsi, setSetujuIsi] = useState(false);
  /** [rev 3.56] ticked: the tier prices of 0 are taken as empty cells */
  const [setujuNol, setSetujuNol] = useState(false);
  /** ticked: the owner knows the price changes of the stores that could not be checked are not shown */
  const [paham, setPaham] = useState(false);
  /** the number of the latest file picked: the result of an earlier, slower check is thrown away */
  const pilihKe = useRef(0);
  const berjalan = useRef(false);
  const [mengunduh, setMengunduh] = useState(false);
  const [infoUnduh, setInfoUnduh] = useState<string | null>(null);

  /** "Unduh daftar harga (Excel)": this store's current items, units and prices as a file this import accepts unchanged. */
  const unduhHarga = async () => {
    setInfoUnduh(null);
    const tokoKode = saya?.keanggotaan.find((k) => k.toko.id === toko)?.toko.kode;
    if (!tokoKode) return setInfoUnduh("Toko tidak dikenal");
    setMengunduh(true);
    try {
      // no file from an old saved copy: prices that may be out of date would be loaded back as new ones
      try { await katalog.pastikan(toko); } catch { return setInfoUnduh("Katalog tidak bisa dimuat. Periksa koneksi, lalu coba lagi."); }
      const d = buatDaftarHarga(katalog.semuaBaris(toko), tokoKode);
      unduhBerkas(namaDaftarHarga(tokoKode, tanggalWib(new Date())), tulisXlsx(d.lembar));
      setInfoUnduh(`${angka(d.satuan)} satuan dari ${angka(d.barang)} barang ditulis.${d.tanpaHarga ? ` ${angka(d.tanpaHarga)} satuan tanpa harga Standar tidak ikut.` : ""}${d.contoh ? ` ${angka(d.contoh)} barang berkode CONTOH tidak akan terbaca saat impor.` : ""}`);
    } catch {
      setInfoUnduh("Berkas tidak bisa dibuat");
    } finally {
      setMengunduh(false);
    }
  };

  const setRencana = (r: Rencana | null) => {
    rencanaRef.current = r;
    setRencanaState(r);
  };
  const atur = (i: number, s: Status) => {
    statusRef.current = statusRef.current.map((x, k) => (k === i ? s : x));
    setStatusState(statusRef.current);
  };
  const lepaskan = () => {
    // a new file is a new load: its parts get new keys
    for (let i = 0; i < statusRef.current.length; i++) niat.selesai(nama(i));
    statusRef.current = [];
    setStatusState([]);
    setMulai(false);
  };

  const pilih = async (f: File | undefined) => {
    const nomor = ++pilihKe.current;
    const terbaru = () => nomor === pilihKe.current;
    setPesan(null);
    // [rev 3.56] the moved IDs of a load that did not finish stay on the page: the database reports a move only once
    const [lama, statusLama] = [rencanaRef.current, statusRef.current];
    const tuntas = lama !== null && statusLama.length > 0 && statusLama.every((x) => x.s === "ok");
    setPindahLama((x) => (tuntas ? [] : [...x, ...idPindah(lama?.bagian ?? [], statusLama)]));
    setRencana(null);
    setCentang(false);
    setSetujuIsi(false);
    setSetujuNol(false);
    setPaham(false);
    lepaskan();
    if (!f) return setMemeriksa(false);
    if (f.size > BATAS_BERKAS_BYTE) { setMemeriksa(false); return setPesan("Berkas lebih dari 10 MB: pakai templat barang yang asli"); }
    setMemeriksa(true);
    try {
      const lembar = await bacaXlsx(await f.arrayBuffer(), [LEMBAR_BARANG, LEMBAR_HARGA], [LEMBAR_DAFTAR]);
      if (!terbaru()) return;
      const barang = lembar.get(LEMBAR_BARANG)!;
      const harga = lembar.get(LEMBAR_HARGA)!;
      const salah = periksaJudul(barang, JUDUL_BARANG, LEMBAR_BARANG) ?? periksaJudul(harga, JUDUL_HARGA, LEMBAR_HARGA);
      if (salah) return setPesan(salah);
      // what the device knows of the catalogue of each store the user owns: its copy is loaded or brought up to date just now; a store
      // whose copy could not be loaded or refreshed is unknown (null), never compared against a copy that may be old
      const anggota = (saya?.keanggotaan ?? []).filter((k) => k.toko.aktif && k.peran === "pemilik");
      const dikenal: Record<string, KatalogDikenal[string]> = {};
      await Promise.all(anggota.map(async (k) => {
        try {
          await katalog.pastikan(k.toko.id);
          dikenal[k.toko.kode] = katalog.adaSalinan(k.toko.id) ? katalog.semuaBaris(k.toko.id) : null;
        } catch {
          dikenal[k.toko.kode] = null;
        }
      }));
      if (!terbaru()) return;
      const hasil = cekBarang(barang, harga, pemilik, lembar.get(LEMBAR_DAFTAR) ?? null, dikenal);
      const banding = bandingkanHarga(hasil.grup, dikenal);
      const bagian = bagiBagian(tandaiUbahIsi(hasil.grup, banding.perubahanIsi), pengaturanImporBarang.batasByte);
      const r = denganToqoo({ nama: f.name, batch: `${f.name.slice(0, 60)} ${tanggalWib(new Date())}`, hasil, bagian, cocok: null, namaBarang: null, namaSama: null, menempel: idToqooMenempel(hasil.grup, dikenal), katalog: dikenal, banding }, toqooRef.current);
      const awal = r.bagian.map((): Status => ({ s: "menunggu" }));
      statusRef.current = awal;
      setStatusState(awal);
      setRencana(r);
    } catch (e) {
      if (terbaru()) setPesan(e instanceof GalatXlsx ? e.message : "Berkas tidak bisa dibaca");
    } finally {
      if (terbaru()) setMemeriksa(false);
    }
  };

  /** The Toqoo file: read its ID and name pairs; the item parts and what was loaded of them stay, the name parts are made anew. */
  const pilihToqoo = async (f: File | undefined) => {
    const nomor = ++pilihToqooKe.current;
    const terbaru = () => nomor === pilihToqooKe.current;
    const pakai = (toqoo: BacaToqoo | null) => {
      toqooRef.current = toqoo;
      setLembarToqoo(toqoo?.lembar ?? []);
      setIdAngkaToqoo(toqoo?.idAngka ?? 0);
      const lama = rencanaRef.current;
      if (!lama) return;
      const r = denganToqoo(lama, toqoo);
      const nBarang = r.bagian.filter((b) => !b.toqoo).length;
      // other names are another load: new keys
      for (let i = nBarang; i < statusRef.current.length; i++) niat.selesai(nama(i));
      statusRef.current = r.bagian.map((b, i): Status => (b.toqoo ? { s: "menunggu" } : statusRef.current[i]!));
      setStatusState(statusRef.current);
      setRencana(r);
    };
    setPesanToqoo(null);
    pakai(null);
    if (!f) return setMembacaToqoo(false);
    if (f.size > BATAS_BERKAS_BYTE) { setMembacaToqoo(false); return setPesanToqoo("Berkas Toqoo lebih dari 10 MB: tidak dipakai"); }
    setMembacaToqoo(true);
    try {
      const isi = await f.arrayBuffer();
      const terlihat = await namaLembarTerlihat(isi);
      const adaSembunyi = (await namaLembar(isi)).length > terlihat.length;
      const lembar = await bacaXlsx(isi, terlihat);
      const toqoo = bacaNamaToqoo([...lembar.values()], [...lembar.keys()]);
      if (!terbaru()) return;
      if (!toqoo) return setPesanToqoo(`Berkas Toqoo tidak dipakai: tidak ada kolom "${JUDUL_TOQOO_ID}" dan "${JUDUL_TOQOO_NAMA}"${adaSembunyi ? " di lembar yang terlihat (lembar tersembunyi tidak dibaca)" : ""}. Pakai ekspor Laporan Stok Aktual dari Toqoo.`);
      pakai(toqoo);
    } catch (e) {
      if (terbaru()) setPesanToqoo(`Berkas Toqoo tidak dipakai: ${e instanceof GalatXlsx ? e.message : "Berkas tidak bisa dibaca"}`);
    } finally {
      if (terbaru()) setMembacaToqoo(false);
    }
  };

  /** The store ids whose device copy of the catalogue is brought up to date after a load (the envelope's own is refreshed by the send). */
  const segarkanKatalog = (bagian: Bagian[], status: Status[]) => {
    const kode = new Set(bagian.filter((_, i) => status[i]?.s === "ok").map((b) => b.toko));
    for (const k of saya?.keanggotaan ?? []) if (kode.has(k.toko.kode) && k.toko.id !== toko) void katalog.segarkan(k.toko.id).catch(() => undefined);
  };

  /** Send the parts that are not loaded yet, in order, and stop at the first one that is refused or whose outcome is unknown. */
  const muat = async () => {
    if (!rencana || berjalan.current) return;
    berjalan.current = true;
    setJalan(true);
    setMulai(true);
    setPesan(null);
    try {
      for (let i = 0; i < rencana.bagian.length; i++) {
        if (statusRef.current[i]!.s === "ok") continue;
        const b = rencana.bagian[i]!;
        atur(i, { s: "kirim" });
        const n = nama(i);
        const tampil = { label: `Bagian ${i + 1} dari ${rencana.bagian.length}: ${b.toqoo ? `${b.toqoo.length} nama Toqoo` : `${b.jumlah.barang} barang`} ${namaToko[b.toko] ?? b.toko}` };
        const h: HasilTulis<DataImporBarang> = niat.tidakPasti(n)
          ? await niat.ulang<DataImporBarang>(n, AKSI)
          : await niat.tulis<DataImporBarang>(n, AKSI, muatanBagian(b, rencana.batch, i + 1), tampil);
        if (h.jenis === "ok") {
          niat.selesai(n);
          atur(i, { s: "ok", laporan: h.jawaban.data!.laporan });
        } else if (h.jenis === "tolak") {
          atur(i, { s: "tolak", jawaban: h.jawaban });
          return;
        } else if (h.jenis === "periksa" || h.jenis === "masuk_ulang") {
          atur(i, { s: "beku" });
          if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
          return;
        } else {
          // sibuk / tertunda: this screen was left or another send holds the key: nothing was sent from here
          atur(i, { s: "menunggu" });
          return;
        }
      }
    } finally {
      berjalan.current = false;
      setJalan(false);
      if (rencana) segarkanKatalog(rencana.bagian, statusRef.current);
    }
  };

  /** After an unknown outcome: what the database stored under the part's key (only an ok answer counts as arrived). */
  const periksa = async (i: number) => {
    setPesan(null);
    const j = await periksaNiat(niat, nama(i));
    if (j === null) return;
    if (typeof j === "string") return setPesan(j);
    niat.selesai(nama(i));
    atur(i, { s: "ok", laporan: (j.data as DataImporBarang).laporan });
  };

  const bagian = rencana?.bagian ?? [];
  const ok = status.filter((x): x is Extract<Status, { s: "ok" }> => x.s === "ok");
  const sisa = bagian.length - ok.length;
  const kirim = status.findIndex((x) => x.s === "kirim");
  const beku = status.findIndex((x) => x.s === "beku");
  const ditolak = status.findIndex((x) => x.s === "tolak");
  const tolak = ditolak >= 0 ? (status[ditolak] as Extract<Status, { s: "tolak" }>).jawaban : null;
  const galat = tolak?.kode === "IMPOR_ADA_GALAT" ? ((tolak.rincian?.baris ?? []) as { lembar: string; baris: number; kolom: string; kode: string; pesan: string }[]) : [];
  const jumlah = (f: (l: Laporan) => number) => ok.reduce((a, x) => a + f(x.laporan), 0);
  const nIsiDiubah = jumlah((l) => l.satuan_diubah ?? 0);
  const selesai = rencana !== null && bagian.length > 0 && sisa === 0;
  const h = rencana?.hasil;
  const cocok = rencana?.cocok;
  const banding = rencana?.banding;
  const nUbah = banding?.perubahan.length ?? 0;
  const nIsi = banding?.perubahanIsi.length ?? 0;
  const nDasar = banding?.perubahanDasar.length ?? 0;
  const nNol = h?.hargaNol.length ?? 0;
  /** the stores of the file whose price changes could not be checked on this device */
  const takDiperiksa = Object.entries(banding?.perToko ?? {}).filter(([, t]) => !t.tersedia).map(([kode]) => namaToko[kode] ?? kode);
  const belumCocok = ok.flatMap((x) => x.laporan.supplier_belum_cocok);
  const semuaCatatan = ok.flatMap((x) => x.laporan.peringatan);
  // [rev 3.56] the Toqoo notes have a list of their own: the usual notes on units came first and used up its places
  const daftarCatatan = [
    { label: "Catatan nama Toqoo", isi: semuaCatatan.filter((c) => c.lembar === "Toqoo") },
    { label: "Catatan impor", isi: semuaCatatan.filter((c) => c.lembar !== "Toqoo") },
  ].filter((d) => d.isi.length > 0);
  const dipindah = [...pindahLama, ...idPindah(bagian, status)];
  const daftarPindah = dipindah.length ? (
    <div>
      ID Toqoo yang pindah ke barang lain: {dipindah.length}
      <DaftarPotong label="ID Toqoo yang pindah" batas={TAMPIL_TOQOO} sebutan="ID" baris={dipindah.map((x) => `${x.id}: dari ${x.dari} ke ${x.ke}`)} />
    </div>
  ) : null;
  const adaMenempel = Object.keys(rencana?.menempel ?? {}).length > 0;

  return (
    <section aria-label="Impor barang" className="mt-6 flex flex-col gap-2 rounded bg-white p-4">
      <h2 className="font-semibold">Impor dari templat (lembar “Barang” dan “Satuan &amp; Harga”)</h2>
      <p className="text-xs text-slate-500">
        Pilih templat barang versi 7 yang sudah diisi (versi 5 dan 6 juga bisa, tanpa kolom Merek atau Kembaran). Berkas diperiksa dulu di sini dan belum ada yang disimpan. Baris yang bermasalah dilewati, sisanya dimuat
        per bagian. Berkas yang sama aman dikirim ulang. Berkas lama akan mengembalikan harga lama. Isi satuan hanya berubah kalau Anda setujui. Harga modal dimuat bersama stok awal, bukan di sini.
      </p>
      <div className="flex flex-col gap-1 rounded border border-slate-200 p-2" aria-label="Daftar harga">
        <div className="flex flex-wrap items-center gap-2">
          <Tombol varian="kedua" disabled={mengunduh || jalan} onClick={() => void unduhHarga()}>Unduh daftar harga (Excel)</Tombol>
          <span className="text-xs text-slate-500">Ubah harga di berkas ini, lalu muat lewat Impor barang. Harga dan isi satuan yang berubah ditunjukkan dulu sebelum disimpan.</span>
        </div>
        {infoUnduh ? <p className="text-xs text-slate-600" role="status">{infoUnduh}</p> : null}
      </div>
      <PilihBerkas label="Berkas templat barang" accept=".xlsx" disabled={jalan || memeriksa || beku >= 0} onPilih={(b) => void pilih(b)} />
      {memeriksa ? <p className="text-sm text-slate-500">Memeriksa berkas…</p> : null}
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      <p className="text-xs text-slate-500">
        Nama lama di Toqoo (boleh dikosongkan): pilih juga ekspor Laporan Stok Aktual dari Toqoo (.xlsx). Stok awal memakai nama ini untuk mengurangi penjualan Toqoo pada hari hitung.
      </p>
      <PilihBerkas label="Berkas Laporan Stok Aktual Toqoo" accept=".xlsx" disabled={jalan || beku >= 0} onPilih={(b) => void pilihToqoo(b)} />
      {membacaToqoo ? <p className="text-sm text-slate-500">Membaca berkas Toqoo…</p> : null}
      {pesanToqoo ? <PesanInfo warna="kuning">{pesanToqoo}</PesanInfo> : null}
      {lembarToqoo.length ? (
        <p className="text-sm text-slate-600" data-testid="lembar-toqoo">Berkas Toqoo dibaca: lembar {lembarToqoo.map((x) => `“${x.nama}” (${x.baris} baris)`).join(", ")}.</p>
      ) : null}
      {idAngkaToqoo > 0 ? (
        <PesanInfo warna="kuning">{idAngkaToqoo} baris berkas Toqoo tidak dipakai: ID-nya tersimpan sebagai angka 16 digit atau lebih, jadi digit terakhirnya tidak bisa dipercaya. Pakai ekspor Toqoo yang ID-nya tersimpan sebagai teks.</PesanInfo>
      ) : null}

      {h ? (
        <div aria-label="Hasil pemeriksaan" role="group" className="flex flex-col gap-2">
          <p className="text-sm">
            {h.dibaca.barang} baris barang dan {h.dibaca.satuan} baris satuan &amp; harga dibaca di “{rencana!.nama}”. Belum ada yang disimpan.
          </p>
          {h.contoh.barang + h.contoh.satuan > 0 ? (
            <p className="text-sm text-slate-600">Baris contoh (CONTOH) dilewati: {h.contoh.barang} di Barang, {h.contoh.satuan} di Satuan &amp; Harga.</p>
          ) : null}
          <table className="w-full max-w-xl text-sm" aria-label="Akan dimuat">
            <thead><tr className="border-b text-left"><th className="p-1">Toko</th><th className="text-right">Barang</th><th className="text-right">Satuan jual</th><th className="text-right">Harga</th></tr></thead>
            <tbody>
              {Object.entries(h.perToko).map(([kode, t]) => (
                <tr key={kode} className="border-b"><td className="p-1">{namaToko[kode] ?? kode}</td><td className="text-right">{t.barang}</td><td className="text-right">{t.satuan}</td><td className="text-right">{t.harga}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="text-sm font-semibold" data-testid="ringkas-cek">
            Akan dimuat: {h.grup.length} barang dalam {bagian.length} bagian. Dilewati: {h.dilewati.barang} baris barang, {h.dilewati.satuan} baris satuan &amp; harga.
          </p>
          {h.grup.length > 0 ? (
            <p className="text-sm" data-testid="ringkas-merek">
              {h.merek.kolom
                ? (h.merek.jumlah > 0
                  ? `Merek di berkas: ${h.merek.jumlah} barang bermerek (${h.merek.daftar.slice(0, TAMPIL_MEREK).map((x) => `${x.nama} ×${x.jumlah}`).join(", ")}${h.merek.daftar.length > TAMPIL_MEREK ? ", …" : ""}). Sel Merek yang kosong tidak mengubah merek yang sudah tersimpan.`
                  : "Kolom Merek ada, tetapi tidak ada barang yang bermerek di berkas ini: merek yang sudah tersimpan tidak berubah.")
                : "Berkas ini tidak punya kolom Merek (templat versi 5): merek barang tidak diubah."}
            </p>
          ) : null}
          {h.grup.length > 0 && h.kembaran.jumlah > 0 ? (
            <p className="text-sm" data-testid="ringkas-kembaran">Stok lama (kembaran): {h.kembaran.jumlah} barang</p>
          ) : null}
          {h.grup.length > 0 ? (
            <div className="text-sm" data-testid="ringkas-toqoo">
              {cocok ? (
                <>
                  <p>Nama Toqoo: {cocok.kirim.length} dari {cocok.kirim.length + cocok.tanpa.length + cocok.ganda.length} ID Toqoo di berkas barang mendapat nama.</p>
                  {cocok.ganda.length > 0 ? (
                    <>
                      <p className="text-amber-900">{cocok.ganda.length} ID Toqoo punya lebih dari satu nama di berkas Toqoo. Namanya tidak dikirim (nama yang sudah tersimpan tidak berubah); barangnya tetap dimuat:</p>
                      <DaftarPotong label="ID Toqoo dengan lebih dari satu nama" warna="text-amber-900" batas={TAMPIL_TOQOO} sebutan="ID"
                        baris={cocok.ganda.map((x) => `baris ${x.baris}: ${x.id} (${x.kode}): ${x.nama.map((n) => `“${n}”`).join(" dan ")}`)} />
                    </>
                  ) : null}
                  {cocok.panjang.length > 0 ? (
                    <>
                      <p className="text-amber-900">{cocok.panjang.length} nama Toqoo lebih dari 100 karakter. Nama ini disimpan terpotong 100 karakter dan mungkin tidak cocok dengan laporan penjualan Toqoo:</p>
                      <DaftarPotong label="Nama Toqoo terlalu panjang" warna="text-amber-900" batas={TAMPIL_TOQOO} sebutan="nama"
                        baris={cocok.panjang.map((x) => `baris ${x.baris}: ${x.id} (${x.kode})`)} />
                    </>
                  ) : null}
                  {cocok.tanpa.length > 0 ? (
                    <>
                      <p className="text-amber-900">{cocok.tanpa.length} ID Toqoo tidak ada di berkas Toqoo (atau tanpa nama); barangnya tetap dimuat:</p>
                      <DaftarPotong label="ID Toqoo tanpa nama" warna="text-amber-900" batas={TAMPIL_TANPA_NAMA} sebutan="ID"
                        baris={cocok.tanpa.map((x) => `baris ${x.baris}: ${x.id} (${x.kode})`)} />
                    </>
                  ) : null}
                </>
              ) : <p className="text-slate-600">Tidak ada berkas Toqoo yang dipakai: nama Toqoo tidak diubah.</p>}
            </div>
          ) : null}
          {Object.values(rencana?.namaBarang ?? {}).some((r) => r.kembaran + r.tanpa.length > 0) ? (
            <div className="text-sm" data-testid="ringkas-tanpa-toqoo">
              {Object.entries(rencana!.namaBarang!).map(([kode, r]) => (
                <div key={kode}>
                  {r.kembaran > 0 ? <p>{namaToko[kode] ?? kode}: {r.kembaran} barang memakai nama Toqoo kembarannya.</p> : null}
                  {r.tanpa.length > 0 ? (
                    <>
                      <p className="text-amber-900">
                        {namaToko[kode] ?? kode}: {r.tanpa.length} barang tidak punya nama Toqoo (juga tidak dari kembarannya). Penjualan Toqoo setelah stok dihitung tidak bisa dikurangi otomatis untuk barang ini:
                      </p>
                      <DaftarPotong label={`Barang tanpa nama Toqoo ${namaToko[kode] ?? kode}`} warna="text-amber-900" batas={TAMPIL_TOQOO} sebutan="barang"
                        baris={r.tanpa.map((x) => `baris ${x.baris}: ${x.kode}`)} />
                      {!r.pasti ? <p className="text-xs">Nama Toqoo yang sudah tersimpan di {rencana!.katalog[kode] ? "toko kembarannya" : "toko ini"} tidak bisa diperiksa di perangkat ini.</p> : null}
                    </>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
          {Object.keys(rencana?.namaSama ?? {}).length > 0 ? (
            <div className="text-sm text-amber-900" data-testid="ringkas-nama-sama">
              {Object.entries(rencana!.namaSama!).map(([kode, d]) => (
                <div key={kode}>
                  <p>{namaToko[kode] ?? kode}: {d.length} nama Toqoo dipakai lebih dari satu barang. Penjualan Toqoo dengan nama ini setelah stok dihitung tidak bisa dikurangi otomatis:</p>
                  <DaftarPotong label={`Nama Toqoo yang sama ${namaToko[kode] ?? kode}`} batas={TAMPIL_TOQOO} sebutan="nama"
                    baris={d.map((x) => `“${x.nama}”: ${x.barang.map((b) => `${b.kode} (${b.baris === null ? "tidak di berkas ini" : `baris ${b.baris}`})`).join(" dan ")}`)} />
                </div>
              ))}
            </div>
          ) : null}
          {adaMenempel ? <div className="text-sm text-amber-900" data-testid="ringkas-menempel"><IdMenempel daftar={rencana!.menempel} namaToko={namaToko} /></div> : null}
          {banding && h.grup.length > 0 ? (
            <div className="flex flex-col gap-2">
              <table className="w-full max-w-2xl text-sm" aria-label="Dibanding katalog">
                <thead>
                  <tr className="border-b text-left">
                    <th className="p-1">Toko</th><th className="text-right">Barang baru</th><th className="text-right">Satuan baru</th><th className="text-right">Harga baru</th>
                    <th className="text-right">Harga berubah</th><th className="text-right">Harga sama</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(banding.perToko).map(([kode, t]) => (
                    <tr key={kode} className="border-b">
                      <td className="p-1">{namaToko[kode] ?? kode}</td>
                      {t.tersedia ? (
                        <><td className="text-right">{t.barangBaru}</td><td className="text-right">{t.satuanBaru}</td><td className="text-right">{t.hargaBaru}</td><td className="text-right">{t.hargaBerubah}</td><td className="text-right">{t.hargaSama}</td></>
                      ) : (
                        <td colSpan={5} className="text-amber-900">Perubahan harga untuk {namaToko[kode] ?? kode} tidak bisa diperiksa di perangkat ini</td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
              {takDiperiksa.length > 0 ? <p className="text-xs">Satuan dasar yang berubah, dan ID serta nama Toqoo yang sudah tersimpan, di {takDiperiksa.join(", ")} juga tidak bisa diperiksa.</p> : null}
              {takDiperiksa.length > 0 ? (
                <label className="flex items-center gap-2 text-sm font-semibold">
                  <input type="checkbox" checked={paham} onChange={(e) => setPaham(e.target.checked)} />
                  Saya paham perubahan harga untuk {takDiperiksa.join(", ")} tidak diperiksa
                </label>
              ) : null}
              {nIsi + nDasar > 0 ? (
                <div className="rounded border border-amber-300 bg-amber-50 p-2">
                  {nDasar > 0 ? (
                    <>
                      <p className="mb-1 text-sm font-semibold">Satuan dasar berubah: {nDasar}</p>
                      <p className="mb-1 text-xs">Arti semua satuan barang itu ikut berubah: isinya dan stoknya dihitung dalam satuan dasar yang baru.</p>
                    </>
                  ) : null}
                  {nIsi > 0 ? (
                    <>
                      <p className="mb-1 text-sm font-semibold">Isi satuan berubah: {nIsi}</p>
                      <p className="mb-1 text-xs">Penjualan berikutnya mengurangi stok memakai isi yang baru.</p>
                    </>
                  ) : null}
                  <table className="w-full text-sm" aria-label="Perubahan isi satuan">
                    <thead><tr className="border-b text-left"><th className="p-1">Toko</th><th>Kode</th><th>Nama</th><th>Satuan</th><th>Lama → baru</th></tr></thead>
                    <tbody>
                      {banding.perubahanDasar.map((x) => (
                        <tr key={`dasar/${x.kode}`} className="border-b align-top">
                          <td className="p-1">{namaToko[x.toko] ?? x.toko}</td><td className="font-mono text-xs">{x.kode}</td><td>{x.nama}</td><td>Satuan dasar</td>
                          <td>{x.lama} → {x.baru}</td>
                        </tr>
                      ))}
                      {banding.perubahanIsi.map((x) => (
                        <tr key={x.baris} className="border-b align-top">
                          <td className="p-1">{namaToko[x.toko] ?? x.toko}</td><td className="font-mono text-xs">{x.kode}</td><td>{x.nama}</td><td>{x.satuan}</td>
                          <td>{qtyTampil(String(x.lama))} → {qtyTampil(String(x.baru))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <label className="mt-2 flex items-center gap-2 text-sm font-semibold">
                    <input type="checkbox" checked={setujuIsi} disabled={jalan} onChange={(e) => setSetujuIsi(e.target.checked)} />
                    Ya, ubah isi satuan ini
                  </label>
                </div>
              ) : null}
              {nNol > 0 ? (
                <div className="rounded border border-amber-300 bg-amber-50 p-2">
                  <p className="mb-1 text-sm font-semibold">Harga 0 di {nNol} sel</p>
                  <table className="w-full text-sm" aria-label="Harga 0">
                    <thead><tr className="border-b text-left"><th className="p-1">Baris</th><th>Toko</th><th>Kode</th><th>Satuan</th><th>Tingkat</th></tr></thead>
                    <tbody>
                      {h.hargaNol.slice(0, TAMPIL_PERUBAHAN).map((x) => (
                        <tr key={`${x.baris}/${x.tingkat}`} className="border-b align-top">
                          <td className="p-1">{x.baris}</td><td>{namaToko[x.toko] ?? x.toko}</td><td className="font-mono text-xs">{x.kode}</td><td>{x.satuan}</td><td>{x.tingkat}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {nNol > TAMPIL_PERUBAHAN ? <p className="text-xs">{TAMPIL_PERUBAHAN} sel pertama ditampilkan, dan {nNol - TAMPIL_PERUBAHAN} lainnya.</p> : null}
                  <p className="text-xs">Sel kosong tidak mengubah harga yang sudah tersimpan. Untuk mencabut harga, pakai Ubah harga.</p>
                  <label className="mt-2 flex items-center gap-2 text-sm font-semibold">
                    <input type="checkbox" checked={setujuNol} disabled={jalan} onChange={(e) => setSetujuNol(e.target.checked)} />
                    Anggap kosong (pakai harga Standar)
                  </label>
                </div>
              ) : null}
              {nUbah > 0 ? (
                <div className="rounded border border-amber-300 bg-amber-50 p-2">
                  <p className="mb-1 text-sm font-semibold">Harga yang akan berubah ({nUbah})</p>
                  <table className="w-full text-sm" aria-label="Perubahan harga">
                    <thead><tr className="border-b text-left"><th className="p-1">Toko</th><th>Kode</th><th>Nama</th><th>Satuan</th><th>Tingkat</th><th>Harga lama → baru</th></tr></thead>
                    <tbody>
                      {banding.perubahan.slice(0, TAMPIL_PERUBAHAN).map((x, i) => (
                        <tr key={i} className="border-b align-top">
                          <td className="p-1">{namaToko[x.toko] ?? x.toko}</td><td className="font-mono text-xs">{x.kode}</td><td>{x.nama}</td><td>{x.satuan}</td><td>{x.tingkat}</td>
                          <td>{x.lama === null ? "kosong" : angka(x.lama)} → {angka(x.baru)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {nUbah > TAMPIL_PERUBAHAN ? <p className="text-xs">{TAMPIL_PERUBAHAN} perubahan pertama ditampilkan, dan {nUbah - TAMPIL_PERUBAHAN} lainnya.</p> : null}
                  <label className="mt-2 flex items-center gap-2 text-sm font-semibold">
                    <input type="checkbox" checked={centang} onChange={(e) => setCentang(e.target.checked)} />
                    Saya sudah memeriksa {nUbah} perubahan harga
                  </label>
                </div>
              ) : null}
            </div>
          ) : null}
          {h.peringatan.length ? <ul aria-label="Catatan pemeriksaan" className="list-disc rounded border border-amber-300 bg-amber-50 py-2 pl-6 pr-2 text-sm text-amber-900">{h.peringatan.map((p, i) => <li key={i}>{p}</li>)}</ul> : null}
          {h.masalah.length ? (
            <div>
              <p className="mb-1 text-sm font-semibold">Baris yang dilewati ({h.masalah.length} masalah)</p>
              <table className="w-full text-sm" aria-label="Baris dilewati">
                <thead><tr className="border-b text-left"><th className="p-1">Lembar</th><th>Baris</th><th>Kolom</th><th>Alasan</th></tr></thead>
                <tbody>
                  {h.masalah.slice(0, TAMPIL_MASALAH).map((m, i) => (
                    <tr key={i} className="border-b align-top"><td className="p-1">{m.lembar}</td><td>{m.baris}</td><td>{m.kolom}</td><td>{m.alasan}</td></tr>
                  ))}
                </tbody>
              </table>
              {h.masalah.length > TAMPIL_MASALAH ? <p className="text-xs text-slate-500">Dan {h.masalah.length - TAMPIL_MASALAH} masalah lain. Perbaiki yang di atas dulu, lalu pilih berkas lagi.</p> : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {daftarPindah && !selesai ? <PesanInfo warna="kuning">{daftarPindah}</PesanInfo> : null}
      {bagian.length > 0 ? (
        <div className="flex flex-col gap-2">
          <table className="w-full text-sm" aria-label="Bagian impor">
            <thead><tr className="border-b text-left"><th className="p-1">Bagian</th><th>Toko</th><th className="text-right">Barang</th><th className="text-right">Satuan</th><th className="pl-3">Status</th></tr></thead>
            <tbody>
              {bagian.map((b, i) => {
                const s = status[i] ?? { s: "menunggu" as const };
                return (
                  <tr key={i} className="border-b align-top">
                    <td className="p-1">{i + 1} dari {bagian.length}</td><td>{namaToko[b.toko] ?? b.toko}{b.toqoo ? ` · ${b.toqoo.length} nama Toqoo` : ""}</td>
                    <td className="text-right">{b.jumlah.barang}</td><td className="text-right">{b.satuan_harga.length}</td>
                    <td className="pl-3">
                      {s.s === "ok" && b.toqoo ? "Dimuat: nama Toqoo terkirim"
                        : s.s === "ok" ? `Dimuat: ${s.laporan.barang_baru} barang baru, ${s.laporan.barang_diubah} diubah, ${s.laporan.satuan_baru} satuan baru, ${s.laporan.harga_baru} harga baru${s.laporan.satuan_diubah ? `, ${s.laporan.satuan_diubah} isi satuan diubah` : ""}`
                        : s.s === "kirim" ? "Mengirim…"
                          : s.s === "tolak" ? "Ditolak, tidak ada yang disimpan di bagian ini"
                            : s.s === "beku" ? "Belum pasti: koneksi putus atau jawaban tidak sampai"
                              : "Belum dikirim"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {mulai ? <p role="status" className="text-sm font-semibold">Dimuat {ok.length} dari {bagian.length} bagian{kirim >= 0 ? `, mengirim bagian ${kirim + 1}…` : ""}</p> : null}
          {mulai && kirim < 0 && !selesai ? (
            <PesanInfo warna="kuning">
              {ok.length} dari {bagian.length} bagian sudah dimuat, {sisa} belum. Yang sudah dimuat tidak akan dimuat dua kali. Tekan Lanjutkan untuk meneruskan.
            </PesanInfo>
          ) : null}
          {beku >= 0 ? (
            <BannerBelumPasti label={(niat.tampilnya(nama(beku)) as { label: string } | undefined)?.label} sebutan="bagian impor ini" sibuk={niat.sibuk}
              onUlang={() => void muat()} onPeriksa={() => void periksa(beku)} />
          ) : null}
          <PesanTolak jawaban={tolak} />
          {galat.length ? (
            <div>
              <p className="mb-1 text-sm">Perbaiki baris ini di berkas, lalu pilih berkas lagi (bagian yang sudah dimuat tidak akan dimuat dua kali).</p>
              <table className="text-sm" aria-label="Baris salah">
                <thead><tr className="text-left"><th className="pr-3">Lembar</th><th className="pr-3">Baris</th><th className="pr-3">Kolom</th><th>Masalah</th></tr></thead>
                <tbody>{galat.slice(0, TAMPIL_MASALAH).map((g, i) => <tr key={i}><td className="pr-3">{g.lembar}</td><td className="pr-3">{g.baris}</td><td className="pr-3">{g.kolom}</td><td>{g.pesan} <span className="font-mono text-xs">({g.kode})</span></td></tr>)}</tbody>
              </table>
            </div>
          ) : null}
          {selesai ? (
            <PesanInfo warna="hijau">
              <div>
                Selesai: {bagian.length} bagian dimuat. Barang baru {jumlah((l) => l.barang_baru)}, diubah {jumlah((l) => l.barang_diubah)}, satuan baru {jumlah((l) => l.satuan_baru)}, harga baru {jumlah((l) => l.harga_baru)}{nIsiDiubah > 0 ? `, isi satuan diubah ${nIsiDiubah}` : ""}.
              </div>
              {belumCocok.length ? <div>Supplier utama yang belum cocok dengan daftar supplier ({belumCocok.length} barang): nama disimpan, dan ditautkan saat supplier itu dimuat.</div> : null}
              {daftarPindah}
              {adaMenempel ? <IdMenempel daftar={rencana!.menempel} namaToko={namaToko} tanda=" (laporan)" /> : null}
              {daftarCatatan.map((d) => (
                <div key={d.label}>
                  {d.label}: {d.isi.length}
                  <DaftarPotong label={d.label} batas={TAMPIL_CATATAN} sebutan="catatan" baris={d.isi.map((c) => `${c.lembar ? `${c.lembar} ` : ""}baris ${c.baris}: ${c.pesan}`)} />
                </div>
              ))}
            </PesanInfo>
          ) : null}
          <div className="flex gap-2">
            <Tombol disabled={jalan || selesai || membacaToqoo || niat.sibuk || (nUbah > 0 && !centang) || (nIsi + nDasar > 0 && !setujuIsi) || (nNol > 0 && !setujuNol) || (takDiperiksa.length > 0 && !paham)} onClick={() => void muat()}>{mulai ? "Lanjutkan" : "Muat"}</Tombol>
          </div>
        </div>
      ) : h ? <PesanInfo warna="kuning">Tidak ada baris yang bisa dimuat dari berkas ini.</PesanInfo> : null}
    </section>
  );
}
