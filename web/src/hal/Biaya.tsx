// [rev 3.49] (decisions 343-347) "Biaya" (8.4): the store's office expenses, paid from the office cash ("Kas kantor") or the bank account
// ("Rekening"), never from the till drawer. The owner, and the admin of a store whose admin_penuh is on (class admin), see a month's expenses
// (BiayaKantor: a missing category shows "Tanpa kategori", a cancelled expense is marked, a cancellation row is shown as one), record one
// ("Catat biaya", catat_biaya), change or remove an expense's category ("Ubah kategori", tandai_kategori_biaya), and keep the categories
// (tab "Kategori", simpan_kategori_biaya). Only the owner cancels an expense ("Batalkan biaya", batalkan_biaya, with "Alasan").
// An admin's expense above the store's free limit (batas_kas_keluar_bebas, which the admin cannot read) is refused by the database with
// MUATAN_TIDAK_VALID {kolom: 'persetujuan_id'}; the screen then asks the owner's approval of kind 'biaya' (the purchase path's dialog), whose
// rincian is the payload without versi, and sends that same payload with the approved persetujuan_id. The owner never needs one.
// Every write goes under ONE request key per intent (useNiat, storage name `biaya`): kept after a refusal, ended at ok. When the outcome is
// unknown the request is FROZEN with its key: every form and the store select are locked; only "Kirim ulang" (the same request) or "Periksa"
// (what the database stored) is possible. It comes back frozen after leaving the screen, and an ok that landed meanwhile is shown once.
import type { Aksi, Jawaban } from "@pos/kontrak";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  bacaBiayaKantor, type BiayaKantorBaris, type FormBiaya, formBiayaKosong, type KategoriBiaya, muatanBiaya, perluPersetujuanBiaya, TANPA_KATEGORI,
  TEMPAT_BIAYA, type TempatBiaya, totalBiaya,
} from "../data/biaya.ts";
import { rentangBulan } from "../data/cek-faktur.ts";
import { LABEL_TEMPAT } from "../data/kas-kantor.ts";
import { rupiah, tanggalTampil, tanggalWib } from "../data/waktu.ts";
import { BannerBelumPasti, periksaNiat } from "../komponen/beli.tsx";
import { bolehKantor } from "../komponen/Kerangka.tsx";
import { useBaca } from "../komponen/kirim.ts";
import { BelumTercatat, type UntukTolak, untukTolak } from "../komponen/BelumTercatat.tsx";
import { type HasilTulis, useNiat } from "../komponen/niat.ts";
import { DialogPersetujuan } from "../komponen/Persetujuan.tsx";
import { Kartu, Lencana } from "../komponen/tampil.tsx";
import { InputUang, Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useNamaAnggota } from "../komponen/useNamaAnggota.ts";
import { useApp } from "../konteks.tsx";

type M = Record<string, unknown>;

export function HalBiaya() {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  if (!bolehKantor(tokoAktif)) {
    const lain = tokoAktif.peran === "admin" ? " (admin bila pemilik mengizinkan di pengaturan toko)" : "";
    return <PesanInfo warna="kuning">Biaya hanya untuk pemilik{lain}.</PesanInfo>;
  }
  // keyed by store: a switch reopens the screen empty (no row, form or request key of the other store stays)
  return <BiayaToko key={tokoAktif.toko.id} />;
}

/** The intents of this screen: an expense, its cancellation, its category, and a category of the store. */
type Nama = "catat" | "batal" | "tandai" | "kategori";
const NAMA_NIAT: readonly Nama[] = ["catat", "batal", "tandai", "kategori"];
const AKSI_NIAT: Record<Nama, Aksi> = { catat: "catat_biaya", batal: "batalkan_biaya", tandai: "tandai_kategori_biaya", kategori: "simpan_kategori_biaya" };
const SEBUTAN: Record<Nama, string> = { catat: "biaya", batal: "pembatalan biaya", tandai: "kategori biaya", kategori: "kategori" };
const HASIL: Record<Nama, string> = { catat: "Biaya dicatat", batal: "Biaya dibatalkan", tandai: "Kategori biaya diubah", kategori: "Kategori disimpan" };

