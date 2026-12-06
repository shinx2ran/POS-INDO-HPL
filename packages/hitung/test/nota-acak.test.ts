// 5,000 seeded random notas (spec 10.1 nota-acak.test.ts). Writes test/nota-acak.json (spec 10.1) as a
// report; db/tests/hitung-silang.test.ts regenerates the same 5,000 cases from the seed and does not
// read the file, so test:db never depends on test:hitung having run.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { hitungNota, pecahPpn } from "../src/index.ts";
import { daftarNotaAcak } from "./acak.ts";

const BERKAS = path.join(path.dirname(fileURLToPath(import.meta.url)), "nota-acak.json");

describe("nota acak (mulberry32(20261206), 5,000 notas)", () => {
  const masukan = daftarNotaAcak(5000);

  it("the generator covers both jenis, both orders, both bases, PKP true and false, discount and ongkir", () => {
    const ada = (f: (m: (typeof masukan)[number]) => boolean) => masukan.some(f);
    expect(ada((m) => m.jenis_nota === "eceran") && ada((m) => m.jenis_nota === "faktur_pajak")).toBe(true);
    expect(ada((m) => m.pajak.aturan_pembulatan === "urutan_brief") && ada((m) => m.pajak.aturan_pembulatan === "urutan_coretax")).toBe(true);
    expect(ada((m) => !m.pajak.pkp) && ada((m) => m.pajak.pkp)).toBe(true);
    expect(ada((m) => m.diskon > 0) && ada((m) => m.ongkir > 0) && ada((m) => m.baris.some((b) => b.qty.includes(".")))).toBe(true);
  });

  it("identities on every line and on the nota; Σ jumlah = total; Σ diskon_bagian = diskon; Eceran-on-total PPN", () => {
    const keluaran = masukan.map((m) => {
      const h = hitungNota(m);
      let jumlah = 0, diskon = 0, hj = 0, dpp = 0, ppn = 0, pb = 0;
      for (const b of h.baris) {
        expect(b.harga_jual + b.ppn + b.pembulatan).toBe(b.jumlah);
        expect(b.jumlah).toBe(b.bruto - b.diskon_bagian);
        expect(b.harga_jual).toBeGreaterThanOrEqual(0);
        expect(b.dpp_nilai_lain).toBeGreaterThanOrEqual(0);
        expect(b.ppn).toBeGreaterThanOrEqual(0);
        jumlah += b.jumlah;
        diskon += b.diskon_bagian;
        hj += b.harga_jual;
        dpp += b.dpp_nilai_lain;
        ppn += b.ppn;
        pb += b.pembulatan;
      }
      expect(jumlah).toBe(h.total);
      expect(diskon).toBe(m.diskon);
      expect([hj, dpp, ppn, pb]).toEqual([h.harga_jual, h.dpp_nilai_lain, h.ppn, h.pembulatan]);
      expect(h.harga_jual + h.ppn + h.pembulatan).toBe(h.total);
      expect(h.total).toBe(h.subtotal - h.diskon + h.ongkir);
      expect(h.baris.length).toBe(m.baris.length + (m.ongkir > 0 ? 1 : 0));
      const dasar = m.jenis_nota === "faktur_pajak" ? m.pajak.dasar_ppn_faktur : m.pajak.dasar_ppn_eceran;
      if (dasar === "total") {
        expect(pecahPpn(h.total, m.pajak)).toEqual({
          harga_jual: h.harga_jual, dpp_nilai_lain: h.dpp_nilai_lain, ppn: h.ppn, pembulatan: h.pembulatan,
        });
      } else {
        for (const b of h.baris) {
          expect(pecahPpn(b.jumlah, m.pajak)).toEqual({
            harga_jual: b.harga_jual, dpp_nilai_lain: b.dpp_nilai_lain, ppn: b.ppn, pembulatan: b.pembulatan,
          });
        }
      }
      return { masukan: m, hasil: h };
    });
    const sementara = `${BERKAS}.${process.pid}.tmp`; // atomic: temp file, then rename
    fs.writeFileSync(sementara, JSON.stringify({ benih: 20261206, jumlah: keluaran.length, kasus: keluaran }) + "\n");
    fs.renameSync(sementara, BERKAS);
  });
});
