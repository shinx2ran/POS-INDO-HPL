// The quick list of held carts inside Kasir: a "Ditahan" button (with the count, key F8) opens the dialog "Nota ditahan" over Kasir; its
// Lanjutkan is the same code path as the Ditahan screen's (komponen/DaftarDitahan.tsx) and hands the cart to Kasir's own loader.
// Every name and number is invented.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { type BarangPalsu, id, milli } from "../src/data/palsu-dasar.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, TOKO2, tahanDengan } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;

function Lokasi() {
  const l = useLocation();
  return <output data-testid="lokasi">{l.pathname}{l.search}</output>;
}
function pasang(a: AdapterPalsu, awal = "/kasir") {
  return render(
    <MemoryRouter initialEntries={[awal]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
      <Lokasi />
    </MemoryRouter>,
  );
}
async function masuk() {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("kasir@contoh.test", "sandi123");
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}
const lokasi = () => screen.getByTestId("lokasi").textContent;
const kotakCari = () => screen.getByRole("textbox", { name: "Cari barang" });
const tombolDitahan = () => screen.getByRole("button", { name: /^Ditahan/ }) as HTMLButtonElement;
const dialogDitahan = () => screen.findByRole("dialog", { name: "Nota ditahan" });
const lanjutkanLog = (a: AdapterPalsu) => a.log.filter((x) => x.aksi === "lanjutkan_nota_ditahan");
const baris = () => screen.queryAllByTestId("baris-keranjang");
const PESAN_ISI = "Keranjang masih berisi. Proses, tahan atau kosongkan dulu.";

async function tambah(u: U, teks: string, jumlah: number) {
  await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  await u.type(kotakCari(), teks);
  await screen.findAllByRole("option", { name: new RegExp(teks, "i") });
  await u.keyboard("{Enter}");
  await waitFor(() => expect(baris()).toHaveLength(jumlah));
}
/** Holds the cart of `teks` (one line each) under `nama` and waits until Kasir is empty again. */
async function tahanKeranjang(u: U, a: AdapterPalsu, nama: string, ...teks: string[]) {
  const sebelum = a.log.filter((x) => x.aksi === "tahan_nota").length;
  for (const [i, t] of teks.entries()) await tambah(u, t, i + 1);
  await tahanDengan(u, nama);
  await waitFor(() => expect(a.log.filter((x) => x.aksi === "tahan_nota")).toHaveLength(sebelum + 1));
  await waitFor(() => expect(baris()).toHaveLength(0));
}
async function bukaDialog(u: U) {
  await u.click(tombolDitahan());
  return dialogDitahan();
}
/** Delays the answer of one action until `lepas()`. */
function tahanJawaban(a: AdapterPalsu, aksi: string) {
  let lepas!: () => void;
  const tahanan = new Promise<void>((r) => { lepas = r; });
  const asli = a.aksiSekali.bind(a);
  a.aksiSekali = async (...x) => {
    if (x[0] === aksi) await tahanan;
    return asli(...x);
  };
  return lepas;
}

beforeEach(() => { pengaturanKirim.opsi = { jeda: [0, 0, 0], acak: () => 0 }; });
afterEach(() => { vi.restoreAllMocks(); pengaturanKirim.opsi = {}; });

describe("the Ditahan button of Kasir", () => {
  it("shows the plain label with nothing held, the count after Tahan, and the count again after a second one", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    pasang(a);
    await screen.findByRole("textbox", { name: "Cari barang" });
    await waitFor(() => expect(tombolDitahan().textContent).toBe("Ditahan (F8)"));
    await tahanKeranjang(u, a, "Pak Contoh", "lem");
    await waitFor(() => expect(tombolDitahan().textContent).toBe("Ditahan (1) (F8)"));
    await tahanKeranjang(u, a, "Bu Contoh", "hpl putih");
    await waitFor(() => expect(tombolDitahan().textContent).toBe("Ditahan (2) (F8)"));
  }, 40_000);

  it("a failed count read shows the plain label and no error in Kasir; the dialog says so when it is opened", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    await a.aksiSekali("tahan_nota", CV, kunciBaru(), { versi: 1, nama_tahan: "Pak Contoh", keranjang: { baris: [] } });
    const asli = a.notaDitahan.bind(a);
    const baca = vi.spyOn(a, "notaDitahan").mockRejectedValue(new GalatTransport("Failed to fetch"));
    pasang(a);
    await screen.findByRole("textbox", { name: "Cari barang" });
    await waitFor(() => expect(baca).toHaveBeenCalled());
    expect(tombolDitahan().textContent).toBe("Ditahan (F8)");
    expect(screen.queryByText("Tidak ada koneksi")).toBeNull();
    const d = await bukaDialog(u);
    expect(await within(d).findByText("Tidak ada koneksi")).toBeTruthy();
    baca.mockImplementation(asli);   // the connection is back: the dialog reads again when it is opened again
    await u.click(within(d).getByRole("button", { name: "Tutup" }));
    const d2 = await bukaDialog(u);
    expect(await within(d2).findByText("Pak Contoh")).toBeTruthy();
    expect(within(d2).queryByText("Tidak ada koneksi")).toBeNull();
  }, 40_000);

  it("F8 opens the dialog (name, time, N baris, Lanjutkan only, no Buang); Tutup and Escape close it; the empty state and the link to the full list", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    pasang(a);
    await screen.findByRole("textbox", { name: "Cari barang" });
    await u.keyboard("{F8}");
    let d = await dialogDitahan();
    expect(await within(d).findByText("Tidak ada nota ditahan")).toBeTruthy();
    expect(within(d).queryByRole("button", { name: "Lanjutkan" })).toBeNull();
    await u.click(within(d).getByRole("button", { name: "Tutup" }));
    expect(screen.queryByRole("dialog", { name: "Nota ditahan" })).toBeNull();
    await tahanKeranjang(u, a, "Pak Contoh", "lem", "hpl putih");
    await u.keyboard("{F8}");
    d = await dialogDitahan();
    expect(await within(d).findByText("Pak Contoh")).toBeTruthy();
    expect(within(d).getByText(/· 2 baris$/)).toBeTruthy();
    expect(within(d).getAllByRole("button", { name: "Lanjutkan" })).toHaveLength(1);
    expect(within(d).queryByRole("button", { name: "Buang" })).toBeNull();
    await u.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Nota ditahan" })).toBeNull();
    expect(lokasi()).toBe("/kasir");
    await u.click(tombolDitahan());
    d = await dialogDitahan();
    await u.click(within(d).getByRole("button", { name: "Buka daftar lengkap" }));
    await waitFor(() => expect(lokasi()).toBe("/ditahan"));
    expect(await screen.findByRole("button", { name: "Buang" })).toBeTruthy();   // the full list still has Buang
  }, 40_000);

  it("is off in a Koreksi and in the paper-nota mode, and while a save is on its way; F8 does nothing there", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    pasang(a);
    await screen.findByRole("textbox", { name: "Cari barang" });
    // paper nota
    await u.click(screen.getByRole("button", { name: "Nota kertas" }));
    await screen.findByRole("region", { name: "Mode nota kertas" });
    expect(tombolDitahan().disabled).toBe(true);
    await u.keyboard("{F8}");
    expect(screen.queryByRole("dialog", { name: "Nota ditahan" })).toBeNull();
    await u.click(screen.getByRole("button", { name: "Batal nota kertas" }));
    expect(tombolDitahan().disabled).toBe(false);
    // a save on its way
    await tambah(u, "hpl putih", 1);
    await u.type(screen.getByLabelText("Uang diterima"), "5000000");
    const lepas = tahanJawaban(a, "simpan_nota");
    await u.click(screen.getByRole("button", { name: /Proses/ }));
    await waitFor(() => expect(tombolDitahan().disabled).toBe(true));
    await u.keyboard("{F8}");
    expect(screen.queryByRole("dialog", { name: "Nota ditahan" })).toBeNull();
    lepas();
    await screen.findByTestId("nomor-nota");
    // a Koreksi (from Riwayat)
    await u.click(screen.getByRole("button", { name: "Kembali" }));
    await u.click(screen.getByRole("link", { name: "Riwayat" }));
    await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(/^[A-Z0-9-]+\d$/));
    const detail = await screen.findByRole("dialog", { name: "Detail nota" });
    await u.click(await within(detail).findByRole("button", { name: "Koreksi nota" }));
    await screen.findByRole("region", { name: "Koreksi nota" });
    expect(tombolDitahan().disabled).toBe(true);
    await u.keyboard("{F8}");
    expect(screen.queryByRole("dialog", { name: "Nota ditahan" })).toBeNull();
  }, 60_000);
});

