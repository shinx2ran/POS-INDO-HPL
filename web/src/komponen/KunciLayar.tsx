// [rev 3.7] The screen lock (proposal 3; toko.kunci_layar_menit, 2.3.1): after the store's idle minutes
// (default 5) without a key, a tap or a click, every signed-in screen is covered. The cart, a dialog or a
// print view underneath stays as it was. It opens with the signed-in user's own password (Firebase Auth
// re-authentication, no new session) or ends with Keluar, after which another cashier signs in with their
// own password. [rev 3.7] The lock and the last activity are kept in localStorage (data/kunciLayar.ts;
// decision 192), shared by every tab and window and outliving them, as the signed-in session does: a reload, a
// new tab or reopening the app opens locked when the screen was locked or idle too long, and every tab locks
// and unlocks together (the storage event).
// Unlocking or taking over with a PIN waits for the PIN phase's lock-screen design (12.3 #13).
// [rev 3.56] Keluar asks first while a sale of the signed-in user has an unknown outcome on this device (data/ragu.ts), as the
// Keluar of the top bar does. The screen stays locked while it asks: checking the nota needs the password, signing out does not.
// The question shows only while such a sale exists (it goes when the record goes, here or in another tab) and never outlives the lock
// it was asked on. The keyboard always has somewhere to go: when the question opens or closes the focus is put in the password box
// (the button that had it is gone), and a key pressed while the focus is outside the card puts it there too.
import { useCallback, useEffect, useRef, useState } from "react";
import { GalatMasuk } from "../data/adapter.ts";
import {
  aktifTersimpan, catatTerkunciDiTab, KUNCI_LAYAR, mulaiTerkunci, pakaiBaruMasuk, simpanAktif, simpanTerkunci, terkunciTersimpan,
} from "../data/kunciLayar.ts";
import { adaRagu, dengarRagu, PESAN_KELUAR_RAGU } from "../data/ragu.ts";
import { useApp } from "../konteks.tsx";
import { PesanInfo, Tombol } from "./umum.tsx";

const PERISTIWA = ["pointerdown", "keydown", "touchstart", "wheel"] as const;

export const TEKS_TERKUNCI = "Layar terkunci";
export const TEKS_BUKA_KUNCI = "Ketik sandi Anda untuk membuka";

