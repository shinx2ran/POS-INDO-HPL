// useBelakangInert: what a modal dialog makes inert behind it, and what it never touches (another modal such as the screen lock, the side menu,
// what was already inert), and that it undoes only its own marks. jsdom does not enforce `inert`, so the attributes are read.
import { cleanup, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { useBelakangInert } from "../src/komponen/useJebakFokus.ts";

function Form() {
  const ref = useRef<HTMLDivElement>(null);
  useBelakangInert(ref);
  return <div ref={ref} role="dialog" aria-modal="true" aria-label="Form">isi</div>;
}
afterEach(cleanup);

function pasang() {
  return render(
    <div id="akar">
      <aside id="menu-samping"><a href="/x">Menu</a></aside>
      <div id="bungkus"><main id="isi">halaman</main><Form /></div>
      <div id="kunci" role="dialog" aria-modal="true" aria-label="Layar terkunci"><input aria-label="Sandi" /></div>
      <div id="bungkus-kunci"><div role="dialog" aria-modal="true" aria-label="Lain"><input /></div></div>
      <div id="sudah" inert />
    </div>,
  );
}
const inert = (id: string) => document.getElementById(id)!.hasAttribute("inert");

describe("useBelakangInert", () => {
  it("the page behind is inert; another modal dialog, what holds one, the side menu and what was inert already are left as they are", () => {
    pasang();
    expect(inert("isi")).toBe(true);
    expect(inert("menu-samping")).toBe(false);
    expect(inert("kunci")).toBe(false);
    expect(inert("bungkus-kunci")).toBe(false);
    expect(inert("sudah")).toBe(true);
    expect(document.querySelector('[role="dialog"][aria-label="Layar terkunci"] input')!.closest("[inert]")).toBeNull();
  });

  it("freed again when the dialog closes, with no mark left behind", () => {
    const { rerender } = render(<div id="akar"><div id="isi">halaman</div><Form /><div id="sudah" inert /></div>);
    expect(inert("isi")).toBe(true);
    rerender(<div id="akar"><div id="isi">halaman</div><div id="sudah" inert /></div>);
    expect(inert("isi")).toBe(false);
    expect(document.getElementById("isi")!.hasAttribute("data-inert-oleh-dialog")).toBe(false);
    expect(inert("sudah")).toBe(true);
  });

  it("an element another party made inert after the dialog opened (its mark gone) is not freed by the dialog", () => {
    const { rerender } = render(<div id="akar"><div id="isi">halaman</div><Form /></div>);
    document.getElementById("isi")!.removeAttribute("data-inert-oleh-dialog");   // the other party's own `inert` now holds it
    rerender(<div id="akar"><div id="isi">halaman</div></div>);
    expect(inert("isi")).toBe(true);
  });
});
