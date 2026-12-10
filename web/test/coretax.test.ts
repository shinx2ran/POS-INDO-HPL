// Coretax on the device: the checks and the refusal sentences (data/coretax.ts), and the fake backend's catat_coretax and task rules
// (palsu-coretax.ts, the rules of 4.5, 2.3.17 rev 3.26/3.27 and decisions 298 and 299). Every name and number is invented.
import { describe, expect, it } from "vitest";
import { kunciBaru } from "../src/data/kirim.ts";
import { bersihNomor, kerjaanTugas, PESAN_CORETAX, pesanCatatCoretax, periksaCoretax } from "../src/data/coretax.ts";
import { CoretaxPalsu, type NotaCoretax } from "../src/data/palsu-coretax.ts";
import type { Ctx } from "../src/data/palsu-dasar.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { CV, muatanTunai, palsuMasuk, satuanDari } from "./bantu.ts";

describe("periksaCoretax: what is cleaned and checked before sending", () => {
  const ok = (nomor: string, tanggal = "2026-12-07", status = "Approved") => periksaCoretax({ nomor, tanggal, status }, "2026-12-05", "2026-12-07");
  it("sends exactly the three fields, trimmed at both ends", () => {
    expect(ok("  0400000000001  ", "2026-12-06", "  Approved ")).toEqual({ ok: true, muatan: { coretax_nomor: "0400000000001", coretax_tanggal: "2026-12-06", coretax_status: "Approved" } });
  });
  it("removes invisible characters from the number and the status, and refuses a space inside the number", () => {
    expect(bersihNomor("​04‌00‍0⁠0﻿᠎0\u0085")).toBe("0400000");
    const h = ok("​0400﻿", "2026-12-06", "​Approved⁠");
    expect(h).toMatchObject({ ok: true, muatan: { coretax_nomor: "0400", coretax_status: "Approved" } });
    expect(ok("0400 0000")).toEqual({ ok: false, kolom: "nomor", pesan: PESAN_CORETAX.nomorSpasi });
    expect(ok("0400\t0000")).toMatchObject({ ok: false, pesan: PESAN_CORETAX.nomorSpasi });
    // a whitespace-only box is empty
    expect(ok("   ")).toEqual({ ok: false, kolom: "nomor", pesan: PESAN_CORETAX.nomorKosong });
  });
  it("lengths count characters, 40 at most", () => {
    expect(ok("1".repeat(40)).ok).toBe(true);
    expect(ok("1".repeat(41))).toMatchObject({ ok: false, pesan: PESAN_CORETAX.nomorPanjang });
    expect(ok("😀".repeat(40)).ok).toBe(true);
    expect(ok("123", "2026-12-07", "x".repeat(41))).toMatchObject({ ok: false, kolom: "status", pesan: PESAN_CORETAX.statusPanjang });
    expect(ok("123", "2026-12-07", "  ")).toMatchObject({ ok: false, kolom: "status", pesan: PESAN_CORETAX.statusKosong });
  });
  it("the date is not before the nota's date and not after today", () => {
    expect(ok("123", "2026-12-04")).toEqual({ ok: false, kolom: "tanggal", pesan: PESAN_CORETAX.tanggalSebelumNota });
    expect(ok("123", "2026-12-05").ok).toBe(true);
    expect(ok("123", "2026-12-08")).toEqual({ ok: false, kolom: "tanggal", pesan: PESAN_CORETAX.tanggalMasaDepan });
    expect(ok("123", "")).toEqual({ ok: false, kolom: "tanggal", pesan: PESAN_CORETAX.tanggalKosong });
  });
});

