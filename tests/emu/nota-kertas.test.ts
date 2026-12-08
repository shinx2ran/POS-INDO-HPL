// The paper nota through the emulator (spec 4.5 "Paper nota", decisions 228, 232, 233; web till mode, decision 282): the
// payloads are the web's own builders (muatanNotaKertas, rincianNotaKertas), checked by the web's zod schemas first, then sent
// through the real connector on route A. The cashier asks the nota_kertas approval for the entry's save key, the senior
// decides it as the PIN function does (jalankan_aksi_server), the save runs on that same key, and the nota is read back
// through NotaByKunci, Riwayat, SesiKasAktif and the print list. A refusal's codes come back as the database gives them.
// posdb keeps its rows between runs: the paper number carries a run tag and no assertion counts rows of the whole store.
import { randomUUID } from "node:crypto";
import { type HasilNotaById, notaDariBaca } from "../../packages/kontrak/src/index.ts";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BRG, CV, KASIR, SENIOR, SJ } from "../../db/tests/isi-uji.ts";
import { keranjangKosong, muatanNotaKertas, rincianNotaKertas } from "../../web/src/data/keranjang.ts";
import { skemaMuatan } from "../../web/src/data/muatan.ts";
import { type Perangkat, klienPosdb, kueri, masuk, mutasi, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
let kasir: Perangkat;
let HARI = "";
let TANGGAL_KERTAS = "";
const TAG = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

/** An action through route A (AksiLangsung), the payload checked by the web's schema first; the answer envelope. */
const langsung = (aksi: string, muatan: unknown, kunci = randomUUID()) => {
  const skema = skemaMuatan(aksi as never);
  if (skema) expect(skema.safeParse(muatan).success, `zod ${aksi}`).toBe(true);
  return mutasi<{ hasil: { jawaban: J } }>(kasir.dc, "AksiLangsung", { aksi, toko: CV, kunci, muatan }).then((d) => d.hasil.jawaban);
};

/** The cart of two sheets of the invented item, and the web's payload for it with total `total`. */
function keranjang(kunci: string, total: number) {
  const x = keranjangKosong(kunci);
  x.baris = [{ barangId: BRG.trip, satuanJualId: SJ.trip_lembar, tokoId: CV, qty: "2", hargaManual: null }];
  x.uangDiterima = total;
  const h = { subtotal: total, total, harga: [{ harga: total / 2, standar: false }], galat: null };
  return { x, h };
}

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  kasir = await masuk(KASIR);
  HARI = (await k.query("SELECT tanggal_wib(now())::text AS t")).rows[0].t;
  // the paper date: the day before today, but never before the store's first selling day
  TANGGAL_KERTAS = (await k.query("SELECT greatest(tanggal_wib(now()) - 1, mulai_jual)::text AS t FROM toko WHERE id = $1", [CV])).rows[0].t;
  // the CV drawer: close a session left open on an earlier day, then open today's (or keep today's)
  const s = await k.query(`SELECT s.id, s.tanggal = tanggal_wib(now()) AS hari_ini,
      s.modal_awal + coalesce((SELECT sum(u.jumlah) FROM mutasi_uang u WHERE u.sesi_kas_id = s.id AND u.tempat = 'laci'), 0) AS seharusnya
    FROM sesi_kas s WHERE s.toko_id = $1 AND s.toko_terbuka IS NOT NULL`, [CV]);
  if (s.rows[0] && !s.rows[0].hari_ini) {
    const t = await langsung("tutup_sesi_kas", { versi: 1, sesi_kas_id: s.rows[0].id, uang_dihitung: Number(s.rows[0].seharusnya) });
    expect(t.ok).toBe(true);
  }
  if (!s.rows[0]?.hari_ini) expect((await langsung("buka_sesi_kas", { versi: 1, modal_awal: 500_000 })).ok).toBe(true);
}, 60_000);
afterAll(async () => {
  await kasir?.tutup();
  await k?.end();
});

