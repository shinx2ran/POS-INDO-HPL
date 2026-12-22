// The customer import screen (/pelanggan/impor) on the fake adapter: only the owner reaches it, the file is checked before anything is sent,
// "Muat" creates and changes customers with their terms per store, the same file again changes nothing, a file the database refuses saves
// nothing and shows the rows, a wrong header is refused before any call, column T is never sent, and a part refused or lost in transit stops
// the load ("Lanjutkan" and "Kirim ulang" never load a part twice). Every name, code and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { MUATAN } from "@pos/kontrak";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { BATAS_BYTE_BAGIAN, JUDUL_PELANGGAN, pengaturanImporPelanggan } from "../src/data/pelanggan-impor.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, TOKO2 } from "./bantu.ts";
import { berkasPelanggan, pel } from "./pelanggan-bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
const log = (a: AdapterPalsu) => a.log.filter((l) => l.aksi === "impor_pelanggan");
afterEach(() => vi.restoreAllMocks());
beforeEach(() => { pengaturanImporPelanggan.batasByte = BATAS_BYTE_BAGIAN; });

async function siap(email: string, jalur = "/pelanggan/impor") {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk(email, "sandi123");
  render(
    <MemoryRouter initialEntries={[jalur]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  return a;
}
const unggah = async (u: U, bytes: ArrayBuffer, nama = "templat-pelanggan-isi.xlsx") => u.upload(await screen.findByLabelText("Berkas templat pelanggan"), new File([bytes], nama));
const daftar = async (a: AdapterPalsu, toko = CV) => a.daftarPelanggan(toko, "", 1000, 0);
const per = async (a: AdapterPalsu, kode: string, toko = CV) => (await daftar(a, toko)).find((p) => p.kode === kode);
const teksBaris = (tabel: HTMLElement) => within(tabel).getAllByRole("row").slice(1).map((r) => [...r.querySelectorAll("td")].map((td) => td.textContent));

/** Two new customers with terms in one or both stores, an existing one with a new phone, an example row and a row without a code. */
function berkasCampur(): ArrayBuffer {
  return berkasPelanggan([
    pel("IMP-1", { nama: "Rina Contoh", telepon: "081200000011", jenis: "Tukang", cvTingkat: "Tukang", cvTempo: "Ya", cvLimit: "3000000", cvHari: "30" }),
    pel("IMP-2", { nama: "PT Uji Dua", orangBadan: "Badan", jenisIdentitas: "NPWP", nomorIdentitas: "0123456789012345", alamat: "Jl. Uji 2", jenisNota: "Faktur pajak", cvTingkat: "Langganan", t2Tingkat: "Standar", t2Tempo: "Tidak" }),
    pel("P-002", { nama: "CV Contoh Interior", telepon: "0811-0000-002", jenis: "Langganan", orangBadan: "Badan" }),
    pel("CONTOH-P0001", { nama: "CONTOH Budi" }),
    pel(null, { nama: "Tanpa Kode" }),
  ]);
}

describe("Impor pelanggan: who may open it", () => {
  it("a kasir sees no import button on the Pelanggan screen", async () => {
    await siap("kasir@contoh.test", "/pelanggan");
    await screen.findByRole("table", { name: "Daftar pelanggan" });
    expect(screen.queryByRole("button", { name: "Impor dari templat" })).toBeNull();
    expect(screen.getByRole("button", { name: "Tambah pelanggan" })).toBeTruthy();
    expect(screen.queryByLabelText("Berkas templat pelanggan")).toBeNull();
    // (the menu has no new entry for owners either: the button is the way in)
    expect(within(screen.getByRole("navigation")).queryByRole("link", { name: /Impor/ })).toBeNull();
  });

  it("a kasir at the address of the screen gets the sentence and no file box", async () => {
    await siap("kasir@contoh.test");
    expect(await screen.findByText("Impor pelanggan hanya untuk pemilik.")).toBeTruthy();
    expect(screen.queryByLabelText("Berkas templat pelanggan")).toBeNull();
  });

  it("the owner opens the screen with the button next to \"Tambah pelanggan\", and gets back to the list", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test", "/pelanggan");
    await screen.findByRole("table", { name: "Daftar pelanggan" });
    expect(within(screen.getByRole("navigation")).queryByRole("link", { name: /Impor/ })).toBeNull();
    await u.click(await screen.findByRole("button", { name: "Impor dari templat" }));
    expect(await screen.findByLabelText("Berkas templat pelanggan")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Impor pelanggan" })).toBeTruthy();
    await u.click(screen.getByRole("link", { name: "Kembali ke pelanggan" }));
    expect(await screen.findByRole("table", { name: "Daftar pelanggan" })).toBeTruthy();
  });
});

describe("Impor pelanggan: check, load, load again", () => {
  it("checks first (nothing sent), then loads: new customers and terms per store, an existing customer changed; the same file again changes nothing", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await unggah(u, berkasCampur());

    // the check: what will be loaded, what is skipped and why; nothing was sent
    const akan = await screen.findByRole("table", { name: "Akan dimuat" });
    expect(teksBaris(akan)).toEqual([
      ["2", "IMP-1", "Rina Contoh", "Tukang", "Orang pribadi", "Ada", "–"],
      ["3", "IMP-2", "PT Uji Dua", "Langganan", "Badan", "Ada", "Ada"],
      ["4", "P-002", "CV Contoh Interior", "Langganan", "Badan", "–", "–"],
    ]);
    expect(screen.getByTestId("ringkas-cek").textContent).toBe("Akan dimuat: 3 pelanggan dalam 1 bagian. Dilewati: 2 baris.");
    expect(screen.getByText("4 baris pelanggan dibaca di “templat-pelanggan-isi.xlsx”. Belum ada yang disimpan.")).toBeTruthy();
    expect(screen.getByText("Baris contoh (CONTOH) dilewati: 1.")).toBeTruthy();
    expect(teksBaris(screen.getByRole("table", { name: "Baris dilewati" }))).toEqual([
      ["5", "S", "Baris contoh (CONTOH): dilewati"],
      ["6", "S", "Kode pelanggan kosong"],
    ]);
    expect(log(a)).toHaveLength(0);

    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText("Selesai: 1 bagian dimuat. Pelanggan baru 2, diubah 1, syarat baru 3, syarat diubah 0.");
    expect(screen.getByText("Dimuat 1 dari 1 bagian")).toBeTruthy();
    expect(teksBaris(screen.getByRole("table", { name: "Bagian impor" }))).toEqual([["1 dari 1", "3", "Dimuat: 2 pelanggan baru, 1 diubah, 3 syarat baru, 0 syarat diubah"]]);

    // what was sent: the cells by letter, no column T, one key, the batch label
    const kirim = log(a);
    expect(kirim).toHaveLength(1);
    const muatan = kirim[0]!.muatan as { batch_impor: string; pelanggan: Record<string, unknown>[] };
    expect(muatan.batch_impor).toMatch(/^templat-pelanggan-isi\.xlsx \d{4}-\d{2}-\d{2}-1$/);
    expect(muatan.pelanggan.map((p) => p.s)).toEqual(["IMP-1", "IMP-2", "P-002"]);
    expect(muatan.pelanggan[0]).toEqual({ baris: 2, a: "Rina Contoh", b: "081200000011", d: "Tukang", e: "Orang pribadi", j: "Tukang", k: "Ya", l: "3000000", m: "30", s: "IMP-1" });
    expect(muatan.pelanggan.every((p) => !("t" in p))).toBe(true);
    expect(MUATAN.impor_pelanggan!.safeParse(muatan).success).toBe(true);

    // the customers and their terms, store by store
    const rina = (await per(a, "IMP-1"))!;
    expect(rina).toMatchObject({ nama: "Rina Contoh", telepon: "081200000011", jenis: "tukang", orangBadan: "orang_pribadi", jenisNotaBiasa: "eceran", terimaKomisi: false, tingkatHarga: "tukang", tempoAktif: true, limitTempo: 3000000, lamaTempoHari: 30, aktif: true });
    expect(await per(a, "IMP-1", TOKO2)).toMatchObject({ tingkatHarga: null, tempoAktif: false });
    expect(await per(a, "IMP-2")).toMatchObject({ nama: "PT Uji Dua", orangBadan: "badan", jenisNotaBiasa: "faktur_pajak", identitasLengkap: true, tingkatHarga: "langganan", tempoAktif: false });
    expect(await per(a, "IMP-2", TOKO2)).toMatchObject({ tingkatHarga: "standar", tempoAktif: false });
    expect(await per(a, "P-002")).toMatchObject({ telepon: "0811-0000-002", alamat: "Jl. Percontohan No. 2", jenisNotaBiasa: "faktur_pajak", tingkatHarga: "langganan", limitTempo: 10000000, lamaTempoHari: 14 });
    const sebelum = (await daftar(a)).length;

    // the same file again: the check is the same, and the load changes nothing
    await unggah(u, berkasCampur());
    await screen.findByRole("table", { name: "Akan dimuat" });
    expect(screen.queryByText(/Selesai:/)).toBeNull();
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText("Selesai: 1 bagian dimuat. Pelanggan baru 0, diubah 0, syarat baru 0, syarat diubah 0.");
    expect(log(a)).toHaveLength(2);
    expect(new Set(log(a).map((l) => l.kunci)).size).toBe(2);   // a new load has a new key
    expect((await daftar(a)).length).toBe(sebelum);
    expect(await per(a, "IMP-1")).toEqual(rina);
  });

  it("a number cell loads like a text cell (Excel writes numbers)", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    // Limit (L) and Lama tempo (M) as numbers, as a spreadsheet stores them
    await unggah(u, berkasPelanggan([pel("NUM-1", { nama: "Angka Contoh", cvTempo: "Ya", cvLimit: 2500000, cvHari: 14 })], { angka: [11, 12] }));
    await screen.findByRole("table", { name: "Akan dimuat" });
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Selesai: 1 bagian dimuat\. Pelanggan baru 1, diubah 0, syarat baru 1, syarat diubah 0\./);
    expect(log(a)[0]!.muatan.pelanggan).toEqual([{ baris: 2, a: "Angka Contoh", d: "Langganan", e: "Orang pribadi", k: "Ya", l: 2500000, m: 14, s: "NUM-1" }]);
    expect(await per(a, "NUM-1")).toMatchObject({ tempoAktif: true, limitTempo: 2500000, lamaTempoHari: 14 });
  });

  it("never sends column T, whatever it holds or is headed (the Cek formula, or Nama di Toqoo of an older file)", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await unggah(u, berkasPelanggan([pel("T-1", { cek: "OK" }), pel("T-2", { cek: "Nama Toqoo Uji" })], { judulT: "Nama di Toqoo" }));
    await screen.findByRole("table", { name: "Akan dimuat" });
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Selesai: 1 bagian dimuat\. Pelanggan baru 2/);
    const muatan = log(a)[0]!.muatan as { pelanggan: Record<string, unknown>[] };
    expect(muatan.pelanggan.map((p) => Object.keys(p).sort())).toEqual([["a", "baris", "d", "e", "s"], ["a", "baris", "d", "e", "s"]]);
    expect(muatan.pelanggan.every((p) => !("t" in p))).toBe(true);
    expect(MUATAN.impor_pelanggan!.safeParse(muatan).success).toBe(true);
  });
});

