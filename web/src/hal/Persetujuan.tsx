// Persetujuan (7.4): the requests waiting in the store in the top bar. An approver decides from the phone
// (cara 'ponsel', signed in as themselves) or a request is decided at the counter with a PIN.
import { useCallback, useEffect, useState } from "react";
import type { Jawaban } from "@pos/kontrak";
import type { Persetujuan as P } from "../data/jenis.ts";
import { kunciBaru } from "../data/kirim.ts";
import { labelTempat } from "../data/label-laporan.ts";
import { saring } from "../data/saring.ts";
import { rupiah, tanggalTampil, waktuTampil } from "../data/waktu.ts";
import { useBaca } from "../komponen/kirim.ts";
import { FormPin, JUDUL_JENIS } from "../komponen/Persetujuan.tsx";
import { SaringDaftar, TidakCocok } from "../komponen/SaringDaftar.tsx";
import { Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

const PERAN_PENYETUJU = new Set(["kasir_senior", "pemilik"]);

/** [rev 3.8] What a purchase request is for, from its rincian (the senior's payload or the replacement). */
function RincianPembelian({ p }: { p: P }) {
  const r = (p.rincian ?? {}) as Record<string, unknown>;
  const pg = (r.pengganti ?? null) as Record<string, unknown> | null;
  // [rev 3.13] a paper nota: the approver sees the number and the date written on the paper (decision 228 binds both)
  if (p.jenisAksi === "nota_kertas" && typeof r.nomor_kertas === "string") {
    return <div className="text-xs text-slate-600">Nomor nota kertas {r.nomor_kertas} · tanggal {tanggalTampil(String(r.tanggal_kertas ?? ""))}</div>;
  }
  const nomor = (r.nomor_nota ?? r.nomor_tagihan ?? pg?.nomor_nota ?? null) as string | null;
  const baris = (r.baris ?? pg?.baris ?? null) as unknown[] | null;
  const alokasi = (r.alokasi ?? null) as unknown[] | null;
  if (!nomor && !baris && !alokasi) return null;
  return (
    <div className="text-xs text-slate-600">
      {nomor ? <>Nomor {nomor}</> : null}{baris ? <> · {baris.length} baris</> : null}{alokasi ? <> · {alokasi.length} tagihan</> : null}
      {r.tempat ? <> · dari {labelTempat(String(r.tempat)).toLowerCase()}</> : null}
    </div>
  );
}

/** The document number a request names in its rincian (the same fields RincianPembelian shows). */
function nomorRincian(p: P): string | null {
  const r = (p.rincian ?? {}) as Record<string, unknown>;
  const pg = (r.pengganti ?? null) as Record<string, unknown> | null;
  const n = r.nomor_kertas ?? r.nomor_nota ?? r.nomor_tagihan ?? r.nomor ?? pg?.nomor_nota ?? null;
  return typeof n === "string" ? n : null;
}

export function HalPersetujuan() {
  const { adapter, tokoAktif, saya, tandaiKoneksi } = useApp();
  const baca = useBaca();
  const toko = tokoAktif?.toko.id ?? null;
  const [daftar, setDaftar] = useState<P[] | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [pin, setPin] = useState<string | null>(null);
  const [catatan, setCatatan] = useState("");
  const [cari, setCari] = useState("");

  const pemilik = tokoAktif?.peran === "pemilik";
  const muat = useCallback(async () => {
    if (!toko) return;
    // [rev 3.8] the owner also sees the kinds only the owner decides (PersetujuanMenungguPemilik)
    const h = await baca(async () => {
      const [a, b] = await Promise.all([adapter.persetujuanMenunggu(toko), pemilik ? adapter.persetujuanMenungguPemilik(toko) : Promise.resolve([])]);
      return [...b, ...a].sort((x, y) => y.dibuatPada.localeCompare(x.dibuatPada));
    });
    if (h.ok) setDaftar(h.nilai);
    else setPesan(h.pesan);
  }, [adapter, baca, toko, pemilik]);
  useEffect(() => {
    void muat();
    const t = setInterval(() => { if (document.visibilityState === "visible") void muat(); }, 10_000);
    return () => clearInterval(t);
  }, [muat]);

  const putuskan = async (p: P, keputusan: "disetujui" | "ditolak") => {
    if (!toko) return;
    setTolak(null);
    try {
      const j = await adapter.putuskanPersetujuan({ toko, kunci: kunciBaru(), permintaan_id: p.id, keputusan, cara: "ponsel", catatan: catatan.trim() || null });
      tandaiKoneksi(false);
      if (j.ok) {
        setPesan(keputusan === "disetujui" ? "Disetujui" : "Ditolak");
        setCatatan("");
      } else setTolak(j);
      void muat();
    } catch {
      tandaiKoneksi(true);
      setPesan("Tidak ada koneksi");
    }
  };

  if (!toko) return null;
  const bolehPutus = PERAN_PENYETUJU.has(tokoAktif?.peran ?? "");
  const tampil = saring(daftar ?? [], cari, (p) => [JUDUL_JENIS[p.jenisAksi] ?? p.jenisAksi, p.notaNomor, nomorRincian(p), p.nilaiBanding, p.alasan, p.dimintaOlehNama, waktuTampil(p.dibuatPada)]);
  return (
    <div className="max-w-5xl">
      <Judul kanan={<Tombol varian="kedua" onClick={muat}>Muat ulang</Tombol>}>Persetujuan</Judul>
      {pesan ? <PesanInfo>{pesan}</PesanInfo> : null}
      <PesanTolak jawaban={tolak} />
      {daftar?.length ? <SaringDaftar nilai={cari} ubah={setCari} placeholder="Cari jenis, nomor, jumlah, alasan, peminta" hasil={{ tampil: tampil.length, total: daftar.length }} /> : null}
      {daftar?.length === 0 ? <p className="text-slate-400">Tidak ada permintaan</p> : null}
      {!!daftar?.length && !tampil.length ? <TidakCocok onHapus={() => setCari("")} /> : null}
      <ul className="flex flex-col gap-2" aria-label="Permintaan persetujuan">
        {tampil.map((p) => (
          <li key={p.id} className="rounded bg-white p-3">
            <div className="flex justify-between">
              <b>{JUDUL_JENIS[p.jenisAksi] ?? p.jenisAksi}{p.notaNomor ? ` · ${p.notaNomor}` : ""}</b>
              <span>{p.nilaiBanding !== null ? rupiah(p.nilaiBanding) : ""}</span>
            </div>
            <div className="text-sm">{p.alasan}</div>
            <RincianPembelian p={p} />
            <div className="text-xs text-slate-500">dari {p.dimintaOlehNama ?? "?"} · {waktuTampil(p.dibuatPada)} · berlaku s.d. {waktuTampil(p.kedaluwarsaPada)}</div>
            {bolehPutus && p.dimintaOleh !== saya?.uid ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input aria-label="Catatan" placeholder="Catatan" className="rounded border px-2 py-1 text-sm" value={catatan} onChange={(e) => setCatatan(e.target.value)} />
                <Tombol onClick={() => putuskan(p, "disetujui")}>Setujui</Tombol>
                <Tombol varian="bahaya" onClick={() => putuskan(p, "ditolak")}>Tolak</Tombol>
              </div>
            ) : (
              <div className="mt-2">
                {pin === p.id ? <FormPin toko={toko} permintaanId={p.id} jenisAksi={p.jenisAksi} onSelesai={() => { setPin(null); void muat(); }} />
                  : <Tombol varian="kedua" onClick={() => setPin(p.id)}>Putuskan dengan PIN</Tombol>}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
