// Cloud Functions entry (Node 24, region asia-southeast2).
// Built to lib/ by `npm run build -w functions` (tools/emu.mjs builds it before starting the Functions emulator).
import { onCall } from "firebase-functions/https";
import { defineSecret } from "firebase-functions/params";
import { tanganiAksiPos } from "./aksi-pos.ts";
import { tanganiBacaBaris } from "./baca-baris-hitung.ts";
import { ambilPool } from "./db.ts";
import { bacaPepper, portalDataConnect, tanganiPin } from "./pin.ts";
import { portalDataConnectBuatTautan, tanganiBuatTautan } from "./tautan-buat.ts";
import { bacaPepperTautan, portalDataConnectTautan, tanganiTautan } from "./tautan-hitung.ts";

// Every callable runs as the service account pos-fungsi (7.3 [rev 3.8], decision 224). The full address is
// given when the project is known (firebase-tools sets GCLOUD_PROJECT while it reads this file at deploy): with
// the short form "pos-fungsi@" firebase-tools 15.38.1 tries to grant the secrets to the literal text and Google
// refuses "Invalid service account (pos-fungsi@)" (practice release 6, 8 Dec). With the full address it finds the
// access the owner already granted (release guide, blocks 4-6) and changes nothing. The emulator ignores it.
// functions/test/opsi.test.ts checks both forms.
const PROYEK = process.env.GCLOUD_PROJECT;
const AKUN = PROYEK ? `pos-fungsi@${PROYEK}.iam.gserviceaccount.com` : "pos-fungsi@";

// Route C (spec 7.3).
export const aksiPos = onCall({ region: "asia-southeast2", serviceAccount: AKUN, timeoutSeconds: 30, maxInstances: 2 },
  (req) => tanganiAksiPos(req, ambilPool()));

// The PIN function (2.3.5, 7.4): the pepper lives in Secret Manager, readable only by this function.
// [Builder decision] Memory and concurrency are set, not left to the defaults: each check runs one scrypt
// of about 32 MiB, so 4 at a time per instance stay well inside 512 MiB (concurrency above 1 needs cpu 1).
const PEPPER_PIN = defineSecret("PEPPER_PIN");
export const pinPos = onCall({ region: "asia-southeast2", serviceAccount: AKUN, timeoutSeconds: 30, maxInstances: 2, memory: "512MiB", cpu: 1,
  concurrency: 4, secrets: [PEPPER_PIN] },
  (req) => tanganiPin(req, portalDataConnect(), bacaPepper(PEPPER_PIN.value())));

// The count links (4.9, 7.6): the public function (no sign-in, jalur H) and the signed-in owner's link maker
// (jalur S). Their pepper is a secret of its own, so rotating it does not touch the PIN pepper. The pepper is
// read inside the handler, as pinPos does. [rev 3.10] (decision 240) The app's origins are not computed at module
// load: each handler reads the project at request time and refuses the call when it cannot (cekAsal, fail closed)
// or when a browser Origin is not the app's; the framework's cors answers the preflight.
const PEPPER_TAUTAN = defineSecret("PEPPER_TAUTAN");
export const tautanHitung = onCall({ region: "asia-southeast2", serviceAccount: AKUN, timeoutSeconds: 30, maxInstances: 2,
  secrets: [PEPPER_TAUTAN], cors: true },
  (req) => tanganiTautan(req, portalDataConnectTautan(), bacaPepperTautan(PEPPER_TAUTAN.value())));
export const buatTautanHitung = onCall({ region: "asia-southeast2", serviceAccount: AKUN, timeoutSeconds: 30, maxInstances: 2,
  secrets: [PEPPER_TAUTAN], cors: true },
  (req) => tanganiBuatTautan(req, portalDataConnectBuatTautan(), bacaPepperTautan(PEPPER_TAUTAN.value())));

// The count assistant (4.9, decisions 277 and 278): a public callable like tautanHitung (the link is the permission,
// same options, the same pepper) that reads the lines the phone could not read, through Claude. The key is the
// secret ANTHROPIC_API_KEY, set by the owner and read inside the handler. It is declared, so `firebase deploy` needs
// the secret to exist (release guide block 4b; tools/lib/rilis.mjs RAHASIA_FUNGSI checks it); the owner who wants the
// assistant off creates it with the word "kosong". A value that is empty, blank or "kosong" makes the function answer
// ASISTEN_TIDAK_TERSEDIA without calling anything, so the page falls back to "belum terbaca".
const ANTHROPIC_API_KEY = defineSecret("ANTHROPIC_API_KEY");
const kunciAnthropic = (): string => {
  try {
    return ANTHROPIC_API_KEY.value();
  } catch {
    return "";
  }
};
export const bacaBarisHitung = onCall({ region: "asia-southeast2", serviceAccount: AKUN, timeoutSeconds: 30, maxInstances: 2,
  secrets: [PEPPER_TAUTAN, ANTHROPIC_API_KEY], cors: true },
  (req) => tanganiBacaBaris(req, portalDataConnectTautan(), bacaPepperTautan(PEPPER_TAUTAN.value()), kunciAnthropic()));
