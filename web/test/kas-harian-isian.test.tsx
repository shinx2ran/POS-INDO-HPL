// [rev 3.56] Kas harian: an amount box nobody typed in is "not filled", never 0 (opening and closing), the opening warning MODAL_BERBEDA is
// shown, a missing amount or note is named, and Kas keluar has the Toqoo refund and the old supplier bill. Every name and number is invented.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG } from "./bantu.ts";

type M = Record<string, unknown>;
beforeEach(() => {
  localStorage.setItem("pos:perangkat", "PC kasir");
  vi.useFakeTimers({ toFake: ["Date"], now: SEKARANG, shouldAdvanceTime: true });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); pengaturanKirim.opsi = {}; localStorage.clear(); sessionStorage.clear(); });

const aksi = (a: AdapterPalsu, nama: string, m: M) => a.aksiSekali(nama, CV, kunciBaru(), { versi: 1, ...m });
async function siap(modal: number | null, email = "kasir@contoh.test") {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk(email, "sandi123");
  if (modal !== null) expect(await aksi(a, "buka_sesi_kas", { modal_awal: modal })).toMatchObject({ ok: true });
  render(
    <MemoryRouter initialEntries={["/kas"]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  if (modal !== null) await screen.findByTestId("uang-seharusnya");
  return { a, u: userEvent.setup() };
}
const log = (a: AdapterPalsu, nama: string) => a.log.filter((l) => l.aksi === nama).map((l) => l.muatan as M);
const tombol = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const kotak = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const labelCatatan = () => kotak("Catatan kas").closest("label")!.textContent!.trim();
const tunggu = () => new Promise((r) => setTimeout(r, 100));

describe("Buka laci", () => {
  const MODAL = "Modal awal (uang di laci)";
  const ISI = "Isi modal awal (ketik 0 bila laci kosong).";
  it("a float other than the store's usual one: the warning MODAL_BERBEDA is shown beside Laci dibuka", async () => {
    const { a, u } = await siap(null);
    await u.type(await screen.findByLabelText(MODAL), "50000");
    await u.click(tombol("Buka laci"));
    expect(await screen.findByText("Laci dibuka")).toBeTruthy();
    expect(screen.getByRole("list", { name: "Peringatan" }).textContent).toBe("Modal awal berbeda dari biasanya");
    expect(log(a, "buka_sesi_kas")).toEqual([{ versi: 1, modal_awal: 50_000, catatan: null }]);
    // it goes with the notice when the next entry starts
    await u.click(tombol("Kas masuk"));
    expect(screen.queryByRole("list", { name: "Peringatan" })).toBeNull();
  });

  it("the usual float gives no warning", async () => {
    const { u } = await siap(null);
    await u.type(await screen.findByLabelText(MODAL), "300000");
    await u.click(tombol("Buka laci"));
    expect(await screen.findByText("Laci dibuka")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Peringatan" })).toBeNull();
  });

  it("an empty box is not sent as 0 (also after typing and clearing); a typed 0 is", async () => {
    const { a, u } = await siap(null);
    await screen.findByLabelText(MODAL);
    await u.click(tombol("Buka laci"));
    await tunggu();
    expect(log(a, "buka_sesi_kas")).toEqual([]);
    expect(tombol("Buka laci").disabled).toBe(true);
    expect(screen.getByText(ISI)).toBeTruthy();
    await u.type(kotak(MODAL), "300000");
    expect(tombol("Buka laci").disabled).toBe(false);
    expect(screen.queryByText(ISI)).toBeNull();
    await u.clear(kotak(MODAL));
    expect(tombol("Buka laci").disabled).toBe(true);
    await u.type(kotak(MODAL), "0");
    await u.click(tombol("Buka laci"));
    expect(await screen.findByText("Laci dibuka")).toBeTruthy();
    expect(log(a, "buka_sesi_kas")).toEqual([{ versi: 1, modal_awal: 0, catatan: null }]);
  });
});

describe("Tutup laci", () => {
  const HITUNG = "Uang dihitung di laci";
  const ISI = "Isi uang yang dihitung (ketik 0 bila laci kosong).";
  it("nothing typed: Simpan is off, the line asks for the count, no Selisih, nothing is sent", async () => {
    const { a, u } = await siap(1_000_000);
    await u.click(tombol("Tutup laci"));
    expect(kotak(HITUNG).value).toBe("");
    await u.click(tombol("Simpan"));
    await tunggu();
    expect(log(a, "tutup_sesi_kas")).toEqual([]);
    expect(tombol("Simpan").disabled).toBe(true);
    expect(screen.getByText(ISI)).toBeTruthy();
    expect(screen.queryByText(/Selisih/)).toBeNull();
    // typed and cleared is not counted either
    await u.type(kotak(HITUNG), "990000");
    expect(screen.queryByText(ISI)).toBeNull();
    expect(screen.getByText(/Selisih/).textContent).toBe("Selisih: -Rp 10.000");
    await u.clear(kotak(HITUNG));
    await u.tab();
    expect(tombol("Simpan").disabled).toBe(true);
    expect(screen.getByText(ISI)).toBeTruthy();
  });

  it("a typed 0 is a count: it stays visible in the box, shows the whole difference and is sent", async () => {
    const { a, u } = await siap(1_000_000);
    await u.click(tombol("Tutup laci"));
    await u.type(kotak(HITUNG), "0");
    await u.tab();
    expect(kotak(HITUNG).value).toBe("0");
    expect(screen.getByText(/Selisih/).textContent).toBe("Selisih: -Rp 1.000.000");
    await u.click(tombol("Simpan"));
    await screen.findByTestId("kertas-ringkasan");
    expect(log(a, "tutup_sesi_kas")[0]).toMatchObject({ uang_dihitung: 0 });
  });

  it("an amount typed in another form is not taken over as the count", async () => {
    const { u } = await siap(1_000_000);
    await u.click(tombol("Kas masuk"));
    await u.type(kotak("Jumlah"), "20000");
    await u.click(tombol("Tutup laci"));
    expect(kotak(HITUNG).value).toBe("");
    expect(tombol("Simpan").disabled).toBe(true);
  });
});

// [rev 3.56] the opening amount cannot be edited afterwards: it is never an amount typed in another form or for another drawer
describe("another till changes the drawer while something is typed here", () => {
  const MODAL = "Modal awal (uang di laci)";
  const ISI = "Isi modal awal (ketik 0 bila laci kosong).";
  const HITUNG = "Uang dihitung di laci";
  const tutupDiKasirLain = async (a: AdapterPalsu) =>
    expect(await aksi(a, "tutup_sesi_kas", { sesi_kas_id: (await a.sesiKasAktif(CV)).sesi!.sesiKasId, uang_dihitung: 500_000 })).toMatchObject({ ok: true });
  const bukaDiKasirLain = async (a: AdapterPalsu, modal: number) => expect(await aksi(a, "buka_sesi_kas", { modal_awal: modal })).toMatchObject({ ok: true });
  /** Every send of this action from the screen loses its answer (it does not arrive) until the returned function is called. */
  const putuskan = (a: AdapterPalsu, nama: string) => {
    pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0 };
    const asli = a.aksiSekali.bind(a);
    let putus = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === nama && putus) throw new GalatTransport("Failed to fetch");
      return asli(ak, toko, kunci, muatan);
    });
    return () => { putus = false; };
  };
  const pastiKosong = () => {
    expect(kotak(MODAL).value).toBe("");
    expect(screen.getByText(ISI)).toBeTruthy();
  };

  it("closed there while Setor bank is open here: Modal awal is empty, the hint shows, Buka laci is off and sends nothing", async () => {
    const { a, u } = await siap(500_000);
    await u.click(tombol("Setor bank"));
    await u.type(kotak("Jumlah"), "450000");
    await tutupDiKasirLain(a);
    await u.click(tombol("Muat ulang"));
    await screen.findByLabelText(MODAL);
    pastiKosong();
    expect(tombol("Buka laci").disabled).toBe(true);
    await u.click(tombol("Buka laci"));
    await tunggu();
    expect(log(a, "buka_sesi_kas")).toHaveLength(1);   // the one of siap
    // the amount typed there is the one sent, and the old form does not come back with the new drawer
    await u.type(kotak(MODAL), "300000");
    await u.click(tombol("Buka laci"));
    await screen.findByTestId("uang-seharusnya");
    expect(log(a, "buka_sesi_kas")[1]).toEqual({ versi: 1, modal_awal: 300_000, catatan: null });
    expect(screen.queryByLabelText("Jumlah")).toBeNull();
  });

  it("closed there before the count of here was sent: after the refusal and Muat ulang, Modal awal is empty", async () => {
    const { a, u } = await siap(500_000);
    await u.click(tombol("Tutup laci"));
    await u.type(kotak(HITUNG), "480000");
    await tutupDiKasirLain(a);
    await u.click(tombol("Simpan"));
    await screen.findByText("SESI_SUDAH_DITUTUP");
    expect(kotak(HITUNG).value).toBe("480.000");   // the same drawer is still on screen: the form stays
    await u.click(tombol("Muat ulang"));
    await screen.findByLabelText(MODAL);
    pastiKosong();
    expect(tombol("Buka laci").disabled).toBe(true);
  });

  it("closed and opened again there: the form and its amount go, they were for the other drawer", async () => {
    const { a, u } = await siap(500_000);
    await u.click(tombol("Tutup laci"));
    await u.type(kotak(HITUNG), "480000");
    await tutupDiKasirLain(a);
    await bukaDiKasirLain(a, 300_000);
    await u.click(tombol("Muat ulang"));
    await waitFor(() => expect(screen.getByTestId("uang-seharusnya").textContent).toBe("Rp 300.000"));
    expect(screen.queryByLabelText(HITUNG)).toBeNull();
    expect(screen.queryByText(/Selisih/)).toBeNull();
    await u.click(tombol("Tutup laci"));
    expect(kotak(HITUNG).value).toBe("");
  });

  it("an opening amount typed here, then opened and closed there: Modal awal is empty again", async () => {
    const { a, u } = await siap(null);
    await u.type(await screen.findByLabelText(MODAL), "450000");
    await bukaDiKasirLain(a, 500_000);
    await u.click(tombol("Muat ulang"));
    await screen.findByTestId("uang-seharusnya");
    await tutupDiKasirLain(a);
    await u.click(tombol("Muat ulang"));
    await screen.findByLabelText(MODAL);
    pastiKosong();
  });

  it("the same drawer read again keeps the open form and its amount, and a typed opening amount", async () => {
    const { a, u } = await siap(500_000);
    await u.click(tombol("Setor bank"));
    await u.type(kotak("Jumlah"), "450000");
    expect(await aksi(a, "catat_kas_masuk", { jenis: "kas_masuk_lain", jumlah: 20_000, catatan: "Uji coba", sumber: "lain" })).toMatchObject({ ok: true });
    await u.click(tombol("Muat ulang"));
    await waitFor(() => expect(screen.getByTestId("uang-seharusnya").textContent).toBe("Rp 520.000"));
    expect(kotak("Jumlah").value).toBe("450.000");
    cleanup();
    const x = await siap(null);
    await x.u.type(await screen.findByLabelText(MODAL), "300000");
    const baca = vi.spyOn(x.a, "sesiKasAktif");
    await x.u.click(tombol("Muat ulang"));
    await waitFor(() => expect(baca).toHaveBeenCalled());
    await tunggu();
    expect(kotak(MODAL).value).toBe("300.000");
  });

  it("a frozen opening shows the amount that was sent, also after Muat ulang and after the screen was left", async () => {
    const { a, u } = await siap(null);
    const sambung = putuskan(a, "buka_sesi_kas");
    await u.type(await screen.findByLabelText(MODAL), "300000");
    await u.click(tombol("Buka laci"));
    await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 });
    await u.click(tombol("Muat ulang"));
    await tunggu();
    expect([kotak(MODAL).value, kotak(MODAL).disabled]).toEqual(["300.000", true]);
    await u.click(screen.getByRole("link", { name: "Bayar tempo" }));
    await u.click(screen.getByRole("link", { name: "Kas harian" }));
    await screen.findByLabelText(MODAL);
    expect([kotak(MODAL).value, kotak(MODAL).disabled]).toEqual(["300.000", true]);
    sambung();
    await u.click(tombol("Kirim ulang"));
    await screen.findByTestId("uang-seharusnya");
    expect(log(a, "buka_sesi_kas")).toEqual([{ versi: 1, modal_awal: 300_000, catatan: null }]);
  }, 30_000);

  it.each([[false], [true]])("a frozen count while the drawer is closed there (screen left in between: %s): Modal awal stays empty, before and after the refusal", async (pergi) => {
    const { a, u } = await siap(500_000);
    const sambung = putuskan(a, "tutup_sesi_kas");
    await u.click(tombol("Tutup laci"));
    await u.type(kotak(HITUNG), "480000");
    await u.click(tombol("Simpan"));
    await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 });
    sambung();
    await tutupDiKasirLain(a);
    if (pergi) {
      await u.click(screen.getByRole("link", { name: "Bayar tempo" }));
      await u.click(screen.getByRole("link", { name: "Kas harian" }));
    } else await u.click(tombol("Muat ulang"));
    await screen.findByLabelText(MODAL);
    pastiKosong();
    expect(kotak(MODAL).disabled).toBe(true);
    // opened again there: the frozen form shows what was sent; once it is refused it goes, it counted the other drawer
    await bukaDiKasirLain(a, 300_000);
    await u.click(tombol("Muat ulang"));
    await screen.findByTestId("uang-seharusnya");
    expect(kotak(HITUNG).value).toBe("480.000");
    await u.click(tombol("Kirim ulang"));
    await screen.findByText("SESI_SUDAH_DITUTUP");
    await waitFor(() => expect(screen.queryByLabelText(HITUNG)).toBeNull());
    expect((await a.sesiKasAktif(CV)).sesi!.uangSeharusnya).toBe(300_000);
  }, 30_000);
});

