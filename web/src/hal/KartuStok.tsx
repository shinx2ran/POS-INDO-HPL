// Kartu stok (owner only, display only; decision 297, KartuStok): the stock movements of ONE item of the store in the top bar, newest first,
// with the balance after each row, the cost and value of each (so the owner's), who and why. The balance is worked backwards from the stock
// now: the balance after the newest row is the item's stock now (the sum of all its movements, read from the catalogue copy, which is brought
// up to date just before the first page), and each older row's balance is the newer row's balance minus the newer row's quantity. That holds
// only from the newest row down with no gap, so the pages are loaded in order. Quantities are whole thousandths (bigint), never floats.
// The item is picked with the Kasir item search; `?barang=<id>` opens a card directly (other screens link to it). Nothing here writes.
import { catatPakai, type RiwayatCari } from "@pos/cari";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import type { KartuStokBaris } from "../data/jenis.ts";
import { labelJenisStok, milliKeTeks, qtyKeMilli, saldoMundur } from "../data/kartu-stok.ts";
import { qtyTampil, rupiah, waktuTampil } from "../data/waktu.ts";
import { bacaRiwayatLokal, CariBarang, type PilihanBarang, simpanRiwayatLokal } from "../komponen/CariBarang.tsx";
import { useBaca } from "../komponen/kirim.ts";
import { Judul, PesanInfo, Tombol } from "../komponen/umum.tsx";
import { useNamaAnggota } from "../komponen/useNamaAnggota.ts";
import { useApp } from "../konteks.tsx";

/** Movements asked per read (the first page and each "Muat lagi"). */
export const HALAMAN_STOK = 100;

interface BarangKartu { id: string; kode: string; nama: string; satuanDasar: string }
interface Kartu { barang: BarangKartu; baris: KartuStokBaris[]; stokMilli: bigint | null; adaLagi: boolean }

export function KartuStok() {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  if (tokoAktif.peran !== "pemilik") return <PesanInfo warna="kuning">Kartu stok hanya untuk pemilik.</PesanInfo>;
  return <KartuStokToko key={tokoAktif.toko.id} toko={tokoAktif.toko.id} />;
}

