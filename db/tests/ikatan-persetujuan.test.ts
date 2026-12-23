// An approval is bound to the entry it was asked for (spec 4.5 "Approval use" [rev 3.6], 2.3.24 "the nota
// concerned", rincian "what exactly is asked"; review of the cashier core): a Koreksi or Batalkan approval
// ends only its own nota, a cart approval limits the concession it names, a senior's own approval never
// lets money go back, and a Koreksi never makes an overdue tempo debt current. Every name here is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, PLG1, SENIOR, SJ, UMUM, W1, aksi, aksiOk, isiUji, kunciBaru } from "./isi-uji.ts";
import { type NotaUji, isiStok, muatanNota, simpanNota } from "./jual-bantu.ts";

let db: DbUji;
let k: pg.Client;
const o1 = { waktu: W1 };
const DES = { waktu: "2026-12-01T03:00:00.000Z" };
let PLG2 = "";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
const trip = (qty: string, harga_manual: { harga: number; persetujuan_id: string | null } | null = null) => ({ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty, harga_manual });
const kabel = (qty: string) => ({ barang_id: BRG.kabel, satuan_jual_id: SJ.kabel_meter, qty });

beforeAll(async () => {
  db = await isiUji("ikatan_persetujuan");
  k = db.klien;
  await isiStok(k, CV, BRG.trip, "200", 80000);
  await isiStok(k, CV, BRG.kabel, "100", 5000);
  await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, transfer_aktif: true }, o1);
  await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 5000000 }, o1);
  PLG2 = (await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode: "PLG-UJI2",
    nama: "Toko Uji Dua Saudara", jenis: "tukang", orang_badan: "orang_pribadi", telepon: "081200000002" } }, o1)).data.pelanggan.id;
});
afterAll(async () => {
  await db?.tutup();
});

const jual = async (n: NotaUji, uid = KASIR, opsi: J = o1): Promise<J> => {
  const j = await simpanNota(k, uid, CV, n, opsi);
  if (!j.ok) throw new Error(`simpan_nota: ${j.kode} ${JSON.stringify(j.rincian)}`);
  return j.data.nota;
};
const minta = async (uid: string, jenis: string, notaId: string | null, rincian: J, opsi: J = o1): Promise<J> =>
  aksi(k, uid, CV, "minta_persetujuan", { versi: 1, jenis_aksi: jenis, nota_id: notaId, alasan: "Uji ikatan", rincian }, opsi);
