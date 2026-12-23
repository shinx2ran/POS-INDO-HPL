// The browser asks before this page is refreshed or closed while `jaga` is true (the browser shows its own text). Kasir uses it while a
// sale is unfinished: the cart is only in this page's memory, and a sale whose save is unconfirmed could otherwise be typed a second time.
// While `jaga` is false there is no listener at all, so a refresh, a close and an app update go on as always. Moving inside the app never asks.
import { useEffect } from "react";

// preventDefault is the standard way to ask; returnValue is what Chrome before version 119 and some other browsers still need
const tanya = (e: BeforeUnloadEvent): void => { e.preventDefault(); e.returnValue = ""; };

export function useJagaTutup(jaga: boolean): void {
  useEffect(() => {
    if (!jaga) return;
    window.addEventListener("beforeunload", tanya);
    return () => window.removeEventListener("beforeunload", tanya);
  }, [jaga]);
}