describe("Impor pelanggan: the file is refused before any call", () => {
  it("a wrong header, a workbook without the sheet, and a file that is not a workbook each get a sentence; no table, no Muat, nothing sent", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    const judul = [...JUDUL_PELANGGAN] as string[];
    judul[18] = "Nama di Toqoo";
    await unggah(u, berkasPelanggan([pel("X-1")], { judul }));
    expect(await screen.findByText('Lembar "Pelanggan": kolom S harus berjudul "Kode pelanggan" (ditemukan: "Nama di Toqoo"). Pakai templat pelanggan versi 4.')).toBeTruthy();
    await unggah(u, berkasPelanggan([pel("X-1")], { tanpaLembar: true }));
    expect(await screen.findByText('Lembar "Pelanggan" tidak ada di berkas')).toBeTruthy();
    await unggah(u, new TextEncoder().encode("ini bukan xlsx").buffer as ArrayBuffer, "catatan.xlsx");
    expect(await screen.findByText("Berkas bukan .xlsx")).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Akan dimuat" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Muat" })).toBeNull();
    expect(a.log.filter((l) => l.aksi === "impor_pelanggan")).toHaveLength(0);
  });

  it("a file with no row to load says so and offers no Muat", async () => {
    const u = userEvent.setup();
    await siap("pemilik@contoh.test");
    await unggah(u, berkasPelanggan([pel("CONTOH-P0001"), pel("CONTOH-P0002")]));
    expect(await screen.findByText("Tidak ada baris yang bisa dimuat dari berkas ini.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Muat" })).toBeNull();
  });
});

