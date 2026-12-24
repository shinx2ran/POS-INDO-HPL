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
// [rev 3.56] Time that passed unseen (re-check 5, k6K-1..8). The 5-second timer does not run while the machine sleeps or the browser
// holds the page back, so the idle time is looked at again at every key or press and whenever the page comes back (shown again, the
// window gets the focus): a first key or press after the idle minutes is no activity, it shows the lock and goes nowhere. The idle
// time is this page's own count: a device clock put back does not shorten it, and an activity time from the future is not believed.
// A lock that shows from the start is put on record like one that was set here. While the lock shows, print gives an empty page
// (the mark KELAS_TERKUNCI on <html>; gaya/app.css), so nothing of the page behind it can be printed with the browser's own menu.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { GalatMasuk } from "../data/adapter.ts";
import {
  aktifTersimpan, catatTerkunciDiTab, KUNCI_LAYAR, MASA_DEPAN_MS, mulaiTerkunci, pakaiBaruMasuk, simpanAktif, simpanTerkunci, terkunciTersimpan,
} from "../data/kunciLayar.ts";
import { adaRagu, dengarRagu, PESAN_KELUAR_RAGU } from "../data/ragu.ts";
import { useApp } from "../konteks.tsx";
import { PesanInfo, Tombol } from "./umum.tsx";

/** What counts as somebody being at the screen. The first two can be held back when they come too late; the others are only heard, so scrolling stays smooth. */
const PERISTIWA_TAHAN = ["pointerdown", "keydown"] as const;
const PERISTIWA_DENGAR = ["touchstart", "wheel"] as const;
/** [rev 3.56] The page comes back to whoever is in front of it without a key or a press. */
const PERISTIWA_KEMBALI = ["focus", "pageshow"] as const;
/** [rev 3.56] On <html> exactly while the lock shows (gaya/app.css: print shows nothing then). */
export const KELAS_TERKUNCI = "layar-terkunci";
/** [rev 3.56] (k7S-2) How long after a press showed the lock a click on the card does nothing: that press is not over yet (see `matikanKlik`). */
export const JEDA_KLIK_BANGUN_MS = 700;

export const TEKS_TERKUNCI = "Layar terkunci";
export const TEKS_BUKA_KUNCI = "Ketik sandi Anda untuk membuka";

