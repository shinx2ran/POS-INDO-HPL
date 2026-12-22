// Surat jalan (delivery note) print view: one surat jalan per nota (a two-store cart: two, each under its own
// store), one copy each unless "Rangkap dua" is ticked (two copies each, decision 288). Display-only: nothing is written; the address and note typed here are not saved.
// The size ("Thermal" 80 mm like the nota, or "A5") and the copies tick are remembered on this device (localStorage).
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { alamatKirimAwal, suratJalanLembar, suratJalanUntukCetak, type NotaLengkapKontrak, type UkuranSuratJalan } from "../data/cetak.ts";
import { panelMenunggu } from "../komponen/BayarKomisi.tsx";
import { fontMerekSiap } from "../komponen/Kertas.tsx";
import { KertasSuratJalan } from "../komponen/KertasSuratJalan.tsx";
import { PesanInfo, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

export const KUNCI_UKURAN_SURAT_JALAN = "pos:surat-jalan:ukuran";
const bacaUkuran = (): UkuranSuratJalan => {
  try { return typeof localStorage !== "undefined" && localStorage.getItem(KUNCI_UKURAN_SURAT_JALAN) === "a5" ? "a5" : "thermal"; } catch { return "thermal"; }
};

/** "1" or "2" copies; unreadable or missing means 1. */
export const KUNCI_RANGKAP_SURAT_JALAN = "pos:sj:rangkap";
const bacaRangkap = (): boolean => {
  try { return typeof localStorage !== "undefined" && localStorage.getItem(KUNCI_RANGKAP_SURAT_JALAN) === "2"; } catch { return false; }
};

export function SuratJalan() {
  const { adapter, cetakan, perangkat } = useApp();
  const navigate = useNavigate();
  const [ukuran, setUkuran] = useState<UkuranSuratJalan>(bacaUkuran);
  const [rangkap, setRangkap] = useState<boolean>(bacaRangkap);
  // typed on this page only, by nota index; undefined = the starting value
  const [alamat, setAlamat] = useState<Record<number, string>>({});
  const [catatan, setCatatan] = useState<Record<number, string>>({});

  // [rev 3.54] (PLAN.md R2) a project's address is the starting delivery address when the buyer has none (or is Umum), by nota id; still a text to change
  const [alamatProyek, setAlamatProyek] = useState<Record<string, string>>({});
  useEffect(() => {
    if (cetakan?.jenis !== "nota") return;
    let batal = false;
    for (const n of [cetakan.nota, ...(cetakan.lain ? [cetakan.lain.nota] : [])]) {
      if (!n.proyek_id || alamatKirimAwal(n as unknown as NotaLengkapKontrak)) continue;
      void adapter.proyekById(n.toko_id, n.proyek_id).then((p) => { const isi = p?.alamat; if (!batal && isi) setAlamatProyek((x) => ({ ...x, [n.id]: isi })); }).catch(() => undefined);
    }
    return () => { batal = true; };
  }, [adapter, cetakan]);

  // [owner, 9 Dec] a surat jalan, like a nota, is printed from the till's PC only, never from a phone
  if (perangkat !== "PC kasir") {
    return <PesanInfo>Surat jalan hanya dicetak dari PC kasir. <Tombol varian="kedua" onClick={() => navigate("/riwayat")}>Kembali</Tombol></PesanInfo>;
  }
  if (!cetakan || cetakan.jenis !== "nota") {
    return <PesanInfo>Tidak ada nota untuk surat jalan. <Tombol varian="kedua" onClick={() => navigate("/riwayat")}>Kembali</Tombol></PesanInfo>;
  }
  const notas = [cetakan.nota, ...(cetakan.lain ? [cetakan.lain.nota] : [])] as unknown as NotaLengkapKontrak[];
  const pilih = (u: UkuranSuratJalan) => {
    setUkuran(u);
    try { localStorage.setItem(KUNCI_UKURAN_SURAT_JALAN, u); } catch { /* a device without storage keeps the choice for this page only */ }
  };
  const pilihRangkap = (b: boolean) => {
    setRangkap(b);
    try { localStorage.setItem(KUNCI_RANGKAP_SURAT_JALAN, b ? "2" : "1"); } catch { /* a device without storage keeps the choice for this page only */ }
  };
  const alamatAwal = (n: NotaLengkapKontrak): string => alamatKirimAwal(n) || (alamatProyek[n.id] ?? "");
  const merek = notas.map((n) => n.toko.merek ?? null);
  const cetak = () => void Promise.all(merek.map((m) => fontMerekSiap(m))).then(() => window.print());
  const lembar = notas.flatMap((n, i) => {
    const opsi = { alamatKirim: alamat[i] ?? alamatAwal(n), catatan: catatan[i] ?? "" };
    return rangkap ? suratJalanLembar(n, opsi) : [suratJalanUntukCetak(n, opsi, 1)];
  });
  return (
    <div className="flex flex-col items-center gap-3">
      {/* A5 prints on an A5 portrait page; thermal keeps the nota's page rule from app.css */}
      {ukuran === "a5" ? <style data-testid="gaya-a5">{"@page { size: A5 portrait; margin: 6mm; } @media print { html, body { width: auto !important; } }"}</style> : null}
      <div className="jangan-cetak flex w-full max-w-2xl flex-col gap-2 rounded border bg-white p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">Surat jalan</span>
          {notas.map((n, i) => <span key={i} className="text-sm" data-testid={`nomor-surat-jalan-${i + 1}`}>{notas.length > 1 ? `${n.toko.nama_nota}: ` : ""}{n.nomor}</span>)}
          <Tombol onClick={cetak}>Cetak</Tombol>
          <Tombol varian="kedua" autoFocus onClick={() => navigate(cetakan.baruDibayar && panelMenunggu(cetakan.komisi) ? "/cetak" : cetakan.kembaliKe)}>Kembali</Tombol>
        </div>
        <label className="text-sm">Ukuran
          <select aria-label="Ukuran" className="ml-2 rounded border border-slate-300 px-1" value={ukuran} onChange={(e) => pilih(e.target.value === "a5" ? "a5" : "thermal")}>
            <option value="thermal">Thermal</option><option value="a5">A5</option>
          </select>
        </label>
        <label className="text-sm">
          <input type="checkbox" className="mr-2" checked={rangkap} onChange={(e) => pilihRangkap(e.target.checked)} />Rangkap dua
        </label>
        {notas.map((n, i) => (
          <div key={i} className="flex flex-col gap-1 border-t pt-2">
            {notas.length > 1 ? <div className="text-sm font-semibold">{n.toko.nama_nota}: {n.nomor}</div> : null}
            <label className="text-sm">Alamat kirim
              <textarea aria-label={notas.length > 1 ? `Alamat kirim ${i + 1}` : "Alamat kirim"} rows={2} maxLength={300} className="w-full rounded border border-slate-300 px-2 py-1"
                value={alamat[i] ?? alamatAwal(n)} onChange={(e) => setAlamat({ ...alamat, [i]: e.target.value })} />
            </label>
            <label className="text-sm">Catatan
              <input aria-label={notas.length > 1 ? `Catatan ${i + 1}` : "Catatan"} maxLength={200} className="w-full rounded border border-slate-300 px-2 py-1"
                value={catatan[i] ?? ""} onChange={(e) => setCatatan({ ...catatan, [i]: e.target.value })} />
            </label>
          </div>
        ))}
      </div>
      <div className="bg-white shadow print:shadow-none">
        {lembar.map((c, i) => <KertasSuratJalan key={i} c={c} ukuran={ukuran} tunggal={!rangkap} />)}
      </div>
    </div>
  );
}