describe("Impor pelanggan: the database refuses a row the check could not know", () => {
  it("shows the row and column of each refusal, saves nothing of the part, and a corrected file loads", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await unggah(u, berkasPelanggan([
      pel("BAD-1", { nama: "Baik Satu" }), pel("BAD-2", { nama: "Salah Jenis", jenis: "Grosir" }), pel("BAD-3", { nama: "Salah Identitas", jenisIdentitas: "NIK", nomorIdentitas: "317100000000000" }),
      pel("BAD-4", { nama: "Baik Empat" }),
    ]));
    await screen.findByRole("table", { name: "Akan dimuat" });
    await u.click(screen.getByRole("button", { name: "Muat" }));
    expect(await screen.findByText("Impor dibatalkan, ada baris yang salah")).toBeTruthy();
    const salah = teksBaris(screen.getByRole("table", { name: "Baris salah" }));
    expect(salah).toEqual([
      ["Pelanggan", "3", "D", "Ada baris berkas yang tidak valid (Jenis) (BARIS_TIDAK_VALID)"],
      ["Pelanggan", "4", "G", "Nomor identitas tidak valid (IDENTITAS_TIDAK_VALID)"],
    ]);
    expect(screen.getByText("Ditolak, tidak ada yang disimpan di bagian ini")).toBeTruthy();
    expect(screen.getByText("Dimuat 0 dari 1 bagian")).toBeTruthy();
    for (const k of ["BAD-1", "BAD-2", "BAD-3", "BAD-4"]) expect(await per(a, k)).toBeUndefined();

    // the file fixed and picked again: new part, new key, loaded
    await unggah(u, berkasPelanggan([pel("BAD-1", { nama: "Baik Satu" }), pel("BAD-2", { nama: "Salah Jenis", jenis: "Kontraktor" })]));
    await screen.findByRole("table", { name: "Akan dimuat" });
    expect(screen.queryByRole("table", { name: "Baris salah" })).toBeNull();
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Selesai: 1 bagian dimuat\. Pelanggan baru 2, diubah 0/);
    expect((await per(a, "BAD-2"))!.jenis).toBe("kontraktor");
    expect(new Set(log(a).map((l) => l.kunci)).size).toBe(2);
  });
});

