// Shared pieces of the purchase screens (4.6-4.8): the role gate (purchase cost is never shown to a
// kasir), the warnings list, the supplier picker and the status of a bill.
import type { Aksi, Jawaban } from "@pos/kontrak";
import { Fragment, type ReactNode } from "react";
import type { Supplier, TagihanSupplier } from "../data/jenis.ts";
import { jawabanLokal } from "../data/kirim.ts";
import { rupiah } from "../data/waktu.ts";
import { useApp } from "../konteks.tsx";
import { bolehPembelian } from "./Kerangka.tsx";
import type { PenulisNiat } from "./niat.ts";
import { InputUang, PesanInfo, Tombol } from "./umum.tsx";

/**
 * The purchase screens open for pemilik, and for kasir_senior while the store's pembelian_oleh_senior is on
 * (4.6 Roles), and [rev 3.47] for an admin while the store's admin_penuh is on (decision 329); never for a kasir. The reads refuse anyone else as well (8.1 class pembelian). It also keys the page by the
 * store in the top bar, which remounts every purchase screen (Pembelian, Detail, Ongkir, Baru, Koreksi, Supplier, Utang) on a switch.
 */
export function GerbangPembelian({ children }: { children: ReactNode }) {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  if (!bolehPembelian(tokoAktif)) {
    const lain = tokoAktif.peran === "kasir_senior" ? " (kasir senior bila pemilik mengizinkan di pengaturan toko)"
      : tokoAktif.peran === "admin" ? " (admin bila pemilik mengizinkan di pengaturan toko)" : "";
    return <PesanInfo warna="kuning">Halaman pembelian hanya untuk pemilik{lain}.</PesanInfo>;
  }
  // keyed by store (as the other money screens are): a switch reopens the screen empty, so no supplier, bill, amount, form,
  // request key or approval dialog of the other store stays on it
  return <Fragment key={tokoAktif.toko.id}>{children}</Fragment>;
}

/**
 * [rev 3.47] (decision 330) The supplier is one row for both stores: a caller who is not the owner never writes it while another store uses it.
 * The two refusals of that rule get their own words, told apart by kolom: changing the supplier (Supplier screen, kolom supplier_id) and a
 * purchase that would store its unknown PKP (kolom supplier_pkp). Every other refusal keeps the code's generic message (undefined here).
 */
