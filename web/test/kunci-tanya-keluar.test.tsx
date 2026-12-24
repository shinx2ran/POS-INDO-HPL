// [rev 3.56] The lock screen's and the "Coba lagi" page's question before Keluar (a sale of this user is still in doubt): the keyboard
// keeps working when the question opens and closes, the question never shows once nothing is in doubt any more, and a full
// localStorage does not keep the right password from opening the lock.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { catatRagu, hapusRagu, PESAN_KELUAR_RAGU } from "../src/data/ragu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG } from "./bantu.ts";

const U = "uid-kasir-1";
function pasang(a: AdapterPalsu) {
  return render(<MemoryRouter initialEntries={["/kasir"]}>
    <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
}
async function masuk() {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("kasir@contoh.test", "sandi123");
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}
const ragu = () => ({ aksi: "simpan_nota" as const, toko: CV, tokos: [CV], kunci: kunciBaru(), muatan: { versi: 1 }, baris: 1, total: 95_000, waktu: SEKARANG.toISOString() });
const dlg = () => screen.findByRole("dialog", { name: "Layar terkunci" });
const tanpaKunci = () => waitFor(() => expect(screen.queryByRole("dialog", { name: "Layar terkunci" })).toBeNull());
/** Another tab locks (the uid) or opens (null) the screen. */
const kunciTab = (v: string | null) => act(() => {
  if (v) localStorage.setItem("pos:terkunci", v); else localStorage.removeItem("pos:terkunci");
  window.dispatchEvent(new StorageEvent("storage", { key: "pos:terkunci", newValue: v }));
});
/** Locked, with one sale of the signed-in cashier in doubt. */
async function terkunciRagu() {
  const u = userEvent.setup(); const a = await masuk();
  localStorage.setItem("pos:terkunci", U);
  const r = ragu(); catatRagu(U, r); pasang(a);
  return { u, a, r, k: await dlg() };
}
afterEach(() => { vi.restoreAllMocks(); cleanup(); localStorage.clear(); sessionStorage.clear(); });

describe("lock screen: the keyboard after Keluar has asked", () => {
  it("Enter on Keluar: the focus goes to the password box, and Tab reaches Batal and Keluar saja", async () => {
    const { u, a, k } = await terkunciRagu();
    within(k).getByRole("button", { name: "Keluar" }).focus();
    await u.keyboard("{Enter}");
    expect(k.textContent).toContain(PESAN_KELUAR_RAGU);
    expect(document.activeElement).toBe(screen.getByLabelText("Sandi"));
    const urutan: (string | null | undefined)[] = [];
    for (let i = 0; i < 3; i++) { await u.keyboard("{Tab}"); urutan.push(document.activeElement?.textContent); }
    expect(urutan).toEqual(["Buka", "Batal", "Keluar saja"]);
    await u.keyboard("{Enter}");
    await waitFor(() => expect(a.penggunaKini()).toBeNull());
  });
  it("Keluar by mouse, then the password typed as the message says: the lock opens, nobody is signed out", async () => {
    const { u, a, k } = await terkunciRagu();
    await u.click(within(k).getByRole("button", { name: "Keluar" }));
    await u.keyboard("sandi123{Enter}");
    await tanpaKunci();
    expect(a.penggunaKini()).toBe(U);
  });
  it("Batal: the focus is back in the password box", async () => {
    const { u, k } = await terkunciRagu();
    await u.click(within(k).getByRole("button", { name: "Keluar" }));
    await u.click(within(k).getByRole("button", { name: "Batal" }));
    expect(k.textContent).not.toContain(PESAN_KELUAR_RAGU);
    expect(document.activeElement).toBe(screen.getByLabelText("Sandi"));
    await u.keyboard("sandi123{Enter}");
    await tanpaKunci();
  });
  it("a key pressed while the focus is outside the card (a click beside it) puts the focus in the password box and reaches nothing underneath", async () => {
    const { u, a, k } = await terkunciRagu();
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).toBe(document.body);
    fireEvent.keyDown(document.body, { key: "F9" });
    expect(document.activeElement).toBe(screen.getByLabelText("Sandi"));
    await u.keyboard("sandi123{Enter}");
    await tanpaKunci();
    expect(a.log.filter((x) => x.aksi !== "buka_sesi_kas")).toEqual([]);
    expect(k).toBeTruthy();
  });
});