describe("text that is not an amount", () => {
  // [rev 3.56] the Selisih is never worked out from the last readable amount while the box shows something else
  it("a count that cannot be read shows no Selisih until it is corrected, or the form is opened again", async () => {
    const { a, u } = await siap(1_000_000);
    await u.click(tombol("Tutup laci"));
    await u.type(kotak("Uang dihitung di laci"), "99000x");
    expect(kotak("Uang dihitung di laci").getAttribute("aria-invalid")).toBe("true");
    expect(screen.queryByText(/Selisih/)?.textContent ?? null).toBeNull();
    await u.type(kotak("Uang dihitung di laci"), "{Backspace}");
    expect(screen.getByText(/Selisih/).textContent).toBe("Selisih: -Rp 901.000");
    await u.type(kotak("Uang dihitung di laci"), "x");
    expect(screen.queryByText(/Selisih/)).toBeNull();
    await u.click(tombol("Batal"));
    await u.click(tombol("Tutup laci"));
    expect(kotak("Uang dihitung di laci").value).toBe("");
    // the fresh box is readable: a pasted count shows its difference at once
    await u.paste("990000");
    expect(screen.getByText(/Selisih/).textContent).toBe("Selisih: -Rp 10.000");
    expect(log(a, "tutup_sesi_kas")).toEqual([]);
  });

  const MERAH = "Angka tidak terbaca. Tulis angka saja, misalnya 50000.";
  it("stays red in the box and holds the save back until it is corrected; another form starts empty", async () => {
    const { a, u } = await siap(1_000_000);
    await u.click(tombol("Tutup laci"));
    await u.type(kotak("Uang dihitung di laci"), "2,000,000");
    expect(kotak("Uang dihitung di laci").value).toBe("2,000,000");   // as typed until the box is left
    expect(screen.getByText(/Selisih/).textContent).toBe("Selisih: Rp 1.000.000");
    await u.clear(kotak("Uang dihitung di laci"));
    await u.paste("50.000,50");
    await u.tab();
    expect(kotak("Uang dihitung di laci").value).toBe("50.000,50");
    expect(kotak("Uang dihitung di laci").getAttribute("aria-invalid")).toBe("true");
    expect(tombol("Simpan").disabled).toBe(true);
    await u.click(tombol("Setor bank"));
    expect(kotak("Jumlah").value).toBe("");
    expect(screen.queryByText(MERAH)).toBeNull();
    await u.type(kotak("Jumlah"), "50000x");
    expect(screen.getByText(MERAH)).toBeTruthy();
    await u.click(tombol("Simpan"));
    await tunggu();
    expect(log(a, "setor_bank")).toEqual([]);
    await u.type(kotak("Jumlah"), "{Backspace}");
    await u.click(tombol("Simpan"));
    expect(await screen.findByText("Setor bank dicatat")).toBeTruthy();
    expect(log(a, "setor_bank")).toEqual([{ versi: 1, jumlah: 50_000, referensi: null, catatan: null }]);
  });
});

