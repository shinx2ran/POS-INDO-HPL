// The customer form's device-side checks and payloads (data/pelanggan-form.ts): the strict limit and days parsing, the simpan_pelanggan payload (a new
// customer sends what it has, an existing one only what changed) and the simpan_syarat_pelanggan payload (the whole row). All names are invented.
import { describe, expect, it } from "vitest";
import type { PelangganToko } from "../src/data/jenis.ts";
import { bacaHari, bacaLimit, formBaru, formDari, formSyaratDari, muatanPelanggan, muatanSyarat, teksLimit } from "../src/data/pelanggan-form.ts";

const ID = "0c0f0000-0000-4000-8000-c00000000001";
const baris = (p: Partial<PelangganToko> = {}): PelangganToko => ({
  tokoId: "t", pelangganId: ID, kode: "UJI-1", nama: "Pak Uji", telepon: "0800-1", alamat: "Jl. Uji 1", jenis: "tukang", orangBadan: "orang_pribadi", jenisIdentitas: null,
  identitasAkhir: null, identitasLengkap: false, jenisNotaBiasa: "eceran", terimaKomisi: false, catatanKasir: null, aktif: true, tingkatHarga: "standar", tempoAktif: false,
  limitTempo: null, lamaTempoHari: null, saldoTempo: 0, saldoLewat: 0, ...p,
});

describe("bacaLimit: whole rupiah only", () => {
  it("reads digits, thousand dots and an optional Rp in front; empty is no limit; 0 is allowed", () => {
    expect(bacaLimit("")).toBeNull();
    expect(bacaLimit("   ")).toBeNull();
    expect(bacaLimit("0")).toBe(0);
    expect(bacaLimit("5000000")).toBe(5_000_000);
    expect(bacaLimit("5.000.000")).toBe(5_000_000);
    expect(bacaLimit("Rp 5.000.000")).toBe(5_000_000);
    expect(bacaLimit("9000000000000")).toBe(9_000_000_000_000);
  });
  it.each(["Rp", "rp.", ".", "1.5", "1,5", "5.000,00", "1.00.000", "1.0000", "01", "-1", "abc", "5 juta", "9000000000001", "99999999999999", "1e6", "０"])("rejects %j", (t) => {
    expect(bacaLimit(t)).toBe("salah");
  });
  it("shows a limit with thousand dots", () => {
    expect(teksLimit(5_000_000)).toBe("5.000.000");
    expect(teksLimit(0)).toBe("0");
    expect(teksLimit(null)).toBe("");
  });
});

describe("bacaHari: 1 to 365", () => {
  it("reads whole days; empty is none", () => {
    expect(bacaHari("")).toBeNull();
    expect(bacaHari("1")).toBe(1);
    expect(bacaHari("365")).toBe(365);
  });
  it.each(["0", "366", "-5", "1,5", "1.5", "07", "abc", "30 hari", "1000"])("rejects %j", (t) => {
    expect(bacaHari(t)).toBe("salah");
  });
});