const putuskan = (uid: string, id: string, opsi: J = o1) => aksi(k, uid, CV, "putuskan_persetujuan",
  { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir", catatan: "Uji" }, opsi);
/** Asked by `diminta`, approved by `penyetuju`; returns the request id. */
async function setujui(jenis: string, notaId: string | null, rincian: J, diminta = KASIR, penyetuju = PEMILIK, opsi: J = o1): Promise<string> {
  const m = await minta(diminta, jenis, notaId, rincian, opsi);
  if (!m.ok) throw new Error(`minta: ${m.kode} ${JSON.stringify(m.rincian)}`);
  const id = m.data.permintaan_persetujuan.id as string;
  const p = await putuskan(penyetuju, id, opsi);
  if (!p.ok) throw new Error(`putuskan: ${p.kode} ${JSON.stringify(p.rincian)}`);
  return id;
}
const pengganti = (n: NotaUji, total: number): J => {
  const { versi: _v, pembayaran: _p, ...p } = muatanNota(n, total);
  return p;
};
const batalkan = (uid: string, notaId: string, persetujuanId: string, pengembalian: J | null, opsi: J = o1) =>
  aksi(k, uid, CV, "batalkan_nota", { versi: 1, nota_id: notaId, alasan: "Batal uji", persetujuan_id: persetujuanId, pengembalian }, opsi);
const koreksiNota = (uid: string, notaId: string, persetujuanId: string, n: NotaUji, total: number, selisih: J | null, opsi: J = o1) =>
  aksi(k, uid, CV, "koreksi_nota", { versi: 1, nota_id: notaId, alasan: "Koreksi uji", persetujuan_id: persetujuanId,
    pengganti: pengganti(n, total), selisih }, opsi);
const berakhir = async (id: string) => (await k.query("SELECT count(*)::int AS n FROM kejadian_nota WHERE nota_akhir = $1", [id])).rows[0].n;

describe("Koreksi and Batalkan approvals end only their own nota", () => {
  it("batalkan_nota with an approval asked for another nota: PERSETUJUAN_TIDAK_COCOK {nota_id, diharapkan}, nothing ends", async () => {
    const a = await jual({ baris: [trip("2")], bayar: "transfer" });
    const b = await jual({ baris: [trip("1")] });
    const idA = await setujui("batalkan", a.id, {});
    expect(await batalkan(KASIR, b.id, idA, { metode: "tunai" }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { persetujuan_id: idA, nota_id: b.id, diharapkan: a.id } });
    expect(await berakhir(b.id)).toBe(0);
    expect((await batalkan(KASIR, a.id, idA, { metode: "transfer" })).ok).toBe(true);
  });

  it("koreksi_nota with an approval asked for another nota: PERSETUJUAN_TIDAK_COCOK, nothing ends", async () => {
    const a = await jual({ baris: [trip("3")] });
    const c = await jual({ baris: [trip("2")] });
    const idA = await setujui("koreksi", a.id, { pengganti: { total_tampil: 120000 } });
    expect(await koreksiNota(KASIR, c.id, idA, { baris: [trip("1")] }, 120000, { metode: "tunai" }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { nota_id: c.id, diharapkan: a.id } });
    expect(await berakhir(c.id)).toBe(0);
  });

  it("a Koreksi takes no more money back than approved: the replacement total is not below the approved one", async () => {
    const a = await jual({ baris: [trip("3")] });
    const id = await setujui("koreksi", a.id, { pengganti: { total_tampil: 240000 } });
    expect(await koreksiNota(KASIR, a.id, id, { baris: [trip("1")] }, 120000, { metode: "tunai" }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "total_baru", nilai: 120000, disetujui: 240000 } });
    expect(await berakhir(a.id)).toBe(0);
    expect(await koreksiNota(KASIR, a.id, id, { baris: [trip("2")] }, 240000, { metode: "tunai" }))
      .toMatchObject({ ok: true, data: { selisih: { arah: "kembali", jumlah: 120000 } } });
  });
});

describe("a senior's own approval never lets money go back", () => {
  it("own Batalkan of a nota paid by transfer is refused; the approval of an unpaid tempo nota cannot end a cash nota", async () => {
    const tf = await jual({ baris: [trip("2")], bayar: "transfer" }, SENIOR);
    const m = await minta(SENIOR, "batalkan", tf.id, {});
    expect(await putuskan(SENIOR, m.data.permintaan_persetujuan.id))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_SENDIRI_DILARANG", rincian: { jenis_aksi: "batalkan" } });
    const tempo = await jual({ pelanggan_id: PLG1, baris: [trip("2")], bayar: "tempo" }, SENIOR);
    const tunai = await jual({ baris: [trip("1")] }, SENIOR);
    const idTempo = await setujui("batalkan", tempo.id, {}, SENIOR, SENIOR);
    expect((await batalkan(SENIOR, tunai.id, idTempo, { metode: "tunai" })).kode).toBe("PERSETUJUAN_TIDAK_COCOK");
    expect(await batalkan(SENIOR, tempo.id, idTempo, null)).toMatchObject({ ok: true, data: { pengembalian: null } });
  });

  it("own Batalkan of the -K replacement of a cash nota (only a 'pindahan' row) is refused", async () => {
    const x = await jual({ baris: [trip("2")] }, SENIOR);
    const idK = await setujui("koreksi", x.id, { pengganti: { total_tampil: 240000 } }, SENIOR, SENIOR);
    const j = await koreksiNota(SENIOR, x.id, idK, { baris: [trip("2")], catatan: "nama salah" }, 240000, null);
    expect(j.ok).toBe(true);
    const m = await minta(SENIOR, "batalkan", j.data.nota_baru.id, {});
    expect((await putuskan(SENIOR, m.data.permintaan_persetujuan.id)).kode).toBe("PERSETUJUAN_SENDIRI_DILARANG");
    expect((await putuskan(PEMILIK, m.data.permintaan_persetujuan.id)).ok).toBe(true);
  });

  it("own Koreksi that takes money back is refused; one that takes more is allowed", async () => {
    const x = await jual({ baris: [trip("2")] }, SENIOR);
    const turun = await minta(SENIOR, "koreksi", x.id, { pengganti: { total_tampil: 120000 } });
    expect((await putuskan(SENIOR, turun.data.permintaan_persetujuan.id)).kode).toBe("PERSETUJUAN_SENDIRI_DILARANG");
    const naik = await minta(SENIOR, "koreksi", x.id, { pengganti: { total_tampil: 360000 } });
    expect((await putuskan(SENIOR, naik.data.permintaan_persetujuan.id)).ok).toBe(true);
  });
});

describe("a cart approval limits the figure it names", () => {
  it("minta_persetujuan requires the figure per kind", async () => {
    for (const [jenis, r, kolom] of [["diskon", { total_tampil: 1 }, "rincian.jumlah"], ["ongkir", { total_tampil: 1 }, "rincian.ongkir"],
      ["harga_manual", { total_tampil: 1, harga: 1 }, "rincian.satuan_jual_id"], ["harga_manual", { total_tampil: 1, satuan_jual_id: SJ.trip_lembar }, "rincian.harga"],
      ["tingkat_murah", { total_tampil: 1 }, "rincian.tingkat_harga"], ["tempo_lewat", { total_tampil: 1 }, "rincian.pelanggan_id"]] as const) {
      expect(await minta(KASIR, jenis, null, r)).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom } });
    }
  });

  it("diskon: a larger discount than approved is refused, the approved one saves", async () => {
    const kunci = kunciBaru();
    const id = await setujui("diskon", null, { total_tampil: 1050000, jumlah: 150000, kunci_perangkat: kunci }, KASIR, SENIOR);
    const n: NotaUji = { baris: [trip("10")], diskon_nota: { jumlah: 600000, persetujuan_id: id } };
    expect(await simpanNota(k, KASIR, CV, n, { ...o1, kunci }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "diskon", nilai: 600000, disetujui: 150000 } });
    expect(await simpanNota(k, KASIR, CV, { ...n, diskon_nota: { jumlah: 150000, persetujuan_id: id } }, { ...o1, kunci }))
      .toMatchObject({ ok: true, data: { nota: { diskon: 150000, total: 1050000 } } });
  });

  it("harga_manual: a lower price or another unit than approved is refused", async () => {
    const kunci = kunciBaru();
    const ok = { ...o1, kunci };
    const id = await setujui("harga_manual", null, { total_tampil: 100000, satuan_jual_id: SJ.trip_lembar, harga: 100000, kunci_perangkat: kunci });
    expect(await simpanNota(k, KASIR, CV, { baris: [trip("1", { harga: 1, persetujuan_id: id })] }, ok))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "harga" } });
    expect(await simpanNota(k, KASIR, CV, { baris: [{ ...kabel("1"), harga_manual: { harga: 100000, persetujuan_id: id } }] }, ok))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "harga" } });
    expect(await simpanNota(k, KASIR, CV, { baris: [trip("1", { harga: 100000, persetujuan_id: id })] }, ok))
      .toMatchObject({ ok: true, data: { nota: { total: 100000 } } });
  });

  it("tingkat_murah: only the approved tier; ongkir: not above the approved fee", async () => {
    const k1 = kunciBaru();
    const t = await setujui("tingkat_murah", null, { total_tampil: 115000, tingkat_harga: "tukang", kunci_perangkat: k1 });
    expect(await simpanNota(k, KASIR, CV, { tingkat_harga: "langganan", persetujuan_tingkat_id: t, baris: [trip("1")] }, { ...o1, kunci: k1 }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "tingkat_harga", nilai: "langganan", disetujui: "tukang" } });
    expect((await simpanNota(k, KASIR, CV, { tingkat_harga: "tukang", persetujuan_tingkat_id: t, baris: [trip("1")] }, { ...o1, kunci: k1 })).ok).toBe(true);
    const k2 = kunciBaru();
    const f = await setujui("ongkir", null, { total_tampil: 1100000, ongkir: 600000, kunci_perangkat: k2 });
    expect(await simpanNota(k, KASIR, CV, { baris: [trip("1")], ongkir: 900000, persetujuan_ongkir_id: f }, { ...o1, kunci: k2 }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "ongkir", nilai: 900000, disetujui: 600000 } });
    expect((await simpanNota(k, KASIR, CV, { baris: [trip("1")], ongkir: 600000, persetujuan_ongkir_id: f }, { ...o1, kunci: k2 })).ok).toBe(true);
  });

  it("tempo_lewat: only for the approved customer; a cart approval asked for a Koreksi is not used on a new sale", async () => {
    const k1 = kunciBaru();
    const t = await setujui("tempo_lewat", null, { total_tampil: 120000, pelanggan_id: PLG2, kunci_perangkat: k1 });
    expect(await simpanNota(k, KASIR, CV, { pelanggan_id: PLG1, baris: [trip("1")], bayar: "tempo", persetujuan_tempo_id: t }, { ...o1, kunci: k1 }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "pelanggan_id" } });
    expect((await simpanNota(k, KASIR, CV, { pelanggan_id: PLG2, baris: [trip("1")], bayar: "tempo", persetujuan_tempo_id: t }, { ...o1, kunci: k1 })).ok).toBe(true);
    const a = await jual({ baris: [trip("1")] });
    const k2 = kunciBaru();
    const d = await setujui("diskon", a.id, { total_tampil: 200000, jumlah: 50000, kunci_perangkat: k2 });
    expect(await simpanNota(k, KASIR, CV, { baris: [trip("1")], diskon_nota: { jumlah: 50000, persetujuan_id: d } }, { ...o1, kunci: k2 }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { nota_id: null, diharapkan: a.id } });
  });
});

