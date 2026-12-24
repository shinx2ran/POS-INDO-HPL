// The printed page: an 80 mm thermal nota (proposal: printer 80 mm on the counter PC, printed through the
// Windows driver). Drawn only from kontrak's notaUntukCetak / kwitansiUntukCetak (1.6), so a reprint is the
// same nota and kontrak's tests cover what the customer receives.
// [rev 3.13] The store's brand (merek), when set, is the first line, centred, in the brand font (Racing Sans
// One, bundled through @fontsource and imported once in main.tsx; class merek-cetak in app.css). Footer lines
// are keyed by position: the owner's message may hold two equal lines.
import { JENIS_PERSETUJUAN_KASIR } from "@pos/kontrak";
import type { KwitansiCetak, NotaCetak } from "../data/cetak.ts";
import { labelPindahLaci } from "../data/kas-kantor.ts";
import { labelJenisKas } from "../data/sesi-kas.ts";
import { waktuTampil } from "../data/waktu.ts";
import { JUDUL_JENIS } from "./Persetujuan.tsx";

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
          {/* [rev 3.56] the amount is never broken over two lines (the paper's overflow-wrap would cut "144.000." / "000"): the words beside it wrap */}
          <div className="flex justify-between"><span>{b.rincian ?? ""}</span><span className="whitespace-nowrap flex-none pl-1">{b.jumlah}</span></div>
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

const awalBesar = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** One line of a closing list: a nota number, its words and a second nota number (a number is never broken over two lines), an amount, and a note on the next line. */
type BarisRingkas = { nomor?: string | null; teks?: string; nomorLain?: string | null; nilai?: string; catatan?: string | null };

/** A short list of the closing summary; nothing at all when it has no rows. */
function DaftarRingkas({ judul, baris }: { judul: string; baris: BarisRingkas[] }) {
  if (!baris.length) return null;
  return (
    <section aria-label={judul}>
      <div className="garis" />
      <div className="font-bold">{judul}</div>
      {baris.map((b, i) => (
        <div key={i} className="baris-cetak" data-testid="baris-ringkas">
          <div className="flex justify-between gap-2">
            <span className="min-w-0">{b.nomor ? <span className="whitespace-nowrap">{b.nomor}</span> : null}{b.nomor && b.teks ? " " : ""}{b.teks}{b.nomorLain ? <> <span className="whitespace-nowrap">{b.nomorLain}</span></> : null}</span>
            {b.nilai ? <span className="shrink-0 whitespace-nowrap">{b.nilai}</span> : null}
          </div>
          {b.catatan ? <div className="pl-2">{b.catatan}</div> : null}
        </div>
      ))}
    </section>
  );
}

/**
 * [rev 3.56] The approvals the slip may name: the till's own kinds, as the database's list in _ringkasan_sesi. Kept here too, so that an answer of
 * a database not yet updated never puts a purchase, supplier or payroll figure on a paper the kasir prints.
 */
const JENIS_DI_KASIR: ReadonlySet<string> = new Set([...JENIS_PERSETUJUAN_KASIR, "nota_kertas", "pindah_uang"]);
/** [rev 3.56] The kinds whose nilai_banding is the approved amount itself; for a discount, freight, price, level or tempo approval it is the cart's total. */
const JENIS_BERNILAI: ReadonlySet<string> = new Set(["koreksi", "batalkan", "kas_keluar", "nota_kertas", "pindah_uang"]);

/** What the slip reads of the answer; every list may be missing (an older stored answer). */
interface IsiRingkasan {
  per_jenis?: Record<string, number>; jumlah_nota?: number; total_penjualan?: number; nota_hari_lalu_diakhiri?: number;
  koreksi_batal?: { nomor: string; jenis: string; nota_pengganti?: string | null; alasan?: string | null }[];
  persetujuan?: { jenis_aksi: string; nomor?: string | null; nilai_banding?: number | null; keputusan?: string; catatan?: string | null; sendiri?: boolean }[];
  kas_keluar?: { jenis: string; jumlah: number; catatan?: string | null; nomor?: string | null }[];
  bayar_supplier?: { supplier_nama: string; jumlah: number; referensi?: string | null }[];
  diskon?: { nomor: string; jumlah: number }[];
  tempo_hari_ini?: { nomor: string; pembeli_nama: string; jumlah: number }[];
}

/**
 * The closing summary (tutup_sesi_kas answer) on the same 80 mm page: the figures, then what needs the owner's eye. Every number is
 * the answer's own; only the day's net sales is worked out here (one subtraction). Staff are never named: the answer holds only their ids, and only the owner may read names.
 * `r.toko.nama_nota` is added by Kas harian (the answer does not carry the store's header).
 */
