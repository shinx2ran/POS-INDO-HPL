// [rev 3.23] (decision 294) "PIN": a member sets their own PIN, and the owner sets the PIN of one of the store's
// approvers (a kasir senior who forgot theirs). Spec 2.3.5 "Setting a PIN": the PIN function's method `atur`
// hashes the PIN and files simpan_pin; the database decides who may set whose PIN. The PIN is what an approver
// types at the till (7.4 cara 'pin_di_kasir'), so:
//   * the signed-in user's account password is asked first (the same re-authentication the screen lock uses):
//     a till left open must not let a passer-by replace the approver's PIN;
//   * the PIN is typed twice and never shown, kept or logged by the screen; both fields are cleared after a
//     send, whatever its outcome is known to be;
//   * one idempotency key per typed PIN: an unknown outcome is resent under the same key, and the function
//     derives the salt from the key, so the resend stores the same hash (no second audit row).
import { useEffect, useRef, useState } from "react";
import type { Jawaban } from "@pos/kontrak";
import { GalatMasuk, GalatTransport } from "../data/adapter.ts";
import type { Penyetuju } from "../data/jenis.ts";
import { kunciBaru } from "../data/kirim.ts";
import { PIN_PANJANG, pesanPin, pinSiap } from "../data/pin.ts";
import { Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

const PERAN_PIN = ["kasir", "kasir_senior", "pemilik"];
const NAMA_PERAN: Record<string, string> = { pemilik: "Pemilik", kasir_senior: "Kasir senior", kasir: "Kasir", konsultan: "Konsultan", admin: "Admin" };

export function Pin() {
  const { adapter, saya, tokoAktif } = useApp();
  const toko = tokoAktif?.toko ?? null;
  const peran = tokoAktif?.peran ?? null;
  const [lain, setLain] = useState<Penyetuju[]>([]);
  const [gagalMuat, setGagalMuat] = useState(false);
  const [ulangMuat, setUlangMuat] = useState(0);
  useEffect(() => {
    let batal = false;
    setLain([]);
    setGagalMuat(false);
    if (!toko || peran !== "pemilik" || !saya) return;
    adapter.penyetuju(toko.id).then((d) => { if (!batal) setLain(d.filter((p) => p.uid !== saya.uid)); })
      .catch(() => { if (!batal) setGagalMuat(true); });
    return () => { batal = true; };
  }, [adapter, toko?.id, peran, saya?.uid, ulangMuat]);

  if (!toko || !saya) return null;
  if (!peran || !PERAN_PIN.includes(peran)) return <PesanInfo warna="kuning">Peran Anda tidak memakai PIN.</PesanInfo>;
  return (
    <div className="flex max-w-xl flex-col gap-4">
      <Judul>PIN</Judul>
      <PesanInfo>PIN dipakai untuk menyetujui diskon, koreksi dan pembatalan di kasir. PIN Anda berlaku di semua toko Anda. Jangan beri tahu siapa pun.</PesanInfo>
      <FormPin key={`${toko.id}/saya`} tokoId={toko.id} judul="PIN saya" tujuan={null} />
      {peran === "pemilik" && lain.length > 0 ? (
        <FormPin key={`${toko.id}/lain`} tokoId={toko.id} judul="PIN penyetuju lain" tujuan={lain} />
      ) : null}
      {gagalMuat ? (
        <PesanInfo warna="kuning">
          <span>Daftar penyetuju tidak dapat dimuat.</span>{" "}
          <Tombol varian="kedua" onClick={() => setUlangMuat((n) => n + 1)}>Coba lagi</Tombol>
        </PesanInfo>
      ) : null}
    </div>
  );
}

/** One PIN form. `tujuan` null = the signed-in user's own PIN; a list = the owner picks whose PIN to set. */
function FormPin({ tokoId, judul, tujuan }: { tokoId: string; judul: string; tujuan: Penyetuju[] | null }) {
  const { adapter, tandaiKoneksi } = useApp();
  const id = tujuan ? "lain" : "saya";
  const [uid, setUid] = useState("");
  const [pin, setPin] = useState("");
  const [ulang, setUlang] = useState("");
  const [sandi, setSandi] = useState("");
  const [sibuk, setSibuk] = useState(false);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [info, setInfo] = useState<{ teks: string; warna: "hijau" | "kuning" } | null>(null);
  // an answer is unknown: the person stays as chosen until it is known (their old PIN may already be replaced)
  const [menggantung, setMenggantung] = useState(false);
  // the key of the PIN being sent: kept while the same PIN for the same person is resent after an unknown outcome
  const kirimAkhir = useRef<{ kunci: string; uid: string; pin: string } | null>(null);

  const pesan = pesanPin(pin, ulang);
  const siap = pinSiap(pin, ulang) && sandi.length > 0 && (!tujuan || uid !== "");
  const angka = (s: string) => s.replace(/[^0-9]/g, "").slice(0, PIN_PANJANG);

  const simpan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!siap || sibuk) return;
    setTolak(null);
    setInfo(null);
    setSibuk(true);
    try {
      try {
        await adapter.bukaKunci(sandi);
      } catch (g) {
        setSandi("");
        setInfo({ teks: g instanceof GalatMasuk ? g.message : "Sandi tidak dapat diperiksa, coba lagi", warna: "kuning" });
        return;
      }
      const lama = kirimAkhir.current;
      const kunci = lama && lama.uid === uid && lama.pin === pin ? lama.kunci : kunciBaru();
      kirimAkhir.current = { kunci, uid, pin };
      let j: Jawaban;
      try {
        j = await adapter.aturPin({ toko: tokoId, kunci, pin, ...(tujuan ? { pengguna_uid: uid } : {}) });
        tandaiKoneksi(false);
      } catch (g) {
        if (!(g instanceof GalatTransport)) throw g;
        setSandi("");
        // definite answers of the function, not a lost connection: nothing was stored
        const pasti = g.perluMasukUlang ? "Sesi masuk tidak berlaku lagi. Keluar, masuk lagi, lalu ulangi. PIN tidak diganti."
          // the function found the sign-in too old although the password was just checked (a slow press): ask again
          : g.kode === "failed-precondition" ? "Sandi perlu diketik lagi. Ulangi. PIN tidak diganti."
          : g.kode === "invalid-argument" ? "Permintaan ditolak. PIN tidak diganti." : null;
        if (pasti) {
          tandaiKoneksi(false);   // the function answered
          // after a lost answer the earlier send may have stored the PIN: this refusal says nothing about it
          const mungkin = menggantung;
          kirimAkhir.current = null;
          setMenggantung(false);
          setPin(""); setUlang("");
          setInfo({ teks: mungkin ? pasti.replace("PIN tidak diganti.", "PIN belum tentu tersimpan: periksa dengan mencobanya, atau ganti lagi.") : pasti, warna: "kuning" });
          return;
        }
        // the throttle refused before anything was done: the PIN stays typed, the connection is fine
        if (g.kode === "resource-exhausted") {
          tandaiKoneksi(false);
          setInfo({ teks: "Terlalu sering, tunggu sebentar lalu coba lagi", warna: "kuning" });
          return;
        }
        // the outcome is unknown: the PIN and the person stay so the same key is resent; only the password is asked again
        tandaiKoneksi(true);
        setMenggantung(true);
        setInfo({ teks: "Tidak ada koneksi. PIN belum tentu tersimpan: tekan Simpan PIN lagi.", warna: "kuning" });
        return;
      }
      kirimAkhir.current = null;
      setMenggantung(false);
      setPin(""); setUlang(""); setSandi("");
      if (j.ok) setInfo({ teks: tujuan ? `PIN ${tujuan.find((p) => p.uid === uid)?.nama ?? ""} tersimpan. Beri tahu orangnya langsung.` : "PIN tersimpan.", warna: "hijau" });
      // 2.3.5: an owner of this store only may not set the PIN of someone who also works in a store they do not own
      else if (tujuan && j.kode === "BUKAN_ANGGOTA") setInfo({ teks: "PIN orang ini hanya bisa diganti oleh orangnya sendiri, atau oleh pemilik semua toko tempat ia bekerja.", warna: "kuning" });
      else setTolak(j);
    } finally {
      setSibuk(false);
    }
  };

  return (
    <form onSubmit={(e) => void simpan(e)} className="flex flex-col gap-3 rounded bg-white p-4" aria-label={judul} autoComplete="off">
      <h2 className="font-semibold">{judul}</h2>
      {info ? <PesanInfo warna={info.warna}>{info.teks}</PesanInfo> : null}
      <PesanTolak jawaban={tolak} />
      {tujuan ? (
        <label className="flex flex-col gap-1 text-sm" htmlFor={`pin-uid-${id}`}>
          <span>Untuk siapa</span>
          <select id={`pin-uid-${id}`} className="rounded border border-slate-300 px-2 py-1" value={uid} onChange={(e) => setUid(e.target.value)} disabled={sibuk || menggantung} aria-describedby={`pin-uid-bantu-${id}`}>
            <option value="">Pilih orang…</option>
            {tujuan.map((p) => <option key={p.uid} value={p.uid}>{p.nama} ({NAMA_PERAN[p.peran] ?? p.peran})</option>)}
          </select>
        </label>
      ) : null}
      {tujuan ? <span id={`pin-uid-bantu-${id}`} className="-mt-2 text-xs text-slate-500">Pakai ini bila orangnya lupa PIN. PIN lamanya langsung tidak berlaku.</span> : null}
      <label className="flex flex-col gap-1 text-sm" htmlFor={`pin-baru-${id}`}>
        <span>PIN baru (6 angka)</span>
        <input id={`pin-baru-${id}`} type="password" inputMode="numeric" autoComplete="off" data-1p-ignore data-lpignore="true" className="w-40 rounded border border-slate-300 px-2 py-1 tracking-widest"
          value={pin} onChange={(e) => setPin(angka(e.target.value))} disabled={sibuk} />
      </label>
      <label className="flex flex-col gap-1 text-sm" htmlFor={`pin-ulang-${id}`}>
        <span>Ketik PIN baru sekali lagi</span>
        <input id={`pin-ulang-${id}`} type="password" inputMode="numeric" autoComplete="off" data-1p-ignore data-lpignore="true" className="w-40 rounded border border-slate-300 px-2 py-1 tracking-widest"
          value={ulang} onChange={(e) => setUlang(angka(e.target.value))} disabled={sibuk} />
      </label>
      {pesan ? <span className="text-xs text-red-700" role="alert">{pesan}</span> : null}
      <label className="flex flex-col gap-1 text-sm" htmlFor={`pin-sandi-${id}`}>
        <span>Sandi akun Anda</span>
        <input id={`pin-sandi-${id}`} type="password" autoComplete="current-password" className="rounded border border-slate-300 px-2 py-1"
          value={sandi} onChange={(e) => setSandi(e.target.value)} disabled={sibuk} aria-describedby={`pin-sandi-bantu-${id}`} />
      </label>
      <span id={`pin-sandi-bantu-${id}`} className="-mt-2 text-xs text-slate-500">Sandi yang Anda pakai untuk masuk, supaya orang lain tidak bisa mengganti PIN dari layar yang terbuka.</span>
      <div>
        <Tombol type="submit" disabled={!siap || sibuk}>{sibuk ? "Menyimpan…" : "Simpan PIN"}</Tombol>
      </div>
    </form>
  );
}
