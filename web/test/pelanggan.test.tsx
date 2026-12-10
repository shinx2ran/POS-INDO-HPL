// The Pelanggan screen on the fake adapter: the list with its search and filters, add and change of one customer (simpan_pelanggan: exact payloads, the
// kode read-only, only changed fields), the owner's terms section (simpan_syarat_pelanggan) that a cashier cannot save, refusals with their codes, the
// strict limit text, the one-key rule (a lost answer and "Periksa" never make a second customer), and the stores kept apart. Every name, code and number
// is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, TOKO2 } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;
afterEach(() => vi.restoreAllMocks());

const KASIR = "kasir@contoh.test";
const PEMILIK = "pemilik@contoh.test";

/** Customers made before the screen opens (as the owner), whoever then signs in. */
async function siap(email = PEMILIK, sebelum?: (a: AdapterPalsu) => void | Promise<void>) {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk(PEMILIK, "sandi123");
  await sebelum?.(a);
  await a.masuk(email, "sandi123");
  render(
    <MemoryRouter initialEntries={["/pelanggan"]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  return a;
}
const buat = async (a: AdapterPalsu, pelanggan: M, toko = CV) => {
  const j = await a.aksiSekali("simpan_pelanggan", toko, kunciBaru(), { versi: 1, pelanggan: { id: null, jenis: "langganan", orang_badan: "orang_pribadi", ...pelanggan } });
  expect(j.ok).toBe(true);
  return (j.data as { pelanggan: { id: string } }).pelanggan.id;
};
const syarat = async (a: AdapterPalsu, id: string, s: M, toko = CV) => {
  const j = await a.aksiSekali("simpan_syarat_pelanggan", toko, kunciBaru(), { versi: 1, pelanggan_id: id, ...s });
  expect(j.ok).toBe(true);
};
const log = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi);
const kunciUnik = (a: AdapterPalsu, aksi: string) => new Set(log(a, aksi).map((l) => l.kunci)).size;
const baris = (kode: string) => screen.findByTestId(`pelanggan-${kode}`);
const daftarSiap = () => baris("P-001");
const dialog = () => screen.findByRole("dialog", { name: "Form pelanggan" });

/** Sends of `aksi` fail in transport (after being applied when `sampai`) until `putus` is off. */
function putusAksi(a: AdapterPalsu, aksi: string) {
  const asli = a.aksiSekali.bind(a);
  const k = { putus: true, sampai: true };
  vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
    if (ak !== aksi || !k.putus) return asli(ak, toko, kunci, muatan);
    if (k.sampai) await asli(ak, toko, kunci, muatan);
    throw new GalatTransport("Failed to fetch");
  });
  return k;
}
async function ketik(u: U, label: string, teks: string) {
  const e = screen.getByLabelText(label);
  await u.clear(e);
  if (teks) await u.type(e, teks);
}
async function bukaUbah(u: U, kode: string) {
  await daftarSiap();
  await u.click(await screen.findByRole("button", { name: `Ubah ${kode}` }));
  return dialog();
}
async function isiBaru(u: U, kode = "UJI-1", nama = "Bu Uji Satu") {
  await daftarSiap();
  await u.click(screen.getByRole("button", { name: "Tambah pelanggan" }));
  await dialog();
  await ketik(u, "Kode pelanggan", kode);
  await ketik(u, "Nama pelanggan", nama);
}

