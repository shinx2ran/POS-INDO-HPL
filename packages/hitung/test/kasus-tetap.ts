// Fixed expected values for hitung_nota / hitung_pembelian, shared by the TS tests (pengaturan.test.ts,
// pembelian.test.ts) and the SQL tests (db/tests/hitung.test.ts). The expected outputs were computed by an
// independent integer model of spec 3.2-3.5 and 3.7 (Python, not this package), then pasted here as
// literals, so neither side can drift with the other. They cover what the identity and parity tests do
// not pin down: non-default tarif_ppn_bp / dpp_pembilang / dpp_penyebut, 'total' on a Faktur, a cart in
// which the discount leftover moves the largest line (3.3 carry target = largest jumlah, not largest
// bruto), fixture 4 in the brief order, and fractional sale quantities (spec 2.1 rule 7, rev 3.4: 0.5 m ×
// 8,500 and 0.7 m × 12,345, alone and with a discount, freight and a whole line, in both orders).
import type { HasilHitungNota, MasukanHitungNota } from "../src/nota.ts";
import type { HasilHitungPembelian, MasukanHitungPembelian } from "../src/pembelian.ts";

export const KASUS_NOTA_TETAP: [string, MasukanHitungNota, HasilHitungNota][] = [
  [
    "tarif 1100 N/D 1/1 faktur_pajak",
    { pajak: { pkp: true, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 1100, dpp_pembilang: 1, dpp_penyebut: 1, dasar_ppn_faktur: "per_baris", dasar_ppn_eceran: "total" }, jenis_nota: "faktur_pajak", baris: [{ qty: "3", harga_satuan: 1_607_000 }, { qty: "2.5", harga_satuan: 5000 }, { qty: "1", harga_satuan: 4999 }], diskon: 12_345, ongkir: 75_000 },
    {
      subtotal: 4_838_499, diskon: 12_345, ongkir: 75_000, total: 4_901_154, harga_jual: 4_415_454, dpp_nilai_lain: 4_415_454, ppn: 485_700, pembulatan: 0,
      baris: [
        { no_baris: 1, jenis_baris: "barang", qty: "3.000", harga_satuan: 1_607_000, bruto: 4_821_000, diskon_bagian: 12_302, jumlah: 4_808_698, harga_jual: 4_332_160, dpp_nilai_lain: 4_332_160, ppn: 476_538, pembulatan: 0 },
        { no_baris: 2, jenis_baris: "barang", qty: "2.500", harga_satuan: 5000, bruto: 12_500, diskon_bagian: 31, jumlah: 12_469, harga_jual: 11_233, dpp_nilai_lain: 11_233, ppn: 1236, pembulatan: 0 },
        { no_baris: 3, jenis_baris: "barang", qty: "1.000", harga_satuan: 4999, bruto: 4999, diskon_bagian: 12, jumlah: 4987, harga_jual: 4493, dpp_nilai_lain: 4493, ppn: 494, pembulatan: 0 },
        { no_baris: 4, jenis_baris: "ongkir", qty: "1.000", harga_satuan: 75_000, bruto: 75_000, diskon_bagian: 0, jumlah: 75_000, harga_jual: 67_568, dpp_nilai_lain: 67_568, ppn: 7432, pembulatan: 0 },
      ],
    },
  ],
  [
    "tarif 1100 N/D 1/1 eceran",
    { pajak: { pkp: true, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 1100, dpp_pembilang: 1, dpp_penyebut: 1, dasar_ppn_faktur: "per_baris", dasar_ppn_eceran: "total" }, jenis_nota: "eceran", baris: [{ qty: "3", harga_satuan: 1_607_000 }, { qty: "2.5", harga_satuan: 5000 }, { qty: "1", harga_satuan: 4999 }], diskon: 12_345, ongkir: 75_000 },
    {
      subtotal: 4_838_499, diskon: 12_345, ongkir: 75_000, total: 4_901_154, harga_jual: 4_415_454, dpp_nilai_lain: 4_415_454, ppn: 485_700, pembulatan: 0,
      baris: [
        { no_baris: 1, jenis_baris: "barang", qty: "3.000", harga_satuan: 1_607_000, bruto: 4_821_000, diskon_bagian: 12_302, jumlah: 4_808_698, harga_jual: 4_332_160, dpp_nilai_lain: 4_332_160, ppn: 476_538, pembulatan: 0 },
        { no_baris: 2, jenis_baris: "barang", qty: "2.500", harga_satuan: 5000, bruto: 12_500, diskon_bagian: 31, jumlah: 12_469, harga_jual: 11_233, dpp_nilai_lain: 11_233, ppn: 1236, pembulatan: 0 },
        { no_baris: 3, jenis_baris: "barang", qty: "1.000", harga_satuan: 4999, bruto: 4999, diskon_bagian: 12, jumlah: 4987, harga_jual: 4493, dpp_nilai_lain: 4493, ppn: 494, pembulatan: 0 },
        { no_baris: 4, jenis_baris: "ongkir", qty: "1.000", harga_satuan: 75_000, bruto: 75_000, diskon_bagian: 0, jumlah: 75_000, harga_jual: 67_568, dpp_nilai_lain: 67_568, ppn: 7432, pembulatan: 0 },
      ],
    },
  ],
  [
    "tarif 777 N/D 7/13 brief faktur total",
    { pajak: { pkp: true, aturan_pembulatan: "urutan_brief", tarif_ppn_bp: 777, dpp_pembilang: 7, dpp_penyebut: 13, dasar_ppn_faktur: "total", dasar_ppn_eceran: "total" }, jenis_nota: "faktur_pajak", baris: [{ qty: "1.005", harga_satuan: 999 }, { qty: "7", harga_satuan: 123_457 }], diskon: 0, ongkir: 1 },
    {
      subtotal: 865_203, diskon: 0, ongkir: 1, total: 865_204, harga_jual: 830_459, dpp_nilai_lain: 447_170, ppn: 34_745, pembulatan: 0,
      baris: [
        { no_baris: 1, jenis_baris: "barang", qty: "1.005", harga_satuan: 999, bruto: 1004, diskon_bagian: 0, jumlah: 1004, harga_jual: 964, dpp_nilai_lain: 519, ppn: 40, pembulatan: 0 },
        { no_baris: 2, jenis_baris: "barang", qty: "7.000", harga_satuan: 123_457, bruto: 864_199, diskon_bagian: 0, jumlah: 864_199, harga_jual: 829_494, dpp_nilai_lain: 446_650, ppn: 34_705, pembulatan: 0 },
        { no_baris: 3, jenis_baris: "ongkir", qty: "1.000", harga_satuan: 1, bruto: 1, diskon_bagian: 0, jumlah: 1, harga_jual: 1, dpp_nilai_lain: 1, ppn: 0, pembulatan: 0 },
      ],
    },
  ],
  [
    "diskon memindah baris terbesar",
    { pajak: { pkp: true, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 1200, dpp_pembilang: 11, dpp_penyebut: 12, dasar_ppn_faktur: "per_baris", dasar_ppn_eceran: "total" }, jenis_nota: "eceran", baris: [{ qty: "1", harga_satuan: 100_001 }, { qty: "1", harga_satuan: 100_000 }], diskon: 4, ongkir: 0 },
    {
      subtotal: 200_001, diskon: 4, ongkir: 0, total: 199_997, harga_jual: 180_177, dpp_nilai_lain: 165_162, ppn: 19_819, pembulatan: 1,
      baris: [
        { no_baris: 1, jenis_baris: "barang", qty: "1.000", harga_satuan: 100_001, bruto: 100_001, diskon_bagian: 3, jumlah: 99_998, harga_jual: 90_088, dpp_nilai_lain: 82_581, ppn: 9910, pembulatan: 0 },
        { no_baris: 2, jenis_baris: "barang", qty: "1.000", harga_satuan: 100_000, bruto: 100_000, diskon_bagian: 1, jumlah: 99_999, harga_jual: 90_089, dpp_nilai_lain: 82_581, ppn: 9909, pembulatan: 1 },
      ],
    },
  ],
  [
    "meter pecahan 0.5 × 8,500 + 0.7 × 12,345 eceran",
    { pajak: { pkp: true, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 1200, dpp_pembilang: 11, dpp_penyebut: 12, dasar_ppn_faktur: "per_baris", dasar_ppn_eceran: "total" }, jenis_nota: "eceran", baris: [{ qty: "0.5", harga_satuan: 8500 }, { qty: "0.7", harga_satuan: 12_345 }], diskon: 0, ongkir: 0 },
    {
      subtotal: 12_892, diskon: 0, ongkir: 0, total: 12_892, harga_jual: 11_614, dpp_nilai_lain: 10_646, ppn: 1278, pembulatan: 0,
      baris: [
        { no_baris: 1, jenis_baris: "barang", qty: "0.500", harga_satuan: 8500, bruto: 4250, diskon_bagian: 0, jumlah: 4250, harga_jual: 3829, dpp_nilai_lain: 3510, ppn: 421, pembulatan: 0 },
        { no_baris: 2, jenis_baris: "barang", qty: "0.700", harga_satuan: 12_345, bruto: 8642, diskon_bagian: 0, jumlah: 8642, harga_jual: 7785, dpp_nilai_lain: 7136, ppn: 857, pembulatan: 0 },
      ],
    },
  ],
  [
    "meter pecahan 0.5 × 8,500 + 0.7 × 12,345 faktur_pajak",
    { pajak: { pkp: true, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 1200, dpp_pembilang: 11, dpp_penyebut: 12, dasar_ppn_faktur: "per_baris", dasar_ppn_eceran: "total" }, jenis_nota: "faktur_pajak", baris: [{ qty: "0.5", harga_satuan: 8500 }, { qty: "0.7", harga_satuan: 12_345 }], diskon: 0, ongkir: 0 },
    {
      subtotal: 12_892, diskon: 0, ongkir: 0, total: 12_892, harga_jual: 11_615, dpp_nilai_lain: 10_647, ppn: 1277, pembulatan: 0,
      baris: [
        { no_baris: 1, jenis_baris: "barang", qty: "0.500", harga_satuan: 8500, bruto: 4250, diskon_bagian: 0, jumlah: 4250, harga_jual: 3829, dpp_nilai_lain: 3510, ppn: 421, pembulatan: 0 },
        { no_baris: 2, jenis_baris: "barang", qty: "0.700", harga_satuan: 12_345, bruto: 8642, diskon_bagian: 0, jumlah: 8642, harga_jual: 7786, dpp_nilai_lain: 7137, ppn: 856, pembulatan: 0 },
      ],
    },
  ],
  [
    "meter pecahan, diskon, ongkir eceran",
    { pajak: { pkp: true, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 1200, dpp_pembilang: 11, dpp_penyebut: 12, dasar_ppn_faktur: "per_baris", dasar_ppn_eceran: "total" }, jenis_nota: "eceran", baris: [{ qty: "0.5", harga_satuan: 8500 }, { qty: "0.7", harga_satuan: 12_345 }, { qty: "2", harga_satuan: 150_000 }], diskon: 31_289, ongkir: 30_000 },
    {
      subtotal: 312_892, diskon: 31_289, ongkir: 30_000, total: 311_603, harga_jual: 280_723, dpp_nilai_lain: 257_329, ppn: 30_879, pembulatan: 1,
      baris: [
        { no_baris: 1, jenis_baris: "barang", qty: "0.500", harga_satuan: 8500, bruto: 4250, diskon_bagian: 424, jumlah: 3826, harga_jual: 3447, dpp_nilai_lain: 3160, ppn: 379, pembulatan: 0 },
        { no_baris: 2, jenis_baris: "barang", qty: "0.700", harga_satuan: 12_345, bruto: 8642, diskon_bagian: 864, jumlah: 7778, harga_jual: 7007, dpp_nilai_lain: 6423, ppn: 771, pembulatan: 0 },
        { no_baris: 3, jenis_baris: "barang", qty: "2.000", harga_satuan: 150_000, bruto: 300_000, diskon_bagian: 30_001, jumlah: 269_999, harga_jual: 243_242, dpp_nilai_lain: 222_971, ppn: 26_756, pembulatan: 1 },
        { no_baris: 4, jenis_baris: "ongkir", qty: "1.000", harga_satuan: 30_000, bruto: 30_000, diskon_bagian: 0, jumlah: 30_000, harga_jual: 27_027, dpp_nilai_lain: 24_775, ppn: 2973, pembulatan: 0 },
      ],
    },
  ],
  [
    "meter pecahan, diskon, ongkir faktur_pajak",
    { pajak: { pkp: true, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 1200, dpp_pembilang: 11, dpp_penyebut: 12, dasar_ppn_faktur: "per_baris", dasar_ppn_eceran: "total" }, jenis_nota: "faktur_pajak", baris: [{ qty: "0.5", harga_satuan: 8500 }, { qty: "0.7", harga_satuan: 12_345 }, { qty: "2", harga_satuan: 150_000 }], diskon: 31_289, ongkir: 30_000 },
    {
      subtotal: 312_892, diskon: 31_289, ongkir: 30_000, total: 311_603, harga_jual: 280_723, dpp_nilai_lain: 257_330, ppn: 30_880, pembulatan: 0,
      baris: [
        { no_baris: 1, jenis_baris: "barang", qty: "0.500", harga_satuan: 8500, bruto: 4250, diskon_bagian: 424, jumlah: 3826, harga_jual: 3447, dpp_nilai_lain: 3160, ppn: 379, pembulatan: 0 },
        { no_baris: 2, jenis_baris: "barang", qty: "0.700", harga_satuan: 12_345, bruto: 8642, diskon_bagian: 864, jumlah: 7778, harga_jual: 7007, dpp_nilai_lain: 6423, ppn: 771, pembulatan: 0 },
        { no_baris: 3, jenis_baris: "barang", qty: "2.000", harga_satuan: 150_000, bruto: 300_000, diskon_bagian: 30_001, jumlah: 269_999, harga_jual: 243_242, dpp_nilai_lain: 222_972, ppn: 26_757, pembulatan: 0 },
        { no_baris: 4, jenis_baris: "ongkir", qty: "1.000", harga_satuan: 30_000, bruto: 30_000, diskon_bagian: 0, jumlah: 30_000, harga_jual: 27_027, dpp_nilai_lain: 24_775, ppn: 2973, pembulatan: 0 },
      ],
    },
  ],
  [
    "meter pecahan, diskon, ongkir eceran urutan_brief",
    { pajak: { pkp: true, aturan_pembulatan: "urutan_brief", tarif_ppn_bp: 1200, dpp_pembilang: 11, dpp_penyebut: 12, dasar_ppn_faktur: "per_baris", dasar_ppn_eceran: "total" }, jenis_nota: "eceran", baris: [{ qty: "0.5", harga_satuan: 8500 }, { qty: "0.7", harga_satuan: 12_345 }, { qty: "2", harga_satuan: 150_000 }], diskon: 31_289, ongkir: 30_000 },
    {
      subtotal: 312_892, diskon: 31_289, ongkir: 30_000, total: 311_603, harga_jual: 280_723, dpp_nilai_lain: 257_329, ppn: 30_880, pembulatan: 0,
      baris: [
        { no_baris: 1, jenis_baris: "barang", qty: "0.500", harga_satuan: 8500, bruto: 4250, diskon_bagian: 424, jumlah: 3826, harga_jual: 3447, dpp_nilai_lain: 3160, ppn: 379, pembulatan: 0 },
        { no_baris: 2, jenis_baris: "barang", qty: "0.700", harga_satuan: 12_345, bruto: 8642, diskon_bagian: 864, jumlah: 7778, harga_jual: 7007, dpp_nilai_lain: 6423, ppn: 771, pembulatan: 0 },
        { no_baris: 3, jenis_baris: "barang", qty: "2.000", harga_satuan: 150_000, bruto: 300_000, diskon_bagian: 30_001, jumlah: 269_999, harga_jual: 243_242, dpp_nilai_lain: 222_971, ppn: 26_757, pembulatan: 0 },
        { no_baris: 4, jenis_baris: "ongkir", qty: "1.000", harga_satuan: 30_000, bruto: 30_000, diskon_bagian: 0, jumlah: 30_000, harga_jual: 27_027, dpp_nilai_lain: 24_775, ppn: 2973, pembulatan: 0 },
      ],
    },
  ],
];

