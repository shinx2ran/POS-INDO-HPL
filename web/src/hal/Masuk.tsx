// The sign-in screen (7.1): e-mail and password; "Lupa sandi" sends Firebase's password-reset e-mail to
// the address typed, and the answer is the same whether or not the address has an account (rev 3.5).
import { useState } from "react";
import { GalatMasuk } from "../data/adapter.ts";
import { sahkanBaruMasuk, tandaiBaruMasuk } from "../data/kunciLayar.ts";
import { PesanInfo, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

export const PESAN_LUPA_SANDI = "Jika email ini terdaftar, tautan untuk mengatur sandi sudah dikirim ke email tersebut.";

export function Masuk() {
  const { adapter, putus } = useApp();
  const [email, setEmail] = useState("");
  const [sandi, setSandi] = useState("");
  const [pesan, setPesan] = useState<{ teks: string; warna: "kuning" | "hijau" } | null>(null);
  const [sibuk, setSibuk] = useState(false);

  const masuk = async (e: React.FormEvent) => {
    e.preventDefault();
    setPesan(null);
    if (!email.trim() || !sandi) return setPesan({ teks: "Isi email dan sandi", warna: "kuning" });
    setSibuk(true);
    try {
      tandaiBaruMasuk(true);              // [rev 3.7] the password typed here opens this user's screen lock (decision 192)
      await adapter.masuk(email, sandi);
      sahkanBaruMasuk(adapter.penggunaKini());   // [rev 3.56] ... of this user only, and only for this sign-in (kunciLayar.ts)
    } catch (g) {
      tandaiBaruMasuk(false);
      setPesan({ teks: g instanceof GalatMasuk ? g.message : "Gagal masuk, coba lagi", warna: "kuning" });
    } finally {
      setSibuk(false);
    }
  };

  const lupa = async () => {
    setPesan(null);
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setPesan({ teks: "Ketik email Anda dulu, lalu tekan Lupa sandi", warna: "kuning" });
    setSibuk(true);
    try {
      await adapter.lupaSandi(email);
      setPesan({ teks: PESAN_LUPA_SANDI, warna: "hijau" });
    } catch (g) {
      setPesan({ teks: g instanceof GalatMasuk ? g.message : "Tidak ada koneksi", warna: "kuning" });
    } finally {
      setSibuk(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
      <form onSubmit={masuk} className="flex w-full max-w-sm flex-col gap-3 rounded bg-white p-6 shadow" aria-label="Masuk">
        <h1 className="text-center text-2xl font-bold text-blue-900">Masuk</h1>
        {putus ? <PesanInfo warna="kuning">Tidak ada koneksi</PesanInfo> : null}
        <label className="flex flex-col text-sm">Email
          <input type="email" autoComplete="username" className="rounded border border-slate-300 px-2 py-2" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="flex flex-col text-sm">Sandi
          <input type="password" autoComplete="current-password" className="rounded border border-slate-300 px-2 py-2" value={sandi} onChange={(e) => setSandi(e.target.value)} />
        </label>
        {pesan ? <PesanInfo warna={pesan.warna}>{pesan.teks}</PesanInfo> : null}
        <button type="submit" disabled={sibuk} className="rounded bg-blue-800 px-3 py-2 font-semibold text-white disabled:bg-slate-400">Masuk</button>
        <Tombol varian="kedua" disabled={sibuk} onClick={lupa}>Lupa sandi</Tombol>
      </form>
    </main>
  );
}
