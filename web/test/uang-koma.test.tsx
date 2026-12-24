// [rev 3.56] What an amount typed or pasted into a money box means: every readable and unreadable form of the rule, key by key and as a whole,
// in the box itself and on Kas harian (Kas keluar). A text with a comma is never rewritten while it is typed: "50.000,00" is 50.000, not
// 5.000.000. Also the boxes that use KotakUang directly (harga manual, biaya per satuan). Every name and number is invented.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { MemoryRouter } from "react-router";
import { PESAN_KODE } from "@pos/kontrak";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { kelompokRibuan } from "../src/data/uang-ketik.ts";
import { uangMasukan } from "../src/data/waktu.ts";
import { KotakUang } from "../src/komponen/KotakUang.tsx";
import { adaUangSalah, fokusUangSalah, InputUang } from "../src/komponen/umum.tsx";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, palsuMasuk } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
const MERAH = "Angka tidak terbaca. Tulis angka saja, misalnya 50000.";

/** the text, the amount, and what the box shows after it is left */
const TERBACA: [string, number, string][] = [
  ["50000", 50_000, "50.000"], ["50.000", 50_000, "50.000"], ["1.250.000", 1_250_000, "1.250.000"],
  ["50,000", 50_000, "50.000"], ["2,000,000", 2_000_000, "2.000.000"],
  ["1 250 000", 1_250_000, "1.250.000"],
  ["50.000,00", 50_000, "50.000"], ["50000,00", 50_000, "50.000"], ["1.250,", 1_250, "1.250"], ["1.250.000,0", 1_250_000, "1.250.000"],
  ["50,000.00", 50_000, "50.000"], ["2,000,000.0", 2_000_000, "2.000.000"],
  ["2,", 2, "2"], ["2,000,", 2_000, "2.000"],
];
const TAK_TERBACA = ["50,00", "250,0", "2,00", "1,5", "2.000,000", "50.5", "50.00", "50000.00", "-5000", "50rb", "1,25,000", "1.25.000", "50.000,50", "50,000,00", "50,000.5"];
const CARA = ["key by key", "pasted"] as const;
const isikan = async (u: U, el: HTMLElement, teks: string, cara: (typeof CARA)[number]) => {
  await u.click(el);
  if (cara === "pasted") await u.paste(teks); else await u.keyboard(teks);
};
const semua = <T,>(daftar: readonly T[]) => CARA.flatMap((c) => daftar.map((d) => [c, d] as const));

/** What the box shows before it is left: without a comma the amount with dots; with one the text as typed (digits typed before the comma or dot have their dots). */
const saatDiketik = (cara: string, teks: string, tampil: string): string =>
  !/[.,]\d{0,2}$/.test(teks) && !teks.includes(",") ? tampil : cara === "pasted" ? teks : teks.replace(/^\d{4,}/, kelompokRibuan);

let terakhir: number | null = -1;
function Kotak({ awal = 0 }: { awal?: number }) {
  const [n, setN] = useState(awal);
  terakhir = n;
  return <><InputUang id="uji" label="Jumlah uji" nilai={n} ubah={setN} /><button>lain</button></>;
}
const kotak = (label = "Jumlah uji") => screen.getByLabelText(label) as HTMLInputElement;
const merah = (label?: string) => [kotak(label).className.includes("border-red-500"), kotak(label).getAttribute("aria-invalid") === "true", screen.queryByText(MERAH) !== null];

describe("InputUang: readable amounts", () => {
  it.each(semua(TERBACA))("%s: %j", async (cara, [teks, n, tampil]) => {
    const u = userEvent.setup(); render(<Kotak />);
    await isikan(u, kotak(), teks, cara);
    expect(uangMasukan(teks)).toBe(n);
    expect(terakhir).toBe(n);
    expect(kotak().value).toBe(saatDiketik(cara, teks, tampil));
    expect(adaUangSalah()).toBe(false);
    await u.click(screen.getByRole("button", { name: "lain" }));
    expect(kotak().value).toBe(tampil);
    expect(terakhir).toBe(n);
    expect(merah()).toEqual([false, false, false]);
  });
});

describe("InputUang: unreadable on purpose", () => {
  it.each(semua(TAK_TERBACA))("%s: %s", async (cara, teks) => {
    const u = userEvent.setup(); render(<Kotak />);
    await isikan(u, kotak(), teks, cara);
    expect(uangMasukan(teks)).toBeNull();
    expect(kotak().value).toBe(saatDiketik(cara, teks, teks));
    expect(adaUangSalah()).toBe(true);
    await u.click(screen.getByRole("button", { name: "lain" }));
    expect(kotak().value).toBe(saatDiketik(cara, teks, teks));
    expect(merah()).toEqual([true, true, true]);
    expect(adaUangSalah()).toBe(true);
    await u.clear(kotak());
    expect(merah()).toEqual([false, false, false]);
    expect(adaUangSalah()).toBe(false);
    expect(terakhir).toBe(0);
  });
});