describe("a paper nota through the connector", () => {
  const NOMOR = `PK-${TAG}`;
  const kunci = randomUUID();
  let total = 0;
  let nota: J;

  it("the cart's total first (the database's HARGA_BERUBAH answer), then the approval of this entry, decided by the senior", async () => {
    const dulu = keranjang(kunci, 1);
    const a = await langsung("simpan_nota_kertas", muatanNotaKertas(dulu.x, dulu.h, "uji-emu", { nomor: NOMOR, tanggal: TANGGAL_KERTAS }, randomUUID()), randomUUID());
    expect(a).toMatchObject({ ok: false, kode: "HARGA_BERUBAH" });
    total = a.rincian.total;
    const { x, h } = keranjang(kunci, total);
    // the web's rincian; the dialog adds the cart's key and customer
    const rincian = { ...rincianNotaKertas(h, { nomor: ` ${NOMOR} `, tanggal: TANGGAL_KERTAS }), kunci_perangkat: x.kunci, pelanggan_id: null };
    const m = await langsung("minta_persetujuan", { versi: 1, jenis_aksi: "nota_kertas", nota_id: null, alasan: "Uji emu: aplikasi mati", rincian });
    expect(m, JSON.stringify(m)).toMatchObject({ ok: true, data: { permintaan_persetujuan: { nilai_banding: total } } });
    const pid = m.data.permintaan_persetujuan.id as string;
    // putuskan_persetujuan is jalur S only (the PIN function): decided as the server does after the senior's PIN
    const pt = await k.query("SELECT jalankan_aksi_server('putuskan_persetujuan', $1, $2::uuid, $3::uuid, $4::jsonb) AS j",
      [SENIOR, CV, randomUUID(), JSON.stringify({ versi: 1, permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir" })]);
    expect(pt.rows[0].j.ok, JSON.stringify(pt.rows[0].j)).toBe(true);
    const r = await k.query("SELECT rincian FROM permintaan_persetujuan WHERE id = $1", [pid]);
    expect(r.rows[0].rincian).toMatchObject({ nomor_kertas: NOMOR, tanggal_kertas: TANGGAL_KERTAS, kunci_perangkat: kunci, total_tampil: total });
    // the save, on the key the approval was asked for
    const j = await langsung("simpan_nota_kertas", muatanNotaKertas(x, h, "uji-emu", { nomor: ` ${NOMOR} `, tanggal: TANGGAL_KERTAS }, pid), kunci);
    expect(j, JSON.stringify(j)).toMatchObject({ ok: true, kode: "OK", ulangan: false });
    nota = j.data.nota;
    expect(j.data.antrian_cetak_id).toBeNull();
    expect(nota).toMatchObject({ asal: "kertas", nomor: NOMOR, nomor_kertas: NOMOR, tanggal: TANGGAL_KERTAS, tanggal_dimasukkan: HARI, total, kasir_uid: KASIR });
    // the same key again is a replay of the same answer, not a second nota
    expect(await langsung("simpan_nota_kertas", muatanNotaKertas(x, h, "uji-emu", { nomor: ` ${NOMOR} `, tanggal: TANGGAL_KERTAS }, pid), kunci))
      .toMatchObject({ ok: true, ulangan: true, data: { nota: { id: nota.id } } });
  });

  it("is read back by NotaByKunci, listed in Riwayat as asal kertas, in today's drawer, and not on the print list", async () => {
    expect(notaDariBaca(await kueri<HasilNotaById>(kasir.dc, "NotaByKunci", { toko: CV, kunci }))).toEqual(nota);
    const r = await kueri<{ vRiwayatNotas: J[] }>(kasir.dc, "Riwayat", { toko: CV, dari: TANGGAL_KERTAS, sampai: HARI, batas: 500, lewati: 0 });
    expect(r.vRiwayatNotas.find((x) => x.nomor === NOMOR)).toMatchObject({ asal: "kertas", tanggal: TANGGAL_KERTAS, status: "aktif", metode: "tunai" });
    const s = await kueri<{ vSesiKases: J[]; mutasiUangs: J[] }>(kasir.dc, "SesiKasAktif", { toko: CV });
    expect(s.mutasiUangs.some((m) => m.jenis === "penjualan" && Number(m.jumlah) === total)).toBe(true);
    const l = await kueri<{ antrianCetaks: J[] }>(kasir.dc, "AntrianCetak", { toko: CV });
    expect(l.antrianCetaks.some((a) => a.nota?.id?.replace(/-/g, "") === nota.id.replace(/-/g, ""))).toBe(false);
    const d = await k.query("SELECT n.nomor_urut, b.tanggal::text AS bayar, u.tanggal::text AS uang FROM nota n JOIN pembayaran b ON b.nota_id = n.id JOIN mutasi_uang u ON u.pembayaran_id = b.id WHERE n.id = $1", [nota.id]);
    expect(d.rows[0]).toEqual({ nomor_urut: null, bayar: HARI, uang: HARI });
  });

  it("refuses the same number in another case, a number of the till's own pattern and a date after today, with the database's codes", async () => {
    const { x, h } = keranjang(randomUUID(), total);
    const kirim = (nomor: string, tanggal: string) => langsung("simpan_nota_kertas", muatanNotaKertas(x, h, "uji-emu", { nomor, tanggal }, randomUUID()), randomUUID());
    expect(await kirim(`  pk-${TAG.toUpperCase()} `, TANGGAL_KERTAS)).toMatchObject({ ok: false, kode: "NOMOR_KERTAS_SUDAH_ADA", rincian: { nota_id: nota.id } });
    const mesin = (await k.query("SELECT nomor FROM nota WHERE toko_id = $1 AND asal = 'kasir' LIMIT 1", [CV])).rows[0]?.nomor as string | undefined;
    if (mesin) expect(await kirim(mesin, TANGGAL_KERTAS)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "nomor_kertas", sebab: "pola_mesin" } });
    const besok = (await k.query("SELECT (tanggal_wib(now()) + 1)::text AS t")).rows[0].t;
    expect(await kirim(`PK-${TAG}-b`, besok)).toMatchObject({ ok: false, kode: "TANGGAL_KERTAS_TIDAK_VALID", rincian: { tanggal_kertas: besok, hari_ini: HARI } });
    // with no approval of its own the save is refused, and nothing was written
    expect(await kirim(`PK-${TAG}-c`, TANGGAL_KERTAS)).toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_DITEMUKAN" });
    expect((await k.query("SELECT count(*)::int AS n FROM nota WHERE toko_id = $1 AND nomor LIKE $2", [CV, `PK-${TAG}%`])).rows[0].n).toBe(1);
  });
});