describe("Impor pelanggan: the report of the load, in full", () => {
  it("lists every customer taken back to eceran or without komisi for want of an identity number, and every note of the database", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    // the fake never has notes of its own: the answer carries two, as the database may
    const asli = a.aksiSekali.bind(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (aksi, toko, kunci, muatan) => {
      const j = await asli(aksi, toko, kunci, muatan);
      if (aksi === "impor_pelanggan" && j.ok) (j.data as { laporan: { peringatan: unknown[] } }).laporan.peringatan = [{ baris: 3, pesan: "Catatan uji satu" }, { lembar: "Pelanggan", baris: 7, pesan: "Catatan uji dua" }];
      return j;
    });
    // P-003 is stored without an identity number: the file's "Terima komisi: Ya" for him is taken back; DWN-1 is new
    await unggah(u, berkasPelanggan([
      pel("P-003", { nama: "Bang Ujang Tukang", komisi: "Ya" }),
      pel("DWN-1", { nama: "Turun Contoh", alamat: "Jl. Uji 3", jenisNota: "Faktur pajak", komisi: "Ya" }),
      pel("DWN-2", { nama: "Lengkap Contoh", alamat: "Jl. Uji 4", jenisNota: "Faktur pajak", komisi: "Ya", jenisIdentitas: "NIK", nomorIdentitas: "3171000000000004" }),
    ]));
    await screen.findByRole("table", { name: "Akan dimuat" });
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Selesai: 1 bagian dimuat\. Pelanggan baru 2, diubah 1, syarat baru 0, syarat diubah 0\./);
    expect(teksBaris(screen.getByRole("table", { name: "Diturunkan" }))).toEqual([
      ["2", "P-003", "I (Terima komisi)", "Ya", "Tidak"],
      ["3", "DWN-1", "H (Jenis nota biasa)", "Faktur pajak", "Eceran"],
      ["3", "DWN-1", "I (Terima komisi)", "Ya", "Tidak"],
    ]);
    expect(screen.getByText(/Diturunkan \(3\)/)).toBeTruthy();
    // [rev 3.54] "Komisi" alone would read as money taken back: it is the customer's mark "Terima komisi"
    expect(screen.getByText(/Diturunkan \(3\)/).textContent).toContain("faktur pajak atau tanda Terima komisi dicabut");
    const catatan = within(screen.getByRole("list", { name: "Catatan impor" })).getAllByRole("listitem").map((x) => x.textContent);
    expect(catatan).toEqual(["baris 3: Catatan uji satu", "Pelanggan baris 7: Catatan uji dua"]);
    expect(await per(a, "DWN-1")).toMatchObject({ jenisNotaBiasa: "eceran", terimaKomisi: false });
    expect(await per(a, "DWN-2")).toMatchObject({ jenisNotaBiasa: "faktur_pajak", terimaKomisi: true });
    expect(await per(a, "P-003")).toMatchObject({ terimaKomisi: false });
  });
});

