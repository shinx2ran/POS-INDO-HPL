// kirimAksi (6.3 device rules): zod first, one key for every resend, 1/2/4 s waits, "Periksa nota ini"
// after the last failure, 401/403 -> "Masuk ulang", ulangan counts as ok.
import { describe, expect, it } from "vitest";
import type { Jawaban } from "@pos/kontrak";
import { GalatTransport, type Adapter } from "../src/data/adapter.ts";
import { kirimAksi, kunciBaru, pesanJawaban } from "../src/data/kirim.ts";
import { CV, muatanTunai, palsuMasuk, satuanDari } from "./bantu.ts";

const tanpaTidur = (catat: number[]) => ({ tidur: async (ms: number) => { catat.push(ms); }, acak: () => 0.5 });

describe("kirimAksi", () => {
  it("refuses a bad payload locally with MUATAN_TIDAK_VALID and sends nothing", async () => {
    const a = await palsuMasuk();
    const h = await kirimAksi(a, "simpan_nota", CV, kunciBaru(), { versi: 1, baris: [] });
    expect(h.jenis).toBe("jawaban");
    if (h.jenis !== "jawaban") return;
    expect(h.jawaban.ok).toBe(false);
    expect(h.jawaban.kode).toBe("MUATAN_TIDAK_VALID");
    expect(a.log).toHaveLength(0);
  });

  it("resends with the same key after 1, 2 and 4 s (+ jitter), then asks to check the nota", async () => {
    const a = await palsuMasuk();
    const s = await satuanDari(a, CV, "HPL-0001");
    a.putus = true;
    const tidur: number[] = [];
    const h = await kirimAksi(a, "simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", 185_000), tanpaTidur(tidur));
    expect(h.jenis).toBe("periksa");
    expect(tidur).toEqual([1250, 2250, 4250]);
    expect(a.gagal).toBe(4);
  });

  it("an answer after a lost one comes back as ulangan with the same nota", async () => {
    const a = await palsuMasuk();
    const s = await satuanDari(a, CV, "HPL-0001");
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 0 });
    const kunci = kunciBaru();
    const m = muatanTunai(s, "1", 185_000);
    const pertama = await kirimAksi<{ nota: { nomor: string } }>(a, "simpan_nota", CV, kunci, m);
    const kedua = await kirimAksi<{ nota: { nomor: string } }>(a, "simpan_nota", CV, kunci, m);
    if (pertama.jenis !== "jawaban" || kedua.jenis !== "jawaban") throw new Error("no answer");
    expect(pertama.jawaban.ok && !pertama.jawaban.ulangan).toBe(true);
    expect(kedua.jawaban.ok && kedua.jawaban.ulangan).toBe(true);
    expect(kedua.jawaban.data?.nota.nomor).toBe(pertama.jawaban.data?.nota.nomor);
  });

  it("401/403 means Masuk ulang, without resending", async () => {
    let n = 0;
    const a = { aksiSekali: async () => { n++; throw new GalatTransport("unauthorized", "unauthorized", 401); } } as unknown as Adapter;
    const h = await kirimAksi(a, "minta_cetak", CV, kunciBaru(), { versi: 1, jenis_dokumen: "nota", nota_id: kunciBaru(), salinan: null, perangkat: null });
    expect(h).toEqual({ jenis: "masuk_ulang" });
    expect(n).toBe(1);
  });

  it("shows the Indonesian text of a code", () => {
    expect(pesanJawaban({ kode: "UANG_KURANG", pesan: "x" } as Pick<Jawaban, "kode" | "pesan">)).not.toBe("UANG_KURANG");
  });
});
