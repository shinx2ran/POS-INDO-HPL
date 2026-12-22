// "Tukang baru" ([rev 3.54], decision 411; PLAN.md R2e): a tukang who is not registered yet, from the search that did not find him (the till's
// "Pilih tukang" and the project form): name, phone and NIK (both optional); jenis tukang, orang pribadi. His code is made here:
// TK-<yymmdd>-<hhmm> in WIB, with -2 to -9 while the code is taken. Every request has a key of its own; an unknown outcome freezes the form, so
// only that same request goes again and he is never registered twice. An answer that lands after the form is gone chooses him for nobody.
// A request whose outcome is unknown outlives its form (in memory, per user and store): the form opened again shows it, locked, and sends it as it
// was. Otherwise the same person typed again would be registered a second time under another code.
import type { Jawaban } from "@pos/kontrak";
import { useRef, useState } from "react";
import type { PelangganToko } from "../data/jenis.ts";
import { kunciBaru, pesanJawaban } from "../data/kirim.ts";
import { tanggalWib } from "../data/waktu.ts";
import { useApp } from "../konteks.tsx";
import { Bingkai } from "./Bingkai.tsx";
import { angkaIdentitas, masalahIdentitas } from "./IsiIdentitas.tsx";
import { useKirim } from "./kirim.ts";
import { PesanTolak, Tombol } from "./umum.tsx";
import { useTerpasang } from "./useTerpasang.ts";

/** The tukang just registered or picked: his row in the store, or only his id and name when the row could not be read yet. */
export type TukangDipilih = Pick<PelangganToko, "pelangganId" | "nama"> & Partial<PelangganToko>;

/** TK-<yymmdd>-<hhmm> of an instant, in WIB. */
export const kodeTukang = (w: Date): string =>
  `TK-${tanggalWib(w).slice(2).replaceAll("-", "")}-${new Date(w.getTime() + 7 * 3_600_000).toISOString().slice(11, 16).replace(":", "")}`;
const AKHIRAN_MAKS = 9;

/** The request that is on its way, or whose outcome is unknown, by "<uid>|<store>": a form opened meanwhile shows it and sends no second one. */
interface Tertinggal { /** what was searched for when he was typed */ cari: string; nama: string; telepon: string; nik: string; coba: { dasar: string; ke: number; kunci: string } }
const tertinggal = new Map<string, Tertinggal>();

