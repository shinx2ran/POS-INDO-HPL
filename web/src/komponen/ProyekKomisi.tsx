// Kasir: the project and the tukang (the commission recipient) of a sale ([rev 3.52], decisions 383-385). [rev 3.54] (decision 410, PLAN.md
// R2a, R2b) The house owner often stands at the counter: with nothing chosen there are two small buttons on the customer line, with something
// chosen one line of names; the word "komisi" and every amount appear only after "Lihat". The dialogs behind them: "Pilih proyek" (with "Proyek
// baru" in place) and "Pilih tukang", both with "Tukang baru". The commission itself is computed by data/keranjang.ts (hitungKomisi) and only
// shown here; it is never printed.
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { Jawaban } from "@pos/kontrak";
import { PELANGGAN_UMUM_ID, type PelangganToko, type ProyekToko } from "../data/jenis.ts";
import type { HasilKomisi, PenerimaKomisi, ProyekKeranjang } from "../data/keranjang.ts";
import { kunciBaru } from "../data/kirim.ts";
import { rupiah } from "../data/waktu.ts";
import { useApp } from "../konteks.tsx";
import { Bingkai } from "./Bingkai.tsx";
import { FormTukangBaru, type TukangDipilih } from "./TukangBaru.tsx";
import { PesanTolak, Tombol } from "./umum.tsx";
import { useTerpasang } from "./useTerpasang.ts";

export { Bingkai } from "./Bingkai.tsx";

/** A customer who may be a tukang or a commission recipient: registered (never Umum) and not an internal one. */
const bolehPenerima = (p: PelangganToko): boolean => p.pelangganId !== PELANGGAN_UMUM_ID && p.jenis !== "internal";

/** What a search found, with the text it was found for (the list on screen may still be that of an older text). */
interface HasilCari<T> { untuk: string | null; baris: T[] | null | "gagal" }

/** The search over everyone who may receive a commission (CariPenerimaKomisi: the regular tukang first). null = not read yet, "gagal" = the read failed. */
function useCariTukang(toko: string, cari: string, aktif: boolean): HasilCari<PelangganToko> {
  const { adapter } = useApp();
  const [daftar, setDaftar] = useState<HasilCari<PelangganToko>>({ untuk: null, baris: null });
  useEffect(() => {
    if (!aktif) return;
    let batal = false;
    const t = setTimeout(() => {
      adapter.cariPenerimaKomisi(toko, cari, 20, 0).then((d) => { if (!batal) setDaftar({ untuk: cari, baris: d }); })
        .catch(() => { if (!batal) setDaftar({ untuk: cari, baris: "gagal" }); });
    }, 150);
    return () => { batal = true; clearTimeout(t); };
  }, [adapter, toko, cari, aktif]);
  return daftar;
}

/**
 * The keys of a search box over its list (finding 10): the arrows move the mark, Enter takes the marked row, without a mark the first one. Only
 * from a list that belongs to the text in the box now, and nothing while neither a text is typed nor a row marked (an Enter too many, a scanner).
 * `ditandai`: the row Enter would take, -1 = none.
 */
function useTombolDaftar<T>(cari: string, hasil: HasilCari<T>, pilih: (x: T) => void): { ditandai: number; tekan: (e: KeyboardEvent<HTMLInputElement>) => void } {
  const [tanda, setTanda] = useState<{ untuk: HasilCari<T>; i: number } | null>(null);
  const baris = Array.isArray(hasil.baris) && hasil.untuk === cari ? hasil.baris : [];
  const ditandai = !baris.length ? -1 : tanda?.untuk === hasil ? tanda.i : cari.trim() ? 0 : -1;
  const tekan = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Enter")) return;
    e.preventDefault();
    if (e.key === "Enter") { const x = baris[ditandai]; if (x !== undefined) pilih(x); return; }
    if (baris.length) setTanda({ untuk: hasil, i: Math.min(baris.length - 1, Math.max(0, ditandai + (e.key === "ArrowDown" ? 1 : -1))) });
  };
  return { ditandai, tekan };
}
/** The marked row is brought into view in its list. */
const keTampak = (el: HTMLElement | null) => { el?.scrollIntoView?.({ block: "nearest" }); };
const kelasBaris = (ditandai: boolean) => `w-full px-2 py-1 text-left hover:bg-blue-50 ${ditandai ? "bg-blue-100" : ""}`;

