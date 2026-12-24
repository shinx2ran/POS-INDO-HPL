// The tab "Belum dibayar" of "Proyek & Komisi" for a kasir and a kasir_senior ([rev 3.54], decision 406, PLAN.md R2c; KomisiBelumDibayar): who is
// still owed commission in this store, newest nota first. "Bayar" is the dialog of the owner's "Saldo" with the drawer as the only place, and the
// same request store: an unanswered payment stays on this tab ("Pastikan pembayaran") until its outcome is known, also when he has left the
// list, and only that same request is sent again. A business is held (decision 401); a missing NIK or NPWP is typed in place.
import { useEffect, useState } from "react";
import type { BarisKomisiBelumDibayar } from "../data/jenis-laporan.ts";
import { adaTarifKomisi, pajakKomisiDari } from "../data/keranjang.ts";
import { NIAT_SALDO, tampilBayar } from "../data/kabar-komisi.ts";
import { rupiahBesar, tanggalTampil, tanggalWib } from "../data/waktu.ts";
import { TEKS_BADAN, TEKS_TANPA_IDENTITAS } from "../komponen/BayarKomisi.tsx";
import { DialogIdentitas } from "../komponen/IsiIdentitas.tsx";
import { KabarBayar, TEKS_PASTIKAN_DULU, useKabarBayar } from "../komponen/KabarBayar.tsx";
import { useBaca } from "../komponen/kirim.ts";
import { niatTersimpan, useNiat } from "../komponen/niat.ts";
import { PesanInfo, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";
import { type BarisBayarKomisi, DialogBayarKomisi, namaNiatSaldo } from "./KomisiSaldo.tsx";

/** The list is read this many at a time, every page until a short one. */
const HALAMAN = 100;

export function TabBelumDibayar() {
  const { adapter, tokoAktif, saya } = useApp();
  const baca = useBaca();
  const toko = tokoAktif!.toko.id;
  const [daftar, setDaftar] = useState<BarisKomisiBelumDibayar[] | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [adaPph, setAdaPph] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [versi, setVersi] = useState(0);
  const [bayar, setBayar] = useState<BarisBayarKomisi | null>(null);
  const [isi, setIsi] = useState<BarisKomisiBelumDibayar | null>(null);
  const niat = useNiat(toko, { simpan: NIAT_SALDO, tutupSetelahOk: "sampai-bersih" });
  const muatUlang = () => setVersi((v) => v + 1);
  /** closes the dialog of that person only: another one opened meanwhile stays, with what was typed in it (finding 55) */
  const tutupMilik = (penerimaId: string) => setBayar((x) => (x?.penerimaId === penerimaId ? null : x));
  const kabar = useKabarBayar(toko, niat, muatUlang, (nama) => tutupMilik(nama.slice(namaNiatSaldo("").length)));
  useEffect(() => {
    let batal = false;
    void (async () => {
      const h = await baca(async () => {
        const hasil: BarisKomisiBelumDibayar[] = [];
        for (;;) {
          const hal = await adapter.komisiBelumDibayar(toko, HALAMAN, hasil.length);
          hasil.push(...hal);
          if (hal.length < HALAMAN) return hasil;
        }
      });
      if (batal) return;
      if (h.ok) { setDaftar(h.nilai); setGalat(null); } else setGalat(h.pesan);
    })();
    return () => { batal = true; };
  }, [adapter, baca, toko, versi]);
  // whether the store withholds PPh 21 now: only then a NIK or NPWP is needed. An unread row says nothing; the database asks for it when he is paid.
  useEffect(() => {
    let batal = false;
    adapter.pajakKasir(toko).then((r) => { if (!batal) setAdaPph(adaTarifKomisi(pajakKomisiDari(r, tanggalWib(new Date())))); }).catch(() => undefined);
    return () => { batal = true; };
  }, [adapter, toko]);

  // the unanswered payments of people who are no longer on the list (that payment may be why)
  const ada = new Set((daftar ?? []).map((r) => namaNiatSaldo(r.penerimaId)));
  const beku = daftar === null ? [] : niatTersimpan(saya?.uid ?? "", toko, NIAT_SALDO).filter((x) => !ada.has(x.nama) && niat.tidakPasti(x.nama))
    .map((x) => ({ id: x.nama.slice(namaNiatSaldo("").length), nama: tampilBayar(x.tampil).nama }));
  const tombolBayar = (b: BarisBayarKomisi, teks: string) => <Tombol varian="kedua" className="px-2 py-0.5" onClick={() => { setInfo(null); kabar.bersihkan(); setBayar(b); }}>{teks}</Tombol>;
  const aksi = (r: BarisKomisiBelumDibayar) => {
    const b: BarisBayarKomisi = { tokoId: toko, penerimaId: r.penerimaId, nama: r.nama, saldo: r.saldo, identitasLengkap: r.identitasLengkap, terakhirBayarPada: r.terakhirBayarPada, terakhirBayarBruto: r.terakhirBayarBruto };
    if (niat.tidakPasti(namaNiatSaldo(r.penerimaId))) return tombolBayar(b, "Pastikan pembayaran");
    if (kabar.tertahan(r.penerimaId)) return <span className="text-amber-900">{TEKS_PASTIKAN_DULU}</span>;
    if (r.orangBadan === "badan") return <span className="text-slate-600">{TEKS_BADAN}</span>;
    if (!r.identitasLengkap && adaPph) {
      return (
        <span className="flex flex-wrap items-center gap-2 text-amber-900">
          <span>{TEKS_TANPA_IDENTITAS}</span>
          <Tombol varian="kedua" className="px-2 py-0.5" onClick={() => { setInfo(null); setIsi(r); }}>Isi NIK/NPWP</Tombol>
        </span>
      );
    }
    return tombolBayar(b, "Bayar");
  };
  return (
    <section aria-label="Komisi belum dibayar">
      {info ? <div className="mb-2"><PesanInfo warna="hijau">{info}</PesanInfo></div> : null}
      <KabarBayar k={kabar} />
      {galat ? <div className="mb-2 flex items-center gap-2"><PesanInfo warna="kuning">{galat}</PesanInfo><Tombol varian="kedua" onClick={muatUlang}>Coba lagi</Tombol></div> : null}
      {daftar ? (
        <div className="overflow-x-auto">
          <table className="w-full max-w-3xl bg-white text-sm" aria-label="Belum dibayar">
            <thead>
              <tr className="border-b text-left text-slate-500">
                <th className="px-1">Nama</th><th className="px-1 text-right">Belum dibayar</th><th className="px-3">Nota terakhir</th><th className="px-1"><span className="sr-only">Aksi</span></th>
              </tr>
            </thead>
            <tbody>
              {daftar.map((r) => (
                <tr key={r.penerimaId} className="border-b">
                  <td className="px-1 py-1">{r.nama}</td>
                  <td className="px-1 py-1 text-right tabular-nums">{rupiahBesar(r.saldo)}</td>
                  <td className="whitespace-nowrap px-3 py-1">{tanggalTampil(r.notaTerakhir)}</td>
                  <td className="px-1 py-1">{aksi(r)}</td>
                </tr>
              ))}
              {beku.map((x) => (
                <tr key={`beku-${x.id}`} className="border-b">
                  <td className="px-1 py-1">{x.nama}</td><td className="px-1 py-1 text-right">-</td><td className="px-3 py-1">-</td>
                  <td className="px-1 py-1">{tombolBayar({ tokoId: toko, penerimaId: x.id, nama: x.nama, saldo: 0n, identitasLengkap: true }, "Pastikan pembayaran")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!daftar.length && !beku.length ? <p className="p-4 text-center text-slate-500">Semua tukang sudah dibayar</p> : null}
        </div>
      ) : galat ? null : <p className="text-sm text-slate-500">Memuat…</p>}
      {bayar ? <DialogBayarKomisi key={bayar.penerimaId} hanyaLaci baris={bayar} niat={niat} tutup={() => setBayar(null)} muatUlang={muatUlang} selesai={(teks) => { tutupMilik(bayar.penerimaId); setInfo(teks); }} /> : null}
      {isi ? (
        <DialogIdentitas toko={toko} pelangganId={isi.penerimaId} nama={isi.nama} batal={() => setIsi(null)} berhasil={() => setIsi(null)}
          tersimpan={() => { const id = isi.penerimaId; setDaftar((d) => d && d.map((x) => (x.penerimaId === id ? { ...x, identitasLengkap: true } : x))); }} />
      ) : null}
    </section>
  );
}
