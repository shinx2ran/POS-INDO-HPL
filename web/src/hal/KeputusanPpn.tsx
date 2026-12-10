// Keputusan PPN masukan (owner only; putuskan_ppn_masukan, 4.6, and the reads PerluKeputusanPpn, LaporanKeputusanPpn, PpnMasukan): the purchases
// and freight bills whose input PPN waits for the owner's decision, and the decisions already made, each with its undo. Every amount, every
// status and the reason a document is on the list come from the reads as they are; the database decides what a decision may be and how much.
import { useCallback, useEffect, useRef, useState } from "react";
import type { BarisKeputusanPpn, BarisPerluKeputusan } from "../data/jenis-laporan.ts";
import { labelKeputusanPpn } from "../data/label-laporan.ts";
import { type DokumenPpn, type JenisKeputusan, jenisUntuk, keputusanAktif, NAMA_DOKUMEN, sebabPerlu, TEKS_KEPUTUSAN } from "../data/ppn-keputusan.ts";
import { rupiah, rupiahBesar, tanggalTampil, tanggalWib } from "../data/waktu.ts";
import { useBaca } from "../komponen/kirim.ts";
import { niatTersimpan } from "../komponen/niat.ts";
import { useLayarTerkunci } from "../komponen/useLayarTerkunci.ts";
import { PutuskanPpn, type TampilPutuskan } from "../komponen/PutuskanPpn.tsx";
import { Judul, PesanInfo, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

/** Decisions asked per read, and at most this many reads (the history is read to its end so that an undone decision is known to be undone). */
export const HALAMAN_KEPUTUSAN = 200;
const HALAMAN_MAKS = 10;
/** The reads of the PPN report that add the DPP and the faktur's PPN to the list: a page of this size, at most this many pages. */
const HALAMAN_PPN = 500;
const HALAMAN_PPN_MAKS = 4;

interface Tambahan { dppFaktur: bigint | null; ppnFaktur: bigint | null }
/** The form being open: the document, the kind of decision, and for an undo the decision. */
interface Isian { dokumen: DokumenPpn; jenis: JenisKeputusan; keputusan: { id: string; jenis: string } | null }

export function KeputusanPpn() {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  if (tokoAktif.peran !== "pemilik") return <PesanInfo warna="kuning">Keputusan PPN masukan hanya untuk pemilik.</PesanInfo>;
  return <KeputusanToko key={tokoAktif.toko.id} toko={tokoAktif.toko.id} />;
}

const kunciDok = (jenis: string, id: string) => `${jenis}:${id}`;
/** The floor of the active-decision lookup: before the app's first day, whatever the history filter says. */
const DARI_DASAR = "2026-01-01";
const SIMPAN = "ppn-keputusan";
const BELUM_PASTI = "Keputusan dokumen ini tidak bisa dipastikan. Muat ulang.";

function KeputusanToko({ toko }: { toko: string }) {
  const { adapter, saya } = useApp();
  const baca = useBaca();
  const hari = tanggalWib(new Date());
  const [dari, setDari] = useState(DARI_DASAR);
  const [perlu, setPerlu] = useState<BarisPerluKeputusan[] | null>(null);
  /** every decision since the floor: the active decisions are found in it, and the history shows the part from `dari` */
  const [riwayat, setRiwayat] = useState<BarisKeputusanPpn[]>([]);
  /** whether the decisions were read to their end: only then is "this document has no active decision" known */
  const [pasti, setPasti] = useState(false);
  const [tambahan, setTambahan] = useState<Map<string, Tambahan>>(new Map());
  const [terpotong, setTerpotong] = useState(false);
  const [pesan, setPesan] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  // an intent left unsettled (an outcome not known, or an answer that came while the screen was away) is settled first: its form opens by itself
  const tersimpan = (): Isian | null => {
    for (const e of niatTersimpan(saya?.uid ?? "", toko, SIMPAN)) {
      const t = e.tampil as TampilPutuskan | undefined;
      if (t?.dokumen && t.jenis) return { dokumen: t.dokumen, jenis: t.jenis, keputusan: t.keputusan ?? null };
    }
    return null;
  };
  // not while the screen lock shows: the form would sit under it; it opens once the screen is unlocked
  const terkunci = useLayarTerkunci(saya?.uid ?? null);
  const [isian, setIsian] = useState<Isian | null>(null);
  useEffect(() => { if (!terkunci) setIsian((cur) => cur ?? tersimpan()); }, [terkunci]);   // eslint-disable-line react-hooks/exhaustive-deps
  const minta = useRef(0);
  /** An answer waiting for the newest reload that started after it, and the newest reload's outcome (which load it was, what it read). */
  const [jawab, setJawab] = useState<{ n: number; id: string | null; jenis: JenisKeputusan; dokumen: DokumenPpn; jumlah: number | null } | null>(null);
  const [hasilMuat, setHasilMuat] = useState<{ n: number; hasil: { semua: BarisKeputusanPpn[]; pasti: boolean } | "gagal" } | null>(null);

  /** The fresh decisions; "gagal" when a read failed (what the screen shows is then not known to be current); null when a newer reload took over. */
  const muatIsi = useCallback(async (n: number): Promise<{ semua: BarisKeputusanPpn[]; pasti: boolean } | "gagal" | null> => {
    setPesan(null);
    const [p, r] = await Promise.all([
      baca(() => adapter.perluKeputusanPpn(toko)),
      baca(async () => {
        const semua: BarisKeputusanPpn[] = [];
        for (let i = 0; i < HALAMAN_MAKS; i++) {
          const h = await adapter.laporanKeputusanPpn(toko, { dari: DARI_DASAR, sampai: hari }, HALAMAN_KEPUTUSAN, semua.length);
          semua.push(...h);
          if (h.length < HALAMAN_KEPUTUSAN) return { semua, terpotong: false };
        }
        return { semua, terpotong: true };
      }),
    ]);
    if (n !== minta.current) return null;
    if (!p.ok) {
      // nothing stale stays after a failed read
      setPerlu(null); setRiwayat([]); setPasti(false); setTerpotong(false); setTambahan(new Map());
      setPesan(p.pesan);
      return "gagal";
    }
    setPerlu(p.nilai);
    if (!r.ok) { setRiwayat([]); setPasti(false); setTerpotong(false); setPesan(r.pesan); } else {
      setRiwayat(r.nilai.semua);
      setTerpotong(r.nilai.terpotong);
      setPasti(!r.nilai.terpotong);
    }
    // the DPP and the faktur's PPN of those documents, from the PPN report: a help, so a failed read only leaves them out
    const tgl = p.nilai.map((x) => x.tanggalNota).sort();
    if (tgl.length === 0) setTambahan(new Map());
    else {
      const t = await baca(async () => {
        const peta = new Map<string, Tambahan>();
        for (let i = 0; i < HALAMAN_PPN_MAKS; i++) {
          const h = await adapter.ppnMasukan(toko, { dari: tgl[0]!, sampai: tgl[tgl.length - 1]! }, HALAMAN_PPN, i * HALAMAN_PPN);
          for (const x of h) peta.set(kunciDok(x.jenisDokumen, x.dokumenId), { dppFaktur: x.dppFaktur, ppnFaktur: x.ppnFaktur });
          if (h.length < HALAMAN_PPN) break;
        }
        return peta;
      });
      if (n !== minta.current) return null;
      setTambahan(t.ok ? t.nilai : new Map());
    }
    return r.ok ? { semua: r.nilai.semua, pasti: !r.nilai.terpotong } : "gagal";
  }, [adapter, baca, toko, hari]);
  /** A reload; only the newest one reports (an older one that a newer took over is "not known" and says nothing). */
  const muat = useCallback(async () => {
    const n = ++minta.current;
    const h = await muatIsi(n);
    if (h !== null && n === minta.current) setHasilMuat({ n, hasil: h });
  }, [muatIsi]);
  useEffect(() => { void muat(); }, [muat]);
  // the line for an answer is decided only when a reload that began after it has arrived: never from a load that was taken over
  useEffect(() => {
    if (!jawab || !hasilMuat || hasilMuat.n < jawab.n) return;
    const { hasil } = hasilMuat;
    const { dokumen: d, jenis, id, jumlah } = jawab;
    const akhir = jenis === "dibebankan" ? "dibebankan ke biaya" : jenis === "dikreditkan" ? "dikreditkan" : "dikembalikan seperti sebelum diputuskan";
    if (hasil === "gagal" || (jenis !== "pembalikan" && !hasil.pasti)) setInfo("Jawaban diterima, tetapi daftar tidak bisa dimuat ulang. Tekan Muat ulang untuk memastikan keputusan yang berlaku.");
    else if (jenis !== "pembalikan" && id && keputusanAktif(hasil.semua).get(d.dokumenId)?.keputusanId !== id) {
      // a decision answered but no longer the active one of its document (undone meanwhile): not reported as recorded
      setInfo("Keputusan itu sudah dibatalkan. Tidak ada keputusan yang berlaku untuk dokumen ini.");
    } else setInfo(`Keputusan dicatat: PPN masukan ${NAMA_DOKUMEN[d.jenisDokumen]} ${d.nomor} ${akhir}${jumlah !== null ? `, sebesar ${rupiah(jumlah)}` : ""}`);
    setJawab(null);
    // another unsettled intent, if any, comes next
    if (!terkunci) setIsian((cur) => cur ?? tersimpan());
  }, [jawab, hasilMuat]);   // eslint-disable-line react-hooks/exhaustive-deps

  const aktif = pasti ? keputusanAktif(riwayat) : new Map<string, BarisKeputusanPpn>();
  const dibalik = new Set(riwayat.map((r) => r.membalikKeputusanId).filter((x): x is string => !!x));
  const tampilRiwayat = riwayat.filter((k) => k.tanggal >= dari);
  const dokumenDari = (r: { jenisDokumen: string; dokumenId: string; nomor: string; supplierNama: string }): DokumenPpn =>
    ({ jenisDokumen: r.jenisDokumen === "ongkir" ? "ongkir" : "pembelian", dokumenId: r.dokumenId, nomor: r.nomor, supplierNama: r.supplierNama });
  const buka = (x: Isian) => { setInfo(null); setIsian(x); };
  const batalkan = (k: BarisKeputusanPpn) => buka({ dokumen: dokumenDari(k), jenis: "pembalikan", keputusan: { id: k.keputusanId, jenis: k.jenis } });

  return (
    <div className="max-w-6xl">
      <Judul kanan={<Tombol varian="kedua" onClick={() => void muat()}>Muat ulang</Tombol>}>Keputusan PPN masukan</Judul>
      <p className="mb-2 text-sm text-slate-600">PPN masukan pembelian dan tagihan ongkir yang menunggu keputusan Anda: dibebankan ke biaya, atau dikreditkan. Angka dan statusnya dari database; di sini Anda hanya memutuskan.</p>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {info ? <PesanInfo warna="hijau">{info}</PesanInfo> : null}

      <h2 className="mb-1 mt-3 font-bold">Perlu keputusan</h2>
      <div className="overflow-x-auto rounded bg-white">
        <table className="tabel-daftar w-full text-sm" aria-label="Dokumen perlu keputusan PPN">
          <thead><tr className="border-b text-left"><th>Dokumen</th><th>Supplier</th><th>Nomor</th><th>Tanggal nota</th><th className="text-right">DPP faktur</th><th className="text-right">PPN faktur</th><th className="text-right">PPN dokumen</th><th>Dapat dikreditkan</th><th>Faktur</th><th>Sebab</th><th /></tr></thead>
          <tbody>
            {(perlu ?? []).map((r) => {
              const dok = dokumenDari({ jenisDokumen: r.jenisDokumen, dokumenId: r.dokumenId, nomor: r.nomor, supplierNama: r.supplierNama });
              const a = aktif.get(r.dokumenId) ?? null;
              const t = tambahan.get(kunciDok(r.jenisDokumen, r.dokumenId));
              const jenis = jenisUntuk(r);
              return (
                <tr key={kunciDok(r.jenisDokumen, r.dokumenId)} className="border-b align-top" data-testid={`perlu-${r.dokumenId}`}>
                  <td>{NAMA_DOKUMEN[dok.jenisDokumen]}</td>
                  <td>{r.supplierNama}</td>
                  <td className="whitespace-nowrap font-mono">{r.nomor}</td>
                  <td className="whitespace-nowrap">{tanggalTampil(r.tanggalNota)}</td>
                  <td className="whitespace-nowrap text-right">{t ? rupiahBesar(t.dppFaktur) : "-"}</td>
                  <td className="whitespace-nowrap text-right">{t ? rupiahBesar(t.ppnFaktur) : "-"}</td>
                  <td className="whitespace-nowrap text-right">{rupiahBesar(r.ppn)}</td>
                  <td>{r.ppnDapatDikreditkan ? "Ya" : "Tidak"}</td>
                  <td>{r.fakturDiterima ? <><span className="font-mono">{r.nomorFaktur}</span>{r.tanggalFaktur ? <> · {tanggalTampil(r.tanggalFaktur)}</> : null}</> : <span className="text-slate-500">Belum diterima</span>}</td>
                  <td>{sebabPerlu(r, a)}</td>
                  <td>
                    {!pasti
                      ? <span className="text-xs text-amber-800">{BELUM_PASTI}</span>
                      : a
                      ? <Tombol varian="kedua" aria-label={`${TEKS_KEPUTUSAN.pembalikan.tombol} ${r.nomor}`} onClick={() => batalkan(a)}>{TEKS_KEPUTUSAN.pembalikan.tombol}</Tombol>
                      : <Tombol varian="kedua" aria-label={`${TEKS_KEPUTUSAN[jenis].tombol} ${r.nomor}`} onClick={() => buka({ dokumen: dok, jenis, keputusan: null })}>{TEKS_KEPUTUSAN[jenis].tombol}</Tombol>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {perlu?.length === 0 ? <p className="p-4 text-center text-slate-400">Tidak ada dokumen yang perlu keputusan</p> : null}

      <h2 className="mb-1 mt-4 font-bold">Keputusan yang sudah dibuat</h2>
      <label className="mb-2 flex items-center gap-2 text-sm">Dari tanggal
        <input type="date" aria-label="Keputusan dari tanggal" className="rounded border border-slate-300 px-2 py-1" value={dari} min={DARI_DASAR} max={hari} onChange={(e) => { if (e.target.value) setDari(e.target.value); }} />
      </label>
      {terpotong ? <PesanInfo warna="kuning">Daftar dibatasi: keputusan yang terbaru tidak ikut terbaca.</PesanInfo> : null}
      <div className="overflow-x-auto rounded bg-white">
        <table className="tabel-daftar w-full text-sm" aria-label="Daftar keputusan PPN masukan">
          <thead><tr className="border-b text-left"><th>Tanggal</th><th>Dokumen</th><th>Supplier</th><th>Nomor</th><th>Keputusan</th><th className="text-right">Jumlah</th><th className="text-right">Biaya</th><th>Alasan</th><th>Oleh</th><th>Keadaan</th><th /></tr></thead>
          <tbody>
            {[...tampilRiwayat].reverse().map((k) => {
              const berlaku = aktif.get(k.dokumenId)?.keputusanId === k.keputusanId;
              return (
                <tr key={k.keputusanId} className="border-b align-top" data-testid={`keputusan-${k.keputusanId}`}>
                  <td className="whitespace-nowrap">{tanggalTampil(k.tanggal)}</td>
                  <td>{NAMA_DOKUMEN[k.jenisDokumen === "ongkir" ? "ongkir" : "pembelian"]}</td>
                  <td>{k.supplierNama}</td>
                  <td className="whitespace-nowrap font-mono">{k.nomor}</td>
                  <td>{labelKeputusanPpn(k.jenis)}</td>
                  <td className="whitespace-nowrap text-right">{rupiahBesar(k.jumlah)}</td>
                  <td className="whitespace-nowrap text-right">{rupiahBesar(k.biaya)}</td>
                  <td>{k.alasan}</td>
                  <td>{k.dibuatOleh}</td>
                  <td>{k.jenis === "pembalikan" ? "Membalik keputusan" : berlaku ? "Berlaku" : dibalik.has(k.keputusanId) ? "Dibatalkan" : "Tidak berlaku"}</td>
                  <td>{berlaku ? <Tombol varian="kedua" aria-label={`${TEKS_KEPUTUSAN.pembalikan.tombol} ${k.nomor}`} onClick={() => batalkan(k)}>{TEKS_KEPUTUSAN.pembalikan.tombol}</Tombol> : null}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {tampilRiwayat.length === 0 && perlu !== null && pasti ? <p className="p-4 text-center text-slate-400">Belum ada keputusan PPN masukan</p> : null}

      {isian ? (
        <PutuskanPpn key={`${isian.dokumen.jenisDokumen}-${isian.dokumen.dokumenId}-${isian.jenis}-${isian.keputusan?.id ?? ""}`} toko={toko} dokumen={isian.dokumen} jenis={isian.jenis}
          keputusan={isian.keputusan} onTutup={() => setIsian(null)}
          onSelesai={(j, d, jenis) => {
            setIsian(null);
            const x = (j.data as { keputusan_ppn_masukan?: { id: string; jumlah: number } } | undefined)?.keputusan_ppn_masukan;
            setInfo(null);
            void muat();
            setJawab({ n: minta.current, id: x?.id ?? null, jenis, dokumen: d, jumlah: x?.jumlah ?? null });
          }} />
      ) : null}
    </div>
  );
}
