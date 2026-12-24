// The count-link phone page (spec 4.9, 7.6): the one route served without a sign-in. A counter opens
// /hitung#k=<code> from a WhatsApp link or a QR code, sees the area and the item list, types the counts, checks
// them and sends them once. It talks to the public function only (adapter.bukaTautanHitung / kirimTautanHitung)
// and knows nothing about users, stores or the catalogue copy.
//   * the code is read from the fragment, then the fragment is removed from the address (history.replaceState);
//     the code is kept for this tab in sessionStorage so a reload still works;
//   * the typed list is kept in localStorage, per link, until an ok answer (a dead battery loses nothing);
//   * a send gets its key once, with the exact body, and is resent with the same key until an answer (4.2);
//   * [rev 3.13] (decisions 277-279) a chat beside the list ("Chat" / "Daftar"): the device reads "rak a", "HPL-0012 5" and
//     fills the same typed list; unread lines go to the count assistant, whose proposals the counter taps (HitungChat.tsx).
import { PESAN_KODE } from "@pos/kontrak";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router";
import { type Adapter, GalatTransport } from "../data/adapter.ts";
import {
  type AcuanJam, acuanJam, adaTanpaSelisih, BATAS_BARIS_KIRIM, bacaIsian, bacaSimpanan, type BarangTautanHitung, type BarisKirimHitung,
  daftarTautanLain, denganTambahan, gabungDaftar,
  hapusKunci, hapusSimpanan, type InfoTautanHitung, isianBerselisih, type IsianHitung, KODE_TAUTAN_MATI, KODE_TRANSPORT_PASTI, kodeDariHash, kodeTersimpan,
  type KirimTertunda, kunciSimpanan, majukanJam,
  type MetaTautan, pengaturanHitung, perangkatHitung, pesanHilang, pesanJamSalah, pesanTerlaluBanyak, pisahHilang, satuanAwal, selisihKirim, simpanKode,
  type Simpanan, simpananBerselisih, simpananKosong, susunBaris, tolakTawaran, tulisKunci, tulisSimpanan, ukurBedaJam, ukurSelisihJam, waktuKetik, type WaktuKetik,
} from "../data/hitung.ts";
import { gabungBagian } from "../data/hitung-chat.ts";
import { KotakQty } from "../komponen/KotakQty.tsx";
import { denganBatas, kunciBaru } from "../data/kirim.ts";
import { PanelChat, PertanyaanGanda, useObrolan } from "./HitungChat.tsx";
import { Besar, Kotak } from "./hitung-ui.tsx";
import type { Jawaban } from "@pos/kontrak";

const BATAS_TAMPIL = 40;

/** A code's Indonesian text; a code with none (a transport code such as ASAL_TIDAK_BOLEH) reads as a system error,
 *  and the screen shows the code itself under it. */
const teksKode = (kode: string): string =>
  (kode === "KETIKAN_SALAH" ? "Tulis angka saja, misalnya 12 atau 12,5" : PESAN_KODE[kode] ?? PESAN_KODE.GALAT_SISTEM ?? kode);
/** The text of an entry that is not valid: the reader's own sentence when it made one, else the code's. */
const teksQtySalah = (q: { kode: string; pesan?: string }): string => q.pesan ?? teksKode(q.kode);
/** [rev 3.56] On a recount link: its rows replace the area's earlier ones, so an item left out counts for nothing there. */
const PESAN_HITUNG_ULANG = "Hitung ulang: hitung SEMUA barang di area ini. Hitungan lama area ini diganti; barang yang tidak diisi tidak dipakai lagi.";
const PESAN_KUNCI = "Pengiriman sebelumnya belum pasti. Kirim ulang dulu; setelah ada jawaban, Anda bisa mengubah hitungan.";
const kunciIsian = (area: string, barangId: string) => `${area}\u0000${barangId}`;
const sibukGalat = (e: unknown): boolean => e instanceof GalatTransport && (e.kode === "resource-exhausted" || e.message === "SIBUK");
/** [rev 3.12] (decision 260) A send the function refused by throwing before it wrote anything, as a refusal answer:
 *  the code is the error's message (MUATAN_TIDAK_VALID, ASAL_TIDAK_BOLEH, GALAT_SISTEM). */
const tolakTransport = (e: GalatTransport, t: KirimTertunda): Jawaban => {
  const kode = /^[A-Z][A-Z_]*$/.test(e.message) ? e.message : "GALAT_SISTEM";
  return { ok: false, kode, pesan: teksKode(kode), aksi: "kirim_hitung", kunci: t.kunci, ulangan: false, ref_galat: null, data: null,
    rincian: null, peringatan: [] };
};

type StatusBuka =
  | { s: "memuat" }
  | { s: "ok"; info: InfoTautanHitung; barang: BarangTautanHitung[] }
  | { s: "tolak"; jawaban: Pick<Jawaban, "kode" | "pesan" | "ref_galat"> }
  | { s: "galat"; sibuk: boolean };

type StatusKirim =
  | { s: "diam" }
  | { s: "mengirim" }
  /** every resend failed: the outcome is unknown, the list and the key are kept */
  | { s: "periksa" }
  | { s: "sibuk" }
  | { s: "tolak"; jawaban: Jawaban };