describe("Lanjutkan from the dialog", () => {
  /** Holds "Pak Contoh" (2 lines, customer Pak Andi Tukang) and "Bu Contoh" (1 line). */
  async function siapDua(u: U) {
    const a = await masuk();
    pasang(a);
    await tambah(u, "lem", 1);
    await tambah(u, "hpl putih", 2);
    await u.click(screen.getByRole("button", { name: "Ganti" }));
    await u.type(screen.getByLabelText("Cari pelanggan"), "Andi");
    await u.click(await screen.findByRole("button", { name: /Pak Andi Tukang/ }));
    await waitFor(() => expect(screen.getByTestId("pelanggan").textContent).toBe("Pak Andi Tukang"));
    await tahanDengan(u, "Pak Contoh");
    await waitFor(() => expect(a.log.filter((x) => x.aksi === "tahan_nota")).toHaveLength(1));
    await waitFor(() => expect(baris()).toHaveLength(0));
    await tahanKeranjang(u, a, "Bu Contoh", "lem");
    await waitFor(() => expect(tombolDitahan().textContent).toBe("Ditahan (2) (F8)"));
    return a;
  }

  it("picking a cart loads exactly its lines, customer and store; it leaves the list, the count goes down, the dialog closes; it then saves as an ordinary sale", async () => {
    const u = userEvent.setup();
    const a = await siapDua(u);
    const dipilih = (await a.notaDitahan(CV)).find((d) => d.namaTahan === "Pak Contoh")!;
    const barisAsal = (dipilih.muatan.baris as { barang_id: string; qty: string }[]).map((b) => [b.barang_id, b.qty]);
    const d = await bukaDialog(u);
    const kartu = (await within(d).findByText("Pak Contoh")).closest("li")!;
    await u.click(within(kartu).getByRole("button", { name: "Lanjutkan" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Nota ditahan" })).toBeNull());
    await waitFor(() => expect(baris()).toHaveLength(2));
    expect(screen.getByTestId("pelanggan").textContent).toBe("Pak Andi Tukang");
    expect(lokasi()).toBe("/kasir");
    expect(lanjutkanLog(a)).toHaveLength(1);
    expect(lanjutkanLog(a)[0]!.muatan).toMatchObject({ nota_ditahan_id: dipilih.id, status: "dilanjutkan" });
    expect((await a.notaDitahan(CV)).map((x) => x.namaTahan)).toEqual(["Bu Contoh"]);
    await waitFor(() => expect(tombolDitahan().textContent).toBe("Ditahan (1) (F8)"));
    expect(barisAsal).toHaveLength(2);
    await u.type(screen.getByLabelText("Uang diterima"), "5000000");
    await u.click(screen.getByRole("button", { name: /Proses/ }));
    await screen.findByTestId("nomor-nota");
    const jual = a.log.filter((x) => x.aksi === "simpan_nota");
    expect(jual).toHaveLength(1);
    expect((jual[0]!.muatan.baris as { barang_id: string; qty: string }[]).map((b) => [b.barang_id, b.qty])).toEqual(barisAsal);
    expect((await a.riwayatHariIni(CV, 10, 0)).length).toBe(1);   // the held cart's own store
    // the last one goes: the list is empty and the label plain again
    await u.click(screen.getByRole("button", { name: "Kembali" }));
    await u.keyboard("{F8}");
    const d2 = await dialogDitahan();
    await u.click(await within(d2).findByRole("button", { name: "Lanjutkan" }));
    await waitFor(() => expect(baris()).toHaveLength(1));
    await waitFor(() => expect(tombolDitahan().textContent).toBe("Ditahan (F8)"));
  }, 60_000);

  it("a cart with lines: Lanjutkan is off with the message, nothing is sent, the cart and the held cart are untouched", async () => {
    const u = userEvent.setup();
    const a = await siapDua(u);
    await tambah(u, "hpl putih", 1);
    const kirim = vi.spyOn(a, "aksiSekali");
    const d = await bukaDialog(u);
    expect(await within(d).findByText(PESAN_ISI)).toBeTruthy();
    const tombol = await within(d).findAllByRole("button", { name: "Lanjutkan" });
    expect(tombol).toHaveLength(2);
    for (const t of tombol) { expect((t as HTMLButtonElement).disabled).toBe(true); await u.click(t); }
    expect(kirim).not.toHaveBeenCalled();
    expect(lanjutkanLog(a)).toHaveLength(0);
    await u.click(within(d).getByRole("button", { name: "Tutup" }));
    expect(baris()).toHaveLength(1);
    expect(await a.notaDitahan(CV)).toHaveLength(2);
    // emptied by Kosongkan: the same dialog now lets the cart through
    await u.click(screen.getByRole("button", { name: "Kosongkan" }));
    await waitFor(() => expect(baris()).toHaveLength(0));
    const d2 = await bukaDialog(u);
    expect(within(d2).queryByText(PESAN_ISI)).toBeNull();
    expect((await within(d2).findAllByRole("button", { name: "Lanjutkan" })).every((t) => !(t as HTMLButtonElement).disabled)).toBe(true);
  }, 60_000);

  it("transport failures are resent with the SAME key and the cart lands once; the dialog stays until the answer", async () => {
    const u = userEvent.setup();
    const a = await siapDua(u);
    const asli = a.aksiSekali.bind(a);
    const kunci: string[] = [];
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, k, m) => {
      if (ak === "lanjutkan_nota_ditahan") {
        kunci.push(k);
        if (kunci.length <= 2) throw new GalatTransport("Failed to fetch");
      }
      return asli(ak, toko, k, m);
    });
    const d = await bukaDialog(u);
    await u.click((await within(d).findAllByRole("button", { name: "Lanjutkan" }))[0]!);
    await waitFor(() => expect(baris().length).toBeGreaterThan(0));
    expect(kunci).toHaveLength(3);
    expect(new Set(kunci).size).toBe(1);
    expect(lanjutkanLog(a)).toHaveLength(1);
    expect(screen.queryByRole("dialog", { name: "Nota ditahan" })).toBeNull();
  }, 60_000);

  it("a refused Lanjutkan leaves the cart empty and says why in the dialog; a failure of the network does the same; the next press goes through", async () => {
    const u = userEvent.setup();
    const a = await siapDua(u);
    // used elsewhere meanwhile: the database refuses
    const d = await bukaDialog(u);
    const tombolLanjut = await within(d).findAllByRole("button", { name: "Lanjutkan" });
    const tahanan = (a as unknown as { ditahan: { id: string; namaTahan: string; status: string }[] }).ditahan;
    tahanan.find((x) => x.namaTahan === "Pak Contoh")!.status = "dibuang";
    await u.click(tombolLanjut[0]!);
    expect(await within(d).findByRole("alert")).toBeTruthy();
    expect(within(d).getByRole("alert").textContent).toContain("NOTA_DITAHAN_SUDAH_SELESAI");
    expect(baris()).toHaveLength(0);
    expect(screen.getByRole("dialog", { name: "Nota ditahan" })).toBeTruthy();
    const sentuh = lanjutkanLog(a).length;   // the refused call is in the log too
    // the network is down for the whole press: every resend fails, the cart stays empty and held
    const asli = a.aksiSekali.bind(a);
    const kunci: string[] = [];
    let putus = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, k, m) => {
      if (ak === "lanjutkan_nota_ditahan" && putus) { kunci.push(k); throw new GalatTransport("Failed to fetch"); }
      return asli(ak, toko, k, m);
    });
    await u.click(within(d).getAllByRole("button", { name: "Lanjutkan" })[1]!);
    expect(await within(d).findByText("Tidak ada koneksi")).toBeTruthy();
    expect(kunci).toHaveLength(4);
    expect(new Set(kunci).size).toBe(1);   // the four tries of one press are one key
    expect(baris()).toHaveLength(0);
    expect(lanjutkanLog(a)).toHaveLength(sentuh);   // nothing new reached the database
    expect((within(d).getAllByRole("button", { name: "Lanjutkan" })[1] as HTMLButtonElement).disabled).toBe(false);   // Kasir is released
    putus = false;
    await u.click(within(d).getAllByRole("button", { name: "Lanjutkan" })[1]!);
    await waitFor(() => expect(baris()).toHaveLength(1));
    expect(lanjutkanLog(a)).toHaveLength(sentuh + 1);
  }, 60_000);

  it("while the request is on its way the dialog cannot be closed and nothing is added to Kasir", async () => {
    const u = userEvent.setup();
    const a = await siapDua(u);
    const lepas = tahanJawaban(a, "lanjutkan_nota_ditahan");
    const d = await bukaDialog(u);
    await u.click((await within(d).findAllByRole("button", { name: "Lanjutkan" }))[0]!);
    await waitFor(() => expect((within(d).getByRole("button", { name: "Tutup" }) as HTMLButtonElement).disabled).toBe(true));
    await u.keyboard("{Escape}");
    expect(screen.getByRole("dialog", { name: "Nota ditahan" })).toBeTruthy();
    for (const t of within(d).getAllByRole("button", { name: "Lanjutkan" })) expect((t as HTMLButtonElement).disabled).toBe(true);
    lepas();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Nota ditahan" })).toBeNull());
    await waitFor(() => expect(baris().length).toBeGreaterThan(0));
    expect(lanjutkanLog(a)).toHaveLength(1);
  }, 60_000);
});

