// Kas harian (cash drawer): open the day's session with the opening float, record cash in and out,
// deposit to the bank, close with the counted cash and print the closing summary. The drawer belongs
// to the store in the top bar only: nothing here can touch the other store's cash. The screen is keyed by store (a switch
// reopens it empty), and the top bar does not allow a switch while an entry is frozen or on its way (komponen/niat.ts).
// One request key per entry (useNiat): kept after a refusal (the form may be edited and sent again, also with the approval
// the database asked for), ended at ok. When the outcome is unknown the entry is FROZEN with its key: the form cannot be
// edited or closed; only "Kirim ulang" (the same request) or "Periksa" (what the database stored) is possible.
// The entry survives leaving the screen (useNiat `simpan`, as Penyesuaian does): it comes back frozen with the same key and
// its form (which form, the amount, the note, the kind, the reference: kept in the intent's display copy `Tampil`), and the
// top bar locks the store again. An ok that landed while the screen was closed is shown once when it is opened (decision 281).
import type { Aksi, Jawaban } from "@pos/kontrak";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import type { KeadaanLaci } from "../data/jenis.ts";
import { saring } from "../data/saring.ts";
import { rupiah, waktuTampil } from "../data/waktu.ts";
import { useBaca } from "../komponen/kirim.ts";
import { type HasilTulis, useAdaNiatTerbuka, useNiat } from "../komponen/niat.ts";
import { DialogPersetujuan } from "../komponen/Persetujuan.tsx";
import { SaringDaftar, TidakCocok } from "../komponen/SaringDaftar.tsx";
import { InputUang, Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

/** "2026-12-09" -> "09 Des 2026": the app's date style (waktuTampil), display only. */
const tanggalPanjang = (t: string) => waktuTampil(`${t}T00:00:00+07:00`).slice(0, 11);

const JENIS_KELUAR = [
  ["biaya", "Biaya"], ["pembelian_tunai", "Pembelian tunai"], ["prive", "Prive"], ["komisi_dibayar", "Komisi dibayar"], ["kas_keluar_lain", "Lainnya"],
] as const;

type Form = "masuk" | "keluar" | "setor" | "tutup" | null;
/** The intents of this screen: the four forms and the opening of the drawer. */
type Nama = "masuk" | "keluar" | "setor" | "tutup" | "buka";
const NAMA_NIAT: readonly Nama[] = ["buka", "masuk", "keluar", "setor", "tutup"];
const BERHASIL: Record<Nama, string> = { buka: "Laci dibuka", masuk: "Kas masuk dicatat", keluar: "Kas keluar dicatat", setor: "Setor bank dicatat", tutup: "Sesi kas ditutup" };
/** The display copy kept with an intent: the banner's label, what the closing summary needs, and the form as it was sent. */
interface Tampil { label?: string; tanggal?: string; form?: Form; jumlah?: number; catatan?: string; jenis?: string; referensi?: string }
const SEBUTAN: Record<Nama, string> = { buka: "pembukaan laci", masuk: "kas masuk", keluar: "kas keluar", setor: "setoran bank", tutup: "penutupan laci" };

/** Keyed by store: a switch reopens the screen empty, so nothing of the other store's drawer, form or approval dialog stays. */
export function KasHarian() {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  return <KasHarianToko key={tokoAktif.toko.id} toko={tokoAktif.toko.id} />;
}

function KasHarianToko({ toko }: { toko: string }) {
  const { adapter, perangkat, aturCetakan, tokoJual, pilihToko } = useApp();
  const baca = useBaca();
  const navigate = useNavigate();
  const niat = useNiat(toko, { simpan: "kas" });
  const [laci, setLaci] = useState<KeadaanLaci | null>(null);
  const [cariMutasi, setCariMutasi] = useState("");
  const [pesan, setPesan0] = useState<string | null>(null);
  // a finished entry ("Laci dibuka") is a green success notice; every other message stays yellow
  const [pesanOk, setPesanOk] = useState(false);
  const setPesan = (teks: string | null, ok = false) => { setPesan0(teks); setPesanOk(ok); };
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  // an entry restored frozen (this screen was left and opened again) shows its form, locked, as it was sent
  const [pulih] = useState<Tampil | null>(() => {
    const n = NAMA_NIAT.find((x) => niat.tidakPasti(x));
    return n ? ((niat.tampilnya(n) as Tampil | undefined) ?? null) : null;
  });
  const [form, setForm] = useState<Form>(pulih?.form ?? null);
  const [jumlah, setJumlah] = useState(pulih?.jumlah ?? 0);
  const [catatan, setCatatan] = useState(pulih?.catatan ?? "");
  const [jenis, setJenis] = useState<string>(pulih?.jenis ?? "biaya");
  const [referensi, setReferensi] = useState(pulih?.referensi ?? "");
  const [minta, setMinta] = useState(false);

  // A user who sells in two stores sees both drawers side by side (summary "Kas per toko"). The other stores' drawers are read with the
  // same read as this one (the user's own right in that store; a store that refuses is left out, nothing of it shown). Nothing is
  // computed here beyond the sum of the expected amounts; every action still belongs to this store alone.
  const tokoLainId = tokoJual.some((t) => t.toko.id === toko) ? tokoJual.filter((t) => t.toko.id !== toko).map((t) => t.toko.id) : [];
  const kunciLain = tokoLainId.join("|");
  // The summary is one complete picture or nothing: `ringkas` holds every selling store's drawer from ONE reload (the latest), and is
  // emptied when a reload starts. An old card is therefore never added to a fresh one, and an answer that arrives after a newer
  // reload began is dropped.
  const [ringkas, setRingkas] = useState<Record<string, KeadaanLaci> | null>(null);
  const urut = useRef(0);

  const muat = useCallback(async () => {
    const no = ++urut.current;
    const idLain = kunciLain ? kunciLain.split("|") : [];
    setRingkas(null);
    const bacaLain = Promise.all(idLain.map((t) => baca(() => adapter.sesiKasAktif(t))));
    const h = await baca(() => adapter.sesiKasAktif(toko));
    if (no !== urut.current) return;
    if (h.ok) setLaci(h.nilai);
    else setPesan(h.pesan);
    if (!h.ok || !idLain.length) return;
    const lain = await bacaLain;
    if (no !== urut.current) return;
    const semua: Record<string, KeadaanLaci> = { [toko]: h.nilai };
    for (const [i, r] of lain.entries()) {
      if (!r.ok) return;
      semua[idLain[i]!] = r.nilai;
    }
    setRingkas(semua);
  }, [adapter, baca, toko, kunciLain]);
  useEffect(() => { void muat(); }, [muat]);

  const ulang = (f: Form) => {
    setForm(f);
    setJumlah(0);
    setCatatan("");
    setReferensi("");
    setTolak(null);
    setPesan(null);
  };

  /** The entry whose outcome is unknown, if any: while there is one, the form is locked and nothing else may be sent. */
  const beku = NAMA_NIAT.find((n) => niat.tidakPasti(n)) ?? null;
  const kunciForm = beku !== null || niat.sibuk;

  /** Show the ok answer of an entry (also one that landed while this screen was closed). */
  const tampilkanHasil = (nama: Nama, jawaban: Jawaban, tampil: Tampil | undefined) => {
    setPesan(BERHASIL[nama], true);
    setForm(null);
    void muat();
    if (nama === "tutup" && jawaban.data) {
      aturCetakan({ jenis: "ringkasan_kas", ringkasan: jawaban.data as Record<string, unknown>, salinan: 1, kembaliKe: "/kas", judul: `Tutup kas ${tampil?.tanggal ?? ""}` });
      navigate("/cetak");
    }
  };
  /** The entry is done (the answer is ok, from the send or from Periksa): its key ends here. */
  const selesai = (nama: Nama, jawaban: Jawaban) => {
    const tampil = niat.tampilnya(nama) as Tampil | undefined;
    niat.selesai(nama);
    tampilkanHasil(nama, jawaban, tampil);
  };
  // an ok answer that arrived while this screen was closed (decision 281): shown once as a finished result, then dropped
  useEffect(() => {
    for (const nama of NAMA_NIAT) {
      const x = niat.hasilTertunda(nama);
      if (!x) continue;
      niat.buangHasilTertunda(nama);
      tampilkanHasil(nama, x.jawaban as Jawaban, x.tampil as Tampil | undefined);
    }
    // once, when the screen is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const urus = (nama: Nama, h: HasilTulis<Record<string, unknown>>) => {
    if (h.jenis === "ok") selesai(nama, h.jawaban);
    else if (h.jenis === "tolak") setTolak(h.jawaban);
    else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
    // "tertunda": the screen was left before the ok landed; the result is shown once when it is opened again (nothing here)
    // "periksa": the entry is frozen; the banner offers the same request again
  };

  const kirimLaci = async (nama: Nama, aksi: Aksi, muatan: Record<string, unknown>, tampil: Tampil) => {
    setTolak(null);
    setPesan(null);
    // the form as it is now is kept with the intent: a screen opened again shows it, locked, if the outcome is unknown
    const salinan: Tampil = { ...tampil, form, jumlah, catatan, jenis, referensi };
    const h = await niat.tulis<Record<string, unknown>>(nama, aksi, { versi: 1, ...muatan }, salinan);
    urus(nama, h);
    return h;
  };

  const ulangKirim = async () => {
    if (!beku) return;
    setPesan(null);
    setTolak(null);
    const aksi: Record<Nama, Aksi> = { buka: "buka_sesi_kas", masuk: "catat_kas_masuk", keluar: "catat_kas_keluar", setor: "setor_bank", tutup: "tutup_sesi_kas" };
    urus(beku, await niat.ulang<Record<string, unknown>>(beku, aksi[beku]));
  };
  /** After an unknown outcome: what the database stored under the kept key (only an ok answer counts as arrived). */
  const periksa = async () => {
    if (!beku) return;
    setPesan(null);
    setTolak(null);
    try {
      const j = await niat.periksa(beku);
      // a send is on its way (the buttons are off then): nothing is asked, nothing is said
      if (j === "sibuk") return;
      if (j) return selesai(beku, j);
      setPesan("Belum tercatat di server. Aman dikirim ulang (permintaan yang sama).");
    } catch {
      setPesan("Tidak ada koneksi");
    }
  };

  const keluar = async (persetujuanId: string | null) => {
    setMinta(false);
    // the refusal keeps the key: the resend with the approval's id goes under it
    const h = await kirimLaci("keluar", "catat_kas_keluar", { jenis, jumlah, catatan: catatan.trim(), persetujuan_id: persetujuanId }, { label: `Kas keluar ${rupiah(jumlah)}` });
    if (h?.jenis === "tolak" && h.jawaban.kode === "KAS_KELUAR_PERLU_PERSETUJUAN") setMinta(true);
  };

  const tutup = async () => {
    if (!laci?.sesi) return;
    await kirimLaci("tutup", "tutup_sesi_kas", {
      sesi_kas_id: laci.sesi.sesiKasId, uang_dihitung: jumlah, catatan: catatan.trim() || null, minta_cetak: perangkat !== "PC kasir", perangkat,
    }, { label: `Penutupan laci, uang dihitung ${rupiah(jumlah)}`, tanggal: laci.sesi.tanggal });
  };

  const s = laci?.sesi ?? null;
  // the cards: every selling store's drawer from the same reload
  const kartu = ringkas ? tokoJual.flatMap((t) => { const l = ringkas[t.toko.id]; return l ? [{ toko: t.toko, laci: l }] : []; }) : [];
  const duaToko = ringkas !== null && kartu.length === tokoJual.length && kartu.length > 1;
  const lainBuka = kartu.filter((x) => x.toko.id !== toko && x.laci.sesi);
  const mutasiTampil = saring(laci?.mutasi ?? [], cariMutasi, (m) => [
    waktuTampil(m.waktu), m.jenis === "bayar_supplier" ? "Bayar supplier" : m.jenis.replaceAll("_", " "), m.jenis, m.catatan, m.dibuatOleh, m.jumlah,
  ]);
  return (
    <div className="max-w-5xl">
      <Judul kanan={<Tombol varian="kedua" onClick={muat}>Muat ulang</Tombol>}>Kas harian</Judul>
      {duaToko ? <KasPerToko kartu={kartu} aktif={toko} pindah={pilihToko} /> : null}
      {pesan ? <PesanInfo warna={pesanOk ? "hijau" : "kuning"}>{pesan}</PesanInfo> : null}
      <PesanTolak jawaban={tolak} />
      {beku ? (
        <div className="mt-2">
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
        </div>
      ) : null}
      {laci && !s ? (
        <section className="mt-2 flex flex-col gap-2 rounded bg-white p-4" aria-label="Buka laci">
          <p>Laci belum dibuka hari ini.</p>
          <InputUang id="modal" label="Modal awal (uang di laci)" nilai={jumlah} ubah={setJumlah} disabled={kunciForm} autoFocus />
          {beku ? null : <Tombol disabled={niat.sibuk} onClick={() => kirimLaci("buka", "buka_sesi_kas", { modal_awal: jumlah, catatan: null }, { label: `Pembukaan laci, modal awal ${rupiah(jumlah)}` })}>Buka laci</Tombol>}
        </section>
      ) : null}
      {s ? (
        <section className="mt-2 rounded bg-white p-4" aria-label="Sesi kas">
          <div className="grid grid-cols-2 gap-1 text-sm sm:grid-cols-3">
            <div>Tanggal <b>{tanggalPanjang(s.tanggal)}</b></div>
            <div>Dibuka {s.dibukaOleh} {waktuTampil(s.dibukaPada)}</div>
            <div>Modal awal <b>{rupiah(s.modalAwal)}</b></div>
            <div>Penjualan tunai <b>{rupiah(s.penjualanTunai)}</b></div>
            <div>Pelunasan tunai <b>{rupiah(s.pelunasan)}</b></div>
            <div>Kas masuk <b>{rupiah(s.kasMasuk)}</b></div>
            <div>Kas keluar <b>{rupiah(s.kasKeluar)}</b></div>
            <div>Setor bank <b>{rupiah(s.setorBank)}</b></div>
            <div className="text-lg">Uang seharusnya <b data-testid="uang-seharusnya">{rupiah(s.uangSeharusnya)}</b></div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Tombol varian="kedua" disabled={kunciForm} onClick={() => ulang("masuk")}>Kas masuk</Tombol>
            <Tombol varian="kedua" disabled={kunciForm} onClick={() => ulang("keluar")}>Kas keluar</Tombol>
            <Tombol varian="kedua" disabled={kunciForm} onClick={() => ulang("setor")}>Setor bank</Tombol>
            <Tombol varian="bahaya" className="tombol-bahaya-garis ml-auto" disabled={kunciForm} onClick={() => ulang("tutup")}>Tutup laci</Tombol>
          </div>
          {form ? (
            <div className="mt-3 flex flex-col gap-2 border-t pt-3" aria-label="Form kas">
              {form === "keluar" ? (
                <label className="text-sm">Jenis{" "}
                  <select aria-label="Jenis kas keluar" className="rounded border px-1" disabled={kunciForm} value={jenis} onChange={(e) => setJenis(e.target.value)}>
                    {JENIS_KELUAR.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                  </select>
                </label>
              ) : null}
              <InputUang id="jumlah-kas" label={form === "tutup" ? "Uang dihitung di laci" : "Jumlah"} nilai={jumlah} ubah={setJumlah} disabled={kunciForm} autoFocus />
              {form === "setor" ? <label className="text-sm">Referensi <input aria-label="Referensi setor" disabled={kunciForm} maxLength={100} className="w-full rounded border px-2 py-1" value={referensi} onChange={(e) => setReferensi(e.target.value)} /></label> : null}
              <label className="text-sm">Catatan <input aria-label="Catatan kas" disabled={kunciForm} maxLength={200} className="w-full rounded border px-2 py-1" value={catatan} onChange={(e) => setCatatan(e.target.value)} /></label>
              {form === "tutup" ? <p className="text-sm">Selisih: <b>{rupiah(jumlah - s.uangSeharusnya)}</b></p> : null}
              {form === "tutup" && duaToko ? lainBuka.map((x) => (
                <p key={x.toko.id} className="text-sm text-slate-600" data-testid="uang-toko-lain">Uang toko lain yang seharusnya ada: <b>{rupiah(x.laci.sesi!.uangSeharusnya)}</b> ({x.toko.nama})</p>
              )) : null}
              <div className="flex gap-2">
                <Tombol disabled={kunciForm} onClick={() => {
                  if (form === "masuk") void kirimLaci("masuk", "catat_kas_masuk", { jenis: "kas_masuk_lain", jumlah, catatan: catatan.trim() }, { label: `Kas masuk ${rupiah(jumlah)}` });
                  else if (form === "keluar") void keluar(null);
                  else if (form === "setor") void kirimLaci("setor", "setor_bank", { jumlah, referensi: referensi.trim() || null, catatan: catatan.trim() || null }, { label: `Setor bank ${rupiah(jumlah)}` });
                  else void tutup();
                }}>Simpan</Tombol>
                <Tombol varian="kedua" disabled={kunciForm} onClick={() => setForm(null)}>Batal</Tombol>
              </div>
            </div>
          ) : null}
          <h2 className="mt-4 font-semibold">Mutasi laci</h2>
          <SaringDaftar nilai={cariMutasi} ubah={setCariMutasi} placeholder="Cari jenis, catatan, petugas, jumlah, waktu" hasil={{ tampil: mutasiTampil.length, total: laci!.mutasi.length }} />
          {laci!.mutasi.length > 0 && !mutasiTampil.length ? <TidakCocok onHapus={() => setCariMutasi("")} /> : null}
          <div className="overflow-x-auto">
            <table className="tabel-daftar w-full text-sm">
              <tbody>
                {mutasiTampil.map((m, i) => (
                  <tr key={i} className="border-b"><td className="whitespace-nowrap">{waktuTampil(m.waktu)}</td><td>{m.jenis === "bayar_supplier" ? "Bayar supplier" : m.jenis.replaceAll("_", " ")}</td><td>{m.catatan}</td><td>{m.dibuatOleh}</td><td className="whitespace-nowrap text-right">{rupiah(m.jumlah)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
      {minta ? (
        <DialogPersetujuan toko={toko} jenisAksi="kas_keluar" rincian={{ jumlah, jenis }} keterangan={`Kas keluar ${rupiah(jumlah)}: ${catatan}`}
          onDisetujui={(id) => void keluar(id)} onTutup={() => setMinta(false)} />
      ) : null}
    </div>
  );
}

/**
 * "Kas per toko": one card per selling store with that store's own drawer figures (as the screen shows them for one store) and the sum
 * of the expected amounts, the cash that should be in the till when both stores share one drawer. Each card's button switches the screen
 * to that store (open, close, cash in and out stay one store at a time); it is off while an entry is open (the top bar's rule).
 */
function KasPerToko({ kartu, aktif, pindah }: { kartu: { toko: { id: string; nama: string }; laci: KeadaanLaci }[]; aktif: string; pindah: (id: string) => void }) {
  const terkunci = useAdaNiatTerbuka();
  const jumlahSeharusnya = kartu.reduce((a, x) => a + (x.laci.sesi?.uangSeharusnya ?? 0), 0);
  return (
    <section className="mt-2 rounded bg-white p-4" aria-label="Kas per toko">
      <h2 className="font-semibold">Kas per toko</h2>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {kartu.map(({ toko, laci }) => {
          const x = laci.sesi;
          return (
            <div key={toko.id} role="group" aria-label={`Kas ${toko.nama}`} className={`rounded border p-3 text-sm ${toko.id === aktif ? "border-blue-700" : "border-slate-200"}`}>
              <div className="font-semibold">{toko.nama}</div>
              {x ? (
                <>
                  <div className="text-slate-600">Dibuka sejak {waktuTampil(x.dibukaPada)}</div>
                  <div>Modal awal <b>{rupiah(x.modalAwal)}</b></div>
                  <div>Penjualan tunai <b>{rupiah(x.penjualanTunai)}</b></div>
                  <div>Pelunasan tunai <b>{rupiah(x.pelunasan)}</b></div>
                  <div>Kas masuk <b>{rupiah(x.kasMasuk)}</b></div>
                  <div>Kas keluar <b>{rupiah(x.kasKeluar)}</b></div>
                  <div>Setor bank <b>{rupiah(x.setorBank)}</b></div>
                  <div className="text-base">Uang seharusnya <b data-testid={`seharusnya-${toko.id}`}>{rupiah(x.uangSeharusnya)}</b></div>
                </>
              ) : <div className="text-slate-600">Laci belum dibuka hari ini</div>}
              {toko.id === aktif ? <div className="mt-2 text-xs font-semibold text-blue-800">Toko yang sedang dibuka</div>
                : <Tombol varian="kedua" className="mt-2" disabled={terkunci} aria-label={`Buka kas ${toko.nama}`} onClick={() => pindah(toko.id)}>Buka kas toko ini</Tombol>}
            </div>
          );
        })}
      </div>
      <div className="mt-2 text-base">Total uang di laci (dua toko) <b data-testid="total-laci">{rupiah(jumlahSeharusnya)}</b></div>
      {kartu.some((x) => !x.laci.sesi) ? <div className="text-xs text-slate-600">Laci yang belum dibuka tidak dihitung.</div> : null}
    </section>
  );
}
