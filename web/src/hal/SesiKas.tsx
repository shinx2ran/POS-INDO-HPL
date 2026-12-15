// Sesi kas (owner only, display only; decision 296, SesiKasTutup and MutasiSesiKas): the closed cash-drawer sessions of the store in the top bar
// over a date range, newest closing first, with who opened and closed, the float, what the drawer should hold, what was counted and the
// difference (a shortage and a surplus each in words as well as colour). A session opens its detail: the sums by kind and the drawer rows,
// with a check that the float plus the rows read equals the stored expected amount. Nothing here writes; the other store's sessions are
// never read (the screen is keyed by the store, a switch reopens it empty).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MutasiSesiKasBaris, SesiKasTutup } from "../data/jenis.ts";
import { rentangWib } from "../data/log-audit.ts";
import { bidangTanggal, saring } from "../data/saring.ts";
import { jumlahSesi, labelJenisKas, type KeadaanSelisih, periksaSesi, selisihTampil } from "../data/sesi-kas.ts";
import { rupiah, tanggalTampil, tanggalWib, waktuTampil } from "../data/waktu.ts";
import { useBaca } from "../komponen/kirim.ts";
import { SaringDaftar, TidakCocok } from "../komponen/SaringDaftar.tsx";
import { Judul, PesanInfo, Tombol } from "../komponen/umum.tsx";
import { useNamaAnggota } from "../komponen/useNamaAnggota.ts";
import { useApp } from "../konteks.tsx";

/** Sessions asked per read (the first page and each "Muat lagi"). */
export const HALAMAN_SESI = 100;
/** The most drawer rows the detail's read brings (the read's limit); a session with that many rows cannot be checked. */
export const BATAS_BARIS_SESI = 2000;

const WARNA_SELISIH: Record<KeadaanSelisih, string> = { pas: "", tidak_ada: "", kurang: "font-semibold text-red-700", lebih: "font-semibold text-blue-800" };

/** [rev 3.38] A session closed automatically (the next opening of the drawer) was never counted: its counted amount and difference are not 0. */
const TEKS_OTOMATIS = "Ditutup otomatis, tidak dihitung";
const TEKS_TIDAK_DIHITUNG = "Tidak dihitung";

function Selisih({ nilai, otomatis = false }: { nilai: number | null; otomatis?: boolean }) {
  if (otomatis) return <span data-keadaan="tidak_dihitung" className="text-slate-600">{TEKS_TIDAK_DIHITUNG}</span>;
  const s = selisihTampil(nilai, rupiah);
  return <span data-keadaan={s.jenis} className={WARNA_SELISIH[s.jenis]}>{s.teks}</span>;
}

export function SesiKas() {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  if (tokoAktif.peran !== "pemilik") return <PesanInfo warna="kuning">Sesi kas hanya untuk pemilik.</PesanInfo>;
  return <SesiKasToko key={tokoAktif.toko.id} toko={tokoAktif.toko.id} />;
}

