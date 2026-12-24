// [rev 3.56] The fake backend, as the database: a Koreksi approval is for the customer of the replacement it was asked for (4.5 minta_persetujuan
// and koreksi_nota; db/tests/ikatan-persetujuan.test.ts has the same cases). Every name and number is invented.
import { describe, expect, it } from "vitest";
import { PELANGGAN_UMUM_ID } from "../src/data/jenis.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { CV, muatanTunai, palsuMasuk, satuanDari } from "./bantu.ts";

type M = Record<string, unknown>;

/** A cash sale of one LEM-0001 to `pelanggan` (one who buys at Standar, so only the customer differs from a walk-in). */
async function siap() {
  const a = await palsuMasuk();
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
  const pelanggan = (await a.daftarPelanggan(CV, "", 50, 0)).find((x) => x.tingkatHarga === null && x.pelangganId !== PELANGGAN_UMUM_ID)!.pelangganId;
  const s = await satuanDari(a, CV, "LEM-0001");
  const j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", 52_000, { pelanggan_id: pelanggan }));
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  const lama = (j.data as { nota: { id: string } }).nota.id;
  const pengganti = (pelangganId: string | null): M => { const { versi: _v, pembayaran: _p, ...n } = muatanTunai(s, "1", 52_000, { pelanggan_id: pelangganId }); return n; };
  const minta = (g: M) => a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "koreksi", nota_id: lama, alasan: "Uji", rincian: { pengganti: g } });
  const setuju = async (g: M) => {
    const m = await minta(g);
    expect(m.ok, JSON.stringify([m.kode, m.rincian])).toBe(true);
    const id = (m.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
    const simpanan = (await a.persetujuanMenunggu(CV)).find((x) => x.id === id)!.rincian as M;
    await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-senior-1", pin: "111111" });
    return { id, simpanan: simpanan.pelanggan_id };
  };
  const koreksi = (id: string, pelangganId: string | null) =>
    a.aksiSekali("koreksi_nota", CV, kunciBaru(), { versi: 1, nota_id: lama, alasan: "Uji", persetujuan_id: id, pengganti: pengganti(pelangganId), selisih: null });
  return { a, lama, pelanggan, pengganti, minta, setuju, koreksi };
}
const status = async (a: AdapterPalsu, id: string) => (await a.riwayatHariIni(CV, 50, 0)).find((x) => x.notaId === id)!.status;

describe("fake backend: a Koreksi approval is bound to the replacement's customer", () => {
  it.each([
    ["named in the replacement", (p: string): string | null | undefined => p, true],
    ["not named (no key): the old nota's own customer", (_p: string): string | null | undefined => undefined, true],
    ["null: the walk-in customer", (_p: string): string | null | undefined => null, false],
  ] as const)("%s", async (_n, minta, bernama) => {
    const t = await siap();
    const { pelanggan_id: _x, ...g } = t.pengganti(null);
    const nilai = minta(t.pelanggan);
    const { id, simpanan } = await t.setuju(nilai === undefined ? g : { ...g, pelanggan_id: nilai });
    const [untuk, lain] = bernama ? [t.pelanggan, PELANGGAN_UMUM_ID] : [PELANGGAN_UMUM_ID, t.pelanggan];
    expect(simpanan).toBe(untuk);
    const pid = (x: string) => (x === PELANGGAN_UMUM_ID ? null : x);
    const j = await t.koreksi(id, pid(lain));
    expect([j.ok, j.kode, j.rincian]).toEqual([false, "PERSETUJUAN_TIDAK_COCOK", { persetujuan_id: id, kolom: "pelanggan_id", nilai: lain, disetujui: untuk }]);
    expect(await status(t.a, t.lama)).toBe("aktif");
    const sama = await t.koreksi(id, pid(untuk));
    expect(sama.ok, JSON.stringify([sama.kode, sama.rincian])).toBe(true);
    expect(await status(t.a, t.lama)).toBe("diganti");
  });

  it("a customer id that is no uuid is refused at the request", async () => {
    const t = await siap();
    expect(await t.minta({ total_tampil: 52_000, pelanggan_id: "bukan-uuid" }))
      .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rincian.pengganti.pelanggan_id" } });
  });
});
