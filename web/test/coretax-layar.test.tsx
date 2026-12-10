// Coretax on screen: the nota detail's records and the "Catat Coretax" form (payload, checks, refusals, lost answer, who sees what), and the
// owner's "Tugas Coretax" screen (filters, paging, the wording of both kinds, the form from a row, a reload after a save).
// The fake backend stands in for the database. Every name and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import type { TugasCoretax } from "../src/data/jenis.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { HALAMAN_TUGAS } from "../src/hal/TugasCoretax.tsx";
import { CV, muatanTunai, palsuMasuk, SEKARANG, satuanDari } from "./bantu.ts";

// the screens read the device clock, the fake database its own: both say 7 Dec 2026
beforeEach(() => { pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0 }; vi.useFakeTimers({ toFake: ["Date"], now: SEKARANG, shouldAdvanceTime: true }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); pengaturanKirim.opsi = {}; });

function Lokasi() { const l = useLocation(); return <output data-testid="lokasi">{l.pathname + l.search}</output>; }
function pasang(a: AdapterPalsu, jalur: string) {
  localStorage.setItem("pos:perangkat", "PC kasir");
  return render(
    <MemoryRouter initialEntries={[jalur]}>
      <Lokasi />
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}
/** A faktur pajak nota and an eceran nota, sold today. */
async function jual(a: AdapterPalsu) {
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
  const s = await satuanDari(a, CV, "HPL-0001");
  const pel = (await a.daftarPelanggan(CV, "interior", 10, 0))[0]!;
  const kirim = async (ekstra: Record<string, unknown>, total = 185_000) => {
    let j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", total, ekstra));
    if (!j.ok && j.kode === "HARGA_BERUBAH") j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", (j.rincian as { total: number }).total, ekstra));
    expect(j.ok, j.kode).toBe(true);
    return (j.data as { nota: { id: string; nomor: string } }).nota;
  };
  return { faktur: await kirim({ jenis_nota: "faktur_pajak", pelanggan_id: pel.pelangganId }), eceran: await kirim({}) };
}
async function batalkan(a: AdapterPalsu, id: string) {
  const m = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "batalkan", nota_id: id, alasan: "uji", rincian: {} });
  const pid = (m.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
  await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-pemilik-1", pin: "222222" });
  const b = await a.aksiSekali("batalkan_nota", CV, kunciBaru(), { versi: 1, nota_id: id, alasan: "uji", persetujuan_id: pid, pengembalian: { metode: "tunai", referensi: null } });
  expect(b.ok, b.kode).toBe(true);
}
const catatLangsung = (a: AdapterPalsu, id: string, status = "Approved", nomor = "0400000000001") =>
  a.aksiSekali("catat_coretax", CV, kunciBaru(), { versi: 1, nota_id: id, coretax_nomor: nomor, coretax_tanggal: "2026-12-07", coretax_status: status });
const hariIni = () => "2026-12-07";
async function bukaDetail(u: ReturnType<typeof userEvent.setup>, nomor: string) {
  await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(nomor));
  return screen.findByRole("dialog", { name: "Detail nota" });
}
const kotak = (nama: string) => screen.getByLabelText(nama) as HTMLInputElement;

