// Thousands dots while typing in the money boxes (InputUang / KotakUang): the caret and the value sent, in the box itself and on the
// screens that take money (Kasir, Kas harian, Pembelian). The other converted fields are checked in their own screen's test file.
// Every name and number is invented.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { MemoryRouter } from "react-router";
import { PESAN_KODE } from "@pos/kontrak";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { KotakUang } from "../src/komponen/KotakUang.tsx";
import { adaUangSalah, InputUang } from "../src/komponen/umum.tsx";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, palsuMasuk, SEKARANG } from "./bantu.ts";

let terakhir = -1;
function Kotak({ awal = 0 }: { awal?: number }) {
  const [n, setN] = useState(awal);
  terakhir = n;
  return <InputUang id="uji" label="Jumlah uji" nilai={n} ubah={setN} />;
}
const kotak = () => screen.getByLabelText("Jumlah uji") as HTMLInputElement;
const caret = () => kotak().selectionStart;
type U = ReturnType<typeof userEvent.setup>;
async function ketik(u: U, teks: string, awal?: number) {
  const k = kotak();
  await u.type(k, teks, awal === undefined ? undefined : { initialSelectionStart: awal, initialSelectionEnd: awal });
}

describe("InputUang: typing", () => {
  it("shows the dots after every keystroke and hands up the number", async () => {
    terakhir = -1;
    const u = userEvent.setup();
    render(<Kotak />);
    for (const [teks, tampil, nilai] of [["1", "1", 1], ["2", "12", 12], ["5", "125", 125], ["0", "1.250", 1250], ["0", "12.500", 12_500]] as const) {
      await u.type(kotak(), teks);
      expect(kotak().value).toBe(tampil);
      expect(terakhir).toBe(nilai);
    }
    expect(kotak().inputMode).toBe("numeric");
    expect(caret()).toBe(6);
  });

  it("typing in the middle keeps the caret on the digit being typed", async () => {
    const u = userEvent.setup();
    render(<Kotak awal={1_250_000} />);
    // "1.250.000": click after "1.2" (caret 3) and type 9 -> 12.950.000 (digits 1,2,9,5,0,0,0,0), caret right after the 9
    kotak().focus();
    kotak().setSelectionRange(3, 3);
    await u.keyboard("9");
    expect(kotak().value).toBe("12.950.000");
    expect(caret()).toBe(4);
    expect(terakhir).toBe(12_950_000);
    await u.keyboard("7");   // 1,2,9,7,5,0,0,0,0
    expect(kotak().value).toBe("129.750.000");
    expect(caret()).toBe(5);
    expect(terakhir).toBe(129_750_000);
  });

  it("Backspace removes a digit and keeps the caret; across a dot it removes the digit before the dot", async () => {
    const u = userEvent.setup();
    render(<Kotak awal={1_250_000} />);
    kotak().focus();
    kotak().setSelectionRange(4, 4);   // "1.25|0.000"
    await u.keyboard("{Backspace}");
    expect(kotak().value).toBe("120.000");
    expect(terakhir).toBe(120_000);
    expect(caret()).toBe(2);
    // "12|0.000": move to just after the dot of "120.000"? (caret 4 is after the dot): Backspace takes the 0 before it
    kotak().setSelectionRange(4, 4);
    await u.keyboard("{Backspace}");
    expect(kotak().value).toBe("12.000");
    expect(terakhir).toBe(12_000);
    expect(caret()).toBe(2);
  });

  it("Backspace or Delete over a selection that covers only the dot changes nothing", async () => {
    const u = userEvent.setup();
    render(<Kotak awal={1000} />);
    kotak().focus();
    kotak().setSelectionRange(1, 2);   // "1[.]000"
    await u.keyboard("{Backspace}");
    expect(kotak().value).toBe("1.000");
    expect(terakhir).toBe(1000);
    kotak().setSelectionRange(1, 2);
    await u.keyboard("{Delete}");
    expect(kotak().value).toBe("1.000");
    expect(terakhir).toBe(1000);
    // a selection with a digit in it still deletes that digit
    kotak().setSelectionRange(0, 2);   // "[1.]000"
    await u.keyboard("{Backspace}");
    expect(kotak().value).toBe("0");
  });

  it("Delete before a dot removes the digit after it", async () => {
    const u = userEvent.setup();
    render(<Kotak awal={1_250_000} />);
    kotak().focus();
    kotak().setSelectionRange(1, 1);   // "1|.250.000"
    await u.keyboard("{Delete}");
    expect(kotak().value).toBe("150.000");
    expect(terakhir).toBe(150_000);
    expect(caret()).toBe(1);
  });

  it("emptying the box leaves it empty and sends 0; leading zeros are dropped", async () => {
    const u = userEvent.setup();
    render(<Kotak />);
    await u.type(kotak(), "0012");
    expect(kotak().value).toBe("12");
    expect(terakhir).toBe(12);
    await u.clear(kotak());
    expect(kotak().value).toBe("");
    expect(terakhir).toBe(0);
  });

  it.each([["1.250.000"], ["1250000"], ["Rp 1.250.000"], [" 1250000 "]])("pasting %s shows 1.250.000 and sends 1250000", async (teks) => {
    const u = userEvent.setup();
    render(<Kotak />);
    kotak().focus();
    await u.paste(teks);
    expect(kotak().value).toBe("1.250.000");
    expect(terakhir).toBe(1_250_000);
    expect(caret()).toBe(9);
  });

  it("what the parser refuses is shown as typed, red, and not sent (as before)", async () => {
    const u = userEvent.setup();
    render(<Kotak awal={500} />);
    kotak().focus();
    await u.clear(kotak());
    await u.paste("1250.000,00");
    expect(kotak().value).toBe("1250.000,00");
    expect(kotak().className).toContain("border-red-500");
    expect(terakhir).toBe(0);   // the last accepted value (the cleared box)
    await u.clear(kotak());
    await u.type(kotak(), "12a");
    expect(kotak().className).toContain("border-red-500");
    expect(kotak().value).toBe("12a");
  });

  it("while an IME composes nothing is reformatted and the caret is left alone; the composed text is formatted at its end", () => {
    render(<Kotak />);
    const k = kotak();
    k.focus();
    fireEvent.compositionStart(k);
    fireEvent.change(k, { target: { value: "12345" } });
    expect(k.value).toBe("12345");
    fireEvent.compositionEnd(k);
    expect(k.value).toBe("12.345");
    expect(terakhir).toBe(12_345);
  });

  it("leaving the box shows the stored amount with dots, and an empty one for 0", async () => {
    const u = userEvent.setup();
    render(<><Kotak /><button>lain</button></>);
    await u.type(kotak(), "1250");
    await u.click(screen.getByRole("button", { name: "lain" }));
    expect(kotak().value).toBe("1.250");
  });
});

