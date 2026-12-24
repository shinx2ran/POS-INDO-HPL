// [rev 3.56] For tests that move the device clock under an open page. To the screen lock that is time in which nobody touched the
// screen (KunciLayar, k6K-1: a machine that slept looks the same), so the first key or press after it, or the return to the page,
// shows the lock. The cashier opens it with the password, and the page underneath is as it was.
import { screen, waitFor, within } from "@testing-library/react";
import type userEvent from "@testing-library/user-event";
import { expect } from "vitest";

const kunci = () => screen.queryByRole("dialog", { name: "Layar terkunci" });

/** The lock is showing (or about to): type the password and wait until it is gone. */
export async function bukaKunciLayar(u: ReturnType<typeof userEvent.setup>, sandi = "sandi123"): Promise<void> {
  const k = await screen.findByRole("dialog", { name: "Layar terkunci" });
  await u.type(within(k).getByLabelText("Sandi"), `${sandi}{Enter}`);
  await waitFor(() => expect(kunci()).toBeNull());
}

/** The cashier comes back to the screen after the clock moved: the first press shows the lock, the password opens it. */
export async function kembaliKeLayar(u: ReturnType<typeof userEvent.setup>, sandi = "sandi123"): Promise<void> {
  await u.click(document.body);
  await bukaKunciLayar(u, sandi);
}