describe("nota detail: the Coretax records and the form", () => {
  it("a faktur nota shows 'Belum dicatat di Coretax' and a Catat Coretax button; the form sends exactly the payload, and the record then shows", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("pemilik@contoh.test");
    const { faktur } = await jual(a);
    pasang(a, "/riwayat");
    const d = await bukaDetail(u, faktur.nomor);
    expect(await within(d).findByText("Belum dicatat di Coretax")).toBeTruthy();
    await u.click(within(d).getByRole("button", { name: "Catat Coretax" }));
    const f = await screen.findByRole("dialog", { name: "Catat Coretax" });
    expect(f.getAttribute("aria-modal")).toBe("true");
    expect(kotak("Tanggal Coretax").value).toBe(hariIni());
    await u.type(kotak("Nomor Coretax"), "  0400000000001 ");
    await u.click(within(f).getByRole("button", { name: "Approved" }));
    expect(kotak("Status Coretax").value).toBe("Approved");
    await u.click(within(f).getByRole("button", { name: "Simpan catatan" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Catat Coretax" })).toBeNull());
    const kirim = a.log.filter((x) => x.aksi === "catat_coretax");
    expect(kirim).toHaveLength(1);
    expect(kirim[0]!.muatan).toEqual({ versi: 1, nota_id: faktur.id, coretax_nomor: "0400000000001", coretax_tanggal: hariIni(), coretax_status: "Approved" });
    const sebelum = await within(d).findByText(/0400000000001/);
    expect(sebelum.closest("li")!.textContent).toBe(`0400000000001 · ${hariIni()} · Approved`);
    expect(within(d).queryByText("Belum dicatat di Coretax")).toBeNull();
  });

  it("checks on the device: nothing is sent for a number with a space, an empty status or a date before the nota or in the future; the sentence says why", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("pemilik@contoh.test");
    const { faktur } = await jual(a);
    pasang(a, "/riwayat");
    const d = await bukaDetail(u, faktur.nomor);
    await u.click(await within(d).findByRole("button", { name: "Catat Coretax" }));
    const f = await screen.findByRole("dialog", { name: "Catat Coretax" });
    const simpan = () => u.click(within(f).getByRole("button", { name: "Simpan catatan" }));
    await simpan();
    expect(await within(f).findByText("Nomor Coretax wajib diisi")).toBeTruthy();
    await u.type(kotak("Nomor Coretax"), "0400 0000");
    await simpan();
    expect(await within(f).findByText("Nomor Coretax tidak boleh berisi spasi")).toBeTruthy();
    await u.clear(kotak("Nomor Coretax"));
    await u.type(kotak("Nomor Coretax"), "0400000000001");
    await simpan();
    expect(await within(f).findByText("Status Coretax wajib diisi")).toBeTruthy();
    await u.type(kotak("Status Coretax"), "Approved");
    // dates are typed straight into the date box
    const { fireEvent } = await import("@testing-library/react");
    fireEvent.change(kotak("Tanggal Coretax"), { target: { value: "2020-01-01" } });
    await simpan();
    expect(await within(f).findByText("Tanggal Coretax tidak boleh sebelum tanggal nota")).toBeTruthy();
    fireEvent.change(kotak("Tanggal Coretax"), { target: { value: "2099-01-01" } });
    await simpan();
    expect(await within(f).findByText("Tanggal Coretax tidak boleh di masa depan")).toBeTruthy();
    expect(a.log.filter((x) => x.aksi === "catat_coretax")).toHaveLength(0);
  });

  it("a refusal of the database is shown in words, the form stays, and the same request key goes again", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("pemilik@contoh.test");
    const { faktur } = await jual(a);
    pasang(a, "/riwayat");
    const d = await bukaDetail(u, faktur.nomor);
    await u.click(await within(d).findByRole("button", { name: "Catat Coretax" }));
    const f = await screen.findByRole("dialog", { name: "Catat Coretax" });
    await u.type(kotak("Nomor Coretax"), "0400000000001");
    await u.type(kotak("Status Coretax"), "Approved");
    // the database knows more than the device: the nota is refused as not a faktur (as if it had changed)
    const asli = a.aksiSekali.bind(a);
    let n = 0;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) =>
      ak === "catat_coretax" && n++ === 0 ? { ok: false, kode: "NOTA_BUKAN_FAKTUR", pesan: "x", rincian: null, ref_galat: null, peringatan: [], data: null } as never : asli(ak, toko, kunci, muatan));
    await u.click(within(f).getByRole("button", { name: "Simpan catatan" }));
    expect(await within(f).findByText("Nota ini bukan faktur pajak, jadi tidak dicatat di Coretax")).toBeTruthy();
    await u.click(within(f).getByRole("button", { name: "Simpan catatan" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Catat Coretax" })).toBeNull());
    const kunciKirim = a.log.filter((x) => x.aksi === "catat_coretax").map((x) => x.kunci);
    expect(kunciKirim).toHaveLength(1);
  });

  it("a lost answer locks the form; Kirim ulang sends the same request and the record is stored once", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("pemilik@contoh.test");
    const { faktur } = await jual(a);
    const asli = a.aksiSekali.bind(a);
    const k = { putus: true };
    const kunciDilihat: string[] = [];
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "catat_coretax") {
        kunciDilihat.push(kunci);
        if (k.putus) { await asli(ak, toko, kunci, muatan); throw new GalatTransport("Failed to fetch"); }   // written, the answer is lost
      }
      return asli(ak, toko, kunci, muatan);
    });
    pasang(a, "/riwayat");
    const d = await bukaDetail(u, faktur.nomor);
    await u.click(await within(d).findByRole("button", { name: "Catat Coretax" }));
    const f = await screen.findByRole("dialog", { name: "Catat Coretax" });
    await u.type(kotak("Nomor Coretax"), "0400000000001");
    await u.type(kotak("Status Coretax"), "Approved");
    await u.click(within(f).getByRole("button", { name: "Simpan catatan" }));
    expect(await within(f).findByText(/Pengiriman belum pasti/, {}, { timeout: 10_000 })).toBeTruthy();
    expect(kotak("Nomor Coretax").disabled).toBe(true);
    expect(within(f).queryByRole("button", { name: "Simpan catatan" })).toBeNull();
    k.putus = false;
    await u.click(within(f).getByRole("button", { name: "Kirim ulang" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Catat Coretax" })).toBeNull());
    expect(new Set(kunciDilihat).size).toBe(1);
    expect(await a.catatanCoretax(CV, faktur.id)).toHaveLength(1);
  }, 30_000);

  it("who sees what: an eceran nota has no Coretax part; the cashier none; the consultant sees the records but no button", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("pemilik@contoh.test");
    const { faktur, eceran } = await jual(a);
    await catatLangsung(a, faktur.id);
    const { unmount } = pasang(a, "/riwayat");
    let d = await bukaDetail(u, eceran.nomor);
    await waitFor(() => expect(within(d).getByRole("button", { name: "Cetak ulang" }).matches(":disabled")).toBe(false));
    expect(within(d).queryByLabelText("Catatan Coretax")).toBeNull();
    await u.click(within(d).getByRole("button", { name: "Tutup" }));
    d = await bukaDetail(u, faktur.nomor);
    expect(await within(d).findByText(/0400000000001/)).toBeTruthy();
    expect(within(d).getByRole("button", { name: "Catat Coretax" })).toBeTruthy();
    unmount();
    for (const [email, lihat] of [["kasir@contoh.test", false], ["konsultan@contoh.test", true]] as const) {
      await a.keluar();
      await a.masuk(email, "sandi123");
      const h = pasang(a, "/riwayat");
      const dd = await bukaDetail(userEvent.setup(), faktur.nomor);
      await waitFor(() => expect(within(dd).getByRole("button", { name: "Cetak ulang" }).matches(":disabled")).toBe(false));
      expect(within(dd).queryByRole("button", { name: "Catat Coretax" })).toBeNull();
      if (lihat) expect(await within(dd).findByText(/0400000000001/)).toBeTruthy();
      else expect(within(dd).queryByLabelText("Catatan Coretax")).toBeNull();
      h.unmount();
    }
  });
});