describe("Pelanggan: the list", () => {
  it("shows the code, name, phone, tier, tempo and balance of the store's customers, without Umum", async () => {
    await siap();
    const r1 = await baris("P-001");
    expect(r1.textContent).toContain("Pak Andi Tukang");
    expect(r1.textContent).toContain("0800-0000-001");
    expect(r1.textContent).toContain("Tukang");
    expect(screen.getByTestId("tempo-P-001").textContent).toBe("Rp 5.000.000 · 30 hari");
    expect(screen.getByTestId("saldo-P-001").textContent).toBe("Rp 0");
    expect(screen.getByTestId("tempo-P-002").textContent).toBe("Rp 10.000.000 · 14 hari");
    expect(screen.queryByTestId("pelanggan-UMUM")).toBeNull();
    expect(screen.getByTestId("jumlah-pelanggan").textContent).toMatch(/^2 pelanggan di /);
  });

  it("searches by name, code and phone, and filters by tempo, overdue balance and tier", async () => {
    const u = userEvent.setup();
    await siap(PEMILIK, async (x) => {
      await buat(x, { kode: "UJI-7", nama: "Bu Uji Tujuh", telepon: "0877-7777" });
    });
    await daftarSiap();
    expect(screen.getByTestId("jumlah-pelanggan").textContent).toMatch(/^3 pelanggan/);
    await u.type(screen.getByLabelText("Cari pelanggan"), "0877");
    expect(screen.getByTestId("jumlah-pelanggan").textContent).toMatch(/^1 pelanggan/);
    expect(screen.queryByTestId("pelanggan-P-001")).toBeNull();
    await u.clear(screen.getByLabelText("Cari pelanggan"));
    await u.type(screen.getByLabelText("Cari pelanggan"), "interior");
    expect(screen.getByTestId("jumlah-pelanggan").textContent).toMatch(/^1 pelanggan/);
    await u.clear(screen.getByLabelText("Cari pelanggan"));
    await u.type(screen.getByLabelText("Cari pelanggan"), "uji-7");
    expect(await baris("UJI-7")).toBeTruthy();
    await u.clear(screen.getByLabelText("Cari pelanggan"));

    await u.click(screen.getByRole("button", { name: "Tempo boleh" }));
    expect(screen.queryByTestId("pelanggan-UJI-7")).toBeNull();
    expect(screen.getByTestId("jumlah-pelanggan").textContent).toMatch(/^2 pelanggan/);
    await u.click(screen.getByRole("button", { name: "Semua" }));
    await u.selectOptions(screen.getByLabelText("Filter tingkat harga"), "langganan");
    expect(screen.getByTestId("jumlah-pelanggan").textContent).toMatch(/^1 pelanggan/);
    expect(screen.getByTestId("pelanggan-P-002")).toBeTruthy();
    await u.selectOptions(screen.getByLabelText("Filter tingkat harga"), "");

    // "Ada tunggakan": only a customer with an overdue balance (none here; the next test marks one)
    await u.click(screen.getByRole("button", { name: "Ada tunggakan" }));
    expect(screen.getByTestId("jumlah-pelanggan").textContent).toMatch(/^0 pelanggan/);
    expect(screen.getByText("Tidak ada pelanggan yang cocok")).toBeTruthy();
  });

  it("marks an overdue balance and filters by it", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk(PEMILIK, "sandi123");
    const asli = a.daftarPelanggan.bind(a);
    vi.spyOn(a, "daftarPelanggan").mockImplementation(async (t, c, b, l) => (await asli(t, c, b, l)).map((p) => (p.kode === "P-002" ? { ...p, saldoTempo: 1_250_000, saldoLewat: 400_000 } : p)));
    render(
      <MemoryRouter initialEntries={["/pelanggan"]}>
        <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
      </MemoryRouter>,
    );
    await daftarSiap();
    expect(screen.getByTestId("saldo-P-002").textContent).toContain("Rp 1.250.000");
    expect(screen.getByTestId("lewat-P-002").textContent).toBe("Lewat jatuh tempo Rp 400.000");
    expect(screen.queryByTestId("lewat-P-001")).toBeNull();
    await u.click(screen.getByRole("button", { name: "Ada tunggakan" }));
    expect(screen.getByTestId("jumlah-pelanggan").textContent).toMatch(/^1 pelanggan/);
    expect(screen.queryByTestId("pelanggan-P-001")).toBeNull();
  });
});

