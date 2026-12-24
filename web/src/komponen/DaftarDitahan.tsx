// Held carts (nota ditahan), shared by the Ditahan screen and the quick list inside Kasir: the read of the list, the row, and the one
// code path of "Lanjutkan" / "Buang" (the request, its key, the refusal messages, the hand-off to Kasir). A held cart is not a sale.
import type { Jawaban } from "@pos/kontrak";
import { useCallback, useEffect, useRef, useState } from "react";
import type { NotaDitahan } from "../data/jenis.ts";
import { kunciBaru } from "../data/kirim.ts";
import { waktuTampil } from "../data/waktu.ts";
import { useApp } from "../konteks.tsx";
import { useBaca, useKirim } from "./kirim.ts";
import { Tombol, PesanTolak } from "./umum.tsx";
import { jebakTab } from "./useJebakFokus.ts";

export const jumlahBarisDitahan = (d: NotaDitahan) => ((d.muatan.baris as unknown[]) ?? []).length;

/** [rev 3.54] (finding 14) "Proyek: …" or, without a project, "Tukang: …" of a held cart (the names Kasir kept with it); null for neither. */
function proyekDitahan(d: NotaDitahan): string | null {
  const t = (d.muatan.tampil ?? {}) as { proyek?: unknown; tukang?: unknown };
  return typeof t.proyek === "string" && t.proyek ? `Proyek: ${t.proyek}` : typeof t.tukang === "string" && t.tukang ? `Tukang: ${t.tukang}` : null;
}

/** The name, the project (or tukang), the time and the number of lines of a held cart (the same in both lists). */
export function IsiBarisDitahan({ d }: { d: NotaDitahan }) {
  const proyek = proyekDitahan(d);
  return (
    <div className="flex-1">
      <div className="font-semibold">{d.namaTahan}</div>
      {proyek ? <div className="text-sm">{proyek}</div> : null}
      <div className="text-xs text-slate-500">{waktuTampil(d.dibuatPada)} · {jumlahBarisDitahan(d)} baris</div>
    </div>
  );
}

type StatusUbah = "dilanjutkan" | "dibuang";
/**
 * [rev 3.56] (6.3 rule 1) The key of each Lanjutkan / Buang that has no answer yet, per signed-in user, store, held cart and status. It is
 * kept here, not in a component, so it outlives the F8 dialog and the Ditahan screen: the next press sends the same key and gets the stored
 * answer with the cart, where a new key would be refused (the cart is used up). It ends at any answer, ok or refused, that was taken by the
 * press it belongs to: a late one that nobody could take (see useUbahDitahan) leaves it here. Each press puts an entry of its own.
 */
const belumDijawab = new Map<string, { kunci: string; d: NotaDitahan }>();
const awalanBelum = (uid: string, toko: string, status: StatusUbah) => `${uid}|${toko}|${status}|`;
/** The list as read, plus the carts whose Lanjutkan has no answer yet: the database may have used them up, and only their row brings them back. */
function denganBelumDijawab(daftar: NotaDitahan[], uid: string, toko: string): NotaDitahan[] {
  const awalan = awalanBelum(uid, toko, "dilanjutkan");
  const hilang = [...belumDijawab].filter(([k, x]) => k.startsWith(awalan) && !daftar.some((d) => d.id === x.d.id)).map(([, x]) => x.d);
  return hilang.length ? [...hilang, ...daftar] : daftar;
}

/**
 * The store's held carts. `daftar` is null until read; [rev 3.56] it is only ever the list of `toko` (null again at once after a switch).
 * `diam` (the count on Kasir's button): a failed read does not mark the connection as lost, and it empties `daftar` (the button then shows no number) instead of keeping an old one.
 */
export function useDaftarDitahan(toko: string | null, diam = false) {
  const { adapter, saya, tandaiKoneksi } = useApp();
  const uid = saya?.uid ?? "";
  const baca = useBaca();
  const [isi, setIsi] = useState<{ toko: string; daftar: NotaDitahan[] } | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const nomor = useRef(0);   // only the newest read may set the list
  const muat = useCallback(async () => {
    if (!toko) return;
    const saya = ++nomor.current;
    if (diam) {
      try {
        const nilai = await adapter.notaDitahan(toko);
        if (saya !== nomor.current) return;
        tandaiKoneksi(false);
        setIsi({ toko, daftar: denganBelumDijawab(nilai, uid, toko) });
        setPesan(null);
      } catch {
        if (saya !== nomor.current) return;
        setIsi(null);
        setPesan("Tidak ada koneksi");
      }
      return;
    }
    const h = await baca(() => adapter.notaDitahan(toko));
    if (saya !== nomor.current) return;
    if (h.ok) setIsi({ toko, daftar: denganBelumDijawab(h.nilai, uid, toko) });
    else setPesan(h.pesan);
  }, [adapter, baca, tandaiKoneksi, toko, uid, diam]);
  useEffect(() => { void muat(); }, [muat]);
  return { daftar: isi && isi.toko === toko ? isi.daftar : null, pesan, setPesan, muat };
}

