// [rev 3.7] Koreksi from Riwayat through the screens (0.1 cashier core; 4.5 koreksi_nota, "Koreksi money"):
// the replacement is built on Kasir from the old nota, asks its approval, is saved as <old>-K and printed
// as NOTA PENGGANTI; the database settles the difference (more to pay, money back by cash or transfer) and
// the screen follows its KOREKSI_SELISIH_TIDAK_VALID answer. Every name and number is invented.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { keranjangDariNota } from "../src/data/keranjang.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { rupiah } from "../src/data/waktu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, muatanTunai, satuanDari } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;

function pasang(a: AdapterPalsu, awal = "/riwayat") {
  return render(
    <MemoryRouter initialEntries={[awal]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}

/** How far the database's clock has moved on (a price change reaches the till only when it is newer than the till's copy). */
let geser = 0;
afterEach(() => { geser = 0; });

async function masukDanBuka(email = "kasir@contoh.test") {
  const a = new AdapterPalsu({ sekarang: () => new Date(SEKARANG.getTime() + geser) });
  await a.masuk(email, "sandi123");
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}

/** A sale of LEM-0001 saved through the fake (the total from its HARGA_BERUBAH answer). */
async function jual(a: AdapterPalsu, qty: string, ekstra: M = {}) {
  const s = await satuanDari(a, CV, "LEM-0001");
  const kunci = kunciBaru();
  const muat = (total: number) => {
    const m = muatanTunai(s, qty, total, ekstra);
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

/** Riwayat -> the nota -> Koreksi nota -> the Kasir screen in Koreksi mode. */
async function bukaKoreksi(u: U, nomor: string) {
  await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(nomor));
  const detail = await screen.findByRole("dialog", { name: "Detail nota" });
  await u.click(await within(detail).findByRole("button", { name: "Koreksi nota" }));
  const mode = await screen.findByRole("region", { name: "Koreksi nota" });
  expect(mode.textContent).toContain(`Koreksi nota ${nomor}`);
  await waitFor(() => expect(screen.getAllByTestId("baris-keranjang").length).toBe(1));
  return mode;
}

async function ubahQty(u: U, qty: string) {
  const q = screen.getByLabelText("Qty baris 1");
  await u.clear(q);
  await u.type(q, `${qty}{Enter}`);
}

/** Simpan koreksi -> the approval dialog (the reason carried over) -> an approver's PIN. */
async function setujuiKoreksi(u: U, uid: string, pin: string) {
  await u.click(screen.getByRole("button", { name: /Proses koreksi/ }));
  const d = await screen.findByRole("dialog", { name: "Persetujuan" });
  expect(within(d).getByText(/Perlu persetujuan: Koreksi nota/)).toBeTruthy();
  expect((within(d).getByLabelText("Alasan") as HTMLInputElement).value).toBe("salah qty");
  await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
  const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
  await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
  await u.selectOptions(pilih, uid);
  await u.type(within(d).getByLabelText("PIN penyetuju"), pin);
  await u.click(within(d).getByRole("button", { name: "Setujui" }));
}

describe("Koreksi from Riwayat", () => {
  it("more to pay: the cashier adds a unit, the senior approves at the counter, NOTA PENGGANTI <old>-K is printed", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    const lama = await jual(a, "1");
    pasang(a);
    await bukaKoreksi(u, lama.nomor);
    await ubahQty(u, "2");
    await waitFor(() => expect(screen.getByTestId("selisih-koreksi").textContent).toMatch(/Kurang bayar/));
    expect(screen.getByTestId("selisih-koreksi").textContent).toContain(lama.total.toLocaleString("id-ID"));
    await u.type(screen.getByLabelText("Alasan koreksi"), "salah qty");
    await setujuiKoreksi(u, "uid-senior-1", "111111");
    await screen.findByTestId("kertas-nota");
    expect(screen.getByTestId("judul-nota").textContent).toBe("NOTA PENGGANTI");
    expect(screen.getByTestId("nomor-nota").textContent).toBe(`${lama.nomor}-K`);
    expect(screen.getByTestId("kertas-nota").textContent).toContain("Pindahan (dari nota lama)");
    const kirim = a.log.filter((x) => x.aksi === "koreksi_nota");
    expect(kirim).toHaveLength(1);
    expect(kirim[0]!.muatan).toMatchObject({ nota_id: lama.id, alasan: "salah qty", selisih: { metode: "tunai" } });
    expect((kirim[0]!.muatan.pengganti as M).pembayaran).toBeUndefined();
    // the replacement's save key is the koreksi_nota key; the old nota is ended 'diganti'
    const r = await a.riwayatHariIni(CV, 50, 0);
    expect(r.find((x) => x.notaId === lama.id)).toMatchObject({ status: "diganti" });
    expect(r.find((x) => x.nomor === `${lama.nomor}-K`)).toMatchObject({ status: "aktif", total: lama.total * 2, kunciPerangkat: kirim[0]!.kunci });
  });

  it("more to pay in cash with change: the print bar shows the change after the Koreksi (it goes back to Riwayat, but was just paid)", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    const lama = await jual(a, "1");
    pasang(a);
    await bukaKoreksi(u, lama.nomor);
    await ubahQty(u, "2");
    await waitFor(() => expect(screen.getByTestId("selisih-koreksi").textContent).toMatch(/Kurang bayar/));
    await u.type(screen.getByLabelText("Uang diterima"), String(lama.total + 7000));
    await u.type(screen.getByLabelText("Alasan koreksi"), "salah qty");
    await setujuiKoreksi(u, "uid-senior-1", "111111");
    await screen.findByTestId("kertas-nota");
    expect(screen.getByTestId("kertas-nota").textContent).toContain("Kembali");
    expect(screen.getByTestId("kembali-cetak").textContent).toBe("Kembali Rp 7.000");
  });

  it("money back by transfer: a unit less, the refund method chosen on the screen, the owner approves", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    const lama = await jual(a, "2");
    pasang(a);
    await bukaKoreksi(u, lama.nomor);
    await ubahQty(u, "1");
    await waitFor(() => expect(screen.getByTestId("selisih-koreksi").textContent).toMatch(/Uang kembali/));
    // tempo is not offered for money going back
    expect(screen.queryByRole("button", { name: "Tempo" })).toBeNull();
    await u.click(screen.getByRole("button", { name: "Transfer" }));
    await u.type(screen.getByLabelText("Referensi transfer"), "TRF-KEMBALI-1");
    await u.type(screen.getByLabelText("Alasan koreksi"), "salah qty");
    await setujuiKoreksi(u, "uid-pemilik-1", "222222");
    await screen.findByTestId("kertas-nota");
    expect(screen.getByTestId("judul-nota").textContent).toBe("NOTA PENGGANTI");
    const m = a.log.filter((x) => x.aksi === "koreksi_nota").at(-1)!.muatan;
    expect(m.selisih).toEqual({ metode: "transfer", uang_diterima: null, referensi: "TRF-KEMBALI-1" });
    const n = (await a.notaById(CV, lama.id))!;
    expect(n.pembayaran.find((p) => p.jenis === "pengembalian")).toMatchObject({ metode: "transfer", jumlah: lama.total / 2 });
  });

  it("the database's figure wins: a payment taken after the screen opened is answered KOREKSI_SELISIH_TIDAK_VALID, the screen shows the new difference and saves on the same approval", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    const andi = (await a.daftarPelanggan(CV, "Andi", 10, 0))[0]!;
    const lama = await jual(a, "1", { pelanggan_id: andi.pelangganId, pembayaran: [{ metode: "tempo", jumlah: 0, uang_diterima: null, referensi: null }] });
    pasang(a);
    await bukaKoreksi(u, lama.nomor);
    await waitFor(() => expect(screen.getByTestId("pelanggan").textContent).toBe(andi.nama));
    // the same cart (a price-only check): nothing paid, so the whole total is still to pay; settle it in cash
    await waitFor(() => expect(screen.getByTestId("selisih-koreksi").textContent).toMatch(/Kurang bayar/));
    await u.type(screen.getByLabelText("Alasan koreksi"), "salah qty");
    // meanwhile the customer pays the whole bill by transfer at another till
    await act(async () => {
      const b = await a.aksiSekali("terima_pembayaran_tempo", CV, kunciBaru(), { versi: 1, nota_id: lama.id, metode: "transfer", jumlah: lama.total,
        uang_diterima: null, referensi: "TRF-UJI-3", minta_cetak: false, perangkat: "PC kasir" });
      expect(b.ok).toBe(true);
    });
    await setujuiKoreksi(u, "uid-senior-1", "111111");
    expect((await screen.findByRole("alert")).textContent).toContain("KOREKSI_SELISIH_TIDAK_VALID");
    await waitFor(() => expect(screen.getByTestId("selisih-koreksi").textContent).toBe("Tidak ada selisih"));
    // Simpan again: the same replacement keeps its approval, no second request
    await u.click(screen.getByRole("button", { name: /Proses koreksi/ }));
    await screen.findByTestId("kertas-nota");
    expect(screen.getByTestId("judul-nota").textContent).toBe("NOTA PENGGANTI");
    expect(a.log.filter((x) => x.aksi === "minta_persetujuan")).toHaveLength(1);
    const kirim = a.log.filter((x) => x.aksi === "koreksi_nota");
    expect(kirim.map((x) => x.kunci)).toEqual([kirim[0]!.kunci, kirim[0]!.kunci]);
    expect(kirim.at(-1)!.muatan.selisih).toBeNull();
  });

  // [rev 3.7] (decision 189) A payment taken between the approval and koreksi_nota: the approval was decided
  // for no money back, so the refund it now gives needs a new approval, which the screen asks for.
  async function bayarSetelahPutusan(a: AdapterPalsu, notaId: string, jumlah: number) {
    const asli = a.putuskanPersetujuan.bind(a);
    let sekali = false;
    a.putuskanPersetujuan = async (x) => {
      const j = await asli(x);
      if (!sekali && j.ok) {
        sekali = true;
        const b = await a.aksiSekali("terima_pembayaran_tempo", CV, kunciBaru(), { versi: 1, nota_id: notaId, metode: "transfer", jumlah,
          uang_diterima: null, referensi: "TRF-UJI-4", minta_cetak: false, perangkat: "PC kasir" });
        expect(b.ok).toBe(true);
      }
      return j;
    };
  }
  async function koreksiTempoDuaJadiSatu(u: U, a: AdapterPalsu) {
    const andi = (await a.daftarPelanggan(CV, "Andi", 10, 0))[0]!;
    const lama = await jual(a, "2", { pelanggan_id: andi.pelangganId, pembayaran: [{ metode: "tempo", jumlah: 0, uang_diterima: null, referensi: null }] });
    pasang(a);
    await bukaKoreksi(u, lama.nomor);
    await waitFor(() => expect(screen.getByTestId("pelanggan").textContent).toBe(andi.nama));
    await ubahQty(u, "1");
    await waitFor(() => expect(screen.getByTestId("selisih-koreksi").textContent).toMatch(/Kurang bayar/));
    await u.type(screen.getByLabelText("Alasan koreksi"), "salah qty");
    await bayarSetelahPutusan(a, lama.id, lama.total);
    return lama;
  }
  const mintaDua = async (a: AdapterPalsu) => {
    await screen.findByTestId("kertas-nota");
    expect(a.log.filter((x) => x.aksi === "minta_persetujuan")).toHaveLength(2);
    const kirim = a.log.filter((x) => x.aksi === "koreksi_nota");
    expect(kirim).toHaveLength(2);
    expect(kirim[1]!.muatan.persetujuan_id).not.toBe(kirim[0]!.muatan.persetujuan_id);
    expect(kirim[1]!.muatan.selisih).toMatchObject({ metode: "tunai" });
  };

  it("[rev 3.7] 'Kurang bayar' on tempo, then paid in full before the save: KOREKSI_SELISIH_TIDAK_VALID turns it into money back and drops the approval", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    await koreksiTempoDuaJadiSatu(u, a);
    await u.click(screen.getByRole("button", { name: "Tempo" }));
    await setujuiKoreksi(u, "uid-senior-1", "111111");
    expect((await screen.findByRole("alert")).textContent).toContain("KOREKSI_SELISIH_TIDAK_VALID");
    await waitFor(() => expect(screen.getByTestId("selisih-koreksi").textContent).toMatch(/Uang kembali/));
    // [rev 3.56] Tempo cannot give money back: it is not turned into Tunai unseen, the cashier chooses
    await u.click(screen.getByRole("button", { name: "Tunai" }));
    // Simpan asks a new approval (a dialog), it is not sent on the old one
    await setujuiKoreksi(u, "uid-senior-1", "111111");
    await mintaDua(a);
  });

  it("[rev 3.7] 'Kurang bayar' in cash, then paid in full before the save: the refund on the old approval is refused, the screen shows the money back and asks again", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    await koreksiTempoDuaJadiSatu(u, a);
    await u.click(screen.getByRole("button", { name: "Tunai" }));   // [rev 3.56] the Koreksi of an unpaid tempo nota opens on Tempo
    await setujuiKoreksi(u, "uid-senior-1", "111111");
    expect((await screen.findByRole("alert")).textContent).toContain("PERSETUJUAN_TIDAK_COCOK");
    await waitFor(() => expect(screen.getByTestId("selisih-koreksi").textContent).toMatch(/Uang kembali/));
    await setujuiKoreksi(u, "uid-senior-1", "111111");
    await mintaDua(a);
    expect(a.log.filter((x) => x.aksi === "koreksi_nota")[1]!.muatan.selisih).toEqual({ metode: "tunai", uang_diterima: null, referensi: null });
  });

  it("an ended nota offers no Koreksi or Batalkan", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka("pemilik@contoh.test");
    const lama = await jual(a, "1");
    const m = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "batalkan", nota_id: lama.id, alasan: "uji", rincian: { total: lama.total } });
    const pid = (m.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
    await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-pemilik-1", pin: "222222" });
    const b = await a.aksiSekali("batalkan_nota", CV, kunciBaru(), { versi: 1, nota_id: lama.id, alasan: "uji", persetujuan_id: pid, pengembalian: { metode: "tunai", referensi: null } });
    expect(b.ok, b.kode).toBe(true);
    pasang(a);
    await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(lama.nomor));
    const detail = await screen.findByRole("dialog", { name: "Detail nota" });
    expect(await within(detail).findByText("Nota ini sudah dibatalkan.")).toBeTruthy();
    expect(within(detail).queryByRole("button", { name: "Koreksi nota" })).toBeNull();
    expect(within(detail).queryByRole("button", { name: "Batalkan nota" })).toBeNull();
  });
});

