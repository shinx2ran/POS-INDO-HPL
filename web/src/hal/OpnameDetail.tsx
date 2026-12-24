// One stock count (4.9): the areas and their status, the count links (7.6), the review, the approval and the
// cancellation. Every write is an action of the database (mulai/tutup/tarik/setujui/batalkan) or the signed-in
// function buatTautanHitung; each is sent under ONE request key per user intent, kept until the database answers
// ok, and when the outcome is unknown the intent is frozen and can only be sent again as it was (komponen/niat.ts).
// Nothing here changes a quantity: the screen shows what the database answered, after reloading it.
import type { Aksi, DataSetujuiOpname, DataStatusOpname, DataTarikTautanHitung, Jawaban } from "@pos/kontrak";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { cariOpname, kirimBuatTautan, LABEL_STATUS_AREA, LABEL_STATUS_TAUTAN, type BarisRiwayatStok, type BarisTinjau, type HasilBuatTautan, type MasukanBuatTautan, type OpnameRingkas, statusAreaLengkap,
  statusAreaTampil, statusTautan, type TautanOpnameBaris, waktuBerlakuSampai, berlakuSudahLewat } from "../data/opname.ts";
import { labelJenisOpname, labelStatusOpname } from "../data/label-laporan.ts";
import { qtyTampil, waktuTampil } from "../data/waktu.ts";
import { Konfirmasi } from "../komponen/Konfirmasi.tsx";
import { pengaturanKirim, useBaca } from "../komponen/kirim.ts";
import { type HasilTulis, useNiat } from "../komponen/niat.ts";
import { Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";
import { GerbangOpname } from "./Opname.tsx";
import { areaBelum, butuhKeputusanNol, FormPersetujuan, TabelTinjau } from "./OpnameTinjau.tsx";

export function HalOpnameDetail() {
  const { tokoAktif } = useApp();
  const { id = "" } = useParams();
  // one screen state per store and count: switching the store never carries a request or a link over
  return <GerbangOpname>{tokoAktif ? <Detail key={`${tokoAktif.toko.id}/${id}`} toko={tokoAktif.toko.id} id={id} /> : null}</GerbangOpname>;
}

/** `berlaku`: the exact instant of a kept request (a remake keeps it); without it the instant is made from `jam`. */
interface FormTautan { nama: string; area: string[]; hitungUlang: boolean; ikat: boolean; jam: string; berlaku?: string | null }
const formKosong: FormTautan = { nama: "", area: [], hitungUlang: false, ikat: false, jam: "" };

/** A link made on this screen: its code lives only here (7.6: the code is in the first reply and the browser's memory). */
interface TautanBaru { url: string; nama: string }

type Dialog =
  | { jenis: "tutup" }
  | { jenis: "setujui" }
  | { jenis: "batalkan" }
  | { jenis: "tarik"; tautan: TautanOpnameBaris; ulang: boolean };

type Hasil<T> = HasilTulis<T>;

function Detail({ toko, id }: { toko: string; id: string }) {
  const { adapter } = useApp();
  const baca = useBaca();
  const niat = useNiat(toko, { tutupSetelahOk: "sampai-bersih" });
  const [opname, setOpname] = useState<OpnameRingkas | null | undefined>(undefined);
  const [tautan, setTautan] = useState<TautanOpnameBaris[]>([]);
  const [tinjau, setTinjau] = useState<BarisTinjau[]>([]);
  const [riwayat, setRiwayat] = useState<BarisRiwayatStok[]>([]);
  const [tinjauBasi, setTinjauBasi] = useState(false);
  const [galatRiwayat, setGalatRiwayat] = useState<string | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [tolakStatus, setTolakStatus] = useState<Jawaban | null>(null);
  const [tolakTautan, setTolakTautan] = useState<Jawaban | null>(null);
  const [tolakSetujui, setTolakSetujui] = useState<Jawaban | null>(null);
  const [form, setForm] = useState<FormTautan>(formKosong);
  const [baru, setBaru] = useState<Record<string, TautanBaru>>({});
  const [hilang, setHilang] = useState<{ id: string; form: FormTautan } | null>(null);
  const [kosong, setKosong] = useState<string[]>([]);
  const [nol, setNol] = useState<string[]>([]);
  const [catatan, setCatatan] = useState("");
  const [alasan, setAlasan] = useState("");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [selesai, setSelesai] = useState<{ judul: string; data: DataSetujuiOpname; peringatan: Jawaban["peringatan"] } | null>(null);
  const [disalin, setDisalin] = useState<string | null>(null);
  const formRef = useRef<HTMLElement | null>(null);
  // the last signature of the links and the status the heavy review was read for ("" = it must be read again)
  const tanda = useRef("");
  // the offset of the list page this count was last found on (the list is newest first and read by pages)
  const halaman = useRef(0);

  /** [rev 3.56] Whether the review itself was read (a failed one leaves the old table on screen: not to be approved). */
  const muatTinjau = useCallback(async (): Promise<boolean> => {
    const h = await baca(() => adapter.tinjauOpname(toko, id));
    if (h.ok) setTinjau(h.nilai); else setPesan(h.pesan);
    setTinjauBasi(!h.ok);
    // the stock history beside it (decision 280): a failed read leaves the review as it is and says so
    const r = await baca(() => adapter.riwayatStokOpname(toko, id));
    if (r.ok) { setRiwayat(r.nilai); setGalatRiwayat(null); } else setGalatRiwayat(r.pesan);
    return h.ok;
  }, [adapter, baca, toko, id]);

  /** The count and its links (cheap). The review is read again only when something it depends on has changed. */
  const muatRingan = useCallback(async (paksa = false) => {
    const h = await baca(async () => {
      const [d, t] = await Promise.all([cariOpname(adapter, toko, id, halaman.current), adapter.tautanOpname(toko, id)]);
      return { o: d.opname, t, lewati: d.lewati };
    });
    if (!h.ok) {
      if (paksa) tanda.current = "";   // the review this call had to read is still owed
      return setPesan(h.pesan);
    }
    setPesan(null);
    halaman.current = h.nilai.lewati;
    setOpname(h.nilai.o);
    // oldest first, explicitly: the list read may come newest first
    setTautan([...h.nilai.t].sort((a, b) => a.dibuatPada.localeCompare(b.dibuatPada) || a.tautanHitungId.localeCompare(b.tautanHitungId)));
    const o = h.nilai.o;
    if (!o || o.status === "disetujui" || o.status === "dibatalkan") return;
    const sidik = `${o.status}|${h.nilai.t.map((x) => `${x.tautanHitungId}:${x.dibukaPada ?? ""}:${x.dipakaiPada ?? ""}:${x.ditarikPada ?? ""}:${x.jumlahBaris}`).join(",")}`;
    if (paksa || sidik !== tanda.current) {
      // [rev 3.56] only a review that was read settles its signature: after a failed read the next poll reads it again
      tanda.current = (await muatTinjau()) ? sidik : "";
    }
  }, [adapter, baca, toko, id, muatTinjau]);

  useEffect(() => { void muatRingan(true); }, [muatRingan]);

  const status = opname?.status;
  const dibuka = status === "dibuka";
  const ditutup = status === "ditutup";
  const berjalan = dibuka || ditutup;
  // "watch the counting status": the links are read every 10 s while the count is open or closed, not once it is over
  useEffect(() => {
    if (!berjalan) return;
    const t = setInterval(() => { if (document.visibilityState === "visible") void muatRingan(); }, 10_000);
    return () => clearInterval(t);
  }, [berjalan, muatRingan]);

  const statusArea = useMemo(() => (opname ? statusAreaLengkap(opname.area, tinjau) : []), [opname, tinjau]);
  // the approval's choices count only while they still apply: an area counted since it was ticked "kosong", or an item
  // counted since it was ticked "nol", is dropped (the database refuses both). A frozen approval keeps what it sent.
  const belumArea = useMemo(() => areaBelum(statusArea), [statusArea]);
  const perluNol = useMemo(() => (opname ? butuhKeputusanNol(opname, tinjau).map((r) => r.barangId) : []), [opname, tinjau]);
  const bekuSetujuiAwal = niat.tidakPasti("setujui");
  useEffect(() => {
    if (bekuSetujuiAwal) return;
    setKosong((k) => { const x = k.filter((a) => belumArea.includes(a)); return x.length === k.length ? k : x; });
    setNol((k) => { const x = k.filter((b) => perluNol.includes(b)); return x.length === k.length ? k : x; });
  }, [belumArea, perluNol, bekuSetujuiAwal]);
  const kosongBerlaku = bekuSetujuiAwal ? kosong : kosong.filter((a) => belumArea.includes(a));
  const nolBerlaku = bekuSetujuiAwal ? nol : nol.filter((b) => perluNol.includes(b));
  const sekarang = new Date();

  // ---- sending an intent ----

  /** What each frozen intent sends again, and what to do with its answer. */
  const catatan2 = useRef(new Map<string, { aksi: Aksi; tolak: (j: Jawaban | null) => void; ok: (j: Jawaban) => Promise<void> | void }>());

  const terapkan = async <T,>(nama: string, h: Hasil<T>) => {
    const c = catatan2.current.get(nama);
    if (h.jenis === "sibuk") return;
    if (h.jenis === "ok") {
      // [rev 3.56] finished only when the page is read again: until then its button may still be there, and a press sends nothing
      niat.tandai(nama, false);
      c?.tolak(null);
      setInfo(null);
      await c?.ok(h.jawaban as Jawaban);
      await muatRingan(true);
      niat.selesai(nama);
    } else if (h.jenis === "tolak") {
      c?.tolak(h.jawaban as Jawaban);
      // A refusal can mean the stock changed since the review was read (e.g. an item gained
      // stock and now needs a "nol" choice): read the review again so the screen offers it.
      await muatRingan(true);
    } else if (h.jenis === "masuk_ulang") setInfo("Masuk ulang");
    // "periksa": the intent is frozen; the banner below offers the same request again
  };

  const kirim = async <T,>(nama: string, aksi: Aksi, muatan: Record<string, unknown>,
    tolak: (j: Jawaban | null) => void, ok: (j: Jawaban<T>) => Promise<void> | void = () => undefined) => {
    if (niat.tertutup(nama)) return;
    catatan2.current.set(nama, { aksi, tolak, ok: ok as (j: Jawaban) => Promise<void> | void });
    setInfo(null);
    tolak(null);
    await terapkan(nama, await niat.tulis<T>(nama, aksi, muatan));
  };
  const kirimUlang = async (nama: string) => {
    const c = catatan2.current.get(nama);
    if (c) await terapkan(nama, await niat.ulang(nama, c.aksi));
  };
  const periksa = async (nama: string) => {
    const c = catatan2.current.get(nama);
    setInfo(null);
    try {
      const j = await niat.periksa(nama);
      // a send is on its way (the buttons are off then): nothing is asked, nothing is said
      if (j === "sibuk") return;
      if (!j) return setInfo("Belum tercatat di server. Aman dikirim ulang (permintaan yang sama).");
      if (j.ok) return await terapkan(nama, { jenis: "ok", jawaban: j });
      niat.tandai(nama, false);
      c?.tolak(j);
    } catch {
      setInfo("Tidak ada koneksi");
    }
  };

  // ---- the links ----

  /** Send the link request `m` (its key is the intent's: made now, or the kept one); `f` is the form it came from. */
  const kirimBuat = async (m: Omit<MasukanBuatTautan, "toko" | "kunci">, f: FormTautan) => {
    if (niat.tertutup("buat")) return;
    const n = niat.ambil("buat", m);
    const dikirim = { ...(n.muatan as Omit<MasukanBuatTautan, "toko" | "kunci">), toko, kunci: n.kunci };
    const h = await niat.jaga(async () => {
      const x = await kirimBuatTautan(adapter, dikirim, pengaturanKirim.opsi);
      // [rev 3.56] the link exists: a press before the form is empty again must not make a second one
      if (x.jenis === "hasil" && (x.hasil.jawaban.ok || (x.hasil.kode_hilang && x.hasil.tautan_hitung_id))) niat.tutup("buat");
      return x;
    }, "buat");
    if (h === "sibuk") return;
    // an earlier try may have arrived: the request stays frozen until "Kirim ulang" or "Periksa" settles it (as niat.kirimNiat)
    if (h.jenis === "masuk_ulang") { niat.tandai("buat", true); return setInfo("Masuk ulang"); }
    if (h.jenis === "periksa") return niat.tandai("buat", true);
    niat.tandai("buat", false);
    if (h.jenis === "ditolak") return setTolakTautan(h.jawaban);
    const r: HasilBuatTautan = h.hasil;
    if (r.jawaban.ok && r.tautan) {
      const idBaru = r.jawaban.data!.tautan_hitung.id;
      niat.selesai("buat");
      setBaru((x) => ({ ...x, [idBaru]: { url: r.tautan!, nama: dikirim.nama_penghitung } }));
      setHilang(null);
      setForm(formKosong);
      await muatRingan(true);
    } else if (r.kode_hilang && r.tautan_hitung_id) {
      // the first answer was lost: the link exists, nobody holds its code (7.6): withdraw it and make a new one
      niat.selesai("buat");
      setHilang({ id: r.tautan_hitung_id, form: f });
      await muatRingan(true);
    } else if (r.jawaban.ok) {
      niat.selesai("buat");
      await muatRingan(true);
      setInfo("Tautan sudah dibuat, tetapi kodenya tidak tampil di layar ini. Tarik tautan itu lalu buat yang baru.");
    } else setTolakTautan(r.jawaban);
  };

  /** "Buat tautan" (or the new link after a withdrawal: `baruKunci` ends the old intent first, so the key is new). */
  const buat = async (f: FormTautan, baruKunci = false) => {
    if (!opname || niat.tertutup("buat")) return;
    setInfo(null);
    setTolakTautan(null);
    const kini = new Date();
    // a remade link keeps the earlier request's time, unless that time has passed or is too close: then it runs to
    // the end of the day (the default), and the owner is told so
    const lewat = typeof f.berlaku === "string" && berlakuSudahLewat(f.berlaku, kini);
    const jam = f.berlaku !== undefined ? (lewat ? null : f.berlaku) : waktuBerlakuSampai(f.jam, kini);
    if (jam === "salah") return setInfo("Jam berlaku sampai ditulis seperti 15:30");
    if (!f.nama.trim()) return setInfo("Nama penghitung wajib diisi");
    if (f.area.length === 0) return setInfo("Pilih minimal satu area");
    if (baruKunci) niat.selesai("buat");
    await kirimBuat({ stok_opname_id: opname.stokOpnameId, nama_penghitung: f.nama.trim(), area: f.area, hitung_ulang: f.hitungUlang, ikat_ponsel: f.ikat, berlaku_sampai: jam }, lewat ? { ...f, berlaku: null } : f);
    if (lewat) setInfo((x) => x ?? "Jam berlaku tautan lama sudah lewat; tautan baru berlaku sampai akhir hari ini.");
  };

  /** Withdraw a link (tarik_tautan_hitung); with `lalu`, make the new link of that form once the old one is withdrawn. */
  const tarikLalu = async (idT: string, lalu: FormTautan | null) => {
    setDialog(null);
    await kirim<DataTarikTautanHitung>(`tarik:${idT}`, "tarik_tautan_hitung", { versi: 1, tautan_hitung_id: idT }, (j) => {
      // a link that is already withdrawn is as good as withdrawn: the new one is still wanted
      if (j?.kode === "TAUTAN_SUDAH_DITARIK" && lalu) {
        setTolakTautan(null);
        niat.selesai(`tarik:${idT}`);
        void buat(lalu, true);
      } else setTolakTautan(j);
    }, async () => {
      if (lalu) await buat(lalu, true);
    });
  };

  /** Make the form ready for a recount link of these areas (4.9: a recount link may cover any area while the count is open). */
  const siapkanUlang = (area: string[]) => {
    setForm((f) => ({ ...f, area, hitungUlang: true }));
    formRef.current?.scrollIntoView?.({ behavior: "smooth" });
  };

  const salin = async (url: string, nama: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setDisalin(nama);
    } catch {
      setInfo("Tidak bisa menyalin otomatis. Pilih tautan di kotak lalu salin.");
    }
  };

  // ---- the count ----

  const bekuNama = (n: string) => niat.tidakPasti(n);
  const semuaBeku = ["tutup", "buka", "batalkan", ...tautan.map((t) => `tarik:${t.tautanHitungId}`)].filter(bekuNama);

  const tutup = (bukaLagi: boolean) => {
    setDialog(null);
    return kirim<DataStatusOpname>(bukaLagi ? "buka" : "tutup", "tutup_hitung_opname", { versi: 1, stok_opname_id: id, buka_lagi: bukaLagi }, setTolakStatus);
  };
  const batalkan = () => {
    setDialog(null);
    return kirim<DataStatusOpname>("batalkan", "batalkan_opname", { versi: 1, stok_opname_id: id, alasan: alasan.trim() }, setTolakStatus);
  };
  const setujui = () => {
    setDialog(null);
    return kirim<DataSetujuiOpname>("setujui", "setujui_opname", {
      versi: 1, stok_opname_id: id, tidak_dihitung: nolBerlaku.map((b) => ({ barang_id: b, pilihan: "nol" as const })), catatan: catatan.trim() ? catatan.trim() : null,
      area_kosong: kosongBerlaku,
    }, setTolakSetujui, (j) => {
      if (j.data && opname) setSelesai({ judul: opname.judul, data: j.data, peringatan: j.peringatan });
    });
  };

  if (opname === undefined) return pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : <p className="text-slate-500">Memuat…</p>;
  if (opname === null) {
    return (
      <div className="flex flex-col gap-2">
        <PesanInfo warna="kuning">Stok opname tidak ditemukan di toko ini.</PesanInfo>
        <div><Link className="text-blue-700 underline" to="/opname">Kembali ke daftar opname</Link></div>
      </div>
    );
  }

  const urlHidup = tautan.filter((t) => baru[t.tautanHitungId] && statusTautan(t, sekarang) === "berlaku");
  const bekuBuat = bekuNama("buat");
  const bekuSetujui = bekuNama("setujui");

  return (
    <div className="flex max-w-6xl flex-col gap-3">
      <Judul kanan={<Link className="text-sm text-blue-700 underline" to="/opname">Daftar opname</Link>}>{opname.judul}</Judul>
      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
        <span className="rounded bg-slate-200 px-2 py-0.5 font-semibold" data-testid="status-opname">{labelStatusOpname(opname.status)}</span>
        <span>{labelJenisOpname(opname.jenis)}{opname.lengkap ? " · lengkap" : ""}</span>
        <span>Dimulai {waktuTampil(opname.dimulaiPada)}</span>
        {opname.catatan ? <span>· {opname.catatan}</span> : null}
      </div>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {info ? <PesanInfo warna="kuning">{info}</PesanInfo> : null}
      {semuaBeku.map((n) => (
        <BannerBeku key={n} sibuk={niat.sibuk} onUlang={() => void kirimUlang(n)} onPeriksa={() => void periksa(n)}>Pengiriman belum pasti: tidak ada koneksi atau jawaban tidak sampai.</BannerBeku>
      ))}

      {status === "disetujui" ? (
        <>
          {selesai ? <HasilPersetujuan selesai={selesai} /> : <PesanInfo warna="hijau">Opname ini sudah disetujui. Hasilnya ada di <Link className="underline" to="/laporan/opname">Laporan stok opname</Link>.</PesanInfo>}
        </>
      ) : null}
      {status === "dibatalkan" ? <PesanInfo>Opname ini dibatalkan. Tidak ada stok yang berubah.</PesanInfo> : null}

      {berjalan ? (
        <>
          <div className="flex flex-wrap gap-2">
            {dibuka ? <Link className="rounded border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-100" to={`/opname/hitung?opname=${id}`}>Hitung di PC ini</Link> : null}
            {dibuka ? <Tombol disabled={niat.sibuk} onClick={() => setDialog({ jenis: "tutup" })}>Tutup penghitungan</Tombol> : null}
            {ditutup ? <Tombol varian="kedua" disabled={niat.sibuk || bekuSetujui} onClick={() => void tutup(true)}>Buka lagi penghitungan</Tombol> : null}
            <Tombol varian="bahaya" disabled={niat.sibuk || bekuSetujui} onClick={() => setDialog({ jenis: "batalkan" })}>Batalkan opname</Tombol>
          </div>
          <PesanTolak jawaban={tolakStatus} />
          {ditutup ? <PesanInfo>Penghitungan ditutup: tidak ada hitungan baru yang masuk. Periksa hasilnya lalu setujui. Untuk hitung ulang, buka lagi penghitungan dan buat tautan hitung ulang.</PesanInfo> : null}

          <section aria-label="Status area" className="rounded bg-white p-3">
            <h2 className="mb-2 font-semibold">Status area</h2>
            <table aria-label="Status per area" className="w-full text-sm">
              <thead><tr className="border-b text-left"><th className="p-1">Area</th><th>Status</th><th>Penghitung</th><th /></tr></thead>
              <tbody>
                {statusArea.map((a) => {
                  const s = statusAreaTampil(a, tautan);
                  return (
                    <tr key={a.area} className="border-b">
                      <td className="p-1">{a.area}</td>
                      <td data-testid={`status-area-${a.area}`}>{LABEL_STATUS_AREA[s.status]}</td>
                      <td>{s.oleh.join(", ") || "–"}</td>
                      <td className="text-right">{dibuka ? <Tombol varian="kedua" aria-label={`Hitung ulang area ${a.area}`} onClick={() => siapkanUlang([a.area])}>Hitung ulang</Tombol> : null}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          {dibuka ? (
            <section aria-label="Buat tautan hitung" ref={formRef} className="flex flex-col gap-2 rounded bg-white p-3">
              <h2 className="font-semibold">Buat tautan hitung</h2>
              <fieldset disabled={bekuBuat || niat.sibuk} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="flex flex-col text-sm">Nama penghitung
                  <input aria-label="Nama penghitung" maxLength={40} className="rounded border border-slate-300 px-2 py-1" value={form.nama} onChange={(e) => setForm({ ...form, nama: e.target.value })} />
                </label>
                <label className="flex flex-col text-sm">Berlaku sampai jam (WIB, kosong = akhir hari ini)
                  <input aria-label="Berlaku sampai jam" placeholder="15:30" maxLength={5} className="rounded border border-slate-300 px-2 py-1" value={form.jam} onChange={(e) => setForm({ ...form, jam: e.target.value })} />
                </label>
                <fieldset className="flex flex-col gap-1 sm:col-span-2">
                  <legend className="text-sm">Area yang dihitung</legend>
                  <div className="flex flex-wrap gap-3">
                    {opname.area.map((a) => (
                      <label key={a} className="flex items-center gap-1 text-sm">
                        <input type="checkbox" aria-label={`Area ${a}`} checked={form.area.includes(a)}
                          onChange={() => setForm({ ...form, area: form.area.includes(a) ? form.area.filter((x) => x !== a) : [...form.area, a] })} />{a}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <label className="flex items-center gap-2 text-sm sm:col-span-2">
                  <input type="checkbox" aria-label="Hitung ulang" checked={form.hitungUlang} onChange={(e) => setForm({ ...form, hitungUlang: e.target.checked })} />
                  Tautan hitung ulang (menggantikan hitungan area itu yang sebelumnya)
                </label>
                <label className="flex items-center gap-2 text-sm sm:col-span-2">
                  <input type="checkbox" aria-label="Hanya ponsel pertama" checked={form.ikat} onChange={(e) => setForm({ ...form, ikat: e.target.checked })} />
                  Hanya ponsel pertama yang membuka tautan
                </label>
              </fieldset>
              {bekuBuat ? (
                <BannerBeku sibuk={niat.sibuk} onUlang={() => { const t = niat.tertahan("buat"); if (t) void kirimBuat(t.muatan as Omit<MasukanBuatTautan, "toko" | "kunci">, formDari(t.muatan)); }}>
                  Pengiriman belum pasti: isian dikunci. Kirim ulang permintaan yang sama; bila tautan sudah terbuat, Anda diminta menarik dan membuat ulang.
                </BannerBeku>
              ) : null}
              {hilang ? (
                <PesanInfo warna="kuning">
                  <div>Tautan untuk {hilang.form.nama} sudah dibuat, tetapi kodenya tidak sampai ke layar ini. Tarik tautan itu dan buat yang baru.</div>
                  <div className="mt-2"><Tombol disabled={niat.sibuk} onClick={() => void tarikLalu(hilang.id, hilang.form)}>Tarik &amp; buat ulang</Tombol></div>
                </PesanInfo>
              ) : null}
              <PesanTolak jawaban={tolakTautan} />
              {tolakTautan?.kode === "TAUTAN_AREA_BENTROK" ? (
                <p className="text-sm text-slate-700">Area {String((tolakTautan.rincian as { area?: string } | null)?.area ?? "")} ada di tautan {String((tolakTautan.rincian as { nama_penghitung?: string } | null)?.nama_penghitung ?? "")}. Tarik tautan itu dulu, atau pakai tautan hitung ulang.</p>
              ) : null}
              {!bekuBuat ? <div><Tombol disabled={niat.sibuk} onClick={() => void buat(form)}>Buat tautan</Tombol></div> : null}
            </section>
          ) : null}

          {urlHidup.length ? (
            <section aria-label="Tautan siap kirim" className="flex flex-col gap-2 rounded bg-white p-3">
              <h2 className="font-semibold">Tautan siap kirim</h2>
              <p className="text-xs text-slate-600">Tautan hanya tampil di layar ini. Kirim ke penghitung sebelum menutup halaman; bila hilang, tarik tautannya dan buat yang baru.</p>
              {urlHidup.map((t) => {
                const b = baru[t.tautanHitungId]!;
                return (
                  <div key={t.tautanHitungId} className="flex flex-col gap-1 border-t pt-2">
                    <div className="text-sm font-semibold">{b.nama} · {t.area.join(", ")} · berlaku sampai {waktuTampil(t.kedaluwarsaPada)}</div>
                    <input readOnly aria-label={`Tautan ${b.nama}`} className="w-full rounded border border-slate-300 bg-slate-50 px-2 py-1 font-mono text-xs" value={b.url} onFocus={(e) => e.currentTarget.select()} />
                    <div className="flex flex-wrap items-center gap-2">
                      <Tombol varian="kedua" aria-label={`Salin tautan ${b.nama}`} onClick={() => void salin(b.url, b.nama)}>Salin tautan</Tombol>
                      <a className="rounded border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-100" target="_blank" rel="noopener noreferrer"
                        href={`https://wa.me/?text=${encodeURIComponent(`Tautan hitung stok "${opname.judul}" untuk ${b.nama}: ${b.url}`)}`}>Kirim lewat WhatsApp</a>
                      {disalin === b.nama ? <span role="status" className="text-sm text-green-800">Tautan disalin</span> : null}
                    </div>
                  </div>
                );
              })}
            </section>
          ) : null}

          <section aria-label="Tautan hitung" className="rounded bg-white p-3">
            <h2 className="mb-2 font-semibold">Tautan hitung</h2>
            {tautan.length === 0 ? <p className="text-sm text-slate-500">Belum ada tautan hitung</p> : (
              <div className="overflow-x-auto">
                <table aria-label="Daftar tautan hitung" className="w-full text-sm">
                  <thead><tr className="border-b text-left"><th className="p-1">Penghitung</th><th>Area</th><th>Jenis</th><th>Status</th><th>Dibuka</th><th>Dikirim</th><th className="text-right">Baris</th><th>Berlaku sampai</th><th /></tr></thead>
                  <tbody>
                    {tautan.map((t) => {
                      const st = statusTautan(t, sekarang);
                      const punyaKode = !!baru[t.tautanHitungId];
                      return (
                        <tr key={t.tautanHitungId} className="border-b align-top">
                          <td className="p-1">{t.namaPenghitung}</td>
                          <td>{t.area.join(", ")}</td>
                          <td>{t.diketikDiPc ? <span className="font-semibold">Diketik di PC</span> : t.hitungUlang ? "Hitung ulang" : "Biasa"}</td>
                          <td>
                            <div data-testid={`status-tautan-${t.namaPenghitung}`}>{LABEL_STATUS_TAUTAN[st]}</div>
                            {t.ikatPonsel ? <div className="text-xs text-slate-600">hanya ponsel pertama</div> : null}
                            {t.dikirimDariPonselLain ? <div className="text-xs text-amber-800">dikirim dari ponsel lain</div> : null}
                            {st === "ditarik" && t.jumlahBaris > 0 ? <div className="text-xs text-slate-600">hitungannya tidak dihitung</div> : null}
                          </td>
                          <td>{t.dibukaPada ? waktuTampil(t.dibukaPada) : "–"}</td>
                          <td>{t.dipakaiPada ? waktuTampil(t.dipakaiPada) : "–"}</td>
                          <td className="text-right">{t.jumlahBaris}</td>
                          <td>{t.diketikDiPc ? "–" : waktuTampil(t.kedaluwarsaPada)}</td>
                          <td className="whitespace-nowrap text-right">
                            {(st === "berlaku" || st === "dikirim") && !bekuNama(`tarik:${t.tautanHitungId}`) ? (
                              <Tombol varian="kedua" disabled={niat.sibuk} aria-label={`Tarik tautan ${t.namaPenghitung}`} onClick={() => setDialog({ jenis: "tarik", tautan: t, ulang: false })}>Tarik tautan</Tombol>
                            ) : null}
                            {st === "berlaku" && !punyaKode && dibuka ? (
                              <Tombol varian="kedua" disabled={niat.sibuk} aria-label={`Tarik dan buat ulang ${t.namaPenghitung}`} onClick={() => setDialog({ jenis: "tarik", tautan: t, ulang: true })}>Tarik &amp; buat ulang</Tombol>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <TabelTinjau opname={opname} tinjau={tinjau} tautan={tautan} riwayat={riwayat} galatRiwayat={galatRiwayat} bisaUlang={dibuka} onHitungUlang={siapkanUlang} />

          {ditutup ? (
            <>
              {bekuSetujui ? (
                <BannerBeku sibuk={niat.sibuk} onUlang={() => void kirimUlang("setujui")} onPeriksa={() => void periksa("setujui")}>
                  Persetujuan belum pasti: tidak ada koneksi atau jawaban tidak sampai. Pilihan area kosong dan barang nol dikunci seperti yang dikirim.
                </BannerBeku>
              ) : null}
              <PesanTolak jawaban={tolakSetujui} />
              {tolakSetujui?.kode === "OPNAME_AREA_BELUM_DIHITUNG" ? (
                <p className="text-sm text-slate-700">Area yang belum dihitung: {((tolakSetujui.rincian as { area?: string[] } | null)?.area ?? []).join(", ")}.</p>
              ) : null}
              {tolakSetujui?.kode === "MUATAN_TIDAK_VALID" && (tolakSetujui.rincian as { sebab?: string } | null)?.sebab === "area_kosong_berisi" ? (
                <p className="text-sm text-slate-700">
                  Area {String((tolakSetujui.rincian as { area?: string } | null)?.area ?? "")} pernah ada hitungannya (juga dari tautan yang ditarik), jadi tidak boleh ditandai kosong. Hitung ulang dengan tautan baru.
                </p>
              ) : null}
              {tolakSetujui?.kode === "OPNAME_BELUM_LENGKAP" ? (
                <ul aria-label="Barang belum dihitung" className="list-disc pl-6 text-sm text-slate-700">
                  {(((tolakSetujui.rincian as { barang?: { kode: string; nama: string; stok: string }[] } | null)?.barang) ?? []).map((b) => <li key={b.kode}>{b.kode} · {b.nama} (stok {qtyTampil(b.stok)})</li>)}
                </ul>
              ) : null}
              <FormPersetujuan opname={opname} statusArea={statusArea} tinjau={tinjau} kosong={kosongBerlaku} ubahKosong={setKosong} nol={nolBerlaku} ubahNol={setNol}
                catatan={catatan} ubahCatatan={setCatatan} beku={bekuSetujui} sibuk={niat.sibuk} basi={tinjauBasi} onSetujui={() => { setTolakSetujui(null); setDialog({ jenis: "setujui" }); }} />
            </>
          ) : null}
        </>
      ) : null}

      {dialog?.jenis === "tutup" ? (
        <Konfirmasi judul="Tutup penghitungan?" ya="Tutup penghitungan" onYa={() => void tutup(false)} onBatal={() => setDialog(null)}>
          <p>Tidak ada hitungan baru yang masuk setelah ini. Tautan yang belum dipakai mati untuk selamanya; hitung ulang perlu tautan baru.</p>
        </Konfirmasi>
      ) : null}
      {dialog?.jenis === "tarik" ? (
        <Konfirmasi judul="Tarik tautan?" ya={dialog.ulang ? "Tarik & buat ulang" : "Tarik tautan"} bahaya onBatal={() => setDialog(null)}
          onYa={() => void tarikLalu(dialog.tautan.tautanHitungId, dialog.ulang ? { nama: dialog.tautan.namaPenghitung, area: dialog.tautan.area, hitungUlang: dialog.tautan.hitungUlang, ikat: dialog.tautan.ikatPonsel, jam: "" } : null)}>
          <p>Tautan untuk {dialog.tautan.namaPenghitung} ({dialog.tautan.area.join(", ")}) tidak bisa dipakai lagi.</p>
          {dialog.tautan.dipakaiPada ? <p>Hitungan yang sudah dikirim dari tautan ini tidak ikut dihitung; areanya dihitung ulang dengan tautan baru.</p> : null}
          {dialog.ulang ? <p>Tautan baru dengan isian yang sama dibuat setelah ini.</p> : null}
        </Konfirmasi>
      ) : null}
      {dialog?.jenis === "setujui" ? (
        <Konfirmasi judul="Setujui opname?" ya="Setujui" yaNonaktif={tinjauBasi} onYa={() => void setujui()} onBatal={() => setDialog(null)}>
          {opname.jenis === "stok"
            ? <p>Stok barang disesuaikan dengan hasil hitungan ({tinjau.filter((r) => r.selisih !== null && Number(r.selisih) !== 0).length} barang berbeda{nolBerlaku.length ? `, ${nolBerlaku.length} barang dianggap nol` : ""}). Ini tidak bisa dibatalkan.</p>
            : <p>Hasil hitung awal dicatat. Stok awal dimuat terpisah lewat berkas saldo awal. Ini tidak bisa dibatalkan.</p>}
          {kosongBerlaku.length ? <p>Area kosong: {kosongBerlaku.join(", ")}.</p> : null}
        </Konfirmasi>
      ) : null}
      {dialog?.jenis === "batalkan" ? (
        <Konfirmasi judul="Batalkan opname?" ya="Batalkan opname" bahaya yaNonaktif={!alasan.trim()} onYa={() => void batalkan()} onBatal={() => setDialog(null)}>
          <p>Hitungan yang sudah masuk tetap tersimpan sebagai catatan, tetapi tidak ada stok yang berubah. Ini tidak bisa dibatalkan.</p>
          <label className="flex flex-col">Alasan
            <input aria-label="Alasan pembatalan" maxLength={200} className="rounded border border-slate-300 px-2 py-1" value={alasan} onChange={(e) => setAlasan(e.target.value)} autoFocus />
          </label>
        </Konfirmasi>
      ) : null}
    </div>
  );
}

/** The form of a kept link request (its payload without the store and key), to send it again as it was. */
function formDari(m: Record<string, unknown>): FormTautan {
  return {
    nama: String(m.nama_penghitung ?? ""), area: (m.area as string[] | undefined) ?? [], hitungUlang: m.hitung_ulang === true, ikat: m.ikat_ponsel === true,
    jam: "", berlaku: typeof m.berlaku_sampai === "string" ? m.berlaku_sampai : null,
  };
}

function BannerBeku({ children, sibuk, onUlang, onPeriksa }: { children: ReactNode; sibuk: boolean; onUlang: () => void; onPeriksa?: () => void }) {
  return (
    <PesanInfo warna="kuning">
      <div>{children}</div>
      <div className="mt-2 flex gap-2">
        <Tombol disabled={sibuk} onClick={onUlang}>Kirim ulang</Tombol>
        {onPeriksa ? <Tombol varian="kedua" disabled={sibuk} onClick={onPeriksa}>Periksa</Tombol> : null}
      </div>
    </PesanInfo>
  );
}

function HasilPersetujuan({ selesai }: { selesai: { judul: string; data: DataSetujuiOpname; peringatan: Jawaban["peringatan"] } }) {
  const { data, peringatan } = selesai;
  const awal = data.hasil.every((h) => h.qty_sistem === null);
  return (
    <section aria-label="Hasil persetujuan" className="flex flex-col gap-2">
      <PesanInfo warna="hijau">
        Opname {selesai.judul} disetujui: {data.ringkasan.barang_dihitung} barang dihitung{!awal ? `, ${data.ringkasan.barang_selisih} berbeda (plus ${qtyTampil(data.ringkasan.qty_plus)}, minus ${qtyTampil(data.ringkasan.qty_minus)})` : ""}.
      </PesanInfo>
      {peringatan.length ? (
        <ul aria-label="Peringatan" className="list-disc rounded border border-amber-300 bg-amber-50 py-2 pl-6 pr-2 text-sm text-amber-900">
          {peringatan.map((p, i) => {
            const barang = (p.rincian as { barang?: { kode: string }[] } | null)?.barang;
            return <li key={i}>{p.pesan}{barang?.length ? `: ${barang.map((b) => b.kode).join(", ")}` : ""} <span className="font-mono text-xs">({p.kode})</span></li>;
          })}
        </ul>
      ) : null}
      {data.terjual_di_antara.length ? (
        <PesanInfo warna="kuning">Ada penjualan di antara waktu hitung: {data.terjual_di_antara.map((t) => `${t.kode} (${qtyTampil(t.qty)})`).join(", ")}. Periksa selisihnya.</PesanInfo>
      ) : null}
      {data.belum_dihitung.length ? (
        <PesanInfo warna="kuning">Belum dihitung, tetap nol: {data.belum_dihitung.map((b) => b.kode).join(", ")}.</PesanInfo>
      ) : null}
      {data.area_kosong.length ? <PesanInfo>Area kosong: {data.area_kosong.join(", ")}.</PesanInfo> : null}
      <table aria-label="Hasil opname" className="w-full rounded bg-white text-sm">
        <thead><tr className="border-b text-left"><th className="p-1">Kode</th><th>Nama</th><th className="text-right">Dihitung</th>{!awal ? <><th className="text-right">Stok sistem</th><th className="text-right">Selisih</th></> : null}</tr></thead>
        <tbody>
          {data.hasil.map((h) => (
            <tr key={h.barang_id} className="border-b">
              <td className="p-1 font-mono">{h.kode}</td><td>{h.nama}</td><td className="text-right">{qtyTampil(h.qty_hitung)}</td>
              {!awal ? <><td className="text-right">{qtyTampil(h.qty_sistem)}</td><td className="text-right font-semibold">{qtyTampil(h.selisih)}</td></> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
