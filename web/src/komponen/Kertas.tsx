// The printed page: an 80 mm thermal nota (proposal: printer 80 mm on the counter PC, printed through the
// Windows driver). Drawn only from kontrak's notaUntukCetak / kwitansiUntukCetak (1.6), so a reprint is the
// same nota and kontrak's tests cover what the customer receives.
// [rev 3.13] The store's brand (merek), when set, is the first line, centred, in the brand font (Racing Sans
// One, bundled through @fontsource and imported once in main.tsx; class merek-cetak in app.css). Footer lines
// are keyed by position: the owner's message may hold two equal lines.
import type { KwitansiCetak, NotaCetak } from "../data/cetak.ts";
import { labelPindahLaci } from "../data/kas-kantor.ts";

/** [rev 3.13] The family of the printed brand line (app.css .merek-cetak, @fontsource/racing-sans-one). */
export const FONT_MEREK = "Racing Sans One";

/**
 * [rev 3.13] Resolves once the brand font is ready to draw `merek`, so the first print of a nota with a brand
 * does not fall back to another font (the font file is bundled and precached; font-display swap would
 * otherwise print with the fallback while it loads). No brand, or no FontFace API: at once. A font that
 * does not load within `batasMs` does not hold the print back.
 */
export function fontMerekSiap(merek: string | null | undefined, batasMs = 3000): Promise<void> {
  const fonts = typeof document !== "undefined" ? document.fonts : undefined;
  if (!merek || !fonts) return Promise.resolve();
  const siap = fonts.load(`400 26px "${FONT_MEREK}"`, merek).then(() => fonts.ready).then(() => undefined);
  const batas = new Promise<void>((r) => setTimeout(r, batasMs));
  return Promise.race([siap, batas]).catch(() => undefined);
}

type Pasangan = { label: string; nilai: string };
const TEBAL = new Set(["TOTAL", "JUMLAH", "Sisa"]);

/** The brand line above the store header; nothing when the store has none. */
function Merek({ teks }: { teks: string | null }) {
  return teks ? <div className="merek-cetak" data-testid="merek-cetak">{teks}</div> : null;
}

function Tabel({ isi }: { isi: Pasangan[] }) {
  return (
    <table className="w-full">
      <tbody>
        {isi.map((p, i) => (
          <tr key={`${p.label}${i}`} className={TEBAL.has(p.label) ? "font-bold" : ""}><td className="pr-1 align-top">{p.label}</td><td className="text-right">{p.nilai}</td></tr>
        ))}
      </tbody>
    </table>
  );
}

export function Kertas({ c }: { c: NotaCetak }) {
  return (
    <article className="kertas-nota" data-testid="kertas-nota">
      <header className="text-center">
        <Merek teks={c.merek ?? null} />
        {c.kepala.map((k, i) => <div key={i} className={i === 0 ? "font-bold" : ""}>{k}</div>)}
        <div className="garis" />
        <div className="font-bold" data-testid="judul-nota">{c.judul}</div>
      </header>
      <Tabel isi={c.info} />
      {c.pembeli.length ? <div>{c.pembeli.map((p, i) => <div key={i}>{i === 0 ? `Pembeli: ${p}` : p}</div>)}</div> : null}
      {c.baris.length ? <div className="garis" /> : null}
      {c.baris.map((b, i) => (
        <div key={i} className="baris-cetak">
          <div>{b.nama}</div>
          <div className="flex justify-between"><span>{b.rincian ?? ""}</span><span>{b.jumlah}</span></div>
        </div>
      ))}
      <div className="garis" />
      <Tabel isi={c.ringkasan} />
      {c.pajak.length ? <><div className="garis" /><Tabel isi={c.pajak} /></> : null}
      {c.pembayaran.length ? <><div className="garis" /><Tabel isi={c.pembayaran} /></> : null}
      <div className="garis" />
      {c.kaki.map((k, i) => <div key={i} className="text-center" data-testid="kaki-cetak">{k}</div>)}
    </article>
  );
}

/** The kwitansi of a tempo payment on the same page. */
export function KertasKwitansi({ c }: { c: KwitansiCetak }) {
  return (
    <article className="kertas-nota" data-testid="kertas-kwitansi">
      <header className="text-center">
        <Merek teks={c.merek ?? null} />
        {c.kepala.map((k, i) => <div key={i} className={i === 0 ? "font-bold" : ""}>{k}</div>)}
        <div className="garis" />
        <div className="font-bold" data-testid="judul-kwitansi">{c.judul}</div>
      </header>
      <Tabel isi={c.info} />
      <div className="garis" />
      <Tabel isi={c.rincian} />
      <div className="garis" />
      {c.kaki.map((k, i) => <div key={i} className="text-center" data-testid="kaki-cetak">{k}</div>)}
    </article>
  );
}

/** The closing summary (tutup_sesi_kas answer) on the same 80 mm page. */
export function KertasRingkasan({ judul, r }: { judul: string; r: Record<string, unknown> }) {
  const sesi = (r.sesi_kas ?? {}) as Record<string, number | null>;
  const ring = (r.ringkasan ?? {}) as { per_jenis?: Record<string, number>; jumlah_nota?: number; total_penjualan?: number; tempo_hari_ini?: { nomor: string; pembeli_nama: string; jumlah: number }[] };
  const f = (n: number | null | undefined) => (n ?? 0).toLocaleString("id-ID");
  // [rev 3.38] a session closed automatically was not counted: uang_dihitung and selisih are null, never printed as 0
  const fDihitung = (n: number | null | undefined) => (n === null ? "Tidak dihitung" : f(n));
  return (
    <article className="kertas-nota" data-testid="kertas-ringkasan">
      <div className="text-center font-bold">{judul}</div>
      <div className="garis" />
      <table className="w-full"><tbody>
        <tr><td>Jumlah nota</td><td className="text-right">{ring.jumlah_nota ?? 0}</td></tr>
        <tr><td>Total penjualan</td><td className="text-right">{f(ring.total_penjualan)}</td></tr>
        {/* [rev 3.49] (decision 340) a transfer with the office cash is named by its direction ("Pindah ke kas kantor" / "Pindah dari kas kantor") */}
        {Object.entries(ring.per_jenis ?? {}).map(([k, v]) => <tr key={k}><td>{k === "pindah" ? labelPindahLaci(v) : k.replaceAll("_", " ")}</td><td className="text-right">{f(v)}</td></tr>)}
        <tr className="font-bold"><td>Uang seharusnya</td><td className="text-right">{f(sesi.uang_seharusnya)}</td></tr>
        <tr><td>Uang dihitung</td><td className="text-right">{fDihitung(sesi.uang_dihitung)}</td></tr>
        <tr className="font-bold"><td>Selisih</td><td className="text-right">{fDihitung(sesi.selisih)}</td></tr>
      </tbody></table>
      {ring.tempo_hari_ini?.length ? <><div className="garis" /><div>Tempo hari ini</div>
        {ring.tempo_hari_ini.map((t) => <div key={t.nomor} className="flex justify-between"><span>{t.nomor} {t.pembeli_nama}</span><span>{f(t.jumlah)}</span></div>)}</> : null}
    </article>
  );
}
