// [rev 3.54] (PLAN.md R2a, R2b, R2d, R2e; decisions 410, 411) "Proyek" and "Tukang" on the till: they cost no height, nothing of the
// commission can be read before "Lihat", a tukang without NIK/NPWP is marked before the sale and completed in place, and a new tukang is
// registered from the search. Every name and number is invented.
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GalatTransport } from "../src/data/adapter.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { CV } from "./bantu.ts";
import { ANDI, FEB, hpl, INTERIOR, keranjang, kunciLayar, log, type M, NIK, orang, pasang, pilihProyek, pilihTukang, PROYEK_NAMA, proses, proyekDi, RAHASIA, siap, tanpaNik, UJANG } from "./tukang-bantu.tsx";
import { tahanDengan } from "./bantu.ts";
import { kembaliKeLayar } from "./kunci-bantu.ts";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); pengaturanKirim.opsi = {}; });
const lihat = (u: ReturnType<typeof userEvent.setup>) => u.click(screen.getByRole("button", { name: "Lihat" }));

describe("R2a: no extra row while nothing is chosen", () => {
  it("the two small buttons sit on the customer line; with something chosen there is one line; Total and Proses share the block that stays in view", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await proyekDi(a);
    pasang(a);
    await hpl(u);
    const baris = screen.getByTestId("pelanggan").parentElement!;
    expect(within(baris).getByRole("button", { name: "Proyek" })).toBeTruthy();
    expect(within(baris).getByRole("button", { name: "Tukang" })).toBeTruthy();
    expect(screen.queryByTestId("proyek-komisi")).toBeNull();
    const lekat = screen.getByTestId("kasir-lekat");
    expect(lekat.className).toContain("sticky");
    expect(within(lekat).getByTestId("total").textContent).toBe("Total Rp 185.000");
    expect(within(lekat).getByRole("button", { name: "Proses (F9)" })).toBeTruthy();
    await pilihProyek(u);
    await waitFor(() => expect(screen.getByTestId("komisi-untuk").textContent).toBe("Pak Andi Tukang"));
    expect(screen.getByTestId("proyek-komisi").textContent).toMatch(new RegExp(`^Proyek: ${PROYEK_NAMA}.*Tukang: Pak Andi Tukang`));
    expect(within(screen.getByTestId("pelanggan").parentElement!).queryByRole("button", { name: /Proyek|Tukang/ })).toBeNull();
    // a tukang without a project: the project can still be added from the customer line
    await u.click(screen.getByRole("button", { name: "Ganti proyek" }));
    await u.click(await screen.findByRole("button", { name: "Tanpa proyek" }));
    expect(await within(screen.getByTestId("pelanggan").parentElement!).findByRole("button", { name: "Proyek" })).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Tanpa tukang" }));
    expect(screen.queryByTestId("proyek-komisi")).toBeNull();
  });
});

