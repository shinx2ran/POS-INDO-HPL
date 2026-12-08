// Riwayat perubahan (owner only, display only, 8.2 LogAudit): the audit log of the store in the top bar (and of the
// data no store owns): when, who, what was changed, and the values before and after. Nothing here writes.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { BarisAudit } from "../data/jenis.ts";
import { JENIS_AUDIT, labelAksi, labelTabel, penandaRekaman, ringkasPerubahan, rincianLengkap, tabelUntuk, waktuDetik } from "../data/log-audit.ts";
import { tanggalWib } from "../data/waktu.ts";
import { useBaca } from "../komponen/kirim.ts";
import { Judul, PesanInfo, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

/** WIB date -> the instant it starts (00:00 +07:00), the same range logic as DaftarGalat. */
const awalHari = (t: string) => new Date(`${t}T00:00:00+07:00`).toISOString();
const besok = (t: string) => new Date(new Date(`${t}T00:00:00+07:00`).getTime() + 86_400_000).toISOString();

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
  const [baris, setBaris] = useState<BarisAudit[] | null>(null);
  const [adaLagi, setAdaLagi] = useState(false);
  const [pesan, setPesan] = useState<string | null>(null);
  const [nama, setNama] = useState<Record<string, string>>({});
  const [terbuka, setTerbuka] = useState<ReadonlySet<string>>(new Set());

  const muat = useCallback(async () => {
    if (!toko) return;
    setPesan(null);
    const h = await baca(() => adapter.logAudit(toko, awalHari(dari), besok(sampai), tabelUntuk(jenis), HALAMAN_AUDIT, 0));
    if (h.ok) { setBaris(h.nilai); setAdaLagi(h.nilai.length >= HALAMAN_AUDIT); setTerbuka(new Set()); }
    else { setBaris(null); setAdaLagi(false); setPesan(h.pesan); }
  }, [adapter, baca, toko, dari, sampai, jenis]);
  useEffect(() => { void muat(); }, [muat]);

  const muatLagi = async () => {
    if (!toko || !baris) return;
    const h = await baca(() => adapter.logAudit(toko, awalHari(dari), besok(sampai), tabelUntuk(jenis), HALAMAN_AUDIT, baris.length));
    if (!h.ok) { setPesan(h.pesan); return; }
    setPesan(null);
    // a row that shifted into the next page because a new one arrived must not show twice
    const ada = new Set(baris.map((r) => r.id));
    setBaris([...baris, ...h.nilai.filter((r) => !ada.has(r.id))]);
    setAdaLagi(h.nilai.length >= HALAMAN_AUDIT);
  };

  // User names: the approvers read (owner and kasir_senior of the store) and the signed-in user; other uids show as they are.
  useEffect(() => {
    if (!toko) return;
    let batal = false;
    void (async () => {
      const peta: Record<string, string> = {};
      try { for (const p of await adapter.penyetuju(toko)) if (p.nama) peta[p.uid] = p.nama; } catch { /* names are a nicety: the uid is shown instead */ }
      if (saya?.nama) peta[saya.uid] = saya.nama;
      if (!batal) setNama(peta);
    })();
    return () => { batal = true; };
  }, [adapter, toko, saya]);

  // a count link acts under the uid "tautan:<id>": shown as what it is
  const namaDari = (uid: string | null) => (uid ? nama[uid] ?? (uid.startsWith("tautan:") ? "Tautan hitung" : uid) : "-");
  const uidAda = useMemo(() => [...new Set((baris ?? []).map((r) => r.uid).filter((x): x is string => !!x))], [baris]);
  const tampil = useMemo(() => (baris ?? []).filter((r) => !pengguna || r.uid === pengguna), [baris, pengguna]);

  if (!toko) return null;
  const alih = (id: string) => setTerbuka((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <div>
      <Judul kanan={<Tombol varian="kedua" onClick={muat}>Muat ulang</Tombol>}>Riwayat perubahan</Judul>
      <div className="mb-2 flex flex-wrap items-end gap-2 text-sm">
        <label className="flex flex-col">Dari<input type="date" aria-label="Dari" className="rounded border px-1" value={dari} onChange={(e) => setDari(e.target.value)} /></label>
        <label className="flex flex-col">Sampai<input type="date" aria-label="Sampai" className="rounded border px-1" value={sampai} onChange={(e) => setSampai(e.target.value)} /></label>
        <label className="flex flex-col">Jenis
          <select aria-label="Jenis" className="rounded border px-1 py-0.5" value={jenis} onChange={(e) => setJenis(e.target.value)}>
            <option value="">Semua</option>
            {JENIS_AUDIT.map((j) => <option key={j.kode} value={j.kode}>{j.label}</option>)}
          </select>
        </label>
        <label className="flex flex-col">Pengguna
          <select aria-label="Pengguna" className="rounded border px-1 py-0.5" value={pengguna} onChange={(e) => setPengguna(e.target.value)}>
            <option value="">Semua</option>
            {uidAda.map((u) => <option key={u} value={u}>{namaDari(u)}</option>)}
          </select>
        </label>
      </div>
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
                <td>{labelTabel(r.tabel)}{tanda ? ` ${tanda}` : ""}{r.tokoId === null ? <span className="text-slate-500"> (semua toko)</span> : null}</td>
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
      {baris && !tampil.length ? <p className="p-4 text-center text-slate-400">Tidak ada perubahan pada rentang ini</p> : null}
      {adaLagi ? <div className="p-2 text-center"><Tombol varian="kedua" onClick={() => void muatLagi()}>Muat lagi</Tombol></div> : null}
    </div>
  );
}
