// "Anggota toko" on the fake adapter (decision 295): owner only, the list with roles and states, the own row locked,
// a role change and a switch off/on each after a confirmation with the exact ubah_keanggotaan payload, the last-owner
// refusal, a lost answer (list reloaded or not), a refused sign-in, an account that is switched off, and the read
// mapping of the real adapter. Every name is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { keAnggotaToko } from "../src/data/anggota.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, palsuMasuk, TOKO2 } from "./bantu.ts";

afterEach(() => { vi.restoreAllMocks(); pengaturanKirim.opsi = {}; });

function pasang(a: AdapterPalsu) {
  return render(
    <MemoryRouter initialEntries={["/anggota"]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}
const kiriman = (a: AdapterPalsu) => a.log.filter((x) => x.aksi === "ubah_keanggotaan");
const baris = async (uid: string) => within(await screen.findByTestId(`anggota-${uid}`));
const dialog = (nama: RegExp) => within(screen.getByRole("dialog", { name: nama }));

describe("who sees the screen", () => {
  it("a cashier and a senior get the notice; the owner sees every member, with the own row locked", async () => {
    for (const email of ["kasir@contoh.test", "senior@contoh.test"]) {
      const a = await palsuMasuk(email);
      const { unmount } = pasang(a);
      expect(await screen.findByText("Hanya pemilik yang boleh mengatur anggota toko.")).toBeTruthy();
      unmount();
    }
    const a = await palsuMasuk("pemilik@contoh.test");
    pasang(a);
    const saya = await baris("uid-pemilik-1");
    expect(saya.getByText("Anda")).toBeTruthy();
    expect(saya.queryByRole("combobox")).toBeNull();
    expect(saya.queryByRole("button")).toBeNull();
    const kasir = await baris("uid-kasir-1");
    expect((kasir.getByLabelText("Peran Sari Kasir") as HTMLSelectElement).value).toBe("kasir");
    expect(kasir.getByText("Aktif")).toBeTruthy();
    expect(screen.getByText(/Pemilik aktif toko ini: 1\./)).toBeTruthy();
  });
});

describe("changing a member", () => {
  it("a role change asks first, says what the role may do, sends only pengguna_uid and peran, then shows the new role", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    pasang(a);
    const u = userEvent.setup();
    const kasir = await baris("uid-kasir-1");
    await u.selectOptions(kasir.getByLabelText("Peran Sari Kasir"), "kasir_senior");
    const d = dialog(/Ubah peran Sari Kasir/);
    // the confirmation names every power the role brings (kontrak aksi.ts: sesuaikan_stok; purchases by the store setting)
    expect(d.getByText(/Kasir senior menjual seperti kasir.*menyetujui.*menyesuaikan stok.*mencatat pembelian dan membayar supplier/)).toBeTruthy();
    expect(kiriman(a)).toHaveLength(0);
    await u.click(d.getByRole("button", { name: "Kembali" }));
    expect(kiriman(a)).toHaveLength(0);
    expect((kasir.getByLabelText("Peran Sari Kasir") as HTMLSelectElement).value).toBe("kasir");   // a cancelled choice leaves the row as stored
    await u.selectOptions(kasir.getByLabelText("Peran Sari Kasir"), "kasir_senior");
    await u.click(dialog(/Ubah peran Sari Kasir/).getByRole("button", { name: "Ya, ubah peran" }));
    expect(await screen.findByText("Sari Kasir sekarang Kasir senior.")).toBeTruthy();
    expect(kiriman(a)).toHaveLength(1);
    expect(kiriman(a)[0]!.muatan).toEqual({ versi: 1, pengguna_uid: "uid-kasir-1", peran: "kasir_senior" });
    await waitFor(async () => expect(((await baris("uid-kasir-1")).getByLabelText("Peran Sari Kasir") as HTMLSelectElement).value).toBe("kasir_senior"));
    // only this store changed
    expect((await a.anggotaToko(TOKO2)).find((x) => x.uid === "uid-kasir-1")!.peran).toBe("kasir");
  });

  it("switching off sends only aktif false, the member loses the store at once, and can be switched on again with the same role", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    pasang(a);
    const u = userEvent.setup();
    await u.click((await baris("uid-senior-1")).getByRole("button", { name: "Nonaktifkan Budi Senior" }));
    await u.click(dialog(/Nonaktifkan Budi Senior/).getByRole("button", { name: "Ya, nonaktifkan" }));
    expect(await screen.findByText("Budi Senior dinonaktifkan di toko ini.")).toBeTruthy();
    expect(kiriman(a)[0]!.muatan).toEqual({ versi: 1, pengguna_uid: "uid-senior-1", aktif: false });
    const mati = await baris("uid-senior-1");
    await waitFor(() => expect(mati.getByText("Nonaktif")).toBeTruthy());
    expect(mati.queryByRole("combobox")).toBeNull();          // the role of a switched-off member is shown, not edited
    expect(mati.getByText("Kasir senior")).toBeTruthy();
    expect((await a.penyetuju(CV)).some((p) => p.uid === "uid-senior-1")).toBe(false);   // no longer an approver here
    expect((await a.anggotaToko(TOKO2)).find((x) => x.uid === "uid-senior-1")!.aktif).toBe(true);
    await u.click(mati.getByRole("button", { name: "Aktifkan Budi Senior" }));
    await u.click(dialog(/Aktifkan Budi Senior/).getByRole("button", { name: "Ya, aktifkan" }));
    expect(await screen.findByText("Budi Senior aktif lagi di toko ini.")).toBeTruthy();
    expect(kiriman(a)[1]!.muatan).toEqual({ versi: 1, pengguna_uid: "uid-senior-1", aktif: true });
    expect((await a.anggotaToko(CV)).find((x) => x.uid === "uid-senior-1")).toMatchObject({ peran: "kasir_senior", aktif: true });
  });

  it("a refusal is shown and the list is read again", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    pasang(a);
    const u = userEvent.setup();
    const asli = a.aksiSekali.bind(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (aksi, toko, kunci, m) => aksi === "ubah_keanggotaan"
      ? { ok: false, kode: "PEMILIK_TERAKHIR", pesan: "Tidak bisa mencabut Pemilik terakhir", aksi, kunci, ulangan: false, ref_galat: null, data: null as never, rincian: null, peringatan: [] }
      : asli(aksi, toko, kunci, m));
    const baca = vi.spyOn(a, "anggotaToko");
    await u.click((await baris("uid-kasir-1")).getByRole("button", { name: "Nonaktifkan Sari Kasir" }));
    const n = baca.mock.calls.length;
    await u.click(dialog(/Nonaktifkan Sari Kasir/).getByRole("button", { name: "Ya, nonaktifkan" }));
    expect(await screen.findByText(/Tidak bisa mencabut Pemilik terakhir/)).toBeTruthy();
    await waitFor(() => expect(baca.mock.calls.length).toBe(n + 1));
    expect((await baris("uid-kasir-1")).getByText("Aktif")).toBeTruthy();
  });

  it("a lost answer: with the list read again the message points at it; with the list unreadable it says so", async () => {
    pengaturanKirim.opsi = { jeda: [0, 0, 0], acak: () => 0 };
    const a = await palsuMasuk("pemilik@contoh.test");
    pasang(a);
    const u = userEvent.setup();
    const kirim = vi.spyOn(a, "aksiSekali").mockRejectedValue(new GalatTransport("putus", "unavailable", null));
    await u.click((await baris("uid-kasir-1")).getByRole("button", { name: "Nonaktifkan Sari Kasir" }));
    await u.click(dialog(/Nonaktifkan Sari Kasir/).getByRole("button", { name: "Ya, nonaktifkan" }));
    expect(await screen.findByText(/Tidak ada koneksi saat mengirim\. Perubahan belum tentu tersimpan: lihat daftar di bawah/)).toBeTruthy();
    expect(kirim.mock.calls.length).toBeGreaterThan(1);
    expect(new Set(kirim.mock.calls.map((c) => c[2])).size).toBe(1);   // every resend under one key
    // now the reload fails too: the hint must not point at a list that was not refreshed
    vi.spyOn(a, "anggotaToko").mockRejectedValue(new GalatTransport("putus", "unavailable", null));
    await u.click((await baris("uid-kasir-1")).getByRole("button", { name: "Nonaktifkan Sari Kasir" }));
    await u.click(dialog(/Nonaktifkan Sari Kasir/).getByRole("button", { name: "Ya, nonaktifkan" }));
    expect(await screen.findByText(/daftar di bawah belum diperbarui: tekan Coba lagi/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Coba lagi" })).toBeTruthy();
  });

  it("a refused sign-in says so once: no reload, no lost-connection message", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    pasang(a);
    const u = userEvent.setup();
    await baris("uid-kasir-1");
    vi.spyOn(a, "aksiSekali").mockRejectedValue(new GalatTransport("unauthenticated", "unauthenticated", 401));
    const baca = vi.spyOn(a, "anggotaToko").mockRejectedValue(new GalatTransport("unauthenticated", "unauthenticated", 401));
    await u.click((await baris("uid-kasir-1")).getByRole("button", { name: "Nonaktifkan Sari Kasir" }));
    await u.click(dialog(/Nonaktifkan Sari Kasir/).getByRole("button", { name: "Ya, nonaktifkan" }));
    expect(await screen.findByText("Sesi masuk tidak berlaku lagi. Keluar lalu masuk lagi. Perubahan tidak tersimpan.")).toBeTruthy();
    expect(baca).not.toHaveBeenCalled();
    expect(screen.queryByText(/Tidak ada koneksi/)).toBeNull();
    await waitFor(() => expect((screen.getByRole("button", { name: "Nonaktifkan Sari Kasir" }) as HTMLButtonElement).disabled).toBe(false));
  });

  it("a member whose account is switched off is shown and cannot be edited; not counted as an active owner", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    const asli = a.anggotaToko.bind(a);
    vi.spyOn(a, "anggotaToko").mockImplementation(async (t) => [...(await asli(t)).map((x) => x.uid === "uid-kasir-1" ? { ...x, penggunaAktif: false } : x),
      { uid: "uid-lama", nama: "Tono Lama", peran: "pemilik" as const, aktif: true, penggunaAktif: false }]);
    pasang(a);
    for (const uid of ["uid-kasir-1", "uid-lama"]) {
      const b = await baris(uid);
      expect(b.getByText("Akun dimatikan")).toBeTruthy();
      expect(b.queryByRole("combobox")).toBeNull();
      expect(b.queryByRole("button")).toBeNull();
    }
    expect(screen.getByText(/Pemilik aktif toko ini: 1\./)).toBeTruthy();
  });
});