describe("pesanCatatCoretax: a sentence for every refusal", () => {
  it("maps each code and each sebab", () => {
    const m = (kolom: string, sebab?: string) => pesanCatatCoretax({ kode: "MUATAN_TIDAK_VALID", rincian: sebab ? { kolom, sebab } : { kolom } });
    expect(m("coretax_nomor", "spasi")).toBe(PESAN_CORETAX.nomorSpasi);
    // without a sebab the database says only that the field is wrong: no claim that it was left empty
    expect(m("coretax_nomor")).toBe("Nomor Coretax tidak valid");
    expect(m("coretax_tanggal", "sebelum_nota")).toBe(PESAN_CORETAX.tanggalSebelumNota);
    expect(m("coretax_tanggal", "masa_depan")).toBe(PESAN_CORETAX.tanggalMasaDepan);
    expect(m("coretax_status")).toBe("Status Coretax tidak valid");
    expect(m("coretax_tanggal")).toBe("Tanggal Coretax tidak valid");
    expect(pesanCatatCoretax({ kode: "NOTA_BUKAN_FAKTUR" })).toBe("Nota ini bukan faktur pajak, jadi tidak dicatat di Coretax");
    expect(pesanCatatCoretax({ kode: "NOTA_TIDAK_DITEMUKAN" })).toBe("Nota tidak ditemukan");
    expect(pesanCatatCoretax({ kode: "PERAN_TIDAK_BOLEH" })).toBe("Hanya pemilik yang boleh mencatat Coretax");
    expect(pesanCatatCoretax({ kode: "KODE_ASING", pesan: "Pesan dari server" })).toBe("Pesan dari server");
  });
  it("words both kinds of task and names the target nota", () => {
    expect(kerjaanTugas({ jenisEfektif: "perlu_pengganti", nomor: "A-1", notaTujuanNomor: "A-2" })).toBe("Catat nota pengganti A-2 di Coretax");
    expect(kerjaanTugas({ jenisEfektif: "perlu_pembatalan", nomor: "A-1", notaTujuanNomor: "A-1" })).toBe("Batalkan faktur A-1 di Coretax, lalu catat statusnya dibatalkan");
  });
});

// ---------------------------------------------------------------- the fake's rules

const ctx = (menit: number, peran: Ctx["peran"] = "pemilik"): Ctx => ({ uid: "u", nama: "Pemilik Contoh", peran, toko: CV, kunci: kunciBaru(), waktu: `2026-12-07T0${Math.floor(menit / 60)}:${String(menit % 60).padStart(2, "0")}:00Z`, tanggal: "2026-12-07" });
let n = 0;
const nota = (nomor: string, o: Partial<NotaCoretax> = {}): NotaCoretax => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, nomor, tanggal: "2026-12-05", total: 185_000, toko_id: CV, pelanggan_id: "p1", pembeli: { nama: "CV Contoh Interior" },
  jenis_nota: "faktur_pajak", status: "aktif", penggantiId: null, ...o,
});
const catat = (c: CoretaxPalsu, cx: Ctx, notas: NotaCoretax[], x: NotaCoretax, status = "Approved", tanggal = "2026-12-06", nomor = "0400000000001") =>
  c.catat(cx, { versi: 1, nota_id: x.id, coretax_nomor: nomor, coretax_tanggal: tanggal, coretax_status: status }, notas);
const uji = () => new CoretaxPalsu((awal) => `${awal}000000-0000-4000-8000-${String(++n).padStart(12, "0")}`);

describe("the fake's catat_coretax: the refusals of the SQL, in its order", () => {
  it("refuses the number with whitespace, the date before the nota and in the future, an eceran nota, another store's nota and a caller who is not the owner", () => {
    const c = uji();
    const a = nota("F-1");
    const notas = [a, nota("E-1", { jenis_nota: "eceran" }), nota("X-1", { toko_id: "lain" })];
    const kena = (f: () => unknown) => { try { f(); return null; } catch (e) { return e as { kode: string; rincian?: unknown }; } };
    expect(kena(() => catat(c, ctx(1), notas, a, "Approved", "2026-12-06", "04 00"))).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "coretax_nomor", sebab: "spasi" } });
    expect(kena(() => catat(c, ctx(1), notas, a, "Approved", "2026-12-04"))).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "coretax_tanggal", sebab: "sebelum_nota" } });
    expect(kena(() => catat(c, ctx(1), notas, a, "Approved", "2026-12-08"))).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "coretax_tanggal", sebab: "masa_depan" } });
    expect(kena(() => catat(c, ctx(1), notas, notas[1]!))).toMatchObject({ kode: "NOTA_BUKAN_FAKTUR" });
    expect(kena(() => catat(c, ctx(1), notas, notas[2]!))).toMatchObject({ kode: "NOTA_TIDAK_DITEMUKAN" });
    expect(kena(() => catat(c, ctx(1, "kasir"), notas, a))).toMatchObject({ kode: "PERAN_TIDAK_BOLEH" });
    expect(c.catatanNota(CV, a.id)).toEqual([]);
  });
  it("stores 'dibatalkan' in one spelling and trims the status; a record is listed newest first", () => {
    const c = uji();
    const a = nota("F-1");
    catat(c, ctx(1), [a], a, "  DiBaTaLkAn ");
    catat(c, ctx(2), [a], a, " Approved ");
    expect(c.catatanNota(CV, a.id).map((x) => x.status)).toEqual(["Approved", "dibatalkan"]);
  });
});

