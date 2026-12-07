// smoke (temporary)
import fs from "node:fs";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { CV, KASIR, PEMILIK, aksi, aksiOk, isiUji } from "./isi-uji.ts";
import { SUP, muatanFikstur4, o1, siapkanBeli } from "./beli-bantu.ts";

let db: DbUji;
let k: pg.Client;
beforeAll(async () => {
  db = await isiUji("pembelian");
  k = db.klien;
  await siapkanBeli(k);
});
afterAll(async () => {
  await db?.tutup();
});

describe("smoke", () => {
  it("runs", async () => {
    const j = await aksiOk(k, PEMILIK, CV, "simpan_pembelian", muatanFikstur4(), o1);
    fs.appendFileSync("/tmp/claude-0/s/762637706252/scratchpad/smoke.json", JSON.stringify(j, null, 1) + "\n");
    const b = j.data.pembelian.baris.map((x: { id: string }) => x.id);
    const o = await aksi(k, PEMILIK, CV, "simpan_pembagian_ongkir", { versi: 1, supplier_id: SUP.eks, nomor_tagihan: "EKS-1",
      tanggal_tagihan: "2027-01-05", jumlah: 4_921_500, cara_bayar: "tempo", baris_pembelian_id: b }, o1);
    fs.appendFileSync("/tmp/claude-0/s/762637706252/scratchpad/smoke.json", JSON.stringify(o, null, 1) + "\n");
    await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 50_000_000 }, o1);
    const p = await aksi(k, PEMILIK, CV, "bayar_supplier", { versi: 1, supplier_id: SUP.pkp, tempat: "laci", jumlah: 1_000_000,
      alokasi: [{ pembelian_id: j.data.pembelian.id, jumlah: 1_000_000 }] }, o1);
    fs.appendFileSync("/tmp/claude-0/s/762637706252/scratchpad/smoke.json", JSON.stringify(p, null, 1) + "\n");
    expect(p.ok).toBe(true);
  });
});
