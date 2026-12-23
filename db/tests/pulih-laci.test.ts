// The owner's page for after a restore, docs/darurat/setelah-pemulihan.md (sections C and D), followed literally
// through the actions, with its cash arithmetic to the rupiah: the example of the page on the same day and found
// the next day, more money out than in, a mixed payment, a number used twice, Koreksi and Batalkan done again, the PULIH- number, and a commission.
// The restore: what was recorded before 10:00 is committed; what came after runs in a transaction that is rolled
// back (`hilang`), so the page is compared with the day as it really was. When a test here fails after a change of an
// action, the page is wrong: change the page too, never only the figure.
// Every name, number and figure here is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import {
  BRG, CV, type Jawaban, KASIR, type OpsiAksi, PEMILIK, PLG1, SJ, W0, aksi, aksiOk, hitungBaris, isiUji, kunciBaru,
} from "./isi-uji.ts";
import { type NotaUji, isiStok, muatanNota, simpanNota } from "./jual-bantu.ts";
import { mintaSetuju } from "./saldo-bantu.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
let db: DbUji;
let k: pg.Client;
let TUKANG = "", PROYEK = "", TEMPO = "";
/** hh:mm WIB of a day. */
const jam = (tgl: string, j: string): OpsiAksi => ({ waktu: new Date(`${tgl}T${j}:00+07:00`).toISOString() });
/** n sheets: 100,000 each (90,000 at the tukang tier), so every total is a round figure. */
const lembar = (n: number, lain: Partial<NotaUji> = {}): NotaUji =>
  ({ baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: String(n) }], ...lain });

/** Uang seharusnya di laci of a session. */
const laci = async (sesi: string): Promise<number> =>
  Number((await k.query("SELECT _uang_seharusnya_sesi($1::uuid) AS u", [sesi])).rows[0].u);
const sesiKas = async (id: string): Promise<J> => (await k.query(`SELECT uang_seharusnya::float8, uang_dihitung::float8, selisih::float8,
  tutup_otomatis, ditutup_pada IS NOT NULL AS tertutup FROM sesi_kas WHERE id = $1`, [id])).rows[0];
const saldoKomisi = async (): Promise<number> =>
  Number((await k.query("SELECT _saldo_komisi($1, $2) AS s", [CV, TUKANG])).rows[0].s);

const buka = async (tgl: string, modal = 300000): Promise<J> =>
  (await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: modal }, jam(tgl, "08:00"))).data;
const tutup = async (sesi: string, dihitung: number, o: OpsiAksi): Promise<J> =>
  (await aksiOk(k, KASIR, CV, "tutup_sesi_kas", { versi: 1, sesi_kas_id: sesi, uang_dihitung: dihitung, catatan: null }, o)).data.sesi_kas;
const jual = async (n: NotaUji, o: OpsiAksi): Promise<J> => {
  const j = await simpanNota(k, KASIR, CV, n, o);
  expect(j.ok, JSON.stringify(j)).toBe(true);
  return j.data.nota;
};
/** Kasir > Nota kertas (step 12) with the total printed on the lost nota, and the owner's approval. */
async function kertas(nomor: string, tanggal: string, n: NotaUji, total: number, o: OpsiAksi): Promise<Jawaban> {
  const kunci = kunciBaru();
  const s = await mintaSetuju(k, KASIR, CV, "nota_kertas", { total_tampil: total, nomor_kertas: nomor, tanggal_kertas: tanggal,
    kunci_perangkat: kunci, pelanggan_id: n.pelanggan_id ?? null }, o);
  const { versi: _v, ...nota } = muatanNota(n, total);
  return aksi(k, KASIR, CV, "simpan_nota_kertas", { versi: 1, nomor_kertas: nomor, tanggal_kertas: tanggal, persetujuan_id: s, nota }, { ...o, kunci });
}
const kertasOk = async (nomor: string, tanggal: string, n: NotaUji, total: number, o: OpsiAksi): Promise<J> => {
  const j = await kertas(nomor, tanggal, n, total, o);
  expect(j.ok, JSON.stringify(j)).toBe(true);
  expect(j.data.nota).toMatchObject({ nomor, tanggal, total });
  return j.data.nota;
};
const bayarTempo = (jumlah: number, o: OpsiAksi) => aksiOk(k, KASIR, CV, "terima_pembayaran_tempo", { versi: 1, nota_id: TEMPO, piutang_awal_id: null,
  metode: "tunai", jumlah, uang_diterima: null, referensi: null }, o);