export function judulTolakSupplier(j: Pick<Jawaban, "kode" | "rincian"> | null): string | undefined {
  if (j?.kode !== "PERAN_TIDAK_BOLEH") return undefined;
  const r = (j.rincian ?? {}) as { kolom?: unknown; toko_lain?: unknown };
  if (r.toko_lain !== true) return undefined;
  if (r.kolom === "supplier_id") return "Supplier ini juga dipakai toko lain. Hanya pemilik yang boleh mengubahnya.";
  if (r.kolom === "supplier_pkp") return "PKP supplier ini belum diisi dan supplier juga dipakai toko lain. Minta pemilik mengisinya di halaman Supplier.";
  return undefined;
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

/** The status choices of the Pembelian filter: the words of the Status column ("Dibalik" covers "Dibalik · kredit" too). */
export const PILIHAN_STATUS_TAGIHAN = [
  { nilai: "", label: "Semua" }, { nilai: "Lunas", label: "Lunas" }, { nilai: "Utang", label: "Utang" },
  { nilai: "Lewat jatuh tempo", label: "Lewat jatuh tempo" }, { nilai: "Lebih bayar", label: "Lebih bayar" }, { nilai: "Dibalik", label: "Dibalik" },
] as const;
/** Does the bill have this status choice? Uses the same function as the column. */
export const cocokStatusTagihan = (t: Pick<TagihanSupplier, "dibalik" | "sisa" | "lewat">, pilih: string): boolean =>
  !pilih || (pilih === "Dibalik" ? t.dibalik : statusTagihan(t) === pilih);

/** "Rp x" or "−" for a missing amount. */
export const uang = (n: number | null | undefined) => (n === null || n === undefined ? "–" : rupiah(n));

/** [rev 3.56] An empty DPP box holds a faktur back: focuses the box and gives the local refusal (judulDppKosong has its words). */
export function tolakDppKosong(aksi: Aksi): Jawaban {
  document.getElementById("dpp-faktur")?.focus();
  return jawabanLokal(aksi, "", "MUATAN_TIDAK_VALID", { kolom: "dpp", lokal: true });
}
export const judulDppKosong = (j: Pick<Jawaban, "rincian"> | null): string | undefined =>
  (j?.rincian?.lokal === true && j.rincian.kolom === "dpp" ? "Isi DPP faktur." : undefined);

interface IsiFaktur<D extends number | null> { nomor: string; tanggal: string; dpp: D; ppn: number; npwp: string }

/** The fields of a faktur pajak masukan (nomor, tanggal, DPP, PPN, NPWP penjual), shared by the forms. */
export function IsianFaktur({ ketik, awalan = "", ...p }: {
  /** [rev 3.56] called at every change the person makes to a money box, readable or not (InputUang's `ketik`); `ubah` is not called for unreadable text */
  ketik?: (bidang: "dpp" | "ppn", terbaca: boolean) => void;
  awalan?: string;
} & (
  /** `ubah`'s `bidang`: [rev 3.56] which money box was typed in, for a caller that fills them in until then */
  | { dppBolehKosong?: false; nilai: IsiFaktur<number>; ubah: (n: IsiFaktur<number>, bidang?: "dpp" | "ppn") => void }
  /** [rev 3.56] an empty DPP box is null, a typed 0 is 0 and stays visible (InputUang's `bolehKosong`): the caller refuses null (tolakDppKosong) */
  | { dppBolehKosong: true; nilai: IsiFaktur<number | null>; ubah: (n: IsiFaktur<number | null>, bidang?: "dpp" | "ppn") => void })) {
  const { nilai } = p;
  const ubah = (x: Partial<IsiFaktur<number>>, bidang?: "dpp" | "ppn") => (p.dppBolehKosong ? p.ubah({ ...p.nilai, ...x }, bidang) : p.ubah({ ...p.nilai, ...x }, bidang));
  const dpp = { id: `${awalan}dpp-faktur`, label: `${awalan}DPP faktur`, ketik: (t: boolean) => ketik?.("dpp", t) };
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
      <label className="flex flex-col text-sm">Nomor faktur<input aria-label={`${awalan}Nomor faktur`} maxLength={30} className="rounded border px-2 py-1 font-mono" value={nilai.nomor} onChange={(e) => ubah({ nomor: e.target.value })} /></label>
      <label className="flex flex-col text-sm">Tanggal faktur<input aria-label={`${awalan}Tanggal faktur`} type="date" className="rounded border px-2 py-1" value={nilai.tanggal} onChange={(e) => ubah({ tanggal: e.target.value })} /></label>
      {p.dppBolehKosong ? <InputUang {...dpp} bolehKosong nilai={p.nilai.dpp} ubah={(n) => p.ubah({ ...p.nilai, dpp: n }, "dpp")} />
        : <InputUang {...dpp} nilai={p.nilai.dpp} ubah={(n) => ubah({ dpp: n }, "dpp")} />}
      <InputUang id={`${awalan}ppn-faktur`} label={`${awalan}PPN faktur`} nilai={nilai.ppn} ketik={(t) => ketik?.("ppn", t)} ubah={(n) => ubah({ ppn: n }, "ppn")} />
      <label className="flex flex-col text-sm">NPWP penjual<input aria-label={`${awalan}NPWP penjual`} maxLength={30} className="rounded border px-2 py-1 font-mono" value={nilai.npwp} onChange={(e) => ubah({ npwp: e.target.value })} /></label>
    </div>
  );
}

/** Today in WIB moved by n days (YYYY-MM-DD). */
export function geserHari(hari: string, n: number): string {
  const d = new Date(`${hari}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * [rev 3.13 re-check] (decision 281) The banner of a purchase-screen request whose outcome is unknown (the same words as Kas harian
 * and Bayar tempo): the form is locked, and only "Kirim ulang" (the same request, the same key) or "Periksa" (what the database
 * stored under the key) is possible. While an earlier send is still on its way it says so and both buttons are off.
 */
export function BannerBelumPasti({ label, sebutan, sibuk, onUlang, onPeriksa }: {
  label?: string; sebutan: string; sibuk: boolean; onUlang: () => void; onPeriksa: () => void;
}) {
  return (
    <div className="mt-2">
      <PesanInfo warna="kuning">
        {label ? <div className="mb-1 font-semibold">{label}</div> : null}
        {sibuk
          ? <div>Permintaan sebelumnya masih dikirim. Tunggu sebentar.</div>
          : <div>Pengiriman belum pasti: tidak ada koneksi atau jawaban tidak sampai. Isian dikunci. Kirim ulang permintaan yang sama, atau periksa apakah {sebutan} sudah tercatat.</div>}
        <div className="mt-2 flex gap-2">
          <Tombol disabled={sibuk} onClick={onUlang}>Kirim ulang</Tombol>
          <Tombol varian="kedua" disabled={sibuk} onClick={onPeriksa}>Periksa</Tombol>
        </div>
      </PesanInfo>
    </div>
  );
}

/**
 * After an unknown outcome: what the database stored under the kept key. The ok answer when it arrived (only an ok answer counts), a
 * sentence to show when it did not (or the check failed), null while a send is on its way (the buttons are off then: nothing is said).
 */
export async function periksaNiat(niat: PenulisNiat, nama: string): Promise<Jawaban | string | null> {
  try {
    const j = await niat.periksa(nama);
    if (j === "sibuk") return null;
    return j ?? "Belum tercatat di server. Aman dikirim ulang (permintaan yang sama).";
  } catch {
    return "Tidak ada koneksi";
  }
}
