// "Transaksi hari ini" (Kas harian): every nota of today in this store with its payment type, narrowed by payment type, searched and
// sorted on the device. Display only: it reads, never writes. The figures of the totals block are taken as the daily report read gives
// them (never added up from the list); the footer sums only the shown, still-active notas of the list.
// One store at a time: Kas harian mounts the whole per-store screen with the store as its key, so nothing read for one store is ever
// shown under the other. Mount it the same way elsewhere.
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import type { BarisRiwayat } from "../data/jenis.ts";
import type { BarisHarian } from "../data/jenis-laporan.ts";
import { metodeTampil } from "../data/metode.ts";
import { saring } from "../data/saring.ts";
import { angka, rupiah, rupiahBesar, tanggalWib, waktuTampil } from "../data/waktu.ts";
import { useApp } from "../konteks.tsx";
import { bolehLaporan, bolehSemuaNota } from "./Kerangka.tsx";
import { useBaca } from "./kirim.ts";
import { SaringDaftar, TidakCocok } from "./SaringDaftar.tsx";
import { Bantuan, ChipSaring, Kartu, Lencana, Petak, PetakAngka, ThUrut, type Urutan, type WarnaLencana } from "./tampil.tsx";
import { PesanInfo } from "./umum.tsx";

const HALAMAN = 200;
const MAKS_HALAMAN = 5;
const CARA: readonly { kunci: string; nama: string; warna: WarnaLencana }[] = [
  { kunci: "tunai", nama: "Tunai", warna: "hijau" }, { kunci: "transfer", nama: "Transfer", warna: "biru" },
  { kunci: "tempo", nama: "Tempo", warna: "kuning" }, { kunci: "pindahan", nama: "Pindahan", warna: "abu" },
];
type KunciUrut = "waktu" | "nota" | "pelanggan" | "kasir" | "cara" | "total";

const daftarMetode = (metode: string): string[] => (metode ?? "").split(",").filter(Boolean);
/** The payment label as shown: one method by its name, several joined, none as "-". */
const labelCara = (metode: string): string => {
  const m = daftarMetode(metode);
  if (!m.length) return "-";
  return m.length === 1 ? (CARA.find((c) => c.kunci === m[0])?.nama ?? m[0]!) : metodeTampil(metode);
};
const kataStatus = (s: BarisRiwayat["status"]): string => (s === "diganti" ? "Diganti" : s === "dibatalkan" ? "Dibatalkan" : "");
/** "14:05": every nota of this list is of today, so the hour says it all (waktuTampil is "07 Des 2026 14:05"). */
const jam = (iso: string): string => waktuTampil(iso).slice(-5);