const setorBank = (jumlah: number, o: OpsiAksi) => aksiOk(k, KASIR, CV, "setor_bank", { versi: 1, jumlah, referensi: null,
  catatan: "PULIH, sudah dibayar tanggal ..." }, o);
/** Jumlah (bruto) 102,564: PPh 21 = bb(102,564 x 2.5 % = 2,564.1) = 2,564, so exactly 100,000 leaves the drawer. */
const bayarKomisi = async (o: OpsiAksi) => {
  const j = await aksiOk(k, KASIR, CV, "bayar_komisi", { versi: 1, penerima_id: TUKANG, bruto: 102564, tempat: "laci", nota_id: null,
    catatan: "PULIH, sudah dibayar tanggal ...", neto_tampil: 100000, saldo_tampil: await saldoKomisi() }, o);
  expect(j.data.bayar_komisi).toMatchObject({ bruto: 102564, pph21: 2564, neto: 100000 });
};
const setujuiNota = async (jenis: string, nota: string, rincian: J, o: OpsiAksi): Promise<string> => {
  const m = await aksiOk(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: jenis, nota_id: nota, alasan: "Salah ketik uji", rincian }, o);
  const id = m.data.permintaan_persetujuan.id as string;
  await aksiOk(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir" }, o);
  return id;
};
/** Koreksi nota to `n` with the difference in cash; returns the replacement. */
async function koreksi(nota: string, n: NotaUji, total: number, o: OpsiAksi): Promise<J> {
  const s = await setujuiNota("koreksi", nota, { pengganti: { total_tampil: total } }, o);
  const { versi: _v, pembayaran: _p, ...pengganti } = muatanNota(n, total);
  return (await aksiOk(k, KASIR, CV, "koreksi_nota", { versi: 1, nota_id: nota, alasan: "Salah ketik uji", persetujuan_id: s, pengganti,
    selisih: { metode: "tunai", uang_diterima: null, referensi: null } }, o)).data.nota_baru;
}
async function batalkan(nota: string, o: OpsiAksi): Promise<J> {
  const s = await setujuiNota("batalkan", nota, {}, o);
  return (await aksiOk(k, KASIR, CV, "batalkan_nota", { versi: 1, nota_id: nota, alasan: "Batal uji", persetujuan_id: s,
    pengembalian: { metode: "tunai", referensi: null } }, o)).data;
}
/** What was recorded after the restore time: it runs, its answer is kept (the printed paper), and nothing of it stays. */
async function hilang<T>(fn: () => Promise<T>): Promise<T> {
  await k.query("BEGIN");
  try {
    return await fn();
  } finally {
    await k.query("ROLLBACK");
  }
}

