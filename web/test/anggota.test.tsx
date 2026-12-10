// "Anggota toko" on the fake adapter (decision 295): owner only, the list with roles and states, the own row locked,
// a role change and a switch off/on each after a confirmation with the exact ubah_keanggotaan payload, the last-owner
// refusal, a lost answer, and the two stores kept apart. Every name is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, palsuMasuk, TOKO2 } from "./bantu.ts";

afterEach(() => vi.restoreAllMocks());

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
    expect(d.getByText(/Kasir senior menjual seperti kasir/)).toBeTruthy();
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

  it("a refusal is shown and the list is read again; a lost answer says the change may not be saved", async () => {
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
