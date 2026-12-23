// [rev 3.56] The fake backend's simpan_pelanggan refuses switching off a customer who still owes, as _aksi_simpan_pelanggan does
// (PELANGGAN_MASIH_BERUTANG, no amount and no store in the answer). Every name is invented.
import { describe, expect, it } from "vitest";
import { type IndukPelanggan, jalankanPelanggan, type PelangganPalsu } from "../src/data/palsu-pelanggan.ts";
import { type Ctx, Tolak } from "../src/data/palsu-dasar.ts";

const ID = "0c0f0000-0000-4000-8000-c000000000b1";
function siap(berutang: boolean, aktif = true) {
  const p: PelangganPalsu = {
    id: ID, kode: "P-UTG", nama: "Pak Uji Utang", alamat: null, telepon: null, jenis: "tukang", orangBadan: "orang_pribadi", jenisIdentitas: null, nomorIdentitas: null,
    jenisNotaBiasa: "eceran", terimaKomisi: false, catatanKasir: null, aktif, syarat: {},
  };
  const induk: IndukPelanggan = { pelanggan: [p], idBaru: () => "", toko: [], peranDi: () => "kasir", dibayarKomisi: () => false, masihBerutang: (id) => berutang && id === ID };
  const simpan = (lain: Record<string, unknown>): unknown => {
    try {
      jalankanPelanggan(induk, "simpan_pelanggan", { peran: "kasir", toko: "t" } as Ctx, { versi: 1, pelanggan: { id: ID, ...lain } });
      return "ok";
    } catch (e) {
      if (!(e instanceof Tolak)) throw e;
      return [e.kode, e.rincian ?? null];
    }
  };
  return { p, simpan };
}

describe("simpan_pelanggan of the fake backend: a customer who still owes", () => {
  it("cannot be switched off; other fields still save", () => {
    const { p, simpan } = siap(true);
    expect(simpan({ aktif: false })).toEqual(["PELANGGAN_MASIH_BERUTANG", null]);
    expect(p.aktif).toBe(true);
    expect(simpan({ telepon: "0812-0000-0011" })).toBe("ok");
  });
  it("without a debt it is switched off; one that is off already can be edited and switched on while he owes", () => {
    const tanpa = siap(false);
    expect([tanpa.simpan({ aktif: false }), tanpa.p.aktif]).toEqual(["ok", false]);
    const mati = siap(true, false);
    expect([mati.simpan({ aktif: false, telepon: "0812" }), mati.simpan({ aktif: true }), mati.p.aktif]).toEqual(["ok", "ok", true]);
  });
});