beforeAll(async () => {
  db = await isiUji("pulih_laci");
  k = db.klien;
  await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, transfer_aktif: true, bayar_campur_boleh: true }, { waktu: W0 });
  await aksiOk(k, PEMILIK, CV, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: SJ.trip_lembar, tingkat: "standar", harga: 100000 },
    { satuan_jual_id: SJ.trip_lembar, tingkat: "tukang", harga: 90000 }] }, { waktu: "2026-11-21T03:00:00.000Z" });
  await isiStok(k, CV, BRG.trip, "1000", 60000);
  TUKANG = (await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode: "PL-101", nama: "Tukang Uji Pulih",
    jenis: "tukang", orang_badan: "orang_pribadi", jenis_identitas: "nik", nomor_identitas: "3201000000000901" } }, { waktu: W0 })).data.pelanggan.id;
  await aksiOk(k, PEMILIK, CV, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: TUKANG, tingkat_harga: "tukang", tempo_boleh: false,
    limit_tempo: 0, lama_tempo_hari: null }, { waktu: W0 });
  PROYEK = (await aksiOk(k, KASIR, CV, "simpan_proyek", { versi: 1, proyek: { id: null, nama: "Rumah Uji Pulih", tukang_id: TUKANG } },
    { waktu: W0 })).data.proyek.id;
  // long before every restore: a tempo nota of 1,800,000, and a nota whose commission (500,000 / 1.11 = 450,450) is still owed
  const lama = jam("2026-12-28", "10:00");
  await buka("2026-12-28");
  TEMPO = (await jual(lembar(20, { pelanggan_id: PLG1, bayar: "tempo" }), lama)).id;
  await jual(lembar(50, { bayar: "transfer", komisi: { penerima_id: TUKANG, jumlah: 450450 } }), lama);
  expect(await saldoKomisi()).toBe(450450);
});
afterAll(async () => {
  await db?.tutup();
});

/** The morning of the page's example: float 300,000 and a cash sale of 1,000,000 at 09:00; Aplikasi: 1,300,000. */
async function pagi(tgl: string): Promise<string> {
  const sesi = (await buka(tgl)).sesi_kas.id as string;
  await jual(lembar(10), jam(tgl, "09:00"));
  expect(await laci(sesi)).toBe(1300000);
  return sesi;
}
/** After 10:00: cash sale 2,000,000, Bayar tempo 400,000, komisi 100,000, Setor bank. Returns the lost nota and the cash in the drawer. */
async function siang(tgl: string, sesi: string, setor: number): Promise<{ nota: J; uang: number }> {
  const r = await hilang(async () => {
    const nota = await jual(lembar(20), jam(tgl, "10:30"));
    await bayarTempo(400000, jam(tgl, "11:00"));
    await bayarKomisi(jam(tgl, "13:00"));
    await setorBank(setor, jam(tgl, "14:00"));
    return { nota, uang: await laci(sesi) };
  });
  expect(await laci(sesi)).toBe(1300000);   // restored to 10:00
  expect(await hitungBaris(k, "nota", "id = $1", [r.nota.id])).toBe(0);
  return r;
}
/** Step 11 in its order: b the lost nota under PULIH-, d Bayar tempo, e Setor bank and komisi; dated `tgl`, entered on `hari`. */
async function langkah11(tgl: string, hari: string, nota: J, setor: number): Promise<void> {
  await kertasOk(`PULIH-${nota.nomor}`, tgl, lembar(20), nota.total, jam(hari, "16:00"));
  await bayarTempo(400000, jam(hari, "16:05"));
  await setorBank(setor, jam(hari, "16:10"));
  await bayarKomisi(jam(hari, "16:15"));
}

/** Step 10 for a drawer of an earlier day: the cash taken goes back, today's opens with the old Uang seharusnya. */
async function bukaLama(lama: string, tgl: string, hari: string): Promise<string> {
  const angka = await laci(lama);
  const b = await buka(hari, angka);
  expect(b.sesi_ditutup_otomatis).toEqual({ id: lama, tanggal: tgl });
  expect(await sesiKas(lama)).toEqual({ uang_seharusnya: angka, uang_dihitung: null, selisih: null, tutup_otomatis: true, tertutup: true });
  return b.sesi_kas.id as string;
}

