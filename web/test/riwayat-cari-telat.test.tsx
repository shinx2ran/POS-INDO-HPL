// [rev 3.56] Riwayat: a slow lookup by number (the button, or a /riwayat?nota= link) that ends after the cashier moved on is dropped without a
// word, and no late read takes away the open nota: the money to hand back after a cancel is told only once. Every name and number is invented.
import { act, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { kunciBaru } from "../src/data/kirim.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { CV, muatanTunai, satuanDari } from "./bantu.ts";
import { hitung, isiPersetujuan, siapLayar, type U } from "./tekan-bantu.tsx";

/** The first two notas of the fake day: A is the one looked up, B the one opened from the list. Both are Rp 52.000 in cash. */
const A = "INV-261207-001";
const B = "INV-261207-002";
const KEMBALI = "Kembalikan Rp 52.000 tunai dari laci";
const CARI = "Cari nomor ini di semua tanggal";

/** The answers wait for `lepas`, which also gives the screen time to draw them. */
function tahanan() {
  let buka!: () => void;
  const t = new Promise<void>((r) => { buka = r; });
  return { t, n: 0, lepas: () => act(async () => { buka(); await new Promise((r) => setTimeout(r, 100)); }) };
}
/** Riwayat with A and B sold; the notas in `luar` are of another date: they are not in the list. */
async function siap(luar: string[], jalur = "/riwayat", sebelum?: (a: AdapterPalsu) => void) {
  return siapLayar("kasir@contoh.test", jalur, async (a) => {
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 });
    for (const nomor of [A, B]) {
      const j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(await satuanDari(a, CV, "LEM-0001"), "1", 52_000));
      expect((j.data as { nota: { nomor: string } } | null)?.nota.nomor).toBe(nomor);
    }
    const asli = a.riwayatHariIni.bind(a);
    a.riwayatHariIni = async (...x) => (await asli(...x)).filter((r) => !luar.includes(r.nomor));
    sebelum?.(a);
  });
}
/** The lookup of the nota `nomor` waits. */
function tahanCari(a: AdapterPalsu, nomor = A) {
  const asli = a.notaByNomor.bind(a);
  const k = tahanan();
  a.notaByNomor = async (toko, n) => { const j = await asli(toko, n); if (n === nomor) { k.n++; await k.t; } return j; };
  return k;
}
function tahanJawab(a: AdapterPalsu, aksi: string) {
  const asli = a.aksiSekali.bind(a);
  const k = tahanan();
  a.aksiSekali = async (...x) => { const j = await asli(...x); if (x[0] === aksi) { k.n++; await k.t; } return j; };
  return k;
}
const kotak = () => screen.getByPlaceholderText("Cari nomor, pembeli, kasir, jumlah, status");
const panel = () => screen.queryByRole("dialog", { name: "Detail nota" });
/** The number of the nota whose panel is open (its paper). */
const terbuka = () => [A, B].filter((n) => panel()?.textContent?.includes(n));
async function panelSiap() {
  const d = await screen.findByRole("dialog", { name: "Detail nota" });
  await within(d).findByLabelText("Alasan batal");
  return d;
}
async function buka(u: U, nomor: string) {
  await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(nomor));
  return panelSiap();
}
/** The number typed in the box; "Cari nomor ini di semua tanggal" can be pressed for it. */
async function ketik(u: U, nomor: string) {
  await u.clear(kotak());
  await waitFor(() => expect(screen.queryByRole("button", { name: CARI })).toBeNull());   // the button of the text before it (the box waits a moment)
  await u.type(kotak(), nomor);
  await waitFor(() => expect((screen.getByRole("button", { name: CARI }) as HTMLButtonElement).disabled).toBe(false));
}
async function cari(u: U, nomor: string) {
  await ketik(u, nomor);
  await u.click(screen.getByRole("button", { name: CARI }));
}
/** The reason typed, the approval asked: only "Setujui" is left to press. */
async function mintaBatal(u: U) {
  await u.type(screen.getByLabelText("Alasan batal"), "pembeli batal");
  await u.click(screen.getByRole("button", { name: "Batalkan nota" }));
  await isiPersetujuan(u);
}
const setujui = (u: U) => u.click(screen.getByRole("button", { name: "Setujui" }));

/** A is being looked up, slowly, and the cashier has opened B from the list. */
const CARA: [string, () => Promise<{ a: AdapterPalsu; u: U; k: ReturnType<typeof tahanCari> }>][] = [
  ["the button", async () => {
    const { a, u } = await siap([A]);
    await screen.findByText(B);
    const k = tahanCari(a);
    await cari(u, A);
    await waitFor(() => expect(k.n).toBe(1));
    await u.clear(kotak());
    await buka(u, B);
    return { a, u, k };
  }],
  ["a link", async () => {
    let k!: ReturnType<typeof tahanCari>;
    const { a, u } = await siap([], `/riwayat?nota=${A}`, (x) => { k = tahanCari(x); });
    await waitFor(() => expect(k.n).toBe(1));
    await buka(u, B);
    return { a, u, k };
  }],
];

