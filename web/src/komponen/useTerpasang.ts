// Whether the component is still on screen, for what happens after an await: an answer that lands after a form or dialog was closed must not
// act on what is open by then ([rev 3.54], PLAN.md R2g).
import { type RefObject, useEffect, useRef } from "react";

export function useTerpasang(): RefObject<boolean> {
  const terpasang = useRef(true);
  useEffect(() => {
    terpasang.current = true;
    return () => { terpasang.current = false; };
  }, []);
  return terpasang;
}
