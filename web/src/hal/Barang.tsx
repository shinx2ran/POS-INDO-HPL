// Barang (the item master, owner only): the store's items with their units and current prices, searchable by code, name or category,
// and the import of the item template (BarangImpor.tsx). Read-only here: items and prices change through the import (impor_barang);
// nothing is ever deleted (an item that should go is made inactive, 2.3.7). The list is the device copy of the Kasir catalogue
// (8.5), brought up to date when the screen opens and after every load.
import { Fragment, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { BarisKatalog } from "../data/jenis.ts";
import { angka } from "../data/waktu.ts";
import { Judul, PesanInfo } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";
import { ImporBarang } from "./BarangImpor.tsx";

/** The items of the owner's list are drawn this many at a time (a search narrows them). */
const HALAMAN = 200;

export function HalBarang() {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  if (tokoAktif.peran !== "pemilik") return <PesanInfo warna="kuning">Halaman barang hanya untuk pemilik.</PesanInfo>;
  // keyed by store: a switch of the store reopens the screen empty (no file, no part of the other store's load)
  return <Fragment key={tokoAktif.toko.id}><IsiBarang /></Fragment>;
}

interface ItemDaftar {
  id: string;
  kode: string;
  nama: string;
  kategori: string;
  satuanDasar: string;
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
      id: r.barangId, kode: r.kode, nama: r.nama, kategori: r.kategori ?? "", satuanDasar: r.satuanDasar, aktif: rows.some((x) => x.aktif), satuan,
      teks: `${r.kode} ${r.nama} ${r.kategori ?? ""} ${r.namaToqoo ?? ""}`.toLowerCase(),
    };
  }).sort((a, b) => a.kode.localeCompare(b.kode, "id", { numeric: true }));
}

const harga = (n: number | null) => (n === null ? "–" : angka(n));

function IsiBarang() {
  const { katalog, tokoAktif, saya } = useApp();
  const toko = tokoAktif!.toko.id;
  const versi = useSyncExternalStore((f) => katalog.dengar(f), () => katalog.nomorVersi);
  const [cari, setCari] = useState("");
  const [banyak, setBanyak] = useState(HALAMAN);
  const [memuat, setMemuat] = useState(!katalog.adaSalinan(toko));
  const [galat, setGalat] = useState<string | null>(null);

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

  const semua = useMemo(() => kelompok(katalog.semuaBaris(toko)),
    // the copy changes under the same object: `versi` says when to read it again
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [katalog, toko, versi]);
  const kata = cari.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const cocok = useMemo(() => (kata.length ? semua.filter((x) => kata.every((k) => x.teks.includes(k))) : semua), [semua, kata.join(" ")]);
  const tampil = cocok.slice(0, banyak);

  const pemilik: Record<string, string> = {};
  const namaToko: Record<string, string> = {};
  for (const k of saya?.keanggotaan ?? []) {
    if (!k.toko.aktif) continue;
    namaToko[k.toko.kode] = k.toko.nama;
    if (k.peran === "pemilik") pemilik[k.toko.kode] = k.toko.nama;
  }

  return (
    <div className="max-w-5xl">
      <Judul>Barang</Judul>
      {galat ? <PesanInfo warna="kuning">{galat}</PesanInfo> : null}
      <div className="mb-2 flex items-center gap-3">
        <input aria-label="Cari barang" placeholder="Cari kode, nama, atau kategori" className="w-72 rounded border px-2 py-1" value={cari}
          onChange={(e) => { setCari(e.target.value); setBanyak(HALAMAN); }} />
        <span className="text-sm text-slate-500" data-testid="jumlah-barang">{memuat ? "Memuat…" : `${cocok.length} barang di ${tokoAktif!.toko.nama}`}</span>
      </div>
      <div className="overflow-x-auto rounded bg-white">
        <table className="tabel-daftar w-full text-sm" aria-label="Daftar barang">
          <thead>
            <tr className="border-b text-left"><th>Kode</th><th>Nama</th><th>Kategori</th><th>Satuan dasar</th><th className="min-w-64">Satuan jual dan harga (Standar / Tukang / Langganan)</th><th>Status</th></tr>
          </thead>
          <tbody>
            {tampil.map((x) => (
              <tr key={x.id} className="border-b align-top" data-testid={`barang-${x.kode}`}>
                <td className="whitespace-nowrap font-mono text-xs">{x.kode}</td>
                <td>{x.nama}</td>
                <td>{x.kategori || "–"}</td>
                <td>{x.satuanDasar}</td>
                <td>
                  {x.satuan.map((s) => (
                    <div key={s.satuanJualId}>
                      {s.satuan}{s.isi !== "1" ? ` (isi ${s.isi})` : ""}{s.aktif ? "" : " (nonaktif)"}: {harga(s.hargaStandar)} / {harga(s.hargaTukang)} / {harga(s.hargaLangganan)}
                    </div>
                  ))}
                </td>
                <td>{x.aktif ? "Aktif" : "Nonaktif"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!memuat && cocok.length === 0 ? <p className="text-slate-400">{semua.length === 0 ? "Belum ada barang" : "Tidak ada barang yang cocok"}</p> : null}
      {cocok.length > tampil.length ? (
        <p className="mt-1 text-sm text-slate-500">
          Menampilkan {tampil.length} dari {cocok.length}.{" "}
          <button type="button" className="underline" onClick={() => setBanyak((b) => b + HALAMAN)}>Tampilkan lebih banyak</button>
        </p>
      ) : null}
      <ImporBarang toko={toko} pemilik={pemilik} namaToko={namaToko} />
    </div>
  );
}
