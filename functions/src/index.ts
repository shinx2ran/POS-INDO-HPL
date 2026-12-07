// Cloud Functions entry (Node 24, region asia-southeast2).
// Built to lib/ by `npm run build -w functions` (tools/emu.mjs builds it before starting the Functions emulator).
import { onCall } from "firebase-functions/https";
import { defineSecret } from "firebase-functions/params";
import { tanganiAksiPos } from "./aksi-pos.ts";
import { ambilPool } from "./db.ts";
import { bacaPepper, portalDataConnect, tanganiPin } from "./pin.ts";

// Every callable runs as the service account pos-fungsi (7.3 [rev 3.8], decision 224): "pos-fungsi@" is completed
// with the project by firebase-tools at deploy; the emulator ignores it. functions/test/opsi.test.ts checks it.
const AKUN = "pos-fungsi@";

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