describe("Tugas Coretax", () => {
  /** A recorded faktur that was then cancelled: a pembatalan task. */
  async function tugasBatal() {
    const a = await palsuMasuk("pemilik@contoh.test");
    const { faktur } = await jual(a);
    await catatLangsung(a, faktur.id);
    await batalkan(a, faktur.id);
    return { a, faktur };
  }

  it("lists the open task with its words, the last record and a link to the nota; 'Selesai' and 'Semua' filter; the sidebar has the entry", async () => {
    const u = userEvent.setup();
    const { a, faktur } = await tugasBatal();
    pasang(a, "/tugas-coretax");
    const tabel = await screen.findByRole("table", { name: "Daftar tugas Coretax" });
    const baris = await within(tabel).findByTestId(/^tugas-/);
    expect(within(baris).getByText(`Batalkan faktur ${faktur.nomor} di Coretax, lalu catat statusnya dibatalkan`)).toBeTruthy();
    expect(baris.textContent).toContain("0400000000001");
    expect(baris.textContent).toContain("Approved");
    expect(within(baris).getByRole("link", { name: faktur.nomor }).getAttribute("href")).toBe(`/riwayat?nota=${encodeURIComponent(faktur.nomor)}`);
    expect(screen.getByRole("link", { name: "Tugas Coretax" })).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Selesai" }));
    expect(await screen.findByText("Belum ada tugas Coretax yang selesai")).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Semua" }));
    expect(await within(await screen.findByRole("table", { name: "Daftar tugas Coretax" })).findAllByTestId(/^tugas-/)).toHaveLength(1);
  });

  it("the row's action opens the form on the nota with status 'dibatalkan'; after the save the task is done and the list reloads", async () => {
    const u = userEvent.setup();
    const { a, faktur } = await tugasBatal();
    pasang(a, "/tugas-coretax");
    await u.click(await screen.findByRole("button", { name: `Catat Coretax ${faktur.nomor}` }));
    const f = await screen.findByRole("dialog", { name: "Catat Coretax" });
    expect(kotak("Status Coretax").value).toBe("dibatalkan");
    await u.type(kotak("Nomor Coretax"), "0400000000001");
    await u.click(within(f).getByRole("button", { name: "Simpan catatan" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Catat Coretax" })).toBeNull());
    expect(await screen.findByText(`Catatan Coretax nota ${faktur.nomor} disimpan`)).toBeTruthy();
    expect(await screen.findByText("Tidak ada tugas Coretax yang belum selesai")).toBeTruthy();
    const kirim = a.log.filter((x) => x.aksi === "catat_coretax").at(-1)!;
    expect(kirim.muatan).toMatchObject({ nota_id: faktur.id, coretax_status: "dibatalkan" });
    await u.click(screen.getByRole("button", { name: "Selesai" }));
    const baris = await screen.findByTestId(/^tugas-/);
    expect(baris.getAttribute("data-selesai")).toBe("ya");
    expect(baris.textContent).toMatch(/Selesai /);
    expect(within(baris).queryByRole("button", { name: /Catat Coretax/ })).toBeNull();
  });

  it("the wording of a replacement task names the replacement nota", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("pemilik@contoh.test");
    const baris: TugasCoretax = {
      tugasId: "t1", notaId: "n1", nomor: "F-LAMA", tanggal: "2026-12-01", total: 185_000, pelangganId: "p", pembeliNama: "CV Contoh Interior", jenisTugas: "perlu_pengganti",
      jenisEfektif: "perlu_pengganti", dibukaPada: "2026-12-07T03:00:00Z", coretaxNomor: "0400000000009", coretaxTanggal: "2026-12-02", coretaxStatus: "Approved",
      notaPenggantiId: "n2", notaPenggantiNomor: "F-BARU", notaTujuanId: "n2", notaTujuanNomor: "F-BARU", selesai: false, selesaiPada: null,
    };
    vi.spyOn(a, "tugasCoretax").mockResolvedValue([baris]);
    pasang(a, "/tugas-coretax");
    expect(await screen.findByText("Catat nota pengganti F-BARU di Coretax")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Catat Coretax F-BARU" })).toBeTruthy();
    void u;
  });

  it("pages by 50: 'Muat lagi' asks the next page and a row that shifted is not shown twice", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("pemilik@contoh.test");
    const buat = (i: number): TugasCoretax => ({
      tugasId: `t${i}`, notaId: `n${i}`, nomor: `F-${String(i).padStart(3, "0")}`, tanggal: "2026-12-01", total: 1000 + i, pelangganId: "p", pembeliNama: "Pembeli Contoh", jenisTugas: "perlu_pembatalan",
      jenisEfektif: "perlu_pembatalan", dibukaPada: "2026-12-07T03:00:00Z", coretaxNomor: null, coretaxTanggal: null, coretaxStatus: null,
      notaPenggantiId: null, notaPenggantiNomor: null, notaTujuanId: `n${i}`, notaTujuanNomor: `F-${String(i).padStart(3, "0")}`, selesai: false, selesaiPada: null,
    });
    const semua = Array.from({ length: HALAMAN_TUGAS + 5 }, (_, i) => buat(i));
    const panggil: [boolean | null, number, number][] = [];
    vi.spyOn(a, "tugasCoretax").mockImplementation(async (_t, selesai, batas, lewati) => {
      panggil.push([selesai, batas, lewati]);
      // the second read starts one row early: that row shifted into it
      return semua.slice(Math.max(0, lewati - (lewati ? 1 : 0)), lewati + batas);
    });
    pasang(a, "/tugas-coretax");
    await waitFor(async () => expect(await screen.findAllByTestId(/^tugas-/)).toHaveLength(HALAMAN_TUGAS));
    await u.click(screen.getByRole("button", { name: "Muat lagi" }));
    await waitFor(() => expect(screen.getAllByTestId(/^tugas-/)).toHaveLength(HALAMAN_TUGAS + 5));
    expect(panggil).toEqual([[false, HALAMAN_TUGAS, 0], [false, HALAMAN_TUGAS, HALAMAN_TUGAS]]);
    expect(screen.queryByRole("button", { name: "Muat lagi" })).toBeNull();
  });

  it("only the owner: a cashier gets the sentence, not the list, and no sidebar entry", async () => {
    const a = await palsuMasuk("kasir@contoh.test");
    const baca = vi.spyOn(a, "tugasCoretax");
    pasang(a, "/tugas-coretax");
    expect(await screen.findByText("Tugas Coretax hanya untuk pemilik.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Tugas Coretax" })).toBeNull();
    expect(baca).not.toHaveBeenCalled();
  });
});

describe("the Coretax form is modal, belongs to one nota and keeps its request across leaving the page", () => {
  /** Two faktur notas, each recorded and then cancelled: two pembatalan tasks. */
  async function duaTugas() {
    const a = await palsuMasuk("pemilik@contoh.test");
    const satu = await jual(a);
    const dua = await jual(a);
    for (const f of [satu.faktur, dua.faktur]) { await catatLangsung(a, f.id, "Approved", `04000000000${f === satu.faktur ? "01" : "02"}`); await batalkan(a, f.id); }
    return { a, A: satu.faktur, B: dua.faktur };
  }
  it("Tab and Shift+Tab stay inside the form, and everything behind it is inert", async () => {
    const u = userEvent.setup();
    const { a, A, B } = await duaTugas();
    pasang(a, "/tugas-coretax");
    await u.click(await screen.findByRole("button", { name: `Catat Coretax ${A.nomor}` }));
    const f = await screen.findByRole("dialog", { name: "Catat Coretax" });
    await waitFor(() => expect(document.activeElement).toBe(kotak("Nomor Coretax")));
    await u.tab({ shift: true });
    expect(f.contains(document.activeElement)).toBe(true);
    for (let n = 0; n < 8; n++) { await u.tab(); expect(f.contains(document.activeElement), `Tab ${n}`).toBe(true); }
    for (let n = 0; n < 8; n++) { await u.tab({ shift: true }); expect(f.contains(document.activeElement), `Shift+Tab ${n}`).toBe(true); }
    expect(screen.getByRole("button", { name: `Catat Coretax ${B.nomor}`, hidden: true }).closest("[inert]")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Muat ulang", hidden: true }).closest("[inert]")).not.toBeNull();
    expect(f.closest("[inert]")).toBeNull();
    // closing it frees the page again
    await u.click(within(f).getByRole("button", { name: "Batal" }));
    expect(screen.getByRole("button", { name: `Catat Coretax ${B.nomor}` }).closest("[inert]")).toBeNull();
  });

  it("a form belongs to its nota: reaching another row's button anyway gives an empty form with that nota's own status, and A's number is never sent for B", async () => {
    const u = userEvent.setup();
    const { a, A, B } = await duaTugas();
    pasang(a, "/tugas-coretax");
    await u.click(await screen.findByRole("button", { name: `Catat Coretax ${A.nomor}` }));
    await u.type(kotak("Nomor Coretax"), "AAAA111");
    expect(kotak("Status Coretax").value).toBe("dibatalkan");
    // (a click that gets past the inert page, as the review's repro did with Shift+Tab)
    const { fireEvent } = await import("@testing-library/react");
    fireEvent.click(screen.getByRole("button", { name: `Catat Coretax ${B.nomor}`, hidden: true }));
    await waitFor(() => expect(screen.getByText(new RegExp(`Nota ${B.nomor},`))).toBeTruthy());
    expect(kotak("Nomor Coretax").value).toBe("");
    await u.type(kotak("Nomor Coretax"), "BBBB222");
    await u.click(screen.getByRole("button", { name: "Simpan catatan" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Catat Coretax" })).toBeNull());
    const kirim = a.log.filter((x) => x.aksi === "catat_coretax").at(-1)!;
    expect(kirim.muatan).toMatchObject({ nota_id: B.id, coretax_nomor: "BBBB222" });
    // the success line names the nota that was sent
    expect(await screen.findByText(`Catatan Coretax nota ${B.nomor} disimpan`)).toBeTruthy();
  });

  it("a lost answer, then leaving the page and coming back: the form of that nota is locked as it was sent, and Kirim ulang uses the SAME key", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("pemilik@contoh.test");
    const { faktur } = await jual(a);
    const asli = a.aksiSekali.bind(a);
    const k = { putus: true };
    const kunciDilihat: string[] = [];
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "catat_coretax") {
        kunciDilihat.push(kunci);
        if (k.putus) throw new GalatTransport("Failed to fetch");   // never reaches the database
      }
      return asli(ak, toko, kunci, muatan);
    });
    pasang(a, "/riwayat");
    let d = await bukaDetail(u, faktur.nomor);
    await u.click(await within(d).findByRole("button", { name: "Catat Coretax" }));
    let f = await screen.findByRole("dialog", { name: "Catat Coretax" });
    await u.type(kotak("Nomor Coretax"), "0400000000001");
    await u.type(kotak("Status Coretax"), "Approved");
    await u.click(within(f).getByRole("button", { name: "Simpan catatan" }));
    expect(await within(f).findByText(/Pengiriman belum pasti/, {}, { timeout: 10_000 })).toBeTruthy();
    // leave the page (the form is locked: its only ways out are the page itself) and come back
    await u.click(screen.getByRole("link", { name: "Kas harian", hidden: true }));
    await screen.findByRole("heading", { name: /Kas/ });
    await u.click(screen.getByRole("link", { name: "Riwayat", hidden: true }));
    d = await bukaDetail(u, faktur.nomor);
    await u.click(await within(d).findByRole("button", { name: "Catat Coretax" }));
    f = await screen.findByRole("dialog", { name: "Catat Coretax" });
    expect(await within(f).findByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(kotak("Nomor Coretax").value).toBe("0400000000001");
    expect(kotak("Nomor Coretax").disabled).toBe(true);
    k.putus = false;
    await u.click(within(f).getByRole("button", { name: "Kirim ulang" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Catat Coretax" })).toBeNull());
    expect(new Set(kunciDilihat).size).toBe(1);
    expect(await a.catatanCoretax(CV, faktur.id)).toHaveLength(1);
  }, 40_000);
});

describe("a frozen Catat Coretax form can be left", () => {
  it("the button 'Tinggalkan halaman ini' leaves the page; the form of that nota is the frozen one when it is opened again, with the same key", async () => {
    const u = userEvent.setup();
    const a = await palsuMasuk("pemilik@contoh.test");
    const { faktur } = await jual(a);
    const asli = a.aksiSekali.bind(a);
    const k = { putus: true };
    const kunciDilihat: string[] = [];
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "catat_coretax") { kunciDilihat.push(kunci); if (k.putus) throw new GalatTransport("Failed to fetch"); }
      return asli(ak, toko, kunci, muatan);
    });
    pasang(a, "/riwayat");
    let d = await bukaDetail(u, faktur.nomor);
    await u.click(await within(d).findByRole("button", { name: "Catat Coretax" }));
    let f = await screen.findByRole("dialog", { name: "Catat Coretax" });
    await u.type(kotak("Nomor Coretax"), "0400000000001");
    await u.type(kotak("Status Coretax"), "Approved");
    await u.click(within(f).getByRole("button", { name: "Simpan catatan" }));
    expect(await within(f).findByText(/Pengiriman belum pasti/, {}, { timeout: 10_000 })).toBeTruthy();
    await u.click(within(f).getByRole("button", { name: "Tinggalkan halaman ini" }));
    await waitFor(() => expect(screen.getByTestId("lokasi").textContent).toBe("/kasir"));
    await u.click(screen.getByRole("link", { name: "Riwayat" }));
    d = await bukaDetail(u, faktur.nomor);
    await u.click(await within(d).findByRole("button", { name: "Catat Coretax" }));
    f = await screen.findByRole("dialog", { name: "Catat Coretax" });
    expect(await within(f).findByText(/Pengiriman belum pasti/)).toBeTruthy();
    k.putus = false;
    await u.click(within(f).getByRole("button", { name: "Kirim ulang" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Catat Coretax" })).toBeNull());
    expect(new Set(kunciDilihat).size).toBe(1);
  }, 40_000);
});

describe("Riwayat?nota=: the link from a task opens that nota", () => {
  it("opens the detail of the nota with that number, whatever its date, and takes the parameter out of the address", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    const { faktur } = await jual(a);
    pasang(a, `/riwayat?nota=${encodeURIComponent(faktur.nomor)}`);
    const d = await screen.findByRole("dialog", { name: "Detail nota" });
    expect(await within(d).findByRole("button", { name: "Catat Coretax" })).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("lokasi").textContent).toBe("/riwayat"));
  });
  it("a number that does not exist says so, and the parameter is gone", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    pasang(a, "/riwayat?nota=ZZZ-TIDAK-ADA");
    expect(await screen.findByText("Nota tidak ditemukan")).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("lokasi").textContent).toBe("/riwayat"));
    expect(screen.queryByRole("dialog", { name: "Detail nota" })).toBeNull();
  });
  it("a failed read says why, and the parameter is gone", async () => {
    const a = await palsuMasuk("pemilik@contoh.test");
    vi.spyOn(a, "notaByNomor").mockRejectedValue(new GalatTransport("Failed to fetch"));
    pasang(a, "/riwayat?nota=F-1");
    expect(await screen.findByText("Tidak ada koneksi")).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("lokasi").textContent).toBe("/riwayat"));
  });
});