interface Terkirim {
  jumlahBaris: number;
  waktuDisesuaikan: boolean;
  /** the rows of the send that was answered ok: what the server holds (gabungBagian) */
  baris: BarisKirimHitung[];
}

interface Tawaran {
  kunci: string;
  simpanan: Simpanan;
}

export function Hitung({ adapter }: { adapter: Adapter }) {
  const lokasi = useLocation();
  // Read, never changed here: React runs initialisers twice in development, so the removal is in an effect.
  const [kode] = useState<string | null>(() => kodeDariHash(lokasi.hash) ?? kodeTersimpan());
  const [perangkat] = useState(perangkatHitung);
  const [buka, setBuka] = useState<StatusBuka>({ s: "memuat" });
  const [percobaan, setPercobaan] = useState(0);
  const [simpanan, setSimpanan] = useState<Simpanan>(() => (kode ? bacaSimpanan(kode) : simpananKosong()));
  const [layar, setLayar] = useState<"isi" | "ringkas">("isi");
  const [kirim, setKirim] = useState<StatusKirim>({ s: "diam" });
  const [terkirim, setTerkirim] = useState<Terkirim | null>(null);
  const [areaAktif, setAreaAktif] = useState<string | null>(null);
  const [cari, setCari] = useState("");
  const [hanyaIsi, setHanyaIsi] = useState(false);
  const [tampil, setTampil] = useState(BATAS_TAMPIL);
  const [catatan, setCatatan] = useState<string | null>(null);
  const [catatanTab, setCatatanTab] = useState(false);
  const [tawaran, setTawaran] = useState<Tawaran[]>([]);
  const [tampilan, setTampilan] = useState<"daftar" | "chat">("daftar");
  /** [rev 3.56] the red box's text while the newest measured open found the phone's clock more than 2 minutes wrong: the list takes no
   *  new typing then. In memory only: a page loaded again measures anew. */
  const [jamSalah, setJamSalah] = useState<string | null>(null);
  const hidup = useRef(true);
  const simpananRef = useRef(simpanan);
  simpananRef.current = simpanan;
  const metaRef = useRef<MetaTautan | null>(null);
  /** [rev 3.56] the phone's two clocks when the offset in metaRef was measured, taken on at each change of visibility */
  const jamRef = useRef<AcuanJam | null>(null);
  const waktuKini = useCallback((): WaktuKetik => waktuKetik(metaRef.current?.selisih_jam_ms, jamRef.current), []);

  // The fragment never stays in the address bar (a screenshot or a shared page address would carry the code).
  useEffect(() => {
    if (!kode) return;
    simpanKode(kode);
    if (window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
  }, [kode]);

  useEffect(() => {
    hidup.current = true;
    return () => {
      hidup.current = false;
    };
  }, []);

  // [rev 3.56] What the two clocks say is judged apart for the time the page was visible and the time it was hidden (the phone may have slept)
  useEffect(() => {
    const ubah = () => {
      if (jamRef.current) jamRef.current = majukanJam(jamRef.current, document.visibilityState !== "visible");
    };
    document.addEventListener("visibilitychange", ubah);
    return () => document.removeEventListener("visibilitychange", ubah);
  }, []);

  /** The list as it is now, in the ref at once (a send reads it before React has rendered) and in the state. */
  const taruh = useCallback((baru: Simpanan) => {
    simpananRef.current = baru;
    setSimpanan(baru);
  }, []);
  /** Changes the list, and writes it to storage in the same step: a lost connection or a dead battery must find it there. */
  const ubahSimpanan = useCallback((f: (s: Simpanan) => Simpanan) => {
    const f1 = f(simpananRef.current);
    const baru: Simpanan = metaRef.current ? { ...f1, tautan: metaRef.current } : f1;
    if (kode) tulisSimpanan(kode, baru);
    taruh(baru);
  }, [kode, taruh]);

  // [rev 3.12] Two tabs on one link: another tab wrote this link's list, so read it again instead of overwriting it
  useEffect(() => {
    if (!kode) return;
    const kunci = kunciSimpanan(kode);
    const ubah = (e: StorageEvent) => {
      if (e.storageArea !== localStorage || (e.key !== null && e.key !== kunci)) return;
      taruh(bacaSimpanan(kode));
      setKirim({ s: "diam" });
      setCatatanTab(true);
    };
    window.addEventListener("storage", ubah);
    return () => window.removeEventListener("storage", ubah);
  }, [kode, taruh]);

  // buka: a fresh open on every visit; the link's state is decided by the database each time (7.6)
  useEffect(() => {
    if (!kode) return;
    let batal = false;
    setBuka({ s: "memuat" });
    void (async () => {
      try {
        const dikirim = Date.now();
        const h = await adapter.bukaTautanHitung(kode, perangkat);
        const jam = acuanJam();
        const tiba = jam.dinding;
        if (batal) return;
        if (h.jawaban.ok && h.jawaban.data) {
          const info = h.jawaban.data.tautan;
          const daftar = h.barang ?? [];
          const peta = new Map(daftar.map((b) => [b.barang_id, b]));
          // [rev 3.56] kept with the list (written with its next change), so a reload does not lose it
          const selisih_jam_ms = ukurSelisihJam(h.waktu_server, dikirim, tiba, simpananRef.current.tautan?.selisih_jam_ms);
          const meta: MetaTautan = { toko_nama: info.toko_nama, judul: info.judul, area: info.area, stok_opname_id: info.stok_opname_id,
            ...(selisih_jam_ms === undefined ? {} : { selisih_jam_ms }) };
          metaRef.current = meta;
          jamRef.current = jam;
          // [rev 3.56] an open that measured nothing neither sets nor clears it
          const beda = ukurBedaJam(h.waktu_server, dikirim, tiba);
          if (beda !== undefined) setJamSalah(pesanJamSalah(beda));
          // [rev 3.56] what was typed before any measurement takes this first one, written at once: a later one is not for it
          if (selisih_jam_ms !== undefined && adaTanpaSelisih(simpananRef.current)) ubahSimpanan((s) => simpananBerselisih(s, selisih_jam_ms));
          setBuka({ s: "ok", info, barang: daftar });
          setAreaAktif((a) => a ?? info.area[0] ?? null);
          // a send whose outcome is unknown keeps its list as it is (decision 260); otherwise an entry whose item or
          // unit is not on the list any more cannot be sent and is dropped, and said so
          const sekarang = simpananRef.current;
          if (!sekarang.kirim?.tak_pasti) {
            const { sisa, hilang } = pisahHilang(sekarang.isian, peta);
            if (sisa.length !== sekarang.isian.length) ubahSimpanan((s) => ({ ...s, isian: pisahHilang(s.isian, peta).sisa, kirim: null }));
            setCatatan(hilang.length > 0 ? pesanHilang(hilang, peta) : null);
            // [rev 3.12] (decision 261) a recount link starts fresh: no kept rows of the count are offered
            setTawaran(info.hitung_ulang ? [] : daftarTautanLain(kode, meta));
          }
        } else setBuka({ s: "tolak", jawaban: h.jawaban });
      } catch (e) {
        if (!batal) setBuka({ s: "galat", sibuk: sibukGalat(e) });
      }
    })();
    return () => {
      batal = true;
    };
  }, [adapter, kode, perangkat, percobaan]);

  const barang = useMemo(() => new Map(buka.s === "ok" ? buka.barang.map((b) => [b.barang_id, b]) : []), [buka]);
  const isianPeta = useMemo(() => new Map(simpanan.isian.map((x) => [kunciIsian(x.area, x.barang_id), x])), [simpanan.isian]);

  /** A change of the list drops the made-ready send: the next send is another list and gets its own key.
   *  [rev 3.56] `saat` is when the chat message of the entry was written; an entry typed in the list is timed now. Choosing another
   *  unit for a quantity that is there is not a count: the entry keeps its time, its clock offset and its parts. */
  const ubahIsian = useCallback((area: string, b: BarangTautanHitung, teks: string, satuanId?: string, saat?: WaktuKetik) => {
    ubahSimpanan((s) => {
      const k = kunciIsian(area, b.barang_id);
      const lama = s.isian.find((x) => kunciIsian(x.area, x.barang_id) === k);
      const satuan = satuanId ?? lama?.satuan_jual_id ?? satuanAwal(b)?.satuan_jual_id ?? "";
      const rest = s.isian.filter((x) => kunciIsian(x.area, x.barang_id) !== k);
      // an empty box is dropped, unless its unit was changed: the choice is kept for when the count is typed
      const bawaan = satuan === (satuanAwal(b)?.satuan_jual_id ?? "");
      const hanyaSatuan = !saat && lama !== undefined && lama.teks === teks && lama.satuan_jual_id !== satuan;
      const isian: IsianHitung[] = teks.trim() === "" && bawaan ? rest : [...rest, hanyaSatuan ? { ...lama, satuan_jual_id: satuan }
        : { area, barang_id: b.barang_id, satuan_jual_id: satuan, teks, ...(saat ?? waktuKini()), nama: b.nama }];
      return { ...s, isian, kirim: null };
    });
    setKirim({ s: "diam" });
    setCatatanTab(false);
  }, [ubahSimpanan, waktuKini]);

  /** [rev 3.56] "Tambah": the entry shows the sum and keeps both quantities, each with its own time. */
  const tambahIsian = useCallback((area: string, b: BarangTautanHitung, jumlah: string, tambahan: string, saat: WaktuKetik) => {
    const k = kunciIsian(area, b.barang_id);
    ubahSimpanan((s) => ({ ...s, isian: s.isian.map((x) => (kunciIsian(x.area, x.barang_id) === k ? denganTambahan(x, jumlah, { teks: tambahan, ...saat }) : x)), kirim: null }));
    setKirim({ s: "diam" });
    setCatatanTab(false);
  }, [ubahSimpanan]);

  // [rev 3.13] the chat fills the SAME typed list, keyed by item AND area, through the list's own writer
  const obrolan = useObrolan({
    adapter, kode: kode ?? "", perangkat, area: buka.s === "ok" ? buka.info.area : [], daftar: buka.s === "ok" ? buka.barang : [], barang, simpanan,
    simpananRef, ubahSimpanan, isiEntri: ubahIsian, tambahEntri: tambahIsian, waktuTulis: waktuKini, hidup,
  });

  const selesaiKirim = useCallback((j: Jawaban, t: KirimTertunda, ulangi: (lama: KirimTertunda) => void) => {
    if (!hidup.current) return;
    if (j.ok) {
      // the only place the kept list is cleared: a confirmed send (an ok, or the replay of one)
      if (kode) hapusSimpanan(kode);
      taruh(simpananKosong());
      // [rev 3.56] the parts of a "Tambah" are one line for the counter, in the count of rows too
      const tampil = gabungBagian(t.baris);
      setTerkirim({
        jumlahBaris: Number((j.data as { jumlah_baris?: number } | null)?.jumlah_baris ?? t.baris.length) - (t.baris.length - tampil.length), baris: tampil,
        waktuDisesuaikan: j.peringatan.some((p) => p.kode === "WAKTU_PONSEL_DISESUAIKAN"),
      });
      setKirim({ s: "diam" });
      return;
    }
    // [rev 3.12] (decision 260) A new key refused as already used, while another send of this link whose outcome
    // is unknown is kept: that one may be what the server holds. Replay it, under its own key.
    if (j.kode === "TAUTAN_SUDAH_DIPAKAI" && kode) {
      const lain = bacaSimpanan(kode);
      if (lain.kirim?.tak_pasti && lain.kirim.kunci !== t.kunci) {
        taruh(lain);
        ulangi(lain.kirim);
        return;
      }
    }
    // a refusal is a definite answer: the list may be changed again; the summary shows the refusal (a resend made
    // from the locked screen after a reload would otherwise land on the list, which shows none)
    ubahSimpanan((x) => (x.kirim?.kunci === t.kunci ? { ...x, kirim: { ...x.kirim, tak_pasti: false } } : x));
    setKirim({ s: "tolak", jawaban: j });
    setLayar("ringkas");
  }, [kode, taruh, ubahSimpanan]);

  /** One send, resent with the SAME key and body while the outcome is unknown (6.3 rule 2). */
  const kirimTertunda: (t: KirimTertunda) => Promise<void> = useCallback(async (t0: KirimTertunda) => {
    let t = t0;
    if (!kode) return;
    setKirim({ s: "mengirim" });
    const { jeda, acak, tidur, batasTry } = pengaturanHitung;
    for (let i = 0; i <= jeda.length; i++) {
      if (i > 0) await tidur(jeda[i - 1]! + Math.floor(acak() * 500));
      if (!hidup.current) return;
      try {
        const h = await denganBatas(() => adapter.kirimTautanHitung({ kode, perangkat, ...t }), batasTry);
        selesaiKirim(h.jawaban, t, (lama) => void kirimTertunda(lama));
        return;
      } catch (e) {
        if (sibukGalat(e)) {
          if (hidup.current) setKirim({ s: "sibuk" });
          return;
        }
        // [rev 3.12] (decision 260) thrown before anything was written: definite, never resent; but only while no
        // earlier try of this key ended unknown (that copy may have arrived, so the list must stay locked)
        if (e instanceof GalatTransport && KODE_TRANSPORT_PASTI.has(e.kode) && !t.pernah_ragu) {
          selesaiKirim(tolakTransport(e, t), t, (lama) => void kirimTertunda(lama));
          return;
        }
        if (!t.pernah_ragu) {
          t = { ...t, pernah_ragu: true };
          const kunci = t.kunci;
          ubahSimpanan((x) => (x.kirim?.kunci === kunci ? { ...x, kirim: { ...x.kirim, pernah_ragu: true } } : x));
        }
      }
    }
    if (hidup.current) setKirim({ s: "periksa" });
  }, [adapter, kode, perangkat, selesaiKirim, ubahSimpanan]);

  const kirimSekarang = () => {
    if (!kode) return;
    // another tab may have made a send meanwhile: look at what is kept before making a key
    const tersimpan = bacaSimpanan(kode);
    if (!simpanan.kirim && tersimpan.kirim?.tak_pasti) {
      taruh(tersimpan);
      setKirim({ s: "diam" });
      return;
    }
    // the key is made once for the finished list and kept (with the exact body) until an ok answer; the send is
    // uncertain (tak_pasti) from the first try until a definite answer (decision 260)
    let t = simpanan.kirim;
    if (!t) {
      // [rev 3.56] the offset measured at the open is frozen with the body: never measured again on a resend. Each row's time
      // is made to fit it here, so a row typed under another offset still gets its own true time
      const selisih_jam_ms = selisihKirim(simpanan.isian, metaRef.current?.selisih_jam_ms);
      const baris = susunBaris(simpanan.isian, barang, selisih_jam_ms);
      // [rev 3.12] over the function's cap: refused here, before a key is made (the summary says so)
      if (!baris || baris.length > BATAS_BARIS_KIRIM) return;
      t = { kunci: kunciBaru(), waktu_kirim_ponsel: new Date().toISOString(), ...(selisih_jam_ms === undefined ? {} : { selisih_jam_ms }), baris,
        tak_pasti: true };
      ubahSimpanan((s) => ({ ...s, kirim: t }));
    } else if (!t.tak_pasti) {
      t = { ...t, tak_pasti: true };
      const baru = t;
      ubahSimpanan((s) => ({ ...s, kirim: baru }));
    }
    void kirimTertunda(t);
  };

  /** "Ya": the old link's rows in this link's areas join this list (what is typed here wins); the old list loses them. */
  const pakaiTawaran = (t: Tawaran, area: string[], peta: Map<string, BarangTautanHitung>) => {
    if (!kode) return;
    const g = gabungDaftar(simpanan.isian, t.simpanan.isian, area, peta);
    // [rev 3.56] a row whose own list never measured an offset takes the one measured here
    ubahSimpanan((s) => ({ ...s, isian: isianBerselisih(gabungDaftar(s.isian, t.simpanan.isian, area, peta).isian, metaRef.current?.selisih_jam_ms), kirim: null }));
    if (g.sisaLama.length === 0) hapusKunci(t.kunci);
    else tulisKunci(t.kunci, { ...t.simpanan, isian: g.sisaLama });
    if (g.hilang.length > 0) setCatatan(pesanHilang(g.hilang, peta));
    setTawaran((x) => x.slice(1));
  };

  // ---- screens ----
  if (!kode) {
    return (
      <Kerangka>
        <Kotak warna="kuning">Tautan hitung tidak lengkap. Buka lagi tautan atau kode QR dari pemilik.</Kotak>
      </Kerangka>
    );
  }
  if (terkirim) {
    return (
      <Kerangka>
        <h1 className="text-2xl font-bold text-green-800">Hitungan terkirim</h1>
        <Kotak warna="hijau">{terkirim.jumlahBaris} baris sudah diterima. Terima kasih. Tautan ini sudah dipakai dan tidak bisa dipakai lagi.</Kotak>
        <section aria-label="Baris yang diterima" className="rounded border border-slate-300 bg-white p-3">
          <h2 className="font-semibold">Baris yang diterima</h2>
          <DaftarBaris baris={terkirim.baris} barang={barang} />
        </section>
        {terkirim.waktuDisesuaikan ? <Kotak warna="kuning">{PESAN_KODE.WAKTU_PONSEL_DISESUAIKAN}</Kotak> : null}
      </Kerangka>
    );
  }
  const terisi = simpanan.isian.filter((x) => x.teks.trim() !== "");
  const adaDaftar = terisi.length > 0;
  if (buka.s === "memuat") return <Kerangka><p className="text-slate-600">Memuat tautan…</p></Kerangka>;
  if (buka.s === "galat") {
    return (
      <Kerangka>
        <Kotak warna="kuning">{buka.sibuk ? `${PESAN_KODE.SIBUK}. Tunggu sebentar.` : "Tidak ada koneksi."}{adaDaftar ? " Hitungan Anda tersimpan di ponsel ini." : ""}</Kotak>
        <Besar onClick={() => setPercobaan((n) => n + 1)}>Coba lagi</Besar>
      </Kerangka>
    );
  }
  if (buka.s === "tolak") {
    const mati = KODE_TAUTAN_MATI.has(buka.jawaban.kode);
    const kirimUlang = simpanan.kirim?.tak_pasti === true;
    return (
      <Kerangka>
        <Kotak warna="merah">
          <div className="font-semibold">{teksKode(buka.jawaban.kode)}</div>
          <div className="text-xs">Kode: <span className="font-mono">{buka.jawaban.kode}</span></div>
        </Kotak>
        {mati ? <p className="font-semibold">Minta tautan baru ke pemilik</p> : null}
        {adaDaftar ? <p className="text-sm text-slate-700">Hitungan yang sudah Anda ketik tetap tersimpan di ponsel ini.</p> : null}
        {kirimUlang ? (
          <>
            <p className="text-sm text-slate-700">Pengiriman terakhir mungkin sudah sampai. Kirim ulang untuk memastikan; hitungan tidak akan tercatat dua kali.</p>
            <DaftarBaris baris={gabungBagian(simpanan.kirim!.baris)} barang={barang} />
            <StatusKirimTampil status={kirim} tertunda={simpanan.kirim} barang={barang} />
            {kirim.s === "diam" || kirim.s === "periksa" || kirim.s === "sibuk" ? <Besar onClick={() => void kirimTertunda(simpanan.kirim!)}>Kirim ulang</Besar> : null}
          </>
        ) : null}
      </Kerangka>
    );
  }

  const { info } = buka;
  const area = areaAktif ?? info.area[0] ?? "";
  const salahSemua = terisi.filter((x) => {
    const b = barang.get(x.barang_id);
    return !b || bacaIsian(x, b).jenis === "salah";
  });

  // [rev 3.12] (decision 260) A send whose outcome is unknown locks the list: only "Kirim ulang" (the same key) is left
  if (simpanan.kirim?.tak_pasti) {
    const mengirim = kirim.s === "mengirim";
    return (
      <Kerangka>
        <h1 className="text-xl font-bold">Pengiriman belum pasti</h1>
        <Kotak warna="kuning">{PESAN_KUNCI}</Kotak>
        <section aria-label="Baris yang dikirim" className="rounded border border-slate-300 bg-white p-3">
          <h2 className="font-semibold">Baris yang dikirim</h2>
          <DaftarBaris baris={gabungBagian(simpanan.kirim.baris)} barang={barang} />
        </section>
        <StatusKirimTampil status={kirim} tertunda={simpanan.kirim} barang={barang} />
        <Besar onClick={kirimSekarang} disabled={mengirim}>{mengirim ? "Mengirim…" : "Kirim ulang"}</Besar>
      </Kerangka>
    );
  }

  if (layar === "ringkas") {
    const baris = susunBaris(simpanan.isian, barang);
    const sibukKirim = kirim.s === "mengirim";
    const kebanyakan = (baris?.length ?? 0) > BATAS_BARIS_KIRIM;
    return (
      <Kerangka>
        {jamSalah ? <Kotak warna="merah">{jamSalah}</Kotak> : null}
        <h1 className="text-xl font-bold">Periksa hitungan</h1>
        <p className="text-sm text-slate-700">{info.toko_nama} · {info.judul} · {info.nama_penghitung}</p>
        {info.hitung_ulang ? <Kotak warna="kuning">{PESAN_HITUNG_ULANG}</Kotak> : null}
        {info.area.map((a) => {
          const daftar = terisi.filter((x) => x.area === a);
          return (
            <section key={a} aria-label={`Area ${a}`} className="rounded border border-slate-300 bg-white p-3">
              <h2 className="font-semibold">Area {a}</h2>
              {daftar.length === 0 ? <p className="text-sm text-amber-800">Belum ada hitungan di area ini.</p> : (
                <ul className="mt-1 divide-y divide-slate-200">
                  {daftar.map((x) => {
                    const b = barang.get(x.barang_id);
                    const s = b?.satuan.find((u) => u.satuan_jual_id === x.satuan_jual_id);
                    const q = b ? bacaIsian(x, b) : null;
                    return (
                      <li key={x.barang_id} className="flex items-baseline justify-between gap-2 py-1.5">
                        <span className="min-w-0 break-words">{b?.nama ?? x.barang_id}</span>
                        {q?.jenis === "salah" ? <span className="text-sm font-semibold text-red-700">{teksQtySalah(q)}</span>
                          : <span className="shrink-0 font-semibold">{q?.jenis === "ok" ? q.qty.replace(".", ",") : ""} {s?.satuan}</span>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
        <p className="text-sm text-slate-700">Setelah dikirim, tautan ini tidak bisa dipakai lagi.</p>
        {salahSemua.length > 0 ? <Kotak warna="kuning">Ada {salahSemua.length} isian yang belum benar. Kembali dan perbaiki dulu.</Kotak> : null}
        {kebanyakan ? <Kotak warna="kuning">{pesanTerlaluBanyak(baris!.length)}</Kotak> : null}
        <StatusKirimTampil status={kirim} tertunda={simpanan.kirim} barang={barang} onPerbaiki={() => { setKirim({ s: "diam" }); setLayar("isi"); }} />
        <div className="flex flex-col gap-2">
          <Besar onClick={kirimSekarang} disabled={sibukKirim || !baris || kebanyakan || salahSemua.length > 0}>
            {sibukKirim ? "Mengirim…" : `Kirim hitungan (${gabungBagian(baris ?? []).length} baris)`}
          </Besar>
          <Besar varian="kedua" onClick={() => { setKirim({ s: "diam" }); setLayar("isi"); }} disabled={sibukKirim}>Kembali</Besar>
        </div>
      </Kerangka>
    );
  }

  const q = cari.trim().toLowerCase();
  const cocok = buka.barang.filter((b) => {
    if (hanyaIsi && !isianPeta.get(kunciIsian(area, b.barang_id))?.teks.trim()) return false;
    if (!q) return true;
    return `${b.nama} ${b.kode} ${b.nama_toqoo ?? ""}`.toLowerCase().includes(q);
  });
  const diisiDiArea = terisi.filter((x) => x.area === area).length;

  return (
    <Kerangka lebar>
      {jamSalah ? <Kotak warna="merah">{jamSalah}</Kotak> : null}
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-bold leading-tight">{info.judul}</h1>
        <p className="text-sm text-slate-700">{info.toko_nama}</p>
        <p className="text-sm text-slate-700">Penghitung: <span className="font-semibold">{info.nama_penghitung}</span></p>
      </header>
      {info.hitung_ulang ? <Kotak warna="kuning">{PESAN_HITUNG_ULANG}</Kotak> : null}
      <div role="group" aria-label="Tampilan" className="flex gap-2">
        {([["chat", "Chat"], ["daftar", "Daftar"]] as const).map(([v, nama]) => (
          <button key={v} type="button" aria-pressed={tampilan === v} onClick={() => setTampilan(v)}
            className={`min-h-12 flex-1 rounded border px-4 text-base font-semibold ${tampilan === v ? "border-blue-800 bg-blue-800 text-white" : "border-slate-300 bg-white"}`}>
            {nama}
          </button>
        ))}
      </div>
      {obrolan.ganda ? <PertanyaanGanda g={obrolan.ganda} jawab={obrolan.jawabGanda} /> : null}
      {tampilan === "chat" ? <PanelChat o={obrolan} area={info.area} /> : null}
      {tampilan === "daftar" && info.area.length > 1 ? (
        <div role="group" aria-label="Area" className="flex flex-wrap gap-2">
          {info.area.map((a) => (
            <button key={a} type="button" aria-pressed={a === area} onClick={() => setAreaAktif(a)}
              className={`min-h-12 rounded border px-4 text-base font-semibold ${a === area ? "border-blue-800 bg-blue-800 text-white" : "border-slate-300 bg-white"}`}>
              {a}
            </button>
          ))}
        </div>
      ) : tampilan === "daftar" ? <p className="text-sm">Area: <span className="font-semibold">{area}</span></p> : null}
      {catatanTab ? <Kotak warna="biru">Daftar ini diubah di tab lain; tampilan diperbarui.</Kotak> : null}
      {catatan ? <Kotak warna="kuning">{catatan}</Kotak> : null}
      {tawaran[0] ? (
        <section aria-label="Hitungan dari tautan sebelumnya" className="flex flex-col gap-2 rounded border border-blue-300 bg-blue-50 p-3">
          <p>Ada hitungan tersimpan dari tautan sebelumnya untuk area ini. Pakai hitungan itu?</p>
          <p className="text-sm text-slate-700">{tawaran[0].simpanan.isian.filter((x) => x.teks.trim() !== "" && info.area.includes(x.area)).length} barang</p>
          <div className="flex gap-2">
            <Besar onClick={() => pakaiTawaran(tawaran[0]!, info.area, barang)}>Ya</Besar>
            <Besar varian="kedua" onClick={() => { tolakTawaran(kode, tawaran[0]!.kunci); setTawaran((t) => t.slice(1)); }}>Tidak</Besar>
          </div>
        </section>
      ) : null}
      {adaDaftar ? <p className="text-sm text-slate-700">Hitungan Anda tersimpan di ponsel ini sampai terkirim.</p> : null}
      {tampilan === "daftar" ? (
        <>
        <input
          type="search" aria-label="Cari barang" placeholder="Cari barang" autoComplete="off" value={cari}
          onChange={(e) => { setCari(e.target.value); setTampil(BATAS_TAMPIL); }}
          className="min-h-12 w-full rounded border border-slate-300 px-3 text-lg"
        />
        <div className="flex items-center justify-between gap-2 text-sm">
          <span>{diisiDiArea} barang diisi di area {area}</span>
          <button type="button" aria-pressed={hanyaIsi} onClick={() => { setHanyaIsi((v) => !v); setTampil(BATAS_TAMPIL); }}
            className={`min-h-10 rounded border px-3 font-semibold ${hanyaIsi ? "border-blue-800 bg-blue-100" : "border-slate-300 bg-white"}`}>
            Sudah diisi
          </button>
        </div>
        <ul className="flex flex-col gap-2" aria-label="Daftar barang">
          {cocok.slice(0, tampil).map((b) => (
            <BarisBarang key={b.barang_id} b={b} area={area} isian={isianPeta.get(kunciIsian(area, b.barang_id))} ubah={ubahIsian} terkunci={jamSalah !== null} />
          ))}
        </ul>
        {cocok.length === 0 ? <p className="text-slate-600">Tidak ada barang yang cocok.</p> : null}
        {cocok.length > tampil ? <Besar varian="kedua" onClick={() => setTampil((n) => n + BATAS_TAMPIL)}>Tampilkan lebih banyak</Besar> : null}
        </>
      ) : null}
      <div className="sticky bottom-0 -mx-3 border-t border-slate-300 bg-white p-3">
        <Besar onClick={() => { setKirim({ s: "diam" }); setLayar("ringkas"); }} disabled={terisi.length === 0 || obrolan.menunggu || obrolan.adaMenunggu}>
          Periksa dan kirim ({terisi.length} barang)
        </Besar>
      </div>
    </Kerangka>
  );
}

const BarisBarang = memo(function BarisBarang({ b, area, isian, ubah, terkunci }: {
  b: BarangTautanHitung; area: string; isian: IsianHitung | undefined; ubah: (area: string, b: BarangTautanHitung, teks: string, satuanId?: string) => void;
  terkunci: boolean;
}) {
  const satuanId = isian?.satuan_jual_id ?? satuanAwal(b)?.satuan_jual_id ?? "";
  const satuan = b.satuan.find((s) => s.satuan_jual_id === satuanId);
  const hasil = isian ? bacaIsian(isian, b) : null;
  const dasar = b.satuan.find((s) => s.isi === 1)?.satuan;
  const idInput = `jml-${area}-${b.barang_id}`;
  return (
    <li className="rounded border border-slate-300 bg-white p-3">
      <div className="break-words font-semibold leading-snug">{b.nama}</div>
      <div className="text-xs text-slate-600">
        {b.kode}{dasar ? ` · satuan dasar ${dasar}` : ""}{b.pecahan_boleh === true ? " · boleh pecahan" : ""}
      </div>
      {b.nama_toqoo ? <div className="text-xs text-slate-500">Nama lama: {b.nama_toqoo}</div> : null}
      <div className="mt-2 flex items-stretch gap-2">
        <KotakQty
          id={idInput} aria-label={`Jumlah ${b.nama}`} autoComplete="off" placeholder="Jumlah" disabled={terkunci}
          value={isian?.teks ?? ""} onTeks={(t) => ubah(area, b, t)}
          aria-invalid={hasil?.jenis === "salah"}
          className={`min-h-12 w-full min-w-0 flex-1 rounded border px-3 text-right text-xl disabled:bg-slate-100 disabled:text-slate-600 ${hasil?.jenis === "salah" ? "border-red-600" : "border-slate-400"}`}
        />
        {b.satuan.length > 1 ? (
          <select aria-label={`Satuan ${b.nama}`} value={satuanId} disabled={terkunci} onChange={(e) => ubah(area, b, isian?.teks ?? "", e.target.value)}
            className="min-h-12 w-28 shrink-0 rounded border border-slate-400 bg-white px-2 text-base disabled:bg-slate-100 disabled:text-slate-600">
            {b.satuan.map((s) => <option key={s.satuan_jual_id} value={s.satuan_jual_id}>{s.satuan}{s.isi !== 1 ? ` (${s.isi})` : ""}</option>)}
          </select>
        ) : <span className="flex min-w-14 shrink-0 items-center text-base font-semibold">{satuan?.satuan}</span>}
      </div>
      {hasil?.jenis === "salah" ? <p role="alert" className="mt-1 text-sm font-semibold text-red-700">{teksQtySalah(hasil)}</p> : null}
    </li>
  );
});

/** What the last send answered: waiting, an answer lost, the throttle, or a refusal with its bad rows. */
function StatusKirimTampil({ status, tertunda, barang, onPerbaiki }: {
  status: StatusKirim; tertunda: KirimTertunda | null; barang: Map<string, BarangTautanHitung>; onPerbaiki?: () => void;
}) {
  if (status.s === "mengirim") return <Kotak warna="biru">Mengirim…</Kotak>;
  if (status.s === "periksa") {
    return <Kotak warna="kuning">Belum ada jawaban dari server. Hitungan Anda aman di ponsel ini. Tekan Kirim ulang; hitungan tidak akan tercatat dua kali.</Kotak>;
  }
  if (status.s === "sibuk") return <Kotak warna="kuning">{PESAN_KODE.SIBUK}. Tunggu sebentar, lalu tekan Kirim ulang.</Kotak>;
  if (status.s !== "tolak") return null;
  const j = status.jawaban;
  const baris = (j.rincian as { baris?: { indeks: number; kode: string; barang_id: string }[] } | null)?.baris ?? [];
  const mati = KODE_TAUTAN_MATI.has(j.kode);
  return (
    <div role="alert" className="flex flex-col gap-2 rounded border border-red-300 bg-red-50 p-3 text-red-900">
      <div className="font-semibold">{teksKode(j.kode)}</div>
      <div className="text-xs text-red-700">Kode: <span className="font-mono">{j.kode}</span></div>
      {baris.length > 0 ? (
        <ul className="list-disc pl-5 text-sm">
          {baris.map((r) => {
            const nama = barang.get(r.barang_id)?.nama ?? tertunda?.baris[r.indeks - 1]?.barang_id ?? r.barang_id;
            const area = tertunda?.baris[r.indeks - 1]?.area;
            return <li key={r.indeks}>{nama}{area ? ` (${area})` : ""}: {teksKode(r.kode)}</li>;
          })}
        </ul>
      ) : null}
      {mati ? <p className="font-semibold">Minta tautan baru ke pemilik</p> : null}
      {mati ? <p className="text-sm">Hitungan yang sudah Anda ketik tetap tersimpan di ponsel ini.</p> : null}
      {!mati && onPerbaiki ? <Besar varian="kedua" onClick={onPerbaiki}>Perbaiki hitungan</Besar> : null}
    </div>
  );
}

function Kerangka({ children, lebar = false }: { children: React.ReactNode; lebar?: boolean }) {
  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <div className={`mx-auto flex w-full max-w-md flex-col gap-3 p-3 ${lebar ? "" : "pt-6"}`}>{children}</div>
    </main>
  );
}

/** The rows of a send: item, count with its unit, area. */
function DaftarBaris({ baris, barang }: { baris: BarisKirimHitung[]; barang: Map<string, BarangTautanHitung> }) {
  return (
    <ul className="mt-1 divide-y divide-slate-200">
      {baris.map((r, i) => {
        const b = barang.get(r.barang_id);
        const satuan = b?.satuan.find((u) => u.satuan_jual_id === r.satuan_jual_id)?.satuan ?? "";
        return (
          <li key={i} className="flex items-baseline justify-between gap-2 py-1.5">
            <span className="min-w-0 break-words">{b?.nama ?? r.barang_id.slice(0, 8)} <span className="text-xs text-slate-500">({r.area})</span></span>
            <span className="shrink-0 font-semibold">{r.qty.replace(".", ",")} {satuan}</span>
          </li>
        );
      })}
    </ul>
  );
}
