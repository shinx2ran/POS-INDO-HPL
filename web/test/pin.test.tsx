// The "PIN" screen on the fake adapter (decision 294): who sees it, the device rules (six digits, typed twice, no
// easy PIN), the account password asked first, the owner setting an approver's PIN, the fields cleared after a
// send, a lost answer resent under the same key, and the database's refusals. Every name and PIN is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { pesanPin, pinMudahDitebak, pinSiap } from "../src/data/pin.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, palsuMasuk } from "./bantu.ts";

afterEach(() => vi.restoreAllMocks());

function pasang(a: AdapterPalsu) {
  return render(
    <MemoryRouter initialEntries={["/pin"]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}
const pinDari = (a: AdapterPalsu, uid: string) => (a as unknown as { pengguna: { uid: string; pin: string | null }[] }).pengguna.find((u) => u.uid === uid)!.pin;
const form = async (nama: string) => within(await screen.findByRole("form", { name: nama }));
async function isi(f: ReturnType<typeof within>, pin: string, ulang: string, sandi: string) {
  const u = userEvent.setup();
  await u.clear(f.getByLabelText("PIN baru (6 angka)"));
  await u.type(f.getByLabelText("PIN baru (6 angka)"), pin);
  await u.clear(f.getByLabelText("Ketik PIN baru sekali lagi"));
  if (ulang) await u.type(f.getByLabelText("Ketik PIN baru sekali lagi"), ulang);
  if (sandi) await u.type(f.getByLabelText("Sandi akun Anda"), sandi);
  return u;
}
const tombol = (f: ReturnType<typeof within>) => f.getByRole("button", { name: "Simpan PIN" }) as HTMLButtonElement;
const nilai = (f: ReturnType<typeof within>, label: string) => (f.getByLabelText(label) as HTMLInputElement).value;

describe("the PIN rules", () => {
  it("refuses one digit six times and runs up or down, accepts the rest", () => {
    for (const p of ["000000", "777777", "123456", "654321", "890123", "210987"]) expect(pinMudahDitebak(p), p).toBe(true);
    for (const p of ["482913", "112233", "135790", "123457", "100000"]) expect(pinMudahDitebak(p), p).toBe(false);
  });
  it("gives the message for the first thing wrong, and is ready only for a matching pair", () => {
    expect(pesanPin("", "")).toBeNull();
    expect(pesanPin("4829", "")).toBe("PIN harus 6 angka");
    expect(pesanPin("123456", "123456")).toBe("PIN terlalu mudah ditebak, pilih angka lain");
    expect(pesanPin("482913", "482914")).toBe("Kedua PIN tidak sama");
    expect(pesanPin("482913", "")).toBeNull();
    expect(pinSiap("482913", "")).toBe(false);
    expect(pinSiap("482913", "482913")).toBe(true);
    expect(pinSiap("111111", "111111")).toBe(false);
  });
});

describe("who sees the screen", () => {
  it("a cashier has only the own form; the consultant gets the notice; the owner also the approvers' form without themself", async () => {
    let a = await palsuMasuk("kasir@contoh.test");
    let r = pasang(a);
    await form("PIN saya");
    expect(screen.queryByRole("form", { name: "PIN penyetuju lain" })).toBeNull();
    r.unmount();
    a = await palsuMasuk("konsultan@contoh.test");
    r = pasang(a);
    expect(await screen.findByText("Peran Anda tidak memakai PIN.")).toBeTruthy();
    r.unmount();
    a = await palsuMasuk("pemilik@contoh.test");
    pasang(a);
    const f = await form("PIN penyetuju lain");
    const pilihan = within(f.getByLabelText("Untuk siapa")).getAllByRole("option").map((o) => o.textContent);
    expect(pilihan).toEqual(["Pilih orang…", "Budi Senior (Kasir senior)"]);
  });
});

describe("setting the own PIN", () => {
  it("is disabled until the pair matches and the password is typed; a wrong password sends nothing", async () => {
    const a = await palsuMasuk("senior@contoh.test");
    const kirim = vi.spyOn(a, "aturPin");
    pasang(a);
    const f = await form("PIN saya");
    await isi(f, "482913", "482914", "sandi123");
    expect(f.getByRole("alert").textContent).toBe("Kedua PIN tidak sama");
    expect(tombol(f).disabled).toBe(true);
    const u = await isi(f, "482913", "482913", "");
    await u.clear(f.getByLabelText("Sandi akun Anda"));
    expect(tombol(f).disabled).toBe(true);
    await u.type(f.getByLabelText("Sandi akun Anda"), "salah-sandi");
    await u.click(tombol(f));
    expect(await f.findByText("Email atau sandi salah")).toBeTruthy();
    expect(kirim).not.toHaveBeenCalled();
    expect(pinDari(a, "uid-senior-1")).toBe("111111");
    expect(nilai(f, "PIN baru (6 angka)")).toBe("482913");   // the PIN stays typed, only the password is asked again
    expect(nilai(f, "Sandi akun Anda")).toBe("");
  });

  it("saves, clears every field and never sends pengguna_uid; letters are dropped as typed", async () => {
    const a = await palsuMasuk("senior@contoh.test");
    const kirim = vi.spyOn(a, "aturPin");
    pasang(a);
    const f = await form("PIN saya");
    const u = await isi(f, "48a29 13x9", "482913", "sandi123");
    expect(nilai(f, "PIN baru (6 angka)")).toBe("482913");
    await u.click(tombol(f));
    expect(await f.findByText("PIN tersimpan.")).toBeTruthy();
    expect(pinDari(a, "uid-senior-1")).toBe("482913");
    expect(kirim).toHaveBeenCalledTimes(1);
    expect(Object.keys(kirim.mock.calls[0]![0]).sort()).toEqual(["kunci", "pin", "toko"]);
    expect(kirim.mock.calls[0]![0].toko).toBe(CV);
    for (const l of ["PIN baru (6 angka)", "Ketik PIN baru sekali lagi", "Sandi akun Anda"]) expect(nilai(f, l)).toBe("");
  });

  it("a lost answer keeps the PIN typed and resends it under the same key; a changed PIN takes a new key", async () => {
    const a = await palsuMasuk("kasir@contoh.test");
    const asli = a.aturPin.bind(a);
    const kunci: string[] = [];
    let gagal = true;
    vi.spyOn(a, "aturPin").mockImplementation(async (m) => {
      kunci.push(m.kunci);
      const j = await asli(m);          // the PIN is stored, the answer is lost
      if (gagal) { gagal = false; const { GalatTransport } = await import("../src/data/adapter.ts"); throw new GalatTransport("putus", "unavailable", null); }
      return j;
    });
    pasang(a);
    const f = await form("PIN saya");
    const u = await isi(f, "482913", "482913", "sandi123");
    await u.click(tombol(f));
    expect(await f.findByText(/PIN belum tentu tersimpan/)).toBeTruthy();
    expect(nilai(f, "PIN baru (6 angka)")).toBe("482913");
    expect(nilai(f, "Sandi akun Anda")).toBe("");
    await u.type(f.getByLabelText("Sandi akun Anda"), "sandi123");
    await u.click(tombol(f));
    expect(await f.findByText("PIN tersimpan.")).toBeTruthy();
    expect(kunci).toHaveLength(2);
    expect(kunci[1]).toBe(kunci[0]);
    await isi(f, "550731", "550731", "sandi123");
    await u.click(tombol(f));
    await waitFor(() => expect(kunci).toHaveLength(3));
    expect(kunci[2]).not.toBe(kunci[0]);
    await waitFor(() => expect(pinDari(a, "uid-kasir-1")).toBe("550731"));
  });
});

describe("definite transport answers are not reported as a lost connection (review)", () => {
  const tolak = async (kode: string, status: number | null) => {
    const { GalatTransport } = await import("../src/data/adapter.ts");
    const a = await palsuMasuk("senior@contoh.test");
    const kirim = vi.spyOn(a, "aturPin").mockRejectedValue(new GalatTransport(kode, kode, status));
    pasang(a);
    const f = await form("PIN saya");
    const u = await isi(f, "482913", "482913", "sandi123");
    await u.click(tombol(f));
    await waitFor(() => expect(kirim).toHaveBeenCalledTimes(1));
    return f;
  };
  it("a rejected sign-in says to sign in again, clears the PIN and shows no offline banner", async () => {
    for (const [kode, status] of [["unauthenticated", 401], ["permission-denied", 403]] as const) {
      const f = await tolak(kode, status);
      expect(await f.findByText("Sesi masuk tidak berlaku lagi. Keluar, masuk lagi, lalu ulangi. PIN tidak diganti.")).toBeTruthy();
      expect(nilai(f, "PIN baru (6 angka)")).toBe("");
      expect(screen.queryByText(/Tidak ada koneksi/)).toBeNull();
      document.body.innerHTML = "";
    }
  });
  it("a refused request says the PIN was not changed; the throttle shows no offline banner", async () => {
    let f = await tolak("invalid-argument", null);
    expect(await f.findByText("Permintaan ditolak. PIN tidak diganti.")).toBeTruthy();
    expect(nilai(f, "PIN baru (6 angka)")).toBe("");
    expect(screen.queryByText(/Tidak ada koneksi/)).toBeNull();
    document.body.innerHTML = "";
    f = await tolak("resource-exhausted", null);
    expect(await f.findByText("Terlalu sering, tunggu sebentar lalu coba lagi")).toBeTruthy();
    expect(nilai(f, "PIN baru (6 angka)")).toBe("482913");
    expect(screen.queryByText(/Tidak ada koneksi/)).toBeNull();
  });
});

describe("the owner's list (review)", () => {
  it("a list that cannot be read says so and can be tried again; a refusal for another member is worded for the owner", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    vi.spyOn(a, "penyetuju").mockRejectedValueOnce(new Error("putus"));
    pasang(a);
    expect(await screen.findByText("Daftar penyetuju tidak dapat dimuat.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Coba lagi" }));
    const f = await form("PIN penyetuju lain");
    vi.spyOn(a, "aturPin").mockResolvedValue({ ok: false, kode: "BUKAN_ANGGOTA", pesan: "Pengguna bukan anggota toko ini", aksi: "simpan_pin", kunci: "k", ulangan: false, ref_galat: null, data: null as never, rincian: { pengguna_uid: "uid-senior-1" }, peringatan: [] });
    const u = await isi(f, "905172", "905172", "sandi123");
    await u.selectOptions(f.getByLabelText("Untuk siapa"), "uid-senior-1");
    await u.click(tombol(f));
    expect(await f.findByText(/hanya bisa diganti oleh orangnya sendiri/)).toBeTruthy();
  });
  it("the person cannot be changed while an answer is unknown", async () => {
    const { GalatTransport } = await import("../src/data/adapter.ts");
    const a = await palsuMasuk("pemilik@contoh.test");
    vi.spyOn(a, "aturPin").mockRejectedValue(new GalatTransport("putus", "unavailable", null));
    pasang(a);
    const f = await form("PIN penyetuju lain");
    const u = await isi(f, "905172", "905172", "sandi123");
    await u.selectOptions(f.getByLabelText("Untuk siapa"), "uid-senior-1");
    await u.click(tombol(f));
    expect(await f.findByText(/PIN belum tentu tersimpan/)).toBeTruthy();
    expect((f.getByLabelText("Untuk siapa") as HTMLSelectElement).disabled).toBe(true);
  });
  it("[re-check] a definite refusal after a lost answer does not claim the PIN is unchanged", async () => {
    const { GalatTransport } = await import("../src/data/adapter.ts");
    const a = await palsuMasuk("kasir@contoh.test");
    vi.spyOn(a, "aturPin").mockRejectedValueOnce(new GalatTransport("putus", "unavailable", null))
      .mockRejectedValueOnce(new GalatTransport("permission-denied", "permission-denied", 403));
    pasang(a);
    const f = await form("PIN saya");
    const u = await isi(f, "482913", "482913", "sandi123");
    await u.click(tombol(f));
    expect(await f.findByText(/PIN belum tentu tersimpan: tekan Simpan PIN lagi/)).toBeTruthy();
    await u.type(f.getByLabelText("Sandi akun Anda"), "sandi123");
    await u.click(tombol(f));
    expect(await f.findByText("Sesi masuk tidak berlaku lagi. Keluar, masuk lagi, lalu ulangi. PIN belum tentu tersimpan: periksa dengan mencobanya, atau ganti lagi.")).toBeTruthy();
    expect(f.queryByText(/PIN tidak diganti/)).toBeNull();
  });
  it("the PIN fields do not look like a change-password form to the browser", async () => {
    const a = await palsuMasuk("kasir@contoh.test");
    pasang(a);
    const f = await form("PIN saya");
    expect(f.getByLabelText("PIN baru (6 angka)").getAttribute("autocomplete")).toBe("off");
    expect(f.getByLabelText("Ketik PIN baru sekali lagi").getAttribute("autocomplete")).toBe("off");
  });
});

