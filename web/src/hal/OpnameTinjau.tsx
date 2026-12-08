// The review of a stock count before approval (4.9 "Effective count rows", VTinjauOpname) and the approval form:
// the counted items against the system quantity at the time of the count, the flags the review raises, the areas the
// owner may declare empty (decision 247) and, on a full stock count, the uncounted items with stock the owner must
// decide on. [rev 3.13] (decision 280) Under each item of a stock count, its stock history since its base
// (RiwayatStokOpname), with an error when the parts do not add up to the system stock. Nothing is computed here: every
// figure is the database's.
import { PESAN_KODE } from "@pos/kontrak";
import { Fragment, useMemo, useState } from "react";
import type { BarisRiwayatStok, BarisTinjau, OpnameRingkas, StatusAreaBaris } from "../data/opname.ts";
import { pecahArea } from "../data/opname.ts";
import { qtyTampil, rupiah, waktuTampil } from "../data/waktu.ts";
import { PesanInfo, Tombol } from "../komponen/umum.tsx";

/** What the review says about one item, as short texts (the exact flag names of the view). */
export function catatanBaris(r: BarisTinjau): string[] {
  const c: string[] = [];
  if (r.tidakDihitung && r.dariTautanDitarik === null) c.push(`Belum dihitung (stok ${qtyTampil(r.stokSekarang)})`);
  if (r.dariTautanDitarik !== null) c.push(`ditarik: ${qtyTampil(r.dariTautanDitarik)} dari tautan yang ditarik, tidak dihitung`);
  if (r.terjualDiAntara !== null) c.push(`Ada penjualan di antara waktu hitung (${qtyTampil(r.terjualDiAntara)})`);
  if (r.dicatatSetelahHitung) c.push("Ada pembatalan, koreksi atau pembelian yang dicatat setelah dihitung");
  if (r.dikirimDariPonselLain) c.push("dikirim dari ponsel lain");
  if (r.waktuDisesuaikan) c.push(PESAN_KODE.WAKTU_PONSEL_DISESUAIKAN ?? "Waktu disesuaikan");
  if (r.tidakDihitungUlang) c.push(`Hitung ulang tidak mengirim area: ${r.tidakDihitungUlang}`);
  return c;
}

const beda = (r: BarisTinjau) => r.selisih !== null && Number(r.selisih) !== 0;

/** A signed quantity text as "+14" / "−4" (the minus sign, not a hyphen), "0" for zero. */
function bertanda(q: string): string {
  const neg = q.startsWith("-");
  const nilai = qtyTampil(neg ? q.slice(1) : q);
  return nilai === "0" ? "0" : `${neg ? "−" : "+"}${nilai}`;
}

/** The history groups as the line names them, in its order. */
const KELOMPOK_RIWAYAT: [keyof BarisRiwayatStok, string][] = [
  ["pembelian", "Beli"], ["pembalikanPembelian", "Balik beli"], ["penjualan", "Jual"], ["kembaliNota", "Koreksi/batal"],
  ["penyesuaian", "Penyesuaian"], ["opname", "Opname"], ["lain", "Lain"],
];

/**
 * One item's stock history as one line (decision 280): "Dasar 48 (opname 05 Jan 2027 08:00) · +Beli 14 · −Jual 8 …
 * = Stok sistem 52 · Dihitung 50 · Selisih −2". Groups that are 0 are left out. `salah` is the error shown when the
 * parts do not add up (the database's `cocok`), with the sum the line shows.
 */
export function teksRiwayat(r: BarisRiwayatStok, t?: BarisTinjau): { teks: string; salah: string | null } {
  const asal = r.dasarJenis === "opname" ? `opname ${waktuTampil(r.dasarWaktu)}` : r.dasarJenis === "saldo_awal" ? `stok awal ${waktuTampil(r.dasarWaktu)}` : "belum ada";
  const bagian = [`Dasar ${qtyTampil(r.dasarQty)} (${asal})`];
  for (const [k, label] of KELOMPOK_RIWAYAT) {
    const q = String(r[k]);
    if (Number(q) === 0) continue;
    const b = bertanda(q);
    bagian.push(`${b[0]}${label} ${b.slice(1)}`);
  }
  if (bagian.length === 1) bagian.push("tidak ada mutasi");
  const akhir = [`Stok sistem ${qtyTampil(r.stokSistem)}`];
  if (t) akhir.push(`Dihitung ${t.qtyHitung === null ? "–" : qtyTampil(t.qtyHitung)}`, `Selisih ${t.selisih === null ? "–" : bertanda(t.selisih)}`);
  const teks = `${bagian.join(" · ")} = ${akhir.join(" · ")}`;
  if (r.cocok) return { teks, salah: null };
  // the parts as the line shows them, added in thousandths (text, no floats)
  const ribu = (q: string) => { const [u, p = ""] = q.replace("-", "").split("."); const n = BigInt(u!) * 1000n + BigInt((p + "000").slice(0, 3)); return q.startsWith("-") ? -n : n; };
  const jumlah = KELOMPOK_RIWAYAT.reduce((n, [k]) => n + ribu(String(r[k])), ribu(r.dasarQty));
  const neg = jumlah < 0n;
  const m = neg ? -jumlah : jumlah;
  const jumlahTeks = `${neg ? "-" : ""}${m / 1000n}.${(m % 1000n).toString().padStart(3, "0")}`;
  return { teks, salah: `Riwayat stok tidak cocok: dasar + mutasi = ${qtyTampil(jumlahTeks)}, stok sistem ${qtyTampil(r.stokSistem)}. Periksa sebelum menyetujui.` };
}