describe("Pelanggan: add one customer (simpan_pelanggan)", () => {
  it("a cashier adds a customer: the exact payload, the confirmation and the new row", async () => {
    const u = userEvent.setup();
    const a = await siap(KASIR);
    await isiBaru(u);
    await ketik(u, "Telepon", "0811-1111");
    await u.selectOptions(screen.getByLabelText("Jenis pelanggan"), "tukang");
    await u.click(screen.getByRole("button", { name: "Simpan pelanggan" }));
    expect(await screen.findByText("Pelanggan UJI-1 disimpan")).toBeTruthy();
    expect(log(a, "simpan_pelanggan")).toHaveLength(1);
    expect(log(a, "simpan_pelanggan")[0]!.muatan).toEqual({ versi: 1, pelanggan: { id: null, kode: "UJI-1", nama: "Bu Uji Satu", jenis: "tukang", orang_badan: "orang_pribadi", telepon: "0811-1111" } });
    expect((await baris("UJI-1")).textContent).toContain("Bu Uji Satu");
    expect(screen.queryByRole("dialog", { name: "Form pelanggan" })).toBeNull();
    expect(log(a, "simpan_syarat_pelanggan")).toHaveLength(0);
  });

  it("a cashier cannot tick 'Terima komisi' and sees no terms section on a new customer", async () => {
    const u = userEvent.setup();
    await siap(KASIR);
    await isiBaru(u);
    expect((screen.getByLabelText("Terima komisi") as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("region", { name: "Syarat pelanggan" })).toBeNull();
  });

  it("the owner can tick 'Terima komisi' with a 16-digit identity and it is sent", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await isiBaru(u, "UJI-2", "PT Uji Dua");
    await u.selectOptions(screen.getByLabelText("Jenis identitas"), "npwp");
    await ketik(u, "Nomor identitas", "0123456789012345");
    await u.click(screen.getByLabelText("Terima komisi"));
    await u.click(screen.getByRole("button", { name: "Simpan pelanggan" }));
    expect(await screen.findByText("Pelanggan UJI-2 disimpan")).toBeTruthy();
    expect(log(a, "simpan_pelanggan")[0]!.muatan).toEqual({ versi: 1, pelanggan: {
      id: null, kode: "UJI-2", nama: "PT Uji Dua", jenis: "langganan", orang_badan: "orang_pribadi", jenis_identitas: "npwp", nomor_identitas: "0123456789012345", terima_komisi: true } });
  });

  it("a wrong box is said on the screen and nothing is sent", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await isiBaru(u, "UJI 3", "Bu Uji Tiga");
    await u.click(screen.getByRole("button", { name: "Simpan pelanggan" }));
    expect(await screen.findByText(/Kode pelanggan wajib/)).toBeTruthy();
    await ketik(u, "Kode pelanggan", "UJI-3");
    await ketik(u, "Nomor identitas", "123");
    await u.click(screen.getByRole("button", { name: "Simpan pelanggan" }));
    expect(await screen.findByText(/Pilih jenis identitas/)).toBeTruthy();
    expect(log(a, "simpan_pelanggan")).toHaveLength(0);
  });

  it("a used code is refused with its message and code, and the dialog stays for another try", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await isiBaru(u, "p-001", "Bu Uji Empat");
    await u.click(screen.getByRole("button", { name: "Simpan pelanggan" }));
    const d = await dialog();
    expect(await within(d).findByText("Kode sudah dipakai")).toBeTruthy();
    expect(within(d).getByText("KODE_SUDAH_DIPAKAI")).toBeTruthy();
    await ketik(u, "Kode pelanggan", "UJI-4");
    await u.click(screen.getByRole("button", { name: "Simpan pelanggan" }));
    expect(await screen.findByText("Pelanggan UJI-4 disimpan")).toBeTruthy();
    // the refusal kept its key for the same intent: the second send used the same key
    expect(kunciUnik(a, "simpan_pelanggan")).toBe(1);
  });

  it("the database's refusal of an identity without a type is shown", async () => {
    const u = userEvent.setup();
    await siap();
    await isiBaru(u, "UJI-5", "PT Uji Lima");
    await u.selectOptions(screen.getByLabelText("Jenis nota biasa"), "faktur_pajak");
    await u.click(screen.getByRole("button", { name: "Simpan pelanggan" }));
    const d = await dialog();
    expect(await within(d).findByText("IDENTITAS_TIDAK_VALID")).toBeTruthy();
  });
});

