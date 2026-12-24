// Approvals at the counter (4.5 minta_persetujuan, putuskan_persetujuan through the PIN function).
// Step 1: the cashier gives a reason and sends minta_persetujuan (the database computes nilai_banding).
// Step 2: an approver (kasir_senior or pemilik of this store) picks their name and types their PIN at
// the till, or decides from their own phone (Persetujuan screen) and the cashier then continues.
import type { Jawaban } from "@pos/kontrak";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { kunciBaru } from "../data/kirim.ts";
import type { Penyetuju } from "../data/jenis.ts";
import { rupiah } from "../data/waktu.ts";
import { useApp } from "../konteks.tsx";
import { useKirim } from "./kirim.ts";
import { PesanInfo, PesanTolak, Tombol } from "./umum.tsx";

export const JUDUL_JENIS: Record<string, string> = {
  koreksi: "Koreksi nota", batalkan: "Batalkan nota", harga_manual: "Harga manual", diskon: "Diskon nota", ongkir: "Ongkos kirim",
  tingkat_murah: "Tingkat harga lebih murah", tempo_lewat: "Tempo di atas limit / jatuh tempo", kas_keluar: "Kas keluar", nota_kertas: "Nota kertas",
  // [rev 3.8] the purchase kinds (4.6, 4.8): only the owner decides them
  // [rev 3.47] (decision 330) asked by a kasir senior or an admin
  pembelian: "Pembelian (oleh kasir senior atau admin)", pembagian_ongkir: "Tagihan ongkir (oleh kasir senior atau admin)",
  bayar_supplier: "Bayar supplier (oleh kasir senior atau admin)",
  koreksi_pembelian: "Koreksi pembelian", batalkan_pembelian: "Batalkan pembelian", batalkan_pembagian_ongkir: "Batalkan tagihan ongkir",
  batalkan_pembayaran_supplier: "Batalkan pembayaran supplier",
  // [rev 3.12] the stock adjustment (4.5, decision 229): only the owner decides it
  penyesuaian_stok: "Penyesuaian stok",
  // [rev 3.49] (decision 344) an admin's office expense above the free limit: only the owner decides it
  biaya: "Biaya (oleh admin)",
  // [rev 3.49] (decision 348) a cashier's transfer from the drawer to the office cash above the free limit: only the owner decides it
  pindah_uang: "Pindah ke kas kantor",
  // [rev 3.51] (decision 379) an admin's payment of pay slips (bayar_gaji): only the owner decides it
  gaji: "Bayar gaji (oleh admin)",
};

/**
 * [rev 3.8] The kinds only pemilik decides: a senior's decision is refused at putuskan_persetujuan (PERAN_TIDAK_BOLEH for
 * the purchase kinds, PERSETUJUAN_SENDIRI_DILARANG for penyesuaian_stok), so no senior is offered as the approver.
 */
export const JENIS_HANYA_PEMILIK: ReadonlySet<string> = new Set(["pembelian", "pembagian_ongkir", "bayar_supplier", "koreksi_pembelian",
  "batalkan_pembelian", "batalkan_pembagian_ongkir", "batalkan_pembayaran_supplier", "penyesuaian_stok", "biaya", "pindah_uang", "gaji"]);

export const PESAN_PIN_TERKUNCI = "Terlalu banyak salah PIN. Coba lagi dalam 15 menit.";

/**
 * Decide one request with an approver's PIN at the till.
 * [rev 3.56] `setujuNonaktif`: whom the request is about is still being read, so it cannot be approved yet; refusing needs no name.
 */
