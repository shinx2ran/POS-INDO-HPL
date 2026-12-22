// Pelanggan, the import of the customer template (impor_pelanggan, spec 4.5): the sheet "Pelanggan" is read and CHECKED on this device first
// (nothing is saved), the rows that are fine go to the database in parts, one request key per part (useNiat), one part at a time. When a
// part is refused or the connection breaks the screen stops, says what is loaded and what is left, and "Lanjutkan" sends the rest; a part
// that was sent twice is harmless (same key = replay), and so is a whole file sent twice (every rule of the action is a re-run rule: an
// empty cell keeps the stored value, a code is the key). Only the owner opens it. [Builder decision] Customers belong to no store: every
// part is sent in the envelope of the store in the top bar, and the terms of a row go to the store its columns name (J-M the CV, N-Q Toko
// kedua), not to the store in the top bar. Column T of the sheet is never sent (data/pelanggan-impor.ts). The report of the parts is shown
// in full: the customers whose faktur pajak or komisi was taken back for want of an identity number (`diturunkan`), and every note.
import type { Aksi, DataImporPelanggan, Jawaban } from "@pos/kontrak";
import { Fragment, useRef, useState } from "react";
import { Link } from "react-router";
import { type Bagian, bagiBagian, cekPelanggan, type HasilCekPelanggan, LEMBAR_PELANGGAN, muatanBagian, pengaturanImporPelanggan, periksaJudulPelanggan, potong } from "../data/pelanggan-impor.ts";
import { tanggalWib } from "../data/waktu.ts";
import { BATAS_BERKAS_BYTE, bacaXlsx, GalatXlsx } from "../data/xlsx.ts";
import { PilihBerkas } from "../komponen/PilihBerkas.tsx";
import { BannerBelumPasti, periksaNiat } from "../komponen/beli.tsx";
import { type HasilTulis, useNiat } from "../komponen/niat.ts";
import { Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

const AKSI: Aksi = "impor_pelanggan";
type Laporan = DataImporPelanggan["laporan"];
type Status = { s: "menunggu" } | { s: "kirim" } | { s: "ok"; laporan: Laporan } | { s: "tolak"; jawaban: Jawaban } | { s: "beku" };
interface Rencana {
  nama: string;
  batch: string;
  hasil: HasilCekPelanggan;
  bagian: Bagian[];
}
const nama = (i: number) => `bagian-${i + 1}`;
/** How many rows of the problem list are drawn (the rest is counted). */
const TAMPIL_MASALAH = 200;
/** How many of the rows that will be loaded are listed in the preview (the rest is counted). */
const TAMPIL_PRATINJAU = 100;

/** The columns the downgrade list names, and the values of the database's spelling in the owner's words. */
const KOLOM_TURUN: Record<string, string> = { H: "Jenis nota biasa", I: "Terima komisi" };
const NILAI_TURUN = (v: string | boolean): string => (v === true ? "Ya" : v === false ? "Tidak" : v === "faktur_pajak" ? "Faktur pajak" : v === "eceran" ? "Eceran" : String(v));

/** The page /pelanggan/impor: owner only, keyed by store (a switch of the store reopens it empty). */
export function HalPelangganImpor() {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  if (tokoAktif.peran !== "pemilik") return <PesanInfo warna="kuning">Impor pelanggan hanya untuk pemilik.</PesanInfo>;
  return (
    <Fragment key={tokoAktif.toko.id}>
      <div className="max-w-6xl">
        <Judul kanan={<Link className="text-sm text-blue-700 underline" to="/pelanggan">Kembali ke pelanggan</Link>}>Impor pelanggan</Judul>
        <ImporPelanggan toko={tokoAktif.toko.id} />
      </div>
    </Fragment>
  );
}

export function ImporPelanggan({ toko }: { toko: string }) {
  const niat = useNiat(toko);
  const [rencana, setRencana] = useState<Rencana | null>(null);
  const [status, setStatusState] = useState<Status[]>([]);
  const statusRef = useRef<Status[]>([]);
  const [pesan, setPesan] = useState<string | null>(null);
  const [memeriksa, setMemeriksa] = useState(false);
  const [jalan, setJalan] = useState(false);
  const [mulai, setMulai] = useState(false);
  /** the number of the latest file picked: the result of an earlier, slower check is thrown away */
  const pilihKe = useRef(0);
  const berjalan = useRef(false);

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
    setRencana(null);
    lepaskan();
    if (!f) return setMemeriksa(false);
    if (f.size > BATAS_BERKAS_BYTE) { setMemeriksa(false); return setPesan("Berkas lebih dari 10 MB: pakai templat pelanggan yang asli"); }
    setMemeriksa(true);
    try {
      const lembar = await bacaXlsx(await f.arrayBuffer(), [LEMBAR_PELANGGAN]);
      if (!terbaru()) return;
      const sheet = lembar.get(LEMBAR_PELANGGAN)!;
      const salah = periksaJudulPelanggan(sheet);
      if (salah) return setPesan(salah);
      const hasil = cekPelanggan(sheet);
      const bagian = bagiBagian(hasil.kirim, pengaturanImporPelanggan.batasByte);
      const awal = bagian.map((): Status => ({ s: "menunggu" }));
      statusRef.current = awal;
      setStatusState(awal);
      setRencana({ nama: f.name, batch: `${potong(f.name, 60)} ${tanggalWib(new Date())}`, hasil, bagian });
    } catch (e) {
      if (terbaru()) setPesan(e instanceof GalatXlsx ? e.message : "Berkas tidak bisa dibaca");
    } finally {
      if (terbaru()) setMemeriksa(false);
    }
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
        const tampil = { label: `Bagian ${i + 1} dari ${rencana.bagian.length}: ${b.pelanggan.length} pelanggan` };
        const h: HasilTulis<DataImporPelanggan> = niat.tidakPasti(n)
          ? await niat.ulang<DataImporPelanggan>(n, AKSI)
          : await niat.tulis<DataImporPelanggan>(n, AKSI, muatanBagian(b, rencana.batch, i + 1), tampil);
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
    }
  };

  /** After an unknown outcome: what the database stored under the part's key (only an ok answer counts as arrived). */
  const periksa = async (i: number) => {
    setPesan(null);
    const j = await periksaNiat(niat, nama(i));
    if (j === null) return;
    if (typeof j === "string") return setPesan(j);
    niat.selesai(nama(i));
    atur(i, { s: "ok", laporan: (j.data as DataImporPelanggan).laporan });
  };

  const bagian = rencana?.bagian ?? [];
  const ok = status.filter((x): x is Extract<Status, { s: "ok" }> => x.s === "ok");
  const sisa = bagian.length - ok.length;
  const kirim = status.findIndex((x) => x.s === "kirim");
  const beku = status.findIndex((x) => x.s === "beku");
  const ditolak = status.findIndex((x) => x.s === "tolak");
  const tolak = ditolak >= 0 ? (status[ditolak] as Extract<Status, { s: "tolak" }>).jawaban : null;
  /** the stopped part was refused for bad rows: only a corrected file helps, sending the part again would be refused the same way */
  const barisSalah = tolak?.kode === "IMPOR_ADA_GALAT";
  const galat = barisSalah ? ((tolak.rincian?.baris ?? []) as { lembar: string; baris: number; kolom: string; kode: string; pesan: string }[]) : [];
  const jumlah = (f: (l: Laporan) => number) => ok.reduce((a, x) => a + f(x.laporan), 0);
  const selesai = rencana !== null && bagian.length > 0 && sisa === 0;
  const h = rencana?.hasil;
  const turun = ok.flatMap((x) => x.laporan.diturunkan);
  const catatan = ok.flatMap((x) => x.laporan.peringatan);

  return (
    <section aria-label="Impor pelanggan" className="flex flex-col gap-2 rounded bg-white p-4">
      <h2 className="font-semibold">Impor dari templat (lembar “Pelanggan”)</h2>
      <p className="text-xs text-slate-500">
        Pilih templat pelanggan versi 4 yang sudah diisi. Berkas diperiksa dulu di sini dan belum ada yang disimpan. Baris yang bermasalah dilewati, sisanya dimuat per bagian. Berkas yang sama
        aman dikirim ulang. Sel yang kosong tidak mengubah data pelanggan yang sudah tersimpan, dan kode pelanggan tidak boleh diubah. Syarat CV (kolom J sampai M) dan Toko kedua (kolom N sampai Q)
        masuk ke toko masing-masing, apa pun toko yang dipilih di atas.
      </p>
      <PilihBerkas label="Berkas templat pelanggan" accept=".xlsx" disabled={jalan || memeriksa || beku >= 0} onPilih={(b) => void pilih(b)} />
      {memeriksa ? <p className="text-sm text-slate-500">Memeriksa berkas…</p> : null}
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}

      {h ? (
        <div aria-label="Hasil pemeriksaan" role="group" className="flex flex-col gap-2">
          <p className="text-sm">
            {h.dibaca} baris pelanggan dibaca di “{rencana!.nama}”. Belum ada yang disimpan.
          </p>
          {h.contoh > 0 ? <p className="text-sm text-slate-600">Baris contoh (CONTOH) dilewati: {h.contoh}.</p> : null}
          <p className="text-sm font-semibold" data-testid="ringkas-cek">
            Akan dimuat: {h.kirim.length} pelanggan dalam {bagian.length} bagian. Dilewati: {h.dilewati} baris.
          </p>
          {h.ringkas.length > 0 ? (
            <div>
              <p className="mb-1 text-xs text-slate-500">Untuk pelanggan baru, Nama, Jenis dan Orang/Badan wajib diisi. Untuk pelanggan yang sudah tersimpan, sel yang kosong tidak mengubah data yang tersimpan.</p>
              <table className="w-full text-sm" aria-label="Akan dimuat">
                <thead><tr className="border-b text-left"><th className="p-1">Baris</th><th>Kode</th><th>Nama</th><th>Jenis</th><th>Orang/Badan</th><th>Syarat CV</th><th>Syarat Toko kedua</th></tr></thead>
                <tbody>
                  {h.ringkas.slice(0, TAMPIL_PRATINJAU).map((x) => (
                    <tr key={x.baris} className="border-b align-top">
                      <td className="p-1">{x.baris}</td><td className="font-mono text-xs">{x.kode}</td><td>{x.nama ?? "–"}</td><td>{x.jenis ?? "–"}</td><td>{x.orangBadan ?? "–"}</td>
                      <td>{x.syarat.cv ? "Ada" : "–"}</td><td>{x.syarat.toko2 ? "Ada" : "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {h.ringkas.length > TAMPIL_PRATINJAU ? <p className="text-xs text-slate-500">{TAMPIL_PRATINJAU} baris pertama ditampilkan, dan {h.ringkas.length - TAMPIL_PRATINJAU} lainnya.</p> : null}
            </div>
          ) : null}
          {h.masalah.length ? (
            <div>
              <p className="mb-1 text-sm font-semibold">Baris yang dilewati ({h.dilewati} baris, {h.masalah.length} masalah)</p>
              <table className="w-full text-sm" aria-label="Baris dilewati">
                <thead><tr className="border-b text-left"><th className="p-1">Baris</th><th>Kolom</th><th>Alasan</th></tr></thead>
                <tbody>
                  {h.masalah.slice(0, TAMPIL_MASALAH).map((m, i) => (
                    <tr key={i} className="border-b align-top"><td className="p-1">{m.baris}</td><td>{m.kolom}</td><td>{m.alasan}</td></tr>
                  ))}
                </tbody>
              </table>
              {h.masalah.length > TAMPIL_MASALAH ? <p className="text-xs text-slate-500">Dan {h.masalah.length - TAMPIL_MASALAH} masalah lain. Perbaiki yang di atas dulu, lalu pilih berkas lagi.</p> : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {bagian.length > 0 ? (
        <div className="flex flex-col gap-2">
          <table className="w-full text-sm" aria-label="Bagian impor">
            <thead><tr className="border-b text-left"><th className="p-1">Bagian</th><th className="text-right">Pelanggan</th><th className="pl-3">Status</th></tr></thead>
            <tbody>
              {bagian.map((b, i) => {
                const s = status[i] ?? { s: "menunggu" as const };
                return (
                  <tr key={i} className="border-b align-top">
                    <td className="p-1">{i + 1} dari {bagian.length}</td><td className="text-right">{b.pelanggan.length}</td>
                    <td className="pl-3">
                      {s.s === "ok" ? `Dimuat: ${s.laporan.pelanggan_baru} pelanggan baru, ${s.laporan.pelanggan_diubah} diubah, ${s.laporan.syarat_baru} syarat baru, ${s.laporan.syarat_diubah} syarat diubah`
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
          {mulai && kirim < 0 && !selesai && !barisSalah ? (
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
              <p className="mb-1 text-sm">Perbaiki baris ini di berkas, lalu pilih berkas lagi. Berkas yang dipilih lagi dikirim ulang seluruhnya, termasuk bagian yang sudah dimuat: setiap sel yang terisi di berkas menggantikan data yang tersimpan, jadi perubahan yang dibuat di aplikasi pada sel itu sejak itu akan tertimpa.</p>
              <table className="text-sm" aria-label="Baris salah">
                <thead><tr className="text-left"><th className="pr-3">Lembar</th><th className="pr-3">Baris</th><th className="pr-3">Kolom</th><th>Masalah</th></tr></thead>
                <tbody>{galat.slice(0, TAMPIL_MASALAH).map((g, i) => <tr key={i}><td className="pr-3">{g.lembar}</td><td className="pr-3">{g.baris}</td><td className="pr-3">{g.kolom}</td><td>{g.pesan} <span className="font-mono text-xs">({g.kode})</span></td></tr>)}</tbody>
              </table>
              {galat.length > TAMPIL_MASALAH ? <p className="text-xs text-slate-500">Dan {galat.length - TAMPIL_MASALAH} masalah lain.</p> : null}
            </div>
          ) : null}
          {selesai ? (
            <PesanInfo warna="hijau">
              Selesai: {bagian.length} bagian dimuat. Pelanggan baru {jumlah((l) => l.pelanggan_baru)}, diubah {jumlah((l) => l.pelanggan_diubah)}, syarat baru {jumlah((l) => l.syarat_baru)}, syarat diubah {jumlah((l) => l.syarat_diubah)}.
            </PesanInfo>
          ) : null}
          {turun.length ? (
            <div className="rounded border border-amber-300 bg-amber-50 p-2">
              <p className="mb-1 text-sm font-semibold">Diturunkan ({turun.length}): faktur pajak atau tanda Terima komisi dicabut karena nomor identitas 16 digit (NIK atau NPWP) belum lengkap</p>
              <p className="mb-1 text-xs">Faktur pajak juga perlu alamat. Muat berkas yang lengkap lagi untuk mengembalikannya.</p>
              <table className="w-full text-sm" aria-label="Diturunkan">
                <thead><tr className="border-b text-left"><th className="p-1">Baris</th><th>Kode</th><th>Kolom</th><th>Dari</th><th>Menjadi</th></tr></thead>
                <tbody>
                  {turun.map((t, i) => (
                    <tr key={i} className="border-b align-top">
                      <td className="p-1">{t.baris}</td><td className="font-mono text-xs">{t.kode}</td><td>{t.kolom} ({KOLOM_TURUN[t.kolom] ?? t.kolom})</td><td>{NILAI_TURUN(t.dari)}</td><td>{NILAI_TURUN(t.ke)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {catatan.length ? (
            <div className="rounded border border-amber-300 bg-amber-50 p-2">
              <p className="mb-1 text-sm font-semibold">Catatan ({catatan.length})</p>
              <ul aria-label="Catatan impor" className="list-disc pl-5 text-sm">{catatan.map((c, i) => <li key={i}>{c.lembar ? `${c.lembar} ` : ""}baris {c.baris}: {c.pesan}</li>)}</ul>
            </div>
          ) : null}
          {barisSalah ? null : (
            <div className="flex gap-2">
              <Tombol disabled={jalan || selesai || niat.sibuk} onClick={() => void muat()}>{mulai ? "Lanjutkan" : "Muat"}</Tombol>
            </div>
          )}
        </div>
      ) : h ? <PesanInfo warna="kuning">Tidak ada baris yang bisa dimuat dari berkas ini.</PesanInfo> : null}
    </section>
  );
}