export function KunciLayar() {
  const { adapter, saya, tokoAktif } = useApp();
  const menit = Math.min(60, Math.max(1, tokoAktif?.toko.kunciLayarMenit ?? 5));
  const uid = saya?.uid ?? null;
  // [rev 3.56] locked as well when nothing can be known about this user's idle time (a storage that takes no write, or cannot be read)
  const [terkunci, setTerkunci] = useState(() => !!uid && !pakaiBaruMasuk(uid, Date.now(), menit * 60_000) && mulaiTerkunci(uid, Date.now(), menit * 60_000));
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

  // [rev 3.56] (k7S-2) A press that showed the lock is not over when the card is drawn: the click of the same tap (a touch picks its
  // target when the finger lifts, and by then the card is there) and the second press of a double click would land on the card's own
  // buttons, on Keluar above all, which were not on the screen when the hand came down. For a moment a click on the card does nothing.
  // A timer, not the clock: a clock that is moved must not stretch the moment. Keys are not held (nobody types a password that fast,
  // and the waking key itself was already cancelled).
  const klikMati = useRef<ReturnType<typeof setTimeout> | null>(null);
  const matikanKlik = useCallback(() => {
    if (klikMati.current !== null) clearTimeout(klikMati.current);
    klikMati.current = setTimeout(() => { klikMati.current = null; }, JEDA_KLIK_BANGUN_MS);
  }, []);
  useEffect(() => () => { if (klikMati.current !== null) clearTimeout(klikMati.current); klikMati.current = null; }, []);

  // [rev 3.56] A lock that shows from the start (a reload, a new tab: locked by age, or because nothing could be known) is put on
  // record like one that was set here: in localStorage and in this tab's own note. Otherwise the next reload would decide afresh,
  // by an idle limit the owner raised meanwhile or by a storage that takes writes again (k6K-3). Written with the same commit
  // that draws the lock, so there is no moment in which the lock shows and a reload would not know.
  useLayoutEffect(() => {
    if (terkunci && uid) simpanTerkunci(uid);
    // (at the mount only: a lock that came from another tab is followed below, and is not written back)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  useEffect(() => {
    if (terkunci) return;
    const batas = menit * 60_000;
    terakhir.current = Date.now();
    let ditulis = 0;
    let diamLalu = 0;                   // this page's own idle time at its last look at the clock
    const catat = () => {               // the activity every tab sees, written at most every 5 s
      // [rev 3.56] ... and at once when the time written last is later than this one: the clock was put back (k6K-4)
      if (uid && (terakhir.current - ditulis >= 5_000 || ditulis > terakhir.current)) { ditulis = terakhir.current; simpanAktif(uid, ditulis); }
    };
    catat();
    /** [rev 3.56] How long nobody has touched this user's screens on this device. */
    const diam = (): number => {
      const kini = Date.now();
      // the clock was put back since the last look: the idle time counted so far is kept (k6K-4)
      if (kini - terakhir.current < diamLalu) terakhir.current = kini - diamLalu;
      diamLalu = kini - terakhir.current;
      if (diamLalu < batas) return diamLalu;            // this page itself was touched within the minutes: nothing more to ask
      // another tab's activity counts too; a time from the future says nothing (the clock was moved)
      const lain = uid ? aktifTersimpan(uid) : null;
      return lain !== null && lain <= kini + MASA_DEPAN_MS ? Math.min(diamLalu, kini - lain) : diamLalu;
    };
    /** Idle for the store's minutes or longer: the lock shows now, before anything else happens. True when it locked. */
    const periksa = (): boolean => {
      if (diam() < batas) return false;
      flushSync(kunci);
      return true;
    };
    const gerak = (e: Event) => {
      // [rev 3.56] The timer below stands still while the machine sleeps or the browser holds the page back, so the first key or
      // press after that comes before its next tick. It is no activity: the lock shows and the event goes nowhere (k6K-1).
      if (periksa()) {
        e.stopPropagation();
        if (e.cancelable && (e.type === "keydown" || e.type === "pointerdown")) e.preventDefault();
        if (e.type === "pointerdown" || e.type === "touchstart") matikanKlik();   // (k7S-2) the click that follows this press goes nowhere
        return;
      }
      terakhir.current = Date.now();
      diamLalu = 0;
      catat();
    };
    const kembali = () => { periksa(); };
    for (const e of PERISTIWA_TAHAN) window.addEventListener(e, gerak, { capture: true });
    for (const e of PERISTIWA_DENGAR) window.addEventListener(e, gerak, { capture: true, passive: true });
    for (const e of PERISTIWA_KEMBALI) window.addEventListener(e, kembali);
    document.addEventListener("visibilitychange", kembali);
    const t = setInterval(periksa, 5_000);
    return () => {
      for (const e of [...PERISTIWA_TAHAN, ...PERISTIWA_DENGAR]) window.removeEventListener(e, gerak, { capture: true });
      for (const e of PERISTIWA_KEMBALI) window.removeEventListener(e, kembali);
      document.removeEventListener("visibilitychange", kembali);
      clearInterval(t);
    };
  }, [terkunci, menit, kunci, uid, matikanKlik]);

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
    const tahan = (e: KeyboardEvent) => {
      e.stopPropagation();
      // typing in the lock's own field keeps its default action (the text, Enter submits the form)
      if (e.target === kotakSandi.current) return;
      // [rev 3.56] the focus is outside the card (on the page body, or on something of the page that took it): the keys go to the
      // password box from here on. A key that types a character is let through, so the box, which has the focus by then, gets it:
      // a cashier who starts typing the password at once loses no first letter (re-check 4, k4K-2). Every other key does nothing.
      // [rev 3.56] A character typed with AltGr (which Windows reports as Ctrl+Alt) and a dead key type too (k6K-8).
      const altGr = e.getModifierState("AltGraph") || (e.ctrlKey && e.altKey);
      const huruf = !e.metaKey && !e.isComposing
        && (e.key === "Dead" || (e.key.length === 1 && e.key !== " " && (altGr || (!e.ctrlKey && !e.altKey))));
      // [rev 3.56] on a button of the card (after a press on Buka, the focus stays there): Enter, Space and Tab keep their meaning,
      // and a character goes to the password box like one typed outside the card (k6K-6)
      const diKartu = e.target instanceof Node && !!form.current?.contains(e.target);
      if (diKartu && !huruf) {
        // [rev 3.56] (k7S-4) ... and nothing else does anything there: with the focus on a button, Ctrl+A and Ctrl+C would select and
        // copy the text of the page behind the lock
        const polos = !e.ctrlKey && !e.metaKey && !e.altKey;
        if (!(polos && (e.key === "Tab" || e.key === "Enter" || e.key === " "))) e.preventDefault();
        return;
      }
      if (!huruf) e.preventDefault();
      kotakSandi.current?.focus();
    };
    // [rev 3.56] (k7S-2) the click that belongs to the press that showed the lock: it reaches neither the card nor the page. Only a click
    // made with a pointer (detail 1 or more): the click a browser makes for Enter in the password box, or for Space on a button, has
    // detail 0 and is the keyboard's, which is never held.
    const klik = (e: MouseEvent) => {
      if (klikMati.current === null || e.detail === 0) return;
      e.stopPropagation();
      e.preventDefault();
    };
    window.addEventListener("keydown", tahan, { capture: true });
    window.addEventListener("click", klik, { capture: true });
    return () => {
      window.removeEventListener("keydown", tahan, { capture: true });
      window.removeEventListener("click", klik, { capture: true });
      // the moment belongs to the lock it was started on: the next lock starts with none
      if (klikMati.current !== null) clearTimeout(klikMati.current);
      klikMati.current = null;
    };
  }, [terkunci]);

  // [rev 3.56] While the lock shows, the page says so to the stylesheet: print shows nothing (k6K-7).
  useLayoutEffect(() => {
    if (!terkunci) return;
    const akar = document.documentElement;
    akar.classList.add(KELAS_TERKUNCI);
    return () => akar.classList.remove(KELAS_TERKUNCI);
  }, [terkunci]);

  // [rev 3.56] The question belongs to the lock it was asked on: a lock opened in any way (here, or by another tab) starts the next one plain.
  // (k7S-1) So do the password in the box and the message under it: a password typed here that did not get in (not sent, or no
  // connection) must not wait in the box of the next lock, where one press on Buka would send it for whoever stands there.
  useEffect(() => { if (!terkunci) { setTanyaKeluar(false); setSandi(""); setPesan(null); } }, [terkunci]);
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

  // [rev 3.56] After a refusal the next thing typed is the password, whole: the focus goes back to the box (a press on Buka had it)
  // and what was refused is selected, so typing replaces it (k6K-6).
  const kePassword = () => { kotakSandi.current?.focus(); kotakSandi.current?.select(); };

  const buka = async (e: React.FormEvent) => {
    e.preventDefault();
    setPesan(null);
    if (!sandi) { kePassword(); return setPesan("Isi sandi"); }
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
      kePassword();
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
    // [rev 3.56] (k7S-3) the cover is opaque: through 95 % the total, the item names and the customer of the page behind could be read
    <div role="dialog" aria-modal="true" aria-label={TEKS_TERKUNCI} className="jangan-cetak fixed inset-0 z-50 flex items-center justify-center bg-blue-950 p-4"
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
