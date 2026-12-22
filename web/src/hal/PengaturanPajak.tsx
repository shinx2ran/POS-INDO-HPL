// [rev 3.23] (decision 293) Pengaturan pajak: the owner sees the store's tax settings (newest effective date first, the one in force today marked) and adds a
// new one with a date, PKP or not, and a note. The rows are append-only: a new row carries every other parameter forward from the row in force on its date
// (data/pengaturan.ts muatanPajak), so adding one never resets a parameter silently, and a mistake is corrected by adding another row. A confirmation names
// the store and says what its notas will be computed as from the date. A refusal keeps what was typed; no connection keeps it too.
import type { Jawaban } from "@pos/kontrak";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { PengaturanPajakBaris } from "../data/jenis.ts";
import { kunciBaru } from "../data/kirim.ts";
import { bpDariTeks, contohPph, daftarPajak, dasarDariTeks, type FormPajak, formPajakKosong, isianKomisiForm, muatanPajak, selisihPenuhForm, type StatusPajak, teksKomisiPph, teksKonfirmasiPajak, teksPpn } from "../data/pengaturan.ts";
import { tanggalTampil, tanggalWib } from "../data/waktu.ts";
import { Konfirmasi } from "../komponen/Konfirmasi.tsx";
import { useBaca, useKirim } from "../komponen/kirim.ts";
import { Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

const kotak = "rounded border border-slate-300 px-2 py-1";
const LENCANA: Record<StatusPajak, { teks: string; kelas: string } | null> = {
  berlaku: { teks: "Berlaku sekarang", kelas: "bg-green-100 text-green-900" },
  akan: { teks: "Akan berlaku", kelas: "bg-blue-100 text-blue-900" },
  diganti: { teks: "Diganti", kelas: "bg-slate-200 text-slate-700" },
  lalu: null,
};

export function PengaturanPajak() {
  const { tokoAktif } = useApp();
  const toko = tokoAktif?.toko ?? null;
  if (!toko) return null;
  if (tokoAktif?.peran !== "pemilik") return <PesanInfo warna="kuning">Hanya pemilik yang boleh mengubah pengaturan pajak.</PesanInfo>;
  // a fresh screen for each store (the two stores never mix)
  return <IsiPajak key={toko.id} tokoId={toko.id} namaToko={toko.nama} />;
}

function IsiPajak({ tokoId, namaToko }: { tokoId: string; namaToko: string }) {
  const { adapter } = useApp();
  const baca = useBaca();
  const kirim = useKirim();
  const [daftar, setDaftar] = useState<PengaturanPajakBaris[] | null>(null);
  const [gagalMuat, setGagalMuat] = useState<string | null>(null);
  const [f, setF] = useState<FormPajak>(formPajakKosong);
  const [konfirmasi, setKonfirmasi] = useState(false);
  const [sibuk, setSibuk] = useState(false);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [info, setInfo] = useState<{ teks: string; warna: "hijau" | "kuning" } | null>(null);
  const hari = tanggalWib(new Date());

  const muat = useCallback(async (): Promise<PengaturanPajakBaris[] | null> => {
    const h = await baca(() => adapter.pengaturanPajak(tokoId));
    if (!h.ok) {
      setGagalMuat(h.pesan);
      return null;
    }
    setGagalMuat(null);
    return h.nilai;
  }, [adapter, baca, tokoId]);

  useEffect(() => {
    let batal = false;
    void muat().then((d) => { if (!batal && d) setDaftar(d); });
    return () => { batal = true; };
  }, [muat]);

  const hasil = useMemo(() => muatanPajak(daftar ?? [], f, hari), [daftar, f, hari]);
  const baris = useMemo(() => daftarPajak(daftar ?? [], hari), [daftar, hari]);

  if (!daftar) {
    return (
      <div className="flex max-w-3xl flex-col gap-3">
        <Judul>Pengaturan pajak</Judul>
        {gagalMuat ? <PesanInfo warna="kuning">{gagalMuat}</PesanInfo> : <p className="text-slate-500">Memuat…</p>}
        {gagalMuat ? <div><Tombol onClick={() => { setGagalMuat(null); void muat().then((d) => { if (d) setDaftar(d); }); }}>Coba lagi</Tombol></div> : null}
      </div>
    );
  }

  const ubah = (p: Partial<FormPajak>) => { setF({ ...f, ...p }); setInfo(null); };
  const komisi = isianKomisiForm(daftar, f, hari);
  const dasar = dasarDariTeks(komisi.dasar);
  const tarif = bpDariTeks(komisi.tarif);
  const isianKomisi = (kunci: "komisiDasar" | "komisiTarif" | "komisiKode", label: string, nilai: string, bantuan?: string) => {
    const galat = hasil.galat[kunci];
    return (
      <div className="flex flex-col gap-1 text-sm">
        <label htmlFor={`pajak-${kunci}`} className="font-semibold">{label}</label>
        <input id={`pajak-${kunci}`} className={`${kotak} ${galat ? "border-red-500" : ""} self-start`} value={nilai} inputMode={kunci === "komisiKode" ? "text" : "decimal"}
          aria-invalid={galat ? true : undefined} onChange={(e) => ubah({ [kunci]: e.target.value })} />
        {bantuan ? <span className="text-xs text-slate-500">{bantuan}</span> : null}
        {galat ? <span className="text-xs text-red-700" data-testid={`galat-${kunci}`}>{galat}</span> : null}
      </div>
    );
  };

  const tambah = async () => {
    if (!hasil.muatan) return;
    setKonfirmasi(false);
    setTolak(null);
    setInfo(null);
    setSibuk(true);
    try {
      // The new row carries values of the rows as read when the page was opened: read them again first. Another device may have added one since, and its
      // PPh 21 rate would silently go back to the old one.
      const kini = await muat();
      if (!kini) { setGagalMuat(null); setInfo({ teks: "Tidak ada koneksi", warna: "kuning" }); return; }
      const tanda = (d: readonly PengaturanPajakBaris[]) => d.map((b) => b.id).sort().join();
      if (tanda(kini) !== tanda(daftar)) {
        setDaftar(kini);
        setInfo({ teks: "Pengaturan pajak baru saja berubah dari perangkat lain. Periksa lagi isinya, lalu tekan Tambah.", warna: "kuning" });
        return;
      }
      // a new key for each press: this is a new request
      const h = await kirim("tambah_pengaturan_pajak", tokoId, kunciBaru(), hasil.muatan);
      if (h.jenis === "jawaban" && h.jawaban.ok) {
        const d = await muat();
        if (d) setDaftar(d);
        setF(formPajakKosong());
        setInfo(d ? { teks: "Pengaturan pajak ditambahkan.", warna: "hijau" } : { teks: "Pengaturan pajak ditambahkan. Daftar belum bisa dimuat ulang: buka halaman ini lagi.", warna: "hijau" });
      } else if (h.jenis === "jawaban") setTolak(h.jawaban);
      else setInfo({ teks: "Tidak ada koneksi", warna: "kuning" });
    } finally {
      setSibuk(false);
    }
  };

  // the date's error shows once a date is chosen; the status has no error text (nothing is chosen on purpose), Tambah just waits for it
  const galatTanggal = f.berlakuMulai !== "" ? hasil.galat.berlakuMulai : undefined;

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Judul>Pengaturan pajak</Judul>
      <p className="text-sm text-slate-600">Toko: <span className="font-semibold">{namaToko}</span>. Pengaturan pajak hanya berlaku untuk toko ini.</p>
      {info ? <PesanInfo warna={info.warna}>{info.teks}</PesanInfo> : null}
      <PesanTolak jawaban={tolak} />

      <section aria-label="Daftar pengaturan pajak" className="flex flex-col gap-2 rounded bg-white p-4">
        <h2 className="text-lg font-bold">Pengaturan pajak toko</h2>
        {baris.length === 0 ? <p className="text-sm text-slate-500" data-testid="pajak-kosong">Toko ini belum punya pengaturan pajak.</p> : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-1 pr-2 font-normal">Berlaku mulai</th><th className="pr-2 font-normal">Status</th><th className="pr-2 font-normal">PPN</th>
                <th className="pr-2 font-normal">Komisi dari selisih penuh</th><th className="pr-2 font-normal">PPh 21 komisi</th><th className="pr-2 font-normal">Catatan</th><th className="font-normal"><span className="sr-only">Keterangan</span></th>
              </tr>
            </thead>
            <tbody>
              {baris.map(({ baris: b, status }) => {
                const l = LENCANA[status];
                return (
                  <tr key={b.id} data-testid="pajak-baris" data-status={status} className="border-b border-slate-100">
                    <td className="py-1 pr-2">{tanggalTampil(b.berlakuMulai)}</td>
                    <td className="pr-2">{b.pkp ? "PKP" : "Non-PKP"}</td>
                    <td className="pr-2">{b.pkp ? teksPpn(b) : "–"}</td>
                    <td className="pr-2" data-testid="pajak-selisih-penuh">{b.komisiSelisihPenuh === true ? "Ya" : "Tidak"}</td>
                    <td className="pr-2" data-testid="pajak-komisi-pph">{teksKomisiPph(b.komisiDasarPersen, b.komisiTarifBp, b.komisiKodeObjek)}</td>
                    <td className="pr-2">{b.catatan ?? ""}</td>
                    <td>{l ? <span className={`rounded px-2 py-0.5 text-xs font-semibold ${l.kelas}`} data-testid="pajak-lencana">{l.teks}</span> : null}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <section aria-label="Tambah pengaturan pajak" className="flex flex-col gap-3 rounded bg-white p-4">
        <h2 className="text-lg font-bold">Tambah pengaturan pajak</h2>
        <p className="text-xs text-slate-500">
          Pengaturan lain (tarif, DPP, pembulatan dan sebagainya) disalin dari pengaturan yang berlaku pada tanggal itu. Pengaturan pajak tidak bisa dihapus atau diubah; kesalahan diperbaiki dengan menambah pengaturan lagi.
        </p>
        <fieldset disabled={sibuk} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1 text-sm">
            <label htmlFor="pajak-tanggal" className="font-semibold">Berlaku mulai</label>
            <input id="pajak-tanggal" type="date" min={hari} className={`${kotak} ${galatTanggal ? "border-red-500" : ""} self-start`} value={f.berlakuMulai}
              aria-invalid={galatTanggal ? true : undefined} aria-describedby={galatTanggal ? "pajak-tanggal-galat" : undefined} onChange={(e) => ubah({ berlakuMulai: e.target.value })} />
            <span className="text-xs text-slate-500">Hari ini atau sesudahnya.</span>
            {galatTanggal ? <span id="pajak-tanggal-galat" className="text-xs text-red-700" data-testid="galat-tanggal">{galatTanggal}</span> : null}
          </div>
          <fieldset className="flex flex-col gap-1 text-sm">
            <legend className="font-semibold">Status pajak</legend>
            <label className="flex items-center gap-2"><input type="radio" name="pajak-pkp" checked={f.pkp === true} onChange={() => ubah({ pkp: true })} />PKP</label>
            <label className="flex items-center gap-2"><input type="radio" name="pajak-pkp" checked={f.pkp === false} onChange={() => ubah({ pkp: false })} />Non-PKP</label>
          </fieldset>
          <div className="flex flex-col gap-1 text-sm">
            <label className="flex items-center gap-2 font-semibold">
              <input type="checkbox" checked={selisihPenuhForm(daftar, f, hari)} onChange={(e) => ubah({ komisiSelisihPenuh: e.target.checked })} />
              Komisi dari selisih penuh (PPN di dalam selisih ditanggung toko)
            </label>
            <span className="text-xs text-slate-500">Kosong: komisi tukang = selisih harga tanpa PPN-nya. Hanya berpengaruh saat toko PKP.</span>
          </div>
          {isianKomisi("komisiDasar", "Dasar PPh 21 komisi (%)", komisi.dasar)}
          {isianKomisi("komisiTarif", "Tarif PPh 21 komisi (%)", komisi.tarif, "Paling banyak 2 angka di belakang koma.")}
          {dasar !== null && tarif !== null ? <p className="text-xs text-slate-600" data-testid="pajak-contoh-pph">{contohPph(dasar, tarif)}</p> : null}
          {isianKomisi("komisiKode", "Kode objek pajak", komisi.kode, "Boleh kosong. Paling banyak 20 karakter.")}
          <div className="flex flex-col gap-1 text-sm">
            <label htmlFor="pajak-catatan" className="font-semibold">Catatan (boleh kosong)</label>
            <input id="pajak-catatan" className={`${kotak} ${hasil.galat.catatan ? "border-red-500" : ""}`} value={f.catatan} aria-invalid={hasil.galat.catatan ? true : undefined}
              onChange={(e) => ubah({ catatan: e.target.value })} />
            <span className="text-xs text-slate-500">Paling banyak 200 karakter.</span>
            {hasil.galat.catatan ? <span className="text-xs text-red-700" data-testid="galat-catatan">{hasil.galat.catatan}</span> : null}
          </div>
          <div>
            <Tombol onClick={() => setKonfirmasi(true)} disabled={sibuk || hasil.muatan === null}>{sibuk ? "Menyimpan…" : "Tambah"}</Tombol>
          </div>
        </fieldset>
      </section>

      {konfirmasi && hasil.muatan ? (
        <Konfirmasi judul="Tambah pengaturan pajak?" ya="Ya, tambahkan" onYa={() => void tambah()} onBatal={() => setKonfirmasi(false)}>
          {teksKonfirmasiPajak(namaToko, f, hasil.berlaku, daftar).map((t, i) => <p key={i}>{t}</p>)}
        </Konfirmasi>
      ) : null}
    </div>
  );
}