describe("a Koreksi never makes an overdue tempo debt current", () => {
  it("the old nota's overdue balance still counts: tempo on the replacement needs a tempo_lewat approval", async () => {
    const lama = await jual({ pelanggan_id: PLG1, baris: [kabel("10")], bayar: "tempo" }, KASIR, DES);
    expect(lama.jatuh_tempo).toBe("2026-12-31");
    expect((await simpanNota(k, KASIR, CV, { pelanggan_id: PLG1, baris: [kabel("1")], bayar: "tempo" }, o1)).kode).toBe("TEMPO_JATUH_TEMPO");
    const n: NotaUji = { pelanggan_id: PLG1, baris: [kabel("11")] };
    const total = (await koreksiNota(KASIR, lama.id, lama.id, n, 1, { metode: "tempo" })).rincian.total as number;
    const id = await setujui("koreksi", lama.id, { pengganti: { total_tampil: total } });
    expect(await koreksiNota(KASIR, lama.id, id, n, total, { metode: "tempo" }))
      .toMatchObject({ ok: false, kode: "TEMPO_JATUH_TEMPO", rincian: { saldo_lewat: 85000 } });
    expect(await berakhir(lama.id)).toBe(0);
    const kunci = kunciBaru(); // [rev 3.7] the replacement cart is saved under koreksi_nota's key
    const t = await setujui("tempo_lewat", lama.id, { total_tampil: total, pelanggan_id: PLG1, kunci_perangkat: kunci });
    const j = await koreksiNota(KASIR, lama.id, id, { ...n, persetujuan_tempo_id: t }, total, { metode: "tempo" }, { ...o1, kunci });
    expect(j, JSON.stringify([j.kode, j.rincian])).toMatchObject({ ok: true, data: { nota_baru: { jatuh_tempo: "2027-02-04" } } });
  });
});