function SesiKasToko({ toko }: { toko: string }) {
  const { adapter } = useApp();
  const baca = useBaca();
  const namaDari = useNamaAnggota(toko);
  // the default range: the last 30 days in WIB, today included
  const [dari, setDari] = useState(() => tanggalWib(new Date(Date.now() - 29 * 86_400_000)));
  const [sampai, setSampai] = useState(() => tanggalWib(new Date()));
  const [cari, setCari] = useState("");
  const [hanyaSelisih, setHanyaSelisih] = useState(false);
  const [baris, setBaris] = useState<SesiKasTutup[] | null>(null);
  const [adaLagi, setAdaLagi] = useState(false);
  const [pesan, setPesan] = useState<string | null>(null);
  const [memuatLagi, setMemuatLagi] = useState(false);
  const [dibuka, setDibuka] = useState<string | null>(null);
  // every read takes a number; only the newest request's answer counts (a slower, older one can neither replace nor extend the rows)
  const minta = useRef(0);

  const muat = useCallback(async () => {
    const n = ++minta.current;
    setMemuatLagi(false);
    setAdaLagi(false);
    setDibuka(null);
    const r = rentangWib(dari, sampai);
    if (!r.ok) { setBaris(null); setPesan(r.pesan); return; }
    setPesan(null);
    const h = await baca(() => adapter.sesiKasTutup(toko, dari, sampai, HALAMAN_SESI, 0));
    if (n !== minta.current) return;
    if (h.ok) { setBaris(h.nilai); setAdaLagi(h.nilai.length >= HALAMAN_SESI); }
    else { setBaris(null); setPesan(h.pesan); }
  }, [adapter, baca, toko, dari, sampai]);
  useEffect(() => { void muat(); }, [muat]);

  const muatLagi = async () => {
    if (!baris || memuatLagi) return;
    const n = minta.current;
    setMemuatLagi(true);
    const h = await baca(() => adapter.sesiKasTutup(toko, dari, sampai, HALAMAN_SESI, baris.length));
    if (n !== minta.current) return;
    setMemuatLagi(false);
    if (!h.ok) { setPesan(h.pesan); return; }
    setPesan(null);
    // a session that shifted into this page because another closed meanwhile must not show twice
    setBaris((lama) => {
      const ada = new Set((lama ?? []).map((x) => x.sesiKasId));
      return [...(lama ?? []), ...h.nilai.filter((x) => !ada.has(x.sesiKasId))];
    });
    setAdaLagi(h.nilai.length >= HALAMAN_SESI);
  };

  const tampil = useMemo(() => saring((baris ?? []).filter((s) => !hanyaSelisih || (s.selisih !== null && s.selisih !== 0)), cari, (s) => [
    ...bidangTanggal(s.tanggal), namaDari(s.dibukaOleh), namaDari(s.ditutupOleh), s.catatanTutup, s.modalAwal, s.uangSeharusnya, s.uangDihitung, s.selisih,
    waktuTampil(s.dibukaPada), waktuTampil(s.ditutupPada), s.tutupOtomatis ? TEKS_OTOMATIS : null,
  ]), [baris, hanyaSelisih, cari, namaDari]);
  const jumlah = jumlahSesi(tampil);
  const terpilih = dibuka ? (baris ?? []).find((s) => s.sesiKasId === dibuka) ?? null : null;

  return (
    <div className="max-w-6xl">
      <Judul kanan={<Tombol varian="kedua" onClick={() => void muat()}>Muat ulang</Tombol>}>Sesi kas</Judul>
      <SaringDaftar nilai={cari} ubah={setCari} placeholder="Cari tanggal, petugas, catatan, jumlah"
        tanggal={{ dari, sampai, ubahDari: setDari, ubahSampai: setSampai }}
        aktifLain={hanyaSelisih} hasil={{ tampil: tampil.length, total: baris?.length ?? 0 }}
        catatan={adaLagi && (cari.trim() || hanyaSelisih) ? `Mencari di ${baris?.length ?? 0} baris yang sudah dimuat` : null}
        ekstra={
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={hanyaSelisih} onChange={(e) => setHanyaSelisih(e.target.checked)} />
            Hanya yang ada selisih
          </label>
        } />
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      <div className="overflow-x-auto rounded bg-white">
        <table className="tabel-daftar w-full text-sm" aria-label="Daftar sesi kas">
          <thead>
            <tr className="border-b text-left">
              <th>Tanggal</th><th>Dibuka</th><th>Ditutup</th><th className="text-right">Modal awal</th><th className="text-right">Seharusnya</th>
              <th className="text-right">Dihitung</th><th className="text-right">Selisih</th><th>Catatan</th><th />
            </tr>
          </thead>
          <tbody>
            {tampil.map((s) => (
              <tr key={s.sesiKasId} className="border-b" data-testid={`sesi-${s.sesiKasId}`}>
                <td className="whitespace-nowrap">{tanggalTampil(s.tanggal)}</td>
                <td>{namaDari(s.dibukaOleh)}<div className="text-xs text-slate-600">{waktuTampil(s.dibukaPada)}</div></td>
                <td>{namaDari(s.ditutupOleh)}<div className="text-xs text-slate-600">{waktuTampil(s.ditutupPada)}</div>
                  {s.tutupOtomatis ? <div className="text-xs font-semibold text-amber-800" data-testid="tutup-otomatis">{TEKS_OTOMATIS}</div> : null}</td>
                <td className="whitespace-nowrap text-right">{rupiah(s.modalAwal)}</td>
                <td className="whitespace-nowrap text-right">{rupiah(s.uangSeharusnya)}</td>
                <td className="whitespace-nowrap text-right">{s.tutupOtomatis ? TEKS_TIDAK_DIHITUNG : rupiah(s.uangDihitung)}</td>
                <td className="whitespace-nowrap text-right"><Selisih nilai={s.selisih} otomatis={s.tutupOtomatis} /></td>
                <td>{s.catatanTutup}</td>
                <td><Tombol varian="kedua" aria-label={`Rincian sesi ${tanggalTampil(s.tanggal)} ${waktuTampil(s.dibukaPada)}`} onClick={() => setDibuka(s.sesiKasId)}>Rincian</Tombol></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {tampil.length ? (
        <p className="mt-1 text-right text-sm" data-testid="jumlah-sesi">
          {jumlah.sesi} sesi · Kurang {rupiah(jumlah.kurang)} · Lebih {rupiah(jumlah.lebih)}
          {adaLagi ? " · hanya dari baris yang dimuat" : ""}
        </p>
      ) : null}
      {baris?.length === 0 ? <p className="text-slate-400">Tidak ada sesi kas yang sudah ditutup pada rentang tanggal ini</p> : null}
      {!!baris?.length && !tampil.length ? <TidakCocok onHapus={() => { setCari(""); setHanyaSelisih(false); }} /> : null}
      {adaLagi ? <div className="mt-2"><Tombol varian="kedua" disabled={memuatLagi} onClick={() => void muatLagi()}>Muat lagi</Tombol></div> : null}
      {terpilih ? <DetailSesi toko={toko} sesi={terpilih} namaDari={namaDari} tutup={() => setDibuka(null)} /> : null}
    </div>
  );
}

/** The detail of one session: the sums by kind (as stored) and the drawer rows read, with the check float + rows = expected. */
function DetailSesi({ toko, sesi, namaDari, tutup }: { toko: string; sesi: SesiKasTutup; namaDari: (uid: string | null | undefined) => string; tutup: () => void }) {
  const { adapter } = useApp();
  const baca = useBaca();
  const [baris, setBaris] = useState<MutasiSesiKasBaris[] | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  useEffect(() => {
    let batal = false;
    setBaris(null);
    setPesan(null);
    void baca(() => adapter.mutasiSesiKas(toko, sesi.sesiKasId)).then((h) => {
      if (batal) return;
      if (h.ok) setBaris(h.nilai); else setPesan(h.pesan);
    });
    return () => { batal = true; };
  }, [adapter, baca, toko, sesi.sesiKasId]);
  const cek = baris ? periksaSesi(sesi.modalAwal, sesi.uangSeharusnya, baris) : null;
  const terpotong = !!baris && baris.length >= BATAS_BARIS_SESI;
  const jenis: [string, number][] = [
    ["Penjualan tunai", sesi.penjualanTunai], ["Pelunasan", sesi.pelunasan], ["Kas masuk", sesi.kasMasuk], ["Kas keluar", sesi.kasKeluar], ["Setor bank", sesi.setorBank],
    // [rev 3.49] (decision 340) the net transfers with the office cash, shown when there were any
    ...(sesi.pindah ? [["Pindah kas kantor", sesi.pindah] as [string, number]] : []),
  ];
  return (
    <div role="dialog" aria-label="Rincian sesi kas" className="dialog-latar fixed inset-0 z-30 flex justify-end bg-black/30">
      <div className="dialog-panel-sisi flex h-full w-full max-w-xl flex-col gap-2 overflow-auto bg-white p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Sesi kas {tanggalTampil(sesi.tanggal)}</h2>
          <Tombol varian="kedua" onClick={tutup}>Tutup</Tombol>
        </div>
        <div className="text-sm">
          <div>Dibuka {namaDari(sesi.dibukaOleh)}, {waktuTampil(sesi.dibukaPada)}</div>
          <div>Ditutup {namaDari(sesi.ditutupOleh)}, {waktuTampil(sesi.ditutupPada)}</div>
          {sesi.tutupOtomatis ? <div className="font-semibold text-amber-800">{TEKS_OTOMATIS}</div> : null}
          {sesi.catatanTutup ? <div>Catatan: {sesi.catatanTutup}</div> : null}
        </div>
        <div className="grid grid-cols-2 gap-1 text-sm" aria-label="Jumlah per jenis">
          <div>Modal awal <b>{rupiah(sesi.modalAwal)}</b></div>
          {jenis.map(([nama, nilai]) => <div key={nama}>{nama} <b>{rupiah(nilai)}</b></div>)}
          <div>Seharusnya <b>{rupiah(sesi.uangSeharusnya)}</b></div>
          <div>Dihitung <b>{sesi.tutupOtomatis ? TEKS_TIDAK_DIHITUNG : rupiah(sesi.uangDihitung)}</b></div>
          <div>Selisih <b><Selisih nilai={sesi.selisih} otomatis={sesi.tutupOtomatis} /></b></div>
        </div>
        {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
        {baris === null && !pesan ? <p className="text-slate-500">Memuat…</p> : null}
        {cek ? (
          cek.cocok && !terpotong
            ? <div data-testid="cek-sesi"><PesanInfo warna="hijau">Modal awal {rupiah(sesi.modalAwal)} + jumlah baris {rupiah(cek.dihitung - sesi.modalAwal)} = {rupiah(cek.dihitung)}, sama dengan uang seharusnya.</PesanInfo></div>
            : <div data-testid="cek-sesi"><PesanInfo warna="kuning">
              {terpotong ? `Hanya ${BATAS_BARIS_SESI} baris pertama yang dibaca, jadi jumlahnya tidak bisa diperiksa. ` : ""}
              {cek.cocok ? "" : <>Jumlah baris tidak sama dengan uang seharusnya. Modal awal + baris = {rupiah(cek.dihitung)}, uang seharusnya {rupiah(sesi.uangSeharusnya)} (beda {rupiah(cek.beda)}).</>}
            </PesanInfo></div>
        ) : null}
        {baris ? (
          <div className="overflow-x-auto">
            <table className="tabel-daftar w-full text-sm" aria-label="Baris laci">
              <thead><tr className="border-b text-left"><th>Waktu</th><th>Jenis</th><th className="text-right">Jumlah</th><th>Catatan</th><th>Oleh</th><th>Nota</th></tr></thead>
              <tbody>
                {baris.map((m) => (
                  <tr key={m.id} className="border-b">
                    <td className="whitespace-nowrap">{waktuTampil(m.waktu)}</td>
                    <td>{labelJenisKas(m.jenis, m.jumlah)}</td>
                    <td className="whitespace-nowrap text-right">{rupiah(m.jumlah)}</td>
                    <td>{m.catatan}</td>
                    <td>{namaDari(m.dibuatOleh)}</td>
                    <td className="whitespace-nowrap">{m.notaNomor}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!baris.length ? <p className="text-slate-400">Tidak ada baris laci pada sesi ini</p> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