/** The found tukang as buttons, or why there are none. */
function DaftarTukang({ daftar, ditandai, tinggi, label, pilih }: { daftar: PelangganToko[] | null | "gagal"; ditandai: number; tinggi: string; label: string; pilih: (p: PelangganToko) => void }) {
  if (daftar === "gagal") return <p role="status" className="mt-1 text-sm text-amber-800">Daftar tukang tidak bisa dimuat.</p>;
  if (daftar && !daftar.length) return <p role="status" className="mt-1 text-sm text-slate-600">Tidak ditemukan</p>;
  return (
    <ul className={`mt-2 ${tinggi} overflow-auto`} aria-label={label}>
      {(daftar ?? []).map((p, i) => (
        <li key={p.pelangganId}>
          <button type="button" ref={i === ditandai ? keTampak : undefined} aria-current={i === ditandai ? "true" : undefined} className={kelasBaris(i === ditandai)} onClick={() => pilih(p)}>
            {p.nama} <span className="text-xs text-slate-500">{p.kode}{p.terimaKomisi ? " · tukang tetap" : ""}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The sentence under the pickers: the computed commission per store and the sum, or why there is none. Never printed. */
export function teksKomisi(nama: string, hasil: readonly HasilKomisi[], namaToko: (t: string) => string): string[] {
  if (!hasil.length) return [];
  // [rev 3.53] (decision 398) a tier that could not be read is not "Standar": no amount is shown, the database computes it when saved
  if (hasil.some((x) => x.takDikenal)) return ["Harga tukang belum terbaca. Komisi dihitung saat disimpan."];
  const jumlah = hasil.reduce((a, x) => a + (x.jumlah >= 1 ? x.jumlah : 0), 0);
  if (jumlah < 1) return ["Harga jual tidak lebih tinggi dari harga tukang, jadi tidak ada komisi."];
  const baris = [`Komisi ${nama}: ${rupiah(jumlah)} (tidak dicetak)`];
  if (hasil.length > 1) baris.push(`Per toko: ${hasil.map((x) => `${namaToko(x.tokoId)} ${rupiah(x.jumlah >= 1 ? x.jumlah : 0)}`).join(" · ")}`);
  return baris;
}

/** How the amount came about: the price difference, and the PPN taken out of it when there is any. null while no amount is shown. */
export function teksAsalKomisi(hasil: readonly HasilKomisi[]): string | null {
  // a figure the database answered may rest on other prices than this screen's difference: then nothing is explained
  if (!hasil.length || hasil.some((x) => x.takDikenal || (x.tetap && x.jumlah !== x.hitung))) return null;
  const ada = hasil.filter((x) => x.jumlah >= 1);
  const selisih = ada.reduce((a, x) => a + x.selisih, 0);
  const ppn = selisih - ada.reduce((a, x) => a + x.jumlah, 0);
  if (selisih < 1) return null;
  return `Selisih harga ${rupiah(selisih)}${ppn > 0 ? `, dikurangi PPN ${rupiah(ppn)}` : ""}`;
}

type Buka = (d: "proyek" | "penerima") => void;

/** Tombol's own px-3 py-2 come later in the stylesheet than px-2 py-1, so a really small button needs the important mark. */
const KECIL = "shrink-0 px-2! py-1!";

/** The buttons on the customer line for what is not chosen yet. */
export function TombolProyekTukang({ proyek, penerima, buka, mati = false }: {
  proyek: ProyekKeranjang | null; penerima: PenerimaKomisi | null; buka: Buka;
  /** those of a held cart or an old nota are not on the cart yet: nothing else can be chosen beside them (finding 53) */
  mati?: boolean;
}) {
  return (
    <>
      {proyek ? null : <Tombol varian="kedua" className={KECIL} disabled={mati} onClick={() => buka("proyek")}>Proyek</Tombol>}
      {penerima ? null : <Tombol varian="kedua" className={KECIL} disabled={mati} onClick={() => buka("penerima")}>Tukang</Tombol>}
    </>
  );
}

/** The one line of what is chosen ("Proyek: … · Tukang: …"), the mark of a missing NIK/NPWP, and behind "Lihat" the computed commission. */
export function BarisProyekKomisi({ proyek, penerima, hasil, menghitung, namaToko, buka, tanpaTukang, lihat, ubahLihat, tanpaIdentitas, isiIdentitas }: {
  proyek: ProyekKeranjang | null;
  penerima: PenerimaKomisi | null;
  hasil: readonly HasilKomisi[];
  /** his price tier or the store's tax facts are still being read: the amount is not known yet, so none is shown (finding 57) */
  menghitung: boolean;
  namaToko: (t: string) => string;
  buka: Buka;
  tanpaTukang: () => void;
  /** whether the amount is shown now */
  lihat: boolean;
  ubahLihat: (ya: boolean) => void;
  /** the tukang has no NIK or NPWP and a store of the cart withholds PPh 21: his commission cannot be paid yet */
  tanpaIdentitas: boolean;
  isiIdentitas: () => void;
}) {
  if (!proyek && !penerima) return null;
  const baris = !penerima || !lihat || !hasil.length ? [] : menghitung ? [`Komisi ${penerima.nama}: menghitung…`] : teksKomisi(penerima.nama, hasil, namaToko);
  const asal = penerima && lihat && !menghitung ? teksAsalKomisi(hasil) : null;
  return (
    <div className="flex flex-col gap-1 text-sm" data-testid="proyek-komisi">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 lg:flex-nowrap">
        {proyek ? (
          <>
            <span className="min-w-0 truncate" title={proyek.nama}>Proyek: <span className="font-semibold" data-testid="proyek">{proyek.nama}</span></span>
            <Tombol varian="kedua" className={KECIL} aria-label="Ganti proyek" onClick={() => buka("proyek")}>Ganti</Tombol>
          </>
        ) : null}
        {proyek && penerima ? <span aria-hidden="true">·</span> : null}
        {penerima ? (
          <>
            <span className="min-w-0 truncate" title={penerima.nama}>Tukang: <span className="font-semibold" data-testid="komisi-untuk">{penerima.nama}</span></span>
            {!proyek ? <Tombol varian="kedua" className={KECIL} aria-label="Ganti tukang" onClick={() => buka("penerima")}>Ganti</Tombol> : null}
            <Tombol varian="kedua" className={KECIL} aria-label="Tanpa tukang" title="Tanpa tukang" onClick={tanpaTukang}>✕</Tombol>
            <Tombol varian="kedua" className={KECIL} aria-expanded={lihat} onClick={() => ubahLihat(!lihat)}>{lihat ? "Sembunyikan" : "Lihat"}</Tombol>
          </>
        ) : null}
      </div>
      {tanpaIdentitas ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-amber-900" data-testid="tukang-tanpa-identitas">
          <span>{lihat ? "NIK/NPWP belum ada: komisi belum bisa dibayar" : "NIK/NPWP belum ada"}</span>
          <Tombol varian="kedua" className={`${KECIL} text-xs`} onClick={isiIdentitas}>Isi NIK/NPWP</Tombol>
        </div>
      ) : null}
      {baris.map((t, i) => <div key={i} className="text-xs font-semibold text-slate-700" data-testid={i === 0 ? "komisi-hitung" : "komisi-toko"}>{t}</div>)}
      {asal ? <div className="text-xs text-slate-600" data-testid="komisi-asal">{asal}</div> : null}
      {lihat && penerima && !hasil.length ? <div className="text-xs text-slate-600">Belum ada barang di keranjang.</div> : null}
    </div>
  );
}

/**
 * [rev 3.54] (decision 410) The till's words for a refusal about the commission while no amount is shown: that something about the tukang is not
 * right, without the word "komisi", its code or a figure. null = the refusal may be shown as it is (its own text names no commission).
 */
export function pesanTanpaKomisi(kode: string): string | null {
  if (kode === "KOMISI_BERUBAH") return "Data tukang pada nota ini berubah. Periksa lagi, lalu tekan Proses lagi.";
  if (kode === "KOMISI_PENERIMA_TIDAK_VALID") return "Tukang ini tidak bisa dipakai untuk nota ini. Pilih tukang lagi bila perlu.";
  if (kode === "KOMISI_TIDAK_VALID") return "Diskon nota terlalu besar bila ada tukang. Kurangi diskonnya atau tekan Tanpa tukang (✕), lalu Proses lagi.";
  if (kode.startsWith("KOMISI_")) return "Data tukang pada nota ini tidak bisa dipakai. Pilih tukang lagi.";
  return null;
}

const keKeranjang = (p: ProyekToko): ProyekKeranjang => ({ id: p.proyekId, nama: p.nama, tukangId: p.tukangId, tukangNama: p.tukangNama });

/**
 * "Pilih proyek": the search over the active projects, "Tanpa proyek" when one is chosen, and "Proyek baru" in place (a form that calls
 * simpan_proyek and, on success, chooses the new project).
 */
export function DialogProyek({ toko, proyek, pelangganCart, tutup, pilih, simpan }: {
  toko: string;
  proyek: ProyekKeranjang | null;
  pelangganCart: PelangganToko | null;
  tutup: () => void;
  /** null = no project */
  pilih: (p: ProyekKeranjang | null) => void;
  /** sends simpan_proyek with the payload (the key is kept by the form until its ok answer); null = no answer (no connection) */
  simpan: (kunci: string, muatan: Record<string, unknown>) => Promise<Jawaban | null>;
}) {
  const { adapter } = useApp();
  const [mode, setMode] = useState<"daftar" | "baru">("daftar");
  const [cari, setCari] = useState("");
  const [hasil, setHasil] = useState<HasilCari<ProyekToko>>({ untuk: null, baris: null });
  useEffect(() => {
    if (mode !== "daftar") return;
    let batal = false;
    const t = setTimeout(() => {
      adapter.daftarProyek(toko, cari, 20, 0, { tukangAktif: true }).then((d) => { if (!batal) setHasil({ untuk: cari, baris: d }); }).catch(() => { if (!batal) setHasil({ untuk: cari, baris: "gagal" }); });
    }, 150);
    return () => { batal = true; clearTimeout(t); };
  }, [adapter, toko, cari, mode]);
  const { ditandai, tekan } = useTombolDaftar(cari, hasil, (p) => pilih(keKeranjang(p)));
  const galatBaca = hasil.baris === "gagal";
  const daftar = hasil.baris === "gagal" ? null : hasil.baris;
  if (mode === "baru") {
    return <FormProyek toko={toko} pelangganCart={pelangganCart} kembali={() => setMode("daftar")} simpan={simpan} berhasil={pilih} />;
  }
  return (
    <Bingkai judul="Pilih proyek" tutup={tutup}>
      <input aria-label="Cari proyek atau tukang" placeholder="Cari proyek atau tukang" autoFocus autoComplete="off" className="w-full rounded border border-slate-300 px-2 py-1"
        value={cari} onChange={(e) => setCari(e.target.value)} onKeyDown={tekan} />
      {galatBaca ? <p role="status" className="mt-1 text-sm text-amber-800">Daftar proyek tidak bisa dimuat.</p> : null}
      {!galatBaca && daftar && !daftar.length ? <p role="status" className="mt-1 text-sm text-slate-600">Tidak ditemukan</p> : null}
      <ul className="mt-2 max-h-60 overflow-auto" aria-label="Daftar proyek">
        {(daftar ?? []).map((p, i) => (
          <li key={p.proyekId}>
            <button type="button" ref={i === ditandai ? keTampak : undefined} aria-current={i === ditandai ? "true" : undefined}
              className={`${kelasBaris(i === ditandai)} ${proyek?.id === p.proyekId ? "bg-blue-50" : ""}`} onClick={() => pilih(keKeranjang(p))}>
              <span className="font-semibold">{p.nama}</span> <span className="text-sm">{p.tukangNama}</span>
              {p.pemilikRumah ? <span className="text-xs text-slate-500"> · {p.pemilikRumah}</span> : null}
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        <Tombol onClick={() => setMode("baru")}>Proyek baru</Tombol>
        {proyek ? <Tombol varian="kedua" onClick={() => pilih(null)}>Tanpa proyek</Tombol> : null}
        <Tombol varian="kedua" onClick={tutup}>Tutup</Tombol>
      </div>
    </Bingkai>
  );
}

/**
 * "Proyek baru": name, tukang (a registered customer, pre-filled with the cart's), house owner, address, note. With `ubah` it is the same
 * form for a change ("Ubah proyek"): the fields start from that project, the tukang is shown but cannot be changed (the database refuses it).
 * [rev 3.54] (PLAN.md R2g) A request whose outcome is unknown locks the form: only that same request goes again, until a definite answer. An
 * answer that lands after the form was closed calls neither `berhasil` nor `kembali`: the project simply is in the list then.
 */
export function FormProyek({ toko, pelangganCart, ubah, kembali, simpan, berhasil }: {
  toko: string;
  pelangganCart: PelangganToko | null;
  /** the project being changed; absent = a new project */
  ubah?: ProyekToko;
  /** "Batal" and Escape */
  kembali: () => void;
  /** null = the outcome is unknown */
  simpan: (kunci: string, muatan: Record<string, unknown>) => Promise<Jawaban | null>;
  berhasil: (p: ProyekKeranjang) => void;
}) {
  const { adapter } = useApp();
  const awalTukang = pelangganCart && bolehPenerima(pelangganCart) ? pelangganCart : null;
  const [nama, setNama] = useState(ubah?.nama ?? "");
  const [tukang, setTukang] = useState<TukangDipilih | null>(awalTukang);
  const [tukangBaru, setTukangBaru] = useState(false);
  const [cariTukang, setCariTukang] = useState("");
  const [pemilik, setPemilik] = useState(ubah?.pemilikRumah ?? "");
  const [alamat, setAlamat] = useState(ubah?.alamat ?? "");
  const [catatan, setCatatan] = useState(ubah?.catatan ?? "");
  const [sibuk, setSibuk] = useState(false);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const terpasang = useTerpasang();
  /** the request whose outcome is unknown: its key and payload are kept until a definite answer (finding 50) */
  const [beku, setBeku] = useState<{ kunci: string; muatan: Record<string, unknown> } | null>(null);
  const mati = sibuk || beku !== null;
  const hasilCari = useCariTukang(toko, cariTukang, !ubah && tukang === null && !tukangBaru);
  const kotakPemilik = useRef<HTMLInputElement>(null);
  /** the picked row is gone with its list: the focus goes on to the next field, not to the page */
  const [keBerikut, setKeBerikut] = useState(0);
  useEffect(() => { if (keBerikut) kotakPemilik.current?.focus(); }, [keBerikut]);
  const pilihTukang = (p: TukangDipilih) => { setTukang(p); setKeBerikut((n) => n + 1); };
  const { ditandai, tekan } = useTombolDaftar(cariTukang, hasilCari, pilihTukang);
  const kirim = async () => {
    if (sibuk) return;
    setTolak(null);
    setInfo(null);
    const permintaan = beku ?? siapkan();
    if (!permintaan) return;
    setSibuk(true);
    const j = await simpan(permintaan.kunci, permintaan.muatan);
    if (!terpasang.current) return;
    if (!j) { setSibuk(false); return setBeku(permintaan); }
    setBeku(null);
    if (!j.ok) { setSibuk(false); return setTolak(j); }
    const id = (j.data as { proyek?: { id?: string } } | null)?.proyek?.id ?? ubah?.proyekId ?? "";
    const dibaca = await adapter.proyekById(toko, id).catch(() => null);
    if (!terpasang.current) return;
    setSibuk(false);
    // it is saved: when it cannot be read back, what was sent names it well enough
    const p = permintaan.muatan.proyek as { nama: string };
    berhasil(dibaca ? keKeranjang(dibaca) : { id, nama: p.nama, tukangId: ubah?.tukangId ?? tukang!.pelangganId, tukangNama: ubah?.tukangNama ?? tukang!.nama });
  };
  /** The request of what is typed now, under a key of its own; null (said on the form) when something is missing. */
  const siapkan = (): { kunci: string; muatan: Record<string, unknown> } | null => {
    if (!nama.trim()) { setInfo("Isi nama proyek"); return null; }
    if (!ubah && !tukang) { setInfo("Pilih tukangnya"); return null; }
    // a new project sends only what was typed; a change sends all three (null clears one that was emptied)
    const proyek: Record<string, unknown> = ubah ? { id: ubah.proyekId, nama: nama.trim(), pemilik_rumah: pemilik.trim() || null, alamat: alamat.trim() || null, catatan: catatan.trim() || null }
      : { nama: nama.trim(), tukang_id: tukang!.pelangganId };
    if (!ubah && pemilik.trim()) proyek.pemilik_rumah = pemilik.trim();
    if (!ubah && alamat.trim()) proyek.alamat = alamat.trim();
    if (!ubah && catatan.trim()) proyek.catatan = catatan.trim();
    return { kunci: kunciBaru(), muatan: { versi: 1, proyek } };
  };
  // what was typed for the project waits here while the new tukang is registered
  if (tukangBaru) return <FormTukangBaru toko={toko} namaAwal={cariTukang} batal={() => setTukangBaru(false)} berhasil={(p) => { setTukang(p); setTukangBaru(false); }} />;
  return (
    <Bingkai judul={ubah ? "Ubah proyek" : "Proyek baru"} tutup={kembali}>
      <div className="flex flex-col gap-2 text-sm">
        <label className="flex flex-col">Nama proyek
          <input aria-label="Nama proyek" autoFocus autoComplete="off" maxLength={80} disabled={mati} className="rounded border border-slate-300 px-2 py-1" value={nama} onChange={(e) => setNama(e.target.value)} />
        </label>
        <div className="flex flex-col">
          <span>Tukang</span>
          {ubah ? (
            <>
              <span className="font-semibold" data-testid="tukang-proyek">{ubah.tukangNama}</span>
              <span className="text-xs text-slate-600">Tukang sebuah proyek tidak bisa diganti.</span>
            </>
          ) : tukang ? (
            <div className="flex items-center gap-2">
              <span className="font-semibold" data-testid="tukang-proyek">{tukang.nama}</span>
              <Tombol varian="kedua" className="px-2 py-1" disabled={mati} onClick={() => { setTukang(null); setCariTukang(""); }}>Ganti tukang</Tombol>
            </div>
          ) : (
            <>
              <input aria-label="Tukang" placeholder="Cari pelanggan terdaftar" autoComplete="off" className="rounded border border-slate-300 px-2 py-1" value={cariTukang} disabled={mati} onChange={(e) => setCariTukang(e.target.value)} onKeyDown={tekan} />
              <DaftarTukang daftar={hasilCari.baris} ditandai={ditandai} tinggi="max-h-40" label="Daftar tukang" pilih={pilihTukang} />
              <div className="mt-1"><Tombol varian="kedua" className="px-2 py-1" onClick={() => setTukangBaru(true)}>Tukang baru</Tombol></div>
            </>
          )}
        </div>
        <label className="flex flex-col">Pemilik rumah
          <input ref={kotakPemilik} aria-label="Pemilik rumah" autoComplete="off" maxLength={80} disabled={mati} className="rounded border border-slate-300 px-2 py-1" value={pemilik} onChange={(e) => setPemilik(e.target.value)} />
        </label>
        <label className="flex flex-col">Alamat
          <input aria-label="Alamat" autoComplete="off" maxLength={200} disabled={mati} className="rounded border border-slate-300 px-2 py-1" value={alamat} onChange={(e) => setAlamat(e.target.value)} />
        </label>
        <label className="flex flex-col">Catatan
          <input aria-label="Catatan" autoComplete="off" maxLength={200} disabled={mati} className="rounded border border-slate-300 px-2 py-1" value={catatan} onChange={(e) => setCatatan(e.target.value)} />
        </label>
      </div>
      {info ? <p role="status" className="mt-2 text-sm text-amber-800">{info}</p> : null}
      {beku && !sibuk ? <p role="status" className="mt-2 text-sm text-amber-800">Belum pasti apakah proyek ini sudah tersimpan. Tekan Kirim ulang: permintaan yang sama dikirim lagi, jadi tidak tersimpan dua kali.</p> : null}
      <PesanTolak jawaban={tolak} />
      <div className="mt-3 flex gap-2">
        <Tombol disabled={sibuk} onClick={() => void kirim()}>{beku ? "Kirim ulang" : "Simpan"}</Tombol>
        <Tombol varian="kedua" onClick={kembali}>Batal</Tombol>
      </div>
    </Bingkai>
  );
}

/**
 * "Pilih tukang": everyone who may receive the commission (never Umum; the regular tukang first), and "Tukang baru". With a project chosen the
 * only choice is that project's tukang (read by id, so his terms of the store come with him).
 */
export function DialogTukang({ toko, proyek, tutup, pilih }: {
  toko: string;
  proyek: ProyekKeranjang | null;
  tutup: () => void;
  pilih: (p: TukangDipilih) => void;
}) {
  const { adapter } = useApp();
  const [cari, setCari] = useState("");
  const [baru, setBaru] = useState(false);
  // read again when the form of a new tukang is closed: he may be in the list by now
  const hasil = useCariTukang(toko, cari, proyek === null && !baru);
  const { ditandai, tekan } = useTombolDaftar(cari, hasil, pilih);
  const [tukang, setTukang] = useState<PelangganToko | null | "gagal">(null);
  useEffect(() => {
    if (!proyek) return;
    let batal = false;
    adapter.pelangganById(toko, proyek.tukangId).then((p) => { if (!batal) setTukang(p ?? "gagal"); }).catch(() => { if (!batal) setTukang("gagal"); });
    return () => { batal = true; };
  }, [adapter, toko, proyek]);
  if (baru) return <FormTukangBaru toko={toko} namaAwal={cari} batal={() => setBaru(false)} berhasil={pilih} />;
  return (
    <Bingkai judul="Pilih tukang" tutup={tutup}>
      {proyek ? (
        <div className="text-sm">
          <p className="mb-1">Proyek {proyek.nama}: hanya tukang proyek ini.</p>
          {tukang === "gagal" ? <p role="status" className="text-amber-800">Tukang tidak bisa dimuat.</p> : tukang ? (
            <button type="button" autoFocus className={kelasBaris(false)} onClick={() => pilih(tukang)}>{tukang.nama} <span className="text-xs text-slate-500">{tukang.kode}</span></button>
          ) : <p>Memuat…</p>}
        </div>
      ) : (
        <>
          <input aria-label="Cari tukang" placeholder="Cari nama atau kode" autoFocus autoComplete="off" className="w-full rounded border border-slate-300 px-2 py-1" value={cari} onChange={(e) => setCari(e.target.value)} onKeyDown={tekan} />
          <DaftarTukang daftar={hasil.baris} ditandai={ditandai} tinggi="max-h-60" label="Daftar tukang" pilih={pilih} />
        </>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {proyek ? null : <Tombol onClick={() => setBaru(true)}>Tukang baru</Tombol>}
        <Tombol varian="kedua" onClick={tutup}>Tutup</Tombol>
      </div>
    </Bingkai>
  );
}