describe("Impor pelanggan: a part refused or lost stops the load, and Lanjutkan sends only the rest", () => {
  /** Three new customers, one per part. */
  const tigaPelanggan = () => berkasPelanggan(Array.from({ length: 3 }, (_, i) => pel(`P9-${i + 1}`, { nama: `Pelanggan Bagian ${i + 1}` })));
  const kodeBagian = (muatan: Record<string, unknown>) => ((muatan.pelanggan as { s: string }[] | undefined) ?? [])[0]?.s;

  it("a refusal at part 2: part 1 is loaded, 2 and 3 are not, and Lanjutkan loads the rest with the SAME key for part 2 and without sending part 1 again", async () => {
    pengaturanImporPelanggan.batasByte = 10;
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    const asli = a.aksiSekali.bind(a);
    let tolakSekali = true;
    const panggilan: { kode: string | undefined; kunci: string }[] = [];
    vi.spyOn(a, "aksiSekali").mockImplementation(async (aksi, toko, kunci, muatan) => {
      const kode = kodeBagian(muatan);
      if (aksi === "impor_pelanggan") panggilan.push({ kode, kunci });
      if (aksi === "impor_pelanggan" && kode === "P9-2" && tolakSekali) {
        tolakSekali = false;
        return { ok: false, kode: "SIBUK", pesan: "Sistem sibuk, coba lagi", aksi, kunci, ulangan: false, ref_galat: null, data: null, rincian: null, peringatan: [] };
      }
      return asli(aksi, toko, kunci, muatan);
    });
    await unggah(u, tigaPelanggan());
    await screen.findByRole("table", { name: "Akan dimuat" });
    expect(within(screen.getByRole("table", { name: "Bagian impor" })).getAllByRole("row")).toHaveLength(4);
    await u.click(screen.getByRole("button", { name: "Muat" }));
    expect(await screen.findByText("Dimuat 1 dari 3 bagian")).toBeTruthy();
    expect(screen.getByText("Sistem sibuk, coba lagi")).toBeTruthy();
    expect(screen.getByText(/1 dari 3 bagian sudah dimuat, 2 belum\./)).toBeTruthy();
    expect(teksBaris(screen.getByRole("table", { name: "Bagian impor" })).map((r) => r[2]!.split(":")[0])).toEqual(["Dimuat", "Ditolak, tidak ada yang disimpan di bagian ini", "Belum dikirim"]);
    expect(panggilan.map((p) => p.kode)).toEqual(["P9-1", "P9-2"]);
    expect((await daftar(a)).filter((p) => p.kode.startsWith("P9-")).map((p) => p.kode)).toEqual(["P9-1"]);

    await u.click(screen.getByRole("button", { name: "Lanjutkan" }));
    await screen.findByText("Selesai: 3 bagian dimuat. Pelanggan baru 3, diubah 0, syarat baru 0, syarat diubah 0.");
    const porsi = (kode: string) => panggilan.filter((l) => l.kode === kode);
    expect(["P9-1", "P9-2", "P9-3"].map((k) => porsi(k).length)).toEqual([1, 2, 1]);
    expect(new Set(porsi("P9-2").map((l) => l.kunci)).size).toBe(1);
    expect(new Set(panggilan.map((l) => l.kunci)).size).toBe(3);
    expect(new Set(log(a).map((l) => l.muatan.batch_impor)).size).toBe(3);
    expect((await daftar(a)).filter((p) => p.kode.startsWith("P9-")).map((p) => p.kode).sort()).toEqual(["P9-1", "P9-2", "P9-3"]);
    expect(screen.getByRole("button", { name: "Lanjutkan" }).hasAttribute("disabled")).toBe(true);
  });

  it("the answer of part 2 is lost: it stops saying the outcome is unknown; Kirim ulang resends the SAME request, nothing is loaded twice", async () => {
    pengaturanImporPelanggan.batasByte = 10;
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    const asli = a.aksiSekali.bind(a);
    const putus = { aktif: true, sampai: true };
    const panggilan: { kode: string | undefined; kunci: string }[] = [];
    vi.spyOn(a, "aksiSekali").mockImplementation(async (aksi, toko, kunci, muatan) => {
      const kode = kodeBagian(muatan);
      if (aksi === "impor_pelanggan") panggilan.push({ kode, kunci });
      if (aksi === "impor_pelanggan" && kode === "P9-2" && putus.aktif) {
        // the first try is applied but its answer is lost; every resend then fails too
        if (putus.sampai) { putus.sampai = false; await asli(aksi, toko, kunci, muatan); }
        throw new GalatTransport("Failed to fetch");
      }
      return asli(aksi, toko, kunci, muatan);
    });
    await unggah(u, tigaPelanggan());
    await screen.findByRole("table", { name: "Akan dimuat" });
    await u.click(screen.getByRole("button", { name: "Muat" }));
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(screen.getByText("Dimuat 1 dari 3 bagian")).toBeTruthy();
    expect(screen.getByText(/Belum pasti: koneksi putus/)).toBeTruthy();
    // part 3 was never tried, and the store cannot be switched while a request is unknown
    expect(panggilan.some((p) => p.kode === "P9-3")).toBe(false);
    expect((screen.getByRole("combobox", { name: "Toko" }) as HTMLSelectElement).disabled).toBe(true);
    const kunciBagian2 = panggilan.filter((l) => l.kode === "P9-2").map((l) => l.kunci);
    expect(new Set(kunciBagian2).size).toBe(1);
    expect(kunciBagian2.length).toBeGreaterThanOrEqual(2);
    putus.aktif = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    // part 2 had been applied once before its answer was lost: the resend is a replay, so it adds nothing
    await screen.findByText("Selesai: 3 bagian dimuat. Pelanggan baru 3, diubah 0, syarat baru 0, syarat diubah 0.");
    const kini = (await daftar(a)).filter((p) => p.kode.startsWith("P9-"));
    expect(kini).toHaveLength(3);
    expect(new Set(kini.map((p) => p.pelangganId)).size).toBe(3);
    expect(new Set(panggilan.map((l) => l.kunci)).size).toBe(3);
    expect((screen.getByRole("combobox", { name: "Toko" }) as HTMLSelectElement).disabled).toBe(false);
    await waitFor(() => expect(screen.getByRole("button", { name: "Lanjutkan" }).hasAttribute("disabled")).toBe(true));
  });

  it("Periksa after a lost answer finds the part loaded, and Lanjutkan sends only the rest", async () => {
    pengaturanImporPelanggan.batasByte = 10;
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    const asli = a.aksiSekali.bind(a);
    let putus = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (aksi, toko, kunci, muatan) => {
      if (aksi === "impor_pelanggan" && kodeBagian(muatan) === "P9-2" && putus) { await asli(aksi, toko, kunci, muatan); throw new GalatTransport("Failed to fetch"); }
      return asli(aksi, toko, kunci, muatan);
    });
    await unggah(u, tigaPelanggan());
    await screen.findByRole("table", { name: "Akan dimuat" });
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Pengiriman belum pasti/);
    putus = false;
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    expect(await screen.findByText("Dimuat 2 dari 3 bagian")).toBeTruthy();
    expect(screen.queryByText(/Pengiriman belum pasti/)).toBeNull();
    const n = log(a).length;
    await u.click(screen.getByRole("button", { name: "Lanjutkan" }));
    await screen.findByText(/Selesai: 3 bagian dimuat\./);
    expect(log(a).length - n).toBe(1);   // part 3 only
  });
});

