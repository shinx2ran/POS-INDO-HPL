// [rev 3.7] Batalkan from Riwayat (4.5 batalkan_nota): the refund by transfer with its reference, and the
// device following the database's answer about the refund (MUATAN_TIDAK_VALID {kolom: 'pengembalian'} ->
// resend without; PENGEMBALIAN_WAJIB -> resend with the chosen method, a path the screen reaches only when it
// saw no paid row), always on the same key (6.3 rule 1).
// Every name and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, muatanTunai, satuanDari } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;

async function siap() {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("kasir@contoh.test", "sandi123");
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  render(
    <MemoryRouter initialEntries={["/riwayat"]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  return a;
}

async function jual(a: AdapterPalsu, ekstra: M = {}) {
  const s = await satuanDari(a, CV, "LEM-0001");
  const kunci = kunciBaru();
  const muat = (total: number) => {
    const m = muatanTunai(s, "1", total, ekstra);
    const p = (m.pembayaran as M[])[0]!;
    p.jumlah = total;
    if (p.metode === "tunai") p.uang_diterima = total;
    return m;
  };
  const j1 = await a.aksiSekali("simpan_nota", CV, kunci, muat(1));
  const j = await a.aksiSekali("simpan_nota", CV, kunci, muat((j1.rincian as { total: number }).total));
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  return (j.data as { nota: { id: string; nomor: string; total: number } }).nota;
}

/** Riwayat -> the nota -> reason and refund method -> Batalkan nota -> the owner's PIN at the counter; answers the open detail panel. */
async function kirimBatal(u: U, nomor: string, cara: "tunai" | "transfer", referensi = "") {
  await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(nomor));
  const detail = await screen.findByRole("dialog", { name: "Detail nota" });
  await u.type(await within(detail).findByLabelText("Alasan batal"), "pembeli batal");
  await u.selectOptions(within(detail).getByLabelText("Cara pengembalian"), cara);
  if (referensi) await u.type(within(detail).getByLabelText("Referensi pengembalian"), referensi);
  await u.click(within(detail).getByRole("button", { name: "Batalkan nota" }));
  const d = await screen.findByRole("dialog", { name: "Persetujuan" });
  expect((within(d).getByLabelText("Alasan") as HTMLInputElement).value).toBe("pembeli batal");
  await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
  const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
  await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
  await u.selectOptions(pilih, "uid-pemilik-1");
  await u.type(within(d).getByLabelText("PIN penyetuju"), "222222");
  await u.click(within(d).getByRole("button", { name: "Setujui" }));
  return detail;
}
async function batalkan(u: U, nomor: string, cara: "tunai" | "transfer", referensi = "") {
  const detail = await kirimBatal(u, nomor, cara, referensi);
  expect(await within(detail).findByText(`Nota ${nomor} dibatalkan`)).toBeTruthy();
  return detail;
}
const TEMPO = [{ metode: "tempo", jumlah: 0, uang_diterima: null, referensi: null }];
const bayarNanti = (a: AdapterPalsu, nota_id: string, jumlah: number) => a.aksiSekali("terima_pembayaran_tempo", CV, kunciBaru(), {
  versi: 1, nota_id, metode: "tunai", jumlah, uang_diterima: jumlah, referensi: null, minta_cetak: false, perangkat: "PC kasir" });
/** The connection of Batalkan: "jawaban_hilang" the database does it and no answer arrives; "tidak_sampai" the request never arrives. */
function putuskan(a: AdapterPalsu, awal: "jawaban_hilang" | "tidak_sampai") {
  const s: { keadaan: "jawaban_hilang" | "tidak_sampai" | "tersambung"; kunci: string[]; muatan: M[] } = { keadaan: awal, kunci: [], muatan: [] };
  const asli = a.aksiSekali.bind(a);
  a.aksiSekali = async (...x) => {
    if (x[0] !== "batalkan_nota") return asli(...x);
    s.kunci.push(x[2]);
    s.muatan.push(x[3]);
    if (s.keadaan === "tidak_sampai") throw new GalatTransport("Failed to fetch");
    const j = await asli(...x);
    if (s.keadaan === "jawaban_hilang") throw new GalatTransport("Failed to fetch");
    return j;
  };
  return s;
}
const barisDaftar = (nomor: string) => within(screen.getByRole("table", { name: "Daftar nota" })).getByText(nomor).closest("tr")!;
const mati = (d: HTMLElement, nama: string) => (within(d).getByRole("button", { name: nama }) as HTMLButtonElement).disabled;
const pengembalian = async (a: AdapterPalsu, id: string) => (await a.notaById(CV, id))!.pembayaran.filter((p) => p.jenis === "pengembalian").map((p) => [p.metode, p.jumlah]);

describe("Batalkan from Riwayat", () => {
  it("a cash nota refunded by transfer: the method and reference go with the request, the refund is a transfer row", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const n = await jual(a);
    await batalkan(u, n.nomor, "transfer", "TRF-BALIK-7");
    const kirim = a.log.filter((x) => x.aksi === "batalkan_nota");
    expect(kirim).toHaveLength(1);
    expect(kirim[0]!.muatan.pengembalian).toEqual({ metode: "transfer", referensi: "TRF-BALIK-7" });
    const sesudah = (await a.notaById(CV, n.id))!;
    expect(sesudah.pembayaran.find((p) => p.jenis === "pengembalian")).toMatchObject({ metode: "transfer", jumlah: n.total, referensi: "TRF-BALIK-7" });
  });

  it("an unpaid tempo nota: the refund the screen guessed is refused (kolom pengembalian) and resent without, same key", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const andi = (await a.daftarPelanggan(CV, "Andi", 10, 0))[0]!;
    const n = await jual(a, { pelanggan_id: andi.pelangganId, pembayaran: [{ metode: "tempo", jumlah: 0, uang_diterima: null, referensi: null }] });
    await batalkan(u, n.nomor, "tunai");
    const kirim = a.log.filter((x) => x.aksi === "batalkan_nota");
    expect(kirim).toHaveLength(2);
    expect(kirim[0]!.muatan.pengembalian).toEqual({ metode: "tunai", referensi: null });
    expect(kirim.at(-1)!.muatan.pengembalian).toBeNull();
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
    expect((await a.notaById(CV, n.id))!.pembayaran.some((p) => p.jenis === "pengembalian")).toBe(false);
  });

  it("a tempo nota paid later at another till: the refund (what the database counts as paid) goes by the chosen method", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const andi = (await a.daftarPelanggan(CV, "Andi", 10, 0))[0]!;
    const n = await jual(a, { pelanggan_id: andi.pelangganId, pembayaran: [{ metode: "tempo", jumlah: 0, uang_diterima: null, referensi: null }] });
    const b = await a.aksiSekali("terima_pembayaran_tempo", CV, kunciBaru(), { versi: 1, nota_id: n.id, metode: "tunai", jumlah: 10_000,
      uang_diterima: 10_000, referensi: null, minta_cetak: false, perangkat: "PC kasir" });
    expect(b.ok).toBe(true);
    await batalkan(u, n.nomor, "transfer", "TRF-BALIK-8");
    const kirim = a.log.filter((x) => x.aksi === "batalkan_nota");
    expect(kirim.at(-1)!.muatan.pengembalian).toEqual({ metode: "transfer", referensi: "TRF-BALIK-8" });
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
    expect((await a.notaById(CV, n.id))!.pembayaran.find((p) => p.jenis === "pengembalian")).toMatchObject({ metode: "transfer", jumlah: 10_000 });
  });
});