describe("InputUang: while an amount is being typed", () => {
  it.each(["50.000", "50,000", "1,250,000.00"])("%s: no red on the way, although a save is held back where the text means nothing yet", async (teks) => {
    const u = userEvent.setup(); render(<Kotak />);
    await u.click(kotak());
    for (const [i, ch] of [...teks].entries()) {
      await u.keyboard(ch);
      expect(merah(), teks.slice(0, i + 1)).toEqual([false, false, false]);
      expect(adaUangSalah(), teks.slice(0, i + 1)).toBe(uangMasukan(teks.slice(0, i + 1)) === null);
    }
  });

  it("a save refused with the focus still in such a box turns it red (F9 does not leave the box)", async () => {
    const u = userEvent.setup(); render(<Kotak />);
    await u.type(kotak(), "50,00");
    expect(merah()).toEqual([false, false, false]);
    fokusUangSalah();
    await waitFor(() => expect(merah()).toEqual([true, true, true]));
    expect(document.activeElement).toBe(kotak());
  });

  it("a comma typed into, and taken out of, a formatted amount: the caret stays where the person works", async () => {
    const u = userEvent.setup(); render(<Kotak awal={1_250_000} />);
    kotak().focus();
    kotak().setSelectionRange(5, 5);   // "1.250|.000"
    await u.keyboard(",");
    expect(kotak().value).toBe("1.250,.000");
    expect(kotak().selectionStart).toBe(6);
    await u.keyboard("{Backspace}");
    expect(kotak().value).toBe("1.250.000");
    expect(kotak().selectionStart).toBe(5);
    expect(terakhir).toBe(1_250_000);
    await u.keyboard("7");
    expect(kotak().value).toBe("12.507.000");
    expect(kotak().selectionStart).toBe(6);
  });

  it("50.00 pasted over a selected 50.000 is judged as pasted, not as a digit taken out of it", async () => {
    const u = userEvent.setup(); render(<Kotak awal={50_000} />);
    kotak().focus();
    kotak().select();
    await u.paste("50.00");
    expect(kotak().value).toBe("50.00");
    expect(adaUangSalah()).toBe(true);
  });
});

describe("InputUang with bolehKosong: empty means nothing typed", () => {
  function KotakKosong({ ubah }: { ubah: (n: number | null) => void }) {
    const [n, setN] = useState<number | null>(null);
    return <><InputUang bolehKosong id="uji" label="Jumlah uji" nilai={n} ubah={(x) => { setN(x); ubah(x); }} /><button>lain</button></>;
  }
  it("hands up null for an empty box and 0 for a typed 0, which stays visible; the rule for commas is the same", async () => {
    const u = userEvent.setup(); const ubah = vi.fn(); render(<KotakKosong ubah={ubah} />);
    await u.type(kotak(), "0");
    await u.click(screen.getByRole("button", { name: "lain" }));
    expect([kotak().value, ubah.mock.lastCall]).toEqual(["0", [0]]);
    await u.clear(kotak());
    await u.click(screen.getByRole("button", { name: "lain" }));
    expect([kotak().value, ubah.mock.lastCall]).toEqual(["", [null]]);
    await u.type(kotak(), "50.000,00");
    await u.click(screen.getByRole("button", { name: "lain" }));
    expect([kotak().value, ubah.mock.lastCall]).toEqual(["50.000", [50_000]]);
  });
});

describe("InputUang: ketik tells the screen about every change the person makes", () => {
  function KotakKetik({ ketik }: { ketik: (terbaca: boolean) => void }) {
    const [n, setN] = useState(1_000_000);
    return <><InputUang id="uji" label="Jumlah uji" nilai={n} ubah={setN} ketik={ketik} /><button>lain</button></>;
  }
  it("readable and unreadable text are both told, a paste over everything too; the dots put in on leaving are not", async () => {
    const u = userEvent.setup(); const ketik = vi.fn(); render(<KotakKetik ketik={ketik} />);
    await u.click(kotak());
    await u.keyboard("{Control>}a{/Control}");
    await u.paste("500rb");
    expect(ketik.mock.calls).toEqual([[false]]);
    await u.keyboard("{Control>}a{/Control}");
    await u.paste("500,000");
    expect(ketik.mock.calls).toEqual([[false], [true]]);
    await u.click(screen.getByRole("button", { name: "lain" }));
    expect(kotak().value).toBe("500.000");
    expect(ketik.mock.calls).toEqual([[false], [true]]);
  });
});

