// [rev 3.56] What the count-link phone page sends so that each row gets the time it was really counted (4.9 kirim_hitung
// step 4, "Sales between the area times"): two rows of one item, unit and area in one send (the chat's "Tambah": each
// part with its own time), a row dated by its chat message, and a row whose clock offset is not the one sent.
// Every name and figure is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { CV, KASIR, aksi, aksiOk, isiUji } from "./isi-uji.ts";
import { isiStok, simpanNota } from "./jual-bantu.ts";
import { barangBaru } from "./beli-bantu.ts";
import { bacaView, muatOk, muatanStok } from "./saldo-bantu.ts";
import { type BarisKirim, PONSEL1, WIB, buatTautanOk, buka, mulaiOk, pada, setujui, stok, tutup } from "./opname-bantu.ts";

let db: DbUji;
let k: pg.Client;
type B = { id: string; sj: string };

beforeAll(async () => {
  db = await isiUji("hitung_ponsel_bagian");
  k = db.klien;
  await muatOk(k, CV, muatanStok([{ kode: "UJI-TRP9", qty: "20", biaya: 150000 }]));
  await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 500000 }, pada("07:00"));
}, 240_000);
afterAll(async () => {
  await db?.tutup();
});

const barang = async (qty: string): Promise<B> => {
  const b = await barangBaru(k, CV, { harga: 20000 });
  await isiStok(k, CV, b.id, qty, 10000);
  return b;
};
const jual = async (b: B, qty: string, jam: string) => {
  const j = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: b.id, satuan_jual_id: b.sj, qty }] }, pada(jam));
  expect(j.ok, JSON.stringify(j)).toBe(true);
};
const baris = (b: B, qty: string, ketik: string): BarisKirim => ({ barang_id: b.id, satuan_jual_id: b.sj, qty, area: "R1", diketik_pada: ketik });
const mulaiTautan = async (jam: string) => {
  const op = await mulaiOk(k, CV, { area: ["R1"] }, pada(jam));
  const l = await buatTautanOk(k, CV, op, { area: ["R1"] }, pada(jam));
  expect((await buka(k, CV, l, pada(jam))).ok).toBe(true);
  return { op, l };
};
const kirim = async (l: string, tiba: string, rows: BarisKirim[], selisih_jam_ms = 0) => {
  const j = await aksi(k, `tautan:${l}`, CV, "kirim_hitung",
    { versi: 1, tautan_hitung_id: l, perangkat_hash: PONSEL1, baris: rows, waktu_kirim_ponsel: WIB(tiba), selisih_jam_ms }, { jalur: "T", ...pada(tiba) });
  expect(j, JSON.stringify(j)).toMatchObject({ ok: true, peringatan: [], data: { jumlah_baris: rows.length } });
};
/** The item's review line after closing, then the approval's list of items sold in between, then the stock. */
const selesaikan = async (op: string, b: B, jamTutup: string, jamSetuju: string) => {
  expect((await tutup(k, CV, op, pada(jamTutup))).ok).toBe(true);
  const t = (await bacaView(k, "VTinjauOpname", "stok_opname_id = $1", [op])).filter((x) => x.barang_id === b.id);
  expect(t).toHaveLength(1);
  const s = await setujui(k, CV, op, pada(jamSetuju));
  expect(s.ok, JSON.stringify(s)).toBe(true);
  return { waktu: new Date(t[0]!.waktu_acuan as string).toISOString(), hitung: t[0]!.qty_hitung, sistem: t[0]!.qty_sistem_saat_itu, selisih: t[0]!.selisih,
    antara: t[0]!.terjual_di_antara, antaraSetuju: (s.data.terjual_di_antara as { barang_id: string; qty: string }[]).map((x) => [x.barang_id === b.id, x.qty]),
    disesuaikan: t[0]!.waktu_disesuaikan, stok: await stok(k, b.id) };
};

describe("two rows of one item, unit and area in one send (Tambah)", () => {
  it("books 12: 10 typed 16:10, 3 sold 16:20, 2 more typed 16:50: accepted, summed to 12, and flagged as sold in between", async () => {
    const p = await barang("12");
    const { op, l } = await mulaiTautan("16:00");
    await jual(p, "3", "16:20");
    await kirim(l, "17:00", [baris(p, "10", WIB("16:10")), baris(p, "2", WIB("16:50"))]);
    // compared at the later time (spec 4.9), so the difference is +3; the flag is what tells the owner to look
    expect(await selesaikan(op, p, "17:10", "17:11")).toEqual({ waktu: WIB("16:50"), hitung: "12.000", sistem: "9.000", selisih: "3.000",
      antara: "3.000", antaraSetuju: [[true, "3.000"]], disesuaikan: false, stok: "12.000" });
  });

  it("nothing sold in between: the same sum, no difference and no flag", async () => {
    const p = await barang("12");
    const { op, l } = await mulaiTautan("17:20");
    await jual(p, "3", "17:55");
    await kirim(l, "18:00", [baris(p, "10", WIB("17:30")), baris(p, "2", WIB("17:50"))]);
    expect(await selesaikan(op, p, "18:10", "18:11")).toEqual({ waktu: WIB("17:50"), hitung: "12.000", sistem: "12.000", selisih: "0.000",
      antara: null, antaraSetuju: [], disesuaikan: false, stok: "9.000" });
  });
});

describe("a row carries its own time", () => {
  it("a chat line of 10 written 08:30, 3 sold 08:50, the card tapped 09:10 and sent 09:12: dated 08:30, difference 0, stock 7", async () => {
    const p = await barang("10");
    const { op, l } = await mulaiTautan("08:00");
    await jual(p, "3", "08:50");
    await kirim(l, "09:12", [baris(p, "10", WIB("08:30"))]);
    expect(await selesaikan(op, p, "09:20", "09:21")).toMatchObject({ waktu: WIB("08:30"), sistem: "10.000", selisih: "0.000", antara: null, stok: "7.000" });
  });

  it("a phone 60 minutes slow, 3 of 10 sold 10:30, 7 typed 11:00 (phone 10:00), the clock corrected: row 11:00 with offset 0, stock 7", async () => {
    const p = await barang("10");
    const { op, l } = await mulaiTautan("10:05");
    await jual(p, "3", "10:30");
    await kirim(l, "11:20", [baris(p, "7", WIB("11:00"))], 0);
    expect(await selesaikan(op, p, "11:30", "11:31")).toMatchObject({ waktu: WIB("11:00"), sistem: "7.000", selisih: "0.000", stok: "7.000" });
  });

  it("the other way round: 7 typed 12:30 on a right clock, then the phone goes 60 minutes slow: row 11:30 with offset 60 minutes, stock 7", async () => {
    const p = await barang("10");
    const { op, l } = await mulaiTautan("12:00");
    await jual(p, "3", "12:10");
    await kirim(l, "12:50", [baris(p, "7", WIB("11:30"))], 60 * 60_000);
    expect(await selesaikan(op, p, "12:55", "12:56")).toMatchObject({ waktu: WIB("12:30"), sistem: "7.000", selisih: "0.000", stok: "7.000" });
  });
});
