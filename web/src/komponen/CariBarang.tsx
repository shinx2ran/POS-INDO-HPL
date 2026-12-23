// The item search box and list of the Kasir screen (8.5.3–8.5.5): search on every keystroke over the
// device copy with packages/cari, coalesced to the newest text per animation frame; keyboard only
// (↓/↑, PageDown/PageUp, Enter, Shift+Enter, Escape, F2), composition-safe; recents and favourites per
// user on the device (localStorage `pos:cari:v1:<uid>`).
import { bacaRiwayat, cari, type HasilCari, type HasilPencarian, type RiwayatCari, riwayatKosong, ubahFavorit } from "@pos/cari";
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { BarisKatalog, TingkatHarga } from "../data/jenis.ts";
import type { ItemKatalog } from "../data/katalog.ts";
import { tampilKembaran } from "../data/kembaran.ts";
import { hargaUntuk } from "../data/keranjang.ts";
import { angka, qtyTampil } from "../data/waktu.ts";
import { useApp } from "../konteks.tsx";

export const kunciRiwayat = (uid: string) => `pos:cari:v1:${uid}`;

export function bacaRiwayatLokal(uid: string): RiwayatCari {
  try {
    return bacaRiwayat(JSON.parse(localStorage.getItem(kunciRiwayat(uid)) ?? "null"));
  } catch {
    return riwayatKosong();
  }
}
export function simpanRiwayatLokal(uid: string, r: RiwayatCari): void {
  try {
    localStorage.setItem(kunciRiwayat(uid), JSON.stringify(r));
  } catch {
    /* storage full or blocked: favourites are a convenience only */
  }
}

export interface PilihanBarang {
  item: ItemKatalog;
  satuan: BarisKatalog;
  qty: string | null;
}

export interface CariBarangRef {
  fokus: () => void;
}

const LEBIH_DARI_MNT = (ms: number) => Math.floor(ms / 60_000);

function Sorot({ teks, rentang }: { teks: string; rentang: { mulai: number; akhir: number }[] }) {
  if (!rentang.length) return <>{teks}</>;
  const r = [...rentang].sort((a, b) => a.mulai - b.mulai);
  const out: React.ReactNode[] = [];
  let i = 0;
  r.forEach((x, k) => {
    if (x.mulai > i) out.push(teks.slice(i, x.mulai));
    if (x.akhir > Math.max(i, x.mulai)) out.push(<b key={k}>{teks.slice(Math.max(i, x.mulai), x.akhir)}</b>);
    i = Math.max(i, x.akhir);
  });
  out.push(teks.slice(i));
  return <>{out}</>;
}