const PESAN_MERAH = "Angka tidak terbaca. Tulis angka saja, misalnya 50000.";

describe("[rev 3.56] InputUang: commas, and text that is not an amount", () => {
  it("50,000 typed key by key holds 50000 and stays as typed; the dots come when the box is left", async () => {
    const u = userEvent.setup();
    render(<Kotak />);
    await u.type(kotak(), "50,000");
    expect(kotak().value).toBe("50,000");
    expect(terakhir).toBe(50_000);
    expect(caret()).toBe(6);
    await u.tab();
    expect(kotak().value).toBe("50.000");
    expect(terakhir).toBe(50_000);
    expect(kotak().getAttribute("aria-invalid")).toBeNull();
    expect(adaUangSalah()).toBe(false);
  });

  it("a box used directly (typed price per unit, cost) takes 50,000 when it is left and never turns 1,5 into 15", async () => {
    const u = userEvent.setup();
    function Langsung() {
      const [t, setT] = useState("");
      return <KotakUang aria-label="Jumlah uji" value={t} onTeks={setT} />;
    }
    render(<Langsung />);
    await u.type(kotak(), "1,5");
    expect(kotak().value).toBe("1,5");
    await u.clear(kotak());
    await u.type(kotak(), "50,000");
    await u.tab();
    expect(kotak().value).toBe("50.000");
  });

  it("a pasted 50.000,50 stays in the box, red, with the message, also after the box is left; correcting it ends that", async () => {
    const u = userEvent.setup();
    const { unmount } = render(<><Kotak awal={700} /><button>lain</button></>);
    await u.clear(kotak());
    await u.paste("50.000,50");
    await u.click(screen.getByRole("button", { name: "lain" }));
    expect(kotak().value).toBe("50.000,50");
    expect(kotak().className).toContain("border-red-500");
    expect(kotak().getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(kotak().getAttribute("aria-describedby")!)!.textContent).toBe(PESAN_MERAH);
    expect(adaUangSalah()).toBe(true);
    await u.clear(kotak());
    await u.type(kotak(), "50000");
    expect(kotak().value).toBe("50.000");
    expect(terakhir).toBe(50_000);
    expect(screen.queryByText(PESAN_MERAH)).toBeNull();
    expect(adaUangSalah()).toBe(false);
    await u.type(kotak(), "x");
    expect(adaUangSalah()).toBe(true);
    unmount();   // a box that is gone holds nothing back
    expect(adaUangSalah()).toBe(false);
  });

  // a browser drops the focus of a box that gets disabled without a blur event (jsdom sends one), so the rule is tested on the box itself
  it("an amount reset from outside while the box still has the focus: the typed text goes, the new amount is shown", async () => {
    const u = userEvent.setup();
    const ubah = vi.fn();
    const { rerender } = render(<InputUang id="uji" label="Jumlah uji" nilai={0} ubah={ubah} />);
    await u.type(kotak(), "2");
    rerender(<InputUang id="uji" label="Jumlah uji" nilai={2} ubah={ubah} />);
    expect(kotak().value).toBe("2");
    rerender(<InputUang id="uji" label="Jumlah uji" nilai={0} ubah={ubah} />);
    expect(document.activeElement).toBe(kotak());
    expect(kotak().value).toBe("");
    // the same for a text that is not an amount: the box shows the new amount and is no longer red
    await u.type(kotak(), "a");
    expect(kotak().value).toBe("a");
    rerender(<InputUang id="uji" label="Jumlah uji" nilai={1500} ubah={ubah} />);
    expect(kotak().value).toBe("1.500");
    expect(screen.queryByText(PESAN_MERAH)).toBeNull();
  });
});