export function FormPin({ toko, permintaanId, jenisAksi, setujuNonaktif = false, onSelesai }: {
  toko: string; permintaanId: string; jenisAksi: string; setujuNonaktif?: boolean; onSelesai: (keputusan: "disetujui" | "ditolak") => void;
}) {
  const hanyaPemilik = JENIS_HANYA_PEMILIK.has(jenisAksi);
  const { adapter } = useApp();
  const [penyetuju, setPenyetuju] = useState<Penyetuju[]>([]);
  const [uid, setUid] = useState("");
  const [pin, setPin] = useState("");
  const [catatan, setCatatan] = useState("");
  const [pesan, setPesan] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [sibuk, setSibuk] = useState(false);

  useEffect(() => {
    adapter.penyetuju(toko).then((semua) => {
      // [rev 3.8] a purchase kind is decided by the owner only: no senior is offered
      const p = hanyaPemilik ? semua.filter((x) => x.peran === "pemilik") : semua;
      setPenyetuju(p);
      if (p.length === 1) setUid(p[0]!.uid);
    }).catch(() => setPesan("Daftar penyetuju tidak bisa dibaca"));
  }, [adapter, toko, hanyaPemilik]);

  const putuskan = async (keputusan: "disetujui" | "ditolak") => {
    if (keputusan === "disetujui" && setujuNonaktif) return;   // here too, not only on the button: no press gets past it
    setPesan(null);
    setTolak(null);
    if (!uid) return setPesan("Pilih nama penyetuju");
    if (!/^[0-9]{6}$/.test(pin)) return setPesan("PIN 6 angka");
    if (jenisAksi === "tempo_lewat" && keputusan === "disetujui" && !catatan.trim()) return setPesan("Alasan penyetuju wajib untuk tempo");
    setSibuk(true);
    try {
      const j = await adapter.putuskanPersetujuan({
        toko, kunci: kunciBaru(), permintaan_id: permintaanId, keputusan, cara: "pin_di_kasir", catatan: catatan.trim() || null, penyetuju_uid: uid, pin,
      });
      if (!j.ok) setTolak(j);
      else if (j.data?.terkunci) setPesan(PESAN_PIN_TERKUNCI);
      else if (j.data?.cocok === false) setPesan("PIN salah");
      else onSelesai(keputusan);
    } catch {
      setPesan("Tidak ada koneksi");
    } finally {
      setSibuk(false);
      setPin("");
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col text-sm">Penyetuju
        <select aria-label="Penyetuju" className="rounded border border-slate-300 px-2 py-1" value={uid} onChange={(e) => setUid(e.target.value)}>
          <option value="">– pilih –</option>
          {penyetuju.map((p) => <option key={p.uid} value={p.uid}>{p.nama} ({p.peran === "pemilik" ? "Pemilik" : "Kasir senior"})</option>)}
        </select>
      </label>
      <label className="flex flex-col text-sm">PIN penyetuju
        <input aria-label="PIN penyetuju" type="password" inputMode="numeric" autoComplete="off" maxLength={6} className="rounded border border-slate-300 px-2 py-1 tracking-widest"
          value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
      </label>
      <label className="flex flex-col text-sm">Catatan penyetuju{jenisAksi === "tempo_lewat" ? " (wajib)" : ""}
        <input aria-label="Catatan penyetuju" className="rounded border border-slate-300 px-2 py-1" maxLength={200} value={catatan} onChange={(e) => setCatatan(e.target.value)} />
      </label>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      <PesanTolak jawaban={tolak} />
      <div className="flex gap-2">
        <Tombol disabled={sibuk || setujuNonaktif} onClick={() => putuskan("disetujui")}>Setujui</Tombol>
        <Tombol varian="bahaya" disabled={sibuk} onClick={() => putuskan("ditolak")}>Tolak</Tombol>
      </div>
    </div>
  );
}

const MODAL = '[role="dialog"][aria-modal="true"]';
const BISA_FOKUS = 'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])';
/**
 * The dark area beside the open quick Kasir panel (Kerangka): a press on it closes the panel. It belongs to the panel, not to the page behind
 * the dialog, holds nothing that can be changed, and is there only while the panel is open, so it is never made inert.
 */
const LATAR_PANEL = ".kasir-cepat-latar";
/** Kasir stays mounted, with its dialog, under the other pages. */
const tampak = (el: Element): boolean => el.closest("[hidden]") === null;
/**
 * Another modal dialog on show (the screen lock); one that holds `el` (the quick Kasir panel) is not another.
 * [rev 3.56] Nor is one in an inert part of the page (the page's own approval behind the panel): it can take no focus and no key. The screen
 * lock is never in such a part.
 */
const adaModalLain = (el: Element): boolean => [...document.querySelectorAll(MODAL)]
  .some((x) => x !== el && !x.contains(el) && tampak(x) && x.closest("[inert]") === null);

/**
 * [rev 3.56] Nothing behind the open dialog can be reached or changed: what is approved is what the caller sends. While it is on show the
 * rest of the page is `inert` (the side menu too: Batal is the way out), Tab goes round inside, and a focus that lands outside all the same
 * (komponen/kirim.ts puts it in a red money box) comes back. Another modal dialog (the screen lock) is never made inert and keeps the focus
 * and the keys. Hidden with its page (Kasir stays mounted under the other pages) the dialog holds nothing.
 * Not useBelakangInert: that one leaves the side menu open and frees the page only a moment after the close, too late for a caller that
 * gives the focus back at once (a browser gives an inert box no focus).
 * `lakukan` runs a callback of the caller with the page already free; a dialog the caller keeps open after it holds the page again.
 * `terbuka`: still mounted, on show, and no such callback made.
 */
function useKunciHalaman(ref: RefObject<HTMLDivElement | null>, tutup: () => void) {
  const terpasang = useRef(false);
  const dilepas = useRef(false);
  const bebaskan = useRef<() => void>(() => undefined);
  const fokusLalu = useRef<HTMLElement | null>(null);
  const tutupKini = useRef(tutup);
  const [kali, setKali] = useState(0);

  useLayoutEffect(() => { tutupKini.current = tutup; });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    terpasang.current = true;
    dilepas.current = false;
    let ditandai: Element[] = [];
    const berlaku = () => !dilepas.current && tampak(el) && !adaModalLain(el);
    const bebas = () => { for (const s of ditandai) s.removeAttribute("inert"); ditandai = []; };
    const tandai = () => {
      for (let n: Element = el; n.parentElement && n.parentElement !== document.documentElement; n = n.parentElement) {
        for (const s of n.parentElement.children) {
          if (s === n || s.tagName === "SCRIPT" || s.hasAttribute("inert") || s.matches(LATAR_PANEL) || s.matches(MODAL) || s.querySelector(MODAL)) continue;
          s.setAttribute("inert", "");
          ditandai.push(s);
        }
      }
    };
    const keDalam = () => {
      const f = fokusLalu.current;
      (f && el.contains(f) && !f.matches(":disabled") ? f : el).focus();
    };
    const cocokkan = () => {
      if (dilepas.current) return;
      if (!tampak(el)) { el.removeAttribute("aria-modal"); bebas(); return; }
      el.setAttribute("aria-modal", "true");
      tandai();
      // the screen lock was opened, or the page came back: the focus had nowhere to go
      if (berlaku() && (document.activeElement === null || document.activeElement === document.body)) keDalam();
    };
    const fokusMasuk = (e: FocusEvent) => {
      if (!(e.target instanceof HTMLElement)) return;
      if (el.contains(e.target)) fokusLalu.current = e.target;
      else if (berlaku()) keDalam();
    };
    // a press outside the panel does not take the focus out of it
    const tekan = (e: MouseEvent) => {
      if (e.target instanceof Node && (e.target === el || !el.contains(e.target)) && berlaku()) e.preventDefault();
    };
    const tombol = (e: KeyboardEvent) => {
      if (e.isComposing || !berlaku()) return;
      if (e.key === "Tab") {
        const f = [...el.querySelectorAll<HTMLElement>(BISA_FOKUS)].filter((x) => !x.matches(":disabled"));
        const di = f.findIndex((x) => x === document.activeElement);
        if (di >= 0 && di !== (e.shiftKey ? 0 : f.length - 1)) return;   // between the ends: the browser's own step
        e.preventDefault();
        f[e.shiftKey ? f.length - 1 : 0]?.focus();
      } else if (e.key === "Escape" && !e.defaultPrevented && e.target instanceof Node && !el.contains(e.target)) {
        // the focus fell on the page (a pressed button that was switched off): Escape still belongs to the dialog
        e.preventDefault();
        tutupKini.current();
      }
    };
    bebaskan.current = bebas;
    cocokkan();
    const pengamat = new MutationObserver(cocokkan);
    for (let n: Element | null = el; n; n = n.parentElement) pengamat.observe(n, { childList: n !== el, attributes: true, attributeFilter: ["hidden"] });
    document.addEventListener("focusin", fokusMasuk);
    document.addEventListener("mousedown", tekan, true);
    document.addEventListener("keydown", tombol);
    return () => {
      terpasang.current = false;
      pengamat.disconnect();
      document.removeEventListener("focusin", fokusMasuk);
      document.removeEventListener("mousedown", tekan, true);
      document.removeEventListener("keydown", tombol);
      bebas();
    };
  }, [ref, kali]);

  const terbuka = () => terpasang.current && !dilepas.current && ref.current !== null && tampak(ref.current);
  const lakukan = (f: () => void) => {
    dilepas.current = true;
    bebaskan.current();
    f();
    setKali((x) => x + 1);
  };
  return { terbuka, lakukan };
}