async function layar(jalur: string, email = "kasir@contoh.test") {
  const u = userEvent.setup();
  const a = await palsuMasuk(email);
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 5_000_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  render(<MemoryRouter initialEntries={[jalur]}><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
  return { a, u };
}

describe("Kas harian: Kas masuk", () => {
  const kiriman = (a: AdapterPalsu) => a.log.filter((l) => l.aksi === "catat_kas_masuk").map((l) => (l.muatan as { jumlah: number }).jumlah);
  const buka = async () => {
    const x = await layar("/kas");
    await x.u.click(await screen.findByRole("button", { name: "Kas masuk" }));
    await x.u.type(kotak("Catatan kas"), "Uang receh");
    return x;
  };
  it.each(semua(TERBACA))("%s: %j is what is sent", async (cara, [teks, n]) => {
    const { a, u } = await buka();
    await isikan(u, kotak("Jumlah"), teks, cara);
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(kiriman(a)).toEqual([n]));
  });
  it.each(semua(TAK_TERBACA))("%s: %s sends nothing until it is corrected", async (cara, teks) => {
    const { a, u } = await buka();
    await isikan(u, kotak("Jumlah"), teks, cara);
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    // (text that never held an amount, such as "-5000", is stopped by the form itself: "Isi jumlah")
    await waitFor(() => expect(screen.queryByText("MUATAN_TIDAK_VALID") ?? screen.queryByText("Isi jumlah")).not.toBeNull());
    expect(kotak("Jumlah").value).toBe(saatDiketik(cara, teks, teks));
    expect(merah("Jumlah")).toEqual([true, true, true]);
    expect(kiriman(a)).toEqual([]);
    await u.clear(kotak("Jumlah"));
    await u.type(kotak("Jumlah"), "7500");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(kiriman(a)).toEqual([7_500]));
  });
});

describe("a box that uses KotakUang directly", () => {
  let teksKini = "";
  function Langsung({ onKeyDown }: { onKeyDown?: (teks: string) => void }) {
    const [t, setT] = useState("");
    teksKini = t;
    return <><KotakUang aria-label="Jumlah uji" value={t} onTeks={setT} onKeyDown={onKeyDown ? (e) => { if (e.key === "Enter") onKeyDown(t); } : undefined} /><button>lain</button></>;
  }
  it.each(semua(TERBACA))("%s: %j is shown and handed up with dots once the box is left", async (cara, [teks, n, tampil]) => {
    const u = userEvent.setup(); render(<Langsung />);
    await isikan(u, kotak(), teks, cara);
    expect(kotak().value).toBe(saatDiketik(cara, teks, tampil));
    expect(uangMasukan(teksKini)).toBe(n);
    await u.click(screen.getByRole("button", { name: "lain" }));
    expect([kotak().value, teksKini]).toEqual([tampil, tampil]);
  });
  it.each(semua(TAK_TERBACA.filter((t) => /[^0-9.]/.test(t))))("%s: %s stays as typed, red", async (cara, teks) => {
    const u = userEvent.setup(); render(<Langsung />);
    await isikan(u, kotak(), teks, cara);
    await u.click(screen.getByRole("button", { name: "lain" }));
    expect([kotak().value, kotak().getAttribute("aria-invalid")]).toEqual([teks, "true"]);
    await u.clear(kotak());
    expect(kotak().getAttribute("aria-invalid")).toBeNull();
  });
  it("a screen that acts on Enter sees the amount with dots, as after leaving the box", async () => {
    const u = userEvent.setup(); const enter = vi.fn(); render(<Langsung onKeyDown={enter} />);
    await u.type(kotak(), "50.000,00{Enter}");
    expect(enter.mock.calls).toEqual([["50.000"]]);
    await u.clear(kotak());
    await u.type(kotak(), "1,5{Enter}");
    expect(enter.mock.lastCall).toEqual(["1,5"]);
  });
});