describe("Impor pelanggan: an empty Nama, Jenis or Orang/Badan is the database's to judge", () => {
  const BANTU = "Untuk pelanggan baru, Nama, Jenis dan Orang/Badan wajib diisi. Untuk pelanggan yang sudah tersimpan, sel yang kosong tidak mengubah data yang tersimpan.";

  it("a row with only a code and terms for a customer the database has changes only the terms", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    const sebelum = (await per(a, "P-002"))!;
    await unggah(u, berkasPelanggan([pel("P-002", { nama: null, jenis: null, orangBadan: null, cvLimit: "12000000" })]));
    await screen.findByRole("table", { name: "Akan dimuat" });
    expect(screen.getByText(BANTU)).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Baris dilewati" })).toBeNull();
    expect(teksBaris(screen.getByRole("table", { name: "Akan dimuat" }))).toEqual([["2", "P-002", "–", "–", "–", "Ada", "–"]]);
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText("Selesai: 1 bagian dimuat. Pelanggan baru 0, diubah 0, syarat baru 0, syarat diubah 1.");
    expect(await per(a, "P-002")).toEqual({ ...sebelum, limitTempo: 12000000 });
  });

  it("the same row for a code the database does not have is refused as a row error (Nama, Jenis, Orang/Badan) and nothing of the part is saved", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await unggah(u, berkasPelanggan([pel("OK-1", { nama: "Baik Satu" }), pel("NEW-X", { nama: null, jenis: null, orangBadan: null, cvTingkat: "Tukang" })]));
    await screen.findByRole("table", { name: "Akan dimuat" });
    await u.click(screen.getByRole("button", { name: "Muat" }));
    expect(await screen.findByText("Impor dibatalkan, ada baris yang salah")).toBeTruthy();
    expect(teksBaris(screen.getByRole("table", { name: "Baris salah" }))).toEqual([
      ["Pelanggan", "3", "A", "Ada baris berkas yang tidak valid (Nama) (BARIS_TIDAK_VALID)"],
      ["Pelanggan", "3", "D", "Ada baris berkas yang tidak valid (Jenis) (BARIS_TIDAK_VALID)"],
      ["Pelanggan", "3", "E", "Ada baris berkas yang tidak valid (Orang/Badan) (BARIS_TIDAK_VALID)"],
    ]);
    expect(await per(a, "NEW-X")).toBeUndefined();
    expect(await per(a, "OK-1")).toBeUndefined();
  });
});