/** The whole counter flow: reason -> request -> PIN (or phone) -> approved id back to the caller. */
export function DialogPersetujuan({ toko, jenisAksi, notaId = null, rujukanId = null, rincian, keterangan, alasanAwal = "", onDisetujui, onTutup }: {
  toko: string; jenisAksi: string; notaId?: string | null; rincian: Record<string, unknown>; keterangan?: string;
  /** [rev 3.8] the purchase, freight bill or payment a reversal kind is for */
  rujukanId?: string | null;
  /** the reason already typed on the screen (Koreksi, Batalkan), offered again here */
  alasanAwal?: string;
  onDisetujui: (persetujuanId: string) => void; onTutup: () => void;
}) {
  const kirim = useKirim();
  const [alasan, setAlasan] = useState(alasanAwal);
  // 6.3 rule 1: one key per request, kept only until its ok answer; a new request after a rejection gets a new key
  const [kunci, setKunci] = useState(kunciBaru);
  const [permintaan, setPermintaan] = useState<{ id: string; nilai: number | null } | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const kotakAlasan = useRef<HTMLInputElement>(null);
  const { terbuka, lakukan } = useKunciHalaman(dialog, () => tutup());
  const tutup = () => lakukan(onTutup);
  const pakai = (id: string) => lakukan(() => onDisetujui(id));
  // the first focus: the reason; once the request is sent (its button is gone) the dialog itself. Never taken from the screen lock over it.
  const adaPermintaan = permintaan !== null;
  useLayoutEffect(() => {
    const el = dialog.current;
    if (el && tampak(el) && !adaModalLain(el)) (adaPermintaan ? el : kotakAlasan.current)?.focus();
  }, [adaPermintaan]);

  const minta = async () => {
    setTolak(null);
    if (!alasan.trim()) return setInfo("Alasan wajib diisi");
    setSibuk(true);
    const h = await kirim<{ permintaan_persetujuan: { id: string; nilai_banding: number | null } }>("minta_persetujuan", toko, kunci, {
      versi: 1, jenis_aksi: jenisAksi, nota_id: notaId, alasan: alasan.trim(), rincian, ...(rujukanId ? { rujukan_id: rujukanId } : {}),
    });
    setSibuk(false);
    if (h.jenis === "jawaban" && h.jawaban.ok && h.jawaban.data) {
      setPermintaan({ id: h.jawaban.data.permintaan_persetujuan.id, nilai: h.jawaban.data.permintaan_persetujuan.nilai_banding });
      setKunci(kunciBaru());
      setInfo(null);
    } else if (h.jenis === "jawaban") setTolak(h.jawaban);
    else setInfo(h.jenis === "masuk_ulang" ? "Masuk ulang" : "Tidak ada koneksi");
  };

  return (
    <div ref={dialog} role="dialog" aria-label="Persetujuan" tabIndex={-1} className="outline-none dialog-latar fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4"
      onKeyDown={(e) => { if (e.key === "Escape") tutup(); }}>
      <div className="dialog-panel w-full max-w-md rounded bg-white p-4 shadow-xl">
        <h2 className="mb-1 text-lg font-bold">Perlu persetujuan: {JUDUL_JENIS[jenisAksi] ?? jenisAksi}</h2>
        {keterangan ? <p className="mb-2 text-sm text-slate-600">{keterangan}</p> : null}
        {!permintaan ? (
          <div className="flex flex-col gap-2">
            <label className="flex flex-col text-sm">Alasan
              <input ref={kotakAlasan} aria-label="Alasan" maxLength={200} className="rounded border border-slate-300 px-2 py-1" value={alasan} onChange={(e) => setAlasan(e.target.value)} />
            </label>
            {info ? <PesanInfo warna="kuning">{info}</PesanInfo> : null}
            <PesanTolak jawaban={tolak} />
            <div className="flex gap-2">
              <Tombol disabled={sibuk} onClick={minta}>Minta persetujuan</Tombol>
              <Tombol varian="kedua" onClick={tutup}>Batal</Tombol>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <PesanInfo>Permintaan terkirim{permintaan.nilai !== null ? ` (nilai ${rupiah(permintaan.nilai)})` : ""}. {JENIS_HANYA_PEMILIK.has(jenisAksi) ? "Pemilik" : "Penyetuju"} ketik PIN di sini, atau setujui dari ponsel. Berlaku 30 menit.</PesanInfo>
            <FormPin toko={toko} permintaanId={permintaan.id} jenisAksi={jenisAksi}
              onSelesai={(k) => {
                if (k !== "disetujui") { setInfo("Permintaan ditolak"); setPermintaan(null); return; }
                // [rev 3.56] a decision that arrives after the dialog was closed, or while its page is not on show, sends nothing. In the
                // second case the dialog is still there when the page comes back: "Sudah disetujui dari ponsel" goes on with this request.
                if (terbuka()) pakai(permintaan.id);
              }} />
            <div className="flex gap-2 border-t pt-2">
              <Tombol varian="kedua" onClick={() => pakai(permintaan.id)}>Sudah disetujui dari ponsel</Tombol>
              <Tombol varian="kedua" onClick={tutup}>Tutup</Tombol>
            </div>
            {info ? <PesanInfo warna="kuning">{info}</PesanInfo> : null}
          </div>
        )}
      </div>
    </div>
  );
}