export const CariBarang = forwardRef<CariBarangRef, {
  uid: string;
  /** the price tier of the rows; [rev 3.56] a function gives it per store (the cart's customer can have another tier in each) */
  tingkat: TingkatHarga | ((tokoId: string) => TingkatHarga);
  tokoDicari: string[];
  tokoBadge: Record<string, string> | null;
  onPilih: (p: PilihanBarang) => void;
  riwayat: RiwayatCari;
  ubahRiwayat: (r: RiwayatCari) => void;
  /** [old stock first] one result per twin pair (the old-stock item while it has stock, else its twin); off for a paper nota and a Koreksi */
  kembaran?: boolean;
}>(function CariBarang({ uid, tingkat, tokoDicari, tokoBadge, onPilih, riwayat, ubahRiwayat, kembaran = false }, ref) {
  const { katalog, putus } = useApp();
  const versi = useSyncExternalStore((f) => katalog.dengar(f), () => katalog.nomorVersi);
  const input = useRef<HTMLInputElement>(null);
  const [teks, setTeks] = useState("");
  const [teksCari, setTeksCari] = useState("");
  /**
   * [rev 3.56] The highlighted row, by its item: `kunci` names the search it belongs to, `pindah` = the cashier moved to it. Only another search
   * starts at the first row again; a catalogue read again under the same text (every 60 s) leaves the highlight on the same item.
   */
  const [sorot, setSorot] = useState<{ kunci: string; id: string; pindah: boolean } | null>(null);
  const [pesanFav, setPesanFav] = useState<string | null>(null);
  /** Escape on an empty box closes the list until the next input (8.5.5) */
  const [tutup, setTutup] = useState(false);
  const frame = useRef<number | null>(null);
  const [, setDetik] = useState(0);

  useImperativeHandle(ref, () => ({ fokus: () => input.current?.focus() }), []);
  useEffect(() => {
    input.current?.focus();
    const t = setInterval(() => setDetik((d) => d + 1), 30_000);
    return () => clearInterval(t);
  }, []);

  /** The pairs' view as of the catalogue now (stock is read fresh from the copy; `versi` changes with every refresh). */
  const tampil = () => (kembaran ? tampilKembaran(katalog.pasangan(), (id) => katalog.satuan(id), tokoDicari) : null);
  const cariTeks = (t: string): HasilPencarian<ItemKatalog> => {
    const h = cari(katalog.indeksCari, t, { terbaru: riwayat.terbaru, favorit: riwayat.favorit, frekuensi: riwayat.frekuensi, batas: 30, toko: tokoDicari });
    const v = tampil();
    if (!v || v.ganti.size === 0) return h;
    // the hidden item of a pair gives its place to the shown one (so the code of either resolves to it); no highlight on a swapped row
    const lihat = new Set<string>();
    const baris: HasilCari<ItemKatalog>[] = [];
    for (const r of h.hasil) {
      const ganti = v.ganti.get(r.item.id);
      const baru = ganti ? { ...r, item: ganti, sorot: [], bidangLain: [] } : r;
      if (lihat.has(baru.item.id)) continue;
      lihat.add(baru.item.id);
      baris.push(baru);
    }
    return { ...h, hasil: baris };
  };
  const hasil = useMemo(
    () => cariTeks(teksCari),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [katalog, versi, teksCari, riwayat, tokoDicari.join(","), kembaran],
  );
  const v = tampil();
  const itemLama = v?.lama;
  const kunciSorot = `${tokoDicari.join(",")}|${teksCari}`;
  const letak = ((): number => {
    if (!sorot || sorot.kunci !== kunciSorot) return -1;
    const baris = (id: string | undefined): number => hasil.hasil.findIndex((h) => h.item.id === id);
    const i = baris(sorot.id);
    return i >= 0 ? i : baris(v?.ganti.get(sorot.id)?.id);   // its twin took its place in the list (the old stock ran out)
  })();
  const sorotan = Math.max(0, letak);
  const dipindah = letak >= 0 && !!sorot?.pindah;
  const sorotKe = (i: number, pindah: boolean) => {
    const h = hasil.hasil[i];
    if (h) setSorot({ kunci: kunciSorot, id: h.item.id, pindah });
  };
  // a new search, or the highlighted item left the list: the first row (set while rendering, so no key ever meets an old highlight)
  if (letak < 0 && hasil.hasil.length) sorotKe(0, false);

  const ubahTeks = (t: string) => {
    setTeks(t);
    setTutup(false);
    if (frame.current !== null) return;
    const jalan = () => {
      frame.current = null;
      setTeksCari(input.current?.value ?? t);
    };
    if (typeof requestAnimationFrame === "function") frame.current = requestAnimationFrame(jalan);
    else jalan();
  };

  const tambah = (h: HasilCari<ItemKatalog>, satuan?: BarisKatalog, simpanTeks = false, qty = hasil.qty) => {
    const s = satuan ?? katalog.satuan(h.item.id)[0];
    if (!s) return;
    onPilih({ item: h.item, satuan: s, qty });
    if (!simpanTeks) {
      setTeks("");
      setTeksCari("");
      setSorot(null);   // the list of recents and favourites starts at its first row, also when it was the list on show
    }
    input.current?.focus();
  };

  const bintang = (barangId: string) => {
    const u = ubahFavorit(riwayat, barangId);
    setPesanFav(u.penuh ? "Favorit penuh (60)" : null);
    ubahRiwayat(u.riwayat);
    simpanRiwayatLokal(uid, u.riwayat);
  };

  /**
   * The result for the text in the box now. When a frame is still pending (the key came before the
   * coalesced search ran, 8.5.5-8.5.6), the search runs here on the newest text, so Enter, Shift+Enter and
   * F2 never act on a stale list (decision 147); a fresh list has no moved highlight, so its row is the first.
   */
  const hasilKini = (): { h: typeof hasil; sorot: number; pindah: boolean } => {
    const t = input.current?.value ?? teks;
    if (frame.current === null && t === teksCari) return { h: hasil, sorot: sorotan, pindah: dipindah };
    if (frame.current !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame.current);
    frame.current = null;
    setTeksCari(t);
    return { h: cariTeks(t), sorot: 0, pindah: false };
  };

  const tombol = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    const n = hasil.hasil.length;
    const gerak = (ke: number) => {
      e.preventDefault();
      sorotKe(Math.max(0, Math.min(n - 1, ke)), true);
    };
    if (e.key === "ArrowDown") gerak(sorotan + 1);
    else if (e.key === "ArrowUp") gerak(sorotan - 1);
    else if (e.key === "PageDown") gerak(sorotan + 10);
    else if (e.key === "PageUp") gerak(sorotan - 10);
    else if (e.key === "Enter") {
      e.preventDefault();
      if (tutup) return;                      // a closed list has no row to add
      const kini = hasilKini();
      // a guess list has no highlighted row until the cashier moves to one (8.5.5)
      if (kini.h.perkiraan && !kini.pindah) return;
      const h = kini.h.hasil[kini.sorot];
      if (h) tambah(h, undefined, e.shiftKey, kini.h.qty);
    } else if (e.key === "Escape") {
      e.preventDefault();
      // 8.5.5: Escape clears the text, or closes the list when the text is already empty
      if ((input.current?.value ?? teks) === "") setTutup(true);
      if (frame.current !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame.current);
      frame.current = null;
      setTeks("");
      setTeksCari("");
    } else if (e.key === "F2") {
      e.preventDefault();
      if (tutup) return;
      const kini = hasilKini();
      const h = kini.h.hasil[kini.sorot];
      if (h) bintang(h.item.id);
    }
  };

  const umur = Math.max(0, ...tokoDicari.map((t) => katalog.umur(t) ?? 0));
  const mnt = LEBIH_DARI_MNT(umur);
  const adaKode = /[a-z]/i.test(teksCari) && /[0-9]/.test(teksCari);
  const pertamaMirip = hasil.hasil.findIndex((h) => h.tingkat === "mirip");
  const adaDekat = pertamaMirip > 0;

  return (
    <section className="flex min-h-0 flex-col gap-2" aria-label="Pencarian barang">
      <div className="flex items-center gap-2">
        <input
          ref={input}
          aria-label="Cari barang"
          placeholder="Ketik nama atau kode barang (5*nama untuk qty 5)"
          className="w-full rounded border-2 border-blue-700 px-3 py-2 text-lg"
          value={teks}
          onChange={(e) => ubahTeks(e.target.value)}
          onKeyDown={tombol}
          autoComplete="off"
        />
      </div>
      <div className="flex flex-wrap gap-2 text-xs">
        {putus ? <span className="rounded bg-red-700 px-2 py-0.5 text-white">Tidak ada koneksi</span> : null}
        {mnt > 15 ? <span className="rounded bg-amber-500 px-2 py-0.5 text-white">Data lama ({mnt} mnt) – harga &amp; stok bisa berubah</span>
          : mnt > 3 ? <span className="rounded bg-slate-200 px-2 py-0.5 text-slate-700">Data {mnt} mnt lalu</span> : null}
        {hasil.qty ? <span className="rounded bg-blue-100 px-2 py-0.5">Qty {qtyTampil(hasil.qty.replace(",", "."))}</span> : null}
        {pesanFav ? <span className="rounded bg-amber-100 px-2 py-0.5">{pesanFav}</span> : null}
      </div>
      {adaKode && !hasil.perkiraan && hasil.jumlahSetara > 1 && hasil.hasil[0]?.tingkat !== "kode" ? (
        <div className="text-xs text-slate-500">{hasil.jumlahSetara} barang cocok – ketik ukuran/finishing</div>
      ) : null}
      {hasil.jumlahCocok > hasil.hasil.length ? <div className="text-xs text-slate-500">{hasil.hasil.length} dari {hasil.jumlahCocok}</div> : null}
      {teksCari.trim() && hasil.hasil.length === 0 ? <div className="p-3 text-slate-600">Tidak ada barang yang cocok</div> : null}
      <ul role="listbox" aria-label="Hasil cari" className="max-h-72 min-h-0 flex-1 overflow-auto rounded border border-slate-200 lg:max-h-none">
        {hasil.perkiraan && !tutup ? <li className="bg-slate-50 px-2 py-1 text-xs text-slate-500">Mungkin maksud:</li> : null}
        {(tutup ? [] : hasil.hasil).map((h, i) => {
          const satuan = katalog.satuan(h.item.id);
          const s0 = satuan[0];
          const t = typeof tingkat === "function" ? tingkat(h.item.tokoId) : tingkat;
          const harga = s0 ? hargaUntuk(s0, t) : null;
          const stok = s0 ? Number(s0.stokDasar) : 0;
          const min = s0?.stokMinimum ? Number(s0.stokMinimum) : null;
          const warnaStok = stok <= 0 ? "text-red-600" : min !== null && stok <= min ? "text-amber-600" : "text-slate-600";
          const terpilih = i === sorotan && !(hasil.perkiraan && !dipindah);
          const sorotNama = h.sorot.filter((x) => x.bidang === "nama");
          return [
            adaDekat && i === pertamaMirip ? <li key="mirip" className="bg-slate-50 px-2 py-1 text-xs text-slate-500">Mungkin maksud:</li> : null,
            <li
              key={h.item.id}
              role="option"
              aria-selected={terpilih}
              className={`flex cursor-pointer items-start gap-2 border-b border-slate-100 px-2 py-1 ${terpilih ? "bg-blue-100" : "hover:bg-slate-50"}`}
              onClick={() => tambah(h)}
              onMouseMove={() => { if (i !== sorotan) sorotKe(i, true); }}
            >
              <button type="button" tabIndex={-1} aria-label={h.favorit ? "Hapus favorit" : "Jadikan favorit"} className="text-lg text-amber-500"
                onClick={(e) => { e.stopPropagation(); bintang(h.item.id); }}>{h.favorit ? "★" : "☆"}</button>
              <div className="min-w-0 flex-1">
                <div className="truncate"><Sorot teks={h.item.nama} rentang={sorotNama} />
                  {tokoBadge ? <span className={`ml-2 rounded px-1 text-xs ${h.item.tokoId === tokoDicari[0] ? "bg-blue-100" : "bg-green-100"}`}>{tokoBadge[h.item.tokoId]}</span> : null}
                  {itemLama?.has(h.item.id) ? <span className="ml-1 rounded bg-amber-100 px-1 text-xs text-amber-900" data-testid="badge-stok-lama">Stok lama</span> : null}
                </div>
                <div className="text-xs text-slate-500">
                  {h.item.kode}
                  {h.bidangLain.includes("namaLain") && h.item.namaLain.length ? <> · {h.item.namaLain.join(", ")}</> : null}
                  {h.bidangLain.includes("teksTambahan") && h.item.kategori ? <span className="ml-1 rounded bg-slate-100 px-1">{h.item.kategori}</span> : null}
                </div>
                {satuan.length > 1 ? (
                  <div className="mt-0.5 flex flex-wrap gap-1">
                    {satuan.slice(1).map((s) => {
                      const hs = hargaUntuk(s, t);
                      return <button key={s.satuanJualId} type="button" tabIndex={-1} className="rounded border border-slate-300 px-1 text-xs hover:bg-blue-50"
                        onClick={(e) => { e.stopPropagation(); tambah(h, s); }}>{s.satuan} {hs.harga !== null ? angka(hs.harga) : "-"}</button>;
                    })}
                  </div>
                ) : null}
              </div>
              <div className="text-right text-sm">
                <div>{s0?.satuan} <span className="font-semibold">{harga?.harga !== null && harga ? angka(harga.harga) : "-"}</span>{harga?.standar ? <span className="ml-1 text-xs text-slate-500">std</span> : null}</div>
                <div className={`text-xs ${warnaStok}`}>Stok {qtyTampil(s0?.stokDasar)} {h.item.satuanDasar}</div>
              </div>
            </li>,
          ];
        })}
      </ul>
    </section>
  );
});