function pasang(a: AdapterPalsu, jalur: string) {
  localStorage.setItem("pos:perangkat", "PC kasir");
  return render(
    <MemoryRouter initialEntries={[jalur]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}

describe("Kasir", () => {
  it("the paid amount shows dots while typed; total 185.000, paid 200000: kembalian Rp 15.000 and the saved payload is unchanged", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("kasir@contoh.test");
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
    pasang(a, "/kasir");
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await u.type(await screen.findByRole("textbox", { name: "Cari barang" }), "hpl putih");
    await screen.findAllByRole("option", { name: /hpl putih/i });
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
    expect(screen.getByTestId("total").textContent).toContain("Rp 185.000");
    const diterima = screen.getByLabelText("Uang diterima") as HTMLInputElement;
    await u.type(diterima, "200000");
    expect(diterima.value).toBe("200.000");
    expect(screen.getByTestId("kembalian").textContent).toBe("Rp 15.000");
    await u.click(screen.getByRole("button", { name: /Proses/ }));
    await screen.findByTestId("nomor-nota");
    const jual = a.log.filter((x) => x.aksi === "simpan_nota");
    expect(jual).toHaveLength(1);
    expect((jual[0]!.muatan.pembayaran as Record<string, unknown>[])[0]).toMatchObject({ metode: "tunai", jumlah: 185_000, uang_diterima: 200_000 });
  });
});

describe("Kasir: the quantity cell shows dots while typed", () => {
  it("1250 typed digit by digit shows 1.250 after the 4th key; leaving the cell takes the number (total 1250 x 185.000) and the cell keeps the dots", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("kasir@contoh.test");
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
    pasang(a, "/kasir");
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await u.type(await screen.findByRole("textbox", { name: "Cari barang" }), "hpl putih");
    await screen.findAllByRole("option", { name: /hpl putih/i });
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
    const q = screen.getByLabelText("Qty baris 1") as HTMLInputElement;
    await u.clear(q);
    const nilai: string[] = [];
    for (const ch of "1250") { await u.type(q, ch); nilai.push(q.value); }
    expect(nilai).toEqual(["1", "12", "125", "1.250"]);
    await u.keyboard("{Enter}");   // leaves the cell, as before
    await waitFor(() => expect(screen.getByTestId("total").textContent).toContain("Rp 231.250.000"));
    expect((screen.getByLabelText("Qty baris 1") as HTMLInputElement).value).toBe("1.250");
  });

  it("a typed dot is a decimal comma: 12.5 shows 12,5 and the line total is 12,5 x 185.000 as before", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("kasir@contoh.test");
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
    pasang(a, "/kasir");
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await u.type(await screen.findByRole("textbox", { name: "Cari barang" }), "hpl putih");
    await screen.findAllByRole("option", { name: /hpl putih/i });
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
    const q = screen.getByLabelText("Qty baris 1") as HTMLInputElement;
    await u.clear(q);
    await u.type(q, "12.5");
    expect(q.value).toBe("12,5");
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getByTestId("total").textContent).toContain("Rp 2.312.500"));
  });
});

describe("Kasir: F9 saves what the screen shows", () => {
  async function siapKasir() {
    const u = userEvent.setup();
    const a = await palsuMasuk("kasir@contoh.test");
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
    pasang(a, "/kasir");
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await u.type(await screen.findByRole("textbox", { name: "Cari barang" }), "hpl putih");
    await screen.findAllByRole("option", { name: /hpl putih/i });
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
    return { a, u };
  }

  it("a quantity typed in the cell and F9 pressed without leaving it: the first F9 only takes it (new total, a message, nothing sent); the next F9 saves it", async () => {
    const { a, u } = await siapKasir();
    const q = screen.getByLabelText("Qty baris 1") as HTMLInputElement;
    await u.clear(q);
    await u.type(q, "3");
    expect(document.activeElement).toBe(q);
    await u.keyboard("{F9}");
    expect(a.log.filter((x) => x.aksi === "simpan_nota")).toHaveLength(0);
    expect(await screen.findByText("Jumlah diubah. Periksa total, lalu tekan F9 lagi.")).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("total").textContent).toContain("Rp 555.000"));
    await u.keyboard("{F9}");
    await screen.findByTestId("nomor-nota");
    const jual = a.log.filter((x) => x.aksi === "simpan_nota");
    expect(jual).toHaveLength(1);
    expect((jual[0]!.muatan.baris as { qty: string }[])[0]!.qty).toBe("3");
    expect((jual[0]!.muatan.pembayaran as { jumlah: number }[])[0]!.jumlah).toBe(555_000);   // 3 x 185.000
  });

  it("a focused cell whose number is unchanged: F9 saves at once", async () => {
    const { a, u } = await siapKasir();
    await u.click(screen.getByLabelText("Qty baris 1"));
    await u.keyboard("{F9}");
    await screen.findByTestId("nomor-nota");
    expect(a.log.filter((x) => x.aksi === "simpan_nota")).toHaveLength(1);
  });

  it("F9 never sends where the Simpan button is off: a discount that needs approval says so and nothing is sent", async () => {
    const { a, u } = await siapKasir();
    await u.type(screen.getByLabelText("Diskon nota"), "50000");
    expect((screen.getByRole("button", { name: /Proses/ }) as HTMLButtonElement).disabled).toBe(true);
    await u.keyboard("{F9}");
    expect(a.log.filter((x) => x.aksi === "simpan_nota")).toHaveLength(0);
    expect(await screen.findByText(/Diskon melewati batas bebas/)).toBeTruthy();
  });

  it("while an IME composes in the quantity cell (or the key says so) F9 does nothing", async () => {
    const { a, u } = await siapKasir();
    const q = screen.getByLabelText("Qty baris 1") as HTMLInputElement;
    await u.click(q);
    fireEvent.compositionStart(q);
    await u.keyboard("{F9}");
    expect(a.log.filter((x) => x.aksi === "simpan_nota")).toHaveLength(0);
    expect(screen.queryByText("Jumlah diubah. Periksa total, lalu tekan F9 lagi.")).toBeNull();
    fireEvent.compositionEnd(q);
    fireEvent.keyDown(window, { key: "F9", isComposing: true });
    expect(a.log.filter((x) => x.aksi === "simpan_nota")).toHaveLength(0);
  });

  it("a quantity that is not a number: F9 sends nothing, the focus stays in the cell and it says so", async () => {
    const { a, u } = await siapKasir();
    const q = screen.getByLabelText("Qty baris 1") as HTMLInputElement;
    await u.clear(q);
    await u.type(q, "abc");
    await u.keyboard("{F9}");
    expect(a.log.filter((x) => x.aksi === "simpan_nota")).toHaveLength(0);
    expect(document.activeElement).toBe(q);
    expect(q.value).toBe("abc");
    expect(await screen.findByText("Jumlah barang tidak valid.")).toBeTruthy();
    expect(q.getAttribute("aria-invalid")).toBe("true");
  });

  it("a cell that was redrawn by its own commit is forgotten: a later F9 never puts its old number back over a newer quantity", async () => {
    const { a, u } = await siapKasir();
    await u.type(screen.getByLabelText("Uang diterima"), "100");   // too little for 3 x 185.000: the save below is refused and the cart stays
    const q = screen.getByLabelText("Qty baris 1") as HTMLInputElement;
    await u.clear(q);
    await u.type(q, "3");
    await u.keyboard("{F9}");   // takes the cell's 3 (the cell is redrawn: its key is the quantity); nothing is saved yet
    await waitFor(() => expect((screen.getByLabelText("Qty baris 1") as HTMLInputElement).value).toBe("3"));
    await u.keyboard("{F9}");   // the save itself: refused, the cash is too little
    expect(a.log.filter((x) => x.aksi === "simpan_nota")).toHaveLength(0);
    await waitFor(() => expect((screen.getByLabelText("Qty baris 1") as HTMLInputElement).value).toBe("3"));
    // the quantity changes by another route, without focusing the cell: the same item added again makes the line 4
    await u.type(screen.getByRole("textbox", { name: "Cari barang" }), "hpl putih");
    await screen.findAllByRole("option", { name: /hpl putih/i });
    await u.keyboard("{Enter}");
    await waitFor(() => expect((screen.getByLabelText("Qty baris 1") as HTMLInputElement).value).toBe("4"));
    const diterima = screen.getByLabelText("Uang diterima") as HTMLInputElement;
    await u.clear(diterima);
    await u.type(diterima, "800000");
    await u.keyboard("{F9}");
    await screen.findByTestId("nomor-nota");
    const jual = a.log.filter((x) => x.aksi === "simpan_nota");
    expect(jual).toHaveLength(1);
    expect((jual[0]!.muatan.baris as { qty: string }[])[0]!.qty).toBe("4");
  });

  it("the paid amount is taken on every change: typed and F9 at once, the payload has it", async () => {
    const { a, u } = await siapKasir();
    await u.type(screen.getByLabelText("Uang diterima"), "200000");
    await u.keyboard("{F9}");
    await screen.findByTestId("nomor-nota");
    const jual = a.log.filter((x) => x.aksi === "simpan_nota");
    expect((jual[0]!.muatan.pembayaran as Record<string, unknown>[])[0]).toMatchObject({ jumlah: 185_000, uang_diterima: 200_000 });
  });
});