// [rev 3.56] An approval of a Koreksi is bound to the replacement's customer, so the approver at the till reads him, in the words of the approval page.
describe("[rev 3.56] the approval dialog of a Koreksi says whom the replacement nota is for", () => {
  const ANDI = "Pak Andi Tukang";
  const INTERIOR = "CV Contoh Interior";
  it.each([
    ["a walk-in stays a walk-in", null, null, "Umum"],
    ["the same customer", ANDI, ANDI, ANDI],
    ["a customer's nota moved to walk-in", ANDI, null, `Umum (nota lama: ${ANDI})`],
    ["a walk-in nota moved to a customer", null, ANDI, `${ANDI} (nota lama: Umum)`],
    ["a customer's nota moved to another customer", ANDI, INTERIOR, `${INTERIOR} (nota lama: ${ANDI})`],
  ])("%s", async (_, dari, ke, teks) => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    const id = async (nama: string) => (await a.daftarPelanggan(CV, nama, 10, 0))[0]!.pelangganId;
    const lama = await jual(a, "1", dari ? { pelanggan_id: await id(dari) } : {});
    pasang(a);
    await bukaKoreksi(u, lama.nomor);
    const pelanggan = () => screen.getByTestId("pelanggan").textContent;
    await waitFor(() => expect(pelanggan()).toBe(dari ?? "Umum"));
    if (ke !== dari && ke === null) await u.click(screen.getByRole("button", { name: "Umum" }));
    else if (ke !== dari) {
      await u.click(screen.getAllByRole("button", { name: "Ganti" })[0]!);
      await u.type(await screen.findByLabelText("Cari pelanggan"), ke!);
      await u.click(await screen.findByRole("button", { name: new RegExp(`^${ke}`) }));
    }
    await waitFor(() => expect(pelanggan()).toBe(ke ?? "Umum"));
    if (ke === dari) await ubahQty(u, "2");
    await u.type(screen.getByLabelText("Alasan koreksi"), "salah pelanggan");
    // money back to a customer whose tier is cheaper: the cashier says how
    const tunai = screen.queryByRole("button", { name: /Tunai$/ });
    if (tunai) await u.click(tunai);
    await u.click(screen.getByRole("button", { name: /Proses koreksi/ }));
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    const ket = d.textContent!;
    expect(ket).toContain(`Koreksi ${lama.nomor}: Rp ${lama.total.toLocaleString("id-ID")} menjadi Rp `);
    expect(ket).toContain(`Pelanggan nota pengganti: ${teks}`);
    if (ke === dari) expect(ket).not.toContain("nota lama:");
  }, 30_000);
});

