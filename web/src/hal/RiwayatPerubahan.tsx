// Riwayat perubahan (owner only, display only, 8.2 LogAudit): the audit log of the store in the top bar (and of the
// data no store owns): when, who, what was changed, and the values before and after. Nothing here writes.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BarisAudit } from "../data/jenis.ts";
import { JENIS_AUDIT, labelAksi, labelTabel, penandaRekaman, rentangWib, ringkasPerubahan, rincianLengkap, tabelUntuk, waktuDetik } from "../data/log-audit.ts";
import { saring } from "../data/saring.ts";
import { tanggalWib } from "../data/waktu.ts";
import { useBaca } from "../komponen/kirim.ts";
import { SaringDaftar, TidakCocok } from "../komponen/SaringDaftar.tsx";
import { Judul, PesanInfo, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

export const HALAMAN_AUDIT = 200;

function Perubahan({ b }: { b: BarisAudit }) {
  const p = ringkasPerubahan(b.tabel, b.sebelum, b.sesudah);
  if (p.jenis === "kosong") return <span className="text-slate-400">-</span>;
  return (
    <div>
      {p.jenis === "buat" ? <div className="font-semibold">Dibuat</div> : null}
      {p.jenis === "ubah" && !p.baris.length ? <span className="text-slate-400">Tidak ada kolom yang berubah</span> : null}
      {p.teks !== null ? <div className="break-all">{p.teks}</div> : null}
      {p.baris.map((r) => (
        <div key={r.kolom}>{r.lama === null ? `${r.label}: ${r.baru}` : <>{r.label}: {r.lama} → <b>{r.baru}</b></>}</div>
      ))}
    </div>
  );
}

export function RiwayatPerubahan() {
  const { adapter, tokoAktif, saya } = useApp();
  const baca = useBaca();
  const toko = tokoAktif?.toko.id ?? null;
  const hari = tanggalWib(new Date());
  const [dari, setDari] = useState(hari);
  const [sampai, setSampai] = useState(hari);
  const [jenis, setJenis] = useState("");
  const [pengguna, setPengguna] = useState("");
  const [cari, setCari] = useState("");
  const [baris, setBaris] = useState<BarisAudit[] | null>(null);
  const [adaLagi, setAdaLagi] = useState(false);
  const [pesan, setPesan] = useState<string | null>(null);
  const [nama, setNama] = useState<Record<string, string>>({});
  const [terbuka, setTerbuka] = useState<ReadonlySet<string>>(new Set());

  // Every read of the list (the first page or "Muat lagi") takes a number; only the answer of the newest request counts, so a
  // slower, older answer (another filter) can neither replace the rows nor be appended to them.
  const minta = useRef(0);
  const [memuatLagi, setMemuatLagi] = useState(false);

  const muat = useCallback(async () => {
    const n = ++minta.current;
    if (!toko) return;
    setMemuatLagi(false);
    setAdaLagi(false);     // the next page of the rows on screen is not the next page of this request
    const r = rentangWib(dari, sampai);
    if (!r.ok) { setBaris(null); setTerbuka(new Set()); setPesan(r.pesan); return; }   // no read: a throwing read would mark the app offline
    setPesan(null);
    const h = await baca(() => adapter.logAudit(toko, r.dari, r.sampai, tabelUntuk(jenis), HALAMAN_AUDIT, 0));
    if (n !== minta.current) return;
    if (h.ok) { setBaris(h.nilai); setAdaLagi(h.nilai.length >= HALAMAN_AUDIT); setTerbuka(new Set()); }
    else { setBaris(null); setAdaLagi(false); setPesan(h.pesan); }
  }, [adapter, baca, toko, dari, sampai, jenis]);
  useEffect(() => { void muat(); }, [muat]);

  const muatLagi = async () => {
    const r = rentangWib(dari, sampai);
    if (!toko || !baris || !r.ok || memuatLagi) return;
    const n = minta.current;     // a new first-page read (any filter change or "Muat ulang") makes this one stale
    setMemuatLagi(true);
    const h = await baca(() => adapter.logAudit(toko, r.dari, r.sampai, tabelUntuk(jenis), HALAMAN_AUDIT, baris.length));
    if (n !== minta.current) return;
    setMemuatLagi(false);
    if (!h.ok) { setPesan(h.pesan); return; }
    setPesan(null);
    // appended to the list as it is now; a row that shifted into the next page because a new one arrived must not show twice
    setBaris((lama) => {
      const ada = new Set((lama ?? []).map((x) => x.id));
      return [...(lama ?? []), ...h.nilai.filter((x) => !ada.has(x.id))];
    });
    setAdaLagi(h.nilai.length >= HALAMAN_AUDIT);
  };

  // User names: the store's members (owner-only read NamaAnggota) and the signed-in user; any other uid shows as it is.
  useEffect(() => {
    if (!toko) return;
    let batal = false;
    void (async () => {
      const peta: Record<string, string> = {};
      try { for (const p of await adapter.namaAnggota(toko)) if (p.nama) peta[p.uid] = p.nama; } catch { /* names are a nicety: the uid is shown instead */ }
      if (saya?.nama) peta[saya.uid] = saya.nama;
      if (!batal) setNama(peta);
    })();
    return () => { batal = true; };
  }, [adapter, toko, saya]);

  // a count link acts under the uid "tautan:<id>": shown as what it is
  const namaDari = (uid: string | null) => (uid ? nama[uid] ?? (uid.startsWith("tautan:") ? "Tautan hitung" : uid) : "-");
  // the chosen user stays in the list even when the rows now loaded have none of his, so the choice stays visible
  const uidAda = useMemo(() => [...new Set([...(baris ?? []).map((r) => r.uid), pengguna].filter((x): x is string => !!x))], [baris, pengguna]);
  const tampilPengguna = useMemo(() => (baris ?? []).filter((r) => !pengguna || r.uid === pengguna), [baris, pengguna]);
  // the search looks at what the row shows: time, user, action, data and the changed values
  const tampil = useMemo(() => saring(tampilPengguna, cari, (r) => {
    const p = ringkasPerubahan(r.tabel, r.sebelum, r.sesudah);
    const tanda = penandaRekaman(r.sebelum, r.sesudah);
    return [waktuDetik(r.waktu), namaDari(r.uid), labelAksi(r.aksi), `${labelTabel(r.tabel)}${tanda ? ` ${tanda}` : ""}`, p.teks,
      ...p.baris.flatMap((x) => [x.label, x.lama, x.baru])];
  }), [tampilPengguna, cari, nama]);   // eslint-disable-line react-hooks/exhaustive-deps -- namaDari follows `nama`

  if (!toko) return null;
  const alih = (id: string) => setTerbuka((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <div>
      <Judul kanan={<Tombol varian="kedua" onClick={muat}>Muat ulang</Tombol>}>Riwayat perubahan</Judul>
      <SaringDaftar nilai={cari} ubah={setCari} placeholder="Cari pengguna, aksi, data, nilai"
        tanggal={{ dari, sampai, ubahDari: setDari, ubahSampai: setSampai }}
        aktifLain={pengguna !== ""} hasil={{ tampil: tampil.length, total: baris?.length ?? 0 }}
        catatan={adaLagi && cari.trim() ? `Mencari di ${baris?.length ?? 0} baris yang sudah dimuat` : null}
        ekstra={<>
          <label className="flex flex-col">Jenis
            <select aria-label="Jenis" className="rounded border border-slate-300 px-2 py-1" value={jenis} onChange={(e) => setJenis(e.target.value)}>
              <option value="">Semua</option>
              {JENIS_AUDIT.map((j) => <option key={j.kode} value={j.kode}>{j.label}</option>)}
            </select>
          </label>
          <label className="flex flex-col">Pengguna (dari baris yang dimuat)
            <select aria-label="Pengguna (dari baris yang dimuat)" className="rounded border border-slate-300 px-2 py-1" value={pengguna} onChange={(e) => setPengguna(e.target.value)}>
              <option value="">Semua</option>
              {uidAda.map((u) => <option key={u} value={u}>{namaDari(u)}</option>)}
            </select>
          </label>
        </>} />
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      <table className="w-full bg-white text-sm" aria-label="Riwayat perubahan">
        <thead><tr className="border-b text-left text-xs text-slate-500"><th>Waktu</th><th>Pengguna</th><th>Aksi</th><th>Data</th><th>Perubahan</th></tr></thead>
        <tbody>
          {tampil.map((r) => {
            const tanda = penandaRekaman(r.sebelum, r.sesudah);
            const buka = terbuka.has(r.id);
            return (
              <tr key={r.id} className="border-b align-top">
                <td className="whitespace-nowrap">{waktuDetik(r.waktu)}</td>
                <td>{namaDari(r.uid)}</td>
                <td>{labelAksi(r.aksi)}</td>
                <td>{labelTabel(r.tabel)}{tanda ? ` ${tanda}` : ""}{r.tokoLihat === null ? <span className="text-slate-500"> (semua toko)</span> : null}</td>
                <td>
                  <Perubahan b={r} />
                  <button type="button" className="mt-1 text-xs text-blue-700 underline" aria-expanded={buka} onClick={() => alih(r.id)}>Rincian</button>
                  {buka ? (
                    <table className="mt-1 w-full text-xs" aria-label="Rincian perubahan">
                      <thead><tr className="text-left text-slate-500"><th>Kolom</th><th>Sebelum</th><th>Sesudah</th></tr></thead>
                      <tbody>
                        {rincianLengkap(r.sebelum, r.sesudah).map((x) => (
                          <tr key={x.kolom} className="border-t"><td className="font-mono">{x.kolom}</td><td className="break-all">{x.sebelum}</td><td className="break-all">{x.sesudah}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {baris && tampilPengguna.length > 0 && !tampil.length ? <TidakCocok onHapus={() => setCari("")} /> : null}
      {baris && !tampilPengguna.length ? (
        <p className="p-4 text-center text-slate-400">{pengguna && adaLagi ? "Belum ada pada baris yang dimuat. Tekan Muat lagi." : "Tidak ada perubahan pada rentang ini"}</p>
      ) : null}
      {adaLagi ? <div className="p-2 text-center"><Tombol varian="kedua" disabled={memuatLagi} onClick={() => void muatLagi()}>Muat lagi</Tombol></div> : null}
    </div>
  );
}