describe("[rev 3.56] Kasir: commas in the money boxes", () => {
  async function siapKasir() {
    const u = userEvent.setup();
    const a = await palsuMasuk("kasir@contoh.test");
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
    pasang(a, "/kasir");
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await tambah(u);
    return { a, u };
  }
  async function tambah(u: U) {
    await u.type(await screen.findByRole("textbox", { name: "Cari barang" }), "hpl putih");
    await screen.findAllByRole("option", { name: /hpl putih/i });
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
  }
  const jual = (a: AdapterPalsu) => a.log.filter((x) => x.aksi === "simpan_nota").map((x) => x.muatan as { diskon_nota: unknown; ongkir: number; pembayaran: Record<string, unknown>[] });
  const isi = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;

  it("Ongkos kirim 25,000 and Uang diterima 250,000 are read as thousands and saved so", async () => {
    const { a, u } = await siapKasir();
    await u.type(screen.getByLabelText("Ongkos kirim"), "25,000");
    await u.type(screen.getByLabelText("Uang diterima"), "250,000");
    expect(isi("Ongkos kirim")).toBe("25.000");
    expect(screen.getByTestId("total").textContent).toContain("Rp 210.000");   // 185.000 + 25.000
    expect(screen.getByTestId("kembalian").textContent).toBe("Rp 40.000");
    await u.click(screen.getByRole("button", { name: /Proses/ }));
    await screen.findByTestId("nomor-nota");
    expect(jual(a)).toHaveLength(1);
    expect(jual(a)[0]!.ongkir).toBe(25_000);
    expect(jual(a)[0]!.pembayaran[0]).toMatchObject({ jumlah: 210_000, uang_diterima: 250_000 });
  });

  it.each([["Diskon nota", "5.000,50"], ["Uang diterima", "200.000,50"]])("a red %s (%s) sends nothing, by the button or F9; corrected it saves", async (label, teks) => {
    const { a, u } = await siapKasir();
    await u.click(screen.getByLabelText(label));
    await u.paste(teks);
    await u.click(screen.getByRole("button", { name: /Proses/ }));
    expect(await screen.findByText("MUATAN_TIDAK_VALID")).toBeTruthy();
    expect(isi(label)).toBe(teks);
    expect(jual(a)).toHaveLength(0);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText(label)));
    await u.keyboard("{F9}");
    await new Promise((r) => setTimeout(r, 50));
    expect(jual(a)).toHaveLength(0);
    await u.clear(screen.getByLabelText(label));
    await u.type(screen.getByLabelText(label), teks.slice(0, -3));
    await u.keyboard("{F9}");
    await screen.findByTestId("nomor-nota");
    expect(jual(a)).toHaveLength(1);
  });

  it("F9 with the focus in Uang diterima, then the next buyer: the money boxes start empty", async () => {
    const { a, u } = await siapKasir();
    await u.type(screen.getByLabelText("Diskon nota"), "1000");
    await u.keyboard("{F4}");
    await u.keyboard("200000");
    await u.keyboard("{F9}");
    await screen.findByTestId("nomor-nota");
    expect(jual(a)).toHaveLength(1);
    await u.click(screen.getByRole("button", { name: "Kembali" }));
    await tambah(u);
    for (const l of ["Diskon nota", "Ongkos kirim", "Uang diterima"]) expect(isi(l), l).toBe("");
    expect(screen.getByTestId("kembalian").textContent).toBe("-");
  });
});