describe("lock screen: the question only while a sale is in doubt", () => {
  it("the question is open, another tab opens the lock and the nota is settled: the next lock starts without the question", async () => {
    const { u, k, r } = await terkunciRagu();
    await u.click(within(k).getByRole("button", { name: "Keluar" }));
    expect(k.textContent).toContain(PESAN_KELUAR_RAGU);
    kunciTab(null);
    await tanpaKunci();
    act(() => hapusRagu(U, r.kunci));
    kunciTab(U);
    expect((await dlg()).textContent).not.toContain(PESAN_KELUAR_RAGU);
  });
  it("another tab opens the lock while the question is open and the nota is NOT settled: the next lock still starts with the plain Keluar button", async () => {
    const { u, k } = await terkunciRagu();
    await u.click(within(k).getByRole("button", { name: "Keluar" }));
    kunciTab(null);
    await tanpaKunci();
    kunciTab(U);
    const k2 = await dlg();
    expect(k2.textContent).not.toContain(PESAN_KELUAR_RAGU);
    await u.click(within(k2).getByRole("button", { name: "Keluar" }));   // it asks again when pressed
    expect(k2.textContent).toContain(PESAN_KELUAR_RAGU);
  });
  it("the nota is settled while the question shows: the question goes, and Keluar then signs out at once", async () => {
    const { u, a, k, r } = await terkunciRagu();
    await u.click(within(k).getByRole("button", { name: "Keluar" }));
    act(() => hapusRagu(U, r.kunci));
    expect(k.textContent).not.toContain(PESAN_KELUAR_RAGU);
    await u.click(within(k).getByRole("button", { name: "Keluar" }));
    await waitFor(() => expect(a.penggunaKini()).toBeNull());
  });
});

describe("the 'Coba lagi' page: the question only while a sale is in doubt", () => {
  it("asked, then Coba lagi works and the nota is settled: when the page shows again later, the question is not there", async () => {
    const u = userEvent.setup(); const a = await masuk(); const r = ragu(); catatRagu(U, r);
    const asli = a.siapaSaya.bind(a);
    const s = vi.spyOn(a, "siapaSaya").mockRejectedValue(new Error("putus"));
    pasang(a);
    await u.click(await screen.findByRole("button", { name: "Keluar" }));
    expect(document.body.textContent).toContain(PESAN_KELUAR_RAGU);
    s.mockImplementation(asli);
    await u.click(screen.getByRole("button", { name: "Coba lagi" }));
    await waitFor(() => expect(document.body.textContent).not.toContain(PESAN_KELUAR_RAGU));
    act(() => hapusRagu(U, r.kunci));
    await act(async () => { await a.keluar(); });
    await screen.findByRole("form", { name: "Masuk" });
    s.mockRejectedValue(new Error("putus"));
    await act(async () => { await a.masuk("kasir@contoh.test", "sandi123"); });
    await screen.findByRole("button", { name: "Coba lagi" });
    expect(document.body.textContent).not.toContain(PESAN_KELUAR_RAGU);
  });
  it("the nota is settled (by another tab) while the question shows on that page: the question goes", async () => {
    const u = userEvent.setup(); const a = await masuk(); const r = ragu(); catatRagu(U, r);
    vi.spyOn(a, "siapaSaya").mockRejectedValue(new Error("putus"));
    pasang(a);
    await u.click(await screen.findByRole("button", { name: "Keluar" }));
    expect(document.body.textContent).toContain(PESAN_KELUAR_RAGU);
    act(() => hapusRagu(U, r.kunci));
    expect(document.body.textContent).not.toContain(PESAN_KELUAR_RAGU);
    await u.click(screen.getByRole("button", { name: "Keluar" }));
    await waitFor(() => expect(a.penggunaKini()).toBeNull());
  });
});

describe("lock screen: localStorage refuses every write", () => {
  const penuh = () => vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
  it("the right password still opens the lock", async () => {
    const { u, a } = await terkunciRagu(); penuh();
    await u.type(screen.getByLabelText("Sandi"), "sandi123{Enter}");
    await tanpaKunci();
    expect(a.penggunaKini()).toBe(U);
  });
  it("a wrong password still does not", async () => {
    const { u } = await terkunciRagu(); penuh();
    await u.type(screen.getByLabelText("Sandi"), "salah{Enter}");
    await screen.findByText("Email atau sandi salah");
    expect(screen.queryByRole("dialog", { name: "Layar terkunci" })).not.toBeNull();
  });
});