describe("Impor pelanggan: after a row-error refusal the way forward is the corrected file", () => {
  const tiga = (jenis: string) => berkasPelanggan([pel("G-1", { nama: "Satu" }), pel("G-2", { nama: "Dua", jenis }), pel("G-3", { nama: "Tiga" })]);

  it("says that the file chosen again is sent again in full and replaces stored cells; no 'not loaded twice' promise and no Lanjutkan", async () => {
    pengaturanImporPelanggan.batasByte = 10;
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await unggah(u, tiga("Grosir"));
    await screen.findByRole("table", { name: "Akan dimuat" });
    await u.click(screen.getByRole("button", { name: "Muat" }));
    expect(await screen.findByText("Impor dibatalkan, ada baris yang salah")).toBeTruthy();
    expect(screen.getByText("Dimuat 1 dari 3 bagian")).toBeTruthy();
    expect(screen.getByText("Perbaiki baris ini di berkas, lalu pilih berkas lagi. Berkas yang dipilih lagi dikirim ulang seluruhnya, termasuk bagian yang sudah dimuat: setiap sel yang terisi di berkas menggantikan data yang tersimpan, jadi perubahan yang dibuat di aplikasi pada sel itu sejak itu akan tertimpa.")).toBeTruthy();
    expect(screen.queryByText(/tidak akan dimuat dua kali/)).toBeNull();
    expect(screen.queryByText(/Tekan Lanjutkan/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Lanjutkan" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Muat" })).toBeNull();
    expect(log(a)).toHaveLength(2);

    // the corrected file chosen again: every part goes again (the part that was loaded too), under new keys
    await unggah(u, tiga("Tukang"));
    await screen.findByRole("table", { name: "Akan dimuat" });
    expect(screen.queryByText("Impor dibatalkan, ada baris yang salah")).toBeNull();
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Selesai: 3 bagian dimuat\. Pelanggan baru 2, diubah 0/);
    expect(log(a)).toHaveLength(5);
    expect(new Set(log(a).map((l) => l.kunci)).size).toBe(5);
  });

  it("another refusal (here: busy) keeps Lanjutkan and its sentence", async () => {
    pengaturanImporPelanggan.batasByte = 10;
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    const asli = a.aksiSekali.bind(a);
    let tolakSekali = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (aksi, toko, kunci, muatan) => {
      if (aksi === "impor_pelanggan" && tolakSekali && ((muatan.pelanggan as { s: string }[])[0]?.s === "G-2")) {
        tolakSekali = false;
        return { ok: false, kode: "SIBUK", pesan: "Sistem sibuk, coba lagi", aksi, kunci, ulangan: false, ref_galat: null, data: null, rincian: null, peringatan: [] };
      }
      return asli(aksi, toko, kunci, muatan);
    });
    await unggah(u, tiga("Tukang"));
    await screen.findByRole("table", { name: "Akan dimuat" });
    await u.click(screen.getByRole("button", { name: "Muat" }));
    expect(await screen.findByText(/Yang sudah dimuat tidak akan dimuat dua kali\. Tekan Lanjutkan untuk meneruskan\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Lanjutkan" })).toBeTruthy();
  });
});