describe("Kasir: harga manual per satuan (a dialog, no longer window.prompt)", () => {
  async function siapKasir() {
    const a = await palsuMasuk("kasir@contoh.test");
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
    pasang(a, "/kasir");
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    const u = userEvent.setup();
    await u.type(await screen.findByRole("textbox", { name: "Cari barang" }), "hpl putih");
    await screen.findAllByRole("option", { name: /hpl putih/i });
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
    return { a, u };
  }

  it("typing 125000 shows 125.000, Enter sets the line's price and the saved payload carries it as harga_manual", async () => {
    const { a, u } = await siapKasir();
    const prompt = vi.spyOn(window, "prompt");
    const tombol = screen.getByTitle("Harga manual");
    await u.click(tombol);
    const kotak = within(await screen.findByRole("dialog", { name: "Harga manual" })).getByLabelText("Harga manual per satuan") as HTMLInputElement;
    expect(document.activeElement).toBe(kotak);
    expect(kotak.value).toBe("185.000");
    await u.clear(kotak);
    await u.type(kotak, "125000");
    expect(kotak.value).toBe("125.000");
    await u.keyboard("{Enter}");
    expect(screen.queryByRole("dialog", { name: "Harga manual" })).toBeNull();
    expect(prompt).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId("total").textContent).toContain("Rp 125.000"));
    expect(screen.getByTestId("harga-manual").textContent).toBe("harga manual");
    expect(screen.getByTitle("Harga manual").textContent).toBe("125.000");
    expect(document.activeElement).toBe(screen.getByTitle("Harga manual"));
    await u.type(screen.getByLabelText("Uang diterima"), "125000");
    await u.click(screen.getByRole("button", { name: /Proses/ }));
    await screen.findByTestId("nomor-nota");
    const kirim = a.log.filter((x) => x.aksi === "simpan_nota");
    expect(kirim).toHaveLength(1);
    expect((kirim[0]!.muatan.baris as Record<string, unknown>[])[0]!.harga_manual).toEqual({ harga: 125_000 });
    expect(kirim[0]!.muatan.total_tampil).toBe(125_000);
  });

  it("Escape cancels and changes nothing; the till's keys do not act while it is open; the focus returns", async () => {
    const { u } = await siapKasir();
    const tombol = screen.getByTitle("Harga manual");
    await u.click(tombol);
    const kotak = await within(await screen.findByRole("dialog", { name: "Harga manual" })).findByLabelText("Harga manual per satuan");
    await u.clear(kotak);
    await u.type(kotak, "1000");
    await u.keyboard("{F9}");
    expect(screen.getByRole("dialog", { name: "Harga manual" })).toBeTruthy();   // F9 did not save
    // the dialog's Escape is its own: the till's window handler (Escape: back to the search box) must not see it and steal the returning focus
    const jendela: string[] = [];
    const lihat = (e: KeyboardEvent) => jendela.push(e.key);
    window.addEventListener("keydown", lihat);
    await u.keyboard("{Escape}");
    window.removeEventListener("keydown", lihat);
    expect(jendela).not.toContain("Escape");
    expect(screen.queryByRole("dialog", { name: "Harga manual" })).toBeNull();
    expect(screen.getByTestId("total").textContent).toContain("Rp 185.000");
    expect(screen.queryByTestId("harga-manual")).toBeNull();
    expect(screen.queryByTestId("nomor-nota")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(tombol));
  });

  describe("a barcode scanner typing into the open box", () => {
    afterEach(() => { vi.useRealTimers(); });
    it("a burst of 8 or more digits right before Enter is not a price: the dialog stays, the text before the burst returns, a sentence says why", async () => {
      const { u } = await siapKasir();
      vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-07T03:00:00Z") });
      await u.click(screen.getByTitle("Harga manual"));
      const kotak = await within(await screen.findByRole("dialog", { name: "Harga manual" })).findByLabelText("Harga manual per satuan") as HTMLInputElement;
      await u.clear(kotak);
      await u.type(kotak, "12");
      vi.setSystemTime(new Date("2026-12-07T03:00:01Z"));          // the person is done; the scanner then types its 13 digits at once
      await u.type(kotak, "8991234567890{Enter}");
      expect(screen.getByRole("dialog", { name: "Harga manual" })).toBeTruthy();
      expect(screen.getByText("Terbaca seperti pindaian barcode. Harga tidak diubah.")).toBeTruthy();
      expect(kotak.value).toBe("12");
      expect(screen.queryByTestId("harga-manual")).toBeNull();
      expect(screen.getByTestId("total").textContent).toContain("Rp 185.000");
    });
    it("a scan that replaces a selected six-digit price is still a scan (counted by rapid changes, not digits gained)", async () => {
      const { u } = await siapKasir();
      vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-07T03:00:00Z") });
      await u.click(screen.getByTitle("Harga manual"));
      const kotak = await within(await screen.findByRole("dialog", { name: "Harga manual" })).findByLabelText("Harga manual per satuan") as HTMLInputElement;
      await u.clear(kotak);
      await u.paste("250000");
      vi.setSystemTime(new Date("2026-12-07T03:00:01Z"));
      kotak.select();                                              // as the box does on focus: the scan types over the old price
      await u.keyboard("8991234567890{Enter}");
      expect(screen.getByRole("dialog", { name: "Harga manual" })).toBeTruthy();
      expect(screen.getByText("Terbaca seperti pindaian barcode. Harga tidak diubah.")).toBeTruthy();
      expect(kotak.value).toBe("250.000");
      expect(screen.getByTestId("total").textContent).toContain("Rp 185.000");
    });
    it("8 digits scanned over the selected prefilled price are a scan too (the first scanned character replaces the selection)", async () => {
      const { u } = await siapKasir();
      vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-07T03:00:00Z") });
      await u.click(screen.getByTitle("Harga manual"));
      const kotak = await within(await screen.findByRole("dialog", { name: "Harga manual" })).findByLabelText("Harga manual per satuan") as HTMLInputElement;
      expect(kotak.value).toBe("185.000");
      kotak.select();
      await u.keyboard("12345670{Enter}");
      expect(screen.getByRole("dialog", { name: "Harga manual" })).toBeTruthy();
      expect(screen.getByText("Terbaca seperti pindaian barcode. Harga tidak diubah.")).toBeTruthy();
      expect(kotak.value).toBe("185.000");
      expect(screen.getByTestId("total").textContent).toContain("Rp 185.000");
    });
    it("typing at human speed, and a paste followed by a later Enter, still set the price", async () => {
      const { u } = await siapKasir();
      vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-07T03:00:00Z") });
      await u.click(screen.getByTitle("Harga manual"));
      const kotak = await within(await screen.findByRole("dialog", { name: "Harga manual" })).findByLabelText("Harga manual per satuan") as HTMLInputElement;
      await u.clear(kotak);
      let t = Date.now();
      for (const d of "12500000") { t += 150; vi.setSystemTime(new Date(t)); await u.keyboard(d); }
      t += 150;
      vi.setSystemTime(new Date(t));
      await u.keyboard("{Enter}");
      expect(screen.queryByRole("dialog", { name: "Harga manual" })).toBeNull();
      expect(screen.getByTitle("Harga manual").textContent).toBe("12.500.000");
      // a paste of many digits, then Enter a moment later
      await u.click(screen.getByTitle("Harga manual"));
      const k2 = await within(await screen.findByRole("dialog", { name: "Harga manual" })).findByLabelText("Harga manual per satuan") as HTMLInputElement;
      await u.clear(k2);
      await u.paste("1234567890");
      t += 500;
      vi.setSystemTime(new Date(t));
      await u.keyboard("{Enter}");
      expect(screen.getByTitle("Harga manual").textContent).toBe("1.234.567.890");
    });
  });

  it("an empty box is a cancel, and a price over the limit says the invalid-price message", async () => {
    const { u } = await siapKasir();
    await u.click(screen.getByTitle("Harga manual"));
    const kotak = await within(await screen.findByRole("dialog", { name: "Harga manual" })).findByLabelText("Harga manual per satuan");
    await u.clear(kotak);
    await u.keyboard("{Enter}");
    expect(screen.queryByTestId("harga-manual")).toBeNull();
    expect(screen.getByTestId("total").textContent).toContain("Rp 185.000");
    await u.click(screen.getByTitle("Harga manual"));
    const k2 = await within(await screen.findByRole("dialog", { name: "Harga manual" })).findByLabelText("Harga manual per satuan");
    await u.clear(k2);
    await u.paste("9000000000001");
    await new Promise((r) => setTimeout(r, 130));   // (a paste and a later Enter, not a scanner's burst)
    await u.keyboard("{Enter}");
    expect(await screen.findByText(PESAN_KODE.HARGA_TIDAK_VALID!)).toBeTruthy();
    expect(screen.getByTestId("total").textContent).toContain("Rp 185.000");
  });
});