export function TabelTinjau({ opname, tinjau, riwayat = [], galatRiwayat = null, bisaUlang, onHitungUlang }: {
  opname: OpnameRingkas;
  tinjau: BarisTinjau[];
  /** RiwayatStokOpname of this count (decision 280); empty while not read */
  riwayat?: readonly BarisRiwayatStok[];
  /** why the history could not be read, if it could not */
  galatRiwayat?: string | null;
  /** a recount link can be made now (the count is open) */
  bisaUlang: boolean;
  onHitungUlang: (area: string[]) => void;
}) {
  const [hanyaBeda, setHanyaBeda] = useState(false);
  const awal = opname.jenis === "awal";
  const baris = useMemo(() => (hanyaBeda ? tinjau.filter((r) => beda(r) || catatanBaris(r).length > 0) : tinjau), [tinjau, hanyaBeda]);
  const dihitung = tinjau.filter((r) => r.qtyHitung !== null).length;
  const perBarang = useMemo(() => new Map(riwayat.map((x) => [x.barangId, x])), [riwayat]);
  const tidakCocok = awal ? [] : tinjau.filter((r) => perBarang.get(r.barangId)?.cocok === false);
  const kolom = awal ? 7 : 11;
  return (
    <section aria-label="Hasil hitungan" className="flex flex-col gap-2 rounded bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Hasil hitungan</h2>
        <span className="text-sm text-slate-600">{dihitung} barang dihitung{!awal ? `, ${tinjau.filter(beda).length} berbeda` : ""}</span>
        {!awal ? (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" aria-label="Hanya yang berbeda" checked={hanyaBeda} onChange={(e) => setHanyaBeda(e.target.checked)} />Hanya yang berbeda atau bercatatan
          </label>
        ) : null}
      </div>
      {!awal && galatRiwayat ? <PesanInfo warna="kuning">Riwayat stok belum terbaca: {galatRiwayat}</PesanInfo> : null}
      {tidakCocok.length ? (
        <p role="alert" className="rounded bg-red-50 p-2 text-sm font-semibold text-red-800">
          Riwayat stok tidak cocok dengan stok sistem: {tidakCocok.map((r) => r.kode).join(", ")}. Periksa sebelum menyetujui.
        </p>
      ) : null}
      {tinjau.length === 0 ? <p className="text-sm text-slate-500">Belum ada hitungan yang masuk</p> : (
        <div className="overflow-x-auto">
          <table aria-label="Hasil hitungan per barang" className="w-full text-sm">
            <thead>
              <tr className="border-b text-left">
                <th className="p-1">Kode</th><th>Nama</th><th>Area</th><th>Penghitung</th><th className="text-right">Dihitung</th><th>Waktu hitung</th>
                {!awal ? <><th className="text-right">Stok sistem saat itu</th><th className="text-right">Selisih</th><th className="text-right">Stok sekarang</th><th className="text-right">Nilai perkiraan</th></> : null}
                <th>Catatan</th>
              </tr>
            </thead>
            <tbody>
              {baris.map((r) => {
                const cat = catatanBaris(r);
                const rw = awal ? undefined : perBarang.get(r.barangId);
                const tr = rw ? teksRiwayat(rw, r) : null;
                return (
                  <Fragment key={r.barangId}>
                  <tr className={`align-top ${tr ? "" : "border-b"} ${beda(r) ? "bg-amber-50" : ""}`}>
                    <td className="p-1 font-mono">{r.kode}</td>
                    <td>{r.nama}</td>
                    <td>{r.area ?? "–"}</td>
                    <td>{r.penghitung ?? "–"}</td>
                    <td className="text-right">{r.qtyHitung === null ? "–" : qtyTampil(r.qtyHitung)}</td>
                    <td>{r.waktuAcuan ? waktuTampil(r.waktuAcuan) : "–"}</td>
                    {!awal ? (
                      <>
                        <td className="text-right">{r.qtySistemSaatItu === null ? "–" : qtyTampil(r.qtySistemSaatItu)}</td>
                        <td className="text-right font-semibold">{r.selisih === null ? "–" : qtyTampil(r.selisih)}</td>
                        <td className="text-right">{qtyTampil(r.stokSekarang)}</td>
                        <td className="text-right">{r.nilaiPerkiraan === null ? "–" : rupiah(r.nilaiPerkiraan)}</td>
                      </>
                    ) : null}
                    <td className="text-xs text-amber-900">
                      {cat.map((t) => <div key={t}>{t}</div>)}
                      {bisaUlang && r.terjualDiAntara !== null && r.area ? (
                        <Tombol varian="kedua" aria-label={`Hitung ulang ${r.kode}`} onClick={() => onHitungUlang(pecahArea(r.area))}>Hitung ulang</Tombol>
                      ) : null}
                    </td>
                  </tr>
                  {tr ? (
                    <tr className={`border-b ${beda(r) ? "bg-amber-50" : ""}`}>
                      <td colSpan={kolom} aria-label={`Riwayat stok ${r.kode}`} className="px-1 pb-1 text-xs text-slate-600">
                        <span>{tr.teks}</span>
                        {tr.salah ? <span className="ml-2 font-semibold text-red-700">{tr.salah}</span> : null}
                      </td>
                    </tr>
                  ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** The areas of the count a declaration of "kosong" is offered for: those with no effective row. */
export function areaBelum(statusArea: readonly StatusAreaBaris[]): string[] {
  return statusArea.filter((a) => a.status === "belum").map((a) => a.area);
}

/** Uncounted items with stock on a full stock count: the ones approval refuses unless each is answered `nol` (4.9 step 6). */
export function butuhKeputusanNol(opname: OpnameRingkas, tinjau: readonly BarisTinjau[]): BarisTinjau[] {
  if (!(opname.jenis === "stok" && opname.lengkap)) return [];
  return tinjau.filter((r) => r.tidakDihitung && Number(r.stokSekarang) !== 0);
}

export function FormPersetujuan({ opname, statusArea, tinjau, kosong, ubahKosong, nol, ubahNol, catatan, ubahCatatan, beku, sibuk, onSetujui }: {
  opname: OpnameRingkas;
  statusArea: readonly StatusAreaBaris[];
  tinjau: readonly BarisTinjau[];
  kosong: readonly string[];
  ubahKosong: (a: string[]) => void;
  nol: readonly string[];
  ubahNol: (a: string[]) => void;
  catatan: string;
  ubahCatatan: (t: string) => void;
  /** the approval's outcome is unknown: nothing may change */
  beku: boolean;
  sibuk: boolean;
  onSetujui: () => void;
}) {
  const belum = areaBelum(statusArea);
  const perluNol = butuhKeputusanNol(opname, tinjau);
  const pilih = (daftar: readonly string[], x: string, ubah: (a: string[]) => void) =>
    ubah(daftar.includes(x) ? daftar.filter((y) => y !== x) : [...daftar, x]);
  return (
    <section aria-label="Persetujuan opname" className="flex flex-col gap-2 rounded bg-white p-3">
      <h2 className="font-semibold">Persetujuan</h2>
      {opname.jenis === "stok" && opname.lengkap ? (
        <PesanInfo warna="kuning">Menyetujui hitungan lengkap menahan semua kasir toko ini beberapa saat. Setujui setelah toko tutup.</PesanInfo>
      ) : null}
      <fieldset disabled={beku} className="flex flex-col gap-2">
        <fieldset className="flex flex-col gap-1">
          <legend className="text-sm font-semibold">Area kosong</legend>
          {belum.length === 0 ? <p className="text-sm text-slate-600">Semua area sudah dihitung.</p> : (
            <>
              <p className="text-xs text-slate-600">Area yang belum dihitung harus dihitung, atau ditandai kosong bila memang tidak ada barangnya.</p>
              {belum.map((a) => (
                <label key={a} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" aria-label={`Area kosong ${a}`} checked={kosong.includes(a)} onChange={() => pilih(kosong, a, ubahKosong)} />{a} kosong, tidak ada barangnya
                </label>
              ))}
            </>
          )}
        </fieldset>
        {perluNol.length ? (
          <fieldset className="flex flex-col gap-1">
            <legend className="text-sm font-semibold">Barang berstok yang belum dihitung</legend>
            <p className="text-xs text-slate-600">Hitung ulang dengan tautan baru, atau anggap nol (stok barang itu menjadi 0 saat disetujui).</p>
            <div>
              <Tombol varian="kedua" onClick={() => ubahNol(nol.length === perluNol.length ? [] : perluNol.map((r) => r.barangId))}>
                {nol.length === perluNol.length ? "Batalkan semua" : "Anggap semua nol"}
              </Tombol>
            </div>
            {perluNol.map((r) => (
              <label key={r.barangId} className="flex items-center gap-2 text-sm">
                <input type="checkbox" aria-label={`Anggap nol ${r.kode}`} checked={nol.includes(r.barangId)} onChange={() => pilih(nol, r.barangId, ubahNol)} />
                {r.kode} · {r.nama} (stok {qtyTampil(r.stokSekarang)})
              </label>
            ))}
          </fieldset>
        ) : null}
        <label className="flex flex-col text-sm">Catatan persetujuan
          <input aria-label="Catatan persetujuan" maxLength={500} className="rounded border border-slate-300 px-2 py-1" value={catatan} onChange={(e) => ubahCatatan(e.target.value)} />
        </label>
      </fieldset>
      <div><Tombol disabled={sibuk || beku} onClick={onSetujui}>Setujui opname</Tombol></div>
    </section>
  );
}