describe("Impor pelanggan: long names", () => {
  it("cuts the file name of the batch label by characters, not through an emoji", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await unggah(u, berkasPelanggan([pel("EM-1")]), `${"x".repeat(59)}\u{1F600}zzz.xlsx`);
    await screen.findByRole("table", { name: "Akan dimuat" });
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Selesai: 1 bagian dimuat/);
    const batch = String(log(a)[0]!.muatan.batch_impor);
    expect(batch.startsWith(`${"x".repeat(59)}\u{1F600} `)).toBe(true);
    expect(batch).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/);
  });
});

describe("Impor pelanggan: the stores stay apart", () => {
  it("terms go to the store their columns name, whatever store is in the top bar, and the customer is one row for both", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await unggah(u, berkasPelanggan([pel("ST-1", { nama: "Dua Toko Contoh", cvTingkat: "Tukang", t2Tingkat: "Langganan", t2Tempo: "Ya", t2Limit: "1000000", t2Hari: "7" })]));
    await screen.findByRole("table", { name: "Akan dimuat" });
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Selesai: 1 bagian dimuat\. Pelanggan baru 1, diubah 0, syarat baru 2, syarat diubah 0\./);
    const cv = (await per(a, "ST-1", CV))!;
    const t2 = (await per(a, "ST-1", TOKO2))!;
    expect(cv.pelangganId).toBe(t2.pelangganId);
    expect([cv.tingkatHarga, cv.tempoAktif, cv.limitTempo]).toEqual(["tukang", false, null]);
    expect([t2.tingkatHarga, t2.tempoAktif, t2.limitTempo, t2.lamaTempoHari]).toEqual(["langganan", true, 1000000, 7]);
    expect(log(a)[0]!.muatan).not.toHaveProperty("toko");
  });

  it("with Toko kedua in the top bar and only the CV columns filled, the terms land on the CV and none on Toko kedua", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await u.selectOptions(await screen.findByRole("combobox", { name: "Toko" }), TOKO2);
    await unggah(u, berkasPelanggan([pel("ST-2", { nama: "Satu Toko Contoh", cvTingkat: "Tukang", cvTempo: "Ya", cvLimit: "2000000", cvHari: "21" })]));
    await screen.findByRole("table", { name: "Akan dimuat" });
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await screen.findByText(/Selesai: 1 bagian dimuat\. Pelanggan baru 1, diubah 0, syarat baru 1, syarat diubah 0\./);
    expect((screen.getByRole("combobox", { name: "Toko" }) as HTMLSelectElement).value).toBe(TOKO2);
    expect(await per(a, "ST-2", CV)).toMatchObject({ tingkatHarga: "tukang", tempoAktif: true, limitTempo: 2000000, lamaTempoHari: 21 });
    expect(await per(a, "ST-2", TOKO2)).toMatchObject({ tingkatHarga: null, tempoAktif: false, limitTempo: null, lamaTempoHari: null });
  });
});