// [rev 3.56] The Koreksi of a nota that is still owed opens on Tempo: what the cashier does not touch leaves the debt a debt, and no cash is
// booked that nobody paid. Money back, or a method the old nota does not tell, is chosen by the cashier; nothing is switched unseen.
describe("[rev 3.56] the payment method a Koreksi opens with", () => {
  const TEMPO = [{ metode: "tempo", jumlah: 0, uang_diterima: null, referensi: null }];
  const ditekan = () => screen.queryAllByRole("button", { pressed: true }).map((x) => x.textContent!.replace("\u2713", ""));
  const buku = async (a: AdapterPalsu, pid: string) => ({
    utang: (await a.tagihanPelanggan(CV, pid)).reduce((s, t) => s + t.sisa, 0), laci: (await a.sesiKasAktif(CV)).sesi!.uangSeharusnya,
  });
  async function tempoAndi(qty: string) {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    const andi = (await a.daftarPelanggan(CV, "Andi", 10, 0))[0]!;
    const lama = await jual(a, qty, { pelanggan_id: andi.pelangganId, pembayaran: structuredClone(TEMPO) });
    return { u, a, andi, lama };
  }
  async function bukaAndi(u: U, nomor: string, nama: string) {
    await bukaKoreksi(u, nomor);
    await waitFor(() => expect(screen.getByTestId("pelanggan").textContent).toBe(nama));
    await u.type(screen.getByLabelText("Alasan koreksi"), "salah qty");
  }

  it("unpaid tempo nota of Rp 500.000 opened and saved without a change: the debt stays Rp 500.000 and no cash is booked", async () => {
    const { u, a, andi, lama } = await tempoAndi("10");
    expect(lama.total).toBe(500_000);
    expect(await buku(a, andi.pelangganId)).toEqual({ utang: 500_000, laci: 500_000 });
    pasang(a);
    await bukaAndi(u, lama.nomor, andi.nama);
    await waitFor(() => expect(ditekan()).toEqual(["Tempo"]));
    await setujuiKoreksi(u, "uid-senior-1", "111111");
    await screen.findByTestId("kertas-nota");
    expect(a.log.filter((x) => x.aksi === "koreksi_nota")[0]!.muatan.selisih).toEqual({ metode: "tempo", uang_diterima: null, referensi: null });
    expect(await buku(a, andi.pelangganId)).toEqual({ utang: 500_000, laci: 500_000 });
  }, 30_000);

  it("unpaid tempo nota, only the quantity corrected (down and up): the debt follows the new total; the approval names the method", async () => {
    for (const [dari, ke, total] of [["2", "1", 50_000], ["1", "2", 100_000]] as const) {
      const { u, a, andi, lama } = await tempoAndi(dari);
      const { unmount } = pasang(a);
      await bukaAndi(u, lama.nomor, andi.nama);
      await ubahQty(u, ke);
      await waitFor(() => expect(screen.getByTestId("selisih-koreksi").textContent).toBe(`Kurang bayar Rp ${total.toLocaleString("id-ID")}`));
      await u.click(screen.getByRole("button", { name: /Proses koreksi/ }));
      const d = await screen.findByRole("dialog", { name: "Persetujuan" });
      expect(d.textContent).toContain(`menjadi Rp ${total.toLocaleString("id-ID")}. Cara bayar: Tempo Rp ${total.toLocaleString("id-ID")}`);
      await u.click(within(d).getByRole("button", { name: "Batal" }));
      await setujuiKoreksi(u, "uid-senior-1", "111111");
      await screen.findByTestId("kertas-nota");
      expect(await buku(a, andi.pelangganId)).toEqual({ utang: total, laci: 500_000 });
      unmount();
    }
  }, 60_000);

  it("the customer lost his tempo terms: Tempo stays pressed, the reason is shown, and the cashier chooses", async () => {
    const { u, a, andi, lama } = await tempoAndi("1");
    (a as unknown as { pelanggan: { kode: string; syarat: Record<string, { tempoBoleh: boolean }> }[] }).pelanggan.find((p) => p.kode === andi.kode)!.syarat[CV]!.tempoBoleh = false;
    pasang(a);
    await bukaAndi(u, lama.nomor, andi.nama);
    await waitFor(() => expect(ditekan()).toEqual(["Tempo"]));
    expect(screen.getByText("Pelanggan ini tidak boleh tempo di toko ini")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Proses koreksi/ }).matches(":disabled")).toBe(true);
    await u.click(screen.getByRole("button", { name: "Tunai" }));
    await u.click(screen.getByRole("button", { name: /Proses koreksi/ }));
    expect((await screen.findByRole("dialog", { name: "Persetujuan" })).textContent).toContain("Cara bayar: Tunai Rp 50.000");
  }, 30_000);

  it("a partly paid tempo nota lowered below what was paid: no method is pressed for the money back and the cashier has to choose", async () => {
    const { u, a, andi, lama } = await tempoAndi("4");
    const b = await a.aksiSekali("terima_pembayaran_tempo", CV, kunciBaru(), { versi: 1, nota_id: lama.id, metode: "transfer", jumlah: 150_000,
      uang_diterima: null, referensi: "TRF-UJI-9", minta_cetak: false, perangkat: "PC kasir" });
    expect(b.ok).toBe(true);
    pasang(a);
    await bukaAndi(u, lama.nomor, andi.nama);
    await waitFor(() => expect(ditekan()).toEqual(["Tempo"]));
    await ubahQty(u, "1");
    await waitFor(() => expect(screen.getByTestId("selisih-koreksi").textContent).toBe("Uang kembali Rp 100.000"));
    expect(ditekan()).toEqual([]);
    await u.click(screen.getByRole("button", { name: /Proses koreksi/ }));
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    expect(screen.getAllByText("Pilih cara mengembalikan uang: Tunai atau Transfer").length).toBeGreaterThan(0);
    await u.click(screen.getByRole("button", { name: "Tunai" }));
    await u.click(screen.getByRole("button", { name: /Proses koreksi/ }));
    expect((await screen.findByRole("dialog", { name: "Persetujuan" })).textContent).toContain("Uang kembali: Tunai Rp 100.000");
  }, 30_000);

  it("a transfer nota opens on Transfer (the reference is asked), a cash nota on Tunai", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    const lama = await jual(a, "1", { pembayaran: [{ metode: "transfer", jumlah: 0, uang_diterima: null, referensi: "TRF-UJI-1" }] });
    pasang(a);
    await bukaKoreksi(u, lama.nomor);
    await ubahQty(u, "2");
    await waitFor(() => expect(ditekan()).toEqual(["Transfer"]));
    await u.type(screen.getByLabelText("Alasan koreksi"), "salah qty");
    await u.click(screen.getByRole("button", { name: /Proses koreksi/ }));
    await screen.findByText("Isi referensi transfer");
  });

  it("a nota paid with two methods, or only with money carried from an older one: no method is preset, the cashier chooses", async () => {
    const a = await masukDanBuka();
    const lama = (await a.notaById(CV, (await jual(a, "1")).id))!;
    const baris = (jenis: "pada_nota" | "pindahan", metode: "tunai" | "transfer" | "tempo" | "pindahan") => ({ ...lama.pembayaran[0]!, jenis, metode });
    const cara = (p: ReturnType<typeof baris>[], sisa = 0) => keranjangDariNota({ ...lama, pembayaran: p }, kunciBaru(), sisa).metode;
    expect(cara([baris("pada_nota", "tunai"), baris("pada_nota", "transfer")])).toBe("campur");
    expect(cara([baris("pindahan", "pindahan")])).toBe("campur");
    expect(cara([baris("pindahan", "pindahan"), baris("pada_nota", "transfer")])).toBe("transfer");
    expect(cara([baris("pindahan", "pindahan"), baris("pada_nota", "tempo")], 10_000)).toBe("tempo");
    expect(cara([baris("pada_nota", "tunai")])).toBe("tunai");
  });

  it("another method after the approval is another decision: a new approval is asked", async () => {
    const { u, a, andi, lama } = await tempoAndi("1");
    const asli = a.aksiSekali.bind(a);
    let sekali = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "koreksi_nota" && sekali) {
        sekali = false;
        return { ok: false, kode: "SIBUK", pesan: "Sistem sibuk, coba lagi", aksi: ak, kunci, ulangan: false, ref_galat: null, data: null, rincian: null, peringatan: [] };
      }
      return asli(ak, toko, kunci, muatan);
    });
    pasang(a);
    await bukaAndi(u, lama.nomor, andi.nama);
    await ubahQty(u, "2");
    await setujuiKoreksi(u, "uid-senior-1", "111111");
    expect((await screen.findByRole("alert")).textContent).toContain("SIBUK");
    await u.click(screen.getByRole("button", { name: "Tunai" }));
    await u.click(screen.getByRole("button", { name: /Proses koreksi/ }));
    expect((await screen.findByRole("dialog", { name: "Persetujuan" })).textContent).toContain("Cara bayar: Tunai Rp 100.000");
    vi.restoreAllMocks();
  }, 30_000);
});