describe("the owner sets an approver's PIN", () => {
  it("needs a person, sends pengguna_uid, and leaves the owner's own PIN alone", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    const kirim = vi.spyOn(a, "aturPin");
    pasang(a);
    const f = await form("PIN penyetuju lain");
    const u = await isi(f, "905172", "905172", "sandi123");
    expect(tombol(f).disabled).toBe(true);
    await u.selectOptions(f.getByLabelText("Untuk siapa"), "uid-senior-1");
    await u.click(tombol(f));
    expect(await f.findByText("PIN Budi Senior tersimpan. Beri tahu orangnya langsung.")).toBeTruthy();
    expect(kirim.mock.calls[0]![0].pengguna_uid).toBe("uid-senior-1");
    expect(pinDari(a, "uid-senior-1")).toBe("905172");
    expect(pinDari(a, "uid-pemilik-1")).toBe("222222");
  });
});

describe("the fake's simpan_pin rules (spec 2.3.5)", () => {
  it("refuses a non-owner setting another's PIN, a stranger target and a consultant; replays the same key", async () => {
    const sen = await palsuMasuk("senior@contoh.test");
    let j = await sen.aturPin({ toko: CV, kunci: "00000000-0000-4000-8000-000000000001", pin: "482913", pengguna_uid: "uid-kasir-1" });
    expect([j.ok, j.kode, j.rincian]).toEqual([false, "UBAH_KHUSUS_PEMILIK", { kolom: "pengguna_uid" }]);
    expect(pinDari(sen, "uid-kasir-1")).toBe("333333");
    const pem = await palsuMasuk("pemilik@contoh.test");
    j = await pem.aturPin({ toko: CV, kunci: "00000000-0000-4000-8000-000000000002", pin: "482913", pengguna_uid: "uid-tak-ada" });
    expect([j.ok, j.kode]).toEqual([false, "BUKAN_ANGGOTA"]);
    const kon = await palsuMasuk("konsultan@contoh.test");
    j = await kon.aturPin({ toko: CV, kunci: "00000000-0000-4000-8000-000000000003", pin: "482913" });
    expect([j.ok, j.kode]).toEqual([false, "PERAN_TIDAK_BOLEH"]);
    j = await pem.aturPin({ toko: CV, kunci: "00000000-0000-4000-8000-000000000004", pin: "482913" });
    expect([j.ok, j.ulangan]).toEqual([true, false]);
    j = await pem.aturPin({ toko: CV, kunci: "00000000-0000-4000-8000-000000000004", pin: "482913" });
    expect([j.ok, j.ulangan]).toEqual([true, true]);
  });
});