export function FormTukangBaru({ toko, namaAwal, batal, berhasil }: {
  toko: string; namaAwal: string; batal: () => void; berhasil: (p: TukangDipilih) => void;
}) {
  const { adapter, saya } = useApp();
  const milik = `${saya?.uid ?? ""}|${toko}`;
  const [lama] = useState(() => tertinggal.get(milik) ?? null);
  const cari = lama?.cari ?? namaAwal.trim();
  /** The kept request is about somebody else than the one searched for now (not the same search, and no part of his name): he is settled, not chosen. */
  const orangLain = useRef(lama !== null && [lama.cari, lama.nama].every((x) => !x.toLowerCase().includes(namaAwal.trim().toLowerCase())));
  const kirim = useKirim();
  const terpasang = useTerpasang();
  const [nama, setNama] = useState(lama?.nama ?? namaAwal.trim());
  const [telepon, setTelepon] = useState(lama?.telepon ?? "");
  const [nik, setNik] = useState(lama?.nik ?? "");
  const [sibuk, setSibuk] = useState(false);
  const [tidakPasti, setTidakPasti] = useState(lama !== null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  /** the code being tried and its key: kept until a definite answer, whatever the clock says meanwhile */
  const coba = useRef<Tertinggal["coba"] | null>(lama?.coba ?? null);
  const masalahNik = nik ? masalahIdentitas("nik", nik) : null;
  /** The earlier person is settled (or refused); the one searched for now is somebody else and is typed next, with nothing of the earlier one left. */
  const mulaiBaru = (teks: string) => {
    orangLain.current = false;
    coba.current = null;
    setTelepon("");
    setNik("");
    setNama(namaAwal.trim());
    setInfo(teks);
  };
  const simpan = async () => {
    if (sibuk || masalahNik) return;
    setTolak(null);
    setInfo(null);
    if (!nama.trim()) return setInfo("Isi nama tukang");
    setSibuk(true);
    for (;;) {
      const c = (coba.current ??= { dasar: kodeTukang(new Date()), ke: 1, kunci: kunciBaru() });
      const pelanggan: Record<string, unknown> = { id: null, kode: c.ke === 1 ? c.dasar : `${c.dasar}-${c.ke}`, nama: nama.trim(), jenis: "tukang", orang_badan: "orang_pribadi" };
      if (telepon.trim()) pelanggan.telepon = telepon.trim();
      if (nik) Object.assign(pelanggan, { jenis_identitas: "nik", nomor_identitas: nik });
      tertinggal.set(milik, { cari, nama, telepon, nik, coba: c });
      const h = await kirim<{ pelanggan?: { id?: string } }>("simpan_pelanggan", toko, c.kunci, { versi: 1, pelanggan });
      if (h.jenis !== "jawaban") { setSibuk(false); setTidakPasti(true); return h.jenis === "masuk_ulang" ? setInfo("Masuk ulang") : undefined; }
      tertinggal.delete(milik);
      setTidakPasti(false);
      if (!terpasang.current) return;
      const j = h.jawaban;
      if (!j.ok && j.kode === "KODE_SUDAH_DIPAKAI") {
        if (c.ke < AKHIRAN_MAKS) { coba.current = { dasar: c.dasar, ke: c.ke + 1, kunci: kunciBaru() }; continue; }
        coba.current = null;
        setSibuk(false);
        return setInfo("Kode tukang untuk menit ini sudah habis. Coba lagi satu menit lagi.");
      }
      // a refusal wrote nothing: what is sent next, corrected or not, is a new request
      if (!j.ok) {
        setSibuk(false);
        if (orangLain.current) return mulaiBaru(`${nama.trim()} belum tersimpan: ${pesanJawaban(j).replace(/\.?$/, ".")} Isi data tukang yang baru.`);
        coba.current = { ...c, kunci: kunciBaru() };
        return setTolak(j);
      }
      const id = j.data?.pelanggan?.id;
      const baris = id ? await adapter.pelangganById(toko, id).catch(() => null) : null;
      if (!terpasang.current) return;
      setSibuk(false);
      if (!id) return setInfo("Tukang tersimpan, tetapi belum terbaca. Tekan Batal, lalu cari namanya.");
      setNik("");
      if (orangLain.current) return mulaiBaru(`${nama.trim()} sudah tersimpan. Isi data tukang yang baru.`);
      return berhasil(baris ?? { pelangganId: id, nama: nama.trim() });
    }
  };
  const mati = sibuk || tidakPasti;
  // not while it is being sent: the answer must find this form, and choose him for the cart it was opened from
  const tutup = () => { if (!sibuk) batal(); };
  const kotak = "rounded border border-slate-300 px-2 py-1";
  return (
    <Bingkai judul="Tukang baru" tutup={tutup}>
      <div className="flex flex-col gap-2 text-sm">
        <label className="flex flex-col">Nama tukang
          <input aria-label="Nama tukang" autoFocus autoComplete="off" maxLength={100} className={kotak} value={nama} disabled={mati} onChange={(e) => setNama(e.target.value)} />
        </label>
        <label className="flex flex-col">Telepon (boleh kosong)
          <input aria-label="Telepon (boleh kosong)" autoComplete="off" inputMode="tel" maxLength={40} className={kotak} value={telepon} disabled={mati} onChange={(e) => setTelepon(e.target.value)} />
        </label>
        <label className="flex flex-col">NIK (boleh kosong)
          <input aria-label="NIK (boleh kosong)" autoComplete="off" inputMode="numeric" maxLength={24} className={`${kotak} tabular-nums`} value={nik} disabled={mati} onChange={(e) => setNik(angkaIdentitas(e.target.value))} />
        </label>
        {masalahNik ? <p role="status" className="text-amber-800">{masalahNik}</p> : null}
        {info ? <p role="status" className="text-amber-800">{info}</p> : null}
        {tidakPasti ? <p role="status" className="text-amber-800">Belum pasti apakah tukang ini sudah tersimpan. Tekan Kirim ulang: permintaan yang sama dikirim lagi, jadi tidak tersimpan dua kali.</p> : null}
        <PesanTolak jawaban={tolak} />
      </div>
      <div className="mt-3 flex gap-2">
        <Tombol disabled={sibuk || masalahNik !== null} onClick={() => void simpan()}>{tidakPasti ? "Kirim ulang" : "Simpan"}</Tombol>
        <Tombol varian="kedua" disabled={sibuk} onClick={tutup}>Batal</Tombol>
      </div>
    </Bingkai>
  );
}
