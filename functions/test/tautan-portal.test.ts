// The production portal of the count-link function (spec 7.6; decision 256): the mapping of the answer of
// DaftarBarangTautan to the page's item list, run on a fake executeQuery answer (no database, no Firebase).
// Every name is invented.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

const eksekusi = vi.fn();
vi.mock("firebase-admin/app", () => ({ getApps: () => [{}], initializeApp: () => ({}) }));
vi.mock("firebase-admin/data-connect", () => ({ getDataConnect: () => ({ executeQuery: eksekusi }) }));

const { portalDataConnectTautan } = await import("../src/tautan-hitung.ts");

const AKAR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const baris = (o: Record<string, unknown>) => ({
  id: "b-1", kode: "HPL-1", nama: "HPL Contoh", kategori: "HPL", qtyPecahanBoleh: false,
  satuanJuals_on_barang: [{ id: "s-1", satuan: "lembar", isi: "1" }], barangToqoos_on_barang: [], ...o,
});

describe("portalDataConnectTautan.daftarBarangTautan", () => {
  it("joins the old Toqoo names, is null when there are none, and carries pecahan_boleh true or false", async () => {
    eksekusi.mockResolvedValueOnce({ data: { barangs: [
      baris({ id: "b-1", qtyPecahanBoleh: true, barangToqoos_on_barang: [{ namaToqoo: "HPL LAMA A" }, { namaToqoo: "HPL LAMA B" }] }),
      baris({ id: "b-2", qtyPecahanBoleh: false, barangToqoos_on_barang: [] }),
      baris({ id: "b-3", qtyPecahanBoleh: false, barangToqoos_on_barang: [{ namaToqoo: "SATU NAMA" }] }),
    ] } });
    const r = await portalDataConnectTautan().daftarBarangTautan("toko-1");
    expect(eksekusi).toHaveBeenLastCalledWith("DaftarBarangTautan", { toko: "toko-1" });
    expect(r.map((b) => [b.barang_id, b.nama_toqoo, b.pecahan_boleh])).toEqual([
      ["b-1", "HPL LAMA A, HPL LAMA B", true], ["b-2", null, false], ["b-3", "SATU NAMA", false],
    ]);
    expect(r[0]!.satuan).toEqual([{ satuan_jual_id: "s-1", satuan: "lembar", isi: 1 }]);
  });

  it("an old-name row whose name is still NULL (not loaded yet) adds nothing: no stray separator, null when only such rows", async () => {
    eksekusi.mockResolvedValueOnce({ data: { barangs: [
      baris({ id: "b-1", barangToqoos_on_barang: [{ namaToqoo: null }, { namaToqoo: "NAMA LAMA" }, { namaToqoo: "  " }] }),
      baris({ id: "b-2", barangToqoos_on_barang: [{ namaToqoo: null }] }),
    ] } });
    const r = await portalDataConnectTautan().daftarBarangTautan("toko-1");
    expect(r.map((b) => b.nama_toqoo)).toEqual(["NAMA LAMA", null]);
  });

  it("a flag that is not exactly true is false", async () => {
    eksekusi.mockResolvedValueOnce({ data: { barangs: [baris({ qtyPecahanBoleh: undefined })] } });
    expect((await portalDataConnectTautan().daftarBarangTautan("toko-1"))[0]!.pecahan_boleh).toBe(false);
  });

  it("the operation asks for the old names in a fixed order", () => {
    const gql = fs.readFileSync(path.join(AKAR, "dataconnect", "connector", "server.gql"), "utf8");
    const blok = gql.slice(gql.indexOf("query DaftarBarangTautan("));
    expect(blok.slice(0, blok.indexOf("\n}"))).toContain("barangToqoos_on_barang(orderBy: [{ namaToqoo: ASC }]");
  });
});
