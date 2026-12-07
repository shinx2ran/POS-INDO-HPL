// The device copy (8.5.1/8.5.2): full load, KatalogKasirSejak refresh with the overlap, reload after 12 h,
// the other store's copy deleted at sign-in, search over every selling store.
import { describe, expect, it } from "vitest";
import { Katalog, PenyimpanMemori } from "../src/data/katalog.ts";
import { CV, palsuMasuk, TOKO2 } from "./bantu.ts";

function buat(a: Awaited<ReturnType<typeof palsuMasuk>>, jam: { t: number }, penyimpan = new PenyimpanMemori()) {
  return new Katalog(a, { projek: "uji", versiApp: "1", penyimpan, jam: () => jam.t, jadwal: (f) => f() });
}

describe("Katalog", () => {
  it("loads a store, searches it and refreshes prices with KatalogKasirSejak", async () => {
    const a = await palsuMasuk();
    const jam = { t: 1_000_000 };
    const k = buat(a, jam);
    let panggil = 0;
    const asli = a.katalogKasirSejak.bind(a);
    a.katalogKasirSejak = async (...x) => { panggil++; return asli(...x); };
    await k.pastikan(CV);
    const hasil = k.indeksCari.cari("hpl putih");
    expect(hasil.hasil[0]?.item.kode).toBe("HPL-0001");
    a.ubahHarga("HPL-0001", 190_000);
    jam.t += 60_000;
    await k.pastikan(CV);
    expect(panggil).toBe(1);
    expect(k.satuan(hasil.hasil[0]!.item.id)[0]!.hargaStandar).toBe(190_000);
    expect(k.umur(CV)).toBe(0);
  });

  it("reloads fully after 12 hours and keeps the copy in storage per project and store", async () => {
    const a = await palsuMasuk();
    const jam = { t: 0 };
    const simpan = new PenyimpanMemori();
    const k = buat(a, jam, simpan);
    await k.pastikan(CV);
    expect(await simpan.daftar()).toEqual([`uji:${CV}`]);
    let penuh = 0;
    const asli = a.katalogKasir.bind(a);
    a.katalogKasir = async (...x) => { penuh++; return asli(...x); };
    jam.t = 12 * 3_600_000;
    await k.pastikan(CV);
    expect(penuh).toBe(1);
  });

  it("deletes copies of stores the user is no longer a member of", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    const simpan = new PenyimpanMemori();
    const k = buat(a, { t: 0 }, simpan);
    await k.pastikan(CV);
    await k.pastikan(TOKO2);
    await k.bersihkan([CV]);
    expect(await simpan.daftar()).toEqual([`uji:${CV}`]);
    expect(k.adaSalinan(TOKO2)).toBe(false);
  });
});
