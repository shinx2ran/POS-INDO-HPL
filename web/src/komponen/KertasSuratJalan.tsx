// The printed surat jalan sheet, drawn only from kontrak's suratJalanUntukCetak (no prices anywhere).
// "thermal" reuses the nota's 72 mm width rules (class kertas-nota); "a5" is a full page (class kertas-a5).
import type { SuratJalanCetak, UkuranSuratJalan } from "../data/cetak.ts";

/** `tunggal`: the only copy of its nota (no "Lembar 1 dari 2" line, and no cut line above it). */
export function KertasSuratJalan({ c, ukuran, tunggal = false }: { c: SuratJalanCetak; ukuran: UkuranSuratJalan; tunggal?: boolean }) {
  const a5 = ukuran === "a5";
  return (
    <article className={`surat-jalan ${a5 ? "kertas-a5" : "kertas-nota"}`} data-testid="kertas-surat-jalan" data-ukuran={ukuran} {...(tunggal ? { "data-tunggal": "" } : {})}>
      {a5 ? (
        // A5: store block left, document block right, to save height
        <div className="sj-kepala">
          <header className="sj-toko">
            {c.merek ? <div className="merek-cetak" data-testid="merek-cetak">{c.merek}</div> : null}
            {c.kepala.map((k, i) => <div key={i} className={i === 0 ? "font-bold" : ""}>{k}</div>)}
          </header>
          <div className="sj-dok">
            <div className="text-lg font-bold text-right" data-testid="judul-surat-jalan">{c.judul}</div>
            <table className="w-full">
              <tbody>
                {c.info.map((p, i) => <tr key={i}><td className="pr-1 align-top">{p.label}</td><td className="text-right">{p.nilai}</td></tr>)}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <>
          <header className="text-center">
            {c.merek ? <div className="merek-cetak" data-testid="merek-cetak">{c.merek}</div> : null}
            {c.kepala.map((k, i) => <div key={i} className={i === 0 ? "font-bold" : ""}>{k}</div>)}
            <div className="garis" />
            <div className="font-bold" data-testid="judul-surat-jalan">{c.judul}</div>
          </header>
          <table className="w-full">
            <tbody>
              {c.info.map((p, i) => <tr key={i}><td className="pr-1 align-top">{p.label}</td><td className="text-right">{p.nilai}</td></tr>)}
            </tbody>
          </table>
        </>
      )}
      {a5 ? <div className="garis" /> : null}
      <div>Pelanggan: {c.pelanggan}</div>
      <div className={a5 ? "sj-baris" : undefined}>
        <div>Alamat kirim:</div>
        <div className="isian-cetak" data-testid="alamat-kirim-cetak">{c.alamatKirim}</div>
      </div>
      <div className="garis" />
      <table className="w-full" aria-label="Barang">
        <thead><tr className="text-left"><th>Barang</th><th className="sj-sempit text-right">Jumlah</th><th className="sj-sempit pl-1">Satuan</th></tr></thead>
        <tbody>
          {c.baris.map((b, i) => (
            <tr key={i} data-testid="baris-surat-jalan"><td className="align-top">{b.nama}</td><td className="sj-sempit text-right align-top">{b.qty}</td><td className="sj-sempit pl-1 align-top">{b.satuan}</td></tr>
          ))}
        </tbody>
      </table>
      <div className="sj-penutup">
      {a5 ? null : <div className="garis" />}
      <div className={a5 ? "sj-baris" : undefined}>
        <div>Catatan:</div>
        <div className="isian-cetak" data-testid="catatan-cetak">{c.catatan}</div>
      </div>
      <div className="tanda-tangan">
        {c.tandaTangan.map((t) => (
          <div key={t} className="kotak-tanda-tangan" data-testid="kotak-tanda-tangan">
            <div className="text-center">{t}</div>
            <div className="ruang-tanda-tangan" />
            <div>Nama:</div>
            <div>Tanggal:</div>
          </div>
        ))}
      </div>
      {tunggal ? null : <div className="mt-0.5 text-center text-[0.85em]" data-testid="lembar-surat-jalan">{c.lembar}</div>}
      </div>
    </article>
  );
}