export function TransaksiHariIni({ toko, pemicu }: { toko: string; pemicu: unknown }) {
  const { adapter, tokoAktif } = useApp();
  const baca = useBaca();
  const lihatLaporan = bolehLaporan(tokoAktif);
  const semuaNota = bolehSemuaNota(tokoAktif);
  const [baris, setBaris] = useState<BarisRiwayat[] | null>(null);
  const [penuh, setPenuh] = useState(false);
  const [harian, setHarian] = useState<BarisHarian[] | null>(null);
  // each read's failure apart, so the card can say which part is not fresh
  const [galat, setGalat] = useState<string | null>(null);
  const [galatHarian, setGalatHarian] = useState<string | null>(null);
  const [cari, setCari] = useState("");
  const [cara, setCara] = useState<string | null>(null);
  const [urutan, setUrutan] = useState<Urutan<KunciUrut>>({ kunci: "waktu", naik: false });
  const urut = useRef(0);

  useEffect(() => {
    const no = ++urut.current;
    void (async () => {
      const hari = tanggalWib(new Date());
      const laporan = lihatLaporan ? baca(() => adapter.penjualanHarian(toko, { dari: hari, sampai: hari }, 20, 0)) : null;
      const semua = new Map<string, BarisRiwayat>();
      let gagal: string | null = null;
      let terisi = false;
      for (let h = 0; h < MAKS_HALAMAN; h++) {
        const r = await baca(() => adapter.riwayatHariIni(toko, HALAMAN, h * HALAMAN));
        if (no !== urut.current) return;
        if (!r.ok) { gagal = r.pesan; break; }
        // a sale saved between two page reads moves every row down by one, so the next page starts with a nota already read:
        // each nota is kept once (first seen, so the order of the read stays)
        for (const x of r.nilai) if (!semua.has(x.notaId)) semua.set(x.notaId, x);
        if (r.nilai.length < HALAMAN) break;
        if (h === MAKS_HALAMAN - 1) terisi = true;
      }
      const l = laporan ? await laporan : null;
      if (no !== urut.current) return;
      // a failed read keeps what was shown before, and the card says which part was not read again
      if (gagal === null) { setBaris([...semua.values()]); setPenuh(terisi); }
      if (l?.ok) setHarian(l.nilai);
      setGalat(gagal);
      setGalatHarian(l && !l.ok ? l.pesan : null);
    })();
    // a read still on its way when the card goes (or is asked again) is dropped
    return () => { urut.current++; };
  }, [adapter, baca, toko, pemicu, lihatLaporan]);

  const semuaBaris = baris ?? [];
  const jumlahCara = useMemo(() => {
    const j: Record<string, number> = {};
    for (const r of semuaBaris) for (const m of new Set(daftarMetode(r.metode))) j[m] = (j[m] ?? 0) + 1;
    return j;
  }, [semuaBaris]);
  const tampil = useMemo(() => {
    const cocok = saring(semuaBaris.filter((r) => !cara || daftarMetode(r.metode).includes(cara)), cari, (r) => [
      jam(r.waktu), r.nomor, r.pembeliNama, r.kasirNama, labelCara(r.metode), r.metode, r.total, kataStatus(r.status),
    ]);
    const nilai = (r: BarisRiwayat): string | number =>
      urutan.kunci === "total" ? r.total : urutan.kunci === "waktu" ? Date.parse(r.waktu) : urutan.kunci === "nota" ? r.nomor
        : urutan.kunci === "pelanggan" ? r.pembeliNama : urutan.kunci === "kasir" ? r.kasirNama : labelCara(r.metode);
    const arah = urutan.naik ? 1 : -1;
    // a stable sort: rows that tie keep the order of the read
    return cocok.map((r, i) => ({ r, i })).sort((x, y) => {
      const a = nilai(x.r), b = nilai(y.r);
      const c = typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), "id");
      return c !== 0 ? c * arah : x.i - y.i;
    }).map((x) => x.r);
  }, [semuaBaris, cara, cari, urutan]);
  const aktif = tampil.filter((r) => r.status === "aktif");
  const jumlahAktif = aktif.reduce((t, r) => t + r.total, 0);
  const berakhir = tampil.length - aktif.length;
  const angkaHarian = (m: string): bigint => harian?.find((x) => x.metode === m)?.jumlah ?? 0n;
  const pelunasan = (harian ?? []).reduce((t, x) => t + x.pelunasan, 0n);

  return (
    <Kartu className="mt-3" aria-label="Transaksi hari ini" judul="Transaksi hari ini"
      kanan={<Bantuan judul="Cara memakai">
        Daftar ini berisi semua nota hari ini, apa pun cara bayarnya; kartu Mutasi laci di atas hanya berisi uang tunai. Tekan Tunai, Transfer atau Tempo
        untuk menyaring menurut cara bayar, ketik di kotak cari, dan tekan judul kolom untuk mengurutkan. Nota dengan dua cara bayar muncul di kedua
        saringan, dan kolom Total selalu total notanya, bukan bagian per cara bayar; rinciannya ada di nota. Pindahan adalah pembayaran nota lama
        yang dipindahkan ke nota penggantinya saat Koreksi. Tekan nomor nota untuk membukanya. Nota yang diganti atau dibatalkan tampil redup dan
        tidak dijumlahkan.
      </Bantuan>}>
      {semuaNota ? null : <p className="ds-keterangan">Hanya nota yang Anda buat sendiri hari ini yang tampil.</p>}
      {galat ? <PesanInfo warna="kuning">{baris === null ? "Daftar nota tidak dapat dimuat" : "Daftar nota belum diperbarui"}: {galat}</PesanInfo> : null}
      {!galat && galatHarian ? (
        <PesanInfo warna="kuning">{harian === null ? "Angka per cara bayar tidak dapat dimuat" : "Angka per cara bayar belum diperbarui"}: {galatHarian}</PesanInfo>
      ) : null}
      {lihatLaporan && harian ? (
        <div role="group" aria-label="Penjualan hari ini per cara bayar" className="mb-3">
          <h3 className="mb-2 text-sm font-semibold">Penjualan hari ini per cara bayar</h3>
          <PetakAngka>
            <Petak label="Tunai"><span data-testid="harian-tunai">{rupiahBesar(angkaHarian("tunai"))}</span></Petak>
            <Petak label="Transfer"><span data-testid="harian-transfer">{rupiahBesar(angkaHarian("transfer"))}</span></Petak>
            <Petak label="Penjualan tempo (kredit)"><span data-testid="harian-tempo">{rupiahBesar(angkaHarian("tempo"))}</span></Petak>
            <Petak label="Pelunasan tempo (terpisah)"><span data-testid="harian-pelunasan">{rupiahBesar(pelunasan)}</span></Petak>
          </PetakAngka>
          <div className="mt-2">
            <Bantuan>
              Angka ini sama dengan laporan Penjualan harian untuk hari ini: pembayaran yang dicatat pada nota, dikurangi pengembalian. Tempo adalah
              penjualan yang belum dibayar saat nota dibuat. Pelunasan tempo adalah pembayaran utang pelanggan yang diterima hari ini, dihitung terpisah.
              Tunai di sini bisa berbeda dari "Penjualan tunai" di kartu laci: di laci, pengembalian tunai dicatat sebagai kas keluar.
            </Bantuan>
          </div>
        </div>
      ) : null}
      {baris === null && !galat ? <p className="ds-keterangan">Memuat…</p> : null}
      {baris === null ? null : (
        <>
          <div className="ds-chip-baris mb-2" role="group" aria-label="Saring cara bayar">
            <ChipSaring aktif={cara === null} jumlah={semuaBaris.length} onClick={() => setCara(null)}>Semua</ChipSaring>
            {CARA.filter((c) => c.kunci !== "pindahan" || (jumlahCara[c.kunci] ?? 0) > 0 || cara === c.kunci).map((c) => (
              <ChipSaring key={c.kunci} aktif={cara === c.kunci} jumlah={jumlahCara[c.kunci] ?? 0} onClick={() => setCara(cara === c.kunci ? null : c.kunci)}>{c.nama}</ChipSaring>
            ))}
          </div>
          <SaringDaftar nilai={cari} ubah={setCari} placeholder="Cari nomor nota, pelanggan, kasir, cara bayar, total" hasil={{ tampil: tampil.length, total: semuaBaris.length }} />
          {semuaBaris.length > 0 && !tampil.length ? <TidakCocok onHapus={() => { setCari(""); setCara(null); }} /> : null}
          {semuaBaris.length === 0 ? <p className="ds-keterangan p-3 text-center">Belum ada nota hari ini</p> : null}
          {tampil.length ? (
            <div className="overflow-x-auto">
              <table className="ds-tabel">
                <thead>
                  <tr>
                    <ThUrut kunci="waktu" urutan={urutan} ubah={setUrutan}>Waktu</ThUrut>
                    <ThUrut kunci="nota" urutan={urutan} ubah={setUrutan}>Nota</ThUrut>
                    <ThUrut kunci="pelanggan" urutan={urutan} ubah={setUrutan}>Pelanggan</ThUrut>
                    <ThUrut kunci="kasir" urutan={urutan} ubah={setUrutan}>Kasir</ThUrut>
                    <ThUrut kunci="cara" urutan={urutan} ubah={setUrutan}>Cara bayar</ThUrut>
                    <ThUrut kunci="total" urutan={urutan} ubah={setUrutan} kanan>Total</ThUrut>
                  </tr>
                </thead>
                <tbody>
                  {tampil.map((r) => {
                    const m = daftarMetode(r.metode);
                    const satu = m.length === 1 ? CARA.find((c) => c.kunci === m[0]) : undefined;
                    return (
                      <tr key={r.notaId} className={r.status === "aktif" ? undefined : "ds-baris-redup"} data-status={r.status} data-testid={`transaksi-${r.nomor}`}>
                        <td className="whitespace-nowrap">{jam(r.waktu)}</td>
                        <td>
                          <Link className="ds-tautan" to={`/riwayat?nota=${encodeURIComponent(r.nomor)}`}>{r.nomor}</Link>
                          {r.status === "diganti" ? <> <Lencana>Diganti</Lencana></> : null}
                          {r.status === "dibatalkan" ? <> <Lencana warna="merah">Dibatalkan</Lencana></> : null}
                        </td>
                        <td>{r.pembeliNama}</td>
                        <td>{r.kasirNama}</td>
                        <td>{m.length ? <Lencana warna={satu?.warna ?? "abu"}>{labelCara(r.metode)}</Lencana> : "-"}</td>
                        <td className="ds-angka-kolom">{rupiah(r.total)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr><td colSpan={5}>Jumlah {angka(aktif.length)} nota aktif yang tampil</td><td className="ds-angka-kolom" data-testid="jumlah-transaksi-tampil">{rupiah(jumlahAktif)}</td></tr>
                </tfoot>
              </table>
            </div>
          ) : null}
          {berakhir > 0 ? <p className="ds-keterangan mt-1">{angka(berakhir)} nota diganti atau dibatalkan tidak dijumlahkan.</p> : null}
          {penuh ? <p className="ds-keterangan mt-1">Menampilkan {angka(semuaBaris.length)} nota terbaru hari ini.</p> : null}
        </>
      )}
    </Kartu>
  );
}
