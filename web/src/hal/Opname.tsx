// Stok opname, the owner's list and the start of a count (spec 4.9: mulai_opname). A count is started, closed,
// approved or cancelled by pemilik only; the screens never change a quantity themselves: stock moves only when
// the database approves a count. A start is sent under one request key kept until the database answers ok (6.3);
// when the outcome is unknown the form is frozen and offers the same request again, or a look at what was stored.
import type { DataMulaiOpname, Jawaban } from "@pos/kontrak";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { labelJenisOpname, labelStatusOpname } from "../data/label-laporan.ts";
import { areaBawaan, bacaAreaBaris, type OpnameRingkas } from "../data/opname.ts";
import { bidangTanggal, saring } from "../data/saring.ts";
import { tanggalTampil } from "../data/waktu.ts";
import { useBaca } from "../komponen/kirim.ts";
import { type HasilTulis, useNiat } from "../komponen/niat.ts";
import { SaringDaftar, TidakCocok } from "../komponen/SaringDaftar.tsx";
import { Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

/** The stock-count screens are the owner's (4.9: P); the reads refuse anyone else as well (8.1 class pemilik). */
export function GerbangOpname({ children }: { children: ReactNode }) {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  if (tokoAktif.peran !== "pemilik") return <PesanInfo warna="kuning">Halaman stok opname hanya untuk pemilik.</PesanInfo>;
  return <>{children}</>;
}

export function HalOpname() {
  const { tokoAktif } = useApp();
  return <GerbangOpname>{tokoAktif ? <DaftarOpname key={tokoAktif.toko.id} toko={tokoAktif.toko.id} /> : null}</GerbangOpname>;
}

const NAMA = "mulai";
/** The most rows one read of the list brings (the read and the "Hanya N baris" note both use it). */
export const BATAS_OPNAME = 200;

/** What the search box looks at in a count row: the title, kind, status, areas, the note and the dates. */
const bidangOpname = (o: OpnameRingkas) => [
  o.judul, labelJenisOpname(o.jenis), o.jenis, o.lengkap ? "lengkap" : null, labelStatusOpname(o.status), o.status, o.catatan, o.dimulaiOleh,
  o.area.join(" "), o.area.length, ...bidangTanggal(o.tanggal), ...bidangTanggal(o.selesaiPada?.slice(0, 10)),
];

function DaftarOpname({ toko }: { toko: string }) {
  const { adapter } = useApp();
  const baca = useBaca();
  const navigate = useNavigate();
  // [rev 3.56] from the ok on nothing more is sent: the count's own page comes next
  const niat = useNiat(toko, { tutupSetelahOk: true });
  // an answer that comes after the owner has left this screen must not pull the owner back to the new count
  const hidup = useRef(true);
  useEffect(() => {
    hidup.current = true;
    return () => { hidup.current = false; };
  }, []);
  const [daftar, setDaftar] = useState<OpnameRingkas[] | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [buka, setBuka] = useState(false);
  const [jenis, setJenis] = useState<"stok" | "awal">("stok");
  const [judul, setJudul] = useState("");
  const [areaTeks, setAreaTeks] = useState("");
  // [rev 3.13] (decision 280) the areas start as the store's most recent count's, or the racks; once the owner has
  // edited the box it is never filled again
  const [areaDiubah, setAreaDiubah] = useState(false);
  const [lengkap, setLengkap] = useState(false);
  const [catatan, setCatatan] = useState("");
  const [cari, setCari] = useState("");

  const muat = useCallback(async () => {
    const h = await baca(() => adapter.daftarOpname(toko, BATAS_OPNAME, 0));
    if (h.ok) { setDaftar(h.nilai); setPesan(null); } else setPesan(h.pesan);
  }, [adapter, baca, toko]);
  useEffect(() => { void muat(); }, [muat]);
  useEffect(() => {
    if (buka && !areaDiubah && areaTeks === "" && daftar !== null) setAreaTeks(areaBawaan(daftar).join("\n"));
  }, [buka, areaDiubah, areaTeks, daftar]);

  const beku = niat.tidakPasti(NAMA);

  const urus = async (h: HasilTulis<DataMulaiOpname>) => {
    if (h.jenis === "ok") {
      niat.selesai(NAMA);
      setTolak(null);
      if (hidup.current) navigate(`/opname/${h.jawaban.data!.stok_opname.id}`);
    } else if (h.jenis === "tolak") setTolak(h.jawaban);
    else if (h.jenis === "masuk_ulang") setInfo("Masuk ulang");
  };

  const mulai = async () => {
    if (niat.tertutup(NAMA)) return;
    setInfo(null);
    setTolak(null);
    const a = bacaAreaBaris(areaTeks);
    if (!judul.trim()) return setInfo("Judul wajib diisi");
    if (a.salah) return setInfo(a.salah);
    await urus(await niat.tulis<DataMulaiOpname>(NAMA, "mulai_opname", {
      versi: 1, jenis, lengkap, area: a.area, judul: judul.trim(), catatan: catatan.trim() ? catatan.trim() : null,
    }));
  };

  /** After an unknown outcome: what the database stored under the kept key. */
  const periksa = async () => {
    setInfo(null);
    try {
      const r = await niat.periksa(NAMA);
      // a send or a check is on its way (this screen's own, or one from a screen that was left): nothing is asked
      if (r === "sibuk") return;
      const j = r as Jawaban<DataMulaiOpname> | null;
      if (!j) return setInfo("Belum tercatat di server. Aman dikirim ulang (permintaan yang sama).");
      if (j.data) return await urus({ jenis: "ok", jawaban: j });
      setInfo("Belum tercatat di server. Aman dikirim ulang (permintaan yang sama).");
    } catch {
      setInfo("Tidak ada koneksi");
    }
  };

  const tampil = saring(daftar ?? [], cari, bidangOpname);
  const terbuka = tolak?.kode === "OPNAME_MASIH_TERBUKA" ? (tolak.rincian as { stok_opname_id?: string; judul?: string } | null) : null;

  return (
    <div className="flex max-w-5xl flex-col gap-3">
      <Judul kanan={!buka ? <Tombol onClick={() => setBuka(true)}>Mulai opname</Tombol> : null}>Stok opname</Judul>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {info ? <PesanInfo warna="kuning">{info}</PesanInfo> : null}

      {buka ? (
        <section aria-label="Mulai opname" className="flex flex-col gap-2 rounded bg-white p-3">
          <h2 className="font-semibold">Mulai opname</h2>
          <fieldset disabled={beku || niat.sibuk} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="flex flex-col text-sm">Jenis
              <select aria-label="Jenis opname" className="rounded border border-slate-300 px-2 py-1" value={jenis} onChange={(e) => setJenis(e.target.value === "awal" ? "awal" : "stok")}>
                <option value="stok">Stok opname (dibandingkan dengan stok di sistem)</option>
                <option value="awal">Hitung awal (stok awal toko, sebelum ada stok)</option>
              </select>
            </label>
            <label className="flex flex-col text-sm">Judul
              <input aria-label="Judul opname" maxLength={60} className="rounded border border-slate-300 px-2 py-1" value={judul} onChange={(e) => setJudul(e.target.value)} />
            </label>
            <label className="flex flex-col text-sm sm:col-span-2">Area (satu per baris, 1 sampai 50)
              <textarea aria-label="Daftar area" rows={5} className="rounded border border-slate-300 px-2 py-1" value={areaTeks} onChange={(e) => { setAreaDiubah(true); setAreaTeks(e.target.value); }} />
            </label>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" aria-label="Hitungan lengkap" checked={lengkap} onChange={(e) => setLengkap(e.target.checked)} />
              Hitungan lengkap (barang berstok yang tidak dihitung harus diputuskan saat persetujuan)
            </label>
            <label className="flex flex-col text-sm sm:col-span-2">Catatan
              <input aria-label="Catatan opname" maxLength={500} className="rounded border border-slate-300 px-2 py-1" value={catatan} onChange={(e) => setCatatan(e.target.value)} />
            </label>
          </fieldset>
          {beku ? (
            <PesanInfo warna="kuning">
              <div>Pengiriman belum pasti: tidak ada koneksi atau jawaban tidak sampai. Isian dikunci. Kirim ulang permintaan yang sama, atau periksa apakah opname sudah tercatat.</div>
              <div className="mt-2 flex gap-2">
                <Tombol disabled={niat.sibuk} onClick={() => void niat.ulang<DataMulaiOpname>(NAMA, "mulai_opname").then(urus)}>Kirim ulang</Tombol>
                <Tombol varian="kedua" disabled={niat.sibuk} onClick={() => void periksa()}>Periksa</Tombol>
              </div>
            </PesanInfo>
          ) : null}
          <PesanTolak jawaban={tolak} />
          {terbuka?.stok_opname_id ? (
            <div className="text-sm"><Link className="text-blue-700 underline" to={`/opname/${terbuka.stok_opname_id}`}>Buka opname yang masih terbuka{terbuka.judul ? `: ${terbuka.judul}` : ""}</Link></div>
          ) : null}
          {!beku ? (
            <div className="flex gap-2">
              <Tombol disabled={niat.sibuk} onClick={() => void mulai()}>Mulai</Tombol>
              <Tombol varian="kedua" disabled={niat.sibuk} onClick={() => { setBuka(false); setTolak(null); setInfo(null); }}>Batal</Tombol>
            </div>
          ) : null}
        </section>
      ) : null}

      {daftar && daftar.length >= BATAS_OPNAME ? <PesanInfo warna="kuning">Hanya {daftar.length} baris terbaru yang dimuat.</PesanInfo> : null}
      {daftar === null && !pesan ? <p className="text-slate-500">Memuat…</p> : null}
      {daftar && daftar.length === 0 ? <p className="text-slate-500">Belum ada stok opname</p> : null}
      {daftar && daftar.length > 0 ? (
        <SaringDaftar nilai={cari} ubah={setCari} placeholder="Cari judul, jenis, status, tanggal" hasil={{ tampil: tampil.length, total: daftar.length }} />
      ) : null}
      {daftar && daftar.length > 0 && tampil.length === 0 ? <TidakCocok onHapus={() => setCari("")} /> : null}
      {daftar && tampil.length > 0 ? (
        <table aria-label="Daftar stok opname" className="w-full rounded bg-white text-sm">
          <thead><tr className="border-b text-left"><th className="p-2">Tanggal</th><th>Judul</th><th>Jenis</th><th>Area</th><th>Status</th><th>Tautan</th><th /></tr></thead>
          <tbody>
            {tampil.map((o) => (
              <tr key={o.stokOpnameId} className="border-b">
                <td className="p-2">{tanggalTampil(o.tanggal)}</td>
                <td>{o.judul}</td>
                <td>{labelJenisOpname(o.jenis)}{o.lengkap ? " · lengkap" : ""}</td>
                <td>{o.area.length}</td>
                <td>{labelStatusOpname(o.status)}</td>
                <td>{o.jumlahTautan}</td>
                <td className="p-2 text-right"><Link className="text-blue-700 underline" aria-label={`Buka ${o.judul}`} to={`/opname/${o.stokOpnameId}`}>Buka</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}