/** The category form of the tab "Kategori": id null adds one; `urutan` as typed (empty on a new one: after the store's last). */
interface FormKategori { id: string | null; nama: string; urutan: string; aktif: boolean }
/** The display copy kept with an intent: the banner's label and the form as it was sent. */
interface Tampil { label: string; form?: FormBiaya; kategori?: FormKategori }

type Tab = "biaya" | "kategori";
const bulanIni = () => tanggalWib(new Date()).slice(0, 7);

/** simpan_kategori_biaya {versi, kategori: {id?, nama, urutan?, aktif}}: a name, an order 0..9999 when given. */
function muatanKategori(f: FormKategori): { ok: true; muatan: M } | { ok: false; pesan: string } {
  if (!f.nama.trim()) return { ok: false, pesan: "Isi nama kategori." };
  const u = f.urutan.trim();
  if (u !== "" && !/^\d{1,4}$/.test(u)) return { ok: false, pesan: "Urutan 0 sampai 9999." };
  return { ok: true, muatan: { versi: 1, kategori: { ...(f.id ? { id: f.id } : {}), nama: f.nama.trim(), ...(u !== "" ? { urutan: Number(u) } : {}), aktif: f.aktif } } };
}

function BiayaToko() {
  const { adapter, tokoAktif } = useApp();
  const baca = useBaca();
  const toko = tokoAktif!.toko.id;
  const pemilik = tokoAktif!.peran === "pemilik";
  const admin = tokoAktif!.peran === "admin";
  const niat = useNiat(toko, { simpan: "biaya", tutupSetelahOk: "sampai-bersih", simpanTolak: true });
  const namaUid = useNamaAnggota(toko);
  // a member's name where the device knows it; an id it cannot name is never shown raw
  const petugas = useCallback((uid: string) => { const n = namaUid(uid); return n === uid && uid.length >= 20 && !uid.includes(" ") ? "Petugas lain" : n; }, [namaUid]);
  // a request restored frozen (this screen was left and opened again) shows its form, locked, as it was sent
  const [pulih] = useState<{ nama: Nama; t: Tampil | null } | null>(() => {
    const n = NAMA_NIAT.find((x) => niat.tidakPasti(x));
    return n ? { nama: n, t: (niat.tampilnya(n) as Tampil | undefined) ?? null } : null;
  });
  const [tab, setTab] = useState<Tab>(pulih?.nama === "kategori" ? "kategori" : "biaya");
  const [bulan, setBulan] = useState(bulanIni);
  const [daftar, setDaftar] = useState<BiayaKantorBaris[] | null>(null);
  const [terpotong, setTerpotong] = useState(false);
  const [kategori, setKategori] = useState<KategoriBiaya[] | null>(null);
  const [form, setForm] = useState<FormBiaya | null>(pulih?.t?.form ?? null);
  const [formKat, setFormKat] = useState<FormKategori | null>(pulih?.t?.kategori ?? null);
  /** the row whose category is being changed, and the category chosen ("" = Tanpa kategori) */
  const [ubahKat, setUbahKat] = useState<{ id: string; kategori: string } | null>(null);
  /** the owner's cancellation of a row, with its reason */
  const [batal, setBatal] = useState<{ id: string; alasan: string } | null>(null);
  /** an admin's expense waiting for the owner's approval: the payload without versi (the approval's rincian) */
  const [minta, setMinta] = useState<{ rincian: M; keterangan: string; form: FormBiaya } | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  /** [rev 3.56] what a refusal that landed while this screen was closed was about */
  const [tolakUntuk, setTolakUntuk] = useState<UntukTolak | null>(null);
  const [hasil, setHasil] = useState<string | null>(null);
  const beku = NAMA_NIAT.find((n) => niat.tidakPasti(n)) ?? null;
  const kunci = beku !== null || niat.sibuk;

  const minta1 = useRef(0);
  const muat = useCallback(async () => {
    const n = ++minta1.current;
    const r = rentangBulan(bulan) ?? rentangBulan(bulanIni())!;
    const h = await baca(() => Promise.all([bacaBiayaKantor(adapter, toko, r.dari, r.sampai), adapter.kategoriBiayaToko(toko)]));
    if (n !== minta1.current) return;
    if (!h.ok) { setPesan(h.pesan); return; }
    setDaftar(h.nilai[0].baris);
    setTerpotong(h.nilai[0].terpotong);
    setKategori(h.nilai[1]);
  }, [adapter, baca, toko, bulan]);
  useEffect(() => { void muat(); }, [muat]);

  const aktif = (kategori ?? []).filter((k) => k.aktif);
  const namaKategori = (id: string) => kategori?.find((k) => k.id === id)?.nama ?? "";

  const tampilkanHasil = (nama: Nama) => {
    setHasil(HASIL[nama]);
    if (nama === "catat") { setForm(null); setMinta(null); }
    else if (nama === "batal") setBatal(null);
    else if (nama === "tandai") setUbahKat(null);
    else setFormKat(null);
    void muat();
  };
  /** The request is done (the answer is ok, from the send or from Periksa): its key ends here. */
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
        const t = x.tampil as Tampil | undefined;
        setTolak(x.jawaban as Jawaban);
        setTolakUntuk(untukTolak(x.jawaban as Jawaban, t?.label, t?.form?.catatan));
        continue;
      }
      tampilkanHasil(nama);
    }
    // once, when the screen is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** `dikirim`: the catat_biaya payload of this request (an admin's refusal for want of an approval opens the owner's approval on it). */
  const urus = (nama: Nama, h: HasilTulis<M>, dikirim: M | null = null, f: FormBiaya | null = null) => {
    if (h.jenis === "ok") selesai(nama);
    else if (h.jenis === "tolak") {
      if (nama === "catat" && admin && dikirim && dikirim.persetujuan_id == null && perluPersetujuanBiaya(h.jawaban)) {
        const { versi: _v, persetujuan_id: _p, ...rincian } = dikirim;
        const fb = f ?? form;
        setMinta({ rincian, form: fb ?? formBiayaKosong(aktif), keterangan: `${LABEL_TEMPAT[(rincian.tempat as TempatBiaya) ?? "kas"]} · ${namaKategori(String(rincian.kategori_biaya_id ?? ""))} · ${rupiah(Number(rincian.jumlah ?? 0))}${[["Penerima", rincian.penerima], ["Nomor bukti", rincian.nomor_bukti], ["Catatan", rincian.catatan]].filter(([, v]) => typeof v === "string" && v).map(([l, v]) => ` · ${l} ${v}`).join("")}` });
        return;
      }
      setTolak(h.jawaban);
      // the balance, the categories or the row moved meanwhile: the list is read again
      void muat();
    } else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
    // "tertunda": the screen was left before the ok landed; the result is shown once when it is opened again (nothing here)
    // "periksa": the request is frozen; the banner offers the same request again
  };
  const mulai = () => { setTolak(null); setHasil(null); setPesan(null); };

  const kirimCatat = async (m: M, f: FormBiaya) => {
    if (niat.tertutup("catat")) return;
    mulai();
    const tampil: Tampil = { label: `Biaya ${rupiah(f.jumlah)} dari ${LABEL_TEMPAT[f.tempat]}`, form: f };
    urus("catat", await niat.tulis("catat", "catat_biaya", m, tampil), m, f);
  };
  const catat = () => {
    if (!form || niat.tertutup("catat")) return;   // [rev 3.56] a press right after the ok, while the old form is still there, sends nothing and wipes no message
    // a category switched off meanwhile is no longer offered: it counts as not chosen
    const f = aktif.some((k) => k.id === form.kategoriBiayaId) ? form : { ...form, kategoriBiayaId: "" };
    const m = muatanBiaya(f);
    if (!m.ok) { mulai(); setPesan(m.pesan); return; }
    void kirimCatat(m.muatan, f);
  };
  const disetujui = (pid: string) => {
    const x = minta;
    setMinta(null);
    if (x) void kirimCatat({ versi: 1, ...x.rincian, persetujuan_id: pid }, x.form);
  };

  const kirimTandai = async () => {
    if (!ubahKat || niat.tertutup("tandai")) return;
    mulai();
    // what the select shows is what is sent: a category switched off meanwhile shows (and is sent as) Tanpa kategori
    const pilihan = aktif.some((k) => k.id === ubahKat.kategori) ? ubahKat.kategori : "";
    const label = pilihan ? `Kategori biaya: ${namaKategori(pilihan)}` : `Kategori biaya: ${TANPA_KATEGORI}`;
    urus("tandai", await niat.tulis("tandai", "tandai_kategori_biaya", { versi: 1, mutasi_uang_id: ubahKat.id, kategori_biaya_id: pilihan || null }, { label }));
  };
  const kirimBatal = async () => {
    if (!batal || niat.tertutup("batal")) return;
    mulai();
    if (!batal.alasan.trim()) { setPesan("Alasan wajib diisi"); return; }
    const b = daftar?.find((x) => x.mutasiUangId === batal.id);
    urus("batal", await niat.tulis("batal", "batalkan_biaya", { versi: 1, mutasi_uang_id: batal.id, alasan: batal.alasan.trim() },
      { label: `Pembatalan biaya ${rupiah(b?.jumlah ?? 0)}` }));
  };
  const kirimKategori = async () => {
    if (!formKat || niat.tertutup("kategori")) return;
    mulai();
    const m = muatanKategori(formKat);
    if (!m.ok) { setPesan(m.pesan); return; }
    urus("kategori", await niat.tulis("kategori", "simpan_kategori_biaya", m.muatan, { label: `Kategori ${formKat.nama.trim()}`, kategori: formKat }));
  };

  const ulangKirim = async () => {
    if (!beku || niat.tertutup(beku)) return;
    mulai();
    const dikirim = niat.tertahan(beku)?.muatan ?? null;
    urus(beku, await niat.ulang(beku, AKSI_NIAT[beku]), dikirim, (niat.tampilnya(beku) as Tampil | undefined)?.form ?? null);
  };
  /** After an unknown outcome: what the database stored under the kept key (only an ok answer counts as arrived). */
  const periksa = async () => {
    if (!beku || niat.tertutup(beku)) return;
    mulai();
    const j = await periksaNiat(niat, beku);
    if (j === null) return;
    if (typeof j === "string") return setPesan(j);
    selesai(beku);
  };

  const total = daftar ? totalBiaya(daftar) : 0;
  return (
    <div className="flex max-w-6xl flex-col gap-3">
      <Judul kanan={<Tombol varian="kedua" onClick={() => void muat()}>Muat ulang</Tombol>}>Biaya</Judul>
      <div role="tablist" aria-label="Halaman biaya" className="flex gap-2">
        {([["biaya", "Biaya"], ["kategori", "Kategori"]] as const).map(([t, teks]) => (
          <Tombol key={t} role="tab" aria-selected={tab === t} varian={tab === t ? "pilih" : "kedua"} onClick={() => setTab(t)}>{teks}</Tombol>
        ))}
      </div>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {hasil ? <PesanInfo warna="hijau">{hasil}</PesanInfo> : null}
      {beku ? (
        <BannerBelumPasti label={(niat.tampilnya(beku) as Tampil | undefined)?.label} sebutan={SEBUTAN[beku]} sibuk={niat.sibuk}
          onUlang={() => void ulangKirim()} onPeriksa={() => void periksa()} />
      ) : null}
      <PesanTolak jawaban={tolak}><BelumTercatat untuk={tolakUntuk} tolak={tolak} /></PesanTolak>

      {tab === "biaya" ? (
        <>
          <Kartu aria-label="Catat biaya">
            {!form ? (
              <div className="flex flex-wrap items-center gap-3">
                <Tombol disabled={kunci || kategori === null || aktif.length === 0} onClick={() => { mulai(); setForm(formBiayaKosong(aktif)); }}>Catat biaya</Tombol>
                {kategori !== null && aktif.length === 0 ? <span className="text-sm text-slate-600">Belum ada kategori aktif. Tambah kategori di tab Kategori.</span> : null}
              </div>
            ) : (
              <FormCatat f={form} ubah={setForm} kategori={aktif} admin={admin} kunci={kunci || minta !== null} onSimpan={catat}
                onBatal={() => { setForm(null); setTolak(null); setPesan(null); }} />
            )}
          </Kartu>
          <Kartu aria-label="Daftar biaya" judul="Daftar biaya"
            kanan={<label className="flex items-center gap-2 text-sm">Bulan
              <input type="month" aria-label="Bulan" className="rounded border border-slate-300 px-2 py-1" value={bulan}
                onChange={(e) => { if (rentangBulan(e.target.value)) setBulan(e.target.value); }} />
            </label>}>
            {daftar === null && !pesan ? <p className="text-slate-500">Memuat…</p> : null}
            {daftar !== null && daftar.length === 0 ? <p className="ds-keterangan p-3 text-center">Belum ada biaya bulan ini</p> : null}
            {daftar?.length ? (
              <div className="overflow-x-auto">
                <table className="ds-tabel" aria-label="Daftar biaya">
                  <thead><tr><th>Tanggal</th><th>Bayar dari</th><th>Kategori</th><th>Penerima</th><th>Nomor bukti</th><th>Keterangan</th><th>Petugas</th><th className="text-right">Jumlah</th><th /></tr></thead>
                  <tbody>
                    {daftar.map((b) => (
                      <BarisBiaya key={b.mutasiUangId} b={b} pemilik={pemilik} kunci={kunci} petugas={petugas} kategori={aktif}
                        ubahKat={ubahKat?.id === b.mutasiUangId ? ubahKat : null} setUbahKat={(x) => { mulai(); setBatal(null); setUbahKat(x); }} onSimpanKat={() => void kirimTandai()}
                        batal={batal?.id === b.mutasiUangId ? batal : null} setBatal={(x) => { mulai(); setUbahKat(null); setBatal(x); }} onBatalkan={() => void kirimBatal()} />
                    ))}
                  </tbody>
                  <tfoot><tr><td colSpan={7} className="font-semibold">Total</td><td className="ds-angka-kolom font-semibold" data-testid="total-biaya">{rupiah(total)}</td><td /></tr></tfoot>
                </table>
              </div>
            ) : null}
            {terpotong ? <PesanInfo warna="kuning">Daftar terlalu panjang: hanya sebagian yang tampil.</PesanInfo> : null}
          </Kartu>
        </>
      ) : (
        <TabKategori kategori={kategori} f={formKat} ubah={setFormKat} kunci={kunci} onSimpan={() => void kirimKategori()}
          onBuka={(f) => { mulai(); setFormKat(f); }} onBatal={() => { setFormKat(null); setTolak(null); setPesan(null); }} />
      )}

      {minta ? (
        <DialogPersetujuan toko={toko} jenisAksi="biaya" rincian={minta.rincian} alasanAwal="Biaya oleh admin" keterangan={minta.keterangan}
          onTutup={() => setMinta(null)} onDisetujui={disetujui} />
      ) : null}
    </div>
  );
}