describe("the example of the page", () => {
  it("found the same day: 1,300,000 + 2,400,000 - 1,600,000 = 2,100,000, as the drawer; closed with selisih 0", async () => {
    const T = "2027-01-05";
    const sesi = await pagi(T);
    const { nota, uang } = await siang(T, sesi, 1500000);
    expect(nota).toMatchObject({ nomor: "CV-270105-002", total: 2000000 });   // the number the page shows
    expect(uang).toBe(2100000);
    await langkah11(T, T, nota, 1500000);
    expect(await laci(sesi)).toBe(2100000);
    expect(await tutup(sesi, 2100000, jam(T, "17:00"))).toMatchObject({ uang_seharusnya: 2100000, uang_dihitung: 2100000, selisih: 0 });
  });

  it("found the next day: opened with the old 1,300,000 and all the cash back in: 2,100,000 again; the old drawer stays as it was", async () => {
    const T = "2027-01-06", B = "2027-01-07";
    const lama = await pagi(T);
    const { nota, uang } = await siang(T, lama, 1500000);
    const sesi = await bukaLama(lama, T, B);
    await langkah11(T, B, nota, 1500000);
    expect(await laci(sesi)).toBe(2100000);
    expect(uang).toBe(2100000);   // 300,000 left as float + the 1,800,000 taken and put back
    expect((await sesiKas(lama)).uang_seharusnya).toBe(1300000);
    expect(await tutup(sesi, uang, jam(B, "17:00"))).toMatchObject({ uang_seharusnya: 2100000, selisih: 0 });
  });
});

describe("more money out than in", () => {
  // 3,200,000 to the bank: with only today's float in the drawer the app would stand at -600,000
  for (const [setor, uangBenar, T, B] of [[2500000, 1100000, "2027-01-08", "2027-01-09"], [3200000, 400000, "2027-01-11", "2027-01-12"]] as const) {
    it(`Setor bank ${setor}: the same day and the next day both end at ${uangBenar}, selisih 0`, async () => {
      const lama = await pagi(T);
      const { nota, uang } = await siang(T, lama, setor);
      expect(uang).toBe(uangBenar);
      const samaHari = await hilang(async () => {
        await langkah11(T, T, nota, setor);
        return tutup(lama, uang, jam(T, "17:00"));
      });
      expect(samaHari).toMatchObject({ uang_seharusnya: uangBenar, selisih: 0 });
      const sesi = await bukaLama(lama, T, B);
      await langkah11(T, B, nota, setor);
      expect(await tutup(sesi, uang, jam(B, "17:00"))).toMatchObject({ uang_seharusnya: uangBenar, selisih: 0 });
    });
  }

  it("Pindah ke kas kantor larger than today's float and the lost sales: accepted the next day, because the old money is in the drawer", async () => {
    const T = "2027-01-18", B = "2027-01-19";
    const pindah = (o: OpsiAksi) => aksiOk(k, PEMILIK, CV, "pindah_uang", { versi: 1, dari: "laci", ke: "kas", jumlah: 1200000, catatan: "PULIH" }, o);
    const lama = await pagi(T);
    const dulu = await hilang(async () => {
      const nota = await jual(lembar(2), jam(T, "10:30"));
      await pindah(jam(T, "18:00"));
      return { nota, uang: await laci(lama) };
    });
    expect(dulu.uang).toBe(300000);
    const sesi = await bukaLama(lama, T, B);
    await kertasOk(`PULIH-${dulu.nota.nomor}`, T, lembar(2), 200000, jam(B, "09:00"));
    await pindah(jam(B, "09:05"));
    expect(await tutup(sesi, dulu.uang, jam(B, "17:00"))).toMatchObject({ uang_seharusnya: 300000, selisih: 0 });
  });
});

describe("no drawer is open after the restore (step 10)", () => {
  it("back to before the morning's opening, found the next day: that morning's float, all the cash back in", async () => {
    const T = "2027-01-20", B = "2027-01-21";
    // the last drawer of the day before was closed: nothing is open
    expect(await hitungBaris(k, "sesi_kas", "toko_terbuka = $1", [CV])).toBe(0);
    const dulu = await hilang(async () => {
      const sesi = (await buka(T)).sesi_kas.id as string;
      const nota = await jual(lembar(20), jam(T, "10:30"));
      return { nota, uang: await laci(sesi) };
    });
    expect(dulu.uang).toBe(2300000);   // 1,800,000 taken in the evening, 500,000 left: all of it goes back
    const sesi = (await buka(B, 300000)).sesi_kas.id as string;
    await kertasOk(`PULIH-${dulu.nota.nomor}`, T, lembar(20), 2000000, jam(B, "09:00"));
    expect(await tutup(sesi, dulu.uang, jam(B, "17:00"))).toMatchObject({ uang_seharusnya: 2300000, selisih: 0 });
  });
});

