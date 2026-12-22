// The projects of the fake backend (spec [rev 3.52], decision 385: simpan_proyek), written to the order and the refusals of
// `_aksi_simpan_proyek` (db/migrations/0420_aksi_master.sql). A project is a tukang's building project, shared by both stores (no store
// column); a nota names it in `proyek_id`. [Builder decision] The fake is not the authority: it has no audit rows and no locks (a refused
// action is rolled back by the adapter, as the database does). All data is invented.
import { PERAN_AKSI } from "@pos/kontrak";
import { type Ctx, type M, Tolak, UUID } from "./palsu-dasar.ts";
import { PELANGGAN_UMUM_ID } from "./jenis.ts";
import type { PelangganPalsu } from "./palsu-pelanggan.ts";

/** One project (a proyek row). */
export interface ProyekPalsu {
  id: string;
  nama: string;
  namaKunci: string;
  tukangId: string;
  pemilikRumah: string | null;
  alamat: string | null;
  catatan: string | null;
  aktif: boolean;
  dibuatPada: string;
  dibuatOleh: string;
  diubahPada: string;
  diubahOleh: string;
}

/** _nama_kunci: the name without outer spaces, double spaces folded, lower case: one name per tukang. */
export const namaKunci = (nama: string): string => nama.replace(/[ \t\r\n]+/g, " ").trim().toLowerCase();

export interface IndukProyek {
  proyek: ProyekPalsu[];
  pelanggan: readonly PelangganPalsu[];
  idBaru: (awal: string) => string;
}

const salah = (kolom: string) => new Tolak("MUATAN_TIDAK_VALID", { kolom });
const ada = (o: M, k: string) => o[k] !== undefined && o[k] !== null;

/** _m_teks: a string, trimmed, "" is null (refused when `wajib`), at most `maks` characters. */
function teks(o: M, k: string, wajib: boolean, label: string, maks: number): string | null {
  const v = o[k];
  if (v !== undefined && v !== null && typeof v !== "string") throw salah(label);
  const t = typeof v === "string" ? v.replace(/^[ \t\r\n ]+|[ \t\r\n ]+$/g, "") : "";
  if (t === "") { if (wajib) throw salah(label); return null; }
  if ([...t].length > maks) throw salah(label);
  return t;
}

/** The row as the answer shows it (_json_baris: the columns by their database names). */
export const barisProyek = (p: ProyekPalsu): M => ({
  id: p.id, nama: p.nama, nama_kunci: p.namaKunci, tukang_id: p.tukangId, pemilik_rumah: p.pemilikRumah, alamat: p.alamat, catatan: p.catatan,
  aktif: p.aktif, dibuat_pada: p.dibuatPada, dibuat_oleh: p.dibuatOleh, diubah_pada: p.diubahPada, diubah_oleh: p.diubahOleh,
});

/** The body of one action; null when the action is not simpan_proyek. */
export function jalankanProyek(i: IndukProyek, aksi: string, c: Ctx, m: M): unknown {
  if (aksi !== "simpan_proyek") return null;
  if (!PERAN_AKSI.simpan_proyek.includes(c.peran)) throw new Tolak("PERAN_TIDAK_BOLEH", { peran: c.peran, aksi });
  const p = m.proyek;
  if (typeof p !== "object" || p === null || Array.isArray(p)) throw salah("proyek");
  const o = p as M;
  let id: string | null = null;
  if (ada(o, "id")) {
    if (typeof o.id !== "string" || !UUID.test(o.id)) throw salah("proyek.id");
    id = o.id.toLowerCase();
  }
  const baru = id === null;
  let tukang: string | null = null;
  if (ada(o, "tukang_id")) {
    if (typeof o.tukang_id !== "string" || !UUID.test(o.tukang_id)) throw salah("proyek.tukang_id");
    tukang = o.tukang_id.toLowerCase();
  } else if (baru) throw salah("proyek.tukang_id");
  const nama = teks(o, "nama", baru || "nama" in o, "proyek.nama", 80);
  const pemilik = teks(o, "pemilik_rumah", false, "proyek.pemilik_rumah", 80);
  const alamat = teks(o, "alamat", false, "proyek.alamat", 200);
  const catatan = teks(o, "catatan", false, "proyek.catatan", 200);
  if (ada(o, "aktif") && typeof o.aktif !== "boolean") throw salah("proyek.aktif");
  const aktif = ada(o, "aktif") ? (o.aktif as boolean) : null;

  let lama: ProyekPalsu | undefined;
  if (id !== null) {
    lama = i.proyek.find((x) => x.id === id);
    if (!lama) throw new Tolak("PROYEK_TIDAK_VALID", { proyek_id: id });
    if (tukang !== null && tukang !== lama.tukangId) throw new Tolak("PROYEK_TUKANG_TETAP", { proyek_id: id, tukang_id: lama.tukangId });
    tukang = lama.tukangId;
  }
  const tk = i.pelanggan.find((x) => x.id === tukang);
  if (baru && (!tk || !tk.aktif || tk.id === PELANGGAN_UMUM_ID || tk.jenis === "internal")) throw new Tolak("PROYEK_TUKANG_TIDAK_VALID", { tukang_id: tukang });
  const hasil: ProyekPalsu = lama ? { ...lama } : {
    id: i.idBaru("c9a"), nama: "", namaKunci: "", tukangId: tukang!, pemilikRumah: null, alamat: null, catatan: null, aktif: true,
    dibuatPada: c.waktu, dibuatOleh: c.uid, diubahPada: c.waktu, diubahOleh: c.uid,
  };
  hasil.nama = nama ?? hasil.nama;
  if ("pemilik_rumah" in o || baru) hasil.pemilikRumah = pemilik;
  if ("alamat" in o || baru) hasil.alamat = alamat;
  if ("catatan" in o || baru) hasil.catatan = catatan;
  hasil.aktif = aktif ?? hasil.aktif;
  hasil.namaKunci = namaKunci(hasil.nama);
  const kembar = i.proyek.find((x) => x.tukangId === tukang && x.namaKunci === hasil.namaKunci && x.id !== hasil.id);
  if (kembar) throw new Tolak("PROYEK_SUDAH_ADA", { proyek_id: kembar.id });
  if (!lama) i.proyek.push(hasil);
  else {
    const sama = (["nama", "pemilikRumah", "alamat", "catatan", "aktif"] as const).every((k) => hasil[k] === lama[k]);
    if (!sama) Object.assign(lama, { ...hasil, diubahPada: c.waktu, diubahOleh: c.uid });
    else return { proyek: barisProyek(lama) };
  }
  return { proyek: barisProyek(i.proyek.find((x) => x.id === hasil.id)!) };
}