describe("the fake's Coretax tasks: open or done, and the kind, as the view decides", () => {
  it("a pembatalan task (cancelled nota) is done only while the NEWEST record says dibatalkan; a later other status reopens it", () => {
    const c = uji();
    const a = nota("F-1");
    catat(c, ctx(1), [a], a);                              // recorded before it was cancelled
    a.status = "dibatalkan";
    expect(c.sesudahBerakhir(ctx(2), a, null)).toBe(true);
    const buka = () => c.daftar(CV, null, 50, 0, [a])[0]!;
    expect(buka()).toMatchObject({ jenisEfektif: "perlu_pembatalan", selesai: false, notaTujuanId: a.id, notaTujuanNomor: "F-1", notaPenggantiId: null });
    catat(c, ctx(3), [a], a, "dibatalkan");
    expect(buka()).toMatchObject({ selesai: true, selesaiPada: ctx(3).waktu, coretaxStatus: "dibatalkan" });
    catat(c, ctx(4), [a], a, "Approved");
    expect(buka()).toMatchObject({ selesai: false, selesaiPada: null, coretaxStatus: "Approved" });
  });
  it("a replaced faktur needs its replacement recorded (perlu_pengganti): any record on the replacement closes it", () => {
    const c = uji();
    const baru = nota("F-2");
    const lama = nota("F-1");
    catat(c, ctx(1), [lama, baru], lama);
    Object.assign(lama, { status: "diganti", penggantiId: baru.id });
    expect(c.sesudahBerakhir(ctx(2), lama, baru)).toBe(true);
    expect(c.daftar(CV, false, 50, 0, [lama, baru])[0]).toMatchObject({ jenisEfektif: "perlu_pengganti", notaTujuanNomor: "F-2", notaPenggantiNomor: "F-2", selesai: false });
    catat(c, ctx(3), [lama, baru], baru, "Approved");
    expect(c.daftar(CV, null, 50, 0, [lama, baru])[0]).toMatchObject({ selesai: true, selesaiPada: ctx(3).waktu });
  });
  it("a replacement that is eceran needs a pembatalan of the old faktur, and the walk stops there", () => {
    const c = uji();
    const baru = nota("E-2", { jenis_nota: "eceran", status: "diganti" });
    const lama = nota("F-1");
    catat(c, ctx(1), [lama, baru], lama);
    Object.assign(lama, { status: "diganti", penggantiId: baru.id });
    c.sesudahBerakhir(ctx(2), lama, baru);
    expect(c.daftar(CV, null, 50, 0, [lama, baru])[0]).toMatchObject({ jenisEfektif: "perlu_pembatalan", notaTujuanNomor: "F-1" });
  });
  it("a chain passes on to the replacement's replacement while that one ended by Koreksi with no record of its own", () => {
    const c = uji();
    const akhir = nota("F-3");
    const tengah = nota("F-2", { status: "diganti", penggantiId: akhir.id });   // (ended by Koreksi, never recorded)
    const lama = nota("F-1");
    const semua = [lama, tengah, akhir];
    catat(c, ctx(1), semua, lama);
    lama.status = "diganti";
    lama.penggantiId = tengah.id;
    c.sesudahBerakhir(ctx(2), lama, tengah);
    expect(c.daftar(CV, null, 50, 0, semua)[0]).toMatchObject({ jenisEfektif: "perlu_pengganti", notaTujuanNomor: "F-3", notaPenggantiNomor: "F-2" });
    // the middle one was recorded in Coretax: the chain stops there
    catat(c, ctx(3), semua, tengah);
    expect(c.daftar(CV, null, 50, 0, semua).find((t) => t.nomor === "F-1")).toMatchObject({ jenisEfektif: "perlu_pengganti", notaTujuanNomor: "F-2", selesai: true });
  });
  it("recording an ended nota opens its task (any order of the two calls), but not with status dibatalkan, and only once", () => {
    const c = uji();
    const a = nota("F-1", { status: "dibatalkan" });
    expect(catat(c, ctx(1), [a], a, "dibatalkan").tugas_coretax).toBe(false);
    expect(catat(c, ctx(2), [a], a, "Approved").tugas_coretax).toBe(true);
    expect(catat(c, ctx(3), [a], a, "Approved").tugas_coretax).toBe(false);
    expect(c.daftar(CV, null, 50, 0, [a])).toHaveLength(1);
  });
  it("a nota without any record gets no task when it ends; open ones come first, then newest opened; paging by limit and offset", () => {
    const c = uji();
    const bersih = nota("F-0", { status: "dibatalkan" });   // never recorded
    expect(c.sesudahBerakhir(ctx(1), bersih, null)).toBe(false);
    const semua: NotaCoretax[] = [];
    for (let i = 0; i < 5; i++) { const x = nota(`F-${i + 1}`); semua.push(x); catat(c, ctx(i + 1), semua, x); x.status = "dibatalkan"; c.sesudahBerakhir(ctx(10 + i), x, null); }
    catat(c, ctx(30), semua, semua[0]!, "dibatalkan");                                  // F-1 is done
    expect(c.daftar(CV, null, 50, 0, semua).map((t) => t.nomor)).toEqual(["F-5", "F-4", "F-3", "F-2", "F-1"]);
    expect(c.daftar(CV, false, 2, 0, semua).map((t) => t.nomor)).toEqual(["F-5", "F-4"]);
    expect(c.daftar(CV, false, 2, 2, semua).map((t) => t.nomor)).toEqual(["F-3", "F-2"]);
    expect(c.daftar(CV, true, 50, 0, semua).map((t) => t.nomor)).toEqual(["F-1"]);
    expect(c.daftar("lain", null, 50, 0, semua)).toEqual([]);
  });
});

