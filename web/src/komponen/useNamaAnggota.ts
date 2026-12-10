// The names of the store's members for the owner's screens (read NamaAnggota, owner only): a uid is shown as its name, the signed-in
// user as the name in the session, a count link as "Tautan hitung", and any other value as it is (the read is a nicety, never a gate).
import { useCallback, useEffect, useState } from "react";
import { useApp } from "../konteks.tsx";

export function useNamaAnggota(toko: string | null): (uid: string | null | undefined) => string {
  const { adapter, saya } = useApp();
  const [peta, setPeta] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!toko) return;
    let batal = false;
    void (async () => {
      const hasil: Record<string, string> = {};
      try { for (const p of await adapter.namaAnggota(toko)) if (p.nama) hasil[p.uid] = p.nama; } catch { /* names are a nicety: the value is shown instead */ }
      if (saya?.nama) hasil[saya.uid] = saya.nama;
      if (!batal) setPeta(hasil);
    })();
    return () => { batal = true; };
  }, [adapter, toko, saya]);
  return useCallback((uid) => (uid ? peta[uid] ?? (uid.startsWith("tautan:") ? "Tautan hitung" : uid) : "-"), [peta]);
}