// [rev 3.7] (decision 182) A cart approval is bound to the cart it was asked for: the envelope key the cart is
// saved under (rincian.kunci_perangkat) and its customer; a harga_manual approval covers one line.
describe("a cart approval is used only on the cart it was asked for", () => {
  it("minta_persetujuan requires the cart's save key for every cart kind", async () => {
    for (const [jenis, r] of [["diskon", { total_tampil: 1, jumlah: 1 }], ["ongkir", { total_tampil: 1, ongkir: 1 }],
      ["harga_manual", { total_tampil: 1, satuan_jual_id: SJ.trip_lembar, harga: 1 }], ["tingkat_murah", { total_tampil: 1, tingkat_harga: "tukang" }],
      ["tempo_lewat", { total_tampil: 1, pelanggan_id: PLG1 }]] as const) {
      expect(await minta(KASIR, jenis, null, r)).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rincian.kunci_perangkat" } });
      expect(await minta(KASIR, jenis, null, { ...r, kunci_perangkat: "bukan-uuid" }))
        .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rincian.kunci_perangkat" } });
    }
    expect(await minta(KASIR, "diskon", null, { total_tampil: 1, jumlah: 1, kunci_perangkat: kunciBaru(), pelanggan_id: "x" }))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rincian.pelanggan_id" } });
  });

  it("an approval asked for one cart is not used on another sale (another key), even with the same figures", async () => {
    const k1 = kunciBaru();
    const k2 = kunciBaru();
    const id = await setujui("diskon", null, { total_tampil: 1050000, jumlah: 150000, kunci_perangkat: k1 }, KASIR, SENIOR);
    const n: NotaUji = { baris: [trip("10")], diskon_nota: { jumlah: 150000, persetujuan_id: id } };
    expect(await simpanNota(k, KASIR, CV, n, { ...o1, kunci: k2 }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "kunci_perangkat", nilai: k2, disetujui: k1 } });
    expect(await simpanNota(k, KASIR, CV, n, { ...o1, kunci: k1 })).toMatchObject({ ok: true, data: { nota: { diskon: 150000 } } });
    const d = await k.query("SELECT rincian FROM permintaan_persetujuan WHERE kunci_pakai = $1", [id]);
    expect(d.rows[0].rincian).toMatchObject({ kunci_perangkat: k1, pelanggan_id: UMUM, diskon: 150000 });
  });

  it("an approval asked for a walk-in cart is not used for a named customer, nor one for a customer on Umum", async () => {
    const k1 = kunciBaru();
    const umum = await setujui("ongkir", null, { total_tampil: 720000, ongkir: 600000, kunci_perangkat: k1 });
    expect(await simpanNota(k, KASIR, CV, { pelanggan_id: PLG1, baris: [trip("1")], ongkir: 600000, persetujuan_ongkir_id: umum }, { ...o1, kunci: k1 }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "pelanggan_id", nilai: PLG1, disetujui: UMUM } });
    const k2 = kunciBaru();
    const plg = await setujui("ongkir", null, { total_tampil: 720000, ongkir: 600000, kunci_perangkat: k2, pelanggan_id: PLG2 });
    expect(await simpanNota(k, KASIR, CV, { baris: [trip("1")], ongkir: 600000, persetujuan_ongkir_id: plg }, { ...o1, kunci: k2 }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "pelanggan_id", nilai: UMUM, disetujui: PLG2 } });
    expect((await simpanNota(k, KASIR, CV, { pelanggan_id: PLG2, baris: [trip("1")], ongkir: 600000, persetujuan_ongkir_id: plg }, { ...o1, kunci: k2 })).ok)
      .toBe(true);
  });

  it("a harga_manual approval covers one line: two lines using it are refused", async () => {
    const kunci = kunciBaru();
    const id = await setujui("harga_manual", null, { total_tampil: 220000, satuan_jual_id: SJ.trip_lembar, harga: 100000, kunci_perangkat: kunci });
    expect(await simpanNota(k, KASIR, CV, { baris: [trip("1", { harga: 100000, persetujuan_id: id }), trip("1", { harga: 100000, persetujuan_id: id })] },
      { ...o1, kunci })).toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "baris" } });
    expect((await simpanNota(k, KASIR, CV, { baris: [trip("1", { harga: 100000, persetujuan_id: id }), trip("1")] }, { ...o1, kunci })).ok).toBe(true);
  });
});