describe("Pelanggan: change one customer", () => {
  it("the kode is read-only and a changed name and phone send those two fields only", async () => {
    const u = userEvent.setup();
    let id = "";
    const a = await siap(KASIR, async (x) => { id = await buat(x, { kode: "UJI-9", nama: "Bu Uji Sembilan", telepon: "0899-9", alamat: "Jl. Uji 9" }); });
    const d = await bukaUbah(u, "UJI-9");
    const kode = within(d).getByLabelText("Kode pelanggan") as HTMLInputElement;
    expect(kode.readOnly).toBe(true);
    expect(kode.value).toBe("UJI-9");
    await u.click(within(d).getByRole("button", { name: "Simpan pelanggan" }));
    expect(await screen.findByText("Tidak ada yang berubah")).toBeTruthy();
    expect(log(a, "simpan_pelanggan")).toHaveLength(1);   // only the setup call
    await ketik(u, "Nama pelanggan", "Bu Uji Sembilan Baru");
    await ketik(u, "Telepon", "0899-10");
    await u.click(within(d).getByRole("button", { name: "Simpan pelanggan" }));
    expect(await screen.findByText("Pelanggan UJI-9 disimpan")).toBeTruthy();
    const kirim = log(a, "simpan_pelanggan");
    expect(kirim).toHaveLength(2);
    expect(kirim[1]!.muatan).toEqual({ versi: 1, pelanggan: { id, nama: "Bu Uji Sembilan Baru", telepon: "0899-10" } });
    const baru = await baris("UJI-9");
    expect(baru.textContent).toContain("Bu Uji Sembilan Baru");
    expect(baru.textContent).toContain("0899-10");
  });

  it("a cleared phone is sent as null and the row shows a dash", async () => {
    const u = userEvent.setup();
    let id = "";
    const a = await siap(PEMILIK, async (x) => { id = await buat(x, { kode: "UJI-8", nama: "Bu Uji Delapan", telepon: "0888-8" }); });
    await bukaUbah(u, "UJI-8");
    await ketik(u, "Telepon", "");
    await u.click(screen.getByRole("button", { name: "Simpan pelanggan" }));
    expect(await screen.findByText("Pelanggan UJI-8 disimpan")).toBeTruthy();
    expect(log(a, "simpan_pelanggan")[1]!.muatan).toEqual({ versi: 1, pelanggan: { id, telepon: null } });
    expect((await baris("UJI-8")).textContent).not.toContain("0888-8");
  });

  it("a cashier changing the name of a faktur customer is refused (UBAH_KHUSUS_PEMILIK) and the name is not changed", async () => {
    const u = userEvent.setup();
    const a = await siap(KASIR);
    await bukaUbah(u, "P-002");
    await ketik(u, "Nama pelanggan", "CV Contoh Baru");
    await u.click(screen.getByRole("button", { name: "Simpan pelanggan" }));
    const d = await dialog();
    expect(await within(d).findByText("UBAH_KHUSUS_PEMILIK")).toBeTruthy();
    expect((await a.daftarPelanggan(CV, "", 10, 0)).find((p) => p.kode === "P-002")!.nama).toBe("CV Contoh Interior");
  });

  it("an inactive customer leaves the list", async () => {
    const u = userEvent.setup();
    await siap(PEMILIK, async (x) => { await buat(x, { kode: "UJI-6", nama: "Bu Uji Enam" }); });
    await bukaUbah(u, "UJI-6");
    await u.click(screen.getByLabelText("Aktif"));
    await u.click(screen.getByRole("button", { name: "Simpan pelanggan" }));
    expect(await screen.findByText("Pelanggan UJI-6 disimpan")).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId("pelanggan-UJI-6")).toBeNull());
  });
});