describe("a lost nota paid part cash, part transfer (step 12)", () => {
  it("Tunai for the whole and Setor bank for the transfer: drawer and bank account are as they were", async () => {
    const T = "2027-01-22";
    const sesi = await pagi(T);
    const rekening = async () => Number((await k.query("SELECT coalesce(sum(jumlah), 0) AS j FROM mutasi_uang WHERE toko_id = $1 AND tempat = 'rekening'", [CV])).rows[0].j);
    const awal = await rekening();
    const dulu = await hilang(async () => {
      const nota = await jual(lembar(10, { bayar: [{ metode: "tunai", jumlah: 400000 }, { metode: "transfer", jumlah: 600000, referensi: "TRF-UJI" }] }), jam(T, "10:30"));
      return { nota, uang: await laci(sesi), rekening: await rekening() };
    });
    expect(dulu).toMatchObject({ uang: 1700000, rekening: awal + 600000 });
    await kertasOk(`PULIH-${dulu.nota.nomor}`, T, lembar(10), 1000000, jam(T, "16:00"));
    await setorBank(600000, jam(T, "16:05"));
    expect(await laci(sesi)).toBe(dulu.uang);
    expect(await rekening()).toBe(dulu.rekening);
  });
});

describe("a number used again after the restore (step 7)", () => {
  it("the paper's sale is not the one the app shows under that number; under PULIH- it is accepted beside it", async () => {
    const T = "2027-01-23";
    await pagi(T);
    const dulu = await hilang(() => jual(lembar(20), jam(T, "10:30")));
    const lain = await jual(lembar(1), jam(T, "15:00"));
    expect(lain.nomor).toBe(dulu.nomor);
    expect(lain.total).not.toBe(dulu.total);
    await kertasOk(`PULIH-${dulu.nomor}`, T, lembar(20), 2000000, jam(T, "16:00"));
  });
});

describe("Koreksi and Batalkan done again (step 8 and 11c)", () => {
  it("the replacement gets the same -K number, no daily number is used, the drawer is as it was", async () => {
    const T = "2027-01-25";
    const sesi = (await buka(T)).sesi_kas.id as string;
    const batal = await jual(lembar(10), jam(T, "09:00"));
    const salah = await jual(lembar(5), jam(T, "09:30"));
    expect([batal.nomor, salah.nomor]).toEqual(["CV-270125-001", "CV-270125-002"]);
    expect(await laci(sesi)).toBe(1800000);
    // after 10:00: 1,000,000 back; 500,000 corrected to 300,000 (200,000 back); a sale of 100,000
    const dulu = await hilang(async () => {
      await batalkan(batal.id, jam(T, "10:30"));
      const pengganti = await koreksi(salah.id, lembar(3), 300000, jam(T, "11:00"));
      const nota = await jual(lembar(1), jam(T, "11:30"));
      return { pengganti: pengganti.nomor as string, nota, uang: await laci(sesi) };
    });
    expect(dulu).toMatchObject({ pengganti: "CV-270125-002-K", nota: { nomor: "CV-270125-003", total: 100000 }, uang: 700000 });
    expect(await laci(sesi)).toBe(1800000);
    // step 8: the -K nota is struck from the list of notas; 11b the lost nota, then 11c
    await kertasOk(`PULIH-${dulu.nota.nomor}`, T, lembar(1), 100000, jam(T, "16:00"));
    const lagi = await koreksi(salah.id, lembar(3), 300000, jam(T, "16:05"));
    expect(lagi).toMatchObject({ nomor: dulu.pengganti, total: 300000 });
    expect((await batalkan(batal.id, jam(T, "16:10"))).pengembalian).toMatchObject({ jumlah: 1000000, metode: "tunai" });
    expect(await laci(sesi)).toBe(700000);
    // the counter stood at 002 at 10:00 and still does: the next sale takes 003, the number the lost nota had on paper
    const urut = await k.query("SELECT nomor, nomor_urut FROM nota WHERE toko_id = $1 AND tanggal = $2 ORDER BY dibuat_pada", [CV, T]);
    expect(urut.rows.map((r) => [r.nomor, r.nomor_urut])).toEqual([["CV-270125-001", 1], ["CV-270125-002", 2],
      ["PULIH-CV-270125-003", null], ["CV-270125-002-K", null]]);
    expect((await jual(lembar(1), jam(T, "16:30"))).nomor).toBe("CV-270125-003");
    expect(await laci(sesi)).toBe(800000);
  });
});