function KartuStokToko({ toko }: { toko: string }) {
  const { adapter, katalog, saya } = useApp();
  const baca = useBaca();
  const namaDari = useNamaAnggota(toko);
  const [param, setParam] = useSearchParams();
  const barangId = param.get("barang");
  const uid = saya?.uid ?? "";
  const [riwayat, setRiwayat] = useState<RiwayatCari>(() => bacaRiwayatLokal(uid));
  const [kartu, setKartu] = useState<Kartu | null>(null);
  const [memuat, setMemuat] = useState(false);
  const [memuatLagi, setMemuatLagi] = useState(false);
  const [pesan, setPesan] = useState<string | null>(null);
  const [tidakAda, setTidakAda] = useState(false);
  // every first-page read takes a number; an older answer (another item, "Muat ulang") is dropped, and a "Muat lagi" is bound to its card
  const minta = useRef(0);

  const muat = useCallback(async () => {
    const n = ++minta.current;
    setKartu(null);
    setPesan(null);
    setTidakAda(false);
    setMemuatLagi(false);
    setMemuat(true);
    // the catalogue copy is brought up to date first: the search runs on it, and its stock is what the balance column starts from
    try { await katalog.pastikan(toko); } catch { if (n === minta.current) { setPesan("Katalog tidak bisa dimuat"); setMemuat(false); } return; }
    if (n !== minta.current) return;
    if (!barangId) { setMemuat(false); return; }
    const item = katalog.barang(barangId);
    if (!item || item.tokoId !== toko) { setTidakAda(true); setMemuat(false); return; }
    const stok = katalog.semuaBaris(toko).find((b) => b.barangId === barangId)?.stokDasar;
    const h = await baca(() => adapter.kartuStok(toko, barangId, HALAMAN_STOK, 0));
    if (n !== minta.current) return;
    setMemuat(false);
    if (!h.ok) { setPesan(h.pesan); return; }
    setKartu({
      barang: { id: item.id, kode: item.kode, nama: item.nama, satuanDasar: item.satuanDasar }, baris: h.nilai,
      stokMilli: stok === undefined ? null : qtyKeMilli(stok), adaLagi: h.nilai.length >= HALAMAN_STOK,
    });
  }, [adapter, baca, katalog, toko, barangId]);
  useEffect(() => { void muat(); }, [muat]);

  const muatLagi = async () => {
    if (!kartu || memuatLagi) return;
    const n = minta.current;
    setMemuatLagi(true);
    const h = await baca(() => adapter.kartuStok(toko, kartu.barang.id, HALAMAN_STOK, kartu.baris.length));
    if (n !== minta.current) return;
    setMemuatLagi(false);
    if (!h.ok) { setPesan(h.pesan); return; }
    setPesan(null);
    // a movement that arrived meanwhile shifts the next page by one: the row seen twice is left out, the order stays gapless
    setKartu((k) => {
      if (!k) return k;
      const ada = new Set(k.baris.map((x) => x.id));
      return { ...k, baris: [...k.baris, ...h.nilai.filter((x) => !ada.has(x.id))], adaLagi: h.nilai.length >= HALAMAN_STOK };
    });
  };

  const pilihBarang = (p: PilihanBarang) => {
    const r = catatPakai(riwayat, p.item.id);
    setRiwayat(r);
    simpanRiwayatLokal(uid, r);
    setParam({ barang: p.item.id });
  };

  const saldo = useMemo(() => (kartu && kartu.stokMilli !== null ? saldoMundur(kartu.baris, kartu.stokMilli) : null), [kartu]);
  const satuan = kartu?.barang.satuanDasar ?? "";
  const qty = (m: bigint) => `${qtyTampil(milliKeTeks(m))} ${satuan}`;

  return (
    <div className="max-w-6xl">
      <Judul kanan={barangId ? <Tombol varian="kedua" onClick={() => void muat()}>Muat ulang</Tombol> : null}>Kartu stok</Judul>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {tidakAda ? <PesanInfo warna="kuning">Barang tidak ditemukan di toko ini</PesanInfo> : null}
      {!barangId || tidakAda ? (
        <section aria-label="Pilih barang" className="rounded bg-white p-3">
          <CariBarang uid={uid} tingkat="standar" tokoDicari={[toko]} tokoBadge={null} onPilih={pilihBarang} riwayat={riwayat} ubahRiwayat={setRiwayat} />
        </section>
      ) : null}
      {barangId && memuat ? <p className="text-slate-500">Memuat…</p> : null}
      {kartu ? (
        <section aria-label="Kartu stok barang" className="rounded bg-white p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-semibold">{kartu.barang.nama}</div>
              <div className="text-sm text-slate-600">
                {kartu.barang.kode} · satuan dasar {satuan} · stok sekarang{" "}
                <span data-testid="stok-sekarang" className="font-semibold">{kartu.stokMilli === null ? "-" : qty(kartu.stokMilli)}</span>
              </div>
            </div>
            <Tombol varian="kedua" onClick={() => setParam({})}>Ganti barang</Tombol>
          </div>
          {kartu.stokMilli === null ? <PesanInfo warna="kuning">Stok sekarang tidak bisa dibaca, jadi saldo tidak ditampilkan.</PesanInfo> : null}
          <div className="overflow-x-auto">
            <table className="tabel-daftar w-full text-sm" aria-label="Kartu stok">
              <thead>
                <tr className="border-b text-left">
                  <th>Waktu</th><th>Jenis</th><th className="text-right">Masuk</th><th className="text-right">Keluar</th><th className="text-right">Saldo sesudah</th>
                  <th className="text-right">Biaya satuan</th><th className="text-right">Nilai</th><th>Nota</th><th>Oleh</th><th>Alasan</th>
                </tr>
              </thead>
              <tbody>
                {kartu.baris.map((b, i) => (
                  <tr key={b.id} className="border-b align-top" data-testid={`stok-${i}`}>
                    <td className="whitespace-nowrap">{waktuTampil(b.waktu)}</td>
                    <td>
                      {labelJenisStok(b.jenis)}
                      {b.terbuka ? <div className="text-xs font-semibold text-red-700">stok minus, belum ada lapisan</div> : null}
                    </td>
                    <td className="whitespace-nowrap text-right">{b.qtyMilli > 0n ? qty(b.qtyMilli) : ""}</td>
                    <td className="whitespace-nowrap text-right">{b.qtyMilli < 0n ? qty(-b.qtyMilli) : ""}</td>
                    <td className="whitespace-nowrap text-right" data-testid={`saldo-${i}`}>{saldo ? qty(saldo[i]!) : "-"}</td>
                    <td className="whitespace-nowrap text-right">
                      {rupiah(b.biayaSatuan)}
                      {b.biayaSementara ? <div className="text-xs font-semibold text-amber-800">biaya sementara</div> : null}
                    </td>
                    <td className="whitespace-nowrap text-right">{rupiah(b.nilai)}</td>
                    <td className="whitespace-nowrap">{b.notaNomor}</td>
                    <td>{namaDari(b.dibuatOleh)}</td>
                    <td>{b.alasan}{b.returToqoo ? <Fragment>{b.alasan ? " · " : ""}retur Toqoo</Fragment> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!kartu.baris.length ? <p className="text-slate-400">Belum ada pergerakan stok untuk barang ini</p> : null}
          {saldo ? <p className="mt-1 text-xs text-slate-600">Saldo dihitung mundur dari stok sekarang</p> : null}
          {kartu.adaLagi ? <div className="mt-2"><Tombol varian="kedua" disabled={memuatLagi} onClick={() => void muatLagi()}>Muat lagi</Tombol></div> : null}
        </section>
      ) : null}
    </div>
  );
}