describe("[rev 3.56] a cart approval inside a Koreksi that no longer fits", () => {
  /** Riwayat -> Koreksi of a nota of 2, with a discount of 20 % approved for it; then the quantity is raised to 3. */
  async function diskonBasi() {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    const lama = await jual(a, "2");
    pasang(a);
    await bukaKoreksi(u, lama.nomor);
    await u.type(screen.getByLabelText("Diskon nota"), String(lama.total / 5));
    await setujuiDiskon(u);
    await ubahQty(u, "3");
    await u.type(screen.getByLabelText("Alasan koreksi"), "salah qty");
    return { u, a, lama };
  }
  async function setujuiDiskon(u: U) {
    await u.click(await screen.findByRole("button", { name: "Diskon: perlu persetujuan" }));
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.type(within(d).getByLabelText("Alasan"), "langganan");
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(pilih, "uid-senior-1");
    await u.type(within(d).getByLabelText("PIN penyetuju"), "111111");
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    await screen.findByText("Diskon disetujui");
  }

  it("the refusal names the discount approval: it is dropped, said, and asked again; then the Koreksi is saved", async () => {
    const { u, a, lama } = await diskonBasi();
    await setujuiKoreksi(u, "uid-senior-1", "111111");
    expect((await screen.findByRole("alert")).textContent).toContain("PERSETUJUAN_TIDAK_COCOK");
    expect(await screen.findByText("Persetujuan diskon tidak berlaku lagi. Minta persetujuan lagi, lalu tekan Proses.")).toBeTruthy();
    expect(screen.queryByText("Diskon disetujui")).toBeNull();
    await setujuiDiskon(u);
    await setujuiKoreksi(u, "uid-senior-1", "111111");
    await screen.findByTestId("kertas-nota");
    expect(screen.getByTestId("nomor-nota").textContent).toBe(`${lama.nomor}-K`);
    expect(a.log.filter((x) => x.aksi === "koreksi_nota")).toHaveLength(2);
  }, 30_000);

  it.each(["its own id", "no id"])("a refusal about the koreksi approval itself (%s) leaves the discount approval alone", async (kasus) => {
    const { u, a } = await diskonBasi();
    await ubahQty(u, "2");   // the approved total again
    const asli = a.aksiSekali.bind(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== "koreksi_nota") return asli(ak, toko, kunci, muatan);
      return { ok: false, kode: "PERSETUJUAN_KEDALUWARSA", pesan: "Persetujuan sudah kedaluwarsa", aksi: ak, kunci, ulangan: false, ref_galat: null, data: null,
        rincian: kasus === "no id" ? {} : { persetujuan_id: muatan.persetujuan_id }, peringatan: [] };
    });
    await setujuiKoreksi(u, "uid-senior-1", "111111");
    expect((await screen.findByRole("alert")).textContent).toContain("PERSETUJUAN_KEDALUWARSA");
    expect(screen.getByText("Diskon disetujui")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Diskon: perlu persetujuan" })).toBeNull();
    // the koreksi approval itself is asked again
    await u.click(screen.getByRole("button", { name: /Proses koreksi/ }));
    expect(await screen.findByRole("dialog", { name: "Persetujuan" })).toBeTruthy();
    vi.restoreAllMocks();
  }, 30_000);

  it("the free discount was lowered after the Koreksi was opened: the refusal brings the discount button here too", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    const lama = await jual(a, "2");
    pasang(a);
    await bukaKoreksi(u, lama.nomor);
    const i = a.toko.findIndex((t) => t.id === CV);
    (a.toko as unknown[])[i] = { ...a.toko[i]!, batasDiskonBebasPersen: 1 };
    await u.type(screen.getByLabelText("Diskon nota"), String(lama.total / 20));
    await u.type(screen.getByLabelText("Alasan koreksi"), "salah qty");
    await setujuiKoreksi(u, "uid-senior-1", "111111");
    expect((await screen.findByRole("alert")).textContent).toContain("DISKON_PERLU_PERSETUJUAN");
    expect(await screen.findByRole("button", { name: "Diskon: perlu persetujuan" })).toBeTruthy();
  }, 30_000);
});

