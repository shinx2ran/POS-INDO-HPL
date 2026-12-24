// [rev 3.49] (decisions 337-342) "Kas kantor" (8.4): the store's office cash, apart from the till drawer. The owner, and the admin of a
// store whose admin_penuh is on (class admin), see its balance ("Saldo kas kantor", SaldoKasKantor) and the ledger of a month
// (MutasiKasKantor: transfers named by their other side, supplier payments with their supplier, the owner's money kinds, expenses). The
// owner alone moves money between the office cash and the drawer or the bank account ("Pindah uang", pindah_uang); the admin never
// touches the drawer. Every figure is the read's; the database decides (the kas balance never goes below 0: SALDO_KAS_KURANG).
// The transfer is sent under ONE request key (useNiat, storage name `kas-kantor`): kept after a refusal, ended at ok. When the outcome is
// unknown the request is FROZEN with its key: the form and the store select are locked; only "Kirim ulang" (the same request) or
// "Periksa" (what the database stored) is possible. It comes back frozen after leaving the screen, and an ok that landed meanwhile is
// shown once on return.
import type { Jawaban } from "@pos/kontrak";
import { useCallback, useEffect, useRef, useState } from "react";
import { rentangBulan } from "../data/cek-faktur.ts";
import {
  bacaMutasiKasKantor, type FormPindah, formPindahKosong, keteranganMutasiKas, LABEL_TEMPAT, labelMutasiKas, labelPindah, muatanPindah, type MutasiKasKantorBaris,
  pilihanDari, pilihanKe, type SaldoKasKantor, type TempatUang, ubahDari,
} from "../data/kas-kantor.ts";
import { rupiah, tanggalWib, waktuTampil } from "../data/waktu.ts";
import { BannerBelumPasti, periksaNiat } from "../komponen/beli.tsx";
import { bolehKantor } from "../komponen/Kerangka.tsx";
import { useBaca } from "../komponen/kirim.ts";
import { BelumTercatat, type UntukTolak, untukTolak } from "../komponen/BelumTercatat.tsx";
import { type HasilTulis, useNiat } from "../komponen/niat.ts";
import { AngkaUtama, Kartu } from "../komponen/tampil.tsx";
import { InputUang, Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useNamaAnggota } from "../komponen/useNamaAnggota.ts";
import { useApp } from "../konteks.tsx";

type M = Record<string, unknown>;

export function HalKasKantor() {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  if (!bolehKantor(tokoAktif)) {
    const lain = tokoAktif.peran === "admin" ? " (admin bila pemilik mengizinkan di pengaturan toko)" : "";
    return <PesanInfo warna="kuning">Kas kantor hanya untuk pemilik{lain}.</PesanInfo>;
  }
  // keyed by store: a switch reopens the screen empty (no row, form or request key of the other store stays)
  return <KasKantorToko key={tokoAktif.toko.id} />;
}

/** The one intent of this screen: the owner's transfer. */
const NAMA = "pindah";
/** The display copy kept with the intent: the banner's label and the form as it was sent. */
interface Tampil { label: string; form: FormPindah }

const bulanIni = () => tanggalWib(new Date()).slice(0, 7);