describe("R2b: nothing of the commission before Lihat", () => {
  it("the till shows the names only; Lihat shows the amount and how it came about; Sembunyikan hides it", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await proyekDi(a);
    pasang(a);
    await hpl(u);
    await pilihProyek(u);
    await waitFor(() => expect(screen.getByRole("button", { name: "Lihat" })).toBeTruthy());
    expect(keranjang().textContent).not.toMatch(RAHASIA);
    await lihat(u);
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toBe("Komisi Pak Andi Tukang: Rp 6.306 (tidak dicetak)"));
    expect(screen.getByTestId("komisi-asal").textContent).toBe("Selisih harga Rp 7.000, dikurangi PPN Rp 694");
    await u.click(screen.getByRole("button", { name: "Sembunyikan" }));
    expect(keranjang().textContent).not.toMatch(RAHASIA);
  });

  it("without PPN taken out the line names only the price difference", async () => {
    const u = userEvent.setup();
    const a = await siap();
    a.beli.pajak[CV]![0]!.komisiSelisihPenuh = true;
    pasang(a);
    await hpl(u);
    await pilihTukang(u);
    await lihat(u);
    await waitFor(() => expect(screen.getByTestId("komisi-asal").textContent).toBe("Selisih harga Rp 7.000"));
  });

  it("is hidden again after a save, with a new cart, after a held cart comes back and behind the screen lock", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    await pilihTukang(u);
    await lihat(u);
    await screen.findByTestId("komisi-hitung");
    // the lock
    act(() => kunciLayar());
    await screen.findByRole("dialog", { name: "Layar terkunci" });
    await waitFor(() => expect(screen.queryByTestId("komisi-hitung")).toBeNull());
    await u.type(screen.getByLabelText("Sandi"), "sandi123{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Layar terkunci" })).toBeNull());
    expect(screen.queryByTestId("komisi-hitung")).toBeNull();
    // held and brought back
    await lihat(u);
    await screen.findByTestId("komisi-hitung");
    await tahanDengan(u, "Adib");
    await waitFor(() => expect(log(a, "tahan_nota")).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTestId("komisi-untuk")).toBeNull());
    await u.click(screen.getByRole("button", { name: /Ditahan/ }));
    await u.click(await within(await screen.findByRole("dialog", { name: "Nota ditahan" })).findByRole("button", { name: "Lanjutkan" }));
    await waitFor(() => expect(screen.getByTestId("komisi-untuk").textContent).toBe("Pak Andi Tukang"));
    expect(screen.queryByTestId("komisi-hitung")).toBeNull();
    // saved, and the next cart
    await lihat(u);
    await screen.findByTestId("komisi-hitung");
    await proses(u);
    await screen.findByTestId("kertas-nota");
    await u.click(screen.getByRole("button", { name: "Nanti" }));
    await u.click(screen.getByRole("button", { name: "Kembali" }));
    await hpl(u);
    await pilihTukang(u);
    expect(screen.queryByTestId("komisi-hitung")).toBeNull();
    // Kosongkan
    await lihat(u);
    await screen.findByTestId("komisi-hitung");
    await u.click(screen.getByRole("button", { name: "Kosongkan" }));
    await hpl(u);
    await pilihTukang(u);
    expect(screen.queryByTestId("komisi-hitung")).toBeNull();
  });

  it("a refusal about the commission says that something changed without the word, the code or the figure; with Lihat on it is shown in full", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const harga = (a as unknown as { barang: { kode: string; satuan: { harga: Record<string, number> }[] }[] }).barang.find((b) => b.kode === "HPL-0001")!.satuan[0]!.harga;
    harga.tukang = 185_000;
    pasang(a);
    await hpl(u);
    await pilihTukang(u);
    harga.tukang = 178_000;   // lowered behind the screen
    await proses(u);
    const galat = await screen.findByRole("alert");
    expect(galat.textContent).toBe("Data tukang pada nota ini berubah. Periksa lagi, lalu tekan Proses lagi.");
    expect(keranjang().textContent).not.toMatch(RAHASIA);
    await lihat(u);
    expect(screen.getByRole("alert").textContent).toContain("KOMISI_BERUBAH");
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toContain("Rp 6.306"));
    await u.click(screen.getByRole("button", { name: "Sembunyikan" }));
    // the recipient deactivated behind the screen
    orang(a, ANDI).aktif = false;
    await proses(u);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Tukang ini tidak bisa dipakai untuk nota ini. Pilih tukang lagi bila perlu."));
    expect(keranjang().textContent).not.toMatch(RAHASIA);
  });

  it("the picker says nothing of a commission either", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    await u.click(screen.getByRole("button", { name: "Tukang" }));
    const d = await screen.findByRole("dialog", { name: "Pilih tukang" });
    expect((await within(d).findByRole("button", { name: /^Pak Andi Tukang/ })).textContent).toContain("tukang tetap");
    expect(d.textContent).not.toMatch(/komisi/i);
  });
});