// A Koreksi whose answer is lost locks the entry (Periksa banner) until its outcome is settled. A definite refusal of the resend
// settles it (the cart is editable again), except KUNCI_SUDAH_DIPAKAI: an earlier send of the key did land, so Periksa stays.
// [rev 3.56] Re-check 5, k6D-1. The approval dialog can stay open for minutes (a phone approval), and the cart behind it follows the price
// list all the while (the 60-second read, a window focus). What is sent when the approval lands is the replacement that was approved (its
// `sidik`), so how its difference is paid has to be of the same press. Read from the cart as it was priced later, an empty "Uang diterima"
// became the later difference (a change nobody owed was saved and printed), a cart that showed no difference sent none, and the database's
// answer about the money was counted from a total that was never sent.
describe("[rev 3.56] the difference of a Koreksi is paid as it stood at the press that asked the approval", () => {
  const jamAsli = Date.now;
  let maju = 0;
  beforeEach(() => { maju = 0; });
  afterEach(() => { Date.now = jamAsli; });

  const selisihLayar = () => screen.getByTestId("selisih-koreksi").textContent ?? "";
  /** Proses koreksi, the approval asked, the senior chosen and the PIN typed: only Setujui is left to press. */
  async function sampaiPin(u: U) {
    await u.type(screen.getByLabelText("Alasan koreksi"), "salah qty");
    await u.click(screen.getByRole("button", { name: /Proses koreksi/ }));
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(pilih, "uid-senior-1");
    await u.type(within(d).getByLabelText("PIN penyetuju"), "111111");
    return d;
  }
  /** The owner changes the list price at the database (a minute later, so that the till's copy is older). */
  const ubahHarga = (a: AdapterPalsu, harga: number, tingkat: "standar" | "tukang" = "standar") => {
    geser += 60_000;
    a.ubahHarga("LEM-0001", harga, undefined, tingkat);
  };
  /** The cart reads the price list, also behind an open dialog: half a minute on, the window gets the focus. */
  async function bacaDaftar() {
    const sebelum = selisihLayar();
    maju += 30_000;
    Date.now = () => jamAsli() + maju;
    act(() => { window.dispatchEvent(new Event("focus")); });
    await waitFor(() => expect(selisihLayar()).not.toBe(sebelum), { timeout: 4000 });
  }
  const setujui = async (u: U, a: AdapterPalsu, d: HTMLElement) => {
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    await waitFor(() => expect(a.log.filter((x) => x.aksi === "koreksi_nota").length).toBe(1));
    return a.log.find((x) => x.aksi === "koreksi_nota")!.muatan as { selisih: M | null; pengganti: M };
  };
  /** The cash rows of the replacement as the books have them: [jumlah, uang diterima, kembalian]. */
  const tunaiPengganti = async (a: AdapterPalsu, nomorLama: string) =>
    (await a.notaByNomor(CV, `${nomorLama}-K`))!.pembayaran.filter((p) => p.metode === "tunai").map((p) => [p.jumlah, p.uang_diterima, p.kembalian]);

  /** A cash nota of 1 LEM-0001 (Rp 52.000) corrected to 2, Tunai: Kurang bayar Rp 52.000. */
  async function tunaiSatuJadiDua(u: U) {
    const a = await masukDanBuka();
    const lama = await jual(a, "1");
    expect(lama.total).toBe(52_000);
    pasang(a);
    await bukaKoreksi(u, lama.nomor);
    await ubahQty(u, "2");
    await waitFor(() => expect(selisihLayar()).toBe(`Kurang bayar ${rupiah(52_000)}`));
    return { a, lama };
  }

  it("'Uang diterima' left empty, the list price mistyped by 10.000 and put right while the approver decides: Rp 52.000 is booked as received, and no change is printed", async () => {
    const u = userEvent.setup();
    const { a, lama } = await tunaiSatuJadiDua(u);
    const d = await sampaiPin(u);
    expect(d.textContent).toContain(`Cara bayar: Tunai ${rupiah(52_000)}`);
    ubahHarga(a, 62_000);
    await bacaDaftar();
    expect(selisihLayar()).toBe(`Kurang bayar ${rupiah(72_000)}`);      // behind the dialog: 2 x 62.000 less the 52.000 paid
    ubahHarga(a, 52_000);                                                // put right; the cart has not read that yet
    const m = await setujui(u, a, d);
    expect(m.pengganti.total_tampil).toBe(104_000);
    expect(m.selisih).toEqual({ metode: "tunai", uang_diterima: 52_000, referensi: null });
    await screen.findByTestId("kertas-nota");
    expect(screen.getByTestId("kembali-cetak").textContent).toBe(`Kembali ${rupiah(0)}`);   // it said Kembali Rp 20.000
    expect(await tunaiPengganti(a, lama.nomor)).toEqual([[52_000, 52_000, 0]]);
  });

  it("the cart behind the dialog is priced so that it shows no difference at all: the approved replacement is still sent with its difference, and saved", async () => {
    const u = userEvent.setup();
    const { a, lama } = await tunaiSatuJadiDua(u);
    const d = await sampaiPin(u);
    ubahHarga(a, 26_000);                                                // 2 x 26.000 is what was paid
    await bacaDaftar();
    expect(selisihLayar()).toBe("Tidak ada selisih");
    ubahHarga(a, 52_000);
    const m = await setujui(u, a, d);
    expect(m.selisih).toEqual({ metode: "tunai", uang_diterima: 52_000, referensi: null });
    await screen.findByTestId("kertas-nota");
    expect(await tunaiPengganti(a, lama.nomor)).toEqual([[52_000, 52_000, 0]]);
  });

  it("control: money typed before the press is sent as typed, whatever the list did meanwhile: Rp 60.000 for Rp 52.000 prints Kembali Rp 8.000", async () => {
    const u = userEvent.setup();
    const { a, lama } = await tunaiSatuJadiDua(u);
    await u.type(screen.getByLabelText("Uang diterima"), "60000");
    const d = await sampaiPin(u);
    ubahHarga(a, 62_000);
    await bacaDaftar();
    ubahHarga(a, 52_000);
    const m = await setujui(u, a, d);
    expect(m.selisih).toEqual({ metode: "tunai", uang_diterima: 60_000, referensi: null });
    await screen.findByTestId("kertas-nota");
    expect(screen.getByTestId("kembali-cetak").textContent).toBe(`Kembali ${rupiah(8_000)}`);
    expect(await tunaiPengganti(a, lama.nomor)).toEqual([[52_000, 60_000, 8_000]]);
  });

  it("the database answers that money goes back instead: what was paid is counted from the replacement that was sent, not from the cart as it is priced now", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    const andi = (await a.daftarPelanggan(CV, "Andi", 10, 0))[0]!;          // a tukang: Rp 50.000 a kaleng
    const lama = await jual(a, "2", { pelanggan_id: andi.pelangganId, pembayaran: [{ metode: "tempo", jumlah: 0, uang_diterima: null, referensi: null }] });
    expect(lama.total).toBe(100_000);
    pasang(a);
    await bukaKoreksi(u, lama.nomor);
    await waitFor(() => expect(screen.getByTestId("pelanggan").textContent).toBe(andi.nama));
    await ubahQty(u, "1");
    await waitFor(() => expect(selisihLayar()).toBe(`Kurang bayar ${rupiah(50_000)}`));   // nothing paid yet; it stays on Tempo
    const d = await sampaiPin(u);
    ubahHarga(a, 51_000, "tukang");
    await bacaDaftar();
    expect(selisihLayar()).toBe(`Kurang bayar ${rupiah(51_000)}`);
    ubahHarga(a, 50_000, "tukang");
    // meanwhile the customer pays the whole old bill by transfer at another till
    const b = await a.aksiSekali("terima_pembayaran_tempo", CV, kunciBaru(), { versi: 1, nota_id: lama.id, metode: "transfer", jumlah: lama.total,
      uang_diterima: null, referensi: "TRF-UJI-5", minta_cetak: false, perangkat: "PC kasir" });
    expect(b.ok).toBe(true);
    const m = await setujui(u, a, d);
    expect(m.pengganti.total_tampil).toBe(50_000);
    expect((await screen.findByRole("alert")).textContent).toContain("KOREKSI_SELISIH_TIDAK_VALID");
    // Rp 100.000 was paid and the replacement is Rp 50.000: once the cart has read the list again, Rp 50.000 goes back (it said Rp 51.000)
    await waitFor(() => expect(selisihLayar()).toMatch(/Uang kembali/));
    await bacaDaftar();
    expect(selisihLayar()).toBe(`Uang kembali ${rupiah(50_000)}`);
  });
});