export function KertasRingkasan({ judul, r }: { judul: string; r: Record<string, unknown> }) {
  const sesi = (r.sesi_kas ?? {}) as Record<string, number | null> & { ditutup_pada?: string | null };
  const ring = (r.ringkasan ?? {}) as IsiRingkasan;
  const namaNota = (r.toko as { nama_nota?: string } | undefined)?.nama_nota;
  const f = (n: number | null | undefined) => (n ?? 0).toLocaleString("id-ID");
  const hariLalu = ring.nota_hari_lalu_diakhiri ?? 0;
  // [rev 3.38] a session closed automatically was not counted: uang_dihitung and selisih are null, never printed as 0
  const fDihitung = (n: number | null | undefined) => (n === null ? "Tidak dihitung" : f(n));
  return (
    <article className="kertas-nota" data-testid="kertas-ringkasan">
      {namaNota ? <div className="text-center font-bold" data-testid="ringkasan-toko">{namaNota}</div> : null}
      <div className="text-center font-bold">{judul}</div>
      {sesi.ditutup_pada ? <div className="text-center">Ditutup {waktuTampil(sesi.ditutup_pada)}</div> : null}
      <div className="garis" />
      <table className="w-full"><tbody>
        <tr><td>Jumlah nota</td><td className="text-right whitespace-nowrap">{ring.jumlah_nota ?? 0}</td></tr>
        <tr><td>Total penjualan</td><td className="text-right whitespace-nowrap">{f(ring.total_penjualan)}</td></tr>
        {/* [rev 3.56] a replacement made today counts in full above, so the earlier day's nota it replaces (or a cancelled one) is taken off here */}
        {hariLalu > 0 ? <>
          <tr><td>Nota hari lalu yang diganti/dibatalkan hari ini</td><td className="text-right whitespace-nowrap align-bottom">{f(-hariLalu)}</td></tr>
          <tr><td>Penjualan bersih hari ini</td><td className="text-right whitespace-nowrap">{f((ring.total_penjualan ?? 0) - hariLalu)}</td></tr>
        </> : null}
        {/* [rev 3.56] (k7C-1) the float the drawer was opened with: with it the drawer rows below add up to "Uang seharusnya". Absent in an older stored answer: no row */}
        {typeof sesi.modal_awal === "number" ? <tr><td>Modal awal</td><td className="text-right whitespace-nowrap">{f(sesi.modal_awal)}</td></tr> : null}
        {/* [rev 3.49] (decision 340) a transfer with the office cash is named by its direction ("Pindah ke kas kantor" / "Pindah dari kas kantor") */}
        {Object.entries(ring.per_jenis ?? {}).map(([k, v]) => <tr key={k}><td>{k === "pindah" ? labelPindahLaci(v) : k.replaceAll("_", " ")}</td><td className="text-right whitespace-nowrap">{f(v)}</td></tr>)}
        <tr className="font-bold"><td>Uang seharusnya</td><td className="text-right whitespace-nowrap">{f(sesi.uang_seharusnya)}</td></tr>
        <tr><td>Uang dihitung</td><td className="text-right whitespace-nowrap">{fDihitung(sesi.uang_dihitung)}</td></tr>
        <tr className="font-bold"><td>Selisih</td><td className="text-right whitespace-nowrap">{fDihitung(sesi.selisih)}</td></tr>
      </tbody></table>
      <DaftarRingkas judul="Nota diganti atau dibatalkan" baris={(ring.koreksi_batal ?? []).map((k) => ({
        nomor: k.nomor, teks: k.jenis === "dibatalkan" ? "Dibatalkan" : "Diganti", nomorLain: k.nota_pengganti, catatan: k.alasan,
      }))} />
      {/* a request its own asker turned down is `sendiri` too, but nothing was approved */}
      <DaftarRingkas judul="Persetujuan atas permintaan sendiri" baris={(ring.persetujuan ?? []).filter((p) => p.sendiri === true && p.keputusan !== "ditolak" && JENIS_DI_KASIR.has(p.jenis_aksi)).map((p) => ({
        nomor: p.nomor, teks: JUDUL_JENIS[p.jenis_aksi] ?? p.jenis_aksi.replaceAll("_", " "), ...(p.nilai_banding && JENIS_BERNILAI.has(p.jenis_aksi) ? { nilai: f(p.nilai_banding) } : {}), catatan: p.catatan,
      }))} />
      {/* the same group as "Keluar" on Kas harian: supplier payments belong to it; a bank deposit and a transfer to the office cash do not (decision 340) */}
      {/* [rev 3.56] jumlah is minus the drawer's own sign: a cancelled commission comes with a negative jumlah and reads "Pembatalan komisi" */}
      <DaftarRingkas judul="Kas keluar" baris={[
        ...(ring.kas_keluar ?? []).map((k) => ({ nomor: k.nomor, teks: awalBesar(labelJenisKas(k.jenis, -k.jumlah)), nilai: f(k.jumlah), catatan: k.catatan })),
        ...(ring.bayar_supplier ?? []).map((b) => ({ teks: `${labelJenisKas("bayar_supplier")} ${b.supplier_nama}`, nilai: f(b.jumlah), catatan: b.referensi })),
      ]} />
      <DaftarRingkas judul="Diskon" baris={(ring.diskon ?? []).map((d) => ({ nomor: d.nomor, nilai: f(d.jumlah) }))} />
      <DaftarRingkas judul="Tempo hari ini" baris={(ring.tempo_hari_ini ?? []).map((t) => ({ nomor: t.nomor, teks: t.pembeli_nama, nilai: f(t.jumlah) }))} />
    </article>
  );
}
