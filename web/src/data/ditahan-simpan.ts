// [rev 3.56] The held carts whose Lanjutkan was not delivered to Kasir (6.3 rule 1), kept in this tab's sessionStorage: the database may have used
// the cart up, and only the same request key brings it back, so a reload or a crash of the tab must not lose it. One record per signed-in user,
// store and held cart, written before the first send; it goes when the cart was delivered or refused. It stays over a sign-out, for the same user.
// It holds the key and what the row shows, never the lines and prices of the cart (the stored answer has those).

/** What the list shows of a held cart. */
export interface RingkasDitahan {
  id: string;
  namaTahan: string;
  dibuatPada: string;
  /** "Proyek: …" / "Tukang: …", or null */
  keterangan: string | null;
  jumlahBaris: number;
}
export interface LanjutTertahan { kunci: string; d: RingkasDitahan }

const AWALAN = "pos:ditahan:";
const awalan = (uid: string, toko: string) => `${AWALAN}${uid}:${toko}:`;

function baca(teks: string | null, uid: string, toko: string): LanjutTertahan | null {
  try {
    const x = JSON.parse(teks ?? "null") as { uid?: unknown; toko?: unknown; kunci?: unknown; d?: Partial<RingkasDitahan> } | null;
    const d = x?.d;
    if (!x || x.uid !== uid || x.toko !== toko || typeof x.kunci !== "string" || !d) return null;
    if (typeof d.id !== "string" || typeof d.namaTahan !== "string" || typeof d.dibuatPada !== "string") return null;
    return {
      kunci: x.kunci,
      d: { id: d.id, namaTahan: d.namaTahan, dibuatPada: d.dibuatPada, keterangan: typeof d.keterangan === "string" ? d.keterangan : null, jumlahBaris: Number(d.jumlahBaris) || 0 },
    };
  } catch {
    return null;
  }
}

/** The records of this user in this store; one whose cart did reach a Kasir (an older copy of the tab was restored) is not among them. */
export function lanjutTersimpan(uid: string, toko: string): LanjutTertahan[] {
  const hasil: LanjutTertahan[] = [];
  try {
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      const x = k?.startsWith(awalan(uid, toko)) ? baca(sessionStorage.getItem(k), uid, toko) : null;
      if (x && !sudahMasuk().includes(x.kunci)) hasil.push(x);
    }
  } catch { /* no storage: nothing was kept */ }
  return hasil;
}

export function simpanLanjut(uid: string, toko: string, { kunci, d }: LanjutTertahan): void {
  const { id, namaTahan, dibuatPada, keterangan, jumlahBaris } = d;
  try {
    sessionStorage.setItem(awalan(uid, toko) + id, JSON.stringify({ uid, toko, kunci, d: { id, namaTahan, dibuatPada, keterangan, jumlahBaris } }));
  } catch { /* storage full or off: the copy in memory still works */ }
}

export function hapusLanjut(uid: string, toko: string, id: string): void {
  try { sessionStorage.removeItem(awalan(uid, toko) + id); } catch { /* nothing was kept */ }
}

// The keys whose cart was handed to a Kasir on this device, the newest last. The browser copies sessionStorage into a duplicated tab, and may
// restore an older copy after a crash: without this list the same stored answer could bring the same cart a second time.
const MASUK = "pos:ditahan-masuk";
const MASUK_MAKS = 100;
function sudahMasuk(): string[] {
  try {
    const x: unknown = JSON.parse(localStorage.getItem(MASUK) ?? "null");
    return Array.isArray(x) ? x.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}
/** Notes that the cart of this key is handed to Kasir now; false = it was handed over before (in another copy of this tab), so not again. */
export function catatMasuk(kunci: string): boolean {
  const ada = sudahMasuk();
  if (ada.includes(kunci)) return false;
  try { localStorage.setItem(MASUK, JSON.stringify([...ada, kunci].slice(-MASUK_MAKS))); } catch { /* as without the list */ }
  return true;
}