describe("muatanPelanggan", () => {
  it("a new customer sends what it has and leaves the defaults out", () => {
    const f = { ...formBaru(), kode: " UJI-2 ", nama: "Bu Uji", telepon: "0800-2" };
    expect(muatanPelanggan(f)).toEqual({ muatan: { versi: 1, pelanggan: { id: null, kode: "UJI-2", nama: "Bu Uji", jenis: "langganan", orang_badan: "orang_pribadi", telepon: "0800-2" } }, masalah: null });
  });
  it("a new customer needs a valid kode and a name", () => {
    expect(muatanPelanggan({ ...formBaru(), nama: "Bu Uji" }).muatan).toBeNull();
    expect(muatanPelanggan({ ...formBaru(), kode: "A B", nama: "Bu Uji" }).muatan).toBeNull();
    expect(muatanPelanggan({ ...formBaru(), kode: "A".repeat(21), nama: "Bu Uji" }).muatan).toBeNull();
    expect(muatanPelanggan({ ...formBaru(), kode: "UJI-3", nama: "  " }).masalah).toMatch(/Nama pelanggan wajib/);
  });
  it("sends the identity, faktur and komisi of a new customer", () => {
    const f = { ...formBaru(), kode: "UJI-4", nama: "PT Uji", alamat: "Jl. Uji 4", jenisIdentitas: "npwp", nomorIdentitas: "0123456789012345", jenisNotaBiasa: "faktur_pajak" as const, terimaKomisi: true };
    expect(muatanPelanggan(f).muatan).toEqual({ versi: 1, pelanggan: {
      id: null, kode: "UJI-4", nama: "PT Uji", jenis: "langganan", orang_badan: "orang_pribadi", alamat: "Jl. Uji 4", jenis_identitas: "npwp", nomor_identitas: "0123456789012345",
      jenis_nota_biasa: "faktur_pajak", terima_komisi: true } });
  });
  it("checks the identity number as typed", () => {
    const f = { ...formBaru(), kode: "UJI-5", nama: "Bu Uji" };
    expect(muatanPelanggan({ ...f, nomorIdentitas: "123" }).masalah).toMatch(/Pilih jenis identitas/);
    expect(muatanPelanggan({ ...f, jenisIdentitas: "nik", nomorIdentitas: "123" }).masalah).toMatch(/16 angka/);
    expect(muatanPelanggan({ ...f, jenisIdentitas: "paspor", nomorIdentitas: "X123" }).muatan).not.toBeNull();
  });
  it("an existing customer sends only what changed, never its kode, and says so when nothing changed", () => {
    const f = formDari(baris());
    expect(muatanPelanggan(f)).toEqual({ muatan: null, masalah: "Tidak ada yang berubah" });
    expect(muatanPelanggan({ ...f, nama: "Pak Uji Baru" }).muatan).toEqual({ versi: 1, pelanggan: { id: ID, nama: "Pak Uji Baru" } });
    expect(muatanPelanggan({ ...f, telepon: "0800-9", catatan: "bayar tunai" }).muatan).toEqual({ versi: 1, pelanggan: { id: ID, telepon: "0800-9", catatan_kasir: "bayar tunai" } });
    expect(muatanPelanggan({ ...f, aktif: false }).muatan).toEqual({ versi: 1, pelanggan: { id: ID, aktif: false } });
  });
  it("a cleared text is null; clearing the identity type clears the number too", () => {
    const f = formDari(baris({ jenisIdentitas: "paspor", identitasAkhir: "1234" }));
    expect(muatanPelanggan({ ...f, telepon: "" }).muatan).toEqual({ versi: 1, pelanggan: { id: ID, telepon: null } });
    expect(muatanPelanggan({ ...f, jenisIdentitas: "" }).muatan).toEqual({ versi: 1, pelanggan: { id: ID, jenis_identitas: null, nomor_identitas: null } });
  });
  it("an existing customer's number box starts empty: empty is not changed, typed is sent", () => {
    const f = formDari(baris({ jenisIdentitas: "npwp", identitasAkhir: "2345", identitasLengkap: true }));
    expect(f.nomorIdentitas).toBe("");
    expect(muatanPelanggan(f).muatan).toBeNull();
    expect(muatanPelanggan({ ...f, nomorIdentitas: "0123456789012399" }).muatan).toEqual({ versi: 1, pelanggan: { id: ID, nomor_identitas: "0123456789012399" } });
  });
});

describe("muatanSyarat: the whole row", () => {
  const f0 = formSyaratDari(baris({ tingkatHarga: "tukang", tempoAktif: true, limitTempo: 5_000_000, lamaTempoHari: 30 }));
  it("starts from the stored terms and says so when nothing changed", () => {
    expect(f0).toMatchObject({ tingkat: "tukang", tempoBoleh: true, limit: "5.000.000", hari: "30" });
    expect(muatanSyarat(f0)).toEqual({ muatan: null, masalah: "Tidak ada yang berubah" });
  });
  it("sends all four keys, the limit as a number", () => {
    expect(muatanSyarat({ ...f0, tingkat: "langganan", limit: "Rp 7.500.000" }).muatan).toEqual({
      versi: 1, pelanggan_id: ID, tingkat_harga: "langganan", tempo_boleh: true, limit_tempo: 7_500_000, lama_tempo_hari: 30 });
    expect(muatanSyarat({ ...f0, tempoBoleh: false, limit: "", hari: "" }).muatan).toEqual({
      versi: 1, pelanggan_id: ID, tingkat_harga: "tukang", tempo_boleh: false, limit_tempo: null, lama_tempo_hari: null });
  });
  it("refuses an invalid limit or days before anything is sent", () => {
    for (const limit of ["Rp", "1,5", "1.5", "-1", "5 juta"]) expect(muatanSyarat({ ...f0, limit }).muatan).toBeNull();
    expect(muatanSyarat({ ...f0, limit: "1.5" }).masalah).toMatch(/Limit tempo/);
    for (const hari of ["0", "366", "1,5"]) expect(muatanSyarat({ ...f0, hari }).masalah).toMatch(/Lama tempo/);
  });
  it("a customer with no terms row reads as Standar without tempo", () => {
    expect(formSyaratDari(baris({ tingkatHarga: null }))).toMatchObject({ tingkat: "standar", tempoBoleh: false, limit: "", hari: "" });
  });
});