/** What a list needs to know of Kasir: whether it still holds work, and the reservation of its place for the length of a request. */
export interface PintuKasir { belumSelesai: boolean; serah: boolean; setSerah: (b: boolean) => void }

/**
 * "Lanjutkan" (status dilanjutkan) and "Buang" (dibuang) of a held cart through `lanjutkan_nota_ditahan`, [rev 3.56] one key per held cart
 * and status until an answer arrives (`belumDijawab`; the resends of one press reuse it too, see kirimAksi).
 * Lanjutkan is refused (`setPenuh(true)`) while Kasir holds work, and otherwise Kasir is
 * reserved until the request has ended, so the cart that is used up always has an empty Kasir to land in: a refusal or failure releases it,
 * and on success `serahkan` is told the cart and must hand it to Kasir and release the reservation (Kerangka does, for the screen).
 * [rev 3.56] The cart goes to the cashier who pressed, once: when somebody else (or nobody) is signed in by then, when a newer press of the
 * same key exists or has taken the answer, or when the list was left (`bisaSerah` says no), nothing is handed over. The key is kept, so the cart
 * stays in his list and his next press replays the answer.
 */
export function useUbahDitahan(o: {
  toko: string | null;
  kasir: PintuKasir;
  muat: () => Promise<void>;
  setPesan: (p: string | null) => void;
  setPenuh: (b: boolean) => void;
  /** asked when the answer lands: whether `serahkan` still reaches the Kasir that was reserved */
  bisaSerah: () => boolean;
  serahkan: (keranjang: Record<string, unknown>, toko: string) => void;
}) {
  const { toko, kasir, muat, setPesan, setPenuh, bisaSerah, serahkan } = o;
  const { adapter, saya } = useApp();
  const uid = saya?.uid ?? "";
  const kirim = useKirim();
  const sedang = useRef(false);   // a press is being answered (the state below is one render late)
  const beres = useRef(new Set<string>());   // [rev 3.56] carts finished here: their rows are still in the list until it is read again
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const ubah = async (d: NotaDitahan, status: StatusUbah) => {
    if (!toko || sedang.current || kasir.serah || beres.current.has(d.id)) return;
    setTolak(null);
    setPesan(null);
    setPenuh(false);
    // Kasir still holds work: the held cart is not taken (lanjutkan_nota_ditahan would use it up), so nothing is lost here
    if (status === "dilanjutkan" && kasir.belumSelesai) { setPenuh(true); return; }
    // Kasir is free now and is reserved until the request has ended: nothing can be put into it meanwhile, so the cart that is used up
    // here always has an empty Kasir to land in. A refusal or failure releases it; on success Kerangka does once Kasir has taken the cart.
    sedang.current = true;
    const reservasi = status === "dilanjutkan";
    if (reservasi) kasir.setSerah(true);
    let diserahkan = false;
    const nama = `${awalanBelum(uid, toko, status)}${d.id}`;
    const namaLanjut = `${awalanBelum(uid, toko, "dilanjutkan")}${d.id}`;
    const ragu = belumDijawab.has(namaLanjut);
    const lama = belumDijawab.get(nama);
    const kunci = lama?.kunci ?? kunciBaru();
    const tekanan = { kunci, d };
    belumDijawab.set(nama, tekanan);
    try {
      const h = await kirim<{ nota_ditahan: { keranjang?: Record<string, unknown> } }>("lanjutkan_nota_ditahan", toko, kunci, { versi: 1, nota_ditahan_id: d.id, status });
      // [rev 3.56] a late answer: of an earlier sign-in, or its key was answered or pressed again meanwhile
      if (adapter.penggunaKini() !== uid || belumDijawab.get(nama) !== tekanan) return;
      if (h.jenis === "jawaban" && h.jawaban.ok && status === "dilanjutkan" && !bisaSerah()) return;
      // (a refusal made on this device, a red money box, is no answer to an earlier press of this key)
      const lokal = h.jenis === "jawaban" && !h.jawaban.ok && h.jawaban.rincian?.lokal === true;
      if (h.jenis === "jawaban" && !(lokal && lama)) belumDijawab.delete(nama);
      if (h.jenis === "jawaban" && h.jawaban.ok) {
        beres.current.add(d.id);
        if (status === "dilanjutkan") {
          diserahkan = true;
          serahkan(h.jawaban.data?.nota_ditahan.keranjang ?? d.muatan, toko);
        } else {
          belumDijawab.delete(namaLanjut);
          void muat();
        }
      } else if (h.jenis === "jawaban") {
        setTolak(h.jawaban);
        // an earlier Lanjutkan without an answer kept this row in the list; the cart is finished now, so the row goes (Buang asked for that)
        if (ragu && h.jawaban.kode === "NOTA_DITAHAN_SUDAH_SELESAI") { belumDijawab.delete(namaLanjut); void muat(); }
      } else setPesan("Tidak ada koneksi");
    } finally {
      sedang.current = false;
      if (reservasi && !diserahkan) kasir.setSerah(false);
    }
  };
  return { ubah, tolak };
}