export const KASUS_PEMBELIAN_TETAP: [string, MasukanHitungPembelian, HasilHitungPembelian][] = [
  [
    "fikstur 4 urutan_brief",
    { pajak: { pkp: true, aturan_pembulatan: "urutan_brief", tarif_ppn_bp: 1200, dpp_pembilang: 11, dpp_penyebut: 12 }, supplier_pkp: true, harga_termasuk_ppn: true, baris: [{ qty: "80", isi: "1", harga_satuan: 209_000 }, { qty: "100", isi: "1", harga_satuan: 181_000 }] },
    {
      ppn_dapat_dikreditkan: true, harga_jual: 31_369_369, dpp_nilai_lain: 28_755_255, ppn: 3_450_631, pembulatan_pajak: 0, total: 34_820_000, dasar_biaya: 31_369_369, nilai_stok: 31_369_340, pembulatan_nilai: 29,
      baris: [
        { no_baris: 1, qty: "80.000", isi: "1.000", qty_dasar: "80.000", harga_satuan: 209_000, jumlah: 16_720_000, harga_jual: 15_063_063, dpp_nilai_lain: 13_807_808, ppn: 1_656_937, pembulatan: 0, dasar_biaya: 15_063_063, biaya_satuan: 188_288, pembulatan_nilai: 23 },
        { no_baris: 2, qty: "100.000", isi: "1.000", qty_dasar: "100.000", harga_satuan: 181_000, jumlah: 18_100_000, harga_jual: 16_306_306, dpp_nilai_lain: 14_947_447, ppn: 1_793_694, pembulatan: 0, dasar_biaya: 16_306_306, biaya_satuan: 163_063, pembulatan_nilai: 6 },
      ],
    },
  ],
  [
    "tarif 1100 N/D 1/1 excl PPN",
    { pajak: { pkp: true, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 1100, dpp_pembilang: 1, dpp_penyebut: 1 }, supplier_pkp: true, harga_termasuk_ppn: false, baris: [{ qty: "3", isi: "12", harga_satuan: 100_001 }, { qty: "0.5", isi: "2", harga_satuan: 7 }] },
    {
      ppn_dapat_dikreditkan: true, harga_jual: 300_007, dpp_nilai_lain: 300_007, ppn: 33_000, pembulatan_pajak: 0, total: 333_007, dasar_biaya: 300_007, nilai_stok: 299_992, pembulatan_nilai: 15,
      baris: [
        { no_baris: 1, qty: "3.000", isi: "12.000", qty_dasar: "36.000", harga_satuan: 100_001, jumlah: 300_003, harga_jual: 300_003, dpp_nilai_lain: 300_003, ppn: 33_000, pembulatan: 0, dasar_biaya: 300_003, biaya_satuan: 8333, pembulatan_nilai: 15 },
        { no_baris: 2, qty: "0.500", isi: "2.000", qty_dasar: "1.000", harga_satuan: 7, jumlah: 4, harga_jual: 4, dpp_nilai_lain: 4, ppn: 0, pembulatan: 0, dasar_biaya: 4, biaya_satuan: 4, pembulatan_nilai: 0 },
      ],
    },
  ],
];