// [rev 3.56] re-check 4 (k4K-2, k4K-3)
describe("lock screen: findings of the second independent check", () => {
  it("a click beside the card, then the whole password typed at once: no character is lost and the lock opens", async () => {
    const { u, a } = await terkunciRagu();
    await u.click(await dlg());                    // the blue area beside the card
    await u.keyboard("sandi123{Enter}");
    await tanpaKunci();
    expect(a.penggunaKini()).toBe(U);
  });
  it("the focus on the page body (no click): the first character typed is not lost either", async () => {
    const { u } = await terkunciRagu();
    act(() => (document.activeElement as HTMLElement).blur());
    expect(document.activeElement).toBe(document.body);
    await u.keyboard("sandi123");
    expect((screen.getByLabelText("Sandi") as HTMLInputElement).value).toBe("sandi123");
  });
  it("a key that is no character, pressed outside the card, still does nothing but move the focus", async () => {
    const { u, a } = await terkunciRagu();
    for (const k of ["{F9}", "{Enter}", " ", "{Escape}", "{Control>}s{/Control}", "{Alt>}x{/Alt}"]) {
      act(() => (document.activeElement as HTMLElement).blur());
      await u.keyboard(k);
      expect(document.activeElement).toBe(screen.getByLabelText("Sandi"));
    }
    expect((screen.getByLabelText("Sandi") as HTMLInputElement).value).toBe("");
    expect(a.log.filter((x) => x.aksi !== "buka_sesi_kas")).toEqual([]);
    expect(a.penggunaKini()).toBe(U);
  });
  it("the record goes and a new one comes while the same lock is up: the question does not open by itself", async () => {
    const { u, k, r } = await terkunciRagu();
    await u.click(within(k).getByRole("button", { name: "Keluar" }));
    expect(k.textContent).toContain(PESAN_KELUAR_RAGU);
    act(() => hapusRagu(U, r.kunci));
    expect(k.textContent).not.toContain(PESAN_KELUAR_RAGU);
    const b = ragu();
    act(() => { catatRagu(U, b); window.dispatchEvent(new StorageEvent("storage", { key: `pos:ragu:${U}:${b.kunci}`, newValue: "x" })); });
    expect(k.textContent).not.toContain(PESAN_KELUAR_RAGU);
    expect(within(k).getAllByRole("button").map((x) => x.textContent)).toEqual(["Buka", "Keluar"]);
  });
  it("'Coba lagi' page: asked, signed out elsewhere, the same user signs in and the read still fails: the plain Keluar", async () => {
    const u = userEvent.setup(); const a = await masuk(); catatRagu(U, ragu());
    vi.spyOn(a, "siapaSaya").mockRejectedValue(new Error("putus"));
    pasang(a);
    await u.click(await screen.findByRole("button", { name: "Keluar" }));
    expect(document.body.textContent).toContain(PESAN_KELUAR_RAGU);
    await act(async () => { await a.keluar(); });
    await screen.findByRole("form", { name: "Masuk" });
    await act(async () => { await a.masuk("kasir@contoh.test", "sandi123"); });
    await screen.findByRole("button", { name: "Coba lagi" });
    expect(document.body.textContent).not.toContain(PESAN_KELUAR_RAGU);
  });
  it("'Coba lagi' page: the record goes and a new one comes: the question does not open by itself", async () => {
    const u = userEvent.setup(); const a = await masuk(); const r = ragu(); catatRagu(U, r);
    vi.spyOn(a, "siapaSaya").mockRejectedValue(new Error("putus"));
    pasang(a);
    await u.click(await screen.findByRole("button", { name: "Keluar" }));
    expect(document.body.textContent).toContain(PESAN_KELUAR_RAGU);
    act(() => hapusRagu(U, r.kunci));
    expect(document.body.textContent).not.toContain(PESAN_KELUAR_RAGU);
    const b = ragu();
    act(() => { catatRagu(U, b); window.dispatchEvent(new StorageEvent("storage", { key: `pos:ragu:${U}:${b.kunci}`, newValue: "x" })); });
    expect(document.body.textContent).not.toContain(PESAN_KELUAR_RAGU);
  });
});