// [rev 3.7] (decision 183) The self-approval rules are judged again when the approval is used: money paid
// after the decision is never refunded on a senior's own approval, nor on one the senior using it decided.
describe("a senior's own Batalkan or Koreksi approval is checked again at use", () => {
  it("own Batalkan of an unpaid tempo nota, then a transfer pelunasan: the Batalkan with a refund is refused", async () => {
    const t = await jual({ pelanggan_id: PLG1, baris: [trip("1")], bayar: "tempo" }, SENIOR);
    const id = await setujui("batalkan", t.id, {}, SENIOR, SENIOR);
    expect((await aksi(k, SENIOR, CV, "terima_pembayaran_tempo", { versi: 1, nota_id: t.id, metode: "transfer", jumlah: t.total,
      referensi: "TRF-UJI-1" }, o1)).ok).toBe(true);
    expect(await batalkan(SENIOR, t.id, id, { metode: "tunai" }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_SENDIRI_DILARANG", rincian: { jenis_aksi: "batalkan", uang_kembali: t.total } });
    expect(await berakhir(t.id)).toBe(0);
    // the same approval used by a cashier is still the senior's own (asked and decided by the senior)
    expect((await batalkan(KASIR, t.id, id, { metode: "tunai" })).kode).toBe("PERSETUJUAN_SENDIRI_DILARANG");
    // the owner's approval lets it through
    const p = await setujui("batalkan", t.id, {}, SENIOR, PEMILIK);
    expect(await batalkan(SENIOR, t.id, p, { metode: "transfer", referensi: "TRF-UJI-2" }))
      .toMatchObject({ ok: true, data: { pengembalian: { jumlah: t.total, metode: "transfer" } } });
  });

  it("a senior using the Batalkan approval they decided for a cashier's request: refused when money goes back", async () => {
    const x = await jual({ baris: [trip("1")] });
    const id = await setujui("batalkan", x.id, {}, KASIR, SENIOR);
    expect(await batalkan(SENIOR, x.id, id, { metode: "tunai" }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_SENDIRI_DILARANG", rincian: { uang_kembali: 120000 } });
    expect((await batalkan(KASIR, x.id, id, { metode: "tunai" })).ok).toBe(true);
  });

  it("own Koreksi approved with nothing to give back, then a payment: the Koreksi that now gives money back is refused", async () => {
    const t = await jual({ pelanggan_id: PLG1, baris: [trip("2")], bayar: "tempo" }, SENIOR);
    const id = await setujui("koreksi", t.id, { pengganti: { total_tampil: 115000 } }, SENIOR, SENIOR);
    expect((await aksi(k, SENIOR, CV, "terima_pembayaran_tempo", { versi: 1, nota_id: t.id, metode: "transfer", jumlah: t.total,
      referensi: "TRF-UJI-3" }, o1)).ok).toBe(true);
    expect(await koreksiNota(SENIOR, t.id, id, { pelanggan_id: PLG1, baris: [trip("1")] }, 115000, { metode: "tunai" }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_SENDIRI_DILARANG", rincian: { jenis_aksi: "koreksi", uang_kembali: t.total - 115000 } });
    expect(await berakhir(t.id)).toBe(0);
  });

  it("own Batalkan of a nota still unpaid at use goes through", async () => {
    const t = await jual({ pelanggan_id: PLG1, baris: [trip("1")], bayar: "tempo" }, SENIOR);
    const id = await setujui("batalkan", t.id, {}, SENIOR, SENIOR);
    expect(await batalkan(SENIOR, t.id, id, null)).toMatchObject({ ok: true, data: { pengembalian: null } });
  });
});

// [rev 3.7] (decision 189) The money a Batalkan or Koreksi gives back at use is never more than the approver
// saw (the request's nilai_selisih), whoever decided it: a payment taken after the decision needs a new approval.
describe("no more money goes back than the approver saw", () => {
  it("a cashier's Batalkan of an unpaid tempo nota approved by a senior, then a transfer pelunasan: the tunai refund is refused", async () => {
    const t = await jual({ pelanggan_id: PLG1, baris: [trip("1")], bayar: "tempo" });
    const m = await minta(KASIR, "batalkan", t.id, {});
    expect(m.data.permintaan_persetujuan.nilai_selisih).toBe(0);
    expect((await putuskan(SENIOR, m.data.permintaan_persetujuan.id)).ok).toBe(true);
    const id = m.data.permintaan_persetujuan.id as string;
    expect((await aksi(k, KASIR, CV, "terima_pembayaran_tempo", { versi: 1, nota_id: t.id, metode: "transfer", jumlah: t.total,
      referensi: "TRF-UJI-R1" }, o1)).ok).toBe(true);
    expect(await batalkan(KASIR, t.id, id, { metode: "tunai" })).toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK",
      rincian: { persetujuan_id: id, kolom: "uang_kembali", nilai: t.total, disetujui: 0 } });
    expect(await berakhir(t.id)).toBe(0);
    // a new approval, asked after the payment, shows the refund and is used
    const baru = await setujui("batalkan", t.id, {}, KASIR, SENIOR);
    expect(await batalkan(KASIR, t.id, baru, { metode: "transfer", referensi: "TRF-UJI-R2" }))
      .toMatchObject({ ok: true, data: { pengembalian: { jumlah: t.total, metode: "transfer" } } });
  });

  it("the owner's Batalkan approval decided before a payment does not refund it either", async () => {
    const t = await jual({ pelanggan_id: PLG1, baris: [trip("1")], bayar: "tempo" });
    const id = await setujui("batalkan", t.id, {}, KASIR, PEMILIK);
    expect((await aksi(k, KASIR, CV, "terima_pembayaran_tempo", { versi: 1, nota_id: t.id, metode: "transfer", jumlah: 50000,
      referensi: "TRF-UJI-R3" }, o1)).ok).toBe(true);
    expect(await batalkan(KASIR, t.id, id, { metode: "tunai" }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "uang_kembali", nilai: 50000, disetujui: 0 } });
    expect(await berakhir(t.id)).toBe(0);
  });

  it("a cashier's Koreksi approved as 'more to pay', then a pelunasan: the Koreksi that now gives money back is refused", async () => {
    const t = await jual({ pelanggan_id: PLG1, baris: [trip("2")], bayar: "tempo" });
    const m = await minta(KASIR, "koreksi", t.id, { pengganti: { total_tampil: 115000 } });
    expect(m.data.permintaan_persetujuan.nilai_selisih).toBe(115000);
    const id = m.data.permintaan_persetujuan.id as string;
    expect((await putuskan(SENIOR, id)).ok).toBe(true);
    expect((await aksi(k, KASIR, CV, "terima_pembayaran_tempo", { versi: 1, nota_id: t.id, metode: "transfer", jumlah: t.total,
      referensi: "TRF-UJI-R4" }, o1)).ok).toBe(true);
    expect(await koreksiNota(KASIR, t.id, id, { pelanggan_id: PLG1, baris: [trip("1")] }, 115000, { metode: "tunai" }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "uang_kembali", nilai: t.total - 115000, disetujui: 0 } });
    expect(await berakhir(t.id)).toBe(0);
  });

  it("a Koreksi approved with money back uses it up to the approved refund", async () => {
    const x = await jual({ baris: [trip("2")] });
    const id = await setujui("koreksi", x.id, { pengganti: { total_tampil: 120000 } }, KASIR, SENIOR);
    const j = await koreksiNota(KASIR, x.id, id, { baris: [trip("1")] }, 120000, { metode: "tunai" });
    expect(j, JSON.stringify(j)).toMatchObject({ ok: true, data: { selisih: { arah: "kembali", jumlah: x.total - 120000 } } });
  });
});

// [rev 3.7] (decision 190) "own kas_keluar above the limit" is judged again at use, as decision 183 does for
// Batalkan and Koreksi: a senior never takes cash out above the free limit on an approval only they decided.
describe("a senior's own kas_keluar approval is checked again at use", () => {
  const keluar = (uid: string, id: string, jumlah: number) => aksi(k, uid, CV, "catat_kas_keluar",
    { versi: 1, jenis: "kas_keluar_lain", jumlah, catatan: "Keluar uji", persetujuan_id: id }, o1);
  it("a senior decides a cashier's kas_keluar above the limit and takes the cash: PERSETUJUAN_SENDIRI_DILARANG; the cashier may", async () => {
    const sendiri = await minta(SENIOR, "kas_keluar", null, { jumlah: 1500000 });
    expect((await putuskan(SENIOR, sendiri.data.permintaan_persetujuan.id)).kode).toBe("PERSETUJUAN_SENDIRI_DILARANG");
    const id = await setujui("kas_keluar", null, { jumlah: 1500000 }, KASIR, SENIOR);
    expect(await keluar(SENIOR, id, 1500000)).toMatchObject({ ok: false, kode: "PERSETUJUAN_SENDIRI_DILARANG",
      rincian: { persetujuan_id: id, jenis_aksi: "kas_keluar", jumlah: 1500000 } });
    expect((await k.query("SELECT count(*)::int AS n FROM mutasi_uang WHERE persetujuan_id = $1", [id])).rows[0].n).toBe(0);
    expect(await keluar(KASIR, id, 1500000)).toMatchObject({ ok: true, data: { mutasi_uang: { jumlah: -1500000, persetujuan_id: id } } });
  });

  it("an approval the owner decided may be used by the owner", async () => {
    const id = await setujui("kas_keluar", null, { jumlah: 900000 }, KASIR, PEMILIK);
    expect((await keluar(PEMILIK, id, 900000)).ok).toBe(true);
  });
});

describe("[rev 3.56] a Koreksi approval is for the customer of the replacement it was asked for", () => {
  // PLG2 has no terms in this store, so it buys at Standar like a walk-in: 1 lembar = 120.000 for both, and only the customer differs
  const stored = async (id: string) => (await k.query("SELECT rincian ->> 'pelanggan_id' AS p FROM permintaan_persetujuan WHERE id = $1", [id])).rows[0].p;

  it("asked for the nota's customer, used for a walk-in: PERSETUJUAN_TIDAK_COCOK {kolom: 'pelanggan_id'}, nothing ends; then used as asked", async () => {
    const lama = await jual({ pelanggan_id: PLG2, baris: [trip("1")] });
    expect(Number(lama.total)).toBe(120000);
    const id = await setujui("koreksi", lama.id, { pengganti: pengganti({ pelanggan_id: PLG2, baris: [trip("1")] }, 120000) });
    expect(await stored(id)).toBe(PLG2);
    const lain = await koreksiNota(KASIR, lama.id, id, { baris: [trip("1")] }, 120000, null);
    expect([lain.ok, lain.kode, lain.rincian?.kolom], JSON.stringify(lain)).toEqual([false, "PERSETUJUAN_TIDAK_COCOK", "pelanggan_id"]);
    expect(lain.rincian).toMatchObject({ nilai: UMUM, disetujui: PLG2 });
    expect(await berakhir(lama.id)).toBe(0);
    const sama = await koreksiNota(KASIR, lama.id, id, { pelanggan_id: PLG2, baris: [trip("1")] }, 120000, null);
    expect(sama.ok, JSON.stringify(sama)).toBe(true);
    expect(await berakhir(lama.id)).toBe(1);
  });

  it("a request that names no customer is for the old nota's own customer", async () => {
    const lama = await jual({ pelanggan_id: PLG2, baris: [trip("1")] });
    const id = await setujui("koreksi", lama.id, { pengganti: { total_tampil: 120000 } });
    expect(await stored(id)).toBe(PLG2);
    const lain = await koreksiNota(KASIR, lama.id, id, { baris: [trip("1")] }, 120000, null);
    expect([lain.ok, lain.kode, lain.rincian?.kolom], JSON.stringify(lain)).toEqual([false, "PERSETUJUAN_TIDAK_COCOK", "pelanggan_id"]);
    expect(await berakhir(lama.id)).toBe(0);
    const sama = await koreksiNota(KASIR, lama.id, id, { pelanggan_id: PLG2, baris: [trip("1")] }, 120000, null);
    expect(sama.ok, JSON.stringify(sama)).toBe(true);
  });

  it("asked for a walk-in replacement (pelanggan_id null): stored as Umum, not used for the named customer, used for the walk-in", async () => {
    const lama = await jual({ pelanggan_id: PLG2, baris: [trip("1")] });
    const id = await setujui("koreksi", lama.id, { pengganti: pengganti({ baris: [trip("1")] }, 120000) });
    expect(await stored(id)).toBe(UMUM);
    const bernama = await koreksiNota(KASIR, lama.id, id, { pelanggan_id: PLG2, baris: [trip("1")] }, 120000, null);
    expect([bernama.ok, bernama.kode, bernama.rincian?.kolom], JSON.stringify(bernama)).toEqual([false, "PERSETUJUAN_TIDAK_COCOK", "pelanggan_id"]);
    expect(bernama.rincian).toMatchObject({ nilai: PLG2, disetujui: UMUM });
    expect(await berakhir(lama.id)).toBe(0);
    const umum = await koreksiNota(KASIR, lama.id, id, { baris: [trip("1")] }, 120000, null);
    expect(umum.ok, JSON.stringify(umum)).toBe(true);
  });

  it("a customer id that is no uuid is refused at the request", async () => {
    const lama = await jual({ pelanggan_id: PLG2, baris: [trip("1")] });
    const m = await minta(KASIR, "koreksi", lama.id, { pengganti: { total_tampil: 120000, pelanggan_id: "bukan-uuid" } });
    expect([m.ok, m.kode, m.rincian?.kolom], JSON.stringify(m)).toEqual([false, "MUATAN_TIDAK_VALID", "rincian.pengganti.pelanggan_id"]);
  });
});

describe("[rev 3.56] a tempo_lewat request stores the database's own debt and limit, not the till's", () => {
  let PLG3 = "";
  const saldoDb = async (plg: string, kecuali: string | null = null) => (await k.query(
    "SELECT (SELECT saldo FROM _saldo_tempo($1, $2, $3::date, $4))::text AS saldo, (SELECT saldo_lewat FROM _saldo_tempo($1, $2, $3::date))::text AS lewat",
    [CV, plg, W1.slice(0, 10), kecuali])).rows[0];
  const rincianDari = async (m: J) => (await k.query("SELECT rincian FROM permintaan_persetujuan WHERE id = $1", [m.data.permintaan_persetujuan.id])).rows[0].rincian as J;

  it("the till says debt 0 and limit 99.000.000; the request keeps the database's debt, overdue part and limit", async () => {
    PLG3 = (await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode: "PLG-UJI3", nama: "Bengkel Uji Tiga",
      jenis: "tukang", orang_badan: "orang_pribadi", telepon: "081200000003" } }, o1)).data.pelanggan.id;
    await aksiOk(k, PEMILIK, CV, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: PLG3, tingkat_harga: "standar", tempo_boleh: true,
      limit_tempo: 2000000, lama_tempo_hari: 30 }, o1);
    const n1 = await jual({ pelanggan_id: PLG3, baris: [trip("2")], bayar: "tempo" });
    const utang = Number(n1.total);
    expect(utang).toBe(240000);
    expect(await saldoDb(PLG3)).toEqual({ saldo: String(utang), lewat: "0" });
    const m = await minta(KASIR, "tempo_lewat", null, { total_tampil: 120000, pelanggan_id: PLG3, saldo: 0, limit: 99000000, kunci_perangkat: kunciBaru() });
    expect(m.ok, JSON.stringify(m)).toBe(true);
    expect(await rincianDari(m)).toMatchObject({ pelanggan_id: PLG3, saldo: utang, saldo_lewat: 0, limit: 2000000, tempo_boleh: true });
    // a Koreksi on tempo: the nota being replaced is left out of the debt, as the save leaves it out
    const m2 = await minta(KASIR, "tempo_lewat", n1.id, { total_tampil: utang, pelanggan_id: PLG3, saldo: 777, limit: 1, kunci_perangkat: kunciBaru() });
    expect(m2.ok, JSON.stringify(m2)).toBe(true);
    expect(await rincianDari(m2)).toMatchObject({ saldo: 0, saldo_lewat: 0, limit: 2000000, tempo_boleh: true });
  });

  it("a customer without tempo terms in this store: limit 0 and tempo_boleh false, whatever the till says", async () => {
    const m = await minta(KASIR, "tempo_lewat", null, { total_tampil: 50000, pelanggan_id: PLG2, saldo: 5, limit: 99000000, kunci_perangkat: kunciBaru() });
    expect(m.ok, JSON.stringify(m)).toBe(true);
    const db2 = await saldoDb(PLG2);
    expect(await rincianDari(m)).toMatchObject({ saldo: Number(db2.saldo), saldo_lewat: Number(db2.lewat), limit: 0, tempo_boleh: false });
  });

  it("tempo switched off for the customer: the stored limit is 0 although a limit is on file", async () => {
    await aksiOk(k, PEMILIK, CV, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: PLG3, tingkat_harga: "standar", tempo_boleh: false,
      limit_tempo: 2000000, lama_tempo_hari: 30 }, o1);
    const m = await minta(KASIR, "tempo_lewat", null, { total_tampil: 50000, pelanggan_id: PLG3, saldo: 0, limit: 2000000, kunci_perangkat: kunciBaru() });
    expect(m.ok, JSON.stringify(m)).toBe(true);
    const r = await rincianDari(m);
    expect(r).toMatchObject({ limit: 0, tempo_boleh: false });
    expect(r.saldo).toBe(Number((await saldoDb(PLG3)).saldo));
  });
});
