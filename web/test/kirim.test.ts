// kirimAksi (6.3 device rules): zod first, one key for every resend, 1/2/4 s waits, "Periksa nota ini"
// after the last failure, 401/403 -> "Masuk ulang", ulangan counts as ok.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Jawaban } from "@pos/kontrak";
import { GalatTransport, type Adapter } from "../src/data/adapter.ts";
import { BATAS_KIRIM_BAWAAN, BATAS_TRY_BAWAAN, denganBatas, kirimAksi, kunciBaru, pesanJawaban } from "../src/data/kirim.ts";
import { kirimBuatTautan, type MasukanBuatTautan } from "../src/data/opname.ts";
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
    const a = { penggunaKini: () => "u", aksiSekali: async () => { n++; throw new GalatTransport("unauthorized", "unauthorized", 401); } } as unknown as Adapter;
    const h = await kirimAksi(a, "minta_cetak", CV, kunciBaru(), { versi: 1, jenis_dokumen: "nota", nota_id: kunciBaru(), salinan: null, perangkat: null });
    expect(h).toEqual({ jenis: "masuk_ulang" });
    expect(n).toBe(1);
  });

  it("[rev 3.56] `lanjut` is asked before every resend, never before the first try; false ends the loop as \"periksa\" with nothing more sent", async () => {
    const catat: string[] = [];
    const a = { penggunaKini: () => "u", aksiSekali: async () => { catat.push("kirim"); throw new GalatTransport("Failed to fetch"); } } as unknown as Adapter;
    const m = { versi: 1, jenis_dokumen: "nota", nota_id: kunciBaru(), salinan: null, perangkat: null };
    let boleh = 2;
    const h = await kirimAksi(a, "minta_cetak", CV, kunciBaru(), m, { ...tanpaTidur([]), lanjut: () => { catat.push("tanya"); return boleh-- > 0; } });
    expect(h).toEqual({ jenis: "periksa", galat: "Failed to fetch" });
    expect(catat).toEqual(["kirim", "tanya", "kirim", "tanya", "kirim", "tanya"]);
    catat.length = 0;
    await kirimAksi(a, "minta_cetak", CV, kunciBaru(), m, tanpaTidur([]));
    expect(catat).toEqual(["kirim", "kirim", "kirim", "kirim"]);
  });

  it("[rev 3.56] the longest a whole send can take: four tries of 30 s, the waits of 1, 2 and 4 s and their 0-500 ms", () => {
    expect(BATAS_KIRIM_BAWAAN).toBe(4 * 30_000 + 7_000 + 3 * 500);
  });

  it("shows the Indonesian text of a code", () => {
    expect(pesanJawaban({ kode: "UANG_KURANG", pesan: "x" } as Pick<Jawaban, "kode" | "pesan">)).not.toBe("UANG_KURANG");
  });
});