describe.each(CARA)("a slow lookup of nota A by %s ends after nota B was opened", (_cara, mulai) => {
  it("while the reason is typed: B stays open with its reason", async () => {
    const { u, k } = await mulai();
    await u.type(screen.getByLabelText("Alasan batal"), "pembeli batal");
    await k.lepas();
    expect(terbuka()).toEqual([B]);
    expect((screen.getByLabelText("Alasan batal") as HTMLInputElement).value).toBe("pembeli batal");
  }, 60_000);

  it("while the PIN is typed: the approval of B stays open and B is cancelled, with its money to hand back", async () => {
    const { a, u, k } = await mulai();
    await mintaBatal(u);
    await k.lepas();
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).not.toBeNull();
    await setujui(u);
    await screen.findByText(`Nota ${B} dibatalkan`);
    expect(screen.queryByText(KEMBALI)).not.toBeNull();
    expect(hitung(a, "batalkan_nota")).toEqual([1, 1]);
  }, 60_000);

  it("while the cancel of B is on its way: its money to hand back is told", async () => {
    const { a, u, k } = await mulai();
    await mintaBatal(u);
    const b = tahanJawab(a, "batalkan_nota");
    await setujui(u);
    await waitFor(() => expect(b.n).toBe(1));
    await k.lepas();
    await b.lepas();
    expect(terbuka()).toEqual([B]);
    expect(screen.queryByText(KEMBALI)).not.toBeNull();
  }, 60_000);

  it("after B was closed again: nothing opens and nothing is said", async () => {
    const { u, k } = await mulai();
    await u.click(within(panel()!).getByRole("button", { name: "Tutup" }));
    await k.lepas();
    expect(panel()).toBeNull();
    expect(document.querySelectorAll("main [role=status]").length).toBe(0);
  }, 60_000);
});

describe("the lookup by number and the search text", () => {
  it("the text was changed meanwhile: A does not open; another number can be looked up at once, and A's late answer does not replace it", async () => {
    const { a, u } = await siap([A, B]);
    const k = tahanCari(a);
    await screen.findByText("Belum ada nota");
    await cari(u, A);
    await waitFor(() => expect(k.n).toBe(1));
    await cari(u, B);
    await panelSiap();
    await k.lepas();
    expect(terbuka()).toEqual([B]);
  }, 60_000);

  it("the text was cleared by 'Hapus pencarian' under the empty list: A does not open", async () => {
    const { a, u } = await siap([A]);
    const k = tahanCari(a);
    await screen.findByText(B);
    await cari(u, A);
    await waitFor(() => expect(k.n).toBe(1));
    await u.click(screen.getByText("Hapus pencarian"));
    await screen.findByText(B);
    await k.lepas();
    expect(panel()).toBeNull();
  }, 60_000);

  it("'Nota tidak ditemukan' of a number that is no longer in the box is not said", async () => {
    const { a, u } = await siap([A]);
    const k = tahanCari(a, "INV-261207-901");
    await screen.findByText(B);
    await cari(u, "INV-261207-901");
    await waitFor(() => expect(k.n).toBe(1));
    await ketik(u, "INV-261207-902");
    await k.lepas();
    expect(screen.queryByText("Nota tidak ditemukan")).toBeNull();
  }, 60_000);

  it("the cashier waits: A opens", async () => {
    const { a, u } = await siap([A]);
    const k = tahanCari(a);
    await screen.findByText(B);
    await cari(u, A);
    await waitFor(() => expect(k.n).toBe(1));
    expect((screen.getByRole("button", { name: CARI }) as HTMLButtonElement).disabled).toBe(true);
    await k.lepas();
    await panelSiap();
    expect(terbuka()).toEqual([A]);
  }, 60_000);
});

describe("the open nota and the late reads of the list", () => {
  it("no lookup is running: the cancel of B tells the money to hand back", async () => {
    const { u } = await siap([A]);
    await buka(u, B);
    await mintaBatal(u);
    await setujui(u);
    await screen.findByText("Nota ini sudah dibatalkan.");
    expect(terbuka()).toEqual([B]);
    expect(screen.queryByText(`Nota ${B} dibatalkan`)).not.toBeNull();
    expect(screen.queryByText(KEMBALI)).not.toBeNull();
  }, 60_000);

  it("the list read again after the cancel no longer holds B: the panel stays, with the money to hand back and B's new status", async () => {
    const luar = [A];
    const { u } = await siap(luar);
    await buka(u, B);
    await mintaBatal(u);
    luar.push(B);
    await setujui(u);
    await waitFor(() => expect(screen.queryByText(KEMBALI)).not.toBeNull());
    await screen.findByText("Belum ada nota");   // the new list is on screen
    expect(screen.queryByText(KEMBALI)).not.toBeNull();
    await screen.findByText("Nota ini sudah dibatalkan.");
  }, 60_000);

  it("the row of a cancelled nota that was found by number lands late: the nota opened after it stays open", async () => {
    const { a, u } = await siap([A, B]);
    await screen.findByText("Belum ada nota");
    await cari(u, A);
    await panelSiap();
    await mintaBatal(u);
    const asli = a.riwayatNota.bind(a);
    const k = tahanan();
    let idA = "";
    a.riwayatNota = async (toko, id) => { idA ||= id; const j = await asli(toko, id); if (id === idA) { k.n++; await k.t; } return j; };
    await setujui(u);
    await screen.findByText(KEMBALI);
    await waitFor(() => expect(k.n).toBe(1));
    await u.click(within(panel()!).getByRole("button", { name: "Tutup" }));
    await cari(u, B);
    await panelSiap();
    await k.lepas();
    expect(terbuka()).toEqual([B]);
  }, 60_000);
});