export function KunciLayar() {
  const { adapter, saya, tokoAktif } = useApp();
  const menit = Math.min(60, Math.max(1, tokoAktif?.toko.kunciLayarMenit ?? 5));
  const uid = saya?.uid ?? null;
  // [rev 3.56] locked as well when nothing can be known about this user's idle time (a storage that takes no write, or cannot be read)
  const [terkunci, setTerkunci] = useState(() => !!uid && !pakaiBaruMasuk(uid, Date.now()) && mulaiTerkunci(uid, Date.now(), menit * 60_000));
  const [sandi, setSandi] = useState("");
  const [pesan, setPesan] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const [tanyaKeluar, setTanyaKeluar] = useState(false);
  const terakhir = useRef(Date.now());
  const form = useRef<HTMLFormElement>(null);
  const kotakSandi = useRef<HTMLInputElement>(null);
  const [, tik] = useState(0);

  const kunci = useCallback(() => {
    setTerkunci(true);
    if (uid) simpanTerkunci(uid);
  }, [uid]);

  useEffect(() => {
    if (terkunci) return;
    terakhir.current = Date.now();
    let ditulis = 0;
    const catat = () => {               // the activity every tab sees, written at most every 5 s
      if (uid && terakhir.current - ditulis >= 5_000) { ditulis = terakhir.current; simpanAktif(uid, ditulis); }
    };
    catat();
    const gerak = () => { terakhir.current = Date.now(); catat(); };
    for (const e of PERISTIWA) window.addEventListener(e, gerak, { capture: true, passive: true });
    const t = setInterval(() => {
      const akhir = Math.max(terakhir.current, (uid && aktifTersimpan(uid)) || 0);   // another tab's activity counts too
      if (Date.now() - akhir >= menit * 60_000) kunci();
    }, 5_000);
    return () => {
      for (const e of PERISTIWA) window.removeEventListener(e, gerak, { capture: true });
      clearInterval(t);
    };
  }, [terkunci, menit, kunci, uid]);

  // Another tab locked or opened the screen: this one follows.
  useEffect(() => {
    if (!uid) return;
    // [rev 3.56] ... and so does this tab's own note of the lock (data/kunciLayar.ts), so a reload shows what the tab showed
    const ikut = (e: StorageEvent) => {
      if (e.key !== KUNCI_LAYAR) return;
      setTerkunci(e.newValue === uid);
      catatTerkunciDiTab(uid, e.newValue === uid);
    };
    window.addEventListener("storage", ikut);
    // A lock written by another tab after this one read the storage (first render) but before the listener above
    // was attached has no event left to hear: read it once more. Only ever towards locked.
    if (terkunciTersimpan(uid)) { setTerkunci(true); catatTerkunciDiTab(uid, true); }
    return () => window.removeEventListener("storage", ikut);
  }, [uid]);

  // While locked, no key reaches the screen underneath (F9 would save the cart, F8 hold it).
  useEffect(() => {
    if (!terkunci) return;
    // typing in the lock's own field keeps its default action (the text, Enter submits the form)
    const tahan = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.target instanceof Node && form.current?.contains(e.target)) return;
      // [rev 3.56] the focus is outside the card (on the page body, or on something of the page that took it): the keys go to the
      // password box from here on. A key that types a character is let through, so the box, which has the focus by then, gets it:
      // a cashier who starts typing the password at once loses no first letter (re-check 4, k4K-2). Every other key does nothing.
      const huruf = e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.altKey && !e.metaKey && !e.isComposing;
      if (!huruf) e.preventDefault();
      kotakSandi.current?.focus();
    };
    window.addEventListener("keydown", tahan, { capture: true });
    return () => window.removeEventListener("keydown", tahan, { capture: true });
  }, [terkunci]);

  // [rev 3.56] The question belongs to the lock it was asked on: a lock opened in any way (here, or by another tab) starts the next one plain.
  useEffect(() => { if (!terkunci) setTanyaKeluar(false); }, [terkunci]);
  // ... and it shows only while a sale is in doubt: drawn again when a record goes, here or in another tab
  useEffect(() => (terkunci ? dengarRagu(() => tik((x) => x + 1)) : undefined), [terkunci]);
  const tanya = tanyaKeluar && adaRagu(uid);
  // ... and once it went because nothing is in doubt any more, it is over: a later record does not bring it back by itself (k4K-3)
  useEffect(() => { if (tanyaKeluar && !tanya) setTanyaKeluar(false); }, [tanyaKeluar, tanya]);
  // [rev 3.56] The question opened or closed: the button that was pressed is gone, so the focus would be on the page body, where the
  // lock takes every key. It goes to the password box (the message says to type the password; Tab from there reaches the buttons).
  const tanyaLalu = useRef(tanya);
  useEffect(() => {
    if (tanyaLalu.current !== tanya && terkunci) kotakSandi.current?.focus();
    tanyaLalu.current = tanya;
  }, [tanya, terkunci]);

  if (!terkunci) return null;

  const buka = async (e: React.FormEvent) => {
    e.preventDefault();
    setPesan(null);
    if (!sandi) return setPesan("Isi sandi");
    setSibuk(true);
    try {
      await adapter.bukaKunci(sandi);
      simpanTerkunci(null);
      if (uid) simpanAktif(uid, Date.now());
      setSandi("");
      setTanyaKeluar(false);
      setTerkunci(false);
    } catch (g) {
      setPesan(g instanceof GalatMasuk ? g.message : "Gagal membuka, coba lagi");
    } finally {
      setSibuk(false);
    }
  };

  const keluar = async (yakin = false) => {
    if (!yakin && adaRagu(uid)) return setTanyaKeluar(true);
    setTanyaKeluar(false);
    await adapter.keluar();           // the lock stays for the next sign-in with the password (decision 192)
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={TEKS_TERKUNCI} className="jangan-cetak fixed inset-0 z-50 flex items-center justify-center bg-blue-950/95 p-4"
      // [rev 3.56] a press beside the box and the buttons does not take the focus away from them (k4K-2)
      onMouseDown={(e) => { if (!(e.target instanceof Element && e.target.closest("input, button"))) e.preventDefault(); }}>
      <form ref={form} onSubmit={buka} className="flex w-full max-w-sm flex-col gap-3 rounded bg-white p-6 shadow">
        <h1 className="text-center text-xl font-bold text-blue-900">{TEKS_TERKUNCI}</h1>
        <p className="text-center text-sm text-slate-600">{saya?.nama} · {tokoAktif?.toko.nama}</p>
        <label className="flex flex-col text-sm">{TEKS_BUKA_KUNCI}
          <input ref={kotakSandi} aria-label="Sandi" type="password" autoComplete="current-password" autoFocus className="rounded border border-slate-300 px-2 py-2"
            value={sandi} onChange={(e) => setSandi(e.target.value)} />
        </label>
        {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
        <button type="submit" disabled={sibuk} className="rounded bg-blue-800 px-3 py-2 font-semibold text-white disabled:bg-slate-400">Buka</button>
        {tanya ? (
          <>
            <PesanInfo warna="kuning">{PESAN_KELUAR_RAGU} Buka kunci dengan sandi untuk memeriksanya di Kasir.</PesanInfo>
            <div className="flex gap-2">
              <Tombol varian="kedua" className="flex-1" onClick={() => setTanyaKeluar(false)}>Batal</Tombol>
              <Tombol varian="kedua" className="flex-1" disabled={sibuk} onClick={() => void keluar(true)}>Keluar saja</Tombol>
            </div>
          </>
        ) : (
          <Tombol varian="kedua" disabled={sibuk} onClick={() => void keluar()}>Keluar</Tombol>
        )}
      </form>
    </div>
  );
}
