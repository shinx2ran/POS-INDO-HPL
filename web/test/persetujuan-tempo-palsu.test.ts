// [rev 3.56] The fake backend, as the database: for a tempo_lewat request it writes the customer's debt, its overdue part, the limit in force
// and whether tempo is allowed (4.5 minta_persetujuan), in place of what the till sent. Every name and number is invented.
import { describe, expect, it } from "vitest";
import { kunciBaru } from "../src/data/kirim.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { CV, muatanTunai, palsuMasuk, satuanDari } from "./bantu.ts";

const DARI_KASIR = { saldo: 1, saldo_lewat: 2, limit: 99_000_000, tempo_boleh: true };

/** Asks for a tempo approval with the till's own figures, and gives what was stored. */
async function mintaTempo(a: AdapterPalsu, pelanggan: string, notaId: string | null = null) {
  const j = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "tempo_lewat", nota_id: notaId, alasan: "Uji",
    rincian: { total_tampil: 700_000, pelanggan_id: pelanggan, kunci_perangkat: kunciBaru(), ...DARI_KASIR } });
  expect(j.ok, j.kode).toBe(true);
  const id = (j.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
  return (await a.persetujuanMenunggu(CV)).find((x) => x.id === id)!.rincian;
}

describe("fake backend: the stored figures of a tempo request", () => {
  it("the four keys replace what the till sent; the nota being replaced is left out of the debt, not of the overdue part", async () => {
    let kini = new Date("2026-12-07T03:00:00Z");
    const a = await palsuMasuk("kasir@contoh.test", kini);
    (a as unknown as { sekarang: () => Date }).sekarang = () => kini;
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
    const semua = await a.daftarPelanggan(CV, "", 50, 0);
    const [satu, lain] = semua.filter((x) => x.tempoAktif && x.limitTempo !== null && x.lamaTempoHari !== null);
    const tanpa = semua.find((x) => !x.tempoAktif && x.kode !== "UMUM")!;
    const s = await satuanDari(a, CV, "LEM-0001");
    const jualTempo = async (qty: string) => {
      const muat = (jumlah: number) => muatanTunai(s, qty, jumlah, { pelanggan_id: satu!.pelangganId, pembayaran: [{ metode: "tempo", jumlah, uang_diterima: null, referensi: null }] });
      const kunci = kunciBaru();
      const { total } = (await a.aksiSekali("simpan_nota", CV, kunci, muat(1))).rincian as { total: number };
      const j = await a.aksiSekali("simpan_nota", CV, kunci, muat(total));
      expect(j.ok, j.kode).toBe(true);
      return (j.data as { nota: { id: string; total: number } }).nota;
    };
    const n1 = await jualTempo("1");
    const n2 = await jualTempo("2");

    const utang = n1.total + n2.total;
    expect(await mintaTempo(a, satu!.pelangganId)).toMatchObject({ saldo: utang, saldo_lewat: 0, limit: satu!.limitTempo, tempo_boleh: true, total_tampil: 700_000 });
    expect(await mintaTempo(a, satu!.pelangganId, n2.id)).toMatchObject({ saldo: n1.total, saldo_lewat: 0, limit: satu!.limitTempo, tempo_boleh: true });
    // the replacement goes to another customer: the old nota was never part of that debt
    expect(await mintaTempo(a, lain!.pelangganId, n2.id)).toMatchObject({ saldo: 0, saldo_lewat: 0, limit: lain!.limitTempo, tempo_boleh: true });
    expect(await mintaTempo(a, tanpa.pelangganId)).toMatchObject({ saldo: 0, saldo_lewat: 0, limit: 0, tempo_boleh: false });

    kini = new Date("2027-03-01T03:00:00Z");
    expect(await mintaTempo(a, satu!.pelangganId, n2.id)).toMatchObject({ saldo: n1.total, saldo_lewat: utang });
  });
});