describe("Pelanggan: the store's terms (simpan_syarat_pelanggan)", () => {
  it("the owner changes the tier and the tempo terms in the dialog and they are saved by their own action", async () => {
    const u = userEvent.setup();
    let id = "";
    const a = await siap(PEMILIK, async (x) => { id = await buat(x, { kode: "UJI-9", nama: "Bu Uji Sembilan" }); });
    const d = await bukaUbah(u, "UJI-9");
    const bagian = within(d).getByRole("region", { name: "Syarat pelanggan" });
    await u.selectOptions(within(bagian).getByLabelText("Tingkat harga"), "tukang");
    await u.click(within(bagian).getByLabelText("Tempo boleh"));
    await u.type(within(bagian).getByLabelText("Limit tempo"), "5.000.000");
    await u.type(within(bagian).getByLabelText("Lama tempo"), "30");
    await u.click(within(bagian).getByRole("button", { name: "Simpan syarat" }));
    expect(await screen.findByText("Syarat pelanggan UJI-9 disimpan")).toBeTruthy();
    expect(log(a, "simpan_syarat_pelanggan")).toHaveLength(1);
    expect(log(a, "simpan_syarat_pelanggan")[0]!.muatan).toEqual({ versi: 1, pelanggan_id: id, tingkat_harga: "tukang", tempo_boleh: true, limit_tempo: 5_000_000, lama_tempo_hari: 30 });
    expect(log(a, "simpan_pelanggan")).toHaveLength(1);   // the customer's own data was not sent
    expect(screen.getByTestId("tempo-UJI-9").textContent).toBe("Rp 5.000.000 · 30 hari");
    expect((await baris("UJI-9")).textContent).toContain("Tukang");
  });

  it("the owner can take tempo away again (limit and days emptied are null)", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const d = await bukaUbah(u, "P-001");
    const bagian = within(d).getByRole("region", { name: "Syarat pelanggan" });
    expect((within(bagian).getByLabelText("Limit tempo") as HTMLInputElement).value).toBe("5.000.000");
    await u.click(within(bagian).getByLabelText("Tempo boleh"));
    await u.clear(within(bagian).getByLabelText("Limit tempo"));
    await u.clear(within(bagian).getByLabelText("Lama tempo"));
    await u.click(within(bagian).getByRole("button", { name: "Simpan syarat" }));
    expect(await screen.findByText("Syarat pelanggan P-001 disimpan")).toBeTruthy();
    expect(log(a, "simpan_syarat_pelanggan")[0]!.muatan).toMatchObject({ tingkat_harga: "tukang", tempo_boleh: false, limit_tempo: null, lama_tempo_hari: null });
    expect(screen.getByTestId("tempo-P-001").textContent).toBe("–");
  });

  it.each(["Rp", ".", "1,5", "1.5", "-1", "5 juta", "1.00.000"])("a limit typed as %j is refused on the device and nothing is sent", async (teks) => {
    const u = userEvent.setup();
    const a = await siap();
    const d = await bukaUbah(u, "P-001");
    const bagian = within(d).getByRole("region", { name: "Syarat pelanggan" });
    await ketik(u, "Limit tempo", teks);
    await u.click(within(bagian).getByRole("button", { name: "Simpan syarat" }));
    expect(await screen.findByText(/Limit tempo: rupiah bulat/)).toBeTruthy();
    expect(log(a, "simpan_syarat_pelanggan")).toHaveLength(0);
  });

  it("invalid days are refused on the device", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const d = await bukaUbah(u, "P-001");
    await ketik(u, "Lama tempo", "400");
    await u.click(within(d).getByRole("button", { name: "Simpan syarat" }));
    expect(await screen.findByText(/Lama tempo: bilangan bulat 1 sampai 365/)).toBeTruthy();
    expect(log(a, "simpan_syarat_pelanggan")).toHaveLength(0);
  });

  it("a cashier sees the terms read-only and has no 'Simpan syarat' button", async () => {
    const u = userEvent.setup();
    const a = await siap(KASIR);
    const d = await bukaUbah(u, "P-002");
    const bagian = within(d).getByRole("region", { name: "Syarat pelanggan" });
    expect(within(bagian).queryByRole("button", { name: "Simpan syarat" })).toBeNull();
    expect(within(bagian).queryByLabelText("Limit tempo")).toBeNull();
    expect(bagian.textContent).toContain("Langganan");
    expect(bagian.textContent).toContain("Rp 10.000.000");
    expect(bagian.textContent).toContain("14 hari");
    expect(bagian.textContent).toContain("Syarat hanya bisa diubah oleh pemilik");
    expect(log(a, "simpan_syarat_pelanggan")).toHaveLength(0);
  });

  it("the fake refuses simpan_syarat_pelanggan from a cashier with PERAN_TIDAK_BOLEH and writes nothing", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk(KASIR, "sandi123");
    const p = (await a.daftarPelanggan(CV, "", 10, 0)).find((x) => x.kode === "P-001")!;
    const j = await a.aksiSekali("simpan_syarat_pelanggan", CV, kunciBaru(), { versi: 1, pelanggan_id: p.pelangganId, tingkat_harga: "langganan", tempo_boleh: true, limit_tempo: 99, lama_tempo_hari: 3 });
    expect(j.ok).toBe(false);
    expect(j.kode).toBe("PERAN_TIDAK_BOLEH");
    expect((await a.pelangganById(CV, p.pelangganId))!.tingkatHarga).toBe("tukang");
  });

  it("a cashier cannot set terima_komisi: UBAH_KHUSUS_PEMILIK", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk(KASIR, "sandi123");
    const j = await a.aksiSekali("simpan_pelanggan", CV, kunciBaru(), { versi: 1, pelanggan: { id: null, kode: "UJI-X", nama: "Bu Uji X", jenis: "langganan", orang_badan: "orang_pribadi", terima_komisi: true } });
    expect(j.ok).toBe(false);
    expect(j.kode).toBe("UBAH_KHUSUS_PEMILIK");
  });

  it("the fake refuses the terms of Umum and of an unknown customer with PELANGGAN_TIDAK_DITEMUKAN", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk(PEMILIK, "sandi123");
    for (const id of ["00000000-0000-0000-0000-000000000001", "0c0f0000-0000-4000-8000-ffff00000001"]) {
      const j = await a.aksiSekali("simpan_syarat_pelanggan", CV, kunciBaru(), { versi: 1, pelanggan_id: id, tingkat_harga: "tukang" });
      expect(j.kode).toBe("PELANGGAN_TIDAK_DITEMUKAN");
    }
  });
});