export const PESAN_KERANJANG_ISI = "Keranjang masih berisi. Proses, tahan atau kosongkan dulu.";

/**
 * The list of held carts as a dialog over Kasir: "Lanjutkan" only (discarding stays on the Ditahan screen). `terima` hands the cart to
 * Kasir's own loader; `selesai` is told when a cart was taken (the count is read again). While Kasir holds work Lanjutkan is off.
 */
export function DialogDitahan({ toko, daftar, pesan, setPesan, muat, belumSelesai, terima, selesai, tutup, bukaDaftar }: {
  toko: string;
  daftar: NotaDitahan[] | null;
  pesan: string | null;
  setPesan: (p: string | null) => void;
  muat: () => Promise<void>;
  belumSelesai: boolean;
  terima: (keranjang: Record<string, unknown>, toko: string) => void;
  selesai: () => void;
  tutup: () => void;
  bukaDaftar: () => void;
}) {
  const [serah, setSerah] = useState(false);
  const terpasang = useRef(false);   // [rev 3.56] a sign-out takes the dialog and its Kasir away: `terima` would lose the cart
  useEffect(() => { terpasang.current = true; return () => { terpasang.current = false; }; }, []);
  const { ubah, tolak } = useUbahDitahan({
    toko, muat, setPesan, setPenuh: () => {}, bisaSerah: () => terpasang.current,
    kasir: { belumSelesai, serah, setSerah },
    serahkan: (keranjang, t) => { terima(keranjang, t); setSerah(false); selesai(); tutup(); },
  });
  const tutupBila = () => { if (!serah) tutup(); };
  const latar = useRef<HTMLDivElement>(null);
  useEffect(() => { latar.current?.focus(); }, []);
  return (
    <div ref={latar} role="dialog" aria-modal="true" aria-label="Nota ditahan" tabIndex={-1} className="outline-none dialog-latar fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") { e.preventDefault(); e.nativeEvent.stopPropagation(); tutupBila(); return; }
        jebakTab(e);
      }}>
      <div className="dialog-panel flex max-h-[85dvh] w-full max-w-lg flex-col rounded bg-white p-4 shadow-xl">
        <h2 className="mb-2 text-lg font-bold">Nota ditahan</h2>
        <div className="flex min-h-0 flex-col gap-2 overflow-y-auto">
          {belumSelesai ? <p role="status" className="rounded bg-amber-50 p-2 text-sm text-amber-800">{PESAN_KERANJANG_ISI}</p> : null}
          {pesan ? <p role="status" className="rounded bg-amber-50 p-2 text-sm text-amber-800">{pesan}</p> : null}
          <PesanTolak jawaban={tolak} />
          {daftar === null && !pesan ? <p className="text-slate-400">Memuat…</p> : null}
          {daftar?.length === 0 ? <p className="text-slate-400">Tidak ada nota ditahan</p> : null}
          <ul className="flex flex-col gap-2">
            {(daftar ?? []).map((d) => (
              <li key={d.id} className="flex items-center gap-2 rounded bg-slate-50 p-3">
                <IsiBarisDitahan d={d} />
                <Tombol disabled={belumSelesai || serah} onClick={() => ubah(d, "dilanjutkan")}>Lanjutkan</Tombol>
              </li>
            ))}
          </ul>
        </div>
        <div className="mt-3 flex gap-2">
          <Tombol varian="kedua" disabled={serah} onClick={bukaDaftar}>Buka daftar lengkap</Tombol>
          <Tombol varian="kedua" disabled={serah} onClick={tutupBila}>Tutup</Tombol>
        </div>
      </div>
    </div>
  );
}