// [rev 3.56] (6.3 rule 1) one key per held cart and status until an answer arrives: when the database took the cart but no answer came, the
// next press replays the stored answer (with the cart) instead of asking anew and being refused.
describe("[rev 3.56] Lanjutkan whose answer is lost", () => {
  /** The database does it, but no answer of lanjutkan_nota_ditahan arrives while `putus`. */
  function jawabanHilang(a: AdapterPalsu) {
    const s = { putus: true, kunci: [] as string[] };
    const asli = a.aksiSekali.bind(a);
    a.aksiSekali = async (...x) => {
      const j = await asli(...x);
      if (x[0] !== "lanjutkan_nota_ditahan") return j;
      s.kunci.push(x[2]);
      if (s.putus) throw new GalatTransport("Failed to fetch");
      return j;
    };
    return s;
  }
  async function siapSatu(u: U) {
    const a = await masuk();
    pasang(a);
    await tahanKeranjang(u, a, "Pak Contoh", "lem", "hpl putih");
    await waitFor(() => expect(tombolDitahan().textContent).toBe("Ditahan (1) (F8)"));
    return { a, s: jawabanHilang(a) };
  }

  it("the next press in the dialog brings the cart into Kasir, on the same key", async () => {
    const u = userEvent.setup();
    const { a, s } = await siapSatu(u);
    const d = await bukaDialog(u);
    await u.click(await within(d).findByRole("button", { name: "Lanjutkan" }));
    expect(await within(d).findByText("Tidak ada koneksi")).toBeTruthy();
    expect(await a.notaDitahan(CV)).toHaveLength(0);   // the database has used it up
    s.putus = false;
    await u.click(within(d).getByRole("button", { name: "Lanjutkan" }));
    await waitFor(() => expect(baris()).toHaveLength(2));
    expect(new Set(s.kunci).size).toBe(1);
    await waitFor(() => expect(tombolDitahan().textContent).toBe("Ditahan (F8)"));
  }, 60_000);

  it("also after the dialog was closed and the list was read again: the cart stays in the list until its answer arrives", async () => {
    const u = userEvent.setup();
    const { s } = await siapSatu(u);
    const d = await bukaDialog(u);
    await u.click(await within(d).findByRole("button", { name: "Lanjutkan" }));
    await within(d).findByText("Tidak ada koneksi");
    await u.click(within(d).getByRole("button", { name: "Tutup" }));
    s.putus = false;
    // the full list (another screen part, its own read) offers it too, and brings it back
    await u.click(tombolDitahan());
    await u.click(within(await dialogDitahan()).getByRole("button", { name: "Buka daftar lengkap" }));
    await waitFor(() => expect(lokasi()).toBe("/ditahan"));
    expect(await screen.findByText("Pak Contoh")).toBeTruthy();
    await u.click(await screen.findByRole("button", { name: "Lanjutkan" }));
    await waitFor(() => expect(lokasi()).toBe("/kasir"));
    await waitFor(() => expect(baris()).toHaveLength(2));
    expect(new Set(s.kunci).size).toBe(1);
    await waitFor(() => expect(tombolDitahan().textContent).toBe("Ditahan (F8)"));
  }, 60_000);

  it("Buang on such a cart: the database says it is finished, and it leaves the list", async () => {
    const u = userEvent.setup();
    const { s } = await siapSatu(u);
    const d = await bukaDialog(u);
    await u.click(await within(d).findByRole("button", { name: "Lanjutkan" }));
    await within(d).findByText("Tidak ada koneksi");
    s.putus = false;
    await u.click(within(d).getByRole("button", { name: "Buka daftar lengkap" }));
    await u.click(await screen.findByRole("button", { name: "Buang" }));
    expect((await screen.findByRole("alert")).textContent).toContain("NOTA_DITAHAN_SUDAH_SELESAI");
    expect(await screen.findByText("Tidak ada nota ditahan")).toBeTruthy();
    expect(screen.queryByText("Pak Contoh")).toBeNull();
  }, 60_000);

  it("Buang whose answer is lost: the next press replays it (no refusal) and the cart leaves the list", async () => {
    const u = userEvent.setup();
    const { a, s } = await siapSatu(u);
    await u.click(screen.getByRole("link", { name: "Ditahan" }));
    await u.click(await screen.findByRole("button", { name: "Buang" }));
    expect(await screen.findByText("Tidak ada koneksi")).toBeTruthy();
    s.putus = false;
    await u.click(screen.getByRole("button", { name: "Buang" }));
    expect(await screen.findByText("Tidak ada nota ditahan")).toBeTruthy();
    expect(screen.queryByText(/NOTA_DITAHAN_SUDAH_SELESAI/)).toBeNull();
    expect(screen.queryByText("Tidak ada koneksi")).toBeNull();
    expect(new Set(s.kunci).size).toBe(1);
    expect(await a.notaDitahan(CV)).toHaveLength(0);
  }, 60_000);
});