describe("Pelanggan: two stores never mix", () => {
  it("the terms written in one store are not shown or changed in the other", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk(PEMILIK, "sandi123");
    const id = (await a.daftarPelanggan(CV, "", 10, 0)).find((x) => x.kode === "P-001")!.pelangganId;
    await syarat(a, id, { tingkat_harga: "langganan", tempo_boleh: true, limit_tempo: 1_000_000, lama_tempo_hari: 7 }, TOKO2);
    const cv = await a.pelangganById(CV, id);
    const dua = await a.pelangganById(TOKO2, id);
    expect(cv).toMatchObject({ tingkatHarga: "tukang", limitTempo: 5_000_000, lamaTempoHari: 30 });
    expect(dua).toMatchObject({ tingkatHarga: "langganan", limitTempo: 1_000_000, lamaTempoHari: 7 });
  });

  it("the CV screen shows only CV's terms and its save writes CV's row only", async () => {
    const u = userEvent.setup();
    let id = "";
    const a = await siap(PEMILIK, async (x) => {
      id = (await x.daftarPelanggan(CV, "", 10, 0)).find((p) => p.kode === "P-001")!.pelangganId;
      await syarat(x, id, { tingkat_harga: "langganan", tempo_boleh: true, limit_tempo: 1_000_000, lama_tempo_hari: 7 }, TOKO2);
    });
    expect((await baris("P-001")).textContent).toContain("Tukang");
    expect(screen.getByTestId("tempo-P-001").textContent).toBe("Rp 5.000.000 · 30 hari");
    expect(screen.queryByText(/1\.000\.000/)).toBeNull();
    const d = await bukaUbah(u, "P-001");
    await u.selectOptions(within(d).getByLabelText("Tingkat harga"), "standar");
    await u.click(within(d).getByRole("button", { name: "Simpan syarat" }));
    expect(await screen.findByText("Syarat pelanggan P-001 disimpan")).toBeTruthy();
    const sent = log(a, "simpan_syarat_pelanggan").at(-1)!;
    expect(sent.muatan).toMatchObject({ pelanggan_id: id, tingkat_harga: "standar" });
    expect(await a.pelangganById(CV, id)).toMatchObject({ tingkatHarga: "standar" });
    expect(await a.pelangganById(TOKO2, id)).toMatchObject({ tingkatHarga: "langganan", limitTempo: 1_000_000 });
  });
});