// [rev 3.56] the green message also says what must be handed back (the answer's `pengembalian`): a tempo nota paid in part later shows
// that sum nowhere else on the way.
describe("[rev 3.56] the money that goes back is told after Batalkan", () => {
  it("a tempo nota with Rp 30.000 paid later in cash: 'Kembalikan Rp 30.000 tunai dari laci', and the drawer goes down by exactly that", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const andi = (await a.daftarPelanggan(CV, "Andi", 10, 0))[0]!;
    const n = await jual(a, { pelanggan_id: andi.pelangganId, pembayaran: TEMPO });
    expect((await bayarNanti(a, n.id, 30_000)).ok).toBe(true);
    const laci = async () => (await a.sesiKasAktif(CV)).sesi!.uangSeharusnya;
    const sebelum = await laci();
    const detail = await batalkan(u, n.nomor, "tunai");
    expect(within(detail).getByText("Kembalikan Rp 30.000 tunai dari laci")).toBeTruthy();
    expect(sebelum - (await laci())).toBe(30_000);
  });

  it("by transfer it says 'lewat transfer'; with nothing paid it says nothing about money", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const andi = (await a.daftarPelanggan(CV, "Andi", 10, 0))[0]!;
    const n = await jual(a, { pelanggan_id: andi.pelangganId, pembayaran: TEMPO });
    const n2 = await jual(a, { pelanggan_id: andi.pelangganId, pembayaran: TEMPO });
    expect((await bayarNanti(a, n.id, 30_000)).ok).toBe(true);
    const detail = await batalkan(u, n.nomor, "transfer", "TRF-BALIK-9");
    expect(within(detail).getByText("Kembalikan Rp 30.000 lewat transfer")).toBeTruthy();
    await u.click(within(detail).getByRole("button", { name: "Tutup" }));
    const detail2 = await batalkan(u, n2.nomor, "tunai");
    expect(detail2.textContent).not.toContain("Kembalikan Rp");
  });
});