// [rev 3.13] decision 281: one try that has no answer is given up after `batasTry` (30 s by default) and counts as a
// transport failure; the resend loop goes on with the same key.
describe("the time limit of one try (decision 281)", () => {
  afterEach(() => { vi.useRealTimers(); });
  const minta = (kunci = "k-1") => ({ versi: 1, jenis_dokumen: "nota", nota_id: kunci, salinan: null, perangkat: null });
  const tanpaTungguJeda = { tidur: async () => {}, acak: () => 0 };
  const jawabOk = (kunci: string): Jawaban => ({ ok: true, kode: "OK", pesan: "", aksi: "minta_cetak", kunci, ulangan: false, ref_galat: null, data: {}, rincian: null, peringatan: [] });

  it("a try that never settles is given up; the next try goes out with the same key and its answer is returned", async () => {
    const kunci = kunciBaru();
    const dipakai: string[] = [];
    const a = { penggunaKini: () => "u", aksiSekali: (_ak: string, _t: string, k: string) => { dipakai.push(k); return dipakai.length === 1 ? new Promise<Jawaban>(() => {}) : Promise.resolve(jawabOk(k)); } } as unknown as Adapter;
    const h = await kirimAksi(a, "minta_cetak", CV, kunci, minta(kunciBaru()), { ...tanpaTungguJeda, batasTry: 5 });
    expect(h.jenis).toBe("jawaban");
    if (h.jenis === "jawaban") expect(h.jawaban.kunci).toBe(kunci);
    expect(dipakai).toEqual([kunci, kunci]);
  });

  it("when every try hangs the end is \"periksa\" after four tries (the waits run between them), never a hang", async () => {
    const kunci = kunciBaru();
    const dipakai: string[] = [];
    const tidur: number[] = [];
    const a = { penggunaKini: () => "u", aksiSekali: (_ak: string, _t: string, k: string) => { dipakai.push(k); return new Promise<Jawaban>(() => {}); } } as unknown as Adapter;
    const h = await kirimAksi(a, "minta_cetak", CV, kunci, minta(kunciBaru()), { tidur: async (ms) => { tidur.push(ms); }, acak: () => 0.5, batasTry: 5 });
    expect(h.jenis).toBe("periksa");
    expect(dipakai).toEqual([kunci, kunci, kunci, kunci]);
    expect(tidur).toEqual([1250, 2250, 4250]);
  });

  it("the limit is 30 s by default, one per try", async () => {
    expect(BATAS_TRY_BAWAAN).toBe(30_000);
    vi.useFakeTimers();
    let n = 0;
    const a = { penggunaKini: () => "u", aksiSekali: () => { n++; return new Promise<Jawaban>(() => {}); } } as unknown as Adapter;
    let selesai: string | null = null;
    const p = kirimAksi(a, "minta_cetak", CV, kunciBaru(), minta(kunciBaru()), tanpaTungguJeda).then((h) => { selesai = h.jenis; });
    await vi.advanceTimersByTimeAsync(29_999);
    expect(n).toBe(1);
    expect(selesai).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(n).toBe(2);
    await vi.advanceTimersByTimeAsync(30_000 * 3);
    await p;
    expect(n).toBe(4);
    expect(selesai).toBe("periksa");
  });

  it("a late answer or error of a given-up try is ignored; the timer is cleared when a try settles", async () => {
    vi.useFakeTimers();
    let lepaskan!: (j: Jawaban) => void;
    let tolak!: (e: unknown) => void;
    let n = 0;
    const a = { penggunaKini: () => "u", aksiSekali: (_ak: string, _t: string, k: string) => {
      n++;
      if (n === 1) return new Promise<Jawaban>((r) => { lepaskan = r; });
      if (n === 2) return new Promise<Jawaban>((_r, g) => { tolak = g; });
      return Promise.resolve(jawabOk(k));
    } } as unknown as Adapter;
    const kunci = kunciBaru();
    const p = kirimAksi(a, "minta_cetak", CV, kunci, minta(kunciBaru()), tanpaTungguJeda);
    await vi.advanceTimersByTimeAsync(30_000);                       // try 1 given up
    await vi.advanceTimersByTimeAsync(30_000);                       // try 2 given up
    const h = await p;                                               // try 3 answered
    expect(h.jenis).toBe("jawaban");
    lepaskan(jawabOk("terlambat"));
    tolak(new Error("terlambat"));                                   // nothing is thrown or left unhandled
    await vi.advanceTimersByTimeAsync(0);
    expect(h.jenis === "jawaban" && h.jawaban.kunci).toBe(kunci);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("denganBatas: a try that settles in time (answer or error) clears its timer and passes the result on", async () => {
    vi.useFakeTimers();
    await expect(denganBatas(() => Promise.resolve(7), 30_000)).resolves.toBe(7);
    expect(vi.getTimerCount()).toBe(0);
    await expect(denganBatas(() => Promise.reject(new Error("x")), 30_000)).rejects.toThrow("x");
    expect(vi.getTimerCount()).toBe(0);
    await expect(denganBatas(() => { throw new Error("sync"); }, 30_000)).rejects.toThrow("sync");
    expect(vi.getTimerCount()).toBe(0);
    const p = denganBatas(() => new Promise<number>(() => {}), 30_000);
    const galat = p.catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await galat).toMatchObject({ name: "GalatTransport", kode: "timeout" });
  });

  it("the link maker (kirimBuatTautan) gives up a hanging try and resends the same body; all hanging ends in \"periksa\"", async () => {
    const m = { kunci: kunciBaru() } as unknown as MasukanBuatTautan;
    const dikirim: unknown[] = [];
    const hasil = { jawaban: jawabOk(m.kunci) };
    const a = { buatTautanHitung: (x: MasukanBuatTautan) => { dikirim.push(x); return dikirim.length === 1 ? new Promise(() => {}) : Promise.resolve(hasil); } } as unknown as Adapter;
    const h = await kirimBuatTautan(a, m, { ...tanpaTungguJeda, batasTry: 5 });
    expect(h).toEqual({ jenis: "hasil", hasil });
    expect(dikirim).toEqual([m, m]);
    const semua = { buatTautanHitung: () => new Promise(() => {}) } as unknown as Adapter;
    expect((await kirimBuatTautan(semua, m, { ...tanpaTungguJeda, batasTry: 5 })).jenis).toBe("periksa");
  });
});