describe("a missing amount or note is named", () => {
  it.each([["Kas masuk", "catat_kas_masuk"], ["Kas keluar", "catat_kas_keluar"], ["Setor bank", "setor_bank"]])("%s without an amount: Isi jumlah", async (nama, kode) => {
    const { a, u } = await siap(500_000);
    await u.click(tombol(nama));
    await u.type(kotak("Catatan kas"), "Uji coba");
    await u.click(tombol("Simpan"));
    expect(await screen.findByText("Isi jumlah")).toBeTruthy();
    expect(screen.queryByText("MUATAN_TIDAK_VALID")).toBeNull();
    await u.type(kotak("Jumlah"), "0");
    await u.click(tombol("Simpan"));
    expect(await screen.findByText("Isi jumlah")).toBeTruthy();
    expect(log(a, kode)).toEqual([]);
  });

  it.each([["Kas masuk", "catat_kas_masuk"], ["Kas keluar", "catat_kas_keluar"]])("%s without a note: Isi catatan, and the field says it is required", async (nama, kode) => {
    const { a, u } = await siap(500_000);
    await u.click(tombol(nama));
    expect(labelCatatan()).toBe("Catatan (wajib)");
    await u.type(kotak("Jumlah"), "20000");
    await u.type(kotak("Catatan kas"), "  ");
    await u.click(tombol("Simpan"));
    expect(await screen.findByText("Isi catatan")).toBeTruthy();
    expect(screen.queryByText("MUATAN_TIDAK_VALID")).toBeNull();
    expect(log(a, kode)).toEqual([]);
    await u.type(kotak("Catatan kas"), "Uang receh");
    await u.click(tombol("Simpan"));
    expect(await screen.findByText(`${nama} dicatat`)).toBeTruthy();
    expect(log(a, kode)[0]).toMatchObject({ jumlah: 20_000, catatan: "Uang receh" });
  });

  it("Setor bank and Tutup laci keep an optional note", async () => {
    const { a, u } = await siap(500_000);
    await u.click(tombol("Tutup laci"));
    expect(labelCatatan()).toBe("Catatan");
    await u.click(tombol("Setor bank"));
    expect(labelCatatan()).toBe("Catatan");
    await u.type(kotak("Jumlah"), "100000");
    await u.click(tombol("Simpan"));
    expect(await screen.findByText("Setor bank dicatat")).toBeTruthy();
    expect(log(a, "setor_bank")).toEqual([{ versi: 1, jumlah: 100_000, referensi: null, catatan: null }]);
  });
});

