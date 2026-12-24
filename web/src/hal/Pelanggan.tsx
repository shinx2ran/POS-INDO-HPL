// Pelanggan (customers, spec 2.3.11 and 2.3.12): the active store's customer list (DaftarPelanggan, with the store's terms and tempo balance), searched
// by code, name or phone and filtered by tempo, overdue balance and price tier; the add and change of one customer (simpan_pelanggan, any selling role)
// and, for the owner only, the store's terms in the same dialog as a separate section (simpan_syarat_pelanggan) and the button "Impor dari templat"
// to /pelanggan/impor (PelangganImpor.tsx, impor_pelanggan). Nothing is ever deleted (a customer that
// should go is made inactive and leaves this list). Umum is not a customer to edit and is not listed. Everything is for the active store: the terms and the
// balances shown and written are those of that store only, and a store switch reopens the screen empty (keyed by store).
// The saves keep one request key per intent as Barang.tsx does (useNiat, storage name `pelanggan`, intents `simpan` and `syarat`): kept after a refusal,
// ended at ok. When the outcome is unknown the request is FROZEN with its key: the dialog is locked; only "Kirim ulang" (the same request) or "Periksa"
// (what the database stored) is possible, also after leaving the screen; an ok that landed meanwhile is shown once on return. The list is read again after
// every confirmed save.
import type { Aksi, Jawaban } from "@pos/kontrak";
import { Fragment, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { formBaru, formBerubah, formDari, formSyaratDari, muatanPelanggan, muatanSyarat, namaTingkat, pesanKhususPemilik, setelahSimpanPelanggan, setelahSimpanSyarat, syaratBerubah, syaratKosong } from "../data/pelanggan-form.ts";
import { PELANGGAN_UMUM_ID, type PelangganToko, type TingkatHarga } from "../data/jenis.ts";
import { rupiah } from "../data/waktu.ts";
import { BannerBelumPasti, periksaNiat } from "../komponen/beli.tsx";
import { Konfirmasi } from "../komponen/Konfirmasi.tsx";
import { useBaca } from "../komponen/kirim.ts";
import { BelumTercatat, type UntukTolak, untukTolak } from "../komponen/BelumTercatat.tsx";
import { type HasilTulis, useNiat } from "../komponen/niat.ts";
import { Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";
import { DialogPelanggan, type IsiDialog } from "./PelangganForm.tsx";

/** The customers are read this many at a time (the filters work on all of them). */
const HALAMAN_BACA = 500;
/** The rows of the list are drawn this many at a time. */
const HALAMAN = 200;

export function HalPelanggan() {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  if (tokoAktif.peran === "konsultan") return <PesanInfo warna="kuning">Halaman pelanggan hanya untuk kasir, kasir senior dan pemilik.</PesanInfo>;
  // keyed by store: a switch of the store reopens the screen empty (no list, no dialog, no request key of the other store)
  return <Fragment key={tokoAktif.toko.id}><IsiPelanggan /></Fragment>;
}

type M = Record<string, unknown>;
type Nama = "simpan" | "syarat";
const NAMA_NIAT: readonly Nama[] = ["simpan", "syarat"];
const AKSI_NIAT: Record<Nama, Aksi> = { simpan: "simpan_pelanggan", syarat: "simpan_syarat_pelanggan" };
const SEBUTAN: Record<Nama, string> = { simpan: "pelanggan", syarat: "syarat pelanggan" };
/** The display copy kept with an intent: the banner's label, the customer's code and the dialog as it was sent. */
interface Tampil { label: string; kode: string; isi: IsiDialog }

type Saring = "semua" | "tempo" | "tunggakan";

function IsiPelanggan() {
  const { adapter, tokoAktif } = useApp();
  const baca = useBaca();
  const navigate = useNavigate();
  const toko = tokoAktif!.toko.id;
  const pemilik = tokoAktif!.peran === "pemilik";
  const niat = useNiat(toko, { simpan: "pelanggan", tutupSetelahOk: "sampai-bersih", simpanTolak: true });
  const [daftar, setDaftar] = useState<PelangganToko[] | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  /** bumped to read the list again (after a confirmed save) */
  const [ulangBaca, setUlangBaca] = useState(0);
  const [cari, setCari] = useState("");
  const [saring, setSaring] = useState<Saring>("semua");
  const [tingkat, setTingkat] = useState<"" | TingkatHarga>("");
  const [banyak, setBanyak] = useState(HALAMAN);
  const [pesan, setPesan] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  /** [rev 3.56] what a refusal that landed while this screen was closed was about */
  const [tolakUntuk, setTolakUntuk] = useState<UntukTolak | null>(null);
  const [hasil, setHasil] = useState<string | null>(null);
  /** "Tutup" was pressed with unsaved edits */
  const [tanyaTutup, setTanyaTutup] = useState(false);
  // a save restored frozen (this screen was left and opened again) shows its dialog, locked, as it was sent
  const [pulih] = useState<Tampil | null>(() => {
    const n = NAMA_NIAT.find((x) => niat.tidakPasti(x));
    return n ? ((niat.tampilnya(n) as Tampil | undefined) ?? null) : null;
  });
  const [dlg, setDlg] = useState<IsiDialog | null>(pulih?.isi ?? null);

  /** The save whose outcome is unknown, if any: while there is one the dialog is locked and nothing else may be sent. */
  const beku = NAMA_NIAT.find((n) => niat.tidakPasti(n)) ?? null;
  const kunciForm = beku !== null || niat.sibuk;

  useEffect(() => {
    let batal = false;
    void (async () => {
      const semua: PelangganToko[] = [];
      for (let lewati = 0; ; lewati += HALAMAN_BACA) {
        const h = await baca(() => adapter.daftarPelanggan(toko, "", HALAMAN_BACA, lewati));
        if (batal) return;
        // one failed page and no part of the list is shown (a missing row would read as "no such customer")
        if (!h.ok) { setGalat(h.pesan); setDaftar((d) => d ?? []); return; }
        semua.push(...h.nilai);
        if (h.nilai.length < HALAMAN_BACA) break;
      }
      setGalat(null);
      setDaftar(semua);
    })();
    return () => { batal = true; };
  }, [adapter, baca, toko, ulangBaca]);

  const dasar = useMemo(() => (daftar ?? []).filter((p) => p.pelangganId !== PELANGGAN_UMUM_ID), [daftar]);
  const kata = cari.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const cocok = useMemo(() => dasar.filter((p) => {
    if (saring === "tempo" && !p.tempoAktif) return false;
    if (saring === "tunggakan" && !(p.saldoLewat > 0)) return false;
    if (tingkat !== "" && (p.tingkatHarga ?? "standar") !== tingkat) return false;
    const teks = `${p.kode} ${p.nama} ${p.telepon ?? ""}`.toLowerCase();
    return kata.every((k) => teks.includes(k));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [dasar, saring, tingkat, kata.join(" ")]);
  const tampil = cocok.slice(0, banyak);

  // ---- opening and closing the dialog
  const tutupSemua = () => {
    niat.selesai("simpan");
    niat.selesai("syarat");
    setDlg(null);
    setTolak(null);
    setPesan(null);
    setHasil(null);
    setTanyaTutup(false);
  };
  const bukaBaru = () => { tutupSemua(); setDlg({ form: formBaru(), syarat: null }); };
  const bukaUbah = (p: PelangganToko) => { tutupSemua(); setDlg({ form: formDari(p), syarat: formSyaratDari(p) }); };

  // ---- the answers
  const tampilkanHasil = (nama: Nama, jawaban: Jawaban, t: Tampil | undefined) => {
    const d = jawaban.data as { pelanggan?: { id?: string; kode?: string } } | null;
    const kode = d?.pelanggan?.kode ?? t?.kode ?? "";
    setHasil(nama === "simpan" ? `Pelanggan ${kode} disimpan` : `Syarat pelanggan ${kode} disimpan`);
    setTolak(null);
    setPesan(null);
    // the dialog stays open: the saved section becomes the stored state, the other section keeps whatever was typed in it
    const kirim = t?.isi;
    if (kirim) {
      setDlg((kini) => {
        const dasar = kini ?? kirim;
        if (nama === "simpan") {
          const id = kirim.form.id ?? d?.pelanggan?.id ?? null;
          if (id === null) return kini;
          return { form: setelahSimpanPelanggan(kirim.form, id), syarat: dasar.syarat ?? syaratKosong(id) };
        }
        return { form: dasar.form, syarat: kirim.syarat ? setelahSimpanSyarat(kirim.syarat) : dasar.syarat };
      });
    } else setDlg(null);
    setUlangBaca((n) => n + 1);
  };
  /** The save is done (the answer is ok, from the send or from Periksa): its key ends here. */
  const selesai = (nama: Nama, jawaban: Jawaban) => {
    const t = niat.tampilnya(nama) as Tampil | undefined;
    niat.selesai(nama);
    tampilkanHasil(nama, jawaban, t);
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
      tampilkanHasil(nama, x.jawaban as Jawaban, x.tampil as Tampil | undefined);
    }
    // once, when the screen is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const urus = (nama: Nama, h: HasilTulis<M>) => {
    if (h.jenis === "ok") selesai(nama, h.jawaban);
    else if (h.jenis === "tolak") setTolak(h.jawaban);
    else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
    // "periksa": the save is frozen; the banner offers the same request again
  };

  const simpan = async () => {
    if (!dlg || kunciForm || niat.tertutup("simpan")) return;   // [rev 3.56] a press right after the ok, before the dialog shows it, is not a second save
    setTolak(null);
    setPesan(null);
    const m = muatanPelanggan(dlg.form);
    if (m.muatan === null) return setPesan(m.masalah);
    // the dialog as it is now is kept with the intent: a screen opened again shows it, locked, if the outcome is unknown
    urus("simpan", await niat.tulis("simpan", AKSI_NIAT.simpan, m.muatan, { label: `Pelanggan ${dlg.form.kode.trim()} ${dlg.form.nama.trim()}`, kode: dlg.form.kode.trim(), isi: dlg } satisfies Tampil));
  };
  const simpanSyarat = async () => {
    if (!dlg?.syarat || !pemilik || kunciForm || !tokoAktif!.toko.tempoAktif || niat.tertutup("syarat")) return;
    setTolak(null);
    setPesan(null);
    const m = muatanSyarat(dlg.syarat);
    if (m.muatan === null) return setPesan(m.masalah);
    urus("syarat", await niat.tulis("syarat", AKSI_NIAT.syarat, m.muatan, { label: `Syarat ${dlg.form.kode} ${dlg.form.nama.trim()}`, kode: dlg.form.kode, isi: dlg } satisfies Tampil));
  };

  const ulang = async () => {
    if (!beku || niat.tertutup(beku)) return;
    setPesan(null);
    setTolak(null);
    urus(beku, await niat.ulang(beku, AKSI_NIAT[beku]));
  };
  /** After an unknown outcome: what the database stored under the kept key (only an ok answer counts as arrived). */
  const periksa = async () => {
    if (!beku || niat.tertutup(beku)) return;
    setPesan(null);
    setTolak(null);
    const j = await periksaNiat(niat, beku);
    if (j === null) return;
    if (typeof j === "string") return setPesan(j);
    selesai(beku, j);
  };

  const tutupDialog = () => { niat.selesai("simpan"); niat.selesai("syarat"); setDlg(null); setTolak(null); setPesan(null); setHasil(null); setTanyaTutup(false); };
  const kotor = dlg !== null && (formBerubah(dlg.form) || (dlg.syarat !== null && syaratBerubah(dlg.syarat)));
  const atas = (
    <>
      {hasil ? <PesanInfo warna="hijau">{hasil}</PesanInfo> : null}
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {beku ? (
        <BannerBelumPasti label={(niat.tampilnya(beku) as Tampil | undefined)?.label} sebutan={SEBUTAN[beku]} sibuk={niat.sibuk}
          onUlang={() => void ulang()} onPeriksa={() => void periksa()} />
      ) : null}
      <PesanTolak jawaban={tolak} judul={pesanKhususPemilik(tolak)}><BelumTercatat untuk={tolakUntuk} tolak={tolak} /></PesanTolak>
    </>
  );

  const memuat = daftar === null;
  const tombolSaring = (k: Saring, teks: string) => (
    <Tombol varian={saring === k ? "pilih" : "kedua"} aria-pressed={saring === k} onClick={() => { setSaring(k); setBanyak(HALAMAN); }}>{teks}</Tombol>
  );

  return (
    <div className="max-w-6xl">
      <Judul kanan={(
        <div className="flex gap-2">
          {pemilik ? <Tombol varian="kedua" disabled={kunciForm} onClick={() => navigate("/pelanggan/impor")}>Impor dari templat</Tombol> : null}
          <Tombol disabled={kunciForm} onClick={bukaBaru}>Tambah pelanggan</Tombol>
        </div>
      )}>Pelanggan</Judul>
      {galat ? <PesanInfo warna="kuning">{galat}</PesanInfo> : null}
      {hasil && !dlg ? <PesanInfo warna="hijau">{hasil}</PesanInfo> : null}
      {/* [rev 3.56] a refusal that landed while the screen was closed: no dialog is open to show it */}
      {dlg ? null : <PesanTolak jawaban={tolak} judul={pesanKhususPemilik(tolak)}><BelumTercatat untuk={tolakUntuk} tolak={tolak} /></PesanTolak>}
      {dlg ? (
        <DialogPelanggan isi={dlg} ubah={setDlg} kunci={kunciForm} pemilik={pemilik} namaToko={tokoAktif!.toko.nama} tempoTokoMati={!tokoAktif!.toko.tempoAktif} atas={atas}
          onSimpan={() => void simpan()} onSimpanSyarat={() => void simpanSyarat()} onBatal={() => (kotor ? setTanyaTutup(true) : tutupDialog())} />
      ) : null}
      {dlg && tanyaTutup ? (
        <Konfirmasi judul="Ada perubahan yang belum disimpan. Tutup?" ya="Tutup" bahaya onYa={tutupDialog} onBatal={() => setTanyaTutup(false)}>
          <p>Isian yang belum disimpan akan hilang.</p>
        </Konfirmasi>
      ) : null}
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <input aria-label="Cari pelanggan" placeholder="Cari kode, nama, telepon" className="w-80 rounded border px-2 py-1" value={cari}
          onChange={(e) => { setCari(e.target.value); setBanyak(HALAMAN); }} />
        <div className="flex gap-2" role="group" aria-label="Saring pelanggan">
          {tombolSaring("semua", "Semua")}
          {tombolSaring("tempo", "Tempo boleh")}
          {tombolSaring("tunggakan", "Ada tunggakan")}
        </div>
        <select aria-label="Filter tingkat harga" className="rounded border px-2 py-1" value={tingkat} onChange={(e) => { setTingkat(e.target.value as "" | TingkatHarga); setBanyak(HALAMAN); }}>
          <option value="">Semua tingkat</option>
          <option value="standar">Standar</option>
          <option value="tukang">Tukang</option>
          <option value="langganan">Langganan</option>
        </select>
        <span className="text-sm text-slate-500" data-testid="jumlah-pelanggan">{memuat ? "Memuat…" : `${cocok.length} pelanggan di ${tokoAktif!.toko.nama}`}</span>
      </div>
      <div className="overflow-x-auto rounded bg-white">
        <table className="tabel-daftar w-full text-sm" aria-label="Daftar pelanggan">
          <thead>
            <tr className="border-b text-left">
              <th>Kode</th><th>Nama</th><th>Telepon</th><th>Tingkat harga</th><th>Tempo</th><th className="text-right">Saldo tempo</th><th />
            </tr>
          </thead>
          <tbody>
            {tampil.map((p) => (
              <tr key={p.pelangganId} className="border-b align-top" data-testid={`pelanggan-${p.kode}`}>
                <td className="whitespace-nowrap font-mono text-xs">{p.kode}</td>
                <td>{p.nama}</td>
                <td className="whitespace-nowrap">{p.telepon || "–"}</td>
                <td>{namaTingkat(p.tingkatHarga)}</td>
                <td className="whitespace-nowrap" data-testid={`tempo-${p.kode}`}>
                  {p.tempoAktif ? (p.limitTempo === null || p.lamaTempoHari === null ? "belum lengkap" : `${rupiah(p.limitTempo)} · ${p.lamaTempoHari} hari`) : "–"}
                </td>
                <td className="whitespace-nowrap text-right" data-testid={`saldo-${p.kode}`}>
                  {rupiah(p.saldoTempo)}
                  {p.saldoLewat > 0 ? <div className="text-xs font-semibold text-red-700" data-testid={`lewat-${p.kode}`}>Lewat jatuh tempo {rupiah(p.saldoLewat)}</div> : null}
                </td>
                <td className="whitespace-nowrap">
                  <Tombol varian="kedua" disabled={kunciForm} aria-label={`Ubah ${p.kode}`} onClick={() => bukaUbah(p)}>Ubah</Tombol>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!memuat && cocok.length === 0 ? <p className="text-slate-400">{dasar.length === 0 ? "Belum ada pelanggan" : "Tidak ada pelanggan yang cocok"}</p> : null}
      {cocok.length > tampil.length ? (
        <p className="mt-1 text-sm text-slate-500">
          Menampilkan {tampil.length} dari {cocok.length}.{" "}
          <button type="button" className="underline" onClick={() => setBanyak((n) => n + HALAMAN)}>Tampilkan lebih banyak</button>
        </p>
      ) : null}
    </div>
  );
}
