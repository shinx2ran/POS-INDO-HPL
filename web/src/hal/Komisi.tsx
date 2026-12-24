// The screen "Proyek & Komisi" ([rev 3.52], decisions 383-398; phase K4a): the tab "Proyek" (every selling role: find, add, change, switch
// off a project), for a kasir and a kasir_senior "Belum dibayar" ([rev 3.54], decision 406: who is still owed commission, paid from the drawer)
// and, for the owner only, the tabs "Komisi" (the commission report), "Pembayaran" and "Saldo". No owner read is ever made for a non-owner; the
// database refuses the owner reads for anyone else anyway.
import type { Jawaban } from "@pos/kontrak";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import type { ProyekToko } from "../data/jenis.ts";
import { kunciBaru } from "../data/kirim.ts";
import { useKirim, useBaca } from "../komponen/kirim.ts";
import { TabLaporan } from "../komponen/Laporan.tsx";
import { FormProyek } from "../komponen/ProyekKomisi.tsx";
import { Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";
import { TabBelumDibayar } from "./KomisiBelumDibayar.tsx";
import { TabKomisi } from "./KomisiLaporan.tsx";
import { TabPembayaranKomisi, TabSaldoKomisi } from "./KomisiBayar.tsx";

type Tab = "proyek" | "belum" | "komisi" | "pembayaran" | "saldo";

export function HalKomisi() {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  if (tokoAktif.peran !== "kasir" && tokoAktif.peran !== "kasir_senior" && tokoAktif.peran !== "pemilik") {
    return <PesanInfo warna="kuning">Halaman proyek dan komisi hanya untuk kasir, kasir senior dan pemilik.</PesanInfo>;
  }
  // keyed by store: a switch of the store reopens the screen empty
  return <Fragment key={tokoAktif.toko.id}><IsiKomisi /></Fragment>;
}

function IsiKomisi() {
  const { tokoAktif } = useApp();
  const pemilik = tokoAktif!.peran === "pemilik";
  const [tab, setTab] = useState<Tab>("proyek");
  const pilihan: { kunci: Tab; teks: string }[] = [{ kunci: "proyek", teks: "Proyek" }];
  if (pemilik) pilihan.push({ kunci: "komisi", teks: "Komisi" }, { kunci: "pembayaran", teks: "Pembayaran" }, { kunci: "saldo", teks: "Saldo" });
  else pilihan.push({ kunci: "belum", teks: "Belum dibayar" });
  return (
    <div>
      <div className="jangan-cetak"><Judul>Proyek &amp; Komisi</Judul></div>
      <TabLaporan nama="Tampilan proyek dan komisi" pilihan={pilihan} nilai={tab} ubah={setTab} />
      {tab === "proyek" ? <TabProyek key="proyek" /> : null}
      {tab === "belum" && !pemilik ? <TabBelumDibayar key="belum" /> : null}
      {tab === "komisi" && pemilik ? <TabKomisi key="komisi" /> : null}
      {tab === "pembayaran" && pemilik ? <TabPembayaranKomisi key="pembayaran" /> : null}
      {tab === "saldo" && pemilik ? <TabSaldoKomisi key="saldo" /> : null}
    </div>
  );
}

/** The projects are read this many at a time, every page until a short one. */
const HALAMAN_PROYEK = 100;

type Dialog = { jenis: "baru" } | { jenis: "ubah"; proyek: ProyekToko } | null;

function TabProyek() {
  const { adapter, tokoAktif } = useApp();
  const baca = useBaca();
  const kirim = useKirim();
  const toko = tokoAktif!.toko.id;
  const [cari, setCari] = useState("");
  const [semua, setSemua] = useState(false);
  const [daftar, setDaftar] = useState<ProyekToko[] | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState<string | null>(null);
  /** bumped to read the list again (after a confirmed save) */
  const [ulangBaca, setUlangBaca] = useState(0);
  // per project the last switch-on/off that has no definite answer yet: pressed again it is the same request; the opposite one is a change of its
  // own, so an old answer is never replayed for it (finding 54). [rev 3.56] An answered one (`beres`) stays until the list is read again: its old button
  // is still there, and a press on it is the same request too
  const kunciAktif = useRef(new Map<string, { aktif: boolean; kunci: string; beres?: boolean }>());
  useEffect(() => {
    let batal = false;
    const t = setTimeout(() => {
      void (async () => {
        const h = await baca(async () => {
          const hasil: ProyekToko[] = [];
          for (;;) {
            const hal = await adapter.daftarProyek(toko, cari, HALAMAN_PROYEK, hasil.length, { aktif: semua ? null : true });
            hasil.push(...hal);
            if (hal.length < HALAMAN_PROYEK) return hasil;
          }
        });
        if (batal) return;
        if (h.ok) { setDaftar(h.nilai); setGalat(null); for (const [id, x] of kunciAktif.current) if (x.beres) kunciAktif.current.delete(id); } else setGalat(h.pesan);
      })();
    }, 150);
    return () => { batal = true; clearTimeout(t); };
  }, [adapter, baca, toko, cari, semua, ulangBaca]);

  const simpan = useCallback(async (kunci: string, muatan: Record<string, unknown>): Promise<Jawaban | null> => {
    const h = await kirim("simpan_proyek", toko, kunci, muatan);
    // the list is read again wherever the answer finds the cashier: a form closed meanwhile is not told (FormProyek)
    if (h.jenis === "jawaban" && h.jawaban.ok) setUlangBaca((x) => x + 1);
    return h.jenis === "jawaban" ? h.jawaban : null;
  }, [kirim, toko]);

  const ganti = async (p: ProyekToko) => {
    if (sibuk) return;
    const aktif = !p.aktif;
    const lama = kunciAktif.current.get(p.proyekId);
    const kunci = lama?.aktif === aktif ? lama.kunci : kunciBaru();
    kunciAktif.current.set(p.proyekId, { aktif, kunci });
    setSibuk(p.proyekId);
    setTolak(null);
    setInfo(null);
    const j = await simpan(kunci, { versi: 1, proyek: { id: p.proyekId, aktif } });
    setSibuk(null);
    if (!j) return setInfo("Tidak ada koneksi; coba lagi");
    if (j.ok) return void kunciAktif.current.set(p.proyekId, { aktif, kunci, beres: true });
    kunciAktif.current.delete(p.proyekId);
    setTolak(j);
  };

  return (
    <section aria-label="Daftar proyek">
      <div className="mb-2 flex flex-wrap items-end gap-2">
        <input aria-label="Cari proyek atau tukang" placeholder="Cari proyek atau tukang" autoComplete="off" className="rounded border border-slate-300 px-2 py-1 text-sm"
          value={cari} onChange={(e) => setCari(e.target.value)} />
        <label className="flex items-center gap-1 text-sm">
          <input type="checkbox" aria-label="Tampilkan yang nonaktif" checked={semua} onChange={(e) => setSemua(e.target.checked)} />Tampilkan yang nonaktif
        </label>
        <span className="ml-auto"><Tombol onClick={() => { setTolak(null); setInfo(null); setDialog({ jenis: "baru" }); }}>Proyek baru</Tombol></span>
      </div>
      {galat ? <div className="mb-2"><PesanInfo warna="kuning">{galat}</PesanInfo></div> : null}
      {info ? <div className="mb-2"><PesanInfo warna="kuning">{info}</PesanInfo></div> : null}
      <div className="mb-2"><PesanTolak jawaban={tolak} /></div>
      {daftar ? (
        <div className="overflow-x-auto">
          <table className="w-full bg-white text-sm" aria-label="Proyek">
            <thead>
              <tr className="border-b text-left text-slate-500">
                <th className="px-1">Nama proyek</th><th className="px-1">Tukang</th><th className="px-1">Pemilik rumah</th><th className="px-1">Alamat</th>
                <th className="px-1">Catatan</th><th className="px-1">Status</th><th className="px-1"><span className="sr-only">Aksi</span></th>
              </tr>
            </thead>
            <tbody>
              {daftar.map((p) => (
                <tr key={p.proyekId} className="border-b">
                  <td className="px-1">{p.nama}</td>
                  <td className="px-1">{p.tukangNama}</td>
                  <td className="px-1">{p.pemilikRumah ?? ""}</td>
                  <td className="px-1">{p.alamat ?? ""}</td>
                  <td className="px-1">{p.catatan ?? ""}</td>
                  <td className="px-1">{p.aktif ? "Aktif" : "Nonaktif"}</td>
                  <td className="flex gap-1 px-1 py-1">
                    <Tombol varian="kedua" className="px-2 py-1" onClick={() => { setTolak(null); setInfo(null); setDialog({ jenis: "ubah", proyek: p }); }}>Ubah</Tombol>
                    <Tombol varian="kedua" className="px-2 py-1" disabled={sibuk !== null} onClick={() => void ganti(p)}>
                      {p.aktif ? "Nonaktifkan" : "Aktifkan"}
                    </Tombol>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!daftar.length ? <p className="p-4 text-center text-slate-400">Belum ada proyek</p> : null}
        </div>
      ) : galat ? null : <p className="text-sm text-slate-500">Memuat…</p>}
      {dialog ? (
        <FormProyek key={dialog.jenis === "ubah" ? dialog.proyek.proyekId : "baru"} toko={toko} pelangganCart={null} ubah={dialog.jenis === "ubah" ? dialog.proyek : undefined}
          kembali={() => setDialog(null)} simpan={simpan} berhasil={() => setDialog(null)} />
      ) : null}
    </section>
  );
}