describe("Kasir: harga manual", () => {
  afterEach(() => { vi.useRealTimers(); });
  const buka = async () => {
    const x = await layar("/kasir");
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await x.u.type(await screen.findByRole("textbox", { name: "Cari barang" }), "hpl putih");
    await screen.findAllByRole("option", { name: /hpl putih/i });
    await x.u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
    await x.u.click(screen.getByTitle("Harga manual"));
    const k = await within(await screen.findByRole("dialog", { name: "Harga manual" })).findByLabelText("Harga manual per satuan") as HTMLInputElement;
    await x.u.clear(k);
    // the clock stands still while typing and moves on before the next key: many keys right before Enter would be taken for a barcode scan
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-07T03:00:00Z") });
    const ketik = async (teks: string) => { await x.u.type(k, teks); vi.setSystemTime(new Date("2026-12-07T03:00:02Z")); };
    return { ...x, k, ketik };
  };
  it.each([["125,000", "Enter"], ["125,000", "Pakai harga"], ["125.000,00", "Enter"], ["125.000,00", "Pakai harga"], ["125,000.00", "Enter"], ["125000,", "Enter"]])("%s typed, then %s: the price is Rp 125.000", async (teks, cara) => {
    const { u, ketik } = await buka();
    await ketik(teks);
    if (cara === "Enter") await u.keyboard("{Enter}"); else await u.click(screen.getByRole("button", { name: cara }));
    await waitFor(() => expect(screen.getByTitle("Harga manual").textContent).toBe("125.000"));
    expect(screen.getByTestId("total").textContent).toContain("Rp 125.000");
  });
  it.each([["1,5"], ["125,00"], ["2.000,000"]])("%s is not a price: the line keeps its own", async (teks) => {
    const { u, ketik } = await buka();
    await ketik(teks);
    await u.keyboard("{Enter}");
    expect(await screen.findByText(PESAN_KODE.HARGA_TIDAK_VALID!)).toBeTruthy();
    expect(screen.getByTestId("total").textContent).toContain("Rp 185.000");
  });
  // [rev 3.56] the till reads the box's text as the box itself does (uangMasukan): a dot in the wrong place is never taken away quietly
  // "50.5" and "125.000.00" can still become 50.500 and 125.000.000 (not red yet); "1.25.000" cannot become an amount any more (red at once)
  it.each([["50.5", "50.5", null], ["125000.00", "125.000.00", null], ["1.25.000", "1.25.000", "true"]])("%s typed: the dot stays (the box shows %s) and it is no price: the line keeps its own", async (teks, tampil, merah) => {
    const { u, k, ketik } = await buka();
    await ketik(teks);
    expect(k.value).toBe(tampil);
    expect(k.getAttribute("aria-invalid")).toBe(merah);
    await u.keyboard("{Enter}");
    expect(await screen.findByText(PESAN_KODE.HARGA_TIDAK_VALID!)).toBeTruthy();
    expect(screen.getByTestId("total").textContent).toContain("Rp 185.000");
  });
  it("a price typed with its dots key by key is taken, and is not red on the way", async () => {
    const { u, k, ketik } = await buka();
    await ketik("1.250.00");
    expect([k.value, k.getAttribute("aria-invalid")]).toEqual(["1.250.00", null]);
    await ketik("0");
    expect([k.value, k.getAttribute("aria-invalid")]).toEqual(["1.250.000", null]);
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getByTitle("Harga manual").textContent).toBe("1.250.000"));
  });
  it("a half-typed price is no price, and text without a digit is neither a price nor a price of 0", async () => {
    for (const teks of ["50.00", "Rp"]) {
      const { u, ketik } = await buka();
      await ketik(teks);
      await u.keyboard("{Enter}");
      expect(await screen.findByText(PESAN_KODE.HARGA_TIDAK_VALID!)).toBeTruthy();
      expect(screen.getByTestId("total").textContent).toContain("Rp 185.000");
      cleanup();
    }
  });
});

describe("Penyesuaian stok: biaya per satuan", () => {
  it.each([["1,5", null], ["120.000,50", null], ["120.000,00", 120_000], ["120,000", 120_000]])("%s typed: read as %s (null: refused on the device, and red)", async (teks, biaya) => {
    const { a, u } = await layar("/stok/penyesuaian", "pemilik@contoh.test");
    await u.type(await screen.findByRole("textbox", { name: "Cari barang" }), "lem-0001");
    await screen.findAllByRole("option");
    await u.keyboard("{Enter}");
    await screen.findByRole("group", { name: "Barang dipilih" });
    await u.type(kotak("Jumlah"), "2");
    await u.type(kotak("Alasan penyesuaian"), "Barang temuan di gudang");
    await u.type(kotak("Biaya per satuan"), teks);
    await u.click(screen.getByRole("button", { name: "Minta persetujuan" }));
    if (biaya === null) {
      expect(await screen.findByText("Biaya per satuan harus berupa angka rupiah")).toBeTruthy();
      expect([kotak("Biaya per satuan").value, kotak("Biaya per satuan").getAttribute("aria-invalid")]).toEqual([teks, "true"]);
      expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
      expect(a.log.filter((l) => l.aksi === "minta_persetujuan")).toEqual([]);
    } else {
      expect(await screen.findByRole("dialog", { name: "Persetujuan" })).toBeTruthy();
      expect(kotak("Biaya per satuan").value).toBe("120.000");
    }
  });
});