describe("R2d: NIK or NPWP in place", () => {
  it("a chosen tukang without NIK/NPWP is marked; Isi NIK/NPWP checks the number, sends only the identity, and the mark goes", async () => {
    const u = userEvent.setup();
    const a = await siap();
    tanpaNik(a);
    pasang(a);
    await hpl(u);
    await pilihTukang(u);
    expect((await screen.findByTestId("tukang-tanpa-identitas")).textContent).toContain("NIK/NPWP belum ada");
    expect(keranjang().textContent).not.toMatch(RAHASIA);
    await lihat(u);
    expect(screen.getByTestId("tukang-tanpa-identitas").textContent).toContain("NIK/NPWP belum ada: komisi belum bisa dibayar");
    await u.click(screen.getByRole("button", { name: "Isi NIK/NPWP" }));
    const d = await screen.findByRole("dialog", { name: "Isi NIK/NPWP" });
    const kotak = within(d).getByRole("textbox", { name: "Nomor NIK" });
    const simpan = within(d).getByRole("button", { name: "Simpan" }) as HTMLButtonElement;
    await u.type(kotak, "32012345");
    expect(within(d).getByText("Harus 16 angka, baru 8.")).toBeTruthy();
    expect(simpan.disabled).toBe(true);
    await u.clear(kotak);
    await u.type(kotak, "0201234567890123");
    expect(within(d).getByText("NIK tidak diawali angka 0. Periksa lagi.")).toBeTruthy();
    expect(simpan.disabled).toBe(true);
    await u.clear(kotak);
    await u.type(kotak, "3333333333333333");
    expect(within(d).getByText("NIK ini tidak benar: semua angkanya sama.")).toBeTruthy();
    expect(simpan.disabled).toBe(true);
    await u.clear(kotak);
    await u.type(kotak, NIK);
    await u.click(simpan);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(log(a, "simpan_pelanggan").map((l) => l.muatan)).toEqual([{ versi: 1, pelanggan: { id: ANDI, jenis_identitas: "nik", nomor_identitas: NIK } }]);
    expect(screen.queryByTestId("tukang-tanpa-identitas")).toBeNull();
    expect(document.body.textContent).not.toContain(NIK);
    expect(JSON.stringify({ ...sessionStorage }) + JSON.stringify({ ...localStorage })).not.toContain(NIK);
  });

  it("no mark while the store withholds nothing, for a tukang with a number and for a business", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    await pilihTukang(u);
    await lihat(u);
    await waitFor(() => expect(screen.getByTestId("komisi-hitung").textContent).toContain("Rp 6.306"));
    expect(screen.queryByTestId("tukang-tanpa-identitas")).toBeNull();
    Object.assign(orang(a, INTERIOR), { jenisIdentitas: null, nomorIdentitas: null });
    await pilihTukang(u, "CV Contoh Interior");
    expect(screen.queryByTestId("komisi-hitung")).toBeNull();   // "Lihat" was for the other one
    await lihat(u);
    await waitFor(() => expect(screen.getByTestId("komisi-hitung")).toBeTruthy());
    expect(screen.queryByTestId("tukang-tanpa-identitas")).toBeNull();
    await pilihTukang(u, "Bang Ujang Tukang");
    expect(await screen.findByTestId("tukang-tanpa-identitas")).toBeTruthy();
  });

  it("no mark at a rate of 0", async () => {
    const u = userEvent.setup();
    const a = await siap();
    a.beli.pajak[CV]![0]!.komisiTarifBp = 0;
    pasang(a);
    await hpl(u);
    await pilihTukang(u, "Bang Ujang Tukang");
    await lihat(u);
    await screen.findByTestId("komisi-hitung");
    expect(screen.queryByTestId("tukang-tanpa-identitas")).toBeNull();
  });

  it("the owner's refusal is said in plain words, and an unknown outcome sends the same request again", async () => {
    pengaturanKirim.opsi = { jeda: [0, 0, 0], acak: () => 0 };
    const u = userEvent.setup();
    const a = await siap();
    tanpaNik(a);
    pasang(a);
    await hpl(u);
    await pilihTukang(u);
    await u.click(await screen.findByRole("button", { name: "Isi NIK/NPWP" }));
    const d = await screen.findByRole("dialog", { name: "Isi NIK/NPWP" });
    await u.type(within(d).getByRole("textbox", { name: "Nomor NIK" }), NIK);
    const asli = a.aksiSekali.bind(a);
    const kirim = vi.spyOn(a, "aksiSekali").mockResolvedValueOnce({ ok: false, kode: "UBAH_KHUSUS_PEMILIK", pesan: "Perubahan ini khusus Pemilik", rincian: {}, peringatan: [], data: null, ulangan: false, ref_galat: null } as never);
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    expect((await within(d).findByRole("alert")).textContent).toContain("NIK/NPWP orang ini hanya bisa diubah oleh Pemilik.");
    kirim.mockImplementation(async (...x) => { await asli(...x); throw new GalatTransport("putus", "unavailable", null); });
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    expect(await within(d).findByText(/Belum pasti apakah nomornya sudah tersimpan/)).toBeTruthy();
    expect((within(d).getByRole("textbox", { name: "Nomor NIK" }) as HTMLInputElement).disabled).toBe(true);
    kirim.mockImplementation(asli);
    await u.click(within(d).getByRole("button", { name: "Kirim ulang" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(new Set(kirim.mock.calls.filter((c) => c[0] === "simpan_pelanggan").slice(1).map((c) => c[2])).size).toBe(1);
    expect(screen.queryByTestId("tukang-tanpa-identitas")).toBeNull();
  });
});

describe("R2e: a new tukang from the search", () => {
  const isiBaru = async (u: ReturnType<typeof userEvent.setup>, cari: string) => {
    await u.click(screen.getByRole("button", { name: "Tukang" }));
    const d = await screen.findByRole("dialog", { name: "Pilih tukang" });
    await u.type(within(d).getByRole("textbox", { name: "Cari tukang" }), cari);
    expect(await within(d).findByText("Tidak ditemukan")).toBeTruthy();
    await u.click(within(d).getByRole("button", { name: "Tukang baru" }));
    return screen.findByRole("dialog", { name: "Tukang baru" });
  };

  it("says Tidak ditemukan, opens the form with the typed name, registers him with a code of the WIB clock and chooses him at once", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    const d = await isiBaru(u, "Pak Contoh Baru");
    expect((within(d).getByRole("textbox", { name: "Nama tukang" }) as HTMLInputElement).value).toBe("Pak Contoh Baru");
    await u.type(within(d).getByRole("textbox", { name: "Telepon (boleh kosong)" }), "0800-0000-777");
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(screen.getByTestId("komisi-untuk").textContent).toBe("Pak Contoh Baru"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(log(a, "simpan_pelanggan").map((l) => l.muatan)).toEqual([{ versi: 1, pelanggan: { id: null, kode: "TK-270202-1000", nama: "Pak Contoh Baru", jenis: "tukang", orang_badan: "orang_pribadi", telepon: "0800-0000-777" } }]);
    // without a NIK he is marked at once
    expect(await screen.findByTestId("tukang-tanpa-identitas")).toBeTruthy();
  });

  it("a code already taken: the next suffix goes with a key of its own; the NIK goes along when it is typed", async () => {
    const u = userEvent.setup();
    const a = await siap();
    orang(a, UJANG).kode = "TK-270202-1000";
    orang(a, INTERIOR).kode = "TK-270202-1000-2";
    pasang(a);
    await hpl(u);
    const d = await isiBaru(u, "Pak Contoh Baru");
    await u.type(within(d).getByRole("textbox", { name: "NIK (boleh kosong)" }), "123");
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    expect(log(a, "simpan_pelanggan")).toHaveLength(0);
    await u.clear(within(d).getByRole("textbox", { name: "NIK (boleh kosong)" }));
    await u.type(within(d).getByRole("textbox", { name: "NIK (boleh kosong)" }), NIK);
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(screen.getByTestId("komisi-untuk").textContent).toBe("Pak Contoh Baru"));
    const kirim = log(a, "simpan_pelanggan");
    expect(kirim.map((l) => (l.muatan.pelanggan as M).kode)).toEqual(["TK-270202-1000", "TK-270202-1000-2", "TK-270202-1000-3"]);
    expect(new Set(kirim.map((l) => l.kunci)).size).toBe(3);
    expect(kirim[2]!.muatan.pelanggan).toMatchObject({ jenis_identitas: "nik", nomor_identitas: NIK });
    expect(screen.queryByTestId("tukang-tanpa-identitas")).toBeNull();
  });

  it("an unknown outcome is sent again with the same key: he is registered once", async () => {
    pengaturanKirim.opsi = { jeda: [0, 0, 0], acak: () => 0 };
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    const d = await isiBaru(u, "Pak Contoh Baru");
    const asli = a.aksiSekali.bind(a);
    const kirim = vi.spyOn(a, "aksiSekali").mockImplementation(async (...x) => { await asli(...x); throw new GalatTransport("putus", "unavailable", null); });
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    expect(await within(d).findByText(/Belum pasti apakah tukang ini sudah tersimpan/)).toBeTruthy();
    vi.setSystemTime(new Date("2027-02-02T03:07:00Z"));   // minutes later: the code stays the one that was sent
    kirim.mockImplementation(asli);
    // [rev 3.56] minutes without a key: the first press shows the screen lock and goes nowhere (KunciLayar, k6K-1; since k7S-2 its
    // click reaches no button either, as in a browser); the password opens it and the form underneath is as it was
    await kembaliKeLayar(u);
    await u.click(within(d).getByRole("button", { name: "Kirim ulang" }));
    await waitFor(() => expect(screen.getByTestId("komisi-untuk").textContent).toBe("Pak Contoh Baru"));
    expect((a as unknown as { pelanggan: { nama: string }[] }).pelanggan.filter((p) => p.nama === "Pak Contoh Baru")).toHaveLength(1);
  });

  it("an unknown outcome outlives the form: opened again it is the same request, and he is registered once", async () => {
    pengaturanKirim.opsi = { jeda: [0, 0, 0], acak: () => 0 };
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    let d = await isiBaru(u, "Pak Contoh Baru");
    const asli = a.aksiSekali.bind(a);
    const kirim = vi.spyOn(a, "aksiSekali").mockImplementation(async (...x) => { await asli(...x); throw new GalatTransport("putus", "unavailable", null); });
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    await within(d).findByText(/Belum pasti apakah tukang ini sudah tersimpan/);
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    kirim.mockImplementation(asli);
    // somebody else is typed: the earlier one is settled first, and is not chosen for this cart
    const cari = screen.getByRole("textbox", { name: "Cari tukang" });
    await u.clear(cari);
    await u.type(cari, "Pak Lain Lagi");
    await u.click(await screen.findByRole("button", { name: "Tukang baru" }));
    d = await screen.findByRole("dialog", { name: "Tukang baru" });
    expect((within(d).getByRole("textbox", { name: "Nama tukang" }) as HTMLInputElement).value).toBe("Pak Contoh Baru");
    await u.click(within(d).getByRole("button", { name: "Kirim ulang" }));
    await within(d).findByText("Pak Contoh Baru sudah tersimpan. Isi data tukang yang baru.");
    expect((within(d).getByRole("textbox", { name: "Nama tukang" }) as HTMLInputElement).value).toBe("Pak Lain Lagi");
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(screen.getByTestId("komisi-untuk").textContent).toBe("Pak Lain Lagi"));
    const semua = (a as unknown as { pelanggan: { nama: string }[] }).pelanggan;
    expect([semua.filter((p) => p.nama === "Pak Contoh Baru").length, semua.filter((p) => p.nama === "Pak Lain Lagi").length]).toEqual([1, 1]);
  });

  it("the project form offers the same, and the project gets the new tukang", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    await u.click(screen.getByRole("button", { name: "Proyek" }));
    await u.click(await screen.findByRole("button", { name: "Proyek baru" }));
    const d = await screen.findByRole("dialog", { name: "Proyek baru" });
    await u.type(within(d).getByRole("textbox", { name: "Nama proyek" }), PROYEK_NAMA);
    await u.type(within(d).getByRole("textbox", { name: "Tukang" }), "Pak Contoh Baru");
    expect(await within(d).findByText("Tidak ditemukan")).toBeTruthy();
    await u.click(within(d).getByRole("button", { name: "Tukang baru" }));
    const t = await screen.findByRole("dialog", { name: "Tukang baru" });
    await u.click(within(t).getByRole("button", { name: "Simpan" }));
    const p = await screen.findByRole("dialog", { name: "Proyek baru" });
    expect(within(p).getByTestId("tukang-proyek").textContent).toBe("Pak Contoh Baru");
    expect((within(p).getByRole("textbox", { name: "Nama proyek" }) as HTMLInputElement).value).toBe(PROYEK_NAMA);
    await u.click(within(p).getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(screen.getByTestId("proyek").textContent).toBe(PROYEK_NAMA));
    expect(screen.getByTestId("komisi-untuk").textContent).toBe("Pak Contoh Baru");
  });

  it("the searches read the recipients (regular tukang first) and only projects whose tukang can still be named", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const penerima = vi.spyOn(a, "cariPenerimaKomisi");
    const proyek = vi.spyOn(a, "daftarProyek");
    pasang(a);
    await hpl(u);
    await u.click(screen.getByRole("button", { name: "Tukang" }));
    await within(await screen.findByRole("dialog", { name: "Pilih tukang" })).findByRole("button", { name: /^Pak Andi/ });
    expect(penerima).toHaveBeenCalled();
    await u.keyboard("{Escape}");
    await u.click(screen.getByRole("button", { name: "Proyek" }));
    const d = await screen.findByRole("dialog", { name: "Pilih proyek" });
    expect(await within(d).findByText("Tidak ditemukan")).toBeTruthy();
    expect(proyek.mock.calls.at(-1)![4]).toMatchObject({ tukangAktif: true });
  });
});