function KasKantorToko() {
  const { adapter, tokoAktif } = useApp();
  const baca = useBaca();
  const toko = tokoAktif!.toko.id;
  const pemilik = tokoAktif!.peran === "pemilik";
  const niat = useNiat(toko, { simpan: "kas-kantor", tutupSetelahOk: "sampai-bersih", simpanTolak: true });
  const namaUid = useNamaAnggota(toko);
  // a member's name where the device knows it; an id it cannot name is never shown raw
  const petugas = useCallback((uid: string) => { const n = namaUid(uid); return n === uid && uid.length >= 20 && !uid.includes(" ") ? "Petugas lain" : n; }, [namaUid]);
  // a request restored frozen (this screen was left and opened again) shows its form, locked, as it was sent
  const [pulih] = useState<Tampil | null>(() => (niat.tidakPasti(NAMA) ? ((niat.tampilnya(NAMA) as Tampil | undefined) ?? null) : null));
  const [bulan, setBulan] = useState(bulanIni);
  const [saldo, setSaldo] = useState<SaldoKasKantor | null>(null);
  const [daftar, setDaftar] = useState<MutasiKasKantorBaris[] | null>(null);
  const [terpotong, setTerpotong] = useState(false);
  /** the drawer of this store is open (the owner may move money to or from it); read for the owner only */
  const [laciBuka, setLaciBuka] = useState(false);
  const [form, setForm] = useState<FormPindah | null>(pulih?.form ?? null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  /** [rev 3.56] what a refusal that landed while this screen was closed was about */
  const [tolakUntuk, setTolakUntuk] = useState<UntukTolak | null>(null);
  const [hasil, setHasil] = useState<string | null>(null);
  const beku = niat.tidakPasti(NAMA) ? NAMA : null;
  const kunciForm = beku !== null || niat.sibuk;

  const minta = useRef(0);
  const muat = useCallback(async () => {
    const n = ++minta.current;
    const r = rentangBulan(bulan) ?? rentangBulan(bulanIni())!;
    const h = await baca(() => Promise.all([adapter.saldoKasKantor(toko), bacaMutasiKasKantor(adapter, toko, r.dari, r.sampai)]));
    if (n !== minta.current) return;
    if (!h.ok) { setPesan(h.pesan); return; }
    setSaldo(h.nilai[0]);
    setDaftar(h.nilai[1].baris);
    setTerpotong(h.nilai[1].terpotong);
  }, [adapter, baca, toko, bulan]);
  useEffect(() => { void muat(); }, [muat]);
  const muatLaci = useCallback(async () => {
    if (!pemilik) return;
    const h = await baca(() => adapter.sesiKasAktif(toko));
    if (h.ok) setLaciBuka(!!h.nilai.sesi);
  }, [adapter, baca, toko, pemilik]);
  useEffect(() => { void muatLaci(); }, [muatLaci]);

  const tampilkanHasil = () => {
    setHasil("Pindah uang dicatat");
    setForm(null);
    void muat();
    void muatLaci();
  };
  /** The request is done (the answer is ok, from the send or from Periksa): its key ends here. */
  const selesai = () => {
    niat.selesai(NAMA);
    tampilkanHasil();
  };
  // an ok answer that arrived while this screen was closed (decision 281): shown once as a finished result, then dropped
  useEffect(() => {
    const x = niat.hasilTertunda(NAMA);
    if (!x) return;
    niat.buangHasilTertunda(NAMA);
    if (x.tolak) {
      const t = x.tampil as Tampil | undefined;
      setTolak(x.jawaban as Jawaban);
      return setTolakUntuk(untukTolak(x.jawaban as Jawaban, t?.label, t?.form?.catatan));
    }
    tampilkanHasil();
    // once, when the screen is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const urus = (h: HasilTulis<M>) => {
    if (h.jenis === "ok") selesai();
    else if (h.jenis === "tolak") {
      setTolak(h.jawaban);
      // the balance or the drawer moved meanwhile: the figures are read again
      void muat();
      void muatLaci();
    } else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
    // "tertunda": the screen was left before the ok landed; the result is shown once when it is opened again (nothing here)
    // "periksa": the request is frozen; the banner offers the same request again
  };

  const kirim = async () => {
    if (!form || niat.tertutup(NAMA)) return;   // [rev 3.56] a press right after the ok, while the old form is still there, sends nothing and wipes no message
    setTolak(null);
    setHasil(null);
    setPesan(null);
    const m = muatanPindah(form);
    if (!m.ok) { setPesan(m.pesan); return; }
    const tampil: Tampil = { label: `Pindah uang ${rupiah(form.jumlah)} ${labelPindah(form)}`, form };
    urus(await niat.tulis(NAMA, "pindah_uang", m.muatan, tampil));
  };
  const ulangKirim = async () => {
    if (!beku) return;
    setPesan(null);
    setTolak(null);
    urus(await niat.ulang(NAMA, "pindah_uang"));
  };
  const periksa = async () => {
    if (!beku) return;
    setPesan(null);
    setTolak(null);
    const j = await periksaNiat(niat, NAMA);
    if (j === null) return;
    if (typeof j === "string") return setPesan(j);
    selesai();
  };

  return (
    <div className="flex max-w-5xl flex-col gap-3">
      <Judul kanan={<Tombol varian="kedua" onClick={() => { void muat(); void muatLaci(); }}>Muat ulang</Tombol>}>Kas kantor</Judul>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {hasil ? <PesanInfo warna="hijau">{hasil}</PesanInfo> : null}
      {beku ? (
        <BannerBelumPasti label={(niat.tampilnya(NAMA) as Tampil | undefined)?.label} sebutan="pindah uang" sibuk={niat.sibuk}
          onUlang={() => void ulangKirim()} onPeriksa={() => void periksa()} />
      ) : null}
      <PesanTolak jawaban={tolak}><BelumTercatat untuk={tolakUntuk} tolak={tolak} /></PesanTolak>
      <Kartu aria-label="Saldo kas kantor">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <AngkaUtama label="Saldo kas kantor" catatan={saldo?.terakhir ? `Mutasi terakhir ${waktuTampil(saldo.terakhir)}` : undefined}>
            <span data-testid="saldo-kas-kantor">{saldo ? rupiah(saldo.saldo) : "…"}</span>
          </AngkaUtama>
          {pemilik && !form ? <Tombol disabled={kunciForm} onClick={() => { setTolak(null); setHasil(null); setForm(formPindahKosong(laciBuka)); }}>Pindah uang</Tombol> : null}
        </div>
        {form ? <FormPindahIsi f={form} ubah={setForm} laciBuka={laciBuka} kunci={kunciForm} onSimpan={() => void kirim()} onBatal={() => { setForm(null); setTolak(null); }} /> : null}
      </Kartu>
      <Kartu aria-label="Mutasi kas kantor" judul="Mutasi kas kantor"
        kanan={<label className="flex items-center gap-2 text-sm">Bulan
          <input type="month" aria-label="Bulan" className="rounded border border-slate-300 px-2 py-1" value={bulan}
            onChange={(e) => { if (rentangBulan(e.target.value)) setBulan(e.target.value); }} />
        </label>}>
        {daftar === null && !pesan ? <p className="text-slate-500">Memuat…</p> : null}
        {daftar !== null && daftar.length === 0 ? <p className="ds-keterangan p-3 text-center">Belum ada mutasi kas kantor bulan ini</p> : null}
        {daftar?.length ? (
          <div className="overflow-x-auto">
            <table className="ds-tabel" aria-label="Daftar mutasi kas kantor">
              <thead><tr><th>Waktu</th><th>Jenis</th><th>Keterangan</th><th>Petugas</th><th className="text-right">Jumlah</th></tr></thead>
              <tbody>
                {daftar.map((m) => (
                  <tr key={m.id} data-testid={`kas-${m.id}`}>
                    <td className="whitespace-nowrap">{waktuTampil(m.waktu)}</td>
                    <td data-testid="jenis-kas">{labelMutasiKas(m)}</td>
                    <td>{keteranganMutasiKas(m)}</td>
                    <td>{petugas(m.dibuatOleh)}</td>
                    <td className={`ds-angka-kolom ${m.jumlah < 0 ? "ds-keluar" : "ds-masuk"}`}>{rupiah(m.jumlah)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {terpotong ? <PesanInfo warna="kuning">Daftar terlalu panjang: hanya sebagian yang tampil.</PesanInfo> : null}
      </Kartu>
    </div>
  );
}

/** The owner's "Pindah uang": Dari and Ke among Laci (while the drawer is open), Kas kantor and Rekening, one side always Kas kantor. */
function FormPindahIsi({ f, ubah, laciBuka, kunci, onSimpan, onBatal }: {
  f: FormPindah; ubah: (f: FormPindah) => void; laciBuka: boolean; kunci: boolean; onSimpan: () => void; onBatal: () => void;
}) {
  // a restored form that names the drawer keeps it on show (the database decides whether the drawer is open)
  const laci = laciBuka || f.dari === "laci" || f.ke === "laci";
  const opsi = (t: TempatUang) => <option key={t} value={t}>{LABEL_TEMPAT[t]}</option>;
  return (
    <fieldset disabled={kunci} className="mt-4 flex max-w-md flex-col gap-2 border-t pt-4" aria-label="Pindah uang">
      <h3 className="font-semibold">Pindah uang</h3>
      <label className="text-sm">Dari{" "}
        <select aria-label="Dari" className="rounded border px-1" value={f.dari} onChange={(e) => ubah(ubahDari(f, e.target.value as TempatUang, laci))}>
          {pilihanDari(laci).map(opsi)}
        </select>
      </label>
      <label className="text-sm">Ke{" "}
        <select aria-label="Ke" className="rounded border px-1" value={f.ke} onChange={(e) => ubah({ ...f, ke: e.target.value as TempatUang })}>
          {pilihanKe(f.dari, laci).map(opsi)}
        </select>
      </label>
      <InputUang id="jumlah-pindah" label="Jumlah" nilai={f.jumlah} ubah={(n) => ubah({ ...f, jumlah: n })} disabled={kunci} autoFocus />
      <label className="text-sm">Catatan <input aria-label="Catatan" maxLength={200} className="w-full rounded border px-2 py-1" value={f.catatan} onChange={(e) => ubah({ ...f, catatan: e.target.value })} /></label>
      <div className="flex gap-2">
        <Tombol onClick={onSimpan}>Simpan</Tombol>
        <Tombol varian="kedua" onClick={onBatal}>Batal</Tombol>
      </div>
    </fieldset>
  );
}