describe("Pelanggan: an unknown outcome freezes the dialog", () => {
  it("a lost answer: the dialog locks, 'Periksa' finds the save and a customer is made once", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const k = putusAksi(a, "simpan_pelanggan");   // applied, but the answer is lost
    await isiBaru(u);
    await u.click(screen.getByRole("button", { name: "Simpan pelanggan" }));
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    const d = await dialog();
    expect(within(d).getByLabelText("Kode pelanggan").matches(":disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Tambah pelanggan" }).matches(":disabled")).toBe(true);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    expect(await screen.findByText("Pelanggan UJI-1 disimpan")).toBeTruthy();
    expect((await a.daftarPelanggan(CV, "UJI-1", 10, 0))).toHaveLength(1);
    expect((await baris("UJI-1")).textContent).toContain("Bu Uji Satu");
    expect(kunciUnik(a, "simpan_pelanggan")).toBe(1);
    k.putus = false;
  });

  it("a lost answer: 'Kirim ulang' sends the same key and the customer exists once", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const k = putusAksi(a, "simpan_pelanggan");
    await isiBaru(u);
    await u.click(screen.getByRole("button", { name: "Simpan pelanggan" }));
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText("Pelanggan UJI-1 disimpan")).toBeTruthy();
    expect(kunciUnik(a, "simpan_pelanggan")).toBe(1);
    const dikirim = log(a, "simpan_pelanggan");
    for (const x of dikirim) expect(x.muatan).toEqual(dikirim[0]!.muatan);
    expect((await a.daftarPelanggan(CV, "UJI-1", 10, 0))).toHaveLength(1);
  });

  it("a lost answer of the terms: 'Periksa' finds them saved and the row shows them", async () => {
    const u = userEvent.setup();
    const a = await siap();
    putusAksi(a, "simpan_syarat_pelanggan");
    const d = await bukaUbah(u, "P-001");
    await u.selectOptions(within(d).getByLabelText("Tingkat harga"), "langganan");
    await u.click(within(d).getByRole("button", { name: "Simpan syarat" }));
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(within(await dialog()).getByLabelText("Tingkat harga").matches(":disabled")).toBe(true);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    expect(await screen.findByText("Syarat pelanggan P-001 disimpan")).toBeTruthy();
    expect(kunciUnik(a, "simpan_syarat_pelanggan")).toBe(1);
    await waitFor(async () => expect((await baris("P-001")).textContent).toContain("Langganan"));
  });
});

describe("Pelanggan: who may open it", () => {
  it("a consultant gets a notice, not the screen", async () => {
    await siap("konsultan@contoh.test");
    expect(await screen.findByText(/hanya untuk kasir, kasir senior dan pemilik/)).toBeTruthy();
  });
});
