// Kasir: the project and the commission recipient of a sale ([rev 3.52], decisions 383-385). Two compact rows under the customer, and the
// dialogs behind them: "Pilih proyek" (with "Proyek baru" in place) and "Pilih penerima". The commission itself is computed by
// data/keranjang.ts (hitungKomisi) and only shown here; it is never printed.
import { useEffect, useRef, useState } from "react";
import type { Jawaban } from "@pos/kontrak";
import { PELANGGAN_UMUM_ID, type PelangganToko, type ProyekToko } from "../data/jenis.ts";
import type { HasilKomisi, PenerimaKomisi, ProyekKeranjang } from "../data/keranjang.ts";
import { rupiah } from "../data/waktu.ts";
import { useApp } from "../konteks.tsx";
import { PesanTolak, Tombol } from "./umum.tsx";
import { jebakTab, useBelakangInert } from "./useJebakFokus.ts";

/** A customer who may be a tukang or a commission recipient: registered (never Umum) and not an internal one. */
const bolehPenerima = (p: PelangganToko): boolean => p.pelangganId !== PELANGGAN_UMUM_ID && p.jenis !== "internal";

/** The customer search of the till (DaftarPelanggan) without Umum; customers marked `terimaKomisi` come first when `komisiDulu`. */
function useCariPelanggan(toko: string, cari: string, aktif: boolean, komisiDulu: boolean): PelangganToko[] {
  const { adapter } = useApp();
  const [daftar, setDaftar] = useState<PelangganToko[]>([]);
  useEffect(() => {
    if (!aktif) return;
    let batal = false;
    const t = setTimeout(() => {
      adapter.daftarPelanggan(toko, cari, 20, 0).then((d) => {
        if (batal) return;
        const sah = d.filter(bolehPenerima);
        setDaftar(komisiDulu ? [...sah.filter((p) => p.terimaKomisi), ...sah.filter((p) => !p.terimaKomisi)] : sah);
      }).catch(() => undefined);
    }, 150);
    return () => { batal = true; clearTimeout(t); };
  }, [adapter, toko, cari, aktif, komisiDulu]);
  return daftar;
}

/** The sentence under the pickers: the computed commission per store and the sum, or why there is none. Never printed. */
export function teksKomisi(nama: string, hasil: readonly HasilKomisi[], namaToko: (t: string) => string): string[] {
  if (!hasil.length) return [];
  // [rev 3.53] (decision 398) a tier that could not be read is not "Standar": no amount is shown, the database computes it when saved
  if (hasil.some((x) => x.takDikenal)) return ["Harga tukang belum terbaca. Komisi dihitung saat disimpan."];
  const jumlah = hasil.reduce((a, x) => a + (x.jumlah >= 1 ? x.jumlah : 0), 0);
  if (jumlah < 1) return ["Tidak ada selisih harga, jadi tidak ada komisi."];
  const baris = [`Komisi ${nama}: ${rupiah(jumlah)} (tidak dicetak)`];
  if (hasil.length > 1) baris.push(`Per toko: ${hasil.map((x) => `${namaToko(x.tokoId)} ${rupiah(x.jumlah >= 1 ? x.jumlah : 0)}`).join(" · ")}`);
  return baris;
}