describe("the read", () => {
  it("the real adapter's mapping: aktif is the membership, penggunaAktif the user row", () => {
    expect(keAnggotaToko({ peran: "kasir", aktif: false, pengguna: { uid: "u1", nama: "Sari Kasir", aktif: true } }))
      .toEqual({ uid: "u1", nama: "Sari Kasir", peran: "kasir", aktif: false, penggunaAktif: true });
    expect(keAnggotaToko({ peran: "pemilik", aktif: true, pengguna: { uid: "u2", nama: "Tono Lama", aktif: false } }))
      .toEqual({ uid: "u2", nama: "Tono Lama", peran: "pemilik", aktif: true, penggunaAktif: false });
    expect(keAnggotaToko({ peran: "kasir" })).toMatchObject({ uid: "", aktif: false, penggunaAktif: false });   // nothing missing reads as on
  });

  it("the fake's names for the audit log keep a switched-off member, as the real read does", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    const j = await a.aksiSekali("ubah_keanggotaan", CV, crypto.randomUUID(), { versi: 1, pengguna_uid: "uid-senior-1", aktif: false });
    expect(j.ok).toBe(true);
    expect((await a.namaAnggota(CV)).some((x) => x.uid === "uid-senior-1")).toBe(true);
  });
});

describe("the fake's ubah_keanggotaan rules (4.5)", () => {
  it("owner only; unknown user; the last owner cannot step down or be switched off", async () => {
    const sen = await palsuMasuk("senior@contoh.test");
    let j = await sen.aksiSekali("ubah_keanggotaan", CV, "00000000-0000-4000-8000-0000000000a1", { versi: 1, pengguna_uid: "uid-kasir-1", peran: "pemilik" });
    expect([j.ok, j.kode]).toEqual([false, "PERAN_TIDAK_BOLEH"]);
    const pem = await palsuMasuk("pemilik@contoh.test");
    j = await pem.aksiSekali("ubah_keanggotaan", CV, "00000000-0000-4000-8000-0000000000a2", { versi: 1, pengguna_uid: "uid-tak-ada", peran: "kasir" });
    expect([j.ok, j.kode]).toEqual([false, "PENGGUNA_TIDAK_DIKENAL"]);
    for (const m of [{ peran: "kasir" }, { aktif: false }]) {
      j = await pem.aksiSekali("ubah_keanggotaan", CV, crypto.randomUUID(), { versi: 1, pengguna_uid: "uid-pemilik-1", ...m });
      expect([j.ok, j.kode]).toEqual([false, "PEMILIK_TERAKHIR"]);
    }
    // with a second owner the first may step down
    j = await pem.aksiSekali("ubah_keanggotaan", CV, crypto.randomUUID(), { versi: 1, pengguna_uid: "uid-senior-1", peran: "pemilik" });
    expect(j.ok).toBe(true);
    j = await pem.aksiSekali("ubah_keanggotaan", CV, crypto.randomUUID(), { versi: 1, pengguna_uid: "uid-pemilik-1", peran: "kasir" });
    expect(j.ok).toBe(true);
  });
});