describe("Kas harian", () => {
  it("the float and a cash-in show dots while typed and send the same numbers", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("kasir@contoh.test");
    pasang(a, "/kas");
    const modal = (await screen.findByLabelText("Modal awal (uang di laci)")) as HTMLInputElement;
    await u.type(modal, "500000");
    expect(modal.value).toBe("500.000");
    await u.click(screen.getByRole("button", { name: "Buka laci" }));
    await screen.findByText("Laci dibuka");
    expect(a.log.find((x) => x.aksi === "buka_sesi_kas")!.muatan).toMatchObject({ modal_awal: 500_000 });
    await u.click(await screen.findByRole("button", { name: "Kas masuk" }));
    const jumlah = (await screen.findByLabelText("Jumlah")) as HTMLInputElement;
    await u.type(jumlah, "20000");
    expect(jumlah.value).toBe("20.000");
    await u.type(screen.getByLabelText("Catatan kas"), "Uang receh");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(a.log.filter((x) => x.aksi === "catat_kas_masuk")).toHaveLength(1));
    expect(a.log.find((x) => x.aksi === "catat_kas_masuk")!.muatan).toMatchObject({ jumlah: 20_000 });
  });
});

describe("Pembelian: tagihan ongkir, PPN tertera", () => {
  it("shows dots while typed, leading zeros go, and empty means none", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("pemilik@contoh.test", "sandi123");
    pasang(a, "/pembelian/ongkir");
    const ppn = (await screen.findByLabelText("PPN tertera (kosong bila tidak ada)")) as HTMLInputElement;
    await u.type(ppn, "5500");
    expect(ppn.value).toBe("5.500");
    await u.type(ppn, "{Backspace}");
    expect(ppn.value).toBe("550");
    await u.clear(ppn);
    expect(ppn.value).toBe("");
    await u.type(ppn, "0007");
    expect(ppn.value).toBe("7");
    const jumlah = screen.getByLabelText("Jumlah tagihan") as HTMLInputElement;
    await u.type(jumlah, "1250000");
    expect(jumlah.value).toBe("1.250.000");
    expect(within(jumlah.closest("label")!).getByText("Jumlah tagihan")).toBeTruthy();
  });
});