describe("the Ditahan screen and the dialog resume a held cart the same way", () => {
  const FEB = new Date("2027-02-02T03:00:00Z");   // both stores sell
  const X_ID = id(901, "b");
  const Y_ID = id(902, "b");
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); });
  afterEach(() => { vi.useRealTimers(); });

  it("a held cart with a twin line comes back split by the stock of today, with the stock-changed message, from the dialog as from the screen", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => FEB });
    const dalam = a as unknown as { barang: BarangPalsu[] };
    const buat = (n: number, tokoId: string, kode: string, stok: string, harga: number): BarangPalsu => ({
      id: id(n, "b"), tokoId, kode, nama: "Papan Uji 12mm", kategori: "Papan", satuanDasar: "lembar",
      tebalMm: null, ukuranLembar: null, stokMinimum: null, stokMilli: milli(stok), qtyPecahanBoleh: false, namaToqoo: null, aktif: true, diubah: FEB.toISOString(),
      satuan: [{ id: id(n * 10, "5"), satuan: "lembar", isi: "1", urutan: 1, harga: { standar: harga }, aktif: true }],
    });
    dalam.barang.push({ ...buat(901, TOKO2, "UJI-P", "0", 130_000), kembaranId: Y_ID }, buat(902, CV, "UJI", "1000", 133_000));
    await a.masuk("kasir@contoh.test", "sandi123");
    for (const t of [CV, TOKO2]) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 500_000 });
    localStorage.setItem("pos:perangkat", "PC kasir");
    pasang(a);
    await screen.findByRole("textbox", { name: "Cari barang" });
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await u.type(kotakCari(), "5*UJI");
    await waitFor(() => expect(within(screen.getByRole("listbox", { name: "Hasil cari" })).queryAllByRole("option").length).toBeGreaterThan(0));
    await u.keyboard("{Enter}");
    await waitFor(() => expect(baris()).toHaveLength(1));
    await tahanDengan(u, "Pak Contoh");
    await waitFor(() => expect(a.log.filter((x) => x.aksi === "tahan_nota")).toHaveLength(1));
    cleanup();
    const x = dalam.barang.find((b) => b.id === X_ID)!;
    x.stokMilli = milli("5");   // old stock returned meanwhile
    x.diubah = new Date(FEB.getTime() + 1000).toISOString();
    pasang(a);
    await screen.findByRole("textbox", { name: "Cari barang" });
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await waitFor(() => expect(tombolDitahan().textContent).toBe("Ditahan (1) (F8)"));
    await u.keyboard("{F8}");
    const d = await dialogDitahan();
    await u.click(await within(d).findByRole("button", { name: "Lanjutkan" }));
    await waitFor(() => expect(baris()).toHaveLength(1));
    // exactly what the Ditahan screen gives for this cart (test kembaran-kasir "a held cart is split once when it is resumed")
    expect((screen.getByLabelText("Qty baris 1") as HTMLInputElement).value).toBe("5");
    expect(Number(screen.getByTestId("total").textContent!.replace(/\D/g, ""))).toBe(5 * 130_000);
    expect(await screen.findByText("Stok berubah; keranjang disesuaikan. Periksa total, lalu tekan Proses lagi.")).toBeTruthy();
  }, 60_000);
});
