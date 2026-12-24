// [rev 3.51] (decisions 372, 373) "Karyawan": the store's employees (DaftarKaryawan, class penggajian), added and changed with simpan_karyawan
// ("Tambah karyawan", "Ubah": nama, jabatan, tanggal masuk, gaji pokok, uang hadir per hari, aktif, catatan) and switched off or on
// ("Nonaktifkan" / "Aktifkan": the id and `aktif` only, every other value is kept). An employee is never deleted: switched off, its slips stay and
// it takes no new slip. The owner and ANY admin member of the store open it (payroll needs no admin_penuh); nobody else.
// Every write goes under ONE request key per intent (useNiat, storage name `karyawan`): kept after a refusal, ended at ok. When the outcome is
// unknown the request is FROZEN with its key: the forms and the store select are locked; only "Kirim ulang" (the same request) or "Periksa"
// (what the database stored) is possible. It comes back frozen after leaving the screen, and an ok that landed meanwhile is shown once.
import type { Aksi, Jawaban } from "@pos/kontrak";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  bolehPenggajian, type FormKaryawan, formKaryawanDari, formKaryawanKosong, judulTolakGaji, type Karyawan, muatanAktifKaryawan, muatanKaryawan,
} from "../data/gaji.ts";
import { rupiah, tanggalTampil, tanggalWib } from "../data/waktu.ts";
import { BannerBelumPasti, periksaNiat } from "../komponen/beli.tsx";
import { useBaca } from "../komponen/kirim.ts";
import { BelumTercatat, type UntukTolak, untukTolak } from "../komponen/BelumTercatat.tsx";
import { type HasilTulis, useNiat } from "../komponen/niat.ts";
import { Kartu, Lencana } from "../komponen/tampil.tsx";
import { InputUang, Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

type M = Record<string, unknown>;

export function HalKaryawan() {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  if (!bolehPenggajian(tokoAktif)) return <PesanInfo warna="kuning">Karyawan hanya untuk pemilik dan admin.</PesanInfo>;
  // keyed by store: a switch reopens the screen empty (no row, form or request key of the other store stays)
  return <KaryawanToko key={tokoAktif.toko.id} />;
}

/** The intents of this screen: the employee form (add or change), and the active switch. */
type Nama = "simpan" | "aktif";
const NAMA_NIAT: readonly Nama[] = ["simpan", "aktif"];
const SEBUTAN: Record<Nama, string> = { simpan: "data karyawan", aktif: "status karyawan" };
/** The display copy kept with an intent: the banner's label and the form as it was sent. */
interface Tampil { label: string; form?: FormKaryawan; hasil?: string }

function KaryawanToko() {
  const { adapter, tokoAktif } = useApp();
  const baca = useBaca();
  const toko = tokoAktif!.toko.id;
  const niat = useNiat(toko, { simpan: "karyawan", tutupSetelahOk: "sampai-bersih", simpanTolak: true });
  const [pulih] = useState<{ nama: Nama; t: Tampil | null } | null>(() => {
    const n = NAMA_NIAT.find((x) => niat.tidakPasti(x));
    return n ? { nama: n, t: (niat.tampilnya(n) as Tampil | undefined) ?? null } : null;
  });
  const [daftar, setDaftar] = useState<Karyawan[] | null>(null);
  const [form, setForm] = useState<FormKaryawan | null>(pulih?.nama === "simpan" ? (pulih.t?.form ?? null) : null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  /** [rev 3.56] what a refusal that landed while this screen was closed was about */
  const [tolakUntuk, setTolakUntuk] = useState<UntukTolak | null>(null);
  const [usang, setUsang] = useState(false);   // [rev 3.56] just saved and not read again yet: a row still shows its old status and button
  const [hasil, setHasil] = useState<string | null>(null);
  const beku = NAMA_NIAT.find((n) => niat.tidakPasti(n)) ?? null;
  const kunci = beku !== null || niat.sibuk;

  const minta = useRef(0);
  const muat = useCallback(async () => {
    const n = ++minta.current;
    const h = await baca(() => adapter.daftarKaryawan(toko));
    if (n !== minta.current) return;
    if (!h.ok) { setPesan(h.pesan); return; }
    setDaftar(h.nilai);
  }, [adapter, baca, toko]);
  useEffect(() => { void muat(); }, [muat]);

  const tampilkanHasil = (nama: Nama, t: Tampil | undefined) => {
    setHasil(t?.hasil ?? (nama === "simpan" ? "Data karyawan disimpan" : "Status karyawan diubah"));
    if (nama === "simpan") setForm(null);
    setUsang(true);
    void muat().finally(() => setUsang(false));
  };
  const selesai = (nama: Nama) => {
    const t = niat.tampilnya(nama) as Tampil | undefined;
    niat.selesai(nama);
    tampilkanHasil(nama, t);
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
      tampilkanHasil(nama, x.tampil as Tampil | undefined);
    }
    // once, when the screen is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const urus = (nama: Nama, h: HasilTulis<M>) => {
    if (h.jenis === "ok") selesai(nama);
    else if (h.jenis === "tolak") { setTolak(h.jawaban); void muat(); }
    else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
  };
  const mulai = () => { setTolak(null); setHasil(null); setPesan(null); };

  const simpan = async () => {
    if (!form || niat.tertutup("simpan")) return;
    mulai();
    const m = muatanKaryawan(form);
    if (!m.ok) { setPesan(m.pesan); return; }
    const label = form.id ? `Ubah karyawan ${form.nama.trim()}` : `Tambah karyawan ${form.nama.trim()}`;
    urus("simpan", await niat.tulis("simpan", "simpan_karyawan", m.muatan, { label, form, hasil: `Karyawan ${form.nama.trim()} disimpan` } satisfies Tampil));
  };
  const alihAktif = async (k: Karyawan) => {
    if (niat.tertutup("aktif")) return;
    mulai();
    const kata = k.aktif ? "dinonaktifkan" : "diaktifkan";
    urus("aktif", await niat.tulis("aktif", "simpan_karyawan", muatanAktifKaryawan(k.id, !k.aktif),
      { label: `${k.aktif ? "Nonaktifkan" : "Aktifkan"} ${k.nama}`, hasil: `Karyawan ${k.nama} ${kata}` } satisfies Tampil));
  };
  const ulangKirim = async () => {
    if (!beku || niat.tertutup(beku)) return;
    mulai();
    urus(beku, await niat.ulang(beku, "simpan_karyawan" satisfies Aksi));
  };
  const periksa = async () => {
    if (!beku || niat.tertutup(beku)) return;
    mulai();
    const j = await periksaNiat(niat, beku);
    if (j === null) return;
    if (typeof j === "string") return setPesan(j);
    selesai(beku);
  };

  return (
    <div className="flex max-w-6xl flex-col gap-3">
      <Judul kanan={<Tombol varian="kedua" onClick={() => void muat()}>Muat ulang</Tombol>}>Karyawan</Judul>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {hasil ? <PesanInfo warna="hijau">{hasil}</PesanInfo> : null}
      {beku ? (
        <BannerBelumPasti label={(niat.tampilnya(beku) as Tampil | undefined)?.label} sebutan={SEBUTAN[beku]} sibuk={niat.sibuk}
          onUlang={() => void ulangKirim()} onPeriksa={() => void periksa()} />
      ) : null}
      <PesanTolak jawaban={tolak} judul={judulTolakGaji(tolak)}><BelumTercatat untuk={tolakUntuk} tolak={tolak} /></PesanTolak>
      {form ? (
        <Kartu aria-label="Form karyawan">
          <FormKaryawanUbah f={form} ubah={setForm} kunci={kunci} onSimpan={() => void simpan()} onBatal={() => { setForm(null); setTolak(null); setPesan(null); }} />
        </Kartu>
      ) : null}
      <Kartu aria-label="Daftar karyawan" judul="Daftar karyawan"
        kanan={!form ? <Tombol disabled={kunci || daftar === null} onClick={() => { mulai(); setForm(formKaryawanKosong(tanggalWib(new Date()))); }}>Tambah karyawan</Tombol> : null}>
        {daftar === null && !pesan ? <p className="text-slate-500">Memuat…</p> : null}
        {daftar !== null && daftar.length === 0 ? <p className="ds-keterangan p-3 text-center">Belum ada karyawan</p> : null}
        {daftar?.length ? (
          <div className="overflow-x-auto">
            <table className="ds-tabel" aria-label="Daftar karyawan">
              <thead><tr><th>Nama</th><th>Jabatan</th><th>Tanggal masuk</th><th className="text-right">Gaji pokok</th><th className="text-right">Uang hadir per hari</th><th>Status</th><th /></tr></thead>
              <tbody>
                {daftar.map((k) => (
                  <tr key={k.id} data-testid={`karyawan-${k.id}`} className={k.aktif ? undefined : "text-slate-500"}>
                    <td>{k.nama}{k.catatan ? <span className="block text-xs text-slate-500">{k.catatan}</span> : null}</td>
                    <td>{k.jabatan ?? ""}</td>
                    <td className="whitespace-nowrap">{tanggalTampil(k.tanggalMasuk)}</td>
                    <td className="ds-angka-kolom">{rupiah(k.gajiPokok)}</td>
                    <td className="ds-angka-kolom">{rupiah(k.uangHadirPerHari)}</td>
                    <td>{k.aktif ? <Lencana warna="hijau">Aktif</Lencana> : <Lencana>Nonaktif</Lencana>}</td>
                    <td className="whitespace-nowrap">
                      <Tombol varian="kedua" disabled={kunci || usang || form !== null} aria-label={`Ubah ${k.nama}`} onClick={() => { mulai(); setForm(formKaryawanDari(k)); }}>Ubah</Tombol>
                      <Tombol varian={k.aktif ? "bahaya" : "kedua"} className="ml-1" disabled={kunci || usang || form !== null} aria-label={`${k.aktif ? "Nonaktifkan" : "Aktifkan"} ${k.nama}`}
                        onClick={() => void alihAktif(k)}>{k.aktif ? "Nonaktifkan" : "Aktifkan"}</Tombol>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Kartu>
    </div>
  );
}

/** "Tambah karyawan" / "Ubah karyawan": Nama, Jabatan, Tanggal masuk, Gaji pokok, Uang hadir per hari, Aktif, Catatan. */
function FormKaryawanUbah({ f, ubah, kunci, onSimpan, onBatal }: {
  f: FormKaryawan; ubah: (f: FormKaryawan) => void; kunci: boolean; onSimpan: () => void; onBatal: () => void;
}) {
  const judul = f.id ? "Ubah karyawan" : "Tambah karyawan";
  return (
    <fieldset disabled={kunci} className="flex max-w-md flex-col gap-2" aria-label={judul}>
      <h3 className="font-semibold">{judul}</h3>
      <label className="text-sm">Nama <input aria-label="Nama" maxLength={100} autoFocus className="w-full rounded border px-2 py-1" value={f.nama} onChange={(e) => ubah({ ...f, nama: e.target.value })} /></label>
      <label className="text-sm">Jabatan <input aria-label="Jabatan" maxLength={60} className="w-full rounded border px-2 py-1" value={f.jabatan} onChange={(e) => ubah({ ...f, jabatan: e.target.value })} /></label>
      <label className="text-sm">Tanggal masuk <input type="date" aria-label="Tanggal masuk" className="rounded border px-2 py-1" value={f.tanggalMasuk} onChange={(e) => ubah({ ...f, tanggalMasuk: e.target.value })} /></label>
      <InputUang id="gaji-pokok-karyawan" label="Gaji pokok" nilai={f.gajiPokok} ubah={(n) => ubah({ ...f, gajiPokok: n })} disabled={kunci} />
      <InputUang id="uang-hadir-karyawan" label="Uang hadir per hari" nilai={f.uangHadirPerHari} ubah={(n) => ubah({ ...f, uangHadirPerHari: n })} disabled={kunci} />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" aria-label="Aktif" checked={f.aktif} onChange={(e) => ubah({ ...f, aktif: e.target.checked })} /> Aktif</label>
      <label className="text-sm">Catatan <input aria-label="Catatan" maxLength={200} className="w-full rounded border px-2 py-1" value={f.catatan} onChange={(e) => ubah({ ...f, catatan: e.target.value })} /></label>
      <div className="flex gap-2">
        <Tombol onClick={onSimpan}>Simpan</Tombol>
        <Tombol varian="kedua" onClick={onBatal}>Batal</Tombol>
      </div>
    </fieldset>
  );
}
