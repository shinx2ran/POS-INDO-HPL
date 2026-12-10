// The Coretax part of the fake backend (4.5 catat_coretax, 2.3.17 rev 3.26 and 3.27, VTugasCoretax): the records typed from Coretax
// and the tasks Koreksi and Batalkan open, with "open or done" and the kind decided here by the same rules as the view.
// Not mirrored: the real tie-break of two records made at the same instant is the row id (arbitrary); here the later one made wins.
// A replacement chain is read from the notas' own status and replacement link (the fake has no event table).
import type { CatatanCoretax, TugasCoretax } from "./jenis.ts";
import { type Ctx, type M, Tolak, UUID } from "./palsu-dasar.ts";

/** What this part reads of a nota of the fake. */
export interface NotaCoretax {
  id: string;
  nomor: string;
  tanggal: string;
  total: number;
  toko_id: string;
  pelanggan_id: string;
  pembeli: { nama: string };
  jenis_nota: "eceran" | "faktur_pajak";
  status: "aktif" | "diganti" | "dibatalkan";
  penggantiId?: string | null;
}
interface Catatan { id: string; notaId: string; tokoId: string; nomor: string; tanggal: string; status: string; dibuatPada: string; dibuatOleh: string; urutan: number }
interface Tugas { id: string; notaId: string; tokoId: string; jenis: "perlu_pengganti" | "perlu_pembatalan"; dibukaPada: string }

const hitung = (s: string) => [...s].length;
const salah = (kolom: string, sebab?: string) => new Tolak("MUATAN_TIDAK_VALID", sebab ? { kolom, sebab } : { kolom });
const kalender = (s: string): boolean => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(0);
  t.setUTCFullYear(y, mo - 1, d);
  return y >= 1 && t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
};

export class CoretaxPalsu {
  private readonly catatan: Catatan[] = [];
  private readonly tugas: Tugas[] = [];
  private readonly idBaru: (awal: string) => string;
  constructor(idBaru: (awal: string) => string) { this.idBaru = idBaru; }

  private catatanDari(notaId: string): Catatan[] {
    return this.catatan.filter((x) => x.notaId === notaId);
  }
  /** The newest record of a nota: by time, then the later made. */
  private terbaru(notaId: string): Catatan | null {
    return this.catatanDari(notaId).sort((a, b) => b.dibuatPada.localeCompare(a.dibuatPada) || b.urutan - a.urutan)[0] ?? null;
  }
  adaCatatan(notaId: string): boolean {
    return this.catatanDari(notaId).length > 0;
  }

  /** The kind Coretax needs for an ended nota `lama`, as _akhiri_nota gives it (cancelled, or replaced by `baru`). */
  jenisSaatBerakhir(baru: Pick<NotaCoretax, "jenis_nota"> | null): Tugas["jenis"] {
    return baru && baru.jenis_nota === "faktur_pajak" ? "perlu_pengganti" : "perlu_pembatalan";
  }
  /** _buka_tugas_coretax: one task row on the old nota. */
  buka(c: Ctx, lama: NotaCoretax, jenis: Tugas["jenis"]): void {
    this.tugas.push({ id: this.idBaru("c7"), notaId: lama.id, tokoId: lama.toko_id, jenis, dibukaPada: c.waktu });
  }
  /** Koreksi / Batalkan: a task only when the old nota already has a Coretax record. True when one was opened. */
  sesudahBerakhir(c: Ctx, lama: NotaCoretax, baru: Pick<NotaCoretax, "jenis_nota"> | null): boolean {
    if (!this.adaCatatan(lama.id)) return false;
    this.buka(c, lama, this.jenisSaatBerakhir(baru));
    return true;
  }