describe("the PULIH- number (step 12)", () => {
  it("accepted once and refused the second time; the bare machine number is refused; also for a last replacement (-K)", async () => {
    const T = "2027-01-26";
    const sesi = (await buka(T)).sesi_kas.id as string;
    const o = jam(T, "16:00");
    const kirim = (nomor: string) => kertas(nomor, T, lembar(1), 100000, o);
    for (const nomor of ["CV-270126-002", "CV-270126-002-K"]) {
      expect(await kirim(nomor)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "nomor_kertas", sebab: "pola_mesin" } });
    }
    expect(await laci(sesi)).toBe(300000);
    const a = await kertasOk("PULIH-CV-270126-002", T, lembar(1), 100000, o);
    for (const nomor of ["PULIH-CV-270126-002", "pulih-cv-270126-002"]) {
      expect(await kirim(nomor)).toMatchObject({ ok: false, kode: "NOMOR_KERTAS_SUDAH_ADA", rincian: { nota_id: a.id } });
    }
    expect(await laci(sesi)).toBe(400000);   // in the drawer once
    await kertasOk("PULIH-CV-270126-003-K", T, lembar(1), 100000, o);
    expect((await kirim("PULIH-CV-270126-003-K")).kode).toBe("NOMOR_KERTAS_SUDAH_ADA");
    expect(await laci(sesi)).toBe(500000);
  });
});

describe("proyek/tukang sama (step 12)", () => {
  it("the re-entered nota keeps its project and the commission of its tukang, and the balance is as it was", async () => {
    const T = "2027-01-27", B = "2027-01-28";
    await buka(T);
    // 20 sheets, 10,000 above the tukang price each: 200,000 / 1.11 = 180,180 on the PKP store
    const n = lembar(20, { proyek_id: PROYEK, komisi: { penerima_id: TUKANG, jumlah: 180180 } });
    const sebelum = await saldoKomisi();
    const dulu = await hilang(async () => ({ nota: await jual(n, jam(T, "10:30")), saldo: await saldoKomisi() }));
    expect(dulu.saldo).toBe(sebelum + 180180);
    expect(await saldoKomisi()).toBe(sebelum);
    await buka(B);
    const lagi = await kertasOk(`PULIH-${dulu.nota.nomor}`, T, n, dulu.nota.total, jam(B, "09:00"));
    expect(lagi.komisi).toEqual({ penerima_id: TUKANG, jumlah: 180180 });
    expect(lagi.komisi).toEqual(dulu.nota.komisi);
    const r = await k.query("SELECT proyek_id, komisi_penerima_id, komisi_jumlah::int FROM nota WHERE id = $1", [lagi.id]);
    expect(r.rows[0]).toEqual({ proyek_id: PROYEK, komisi_penerima_id: TUKANG, komisi_jumlah: 180180 });
    expect(await saldoKomisi()).toBe(dulu.saldo);
  });
});
