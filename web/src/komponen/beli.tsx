// Shared pieces of the purchase screens (4.6-4.8): the role gate (purchase cost is never shown to a
// kasir), the warnings list, the supplier picker and the status of a bill.
import type { Jawaban } from "@pos/kontrak";
import { Fragment, type ReactNode } from "react";
import type { Supplier, TagihanSupplier } from "../data/jenis.ts";
import { rupiah } from "../data/waktu.ts";
import { useApp } from "../konteks.tsx";
import { bolehPembelian } from "./Kerangka.tsx";
import { InputUang, PesanInfo } from "./umum.tsx";

/**
 * The purchase screens open for pemilik, and for kasir_senior while the store's pembelian_oleh_senior is on
 * (4.6 Roles); never for a kasir. The reads refuse anyone else as well (8.1 class pembelian). It also keys the page by the
 * store in the top bar, which remounts every purchase screen (Pembelian, Detail, Ongkir, Baru, Koreksi, Supplier, Utang) on a switch.
 */
export function GerbangPembelian({ children }: { children: ReactNode }) {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  if (!bolehPembelian(tokoAktif)) {
    return <PesanInfo warna="kuning">Halaman pembelian hanya untuk pemilik{tokoAktif.peran === "kasir_senior" ? " (kasir senior bila pemilik mengizinkan di pengaturan toko)" : ""}.</PesanInfo>;
  }
  // keyed by store (as the other money screens are): a switch reopens the screen empty, so no supplier, bill, amount, form,
  // request key or approval dialog of the other store stays on it
  return <Fragment key={tokoAktif.toko.id}>{children}</Fragment>;
}

/** The answer's warnings (peringatan), in Indonesian, with the figures a reader needs. */
export function DaftarPeringatan({ peringatan }: { peringatan: Jawaban["peringatan"] | undefined }) {
  if (!peringatan?.length) return null;
  return (
    <ul aria-label="Peringatan" className="list-disc rounded border border-amber-300 bg-amber-50 py-2 pl-6 pr-2 text-sm text-amber-900">
      {peringatan.map((p, i) => <li key={i}>{p.pesan}{ringkasRincian(p.kode, p.rincian)}</li>)}
    </ul>
  );
}

function ringkasRincian(kode: string, r: unknown): string {
  const o = (r ?? {}) as Record<string, unknown>;
  if (kode === "LEBIH_BAYAR_SUPPLIER" && typeof o.jumlah === "number") return ` (${rupiah(o.jumlah)})`;
  if (kode === "PPN_FAKTUR_BEDA") return ` (dihitung ${rupiah(o.dihitung as number)}, tertera ${rupiah(o.tertera as number)})`;
  if (kode === "NAMA_SUPPLIER_MIRIP" && o.nama) return `: ${String(o.nama)}`;
  if (kode === "DOKUMEN_ADA_DI_TOKO_LAIN" && o.toko_kode) return ` (${String(o.toko_kode)}, ${String(o.tanggal ?? "")})`;
  if (kode === "BARANG_NONAKTIF" && o.kode) return `: ${String(o.kode)}`;
  if (kode === "NPWP_SUPPLIER_DIPERBARUI" && o.npwp) return `: ${String(o.npwp)}`;
  return "";
}

export function PilihSupplier({ daftar, nilai, ubah, label = "Supplier" }: { daftar: readonly Supplier[]; nilai: string; ubah: (id: string) => void; label?: string }) {
  return (
    <label className="flex flex-col text-sm">{label}
      <select aria-label={label} className="rounded border border-slate-300 px-2 py-1" value={nilai} onChange={(e) => ubah(e.target.value)}>
        <option value="">– pilih –</option>
        {daftar.map((s) => <option key={s.id} value={s.id}>{s.nama}{s.aktif ? "" : " (nonaktif)"}</option>)}
      </select>
    </label>
  );
}

/** Lunas / Utang / Lebih bayar / Dibalik of one bill. */
export function statusTagihan(t: Pick<TagihanSupplier, "dibalik" | "sisa" | "lewat">): string {
  if (t.dibalik) return t.sisa < 0 ? "Dibalik · kredit" : "Dibalik";
  if (t.sisa === 0) return "Lunas";
  if (t.sisa < 0) return "Lebih bayar";
  return t.lewat ? "Lewat jatuh tempo" : "Utang";
}

/** "Rp x" or "−" for a missing amount. */
export const uang = (n: number | null | undefined) => (n === null || n === undefined ? "–" : rupiah(n));

/** The fields of a faktur pajak masukan (nomor, tanggal, DPP, PPN, NPWP penjual), shared by the forms. */
export function IsianFaktur({ nilai, ubah, awalan = "" }: {
  nilai: { nomor: string; tanggal: string; dpp: number; ppn: number; npwp: string };
  ubah: (n: { nomor: string; tanggal: string; dpp: number; ppn: number; npwp: string }) => void;
  awalan?: string;
}) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
      <label className="flex flex-col text-sm">Nomor faktur<input aria-label={`${awalan}Nomor faktur`} maxLength={30} className="rounded border px-2 py-1 font-mono" value={nilai.nomor} onChange={(e) => ubah({ ...nilai, nomor: e.target.value })} /></label>
      <label className="flex flex-col text-sm">Tanggal faktur<input aria-label={`${awalan}Tanggal faktur`} type="date" className="rounded border px-2 py-1" value={nilai.tanggal} onChange={(e) => ubah({ ...nilai, tanggal: e.target.value })} /></label>
      <InputUang id={`${awalan}dpp-faktur`} label={`${awalan}DPP faktur`} nilai={nilai.dpp} ubah={(n) => ubah({ ...nilai, dpp: n })} />
      <InputUang id={`${awalan}ppn-faktur`} label={`${awalan}PPN faktur`} nilai={nilai.ppn} ubah={(n) => ubah({ ...nilai, ppn: n })} />
      <label className="flex flex-col text-sm">NPWP penjual<input aria-label={`${awalan}NPWP penjual`} maxLength={30} className="rounded border px-2 py-1 font-mono" value={nilai.npwp} onChange={(e) => ubah({ ...nilai, npwp: e.target.value })} /></label>
    </div>
  );
}

/** Today in WIB moved by n days (YYYY-MM-DD). */
export function geserHari(hari: string, n: number): string {
  const d = new Date(`${hari}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
