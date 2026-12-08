// The pure page-motion rules: from/to path -> tab / push / pop / none.
import { describe, expect, it } from "vitest";
import { gerakAntara, gerakRiwayat, kedalaman } from "../src/komponen/gerak.ts";

describe("kedalaman", () => {
  it.each([
    ["/", 0], ["/kasir", 1], ["/riwayat", 1], ["/pembelian", 1], ["/pembelian/baru", 2], ["/pembelian/ongkir", 2],
    ["/pembelian/abc", 2], ["/pembelian/abc/koreksi", 3], ["/opname", 1], ["/opname/xyz", 2],
    ["/laporan", 1], ["/laporan/stok", 1], ["/stok/penyesuaian", 1],
  ])("%s is %i", (path, d) => expect(kedalaman(path)).toBe(d));
});

describe("gerakAntara", () => {
  it.each([
    ["/kasir", "/riwayat", "tab"],
    ["/riwayat", "/kasir", "tab"],
    ["/kasir", "/stok/penyesuaian", "tab"],
    ["/laporan", "/laporan/stok", "tab"],
    ["/laporan/stok", "/laporan/ppn", "tab"],
    ["/laporan/ppn", "/laporan", "tab"],
    ["/pembelian", "/pembelian/abc", "push"],
    ["/pembelian", "/pembelian/baru", "push"],
    ["/pembelian/abc", "/pembelian/abc/koreksi", "push"],
    ["/pembelian/baru", "/pembelian/ongkir", "push"],
    ["/opname", "/opname/xyz", "push"],
    ["/pembelian/abc", "/pembelian", "pop"],
    ["/pembelian/abc/koreksi", "/pembelian/abc", "pop"],
    ["/pembelian/abc/koreksi", "/pembelian", "pop"],
    ["/opname/xyz", "/opname", "pop"],
    ["/pembelian/abc", "/riwayat", "tab"],
    ["/pembelian/abc", "/kasir", "tab"],
    ["/kasir", "/kasir", "none"],
    ["/pembelian/", "/pembelian", "none"],
    ["/", "/kasir", "tab"],
    ["/riwayat", "/cetak", "none"],
    ["/kasir", "/cetak", "none"],
  ] as const)("%s -> %s is %s", (dari, ke, kind) => expect(gerakAntara(dari, ke)).toBe(kind));
});

describe("gerakRiwayat", () => {
  it("back replays the reverse of the step that led here", () => {
    expect(gerakRiwayat("/pembelian/abc", "/pembelian", "mundur")).toBe("pop");
    expect(gerakRiwayat("/pembelian", "/pembelian/abc", "mundur")).toBe("push");
    expect(gerakRiwayat("/riwayat", "/kasir", "mundur")).toBe("tab");
    expect(gerakRiwayat("/riwayat", "/cetak", "mundur")).toBe("none");
  });
  it("forward replays the step", () => {
    expect(gerakRiwayat("/pembelian", "/pembelian/abc", "maju")).toBe("push");
    expect(gerakRiwayat("/pembelian/abc", "/pembelian", "maju")).toBe("pop");
  });
});