  /** catat_coretax: the refusals in the SQL's order, then one record; opens the task of an ended nota that has none (decision 298). */
  catat(c: Ctx, m: M, notas: readonly NotaCoretax[]): { kejadian_nota: { id: string }; tugas_coretax: boolean } {
    if (c.peran !== "pemilik") throw new Tolak("PERAN_TIDAK_BOLEH", { aksi: "catat_coretax", peran: c.peran });
    if (m.versi !== 1) throw salah("versi");
    if (typeof m.nota_id !== "string" || !UUID.test(m.nota_id)) throw salah("nota_id");
    if (typeof m.coretax_nomor !== "string") throw salah("coretax_nomor");
    if (/\s/.test(m.coretax_nomor)) throw salah("coretax_nomor", "spasi");
    if (hitung(m.coretax_nomor) < 1 || hitung(m.coretax_nomor) > 40) throw salah("coretax_nomor");
    if (typeof m.coretax_tanggal !== "string" || !kalender(m.coretax_tanggal)) throw salah("coretax_tanggal");
    if (typeof m.coretax_status !== "string") throw salah("coretax_status");
    let status = m.coretax_status.trim();
    if (hitung(status) < 1 || hitung(status) > 40) throw salah("coretax_status");
    if (status.toLowerCase() === "dibatalkan") status = "dibatalkan";
    if (m.coretax_tanggal > c.tanggal) throw salah("coretax_tanggal", "masa_depan");
    const n = notas.find((x) => x.id === m.nota_id && x.toko_id === c.toko);
    if (!n) throw new Tolak("NOTA_TIDAK_DITEMUKAN", { nota_id: m.nota_id });
    if (n.jenis_nota !== "faktur_pajak") throw new Tolak("NOTA_BUKAN_FAKTUR", { nota_id: n.id, nomor: n.nomor });
    if (m.coretax_tanggal < n.tanggal) throw salah("coretax_tanggal", "sebelum_nota");
    const id = this.idBaru("c8");
    this.catatan.push({ id, notaId: n.id, tokoId: c.toko, nomor: m.coretax_nomor, tanggal: m.coretax_tanggal, status, dibuatPada: c.waktu, dibuatOleh: c.nama, urutan: this.catatan.length });
    let tugas = false;
    if (status !== "dibatalkan" && n.status !== "aktif" && !this.tugas.some((t) => t.notaId === n.id)) {
      const baru = n.status === "diganti" ? (notas.find((x) => x.id === n.penggantiId) ?? null) : null;
      this.buka(c, n, this.jenisSaatBerakhir(baru));
      tugas = true;
    }
    return { kejadian_nota: { id }, tugas_coretax: tugas };
  }

  catatanNota(toko: string, notaId: string): CatatanCoretax[] {
    return this.catatan.filter((x) => x.tokoId === toko && x.notaId === notaId)
      .sort((a, b) => b.dibuatPada.localeCompare(a.dibuatPada) || b.urutan - a.urutan)
      .map((x) => ({ id: x.id, nomor: x.nomor, tanggal: x.tanggal, status: x.status, dibuatPada: x.dibuatPada, dibuatOleh: x.dibuatOleh }));
  }

  /** VTugasCoretax: the chain to its live end, the kind, the target nota, and done or not (rev 3.27; pembatalan by the newest record). */
  daftar(toko: string, selesai: boolean | null, batas: number, lewati: number, notas: readonly NotaCoretax[]): TugasCoretax[] {
    const per = (id: string | null | undefined) => (id ? notas.find((x) => x.id === id) ?? null : null);
    const baris = this.tugas.filter((t) => t.tokoId === toko).map((t): TugasCoretax | null => {
      const lama = per(t.notaId);
      if (!lama) return null;
      // the walk: from the old nota's replacement, on while the nota reached is a faktur ended by Koreksi with no record of its own
      let ujung: NotaCoretax | null = per(lama.status === "diganti" ? lama.penggantiId : null);
      while (ujung && !this.adaCatatan(ujung.id) && ujung.jenis_nota === "faktur_pajak" && ujung.status === "diganti" && per(ujung.penggantiId)) ujung = per(ujung.penggantiId);
      const efektif: Tugas["jenis"] = !ujung ? "perlu_pembatalan"
        : this.adaCatatan(ujung.id) ? "perlu_pengganti"
          : ujung.jenis_nota === "faktur_pajak" && ujung.status === "aktif" ? "perlu_pengganti" : "perlu_pembatalan";
      const tujuan = efektif === "perlu_pengganti" ? ujung : lama;
      const terbaru = this.terbaru(lama.id);
      let selesaiPada: string | null = null;
      if (efektif === "perlu_pengganti") {
        selesaiPada = tujuan ? ([...this.catatanDari(tujuan.id)].sort((a, b) => a.dibuatPada.localeCompare(b.dibuatPada))[0]?.dibuatPada ?? null) : null;
      } else if (terbaru?.status === "dibatalkan") selesaiPada = terbaru.dibuatPada;
      const pengganti = per(lama.status === "diganti" ? lama.penggantiId : null);
      return {
        tugasId: t.id, notaId: lama.id, nomor: lama.nomor, tanggal: lama.tanggal, total: lama.total, pelangganId: lama.pelanggan_id, pembeliNama: lama.pembeli.nama,
        jenisTugas: t.jenis, jenisEfektif: efektif, dibukaPada: t.dibukaPada,
        coretaxNomor: terbaru?.nomor ?? null, coretaxTanggal: terbaru?.tanggal ?? null, coretaxStatus: terbaru?.status ?? null,
        notaPenggantiId: pengganti?.id ?? null, notaPenggantiNomor: pengganti?.nomor ?? null, notaTujuanId: tujuan?.id ?? null, notaTujuanNomor: tujuan?.nomor ?? null,
        selesai: selesaiPada !== null, selesaiPada,
      };
    }).filter((x): x is TugasCoretax => x !== null);
    return baris.filter((x) => selesai === null || x.selesai === selesai)
      .sort((a, b) => Number(a.selesai) - Number(b.selesai) || b.dibukaPada.localeCompare(a.dibukaPada) || a.tugasId.localeCompare(b.tugasId))
      .slice(lewati, lewati + batas);
  }
}