describe("Kasir: the name of a held cart (a dialog, no longer window.prompt)", () => {
  async function siapKasir() {
    const a = await palsuMasuk("kasir@contoh.test");
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
    pasang(a, "/kasir");
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    const u = userEvent.setup();
    await u.type(await screen.findByRole("textbox", { name: "Cari barang" }), "hpl putih");
    await screen.findAllByRole("option", { name: /hpl putih/i });
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
    return { a, u };
  }
  const NAMA = "Nama untuk nota ditahan (mis. nama pembeli)";
  const tahanan = (a: AdapterPalsu) => a.log.filter((x) => x.aksi === "tahan_nota");
  const buka = async (u: ReturnType<typeof userEvent.setup>) => {
    await u.click(screen.getByRole("button", { name: "Tahan" }));
    const d = await screen.findByRole("dialog", { name: "Nama nota ditahan" });
    return { d, kotak: within(d).getByLabelText(NAMA) as HTMLInputElement };
  };

  it("a modal box with the prompt's label: typing a name and Enter holds the cart with the same payload; no window.prompt", async () => {
    const { a, u } = await siapKasir();
    const prompt = vi.spyOn(window, "prompt");
    const { d, kotak } = await buka(u);
    expect(d.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(kotak);
    expect(kotak.value).toBe("");
    expect(screen.getByRole("region", { name: "Keranjang" }).closest("[inert]")).not.toBeNull();
    await u.keyboard("{F9}");                       // the till's keys do not act while it is open
    expect(screen.getByRole("dialog", { name: "Nama nota ditahan" })).toBeTruthy();
    expect(a.log.filter((x) => x.aksi === "simpan_nota")).toHaveLength(0);
    await u.click(kotak);
    await u.paste("  Pak Contoh ");               // a paste is one change; typing 13 letters in a flash would look like a scanner
    await u.keyboard("{Enter}");
    await waitFor(() => expect(tahanan(a)).toHaveLength(1));
    expect(prompt).not.toHaveBeenCalled();
    const m = tahanan(a)[0]!.muatan as Record<string, unknown>;
    expect(m.versi).toBe(1);
    expect(m.nama_tahan).toBe("Pak Contoh");
    expect((m.keranjang as Record<string, unknown>).versi).toBeUndefined();
    expect(Object.keys(m).sort()).toEqual(["keranjang", "nama_tahan", "versi"]);
    await waitFor(() => expect(screen.queryAllByTestId("baris-keranjang")).toHaveLength(0));
    expect(await screen.findByText("Nota ditahan: Pak Contoh")).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Nama nota ditahan" })).toBeNull();
  });

  it("the name is cut to 40 letters; Escape and Batal cancel as a cancelled prompt did (nothing sent, the cart stays, the focus returns); an empty name holds nothing", async () => {
    const { a, u } = await siapKasir();
    const tombol = screen.getByRole("button", { name: "Tahan" });
    let { kotak } = await buka(u);
    await u.type(kotak, "x");
    const jendela: string[] = [];
    const lihat = (e: KeyboardEvent) => jendela.push(e.key);
    window.addEventListener("keydown", lihat);
    await u.keyboard("{Escape}");
    window.removeEventListener("keydown", lihat);
    expect(jendela).not.toContain("Escape");   // the till's window handler must not also see the dialog's Escape (it would take the returning focus)
    expect(screen.queryByRole("dialog", { name: "Nama nota ditahan" })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(tombol));
    ({ kotak } = await buka(u));
    await u.click(screen.getByRole("button", { name: "Batal" }));
    expect(screen.queryByRole("dialog", { name: "Nama nota ditahan" })).toBeNull();
    ({ kotak } = await buka(u));
    await u.type(kotak, "   {Enter}");
    expect(screen.queryByRole("dialog", { name: "Nama nota ditahan" })).toBeNull();
    expect(tahanan(a)).toHaveLength(0);
    expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1);
    ({ kotak } = await buka(u));
    await u.paste("N".repeat(50));
    await new Promise((r) => setTimeout(r, 20));
    await u.keyboard("{Enter}");
    await waitFor(() => expect(tahanan(a)).toHaveLength(1));
    expect((tahanan(a)[0]!.muatan as { nama_tahan: string }).nama_tahan).toBe("N".repeat(40));
  });

  it("a barcode scan typed into the open box does not hold the cart", async () => {
    const { a, u } = await siapKasir();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-07T03:00:00Z") });
    try {
      const { kotak } = await buka(u);
      await u.type(kotak, "Pak");
      vi.setSystemTime(new Date("2026-12-07T03:00:01Z"));
      await u.type(kotak, "8991234567890{Enter}");
      expect(screen.getByRole("dialog", { name: "Nama nota ditahan" })).toBeTruthy();
      expect(screen.getByText("Terbaca seperti pindaian barcode. Nota tidak ditahan.")).toBeTruthy();
      expect(kotak.value).toBe("Pak");
      expect(tahanan(a)).toHaveLength(0);
    } finally { vi.useRealTimers(); }
  });
});

describe("Kasir: holding a cart twice", () => {
  it("while the hold is on its way, Tahan does nothing; the cart is held once", async () => {
    const a = await palsuMasuk("kasir@contoh.test");
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
    pasang(a, "/kasir");
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    const u = userEvent.setup();
    await u.type(await screen.findByRole("textbox", { name: "Cari barang" }), "hpl putih");
    await screen.findAllByRole("option", { name: /hpl putih/i });
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
    const asli = a.aksiSekali.bind(a);
    let lepas: () => void = () => {};
    const gerbang = new Promise<void>((r) => { lepas = r; });
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "tahan_nota") await gerbang;
      return asli(ak, toko, kunci, muatan);
    });
    await u.click(screen.getByRole("button", { name: "Tahan" }));
    const kotak = within(await screen.findByRole("dialog", { name: "Nama nota ditahan" })).getByLabelText("Nama untuk nota ditahan (mis. nama pembeli)");
    await u.click(kotak);
    await u.paste("Pak Contoh");
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Nama nota ditahan" })).toBeNull());
    // the send is waiting: a second press opens nothing
    await u.click(screen.getByRole("button", { name: "Tahan" }));
    expect(screen.queryByRole("dialog", { name: "Nama nota ditahan" })).toBeNull();
    lepas();
    await waitFor(() => expect(screen.queryAllByTestId("baris-keranjang")).toHaveLength(0));
    expect(a.log.filter((x) => x.aksi === "tahan_nota")).toHaveLength(1);
  });
});