describe("Setor bank above the drawer", () => {
  it("is refused with SALDO_LACI_KURANG and its text; all of the drawer may go", async () => {
    const { a, u } = await siap(500_000);
    await u.click(tombol("Setor bank"));
    await u.type(kotak("Jumlah"), "500001");
    await u.click(tombol("Simpan"));
    expect(await screen.findByText("SALDO_LACI_KURANG")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Uang di laci tidak cukup");
    expect((await a.sesiKasAktif(CV)).sesi!.uangSeharusnya).toBe(500_000);
    await u.clear(kotak("Jumlah"));
    await u.type(kotak("Jumlah"), "500000");
    await u.click(tombol("Simpan"));
    expect(await screen.findByText("Setor bank dicatat")).toBeTruthy();
    expect((await a.sesiKasAktif(CV)).sesi!.uangSeharusnya).toBe(0);
    expect(await aksi(a, "setor_bank", { jumlah: 1, referensi: null, catatan: null })).toMatchObject({ ok: false, kode: "SALDO_LACI_KURANG", rincian: { saldo: 0, jumlah: 1 } });
  });
});

describe("Kas keluar: Pengembalian barang Toqoo", () => {
  it.each(["kasir@contoh.test", "pemilik@contoh.test"])("%s: sends jenis pengembalian with retur_toqoo; the note names the Toqoo nota", async (email) => {
    const { a, u } = await siap(500_000, email);
    await u.click(tombol("Kas keluar"));
    const pilih = kotak("Jenis kas keluar") as unknown as HTMLSelectElement;
    expect(within(pilih).getAllByRole("option").map((o) => o.textContent)).toEqual(["Biaya", "Pembelian tunai", "Prive", "Pengembalian barang Toqoo", "Lainnya"]);
    await u.selectOptions(pilih, "Pengembalian barang Toqoo");
    expect(labelCatatan()).toBe("Catatan (wajib): nomor nota Toqoo dan barangnya");
    await u.type(kotak("Jumlah"), "50000");
    await u.click(tombol("Simpan"));
    expect(await screen.findByText("Isi catatan")).toBeTruthy();
    await u.type(kotak("Catatan kas"), "Nota TQ-77, 1 lembar triplek uji");
    await u.click(tombol("Simpan"));
    expect(await screen.findByText("Kas keluar dicatat")).toBeTruthy();
    expect(log(a, "catat_kas_keluar")).toEqual([
      { versi: 1, jenis: "pengembalian", jumlah: 50_000, catatan: "Nota TQ-77, 1 lembar triplek uji", persetujuan_id: null, retur_toqoo: true }]);
  });

  it("the fake refuses retur_toqoo with another kind, as the database", async () => {
    const { a } = await siap(500_000);
    expect(await aksi(a, "catat_kas_keluar", { jenis: "biaya", jumlah: 1000, catatan: "Uji coba", persetujuan_id: null, retur_toqoo: true }))
      .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "retur_toqoo" } });
  });
});