/** The two rows: "Proyek" and "Komisi untuk", and the computed commission. */
export function BarisProyekKomisi({ proyek, penerima, hasil, namaToko, buka, tanpaKomisi }: {
  proyek: ProyekKeranjang | null;
  penerima: PenerimaKomisi | null;
  hasil: readonly HasilKomisi[];
  namaToko: (t: string) => string;
  buka: (d: "proyek" | "penerima") => void;
  tanpaKomisi: () => void;
}) {
  const baris = penerima ? teksKomisi(penerima.nama, hasil, namaToko) : [];
  return (
    <div className="flex flex-col gap-1 text-sm" data-testid="proyek-komisi">
      <div className="flex flex-wrap items-center gap-2">
        <span>Proyek:</span>
        {proyek ? (
          <>
            <span className="font-semibold" data-testid="proyek">{proyek.nama} · {proyek.tukangNama}</span>
            <Tombol varian="kedua" className="px-2 py-1" onClick={() => buka("proyek")}>Ganti proyek</Tombol>
          </>
        ) : <Tombol varian="kedua" className="px-2 py-1" onClick={() => buka("proyek")}>Pilih proyek</Tombol>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span>Komisi untuk:</span>
        {penerima ? (
          <>
            <span className="font-semibold" data-testid="komisi-untuk">{penerima.nama}</span>
            {!proyek ? <Tombol varian="kedua" className="px-2 py-1" onClick={() => buka("penerima")}>Ganti penerima</Tombol> : null}
            <Tombol varian="kedua" className="px-2 py-1" onClick={tanpaKomisi}>Tanpa komisi</Tombol>
          </>
        ) : <Tombol varian="kedua" className="px-2 py-1" onClick={() => buka("penerima")}>Pilih penerima</Tombol>}
      </div>
      {baris.map((t, i) => <div key={i} className="text-xs font-semibold text-slate-700" data-testid={i === 0 ? "komisi-hitung" : "komisi-toko"}>{t}</div>)}
    </div>
  );
}

/** The frame of the dialogs of this file: the page behind is inert, Tab stays inside, Escape closes. */
export function Bingkai({ judul, tutup, children }: { judul: string; tutup: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useBelakangInert(ref);
  return (
    <div ref={ref} role="dialog" aria-modal="true" aria-label={judul} tabIndex={-1} className="outline-none dialog-latar fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") { e.preventDefault(); e.nativeEvent.stopPropagation(); tutup(); return; }
        jebakTab(e);
      }}>
      <div className="dialog-panel max-h-full w-full max-w-md overflow-auto rounded bg-white p-4 shadow-xl">
        <h2 className="mb-2 text-lg font-bold">{judul}</h2>
        {children}
      </div>
    </div>
  );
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
  const [daftar, setDaftar] = useState<ProyekToko[]>([]);
  const [galatBaca, setGalatBaca] = useState(false);
  useEffect(() => {
    if (mode !== "daftar") return;
    let batal = false;
    const t = setTimeout(() => {
      adapter.daftarProyek(toko, cari, 20, 0).then((d) => { if (!batal) { setDaftar(d); setGalatBaca(false); } }).catch(() => { if (!batal) setGalatBaca(true); });
    }, 150);
    return () => { batal = true; clearTimeout(t); };
  }, [adapter, toko, cari, mode]);
  if (mode === "baru") {
    return <FormProyek toko={toko} pelangganCart={pelangganCart} kembali={() => setMode("daftar")} tutup={tutup} simpan={simpan} berhasil={(p) => pilih(keKeranjang(p))} />;
  }
  return (
    <Bingkai judul="Pilih proyek" tutup={tutup}>
      <input aria-label="Cari proyek atau tukang" placeholder="Cari proyek atau tukang" autoFocus autoComplete="off" className="w-full rounded border border-slate-300 px-2 py-1"
        value={cari} onChange={(e) => setCari(e.target.value)} />
      {galatBaca ? <p role="status" className="mt-1 text-sm text-amber-800">Daftar proyek tidak bisa dimuat.</p> : null}
      <ul className="mt-2 max-h-60 overflow-auto" aria-label="Daftar proyek">
        {daftar.map((p) => (
          <li key={p.proyekId}>
            <button type="button" className={`w-full px-2 py-1 text-left hover:bg-blue-50 ${proyek?.id === p.proyekId ? "bg-blue-50" : ""}`} onClick={() => pilih(keKeranjang(p))}>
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
 */
export function FormProyek({ toko, pelangganCart, ubah, kembali, tutup, simpan, berhasil }: {
  toko: string;
  pelangganCart: PelangganToko | null;
  /** the project being changed; absent = a new project */
  ubah?: ProyekToko;
  kembali: () => void;
  tutup: () => void;
  simpan: (kunci: string, muatan: Record<string, unknown>) => Promise<Jawaban | null>;
  berhasil: (p: ProyekToko) => void;
}) {
  const { adapter } = useApp();
  const awalTukang = pelangganCart && bolehPenerima(pelangganCart) ? pelangganCart : null;
  const [nama, setNama] = useState(ubah?.nama ?? "");
  const [tukang, setTukang] = useState<PelangganToko | null>(awalTukang);
  const [cariTukang, setCariTukang] = useState("");
  const [pemilik, setPemilik] = useState(ubah?.pemilikRumah ?? "");
  const [alamat, setAlamat] = useState(ubah?.alamat ?? "");
  const [catatan, setCatatan] = useState(ubah?.catatan ?? "");
  const [sibuk, setSibuk] = useState(false);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  // one key for the form until its ok answer: pressing Simpan twice is a replay, not a second project
  const kunci = useRef(crypto.randomUUID());
  const hasilCari = useCariPelanggan(toko, cariTukang, !ubah && tukang === null, false);
  const kirim = async () => {
    if (sibuk) return;
    setTolak(null);
    setInfo(null);
    if (!nama.trim()) return setInfo("Isi nama proyek");
    if (!ubah && !tukang) return setInfo("Pilih tukangnya");
    // a new project sends only what was typed; a change sends all three (null clears one that was emptied)
    const proyek: Record<string, unknown> = ubah ? { id: ubah.proyekId, nama: nama.trim(), pemilik_rumah: pemilik.trim() || null, alamat: alamat.trim() || null, catatan: catatan.trim() || null }
      : { nama: nama.trim(), tukang_id: tukang!.pelangganId };
    if (!ubah && pemilik.trim()) proyek.pemilik_rumah = pemilik.trim();
    if (!ubah && alamat.trim()) proyek.alamat = alamat.trim();
    if (!ubah && catatan.trim()) proyek.catatan = catatan.trim();
    setSibuk(true);
    const j = await simpan(kunci.current, { versi: 1, proyek });
    if (!j) { setSibuk(false); return setInfo("Tidak ada koneksi; coba lagi"); }
    if (!j.ok) { setSibuk(false); return setTolak(j); }
    const id = (j.data as { proyek?: { id?: string } } | null)?.proyek?.id ?? ubah?.proyekId;
    const dibaca = id ? await adapter.proyekById(toko, id).catch(() => null) : null;
    setSibuk(false);
    if (dibaca) return berhasil(dibaca);
    setInfo("Proyek tersimpan, tetapi belum terbaca. Cari lagi di daftar.");
    kembali();
  };
  return (
    <Bingkai judul={ubah ? "Ubah proyek" : "Proyek baru"} tutup={tutup}>
      <div className="flex flex-col gap-2 text-sm">
        <label className="flex flex-col">Nama proyek
          <input aria-label="Nama proyek" autoFocus autoComplete="off" maxLength={80} className="rounded border border-slate-300 px-2 py-1" value={nama} onChange={(e) => setNama(e.target.value)} />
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
              <Tombol varian="kedua" className="px-2 py-1" onClick={() => { setTukang(null); setCariTukang(""); }}>Ganti tukang</Tombol>
            </div>
          ) : (
            <>
              <input aria-label="Tukang" placeholder="Cari pelanggan terdaftar" autoComplete="off" className="rounded border border-slate-300 px-2 py-1" value={cariTukang} onChange={(e) => setCariTukang(e.target.value)} />
              <ul className="max-h-40 overflow-auto" aria-label="Daftar tukang">
                {hasilCari.map((p) => (
                  <li key={p.pelangganId}>
                    <button type="button" className="w-full px-2 py-1 text-left hover:bg-blue-50" onClick={() => setTukang(p)}>
                      {p.nama} <span className="text-xs text-slate-500">{p.kode}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <label className="flex flex-col">Pemilik rumah
          <input aria-label="Pemilik rumah" autoComplete="off" maxLength={80} className="rounded border border-slate-300 px-2 py-1" value={pemilik} onChange={(e) => setPemilik(e.target.value)} />
        </label>
        <label className="flex flex-col">Alamat
          <input aria-label="Alamat" autoComplete="off" maxLength={200} className="rounded border border-slate-300 px-2 py-1" value={alamat} onChange={(e) => setAlamat(e.target.value)} />
        </label>
        <label className="flex flex-col">Catatan
          <input aria-label="Catatan" autoComplete="off" maxLength={200} className="rounded border border-slate-300 px-2 py-1" value={catatan} onChange={(e) => setCatatan(e.target.value)} />
        </label>
      </div>
      {info ? <p role="status" className="mt-2 text-sm text-amber-800">{info}</p> : null}
      <PesanTolak jawaban={tolak} />
      <div className="mt-3 flex gap-2">
        <Tombol disabled={sibuk} onClick={() => void kirim()}>Simpan</Tombol>
        <Tombol varian="kedua" onClick={kembali}>Batal</Tombol>
      </div>
    </Bingkai>
  );
}

/**
 * "Pilih penerima": the customer search (never Umum; customers marked `terimaKomisi` first). With a project chosen the only choice is
 * that project's tukang (read by id, so his terms of the store come with him).
 */
export function DialogPenerima({ toko, proyek, tutup, pilih }: {
  toko: string;
  proyek: ProyekKeranjang | null;
  tutup: () => void;
  pilih: (p: PelangganToko) => void;
}) {
  const { adapter } = useApp();
  const [cari, setCari] = useState("");
  const daftar = useCariPelanggan(toko, cari, proyek === null, true);
  const [tukang, setTukang] = useState<PelangganToko | null | "gagal">(null);
  useEffect(() => {
    if (!proyek) return;
    let batal = false;
    adapter.pelangganById(toko, proyek.tukangId).then((p) => { if (!batal) setTukang(p ?? "gagal"); }).catch(() => { if (!batal) setTukang("gagal"); });
    return () => { batal = true; };
  }, [adapter, toko, proyek]);
  return (
    <Bingkai judul="Pilih penerima" tutup={tutup}>
      {proyek ? (
        <div className="text-sm">
          <p className="mb-1">Proyek {proyek.nama}: komisi hanya untuk tukangnya.</p>
          {tukang === "gagal" ? <p role="status" className="text-amber-800">Tukang tidak bisa dimuat.</p> : tukang ? (
            <button type="button" className="w-full px-2 py-1 text-left hover:bg-blue-50" onClick={() => pilih(tukang)}>{tukang.nama} <span className="text-xs text-slate-500">{tukang.kode}</span></button>
          ) : <p>Memuat…</p>}
        </div>
      ) : (
        <>
          <input aria-label="Cari penerima komisi" placeholder="Cari pelanggan terdaftar" autoFocus autoComplete="off" className="w-full rounded border border-slate-300 px-2 py-1" value={cari} onChange={(e) => setCari(e.target.value)} />
          <ul className="mt-2 max-h-60 overflow-auto" aria-label="Daftar penerima">
            {daftar.map((p) => (
              <li key={p.pelangganId}>
                <button type="button" className="w-full px-2 py-1 text-left hover:bg-blue-50" onClick={() => pilih(p)}>
                  {p.nama} <span className="text-xs text-slate-500">{p.kode}{p.terimaKomisi ? " · komisi" : ""}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="mt-3"><Tombol varian="kedua" onClick={tutup}>Tutup</Tombol></div>
    </Bingkai>
  );
}