/** "Catat biaya": Bayar dari (Kas kantor or Rekening), Kategori (the active ones), Jumlah, Penerima, Nomor bukti, Catatan. */
function FormCatat({ f, ubah, kategori, admin, kunci, onSimpan, onBatal }: {
  f: FormBiaya; ubah: (f: FormBiaya) => void; kategori: KategoriBiaya[]; admin: boolean; kunci: boolean; onSimpan: () => void; onBatal: () => void;
}) {
  const ada = kategori.some((k) => k.id === f.kategoriBiayaId);
  return (
    <fieldset disabled={kunci} className="flex max-w-md flex-col gap-2" aria-label="Catat biaya">
      <h3 className="font-semibold">Catat biaya</h3>
      <label className="text-sm">Bayar dari{" "}
        <select aria-label="Bayar dari" className="rounded border px-1" value={f.tempat} onChange={(e) => ubah({ ...f, tempat: e.target.value as TempatBiaya })}>
          {TEMPAT_BIAYA.map((t) => <option key={t} value={t}>{LABEL_TEMPAT[t]}</option>)}
        </select>
      </label>
      <label className="text-sm">Kategori{" "}
        <select aria-label="Kategori" className="rounded border px-1" value={ada ? f.kategoriBiayaId : ""} onChange={(e) => ubah({ ...f, kategoriBiayaId: e.target.value })}>
          <option value="">– pilih –</option>
          {kategori.map((k) => <option key={k.id} value={k.id}>{k.nama}</option>)}
        </select>
      </label>
      <InputUang id="jumlah-biaya" label="Jumlah" nilai={f.jumlah} ubah={(n) => ubah({ ...f, jumlah: n })} disabled={kunci} autoFocus />
      <label className="text-sm">Penerima <input aria-label="Penerima" maxLength={80} className="w-full rounded border px-2 py-1" value={f.penerima} onChange={(e) => ubah({ ...f, penerima: e.target.value })} /></label>
      <label className="text-sm">Nomor bukti <input aria-label="Nomor bukti" maxLength={40} className="w-full rounded border px-2 py-1" value={f.nomorBukti} onChange={(e) => ubah({ ...f, nomorBukti: e.target.value })} /></label>
      <label className="text-sm">Catatan <input aria-label="Catatan" maxLength={200} className="w-full rounded border px-2 py-1" value={f.catatan} onChange={(e) => ubah({ ...f, catatan: e.target.value })} /></label>
      {admin ? <p className="text-sm text-slate-600">Admin: biaya di atas batas kas keluar bebas perlu persetujuan pemilik.</p> : null}
      <div className="flex gap-2">
        <Tombol onClick={onSimpan}>Simpan</Tombol>
        <Tombol varian="kedua" onClick={onBatal}>Batal</Tombol>
      </div>
    </fieldset>
  );
}