describe("through the adapter: Batalkan of a recorded faktur opens a task, an unrecorded one does not", () => {
  async function fakturContoh(a: AdapterPalsu) {
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
    const s = await satuanDari(a, CV, "HPL-0001");
    const pel = (await a.daftarPelanggan(CV, "interior", 10, 0))[0]!;
    const kirim = (total: number) => a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", total, { jenis_nota: "faktur_pajak", pelanggan_id: pel.pelangganId }));
    let j = await kirim(185_000);
    // the customer's price tier decides the price: the database's own total is taken
    if (!j.ok && j.kode === "HARGA_BERUBAH") j = await kirim((j.rincian as { total: number }).total);
    expect(j.ok, j.kode).toBe(true);
    return (j.data as { nota: { id: string; nomor: string } }).nota;
  }
  async function batalkan(a: AdapterPalsu, id: string) {
    const m = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "batalkan", nota_id: id, alasan: "uji", rincian: { total: 185_000 } });
    const pid = (m.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
    await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-pemilik-1", pin: "222222" });
    return a.aksiSekali("batalkan_nota", CV, kunciBaru(), { versi: 1, nota_id: id, alasan: "uji", persetujuan_id: pid, pengembalian: { metode: "tunai", referensi: null } });
  }
  it("records, cancels, lists the task and closes it with 'dibatalkan'", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    const f = await fakturContoh(a);
    const c = await a.aksiSekali("catat_coretax", CV, kunciBaru(), { versi: 1, nota_id: f.id, coretax_nomor: "0400000000001", coretax_tanggal: "2026-12-07", coretax_status: "Approved" });
    expect(c).toMatchObject({ ok: true, data: { tugas_coretax: false } });
    expect(await a.catatanCoretax(CV, f.id)).toMatchObject([{ nomor: "0400000000001", tanggal: "2026-12-07", status: "Approved", dibuatOleh: "Pemilik Contoh" }]);
    const b = await batalkan(a, f.id);
    expect(b).toMatchObject({ ok: true, data: { tugas_coretax: true } });
    expect(await a.tugasCoretax(CV, false, 50, 0)).toMatchObject([{ nomor: f.nomor, jenisEfektif: "perlu_pembatalan", selesai: false, notaTujuanId: f.id, coretaxStatus: "Approved" }]);
    await a.aksiSekali("catat_coretax", CV, kunciBaru(), { versi: 1, nota_id: f.id, coretax_nomor: "0400000000001", coretax_tanggal: "2026-12-07", coretax_status: "DIBATALKAN" });
    expect(await a.tugasCoretax(CV, false, 50, 0)).toEqual([]);
    expect(await a.tugasCoretax(CV, true, 50, 0)).toMatchObject([{ selesai: true, coretaxStatus: "dibatalkan" }]);
  });
  it("a cancelled faktur that was never recorded opens no task; the task list is for the owner only", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    const f = await fakturContoh(a);
    expect(await batalkan(a, f.id)).toMatchObject({ ok: true, data: { tugas_coretax: false } });
    expect(await a.tugasCoretax(CV, null, 50, 0)).toEqual([]);
    const k = await palsuMasuk("kasir@contoh.test");
    await expect(k.tugasCoretax(CV, null, 50, 0)).rejects.toMatchObject({ status: 403 });
    expect(await k.aksiSekali("catat_coretax", CV, kunciBaru(), { versi: 1, nota_id: f.id, coretax_nomor: "1", coretax_tanggal: "2026-12-07", coretax_status: "Approved" })).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
  });
});