// [rev 3.56] (6.3 rule 2) no answer after every resend: the panel is locked with its request; "Periksa nota ini" asks the database, "Kirim
// ulang" sends the same request (same key, same approval).
describe("[rev 3.56] Batalkan whose outcome is unknown", () => {
  it("the cancel was recorded, the answer lost: the panel is locked; Periksa nota ini tells it and the money, and the list shows it", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const n = await jual(a);
    const s = putuskan(a, "jawaban_hilang");
    const detail = await kirimBatal(u, n.nomor, "tunai");
    const tombol = await within(detail).findByRole("button", { name: "Periksa nota ini" });
    expect(detail.textContent).toContain("Hasil pembatalan belum diketahui.");
    for (const t of ["Batalkan nota", "Koreksi nota", "Cetak ulang", "Surat jalan"]) expect(mati(detail, t), t).toBe(true);
    expect((within(detail).getByLabelText("Alasan batal") as HTMLInputElement).disabled).toBe(true);
    expect((within(detail).getByLabelText("Cara pengembalian") as HTMLSelectElement).disabled).toBe(true);
    const terkirim = s.kunci.length;
    s.keadaan = "tersambung";
    await u.click(tombol);
    expect(await within(detail).findByText(`Nota ${n.nomor} dibatalkan`)).toBeTruthy();
    expect(within(detail).getByText(`Kembalikan Rp ${n.total.toLocaleString("id-ID")} tunai dari laci`)).toBeTruthy();
    await waitFor(() => expect(barisDaftar(n.nomor).textContent).toContain("dibatalkan"));
    expect(within(detail).queryByRole("button", { name: "Periksa nota ini" })).toBeNull();
    expect(within(detail).queryByRole("button", { name: "Batalkan nota" })).toBeNull();
    expect(s.kunci).toHaveLength(terkirim);   // a check sends nothing
    expect(await pengembalian(a, n.id)).toEqual([["tunai", n.total]]);
  });

  it("the request never arrived: Periksa says so and stays locked; Kirim ulang sends the same key, approval and payload, once", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const n = await jual(a);
    const s = putuskan(a, "tidak_sampai");
    const detail = await kirimBatal(u, n.nomor, "transfer", "TRF-BALIK-1");
    await u.click(await within(detail).findByRole("button", { name: "Periksa nota ini" }));
    expect(await within(detail).findByText("Belum tercatat di server. Aman dikirim ulang (permintaan yang sama).")).toBeTruthy();
    expect(mati(detail, "Batalkan nota")).toBe(true);
    s.keadaan = "tersambung";
    await u.click(within(detail).getByRole("button", { name: "Kirim ulang" }));
    expect(await within(detail).findByText(`Nota ${n.nomor} dibatalkan`)).toBeTruthy();
    expect(within(detail).getByText(`Kembalikan Rp ${n.total.toLocaleString("id-ID")} lewat transfer`)).toBeTruthy();
    expect(new Set(s.kunci).size).toBe(1);
    expect(new Set(s.muatan.map((m) => m.persetujuan_id)).size).toBe(1);
    expect(new Set(s.muatan.map((m) => JSON.stringify(m))).size).toBe(1);
    expect(a.log.filter((x) => x.aksi === "batalkan_nota")).toHaveLength(1);
    expect(await pengembalian(a, n.id)).toEqual([["transfer", n.total]]);
  });

  it("closed and opened again it is still locked, not offered as an ordinary nota; Kirim ulang replays the stored answer, no second refund", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const n = await jual(a);
    const s = putuskan(a, "jawaban_hilang");
    const detail = await kirimBatal(u, n.nomor, "tunai");
    await within(detail).findByRole("button", { name: "Periksa nota ini" });
    await u.click(within(detail).getByRole("button", { name: "Tutup" }));
    s.keadaan = "tersambung";
    await u.click(barisDaftar(n.nomor));
    const lagi = await screen.findByRole("dialog", { name: "Detail nota" });
    await within(lagi).findByRole("button", { name: "Periksa nota ini" });
    await waitFor(() => expect(mati(lagi, "Batalkan nota")).toBe(true));
    await u.click(within(lagi).getByRole("button", { name: "Kirim ulang" }));
    expect(await within(lagi).findByText(`Nota ${n.nomor} dibatalkan`)).toBeTruthy();
    expect(within(lagi).getByText(`Kembalikan Rp ${n.total.toLocaleString("id-ID")} tunai dari laci`)).toBeTruthy();
    expect(new Set(s.kunci).size).toBe(1);
    expect(await pengembalian(a, n.id)).toEqual([["tunai", n.total]]);
  });

  it("paid at another till while the outcome was unknown: Kirim ulang follows the database's answer (PENGEMBALIAN_WAJIB) on the same key; the approval was for no money back, so it is refused, nothing is cancelled and the panel is free again", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const andi = (await a.daftarPelanggan(CV, "Andi", 10, 0))[0]!;
    const n = await jual(a, { pelanggan_id: andi.pelangganId, pembayaran: TEMPO });
    // the first send (with a refund) is refused, the resend without one is the request that never arrives
    const asli = a.aksiSekali.bind(a);
    const kirim: [string, M][] = [];
    let putus = true;
    a.aksiSekali = async (...x) => {
      if (x[0] !== "batalkan_nota") return asli(...x);
      kirim.push([x[2], x[3]]);
      if (putus && x[3].pengembalian === null) throw new GalatTransport("Failed to fetch");
      return asli(...x);
    };
    const detail = await kirimBatal(u, n.nomor, "tunai");
    await within(detail).findByRole("button", { name: "Periksa nota ini" });
    expect((await bayarNanti(a, n.id, 30_000)).ok).toBe(true);   // paid at the other till meanwhile
    putus = false;
    await u.click(within(detail).getByRole("button", { name: "Kirim ulang" }));
    expect((await within(detail).findByRole("alert")).textContent).toContain("PERSETUJUAN_TIDAK_COCOK");
    expect(kirim.slice(-2).map(([, m]) => m.pengembalian)).toEqual([null, { metode: "tunai", referensi: null }]);
    expect(new Set(kirim.map(([k]) => k)).size).toBe(1);
    expect(new Set(kirim.map(([, m]) => m.persetujuan_id)).size).toBe(1);
    expect((await a.riwayatNota(CV, n.id))!.status).toBe("aktif");
    expect(within(detail).queryByRole("button", { name: "Periksa nota ini" })).toBeNull();
    expect(mati(detail, "Batalkan nota")).toBe(false);
  });

  it("the ok lands after the page was left: opening the nota again tells it and the money, once", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const n = await jual(a);
    let lepas!: () => void;
    const tahanan = new Promise<void>((r) => { lepas = r; });
    const asli = a.aksiSekali.bind(a);
    a.aksiSekali = async (...x) => { if (x[0] === "batalkan_nota") await tahanan; return asli(...x); };
    const detail = await kirimBatal(u, n.nomor, "tunai");
    await waitFor(() => expect(mati(detail, "Tutup")).toBe(true));
    await u.click(screen.getByRole("link", { name: "Ditahan" }));
    await screen.findByText("Tidak ada nota ditahan");
    lepas();
    await waitFor(async () => expect((await a.riwayatNota(CV, n.id))!.status).toBe("dibatalkan"));
    await u.click(screen.getByRole("link", { name: "Riwayat" }));
    await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(n.nomor));
    const lagi = await screen.findByRole("dialog", { name: "Detail nota" });
    expect(await within(lagi).findByText(`Kembalikan Rp ${n.total.toLocaleString("id-ID")} tunai dari laci`)).toBeTruthy();
    await u.click(within(lagi).getByRole("button", { name: "Tutup" }));
    await u.click(barisDaftar(n.nomor));
    const lagi2 = await screen.findByRole("dialog", { name: "Detail nota" });
    await within(lagi2).findByText("Nota ini sudah dibatalkan.");
    expect(lagi2.textContent).not.toContain("Kembalikan Rp");
  });

  it("while the cancel is on its way the panel cannot be closed or used, and the store cannot be switched", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const n = await jual(a);
    let lepas!: () => void;
    const tahanan = new Promise<void>((r) => { lepas = r; });
    const asli = a.aksiSekali.bind(a);
    a.aksiSekali = async (...x) => { if (x[0] === "batalkan_nota") await tahanan; return asli(...x); };
    const detail = await kirimBatal(u, n.nomor, "tunai");
    await waitFor(() => expect(mati(detail, "Tutup")).toBe(true));
    for (const t of ["Batalkan nota", "Koreksi nota", "Cetak ulang", "Surat jalan"]) expect(mati(detail, t), t).toBe(true);
    expect((screen.getByRole("combobox", { name: "Toko" }) as HTMLSelectElement).disabled).toBe(true);
    lepas();
    expect(await within(detail).findByText(`Nota ${n.nomor} dibatalkan`)).toBeTruthy();
    expect(mati(detail, "Tutup")).toBe(false);
  });
});