/** One expense row: a cancellation is shown as one, a cancelled expense is marked; "Ubah kategori" (not on a cancellation row) and the
 *  owner's "Batalkan biaya" (an expense not cancelled yet) open their small form under the row. */
function BarisBiaya({ b, pemilik, kunci, petugas, kategori, ubahKat, setUbahKat, onSimpanKat, batal, setBatal, onBatalkan }: {
  b: BiayaKantorBaris; pemilik: boolean; kunci: boolean; petugas: (uid: string) => string; kategori: KategoriBiaya[];
  ubahKat: { id: string; kategori: string } | null; setUbahKat: (x: { id: string; kategori: string } | null) => void; onSimpanKat: () => void;
  batal: { id: string; alasan: string } | null; setBatal: (x: { id: string; alasan: string } | null) => void; onBatalkan: () => void;
}) {
  const bolehBatal = pemilik && b.jenis === "biaya" && !b.pembatalan && !b.dibatalkan;
  const keterangan = [
    b.jenis === "kas_keluar_lain" ? "Kas keluar lain" : null,
    b.catatan,
  ].filter(Boolean).join(" · ");
  return (
    <>
      <tr data-testid={`biaya-${b.mutasiUangId}`} className={b.dibatalkan ? "text-slate-500" : undefined}>
        <td className="whitespace-nowrap">{tanggalTampil(b.tanggal)}</td>
        <td>{LABEL_TEMPAT[b.tempat]}</td>
        <td data-testid="kategori-biaya">{b.kategoriBiaya ?? TANPA_KATEGORI}</td>
        <td>{b.penerima ?? ""}</td>
        <td>{b.nomorBukti ?? ""}</td>
        <td>
          {b.pembatalan ? <Lencana warna="kuning">Pembatalan biaya</Lencana> : null}
          {b.dibatalkan ? <Lencana warna="merah">Dibatalkan{b.tanggalBatal ? ` ${tanggalTampil(b.tanggalBatal)}` : ""}</Lencana> : null}
          {b.dibatalkan && b.alasanBatal ? <span className="block text-xs">Alasan: {b.alasanBatal}</span> : null}
          {keterangan ? <span className="block">{keterangan}</span> : null}
        </td>
        <td>{petugas(b.dibuatOleh)}</td>
        <td className={`ds-angka-kolom ${b.jumlah < 0 ? "ds-masuk" : "ds-keluar"}`}>{rupiah(b.jumlah)}</td>
        <td className="whitespace-nowrap">
          {!b.pembatalan ? <Tombol varian="kedua" disabled={kunci} onClick={() => setUbahKat({ id: b.mutasiUangId, kategori: kategori.some((k) => k.id === b.kategoriBiayaId) ? b.kategoriBiayaId! : "" })}>Ubah kategori</Tombol> : null}
          {bolehBatal ? <Tombol varian="bahaya" className="ml-1" disabled={kunci} onClick={() => setBatal({ id: b.mutasiUangId, alasan: "" })}>Batalkan biaya</Tombol> : null}
        </td>
      </tr>
      {ubahKat ? (
        <tr><td colSpan={9}>
          <fieldset disabled={kunci} aria-label="Ubah kategori" className="flex flex-wrap items-center gap-2">
            <label className="text-sm">Kategori{" "}
              <select aria-label="Kategori baru" className="rounded border px-1" value={kategori.some((k) => k.id === ubahKat.kategori) ? ubahKat.kategori : ""}
                onChange={(e) => setUbahKat({ ...ubahKat, kategori: e.target.value })}>
                <option value="">{TANPA_KATEGORI}</option>
                {kategori.map((k) => <option key={k.id} value={k.id}>{k.nama}</option>)}
              </select>
            </label>
            <Tombol onClick={onSimpanKat}>Simpan</Tombol>
            <Tombol varian="kedua" onClick={() => setUbahKat(null)}>Batal</Tombol>
          </fieldset>
        </td></tr>
      ) : null}
      {batal ? (
        <tr><td colSpan={9}>
          <fieldset disabled={kunci} aria-label="Batalkan biaya" className="flex flex-wrap items-center gap-2">
            <label className="text-sm">Alasan <input aria-label="Alasan" maxLength={200} autoFocus className="rounded border px-2 py-1" value={batal.alasan}
              onChange={(e) => setBatal({ ...batal, alasan: e.target.value })} /></label>
            <Tombol varian="bahaya" onClick={onBatalkan}>Batalkan biaya</Tombol>
            <Tombol varian="kedua" onClick={() => setBatal(null)}>Batal</Tombol>
          </fieldset>
        </td></tr>
      ) : null}
    </>
  );
}

