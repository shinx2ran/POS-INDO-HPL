// [rev 3.24] (decision 295) One row of the read NamaAnggota as the "Anggota toko" screen uses it. Kept apart from the
// Firebase adapter so the mapping is tested: `aktif` is the membership in this store, `penggunaAktif` the user row
// (all stores). Swapping the two would show a switched-off account as an editable member.
import type { AnggotaToko } from "./jenis.ts";

type R = Record<string, unknown>;

export function keAnggotaToko(r: R): AnggotaToko {
  const p = (r.pengguna ?? {}) as R;
  return { uid: String(p.uid ?? ""), nama: String(p.nama ?? ""), peran: String(r.peran) as AnggotaToko["peran"], aktif: r.aktif === true, penggunaAktif: p.aktif === true };
}