// [rev 3.56] The fake backend, as the database (_kembalikan_uang -> _sesi_hari_ini): cash never goes back out of the drawer of an earlier day.
describe("Batalkan while the open drawer is still yesterday's (the fake backend)", () => {
  async function besoknya() {
    let kini = SEKARANG;
    const a = new AdapterPalsu({ sekarang: () => kini });
    await a.masuk("kasir@contoh.test", "sandi123");
    const buka = async () => ((await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 })).data as { sesi_kas: { id: string } }).sesi_kas.id;
    const sesi = await buka();
    const n = await jual(a);
    const andi = (await a.daftarPelanggan(CV, "Andi", 10, 0))[0]!;
    const tempo = await jual(a, { pelanggan_id: andi.pelangganId, pembayaran: structuredClone(TEMPO) });
    kini = new Date(SEKARANG.getTime() + 86_400_000);
    const izin = async (nota_id: string) => {
      const j = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "batalkan", nota_id, alasan: "Uji", rincian: {} });
      const id = (j.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
      await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-pemilik-1", pin: "222222" });
      return id;
    };
    const batal = (nota_id: string, persetujuan_id: string, metode: "tunai" | "transfer" | null) => a.aksiSekali("batalkan_nota", CV, kunciBaru(),
      { versi: 1, nota_id, alasan: "Batal beli", persetujuan_id, pengembalian: metode && { metode, referensi: null } });
    const isiLaci = async () => (await a.sesiKasAktif(CV)).sesi!.uangSeharusnya;
    return { a, n, tempo, sesi, buka, izin, batal, isiLaci };
  }

  it("cash back is refused with SESI_KAS_HARI_LALU and leaves nothing behind; after today's drawer is opened the same approval works", async () => {
    const { a, n, sesi, buka, izin, batal, isiLaci } = await besoknya();
    const p = await izin(n.id);
    expect(await batal(n.id, p, "tunai")).toMatchObject({ ok: false, kode: "SESI_KAS_HARI_LALU", rincian: { tanggal: "2026-12-07", sesi_kas_id: sesi } });
    expect((await a.riwayatNota(CV, n.id))!.status).toBe("aktif");
    expect(await isiLaci()).toBe(500_000 + n.total);
    await buka();
    expect((await batal(n.id, p, "tunai")).kode).toBe("OK");
    expect(await isiLaci()).toBe(500_000 - n.total);
  });

  it("a refund by transfer and an unpaid tempo nota are cancelled as before; yesterday's drawer keeps its amount", async () => {
    const { a, n, tempo, izin, batal, isiLaci } = await besoknya();
    expect((await batal(n.id, await izin(n.id), "transfer")).kode).toBe("OK");
    expect((await batal(tempo.id, await izin(tempo.id), null)).kode).toBe("OK");
    for (const id of [n.id, tempo.id]) expect((await a.riwayatNota(CV, id))!.status).toBe("dibatalkan");
    expect(await isiLaci()).toBe(500_000 + n.total);
  });
});