/** The tab "Kategori": the store's categories (active or not) in their order; "Tambah kategori" and each row's edit of Nama, Urutan, Aktif. */
function TabKategori({ kategori, f, ubah, kunci, onSimpan, onBuka, onBatal }: {
  kategori: KategoriBiaya[] | null; f: FormKategori | null; ubah: (f: FormKategori) => void; kunci: boolean; onSimpan: () => void;
  onBuka: (f: FormKategori) => void; onBatal: () => void;
}) {
  return (
    <Kartu aria-label="Kategori biaya" judul="Kategori"
      kanan={!f ? <Tombol disabled={kunci} onClick={() => onBuka({ id: null, nama: "", urutan: "", aktif: true })}>Tambah kategori</Tombol> : null}>
      {f ? (
        <fieldset disabled={kunci} aria-label={f.id ? "Ubah kategori biaya" : "Tambah kategori"} className="mb-3 flex max-w-md flex-col gap-2">
          <h3 className="font-semibold">{f.id ? "Ubah kategori biaya" : "Tambah kategori"}</h3>
          <label className="text-sm">Nama <input aria-label="Nama" maxLength={60} autoFocus className="w-full rounded border px-2 py-1" value={f.nama} onChange={(e) => ubah({ ...f, nama: e.target.value })} /></label>
          <label className="text-sm">Urutan <input aria-label="Urutan" inputMode="numeric" maxLength={4} className="w-24 rounded border px-2 py-1" value={f.urutan}
            onChange={(e) => ubah({ ...f, urutan: e.target.value.replace(/\D/g, "") })} /></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" aria-label="Aktif" checked={f.aktif} onChange={(e) => ubah({ ...f, aktif: e.target.checked })} /> Aktif</label>
          <div className="flex gap-2">
            <Tombol onClick={onSimpan}>Simpan</Tombol>
            <Tombol varian="kedua" onClick={onBatal}>Batal</Tombol>
          </div>
        </fieldset>
      ) : null}
      {kategori === null ? <p className="text-slate-500">Memuat…</p> : null}
      {kategori !== null && kategori.length === 0 ? <p className="ds-keterangan p-3 text-center">Belum ada kategori</p> : null}
      {kategori?.length ? (
        <table className="ds-tabel" aria-label="Daftar kategori">
          <thead><tr><th>Nama</th><th>Urutan</th><th>Aktif</th><th /></tr></thead>
          <tbody>
            {kategori.map((k) => (
              <tr key={k.id} data-testid={`kategori-${k.id}`}>
                <td>{k.nama}</td>
                <td>{k.urutan}</td>
                <td>{k.aktif ? "Ya" : "Tidak"}</td>
                <td><Tombol varian="kedua" disabled={kunci} aria-label={`Ubah ${k.nama}`}
                  onClick={() => onBuka({ id: k.id, nama: k.nama, urutan: String(k.urutan), aktif: k.aktif })}>Ubah</Tombol></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </Kartu>
  );
}
