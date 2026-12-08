// The content wrapper gets data-gerak when the path changes, without remounting any page; reduced motion sets none.
import { act, render, screen } from "@testing-library/react";
import { useEffect, useRef } from "react";
import { MemoryRouter, Outlet, Route, Routes, useNavigate } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useGerak } from "../src/komponen/useGerak.ts";

const pasang: Record<string, number> = {};

function Halaman({ nama }: { nama: string }) {
  useEffect(() => {
    pasang[nama] = (pasang[nama] ?? 0) + 1;
  }, [nama]);
  return <p>{nama}</p>;
}

let ke: (p: string) => void = () => {};
function Rangka() {
  const isi = useRef<HTMLElement>(null);
  useGerak(isi);
  const nav = useNavigate();
  ke = (p) => nav(p);
  return <main ref={isi} data-testid="isi"><Outlet /></main>;
}

function tampil(awal = "/kasir") {
  for (const k of Object.keys(pasang)) delete pasang[k];
  return render(
    <MemoryRouter initialEntries={[awal]}>
      <Routes>
        <Route element={<Rangka />}>
          <Route path="/kasir" element={<Halaman nama="kasir" />} />
          <Route path="/riwayat" element={<Halaman nama="riwayat" />} />
          <Route path="/pembelian" element={<Halaman nama="pembelian" />} />
          <Route path="/pembelian/:id" element={<Halaman nama="detail" />} />
          <Route path="/opname" element={<div><Halaman nama="opname" /><div role="dialog">jendela</div></div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

const pergi = (p: string) => act(() => ke(p));

afterEach(() => vi.unstubAllGlobals());

describe("useGerak", () => {
  it("sets tab, push, pop on three navigations and mounts each page once per visit", () => {
    tampil();
    const isi = screen.getByTestId("isi");
    expect(isi.getAttribute("data-gerak")).toBeNull(); // first render: nothing plays
    pergi("/riwayat");
    expect(isi.getAttribute("data-gerak")).toBe("tab");
    pergi("/pembelian");
    pergi("/pembelian/7");
    expect(isi.getAttribute("data-gerak")).toBe("push");
    pergi("/pembelian");
    expect(isi.getAttribute("data-gerak")).toBe("pop");
    expect(pasang).toEqual({ kasir: 1, riwayat: 1, pembelian: 2, detail: 1 });
    expect(screen.getByTestId("isi")).toBe(isi); // same element throughout
  });

  it("drops the attribute when the animation ends", () => {
    tampil();
    const isi = screen.getByTestId("isi");
    pergi("/riwayat");
    act(() => { isi.dispatchEvent(new Event("animationend")); });
    expect(isi.getAttribute("data-gerak")).toBeNull();
  });

  it("does not animate when only the search changes", () => {
    tampil();
    const isi = screen.getByTestId("isi");
    pergi("/kasir?x=1");
    expect(isi.getAttribute("data-gerak")).toBeNull();
  });

  it("sets nothing with reduced motion", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
    tampil();
    const isi = screen.getByTestId("isi");
    pergi("/riwayat");
    pergi("/pembelian/7");
    expect(isi.getAttribute("data-gerak")).toBeNull();
  });

  it("stays still when the arriving page already shows a dialog", () => {
    tampil();
    pergi("/opname");
    expect(screen.getByTestId("isi").hasAttribute("data-gerak")).toBe(false);
  });

  it("drops the attribute by itself when no animation event comes (a hidden tab)", () => {
    vi.useFakeTimers();
    try {
      tampil();
      pergi("/riwayat");
      expect(screen.getByTestId("isi").getAttribute("data-gerak")).toBe("tab");
      act(() => { vi.advanceTimersByTime(450); });
      expect(screen.getByTestId("isi").hasAttribute("data-gerak")).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