describe("Koreksi whose answer is lost", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  /** `mendarat`: the Koreksi is written before its answer is lost; otherwise the send never reaches the database. */
  async function koreksiHilang(mendarat: boolean) {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    const andi = (await a.daftarPelanggan(CV, "Andi", 10, 0))[0]!;
    const lama = await jual(a, "1", { pelanggan_id: andi.pelangganId, pembayaran: [{ metode: "tempo", jumlah: 0, uang_diterima: null, referensi: null }] });
    const asli = a.aksiSekali.bind(a);
    const keadaan = { putus: true };
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "koreksi_nota" && keadaan.putus) {
        if (mendarat) await asli(ak, toko, kunci, muatan);   // written, then the answer is lost
        throw new GalatTransport("Failed to fetch");
      }
      return asli(ak, toko, kunci, muatan);
    });
    pasang(a);
    await bukaKoreksi(u, lama.nomor);
    await waitFor(() => expect(screen.getByTestId("pelanggan").textContent).toBe(andi.nama));
    await waitFor(() => expect(screen.getByTestId("selisih-koreksi").textContent).toMatch(/Kurang bayar/));
    await u.type(screen.getByLabelText("Alasan koreksi"), "salah qty");
    await setujuiKoreksi(u, "uid-senior-1", "111111");
    await screen.findByText(/Hasil simpan belum diketahui/, {}, { timeout: 25_000 });
    // the entry is locked while the outcome is unknown
    expect((screen.getByLabelText("Qty baris 1") as HTMLInputElement).matches(":disabled")).toBe(true);
    return { u, a, lama, keadaan };
  }
  const terkunci = () => (screen.getByLabelText("Qty baris 1") as HTMLInputElement).matches(":disabled");

  it("answer lost before the write, then the resend is definitely refused (KOREKSI_SELISIH_TIDAK_VALID): the doubt ends, the cart is editable again", async () => {
    const { u, a, lama, keadaan } = await koreksiHilang(false);
    keadaan.putus = false;
    // meanwhile the customer pays the whole bill by transfer at another till: the same Koreksi is now refused
    await act(async () => {
      const b = await a.aksiSekali("terima_pembayaran_tempo", CV, kunciBaru(), { versi: 1, nota_id: lama.id, metode: "transfer", jumlah: lama.total,
        uang_diterima: null, referensi: "TRF-UJI-5", minta_cetak: false, perangkat: "PC kasir" });
      expect(b.ok).toBe(true);
    });
    await u.click(screen.getByRole("button", { name: /Proses koreksi/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("KOREKSI_SELISIH_TIDAK_VALID");
    await waitFor(() => expect(screen.queryByText(/Hasil simpan belum diketahui/)).toBeNull());
    expect(terkunci()).toBe(false);
    expect((screen.getByRole("button", { name: "Hapus baris 1" }) as HTMLButtonElement).matches(":disabled")).toBe(false);
    expect(screen.queryByRole("button", { name: "Periksa nota ini" })).toBeNull();
    // nothing landed: no replacement nota exists
    expect((await a.riwayatHariIni(CV, 50, 0)).filter((x) => x.nomor === `${lama.nomor}-K`)).toHaveLength(0);
  }, 60_000);

  it("answer lost after the write, then Simpan again (the reason edited): KUNCI_SUDAH_DIPAKAI keeps the lock, Periksa finds the one corrected nota", async () => {
    const { u, a, lama, keadaan } = await koreksiHilang(true);
    keadaan.putus = false;
    const kunci = a.log.find((x) => x.aksi === "koreksi_nota")!.kunci;
    await u.type(screen.getByLabelText("Alasan koreksi"), " dua");   // not locked, and a different payload for the same key
    await u.click(screen.getByRole("button", { name: /Proses koreksi/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("KUNCI_SUDAH_DIPAKAI");
    // the earlier send did land: still locked, the way to its nota stays
    expect(screen.queryByText(/Hasil simpan belum diketahui/)).not.toBeNull();
    expect(terkunci()).toBe(true);
    await u.click(screen.getByRole("button", { name: "Periksa nota ini" }));
    await screen.findByTestId("kertas-nota");
    expect(screen.getByTestId("judul-nota").textContent).toBe("NOTA PENGGANTI");
    expect(screen.getByTestId("nomor-nota").textContent).toBe(`${lama.nomor}-K`);
    expect(await a.notaByKunci(CV, kunci)).toHaveLength(1);
    expect((await a.riwayatHariIni(CV, 50, 0)).filter((x) => x.nomor === `${lama.nomor}-K`)).toHaveLength(1);
    expect(new Set(a.log.filter((x) => x.aksi === "koreksi_nota").map((x) => x.kunci)).size).toBe(1);
  }, 60_000);
});
