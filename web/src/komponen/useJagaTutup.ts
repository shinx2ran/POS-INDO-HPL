// The browser asks before this page is refreshed or closed while `jaga` is true (the browser shows its own text). Kasir uses it while a
// sale is unfinished: the cart is only in this page's memory, and a sale whose save is unconfirmed could otherwise be typed a second time.
// While `jaga` is false there is no listener at all, so a refresh, a close and an app update go on as always. Moving inside the app never asks.
import { useEffect } from "react";

// preventDefault is the standard way to ask; returnValue is what Chrome before version 119 and some other browsers still need
const tanya = (e: BeforeUnloadEvent): void => { e.preventDefault(); e.returnValue = ""; };

export function useJagaTutup(jaga: boolean): void {
  useEffect(() => {
    if (!jaga) return;
    // [rev 3.56] a function of its own for each user of the hook: the browser keeps one function only once, so with a shared one the first user
    // to go off also took away the guard of the other (the kept Kasir and "Uji simpan serentak")
    const f = (e: BeforeUnloadEvent): void => tanya(e);
    window.addEventListener("beforeunload", f);
    return () => window.removeEventListener("beforeunload", f);
  }, [jaga]);
}
