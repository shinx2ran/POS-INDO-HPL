// [rev 3.7] Koreksi from Riwayat through the screens (0.1 cashier core; 4.5 koreksi_nota, "Koreksi money"):
// the replacement is built on Kasir from the old nota, asks its approval, is saved as <old>-K and printed
// as NOTA PENGGANTI; the database settles the difference (more to pay, money back by cash or transfer) and
// the screen follows its KOREKSI_SELISIH_TIDAK_VALID answer. Every name and number is invented.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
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

async function masukDanBuka(email = "kasir@contoh.test") {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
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
  await u.click(screen.getByRole("button", { name: /Simpan koreksi/ }));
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
    await u.click(screen.getByRole("button", { name: /Simpan koreksi/ }));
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
    // Simpan asks a new approval (a dialog), it is not sent on the old one
    await setujuiKoreksi(u, "uid-senior-1", "111111");
    await mintaDua(a);
  });

  it("[rev 3.7] 'Kurang bayar' in cash, then paid in full before the save: the refund on the old approval is refused, the screen shows the money back and asks again", async () => {
    const u = userEvent.setup();
    const a = await masukDanBuka();
    await koreksiTempoDuaJadiSatu(u, a);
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

// A Koreksi whose answer is lost locks the entry (Periksa banner) until its outcome is settled. A definite refusal of the resend
// settles it (the cart is editable again), except KUNCI_SUDAH_DIPAKAI: an earlier send of the key did land, so Periksa stays.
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
    await u.click(screen.getByRole("button", { name: /Simpan koreksi/ }));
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
    await u.click(screen.getByRole("button", { name: /Simpan koreksi/ }));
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
