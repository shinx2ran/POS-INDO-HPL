// [rev 3.45] (decision 325) Keuangan (owner only): the opening position of the store's neraca, its fixed assets and its loans, entered before the first
// selling day and kept up after it. Three sections, one form open at a time. The database decides (every save is an action: simpan_saldo_awal_neraca,
// simpan_aset_tetap, lepas_aset_tetap, simpan_pinjaman); the screen only reads the lists (DaftarAsetTetap, DaftarPinjaman, SaldoAwalNeraca) and builds each payload.
// One request key per save (useNiat, as Kas harian): kept after a refusal (the form may be edited and sent again), ended at ok. When the outcome is unknown the
// entry is FROZEN with its key: the form cannot be edited or closed; only "Kirim ulang" (the same request) or "Periksa" (what the database stored) is possible.
// The entry survives leaving the screen (useNiat `simpan`); the top bar does not allow a store switch while one is frozen or on its way. Keyed by store.
import type { Aksi, Jawaban } from "@pos/kontrak";
import { useCallback, useEffect, useState } from "react";
import {
  AKSI_KEUANGAN, type AsetTetap, formAsetDari, formAsetKosong, type FormAset, type FormLepas, type FormPinjaman, formPinjamanDari, formPinjamanKosong, type FormSaldoAwal,
  formSaldoAwalDari, JENIS_POSISI_AWAL, type JenisPosisiAwal, KELOMPOK_FISKAL, kelompokBangunan, labelPosisi, METODE_FISKAL, muatanAset,
  muatanLepas, muatanLunas, muatanPinjaman, muatanSaldoAwal, type Pinjaman, type SaldoAwal,
} from "../data/keuangan.ts";
import { rupiah, tanggalTampil } from "../data/waktu.ts";
import { useBaca } from "../komponen/kirim.ts";
import { BelumTercatat, type UntukTolak, untukTolak } from "../komponen/BelumTercatat.tsx";
import { type HasilTulis, useNiat } from "../komponen/niat.ts";
import { Kartu, Lencana } from "../komponen/tampil.tsx";
import { InputUang, Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

type Nama = "saldo" | "aset" | "lepas" | "pinjaman" | "lunas";
type Form = "saldo" | "aset" | "lepas" | "pinjaman" | null;
const NAMA_NIAT: readonly Nama[] = ["saldo", "aset", "lepas", "pinjaman", "lunas"];
const BERHASIL: Record<Nama, string> = {
  saldo: "Saldo awal neraca disimpan", aset: "Aset tetap disimpan", lepas: "Aset dilepas", pinjaman: "Pinjaman disimpan", lunas: "Pinjaman ditandai lunas",
};
const SEBUTAN: Record<Nama, string> = {
  saldo: "saldo awal neraca", aset: "aset tetap", lepas: "pelepasan aset", pinjaman: "pinjaman", lunas: "penandaan lunas",
};
/** The display copy kept with an intent: the banner's label and the form as it was sent. */
interface Tampil { label?: string; form?: Form; saldo?: FormSaldoAwal; aset?: FormAset; lepas?: FormLepas; pinjaman?: FormPinjaman; hanyaNama?: boolean }

const kotak = "rounded border border-slate-300 px-2 py-1";

export function Keuangan() {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  if (tokoAktif.peran !== "pemilik") return <PesanInfo warna="kuning">Hanya pemilik yang boleh membuka halaman Keuangan.</PesanInfo>;
  // a fresh screen for each store (the two stores never mix)
  return <KeuanganToko key={tokoAktif.toko.id} toko={tokoAktif.toko.id} namaToko={tokoAktif.toko.nama} mulaiJual={tokoAktif.toko.mulaiJual} />;
}

function KeuanganToko({ toko, namaToko, mulaiJual }: { toko: string; namaToko: string; mulaiJual: string }) {
  const { adapter } = useApp();
  const baca = useBaca();
  const niat = useNiat(toko, { simpan: "keuangan", tutupSetelahOk: "sampai-bersih", simpanTolak: true });
  const [aset, setAset] = useState<AsetTetap[] | null>(null);
  const [pinjaman, setPinjaman] = useState<Pinjaman[] | null>(null);
  const [saldo, setSaldo] = useState<SaldoAwal | null | undefined>(undefined);
  const [gagalMuat, setGagalMuat] = useState<string | null>(null);
  const [pesan, setPesan0] = useState<string | null>(null);
  const [pesanOk, setPesanOk] = useState(false);
  const setPesan = (teks: string | null, ok = false) => { setPesan0(teks); setPesanOk(ok); };
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  /** [rev 3.56] what a refusal that landed while this screen was closed was about */
  const [tolakUntuk, setTolakUntuk] = useState<UntukTolak | null>(null);
  // an entry restored frozen (this screen was left and opened again) shows its form, locked, as it was sent
  const [pulih] = useState<Tampil | null>(() => {
    const n = NAMA_NIAT.find((x) => niat.tidakPasti(x));
    return n ? ((niat.tampilnya(n) as Tampil | undefined) ?? null) : null;
  });
  const [form, setForm] = useState<Form>(pulih?.form ?? null);
  const [fSaldo, setFSaldo] = useState<FormSaldoAwal>(pulih?.saldo ?? { saldoBank: 0, baris: [] });
  const [fAset, setFAset] = useState<FormAset>(pulih?.aset ?? formAsetKosong());
  const [hanyaNama, setHanyaNama] = useState(pulih?.hanyaNama ?? false);
  const [fLepas, setFLepas] = useState<FormLepas>(pulih?.lepas ?? { asetId: "", hargaJual: 0, tempat: "laci", catatan: "" });
  const [fPinjaman, setFPinjaman] = useState<FormPinjaman>(pulih?.pinjaman ?? formPinjamanKosong());

  const muat = useCallback(async () => {
    const [a, p, s] = await Promise.all([baca(() => adapter.daftarAsetTetap(toko)), baca(() => adapter.daftarPinjaman(toko)), baca(() => adapter.saldoAwalNeraca(toko))]);
    if (!a.ok || !p.ok || !s.ok) {
      setGagalMuat((!a.ok ? a : !p.ok ? p : (s as { pesan: string })).pesan);
      return;
    }
    setGagalMuat(null);
    setAset(a.nilai);
    setPinjaman(p.nilai);
    setSaldo(s.nilai);
  }, [adapter, baca, toko]);
  useEffect(() => { void muat(); }, [muat]);

  /** The entry whose outcome is unknown, if any: while there is one, the form is locked and nothing else may be sent. */
  const beku = NAMA_NIAT.find((n) => niat.tidakPasti(n)) ?? null;
  const kunciForm = beku !== null || niat.sibuk;

  const [usang, setUsang] = useState(false);   // [rev 3.56] just saved and not read again yet: a loan marked lunas still shows its button
  const tampilkanHasil = (nama: Nama) => {
    setPesan(BERHASIL[nama], true);
    setForm(null);
    setUsang(true);
    void muat().finally(() => setUsang(false));
  };
  /** The entry is done (the answer is ok, from the send or from Periksa): its key ends here. */
  const selesai = (nama: Nama) => {
    niat.selesai(nama);
    tampilkanHasil(nama);
  };
  // an ok answer that arrived while this screen was closed (decision 281): shown once as a finished result, then dropped
  useEffect(() => {
    for (const nama of NAMA_NIAT) {
      const x = niat.hasilTertunda(nama);
      if (!x) continue;
      niat.buangHasilTertunda(nama);
      if (x.tolak) {
        setTolak(x.jawaban as Jawaban);
        setTolakUntuk(untukTolak(x.jawaban as Jawaban, (x.tampil as Tampil | undefined)?.label));
        continue;
      }
      tampilkanHasil(nama);
    }
    // once, when the screen is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const urus = (nama: Nama, h: HasilTulis<Record<string, unknown>>) => {
    if (h.jenis === "ok") selesai(nama);
    else if (h.jenis === "tolak") setTolak(h.jawaban);
    else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
    // "tertunda": the screen was left before the ok landed; the result is shown once when it is opened again
    // "periksa": the entry is frozen; the banner offers the same request again
  };
  const kirim = async (nama: Nama, muatan: Record<string, unknown>, label: string) => {
    if (niat.tertutup(nama)) return;   // [rev 3.56] a press right after the ok, while the old form is still there, sends nothing and wipes no message
    setTolak(null);
    setPesan(null);
    // the form as it is now is kept with the intent: a screen opened again shows it, locked, if the outcome is unknown
    const salinan: Tampil = { label, form, saldo: fSaldo, aset: fAset, lepas: fLepas, pinjaman: fPinjaman, hanyaNama };
    urus(nama, await niat.tulis<Record<string, unknown>>(nama, AKSI_KEUANGAN[nama] as Aksi, { versi: 1, ...muatan }, salinan));
  };
  const ulangKirim = async () => {
    if (!beku || niat.tertutup(beku)) return;
    setPesan(null);
    setTolak(null);
    urus(beku, await niat.ulang<Record<string, unknown>>(beku, AKSI_KEUANGAN[beku] as Aksi));
  };
  /** After an unknown outcome: what the database stored under the kept key (only an ok answer counts as arrived). */
  const periksa = async () => {
    if (!beku || niat.tertutup(beku)) return;
    setPesan(null);
    setTolak(null);
    try {
      const j = await niat.periksa(beku);
      if (j === "sibuk") return;
      if (j) return selesai(beku);
      setPesan("Belum tercatat di server. Aman dikirim ulang (permintaan yang sama).");
    } catch {
      setPesan("Tidak ada koneksi");
    }
  };

  const buka = (f: Form) => { setForm(f); setTolak(null); setPesan(null); };
  const periksaForm = <T,>(h: { ok: true; muatan: T } | { ok: false; pesan: string }): T | null => {
    if (h.ok) return h.muatan;
    setPesan(h.pesan);
    return null;
  };

  const simpanSaldo = async () => {
    const m = periksaForm(muatanSaldoAwal(fSaldo));
    if (m) await kirim("saldo", m, `Saldo awal neraca, saldo bank ${rupiah(fSaldo.saldoBank)}`);
  };
  const simpanAset = async () => {
    const m = periksaForm(muatanAset(fAset, mulaiJual, hanyaNama));
    if (m) await kirim("aset", m, `Aset tetap ${fAset.nama.trim()}`);
  };
  const simpanLepas = async () => {
    const m = periksaForm(muatanLepas(fLepas));
    const nama = aset?.find((a) => a.id === fLepas.asetId)?.nama ?? "";
    if (m) await kirim("lepas", m, `Lepas aset ${nama}`.trim());
  };
  const simpanPinjaman = async () => {
    const m = periksaForm(muatanPinjaman(fPinjaman));
    if (m) await kirim("pinjaman", m, `Pinjaman ${fPinjaman.pemberi.trim()}`);
  };
  const tandaiLunas = async (p: Pinjaman) => {
    await kirim("lunas", muatanLunas(p.id), `Tandai lunas pinjaman ${p.pemberi}`);
  };

  const bukaSaldo = () => { setFSaldo(formSaldoAwalDari(saldo ?? null)); buka("saldo"); };
  const bukaAsetBaru = () => { setFAset(formAsetKosong()); setHanyaNama(false); buka("aset"); };
  const bukaAsetUbah = (a: AsetTetap) => {
    setFAset(formAsetDari(a));
    // a bought asset has a payment and a released one is closed: only the name may change then
    setHanyaNama(a.tanggalDilepas !== null || a.tanggalPerolehan >= mulaiJual);
    buka("aset");
  };
  const bukaLepas = (a: AsetTetap) => { setFLepas({ asetId: a.id, hargaJual: 0, tempat: "laci", catatan: "" }); buka("lepas"); };
  const bukaPinjamanBaru = () => { setFPinjaman(formPinjamanKosong()); buka("pinjaman"); };
  const bukaPinjamanUbah = (p: Pinjaman) => { setFPinjaman(formPinjamanDari(p)); buka("pinjaman"); };
  const tutupForm = () => { setForm(null); setTolak(null); };

  if (aset === null || pinjaman === null || saldo === undefined) {
    return (
      <div className="flex max-w-3xl flex-col gap-3">
        <Judul>Keuangan</Judul>
        {gagalMuat ? <PesanInfo warna="kuning">{gagalMuat}</PesanInfo> : <p className="text-slate-500">Memuat…</p>}
        {gagalMuat ? <div><Tombol onClick={() => { setGagalMuat(null); void muat(); }}>Coba lagi</Tombol></div> : null}
      </div>
    );
  }

  const formAktif = (f: Exclude<Form, null>) => form === f;
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <Judul kanan={<Tombol varian="kedua" disabled={kunciForm} onClick={() => void muat()}>Muat ulang</Tombol>}>Keuangan</Judul>
      <p className="text-sm text-slate-600">
        Toko: <span className="font-semibold">{namaToko}</span>. Hari pertama jual: <b>{tanggalTampil(mulaiJual)}</b>. Keuangan hanya berlaku untuk toko ini.
      </p>
      {gagalMuat ? <PesanInfo warna="kuning">{gagalMuat}</PesanInfo> : null}
      {pesan ? <PesanInfo warna={pesanOk ? "hijau" : "kuning"}>{pesan}</PesanInfo> : null}
      <PesanTolak jawaban={tolak}><BelumTercatat untuk={tolakUntuk} tolak={tolak} /></PesanTolak>
      {beku ? (
        <PesanInfo warna="kuning">
          <div className="mb-1 font-semibold">{(niat.tampilnya(beku) as Tampil | undefined)?.label}</div>
          {niat.sibuk
            ? <div>Permintaan sebelumnya masih dikirim. Tunggu sebentar.</div>
            : <div>Pengiriman belum pasti: tidak ada koneksi atau jawaban tidak sampai. Isian dikunci. Kirim ulang permintaan yang sama, atau periksa apakah {SEBUTAN[beku]} sudah tercatat.</div>}
          <div className="mt-2 flex gap-2">
            <Tombol disabled={niat.sibuk} onClick={() => void ulangKirim()}>Kirim ulang</Tombol>
            <Tombol varian="kedua" disabled={niat.sibuk} onClick={() => void periksa()}>Periksa</Tombol>
          </div>
        </PesanInfo>
      ) : null}

      <Kartu aria-label="Saldo awal neraca" judul="Saldo awal neraca"
        kanan={<Tombol varian="kedua" disabled={kunciForm} onClick={bukaSaldo}>{saldo ? "Ubah saldo awal" : "Isi saldo awal"}</Tombol>}>
        <p className="ds-keterangan mb-2">
          Saldo bank dan utang piutang lain pada hari sebelum {tanggalTampil(mulaiJual)}. Menyimpan membuat versi baru; versi terakhir yang dipakai.
        </p>
        {saldo ? (
          <div data-testid="saldo-awal">
            <p className="text-sm">Versi {saldo.versi} · Saldo bank <b>{rupiah(saldo.saldoBank)}</b></p>
            {saldo.baris.length ? (
              <table className="ds-tabel mt-2">
                <thead><tr><th>Jenis</th><th>Nama</th><th className="ds-angka-kolom">Jumlah</th></tr></thead>
                <tbody>
                  {saldo.baris.map((b) => <tr key={b.noBaris}><td>{labelPosisi(b.jenis)}</td><td>{b.nama}</td><td className="ds-angka-kolom">{rupiah(b.jumlah)}</td></tr>)}
                </tbody>
              </table>
            ) : <p className="ds-keterangan mt-1">Tidak ada piutang lain, uang muka, utang lain atau utang pajak.</p>}
          </div>
        ) : <p className="text-sm" data-testid="saldo-awal-kosong">Saldo awal neraca belum diisi.</p>}
        {formAktif("saldo") ? <FormSaldo f={fSaldo} ubah={setFSaldo} kunci={kunciForm} onSimpan={() => void simpanSaldo()} onBatal={tutupForm} /> : null}
      </Kartu>

      <Kartu aria-label="Aset tetap" judul="Aset tetap" kanan={<Tombol varian="kedua" disabled={kunciForm} onClick={bukaAsetBaru}>Tambah aset</Tombol>}>
        {aset.length === 0 ? <p className="text-sm" data-testid="aset-kosong">Belum ada aset tetap.</p> : (
          <div className="overflow-x-auto">
            <table className="ds-tabel">
              <thead>
                <tr><th>Nama</th><th>Diperoleh</th><th className="ds-angka-kolom">Harga perolehan</th><th className="ds-angka-kolom">Penyusutan awal</th><th>Status</th><th><span className="sr-only">Aksi</span></th></tr>
              </thead>
              <tbody>
                {aset.map((a) => (
                  <tr key={a.id} data-testid="aset-baris">
                    <td>{a.nama}</td>
                    <td className="whitespace-nowrap">{tanggalTampil(a.tanggalPerolehan)}</td>
                    <td className="ds-angka-kolom">{rupiah(a.hargaPerolehan)}</td>
                    <td className="ds-angka-kolom">{rupiah(a.akumulasiKomersialAwal)}</td>
                    <td>
                      {a.tanggalDilepas ? <Lencana warna="abu">Dilepas {tanggalTampil(a.tanggalDilepas)}, jual {rupiah(a.hargaJual ?? 0)}</Lencana> : <Lencana warna="hijau">Dipakai</Lencana>}
                    </td>
                    <td className="whitespace-nowrap">
                      <Tombol varian="kedua" disabled={kunciForm} aria-label={`Ubah ${a.nama}`} onClick={() => bukaAsetUbah(a)}>Ubah</Tombol>{" "}
                      {a.tanggalDilepas ? null : <Tombol varian="kedua" disabled={kunciForm} aria-label={`Lepas ${a.nama}`} onClick={() => bukaLepas(a)}>Lepas aset</Tombol>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {formAktif("aset") ? <FormAsetIsi f={fAset} ubah={setFAset} hanyaNama={hanyaNama} mulaiJual={mulaiJual} kunci={kunciForm} onSimpan={() => void simpanAset()} onBatal={tutupForm} /> : null}
        {formAktif("lepas") ? <FormLepasIsi f={fLepas} ubah={setFLepas} nama={aset.find((a) => a.id === fLepas.asetId)?.nama ?? ""} kunci={kunciForm} onSimpan={() => void simpanLepas()} onBatal={tutupForm} /> : null}
      </Kartu>

      <Kartu aria-label="Pinjaman" judul="Pinjaman" kanan={<Tombol varian="kedua" disabled={kunciForm} onClick={bukaPinjamanBaru}>Tambah pinjaman</Tombol>}>
        {pinjaman.length === 0 ? <p className="text-sm" data-testid="pinjaman-kosong">Belum ada pinjaman.</p> : (
          <div className="overflow-x-auto">
            <table className="ds-tabel">
              <thead>
                <tr><th>Pemberi</th><th>Tanggal</th><th className="ds-angka-kolom">Saldo awal</th><th className="ds-angka-kolom">Sisa</th><th>Status</th><th><span className="sr-only">Aksi</span></th></tr>
              </thead>
              <tbody>
                {pinjaman.map((p) => (
                  <tr key={p.id} data-testid="pinjaman-baris">
                    <td>{p.pemberi}{p.catatan ? <span className="ds-keterangan block">{p.catatan}</span> : null}</td>
                    <td className="whitespace-nowrap">{tanggalTampil(p.tanggal)}</td>
                    <td className="ds-angka-kolom">{rupiah(p.saldoAwal)}</td>
                    <td className="ds-angka-kolom">{rupiah(p.sisa)}</td>
                    <td>{p.lunas ? <Lencana warna="abu">Lunas</Lencana> : <Lencana warna="kuning">Berjalan</Lencana>}</td>
                    <td className="whitespace-nowrap">
                      <Tombol varian="kedua" disabled={kunciForm} aria-label={`Ubah pinjaman ${p.pemberi}`} onClick={() => bukaPinjamanUbah(p)}>Ubah</Tombol>{" "}
                      {p.lunas ? null : <Tombol varian="kedua" disabled={kunciForm || usang} aria-label={`Tandai lunas ${p.pemberi}`} onClick={() => void tandaiLunas(p)}>Tandai lunas</Tombol>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {formAktif("pinjaman") ? <FormPinjamanIsi f={fPinjaman} ubah={setFPinjaman} kunci={kunciForm} onSimpan={() => void simpanPinjaman()} onBatal={tutupForm} /> : null}
      </Kartu>
    </div>
  );
}

const Tombolan = ({ kunci, onSimpan, onBatal, teks }: { kunci: boolean; onSimpan: () => void; onBatal: () => void; teks: string }) => (
  <div className="flex gap-2">
    <Tombol disabled={kunci} onClick={onSimpan}>{teks}</Tombol>
    <Tombol varian="kedua" disabled={kunci} onClick={onBatal}>Batal</Tombol>
  </div>
);

function FormSaldo({ f, ubah, kunci, onSimpan, onBatal }: { f: FormSaldoAwal; ubah: (f: FormSaldoAwal) => void; kunci: boolean; onSimpan: () => void; onBatal: () => void }) {
  const ubahBaris = (i: number, p: Partial<FormSaldoAwal["baris"][number]>) => ubah({ ...f, baris: f.baris.map((b, k) => (k === i ? { ...b, ...p } : b)) });
  return (
    <div className="mt-4 flex max-w-2xl flex-col gap-3 border-t pt-4" aria-label="Form saldo awal neraca">
      <InputUang id="saldo-bank" label="Saldo bank" nilai={f.saldoBank} ubah={(n) => ubah({ ...f, saldoBank: n })} disabled={kunci} />
      {f.baris.map((b, i) => (
        <div key={i} className="flex flex-wrap items-end gap-2" role="group" aria-label={`Baris ${i + 1}`}>
          <label className="flex flex-col gap-1 text-sm"><span>Jenis</span>
            <select aria-label={`Jenis baris ${i + 1}`} className={kotak} disabled={kunci} value={b.jenis} onChange={(e) => ubahBaris(i, { jenis: e.target.value as JenisPosisiAwal })}>
              {JENIS_POSISI_AWAL.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm"><span>Nama</span>
            <input aria-label={`Nama baris ${i + 1}`} className={kotak} disabled={kunci} maxLength={100} value={b.nama} onChange={(e) => ubahBaris(i, { nama: e.target.value })} />
          </label>
          <InputUang id={`jumlah-baris-${i}`} label={`Jumlah baris ${i + 1}`} nilai={b.jumlah} ubah={(n) => ubahBaris(i, { jumlah: n })} disabled={kunci} />
          <Tombol varian="kedua" disabled={kunci} aria-label={`Hapus baris ${i + 1}`} onClick={() => ubah({ ...f, baris: f.baris.filter((_, k) => k !== i) })}>Hapus</Tombol>
        </div>
      ))}
      <div>
        <Tombol varian="kedua" disabled={kunci} onClick={() => ubah({ ...f, baris: [...f.baris, { jenis: "piutang_lain", nama: "", jumlah: 0 }] })}>Tambah baris</Tombol>
      </div>
      <Tombolan kunci={kunci} onSimpan={onSimpan} onBatal={onBatal} teks="Simpan saldo awal" />
    </div>
  );
}

function FormAsetIsi({ f, ubah, hanyaNama, mulaiJual, kunci, onSimpan, onBatal }: {
  f: FormAset; ubah: (f: FormAset) => void; hanyaNama: boolean; mulaiJual: string; kunci: boolean; onSimpan: () => void; onBatal: () => void;
}) {
  const set = (p: Partial<FormAset>) => ubah({ ...f, ...p });
  const awal = f.tanggalPerolehan !== "" && f.tanggalPerolehan < mulaiJual;
  const dibeli = f.tanggalPerolehan !== "" && !awal;
  const bangunan = kelompokBangunan(f.kelompokFiskal);
  return (
    <div className="mt-4 flex max-w-xl flex-col gap-2 border-t pt-4" aria-label="Form aset tetap">
      <h3 className="font-semibold">{f.id ? "Ubah aset tetap" : "Tambah aset tetap"}</h3>
      <label className="text-sm">Nama aset <input aria-label="Nama aset" disabled={kunci} maxLength={100} className={`w-full ${kotak}`} value={f.nama} onChange={(e) => set({ nama: e.target.value })} /></label>
      {f.id && hanyaNama ? <p className="ds-keterangan">Aset ini sudah dibayar atau dilepas; hanya nama yang bisa diubah.</p> : (
        <>
          <label className="text-sm">Tanggal perolehan <input aria-label="Tanggal perolehan" type="date" disabled={kunci} className={kotak} value={f.tanggalPerolehan} onChange={(e) => set({ tanggalPerolehan: e.target.value })} /></label>
          <p className="ds-keterangan">
            {awal ? "Dimiliki sebelum hari pertama jual: isi penyusutan yang sudah diambil. Tidak ada uang yang dicatat."
              : dibeli ? "Dibeli mulai hari pertama jual: harus dibayar sekarang dari laci atau rekening." : `Hari pertama jual toko ini ${tanggalTampil(mulaiJual)}.`}
          </p>
          <InputUang id="harga-aset" label="Harga perolehan" nilai={f.hargaPerolehan} ubah={(n) => set({ hargaPerolehan: n })} disabled={kunci} />
          <label className="text-sm">Kelompok fiskal{" "}
            <select aria-label="Kelompok fiskal" className={kotak} disabled={kunci} value={f.kelompokFiskal}
              onChange={(e) => set({ kelompokFiskal: e.target.value, metodeFiskal: kelompokBangunan(e.target.value) ? "garis_lurus" : f.metodeFiskal })}>
              {KELOMPOK_FISKAL.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
          </label>
          <label className="text-sm">Metode penyusutan fiskal{" "}
            <select aria-label="Metode fiskal" className={kotak} disabled={kunci || bangunan} value={f.metodeFiskal} onChange={(e) => set({ metodeFiskal: e.target.value })}>
              {METODE_FISKAL.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
          </label>
          <label className="text-sm">Umur komersial (bulan) <input aria-label="Umur komersial (bulan)" inputMode="numeric" disabled={kunci} maxLength={4} className={`w-24 ${kotak}`} value={f.umurKomersialBulan}
            onChange={(e) => set({ umurKomersialBulan: e.target.value.replace(/\D/g, "") })} /></label>
          {awal ? (
            <>
              <InputUang id="akum-komersial" label="Penyusutan komersial yang sudah diambil" nilai={f.akumulasiKomersialAwal} ubah={(n) => set({ akumulasiKomersialAwal: n })} disabled={kunci} />
              <InputUang id="akum-fiskal" label="Penyusutan fiskal yang sudah diambil" nilai={f.akumulasiFiskalAwal} ubah={(n) => set({ akumulasiFiskalAwal: n })} disabled={kunci} />
            </>
          ) : null}
          {dibeli && !f.id ? (
            <>
              <label className="text-sm">Bayar dari{" "}
                <select aria-label="Bayar dari" className={kotak} disabled={kunci} value={f.bayarTempat} onChange={(e) => set({ bayarTempat: e.target.value as "laci" | "rekening" })}>
                  <option value="laci">Laci</option>
                  <option value="rekening">Rekening</option>
                </select>
              </label>
              <label className="text-sm">Catatan pembayaran <input aria-label="Catatan pembayaran" disabled={kunci} maxLength={200} className={`w-full ${kotak}`} value={f.bayarCatatan} onChange={(e) => set({ bayarCatatan: e.target.value })} /></label>
            </>
          ) : null}
        </>
      )}
      <Tombolan kunci={kunci} onSimpan={onSimpan} onBatal={onBatal} teks="Simpan aset" />
    </div>
  );
}

function FormLepasIsi({ f, ubah, nama, kunci, onSimpan, onBatal }: { f: FormLepas; ubah: (f: FormLepas) => void; nama: string; kunci: boolean; onSimpan: () => void; onBatal: () => void }) {
  const set = (p: Partial<FormLepas>) => ubah({ ...f, ...p });
  return (
    <div className="mt-4 flex max-w-xl flex-col gap-2 border-t pt-4" aria-label="Form lepas aset">
      <h3 className="font-semibold">Lepas aset: {nama}</h3>
      <p className="ds-keterangan">Aset yang dijual atau dihapus dari pembukuan. Hanya bisa sekali. Harga jual 0 berarti aset dihapus tanpa uang masuk.</p>
      <InputUang id="harga-jual-aset" label="Harga jual" nilai={f.hargaJual} ubah={(n) => set({ hargaJual: n })} disabled={kunci} />
      {f.hargaJual > 0 ? (
        <label className="text-sm">Uang masuk ke{" "}
          <select aria-label="Uang masuk ke" className={kotak} disabled={kunci} value={f.tempat} onChange={(e) => set({ tempat: e.target.value as "laci" | "rekening" })}>
            <option value="laci">Laci</option>
            <option value="rekening">Rekening</option>
          </select>
        </label>
      ) : null}
      <label className="text-sm">Catatan <input aria-label="Catatan lepas aset" disabled={kunci} maxLength={200} className={`w-full ${kotak}`} value={f.catatan} onChange={(e) => set({ catatan: e.target.value })} /></label>
      <Tombolan kunci={kunci} onSimpan={onSimpan} onBatal={onBatal} teks="Lepas aset" />
    </div>
  );
}

function FormPinjamanIsi({ f, ubah, kunci, onSimpan, onBatal }: { f: FormPinjaman; ubah: (f: FormPinjaman) => void; kunci: boolean; onSimpan: () => void; onBatal: () => void }) {
  const set = (p: Partial<FormPinjaman>) => ubah({ ...f, ...p });
  return (
    <div className="mt-4 flex max-w-xl flex-col gap-2 border-t pt-4" aria-label="Form pinjaman">
      <h3 className="font-semibold">{f.id ? "Ubah pinjaman" : "Tambah pinjaman"}</h3>
      <label className="text-sm">Pemberi pinjaman <input aria-label="Pemberi pinjaman" disabled={kunci} maxLength={100} className={`w-full ${kotak}`} value={f.pemberi} onChange={(e) => set({ pemberi: e.target.value })} /></label>
      <label className="text-sm">Tanggal pinjaman <input aria-label="Tanggal pinjaman" type="date" disabled={kunci} className={kotak} value={f.tanggal} onChange={(e) => set({ tanggal: e.target.value })} /></label>
      <InputUang id="saldo-awal-pinjaman" label="Saldo awal (sisa utang pada hari pertama jual)" nilai={f.saldoAwal} ubah={(n) => set({ saldoAwal: n })} disabled={kunci} />
      <p className="ds-keterangan">Isi hanya untuk pinjaman yang sudah ada sebelum hari pertama jual. Pinjaman baru diterima lewat Kas harian, Uang pemilik, Terima pinjaman.</p>
      <label className="text-sm">Catatan <input aria-label="Catatan pinjaman" disabled={kunci} maxLength={200} className={`w-full ${kotak}`} value={f.catatan} onChange={(e) => set({ catatan: e.target.value })} /></label>
      <Tombolan kunci={kunci} onSimpan={onSimpan} onBatal={onBatal} teks="Simpan pinjaman" />
    </div>
  );
}