describe("Kas keluar, Lainnya: which old debt", () => {
  const SUPPLIER = "Nota supplier lama (sebelum mulai jual)";
  const buka = async (email?: string) => {
    const x = await siap(500_000, email);
    await x.u.click(tombol("Kas keluar"));
    expect(screen.queryByLabelText("Utang lama")).toBeNull();
    await x.u.selectOptions(screen.getByLabelText("Jenis kas keluar"), "Lainnya");
    return x;
  };
  const isi = async (u: ReturnType<typeof userEvent.setup>, catatan: string) => {
    await u.type(kotak("Jumlah"), "50000");
    await u.type(kotak("Catatan kas"), catatan);
    await u.click(tombol("Simpan"));
  };

  it("three choices, never both flags; the first one sends none", async () => {
    const { a, u } = await buka();
    const pilih = screen.getByLabelText("Utang lama");
    expect(within(pilih).getAllByRole("option").map((o) => o.textContent)).toEqual(["Bukan utang lama", SUPPLIER, "Utang lain sebelum mulai jual"]);
    await isi(u, "Lem");
    expect(await screen.findByText("Kas keluar dicatat")).toBeTruthy();
    expect(log(a, "catat_kas_keluar")).toEqual([{ versi: 1, jenis: "kas_keluar_lain", jumlah: 50_000, catatan: "Lem", persetujuan_id: null }]);
  });

  it("an old supplier bill sends utang_supplier_lama alone, with a note of 5 characters, and the report lists it apart", async () => {
    const { a, u } = await buka("pemilik@contoh.test");
    await u.selectOptions(screen.getByLabelText("Utang lama"), SUPPLIER);
    await isi(u, "PT U");
    expect(await screen.findByText("Catatan minimal 5 karakter untuk utang lama.")).toBeTruthy();
    expect(log(a, "catat_kas_keluar")).toEqual([]);
    await u.type(kotak("Catatan kas"), "ji nota SUP-88");
    await u.click(tombol("Simpan"));
    expect(await screen.findByText("Kas keluar dicatat")).toBeTruthy();
    expect(log(a, "catat_kas_keluar")).toEqual([
      { versi: 1, jenis: "kas_keluar_lain", jumlah: 50_000, catatan: "PT Uji nota SUP-88", persetujuan_id: null, utang_supplier_lama: true }]);
    const hari = { dari: "2026-12-07", sampai: "2026-12-07" };
    expect((await a.laporanPengeluaranNilai(CV, hari, 500, 0)).map((r) => [r.catatan, r.jumlah, r.utangSupplierLama])).toEqual([["PT Uji nota SUP-88", 50_000n, true]]);
    expect((await a.laporanPengeluaran(CV, hari, 500, 0)).map((r) => r.utangSupplierLama)).toEqual([true]);
  });

  it("another old debt sends utang_lama alone", async () => {
    const { a, u } = await buka();
    await u.selectOptions(screen.getByLabelText("Utang lama"), "Utang lain sebelum mulai jual");
    await isi(u, "Listrik lama");
    expect(await screen.findByText("Kas keluar dicatat")).toBeTruthy();
    expect(log(a, "catat_kas_keluar")).toEqual([
      { versi: 1, jenis: "kas_keluar_lain", jumlah: 50_000, catatan: "Listrik lama", persetujuan_id: null, utang_lama: true }]);
  });

  it("above the free limit: the approved resend keeps the flag, also when its answer is lost and the screen was left in between", async () => {
    pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0 };
    const { a, u } = await buka();
    const asli = a.aksiSekali.bind(a);
    let putus = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "catat_kas_keluar" && muatan.persetujuan_id && putus) throw new GalatTransport("Failed to fetch");
      return asli(ak, toko, kunci, muatan);
    });
    await u.selectOptions(screen.getByLabelText("Utang lama"), SUPPLIER);
    await u.type(kotak("Jumlah"), "250000");
    await u.type(kotak("Catatan kas"), "PT Uji nota SUP-89");
    await u.click(tombol("Simpan"));
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.type(within(d).getByLabelText("Alasan"), "tagihan lama");
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(pilih, "uid-senior-1");
    await u.type(within(d).getByLabelText("PIN penyetuju"), "111111");
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 });
    await u.click(screen.getByRole("link", { name: "Bayar tempo" }));
    await u.click(screen.getByRole("link", { name: "Kas harian" }));
    await screen.findByText(/Pengiriman belum pasti/);
    const utang = screen.getByLabelText("Utang lama") as HTMLSelectElement;
    expect([utang.selectedOptions[0]!.textContent, utang.disabled, kotak("Jumlah").value]).toEqual([SUPPLIER, true, "250.000"]);
    putus = false;
    await u.click(tombol("Kirim ulang"));
    expect(await screen.findByText("Kas keluar dicatat")).toBeTruthy();
    const kirim = log(a, "catat_kas_keluar");
    expect(kirim.map((m) => [m.utang_supplier_lama, m.utang_lama, m.persetujuan_id !== null])).toEqual([[true, undefined, false], [true, undefined, true]]);
  }, 30_000);

  it("the fake refuses the supplier flag with another kind or a short note, as the database", async () => {
    const { a } = await siap(500_000);
    const coba = (m: M) => aksi(a, "catat_kas_keluar", { jenis: "kas_keluar_lain", jumlah: 1000, persetujuan_id: null, utang_supplier_lama: true, ...m });
    expect(await coba({ jenis: "biaya", catatan: "PT Uji nota 1" })).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "utang_supplier_lama" } });
    expect(await coba({ catatan: "A-1" })).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "catatan" } });
    expect(await coba({ catatan: "PT Uji nota 1", utang_lama: true })).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "utang_lama" } });
  });
});
