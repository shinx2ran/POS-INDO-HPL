// "Isi NIK/NPWP" ([rev 3.54], PLAN.md R2d): the identity number of a tukang who has none yet, typed where it is missed: on the till, in the
// panel after the sale and in "Belum dibayar". It sends simpan_pelanggan with the customer's id and the two identity columns only. The number
// is kept in this form's state alone and is gone at success: it is never shown again, never kept in the browser's storage (so no `useNiat`).
// An unknown outcome freezes the form: only the same request (same key) goes again.
import type { Jawaban } from "@pos/kontrak";
import { useRef, useState } from "react";
import { kunciBaru } from "../data/kirim.ts";
import { Bingkai } from "./Bingkai.tsx";
import { useKirim } from "./kirim.ts";
import { PesanTolak, Tombol } from "./umum.tsx";
import { useTerpasang } from "./useTerpasang.ts";

/** The digits of what was typed (an NPWP is often written with dots and dashes). */
export const angkaIdentitas = (teks: string): string => teks.replace(/\D/g, "");

/** What is wrong with a typed number, or null when it may be sent. A NIK never starts with 0 and is never one digit repeated. */
export function masalahIdentitas(jenis: "nik" | "npwp", nomor: string): string | null {
  if (nomor.length !== 16) return `Harus 16 angka, baru ${nomor.length}.`;
  if (jenis === "nik" && nomor[0] === "0") return "NIK tidak diawali angka 0. Periksa lagi.";
  if (jenis === "nik" && /^(\d)\1{15}$/.test(nomor)) return "NIK ini tidak benar: semua angkanya sama.";
  return null;
}

/** The words of UBAH_KHUSUS_PEMILIK for an identity number (decision 402: that of a paid or regular commission tukang is the owner's). */
export const PESAN_IDENTITAS_PEMILIK = "NIK/NPWP orang ini hanya bisa diubah oleh Pemilik.";

/** `tersimpan`: his number is on file now, a fact about this person that holds wherever the cashier is by then. `berhasil`: the form is done; not
 *  called once the form was closed, so a late answer closes nothing else ([rev 3.54], PLAN.md R2g). */
interface IsiFormIdentitas { toko: string; pelangganId: string; nama: string; tersimpan: () => void; berhasil: () => void; batal: () => void }

export function FormIdentitas({ toko, pelangganId, nama, tersimpan, berhasil, batal }: IsiFormIdentitas) {
  const kirim = useKirim();
  const terpasang = useTerpasang();
  const [jenis, setJenis] = useState<"nik" | "npwp">("nik");
  const [nomor, setNomor] = useState("");
  const [sibuk, setSibuk] = useState(false);
  const [tidakPasti, setTidakPasti] = useState(false);
  const [masukUlang, setMasukUlang] = useState(false);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  // one key until the ok answer; a refusal wrote nothing, so a corrected number may go under it
  const kunci = useRef(kunciBaru());
  const masalah = masalahIdentitas(jenis, nomor);
  const simpan = async () => {
    if (sibuk || masalah) return;
    setSibuk(true);
    setTolak(null);
    setMasukUlang(false);
    const h = await kirim("simpan_pelanggan", toko, kunci.current, { versi: 1, pelanggan: { id: pelangganId, jenis_identitas: jenis, nomor_identitas: nomor } });
    setSibuk(false);
    if (h.jenis !== "jawaban") { setTidakPasti(true); setMasukUlang(h.jenis === "masuk_ulang"); return; }
    setTidakPasti(false);
    if (!h.jawaban.ok) return setTolak(h.jawaban);
    tersimpan();
    if (!terpasang.current) return;
    setNomor("");
    berhasil();
  };
  const label = jenis === "nik" ? "Nomor NIK" : "Nomor NPWP";
  return (
    <div className="flex flex-col gap-2 text-sm">
      <div>Untuk <span className="font-semibold">{nama}</span></div>
      <label className="flex flex-col">Jenis
        <select aria-label="Jenis nomor" className="rounded border border-slate-300 px-2 py-1" value={jenis} disabled={sibuk || tidakPasti} onChange={(e) => { setJenis(e.target.value === "npwp" ? "npwp" : "nik"); setTolak(null); }}>
          <option value="nik">NIK (KTP)</option>
          <option value="npwp">NPWP</option>
        </select>
      </label>
      <label className="flex flex-col">{label} (16 angka)
        <input aria-label={label} autoFocus autoComplete="off" inputMode="numeric" maxLength={24} className="rounded border border-slate-300 px-2 py-1 tabular-nums" value={nomor} disabled={sibuk || tidakPasti}
          onChange={(e) => { setNomor(angkaIdentitas(e.target.value)); setTolak(null); }}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); void simpan(); } }} />
      </label>
      {nomor && masalah ? <p role="status" className="text-amber-800">{masalah}</p> : null}
      {tidakPasti ? <p role="status" className="text-amber-800">{masukUlang ? "Masuk ulang. " : ""}Belum pasti apakah nomornya sudah tersimpan. Tekan Kirim ulang: permintaan yang sama dikirim lagi.</p> : null}
      <PesanTolak jawaban={tolak} judul={tolak?.kode === "UBAH_KHUSUS_PEMILIK" ? PESAN_IDENTITAS_PEMILIK : undefined} />
      <div className="flex gap-2">
        <Tombol disabled={sibuk || masalah !== null} onClick={() => void simpan()}>{tidakPasti ? "Kirim ulang" : "Simpan"}</Tombol>
        <Tombol varian="kedua" onClick={batal}>Batal</Tombol>
      </div>
    </div>
  );
}

/** The form in a dialog of its own (the till: it must not take height from the cart). */
export function DialogIdentitas(p: IsiFormIdentitas) {
  return <Bingkai judul="Isi NIK/NPWP" tutup={p.batal}><FormIdentitas {...p} /></Bingkai>;
}
