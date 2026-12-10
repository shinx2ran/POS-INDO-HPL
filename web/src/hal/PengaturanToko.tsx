// [rev 3.23] (decision 293) Pengaturan toko: the owner edits the store's own settings. One "Simpan" for the page: it opens a confirmation that lists each
// changed setting as "label: old → new", then sends simpan_toko with ONLY the changed keys (a key left out keeps the stored value). The identity
// numbers that cannot change here (kode, awalan nota, tanggal mulai jual) are shown, not edited. The pure part (the fields, their limits, the diff and the
// payload) is data/pengaturan.ts. A refusal keeps what was typed; no connection keeps it too. Each press of "Ya, simpan" has its own request key.
import type { Jawaban } from "@pos/kontrak";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { PengaturanTokoBaris } from "../data/jenis.ts";
import { kunciBaru } from "../data/kirim.ts";
import { analisisToko, BAGIAN_TOKO, BIDANG_TOKO, type BidangToko, type FormToko, formToko, PILIHAN_STOK_MINUS, terapkanUbah } from "../data/pengaturan.ts";
import { bacaLimit } from "../data/pelanggan-form.ts";
import { tanggalTampil } from "../data/waktu.ts";
import { Konfirmasi } from "../komponen/Konfirmasi.tsx";
import { useBaca, useKirim } from "../komponen/kirim.ts";
import { Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { KotakUang } from "../komponen/KotakUang.tsx";
import { useApp } from "../konteks.tsx";

const kotak = "rounded border border-slate-300 px-2 py-1";

export function PengaturanToko() {
  const { tokoAktif } = useApp();
  const toko = tokoAktif?.toko ?? null;
  if (!toko) return null;
  if (tokoAktif?.peran !== "pemilik") return <PesanInfo warna="kuning">Hanya pemilik yang boleh mengubah pengaturan toko.</PesanInfo>;
  // a fresh form for each store (the two stores never mix)
  return <FormPengaturanToko key={toko.id} tokoId={toko.id} namaToko={toko.nama} />;
}

function FormPengaturanToko({ tokoId, namaToko }: { tokoId: string; namaToko: string }) {
  const { adapter, muatUlangSaya } = useApp();
  const baca = useBaca();
  const kirim = useKirim();
  const [awal, setAwal] = useState<PengaturanTokoBaris | null>(null);
  const [f, setF] = useState<FormToko | null>(null);
  const [gagalMuat, setGagalMuat] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const [konfirmasi, setKonfirmasi] = useState(false);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [info, setInfo] = useState<{ teks: string; warna: "hijau" | "kuning" } | null>(null);

  const muat = useCallback(async (): Promise<PengaturanTokoBaris | null> => {
    const h = await baca(() => adapter.pengaturanToko(tokoId));
    if (!h.ok) {
      setGagalMuat(h.pesan);
      return null;
    }
    setGagalMuat(h.nilai ? null : "Data toko tidak ditemukan");
    return h.nilai;
  }, [adapter, baca, tokoId]);

  useEffect(() => {
    let batal = false;
    void muat().then((t) => {
      if (batal || !t) return;
      setAwal(t);
      setF(formToko(t));
    });
    return () => { batal = true; };
  }, [muat]);

  const analisis = useMemo(() => (awal && f ? analisisToko(awal, f) : null), [awal, f]);

  if (!awal || !f || !analisis) {
    return (
      <div className="flex max-w-3xl flex-col gap-3">
        <Judul>Pengaturan toko</Judul>
        {gagalMuat ? <PesanInfo warna="kuning">{gagalMuat}</PesanInfo> : <p className="text-slate-500">Memuat…</p>}
        {gagalMuat ? <div><Tombol onClick={() => { setGagalMuat(null); void muat().then((t) => { if (t) { setAwal(t); setF(formToko(t)); } }); }}>Coba lagi</Tombol></div> : null}
      </div>
    );
  }

  const set = (b: BidangToko, v: string | boolean) => { setF({ ...f, [b.field]: v }); setInfo(null); };

  const simpan = async () => {
    const muatan = analisis.muatan;
    if (!muatan) return;
    setKonfirmasi(false);
    setTolak(null);
    setInfo(null);
    setSibuk(true);
    try {
      // a new key for each press: this is a new request
      const h = await kirim("simpan_toko", tokoId, kunciBaru(), muatan);
      if (h.jenis === "jawaban" && h.jawaban.ok) {
        await muatUlangSaya();
        const baru = await muat();
        // the saved row; when it cannot be read again, what was sent is now the stored state
        const t = baru ?? terapkanUbah(awal, analisis.ubah);
        setAwal(t);
        setF(formToko(t));
        setInfo({ teks: "Pengaturan toko tersimpan.", warna: "hijau" });
      } else if (h.jenis === "jawaban") setTolak(h.jawaban);
      else setInfo({ teks: "Tidak ada koneksi", warna: "kuning" });
    } finally {
      setSibuk(false);
    }
  };

  const bidang = (b: BidangToko) => {
    const id = `toko-${b.field}`;
    const galat = analisis.galat[b.field];
    const v = f[b.field]!;
    const bantu = <span id={`${id}-bantu`} className="text-xs text-slate-500">{b.bantu}</span>;
    const salah = galat ? <span id={`${id}-galat`} className="text-xs text-red-700" data-testid={`galat-${b.field}`}>{galat}</span> : null;
    const desc = [`${id}-bantu`, galat ? `${id}-galat` : null].filter(Boolean).join(" ");
    if (b.jenis === "saklar") {
      return (
        <div key={b.field} className="flex flex-col gap-1 text-sm">
          <label htmlFor={id} className="flex items-center gap-2 font-semibold">
            <input id={id} type="checkbox" checked={v === true} onChange={(e) => set(b, e.target.checked)} aria-describedby={desc} />
            {b.label}
          </label>
          {bantu}
        </div>
      );
    }
    return (
      <div key={b.field} className="flex flex-col gap-1 text-sm">
        <label htmlFor={id} className="font-semibold">{b.label}</label>
        {b.jenis === "pilihan" ? (
          <select id={id} className={kotak} value={v as string} onChange={(e) => set(b, e.target.value)} aria-describedby={desc}>
            {PILIHAN_STOK_MINUS.map((p) => <option key={p.kunci} value={p.kunci}>{p.nama}</option>)}
          </select>
        ) : (
          <div className="flex items-center gap-2">
            {b.jenis === "uang" ? (
              <KotakUang id={id} terima={(t) => bacaLimit(t) !== "salah"} className={`${kotak} ${galat ? "border-red-500" : ""} text-right`} aria-invalid={galat ? true : undefined} aria-describedby={desc}
                value={v as string} onTeks={(t) => set(b, t)} />
            ) : (
              <input id={id} className={`${kotak} ${galat ? "border-red-500" : ""} ${b.jenis === "bulat" ? "text-right" : "flex-1"}`}
                inputMode={b.jenis === "bulat" ? "numeric" : undefined} aria-invalid={galat ? true : undefined} aria-describedby={desc}
                value={v as string} onChange={(e) => set(b, e.target.value)} />
            )}
            {b.satuan ? <span className="text-slate-600">{b.satuan}</span> : null}
          </div>
        )}
        {bantu}
        {salah}
      </div>
    );
  };

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Judul>Pengaturan toko</Judul>
      <p className="text-sm text-slate-600">Toko: <span className="font-semibold">{namaToko}</span>. Perubahan hanya berlaku untuk toko ini.</p>
      {info ? <PesanInfo warna={info.warna}>{info.teks}</PesanInfo> : null}
      <PesanTolak jawaban={tolak} />
      <fieldset disabled={sibuk} className="flex flex-col gap-4">
        {BAGIAN_TOKO.map((bg) => (
          <section key={bg.kunci} aria-label={bg.judul} className="flex flex-col gap-3 rounded bg-white p-4">
            <h2 className="text-lg font-bold">{bg.judul}</h2>
            {bg.kunci === "identitas" ? (
              <div data-testid="toko-tetap" className="flex flex-col gap-1">
                <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
                  <div><dt className="text-slate-500">Kode toko</dt><dd className="font-mono">{awal.kode}</dd></div>
                  <div><dt className="text-slate-500">Awalan nomor nota</dt><dd className="font-mono">{awal.awalanNota}</dd></div>
                  <div><dt className="text-slate-500">Tanggal mulai jual</dt><dd>{tanggalTampil(awal.mulaiJual)}</dd></div>
                </dl>
                <p className="text-xs text-slate-500">Ketiganya tidak bisa diubah di sini.</p>
              </div>
            ) : null}
            {BIDANG_TOKO.filter((b) => b.bagian === bg.kunci).map(bidang)}
          </section>
        ))}
        <div>
          <Tombol onClick={() => setKonfirmasi(true)} disabled={sibuk || analisis.muatan === null}>{sibuk ? "Menyimpan…" : "Simpan"}</Tombol>
        </div>
      </fieldset>
      {konfirmasi ? (
        <Konfirmasi judul="Simpan pengaturan toko?" ya="Ya, simpan" onYa={() => void simpan()} onBatal={() => setKonfirmasi(false)}>
          <p>Perubahan untuk {namaToko}:</p>
          <ul className="list-disc pl-5" data-testid="daftar-ubah">
            {analisis.ubah.map((u) => <li key={u.bidang.field}>{u.bidang.label}: {u.lama} → {u.baru}</li>)}
          </ul>
        </Konfirmasi>
      ) : null}
    </div>
  );
}
