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
    // The stock (catalogue) and the movements are two reads: a movement committed between them is in the rows but not in the stock. When
    // the whole card fits the first page the balance before the oldest row must be 0; when it is not, the stock and the first page are
    // read once more (the screen then shows the notice if they still do not agree).
    for (let kali = 0; kali < 2; kali++) {
      const stok = katalog.semuaBaris(toko).find((b) => b.barangId === barangId)?.stokDasar;
      const h = await baca(() => adapter.kartuStok(toko, barangId, HALAMAN_STOK, 0));
      if (n !== minta.current) return;
      if (!h.ok) { setMemuat(false); setPesan(h.pesan); return; }
      const stokMilli = stok === undefined ? null : qtyKeMilli(stok);
      const lengkap = h.nilai.length < HALAMAN_STOK;
      const cocok = stokMilli === null || !lengkap || saldoMundur(h.nilai, stokMilli).sisa === 0n;
      if (cocok || kali === 1) {
        setMemuat(false);
        setKartu({ barang: { id: item.id, kode: item.kode, nama: item.nama, satuanDasar: item.satuanDasar }, baris: h.nilai, stokMilli, adaLagi: !lengkap });
        return;
      }
      try { await katalog.pastikan(toko); } catch { /* the second read then runs on the same stock and the notice follows */ }
      if (n !== minta.current) return;
    }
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
    const dari = kartu;
    const baris = [...dari.baris, ...h.nilai.filter((x) => !new Set(dari.baris.map((y) => y.id)).has(x.id))];
    const adaLagi = h.nilai.length >= HALAMAN_STOK;
    let stokMilli = dari.stokMilli;
    // the card is complete now: the balance before the oldest row must be 0; if not, the stock is read again before judging
    if (!adaLagi && stokMilli !== null && saldoMundur(baris, stokMilli).sisa !== 0n) {
      try {
        await katalog.pastikan(toko);
        const stok = katalog.semuaBaris(toko).find((b) => b.barangId === dari.barang.id)?.stokDasar;
        if (stok !== undefined) stokMilli = qtyKeMilli(stok);
      } catch { /* the notice follows */ }
      if (n !== minta.current) return;
    }
    setKartu((k) => (k ? { ...k, baris, stokMilli, adaLagi } : k));
  };

  const pilihBarang = (p: PilihanBarang) => {
    const r = catatPakai(riwayat, p.item.id);
    setRiwayat(r);
    simpanRiwayatLokal(uid, r);
    setParam({ barang: p.item.id });
  };

  const hitung = useMemo(() => (kartu && kartu.stokMilli !== null ? saldoMundur(kartu.baris, kartu.stokMilli) : null), [kartu]);
  // with every row loaded the balance before the oldest one must be 0; if not, the balances are not shown as fact
  const sisa = hitung && kartu && !kartu.adaLagi ? hitung.sisa : 0n;
  const saldo = hitung && sisa === 0n ? hitung.saldo : null;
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
          {sisa !== 0n ? <div data-testid="saldo-tidak-cocok"><PesanInfo warna="kuning">Saldo tidak cocok dengan stok sekarang: selisih {qty(sisa)}. Tekan Muat ulang.</PesanInfo></div> : null}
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