describe("Kasir: the Simpan button follows the same quantity rule as F9", () => {
  async function siapKasir() {
    const u = userEvent.setup();
    const a = await palsuMasuk("kasir@contoh.test");
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
    pasang(a, "/kasir");
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await u.type(await screen.findByRole("textbox", { name: "Cari barang" }), "hpl putih");
    await screen.findAllByRole("option", { name: /hpl putih/i });
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
    return { a, u };
  }

  it("a number that is not a quantity in the cell, then a click on Simpan: nothing is sent and the screen says why", async () => {
    const { a, u } = await siapKasir();
    const q = screen.getByLabelText("Qty baris 1") as HTMLInputElement;
    await u.clear(q);
    await u.type(q, "0");
    await u.click(screen.getByRole("button", { name: /Proses/ }));
    expect(await screen.findByText("Jumlah barang tidak valid; jumlah lama dikembalikan. Periksa, lalu tekan Proses lagi.")).toBeTruthy();
    expect(a.log.filter((x) => x.aksi === "simpan_nota")).toHaveLength(0);
  });

  it("a double-click on Simpan after a changed quantity: the second click of the pair does not save either", async () => {
    const { a, u } = await siapKasir();
    const q = screen.getByLabelText("Qty baris 1") as HTMLInputElement;
    await u.clear(q);
    await u.type(q, "3");
    await u.dblClick(screen.getByRole("button", { name: /Proses/ }));
    expect(await screen.findByText("Jumlah diubah. Periksa total, lalu tekan Proses lagi.")).toBeTruthy();
    expect(a.log.filter((x) => x.aksi === "simpan_nota")).toHaveLength(0);
    await u.click(screen.getByRole("button", { name: /Proses/ }));
    await screen.findByTestId("nomor-nota");
    expect(a.log.filter((x) => x.aksi === "simpan_nota")).toHaveLength(1);
  });

  it("an IME still composing in the cell when Simpan is pressed: the quantity the blur takes is shown first, not saved by that click", async () => {
    const { a } = await siapKasir();
    const q = screen.getByLabelText("Qty baris 1") as HTMLInputElement;
    const tombol = screen.getByRole("button", { name: /Proses/ });
    q.focus();
    fireEvent.compositionStart(q);
    fireEvent.change(q, { target: { value: "3" } });
    fireEvent.pointerDown(tombol);
    fireEvent.mouseDown(tombol);
    fireEvent.compositionEnd(q);
    act(() => { tombol.focus(); });
    fireEvent.mouseUp(tombol);
    fireEvent.click(tombol, { detail: 1 });
    expect(await screen.findByText("Jumlah diubah. Periksa total, lalu tekan Proses lagi.")).toBeTruthy();
    expect(a.log.filter((x) => x.aksi === "simpan_nota")).toHaveLength(0);
    await waitFor(() => expect(screen.getByTestId("total").textContent).toContain("Rp 555.000"));
  });

  it("a press on Simpan while it is off (approval needed) does not ask for a second press", async () => {
    const { a, u } = await siapKasir();
    await u.type(screen.getByLabelText("Diskon nota"), "50000");
    const q = screen.getByLabelText("Qty baris 1") as HTMLInputElement;
    await u.clear(q);
    await u.type(q, "3");
    const tombol = screen.getByRole("button", { name: /Proses/ }) as HTMLButtonElement;
    expect(tombol.disabled).toBe(true);
    fireEvent.pointerDown(tombol);
    expect(screen.queryByText("Jumlah diubah. Periksa total, lalu tekan Proses lagi.")).toBeNull();
    expect(a.log.filter((x) => x.aksi === "simpan_nota")).toHaveLength(0);
  });

  it("a changed quantity, then a click on Simpan: the first click only takes it (new total, a message); the next click saves it", async () => {
    const { a, u } = await siapKasir();
    const q = screen.getByLabelText("Qty baris 1") as HTMLInputElement;
    await u.clear(q);
    await u.type(q, "3");
    await u.click(screen.getByRole("button", { name: /Proses/ }));
    expect(await screen.findByText("Jumlah diubah. Periksa total, lalu tekan Proses lagi.")).toBeTruthy();
    expect(a.log.filter((x) => x.aksi === "simpan_nota")).toHaveLength(0);
    await waitFor(() => expect(screen.getByTestId("total").textContent).toContain("Rp 555.000"));
    await u.click(screen.getByRole("button", { name: /Proses/ }));
    await screen.findByTestId("nomor-nota");
    const jual = a.log.filter((x) => x.aksi === "simpan_nota");
    expect(jual).toHaveLength(1);
    expect((jual[0]!.muatan.baris as { qty: string }[])[0]!.qty).toBe("3");
    expect((jual[0]!.muatan.pembayaran as { jumlah: number }[])[0]!.jumlah).toBe(555_000);   // 3 x 185.000
  });

  it("a press on Simpan that is let go elsewhere does not swallow the next click", async () => {
    const { a, u } = await siapKasir();
    const q = screen.getByLabelText("Qty baris 1") as HTMLInputElement;
    await u.clear(q);
    await u.type(q, "3");
    const tombol = screen.getByRole("button", { name: /Proses/ });
    await u.pointer([{ keys: "[MouseLeft>]", target: tombol }, { target: document.body }, { keys: "[/MouseLeft]" }]);
    expect(a.log.filter((x) => x.aksi === "simpan_nota")).toHaveLength(0);
    await waitFor(() => expect(screen.getByTestId("total").textContent).toContain("Rp 555.000"));
    await u.click(screen.getByRole("button", { name: /Proses/ }));
    await screen.findByTestId("nomor-nota");
    expect(a.log.filter((x) => x.aksi === "simpan_nota")).toHaveLength(1);
  });
});

describe("Kasir: the focus given back after a dialog does not pull the cashier out of another box", () => {
  it("the Tahan dialog is cancelled and the quantity cell is focused at once: the cell keeps the focus and what is typed", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("kasir@contoh.test");
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
    pasang(a, "/kasir");
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await u.type(await screen.findByRole("textbox", { name: "Cari barang" }), "hpl putih");
    await screen.findAllByRole("option", { name: /hpl putih/i });
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
    await u.click(screen.getByRole("button", { name: "Tahan" }));
    const dialog = await screen.findByRole("dialog");
    // cancelled and the cell focused in the same turn, before the timer that gives the focus back has run
    fireEvent.click(within(dialog).getByRole("button", { name: "Batal" }));
    const q = screen.getByLabelText("Qty baris 1") as HTMLInputElement;
    act(() => { q.focus(); });
    await new Promise((r) => setTimeout(r, 60));
    expect(document.activeElement).toBe(q);
    await u.clear(q);
    await u.type(q, "7");
    expect(q.value).toBe("7");
  });
});
