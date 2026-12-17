# BudgetsManager

Web tool to create, manage and export budgets (presupuestos) as PDF. Angular 20 + Firebase (Auth, Firestore, Hosting), designed to stay within the free Spark plan and to work offline.

## Data model (Firestore)

| Path | Content |
| --- | --- |
| `user/{uid}` | `{ companyId?, isAdmin, email }`. Admins (no `companyId`) can switch between companies. |
| `user_temp/{email}` | Invitation created by an admin; the user claims it on first login. |
| `companies/{companyId}` | Company profile (also used in the PDF header). |
| `companies/{companyId}/catalog/tasks` | **One document** with every task: `{ items: { [id]: task } }`. |
| `companies/{companyId}/catalog/clients` | **One document** with every client. |
| `companies/{companyId}/budgets/{id}` | Budget. `updatedAt` (server time) drives the incremental sync. `versionImages` lists the photos/logos its saved versions use. Deleting removes the versions and leaves only `{ number, deleted: true }`. |
| `companies/{companyId}/budgets/{id}/versions/{vid}` | Saved PDF version: a frozen snapshot of the budget + company data (a few KB), not the PDF file. |

## How Firestore reads are kept low

- Firestore persistent cache (IndexedDB) is enabled with unlimited size; data is read from the device first.
- Budgets: only documents changed since the newest cached `updatedAt` are requested (`where updatedAt > last`). With no changes, opening the app costs 1 read instead of 1 per budget.
- Tasks and clients: 1 read each (single catalog document).
- Saved versions are only read when the versions dialog of a budget is opened.
- Writes do not wait for the server, so the app keeps working offline and syncs later.
- Security rules use the user's custom claims (`bm`, `cid`, `adm`), so requests cost no extra read. Users without claims yet (just invited, before the next sync) fall back to reading `user/{uid}`: 1 extra read per request.

## Offline

- The Angular service worker caches the app, translations, fonts and Cloudinary images.
- Firestore queues writes while offline. New images need a connection (they are uploaded to Cloudinary).

## Images (Cloudinary)

Photos and logos are uploaded straight from the browser (unsigned preset). An image is deleted from Cloudinary as soon as nothing uses it: no budget lists it, no saved version shows it (`versionImages`), and it is not the company logo. That happens when a photo is removed from a budget, a version is deleted, a budget is deleted, or a logo is replaced.

Deleting needs the Cloudinary API secret, so the app asks a small **Cloudflare Worker** (`cloudflare/image-cleaner`, free plan) to do it. The Worker checks the user's Firebase sign-in, that they belong to the company, and that the image is in that company's Cloudinary folder. Offline, or if the Worker fails, requests wait on the device and are retried.

Setting up the Worker once:

```bash
cd cloudflare/image-cleaner
# fill CLOUDINARY_API_KEY in wrangler.toml (Cloudinary console > Settings > API Keys)
npx wrangler@4 login
npx wrangler@4 deploy                              # prints the Worker URL
npx wrangler@4 secret put CLOUDINARY_API_SECRET    # paste the API secret
```

Then set `imageCleanerUrl` in `src/environments/environment.ts` to the printed URL and deploy the app. Until then no image is deleted (requests wait on each device).

## Administration

Admins open **Administración** from the account menu to create companies, invite users (by email, to one company or as admin of all), change a user's company or admin rights, and remove access.

1. Create the person's sign-in account in Firebase console > Authentication (email + password).
2. Invite that email in Administración. On their first sign-in the invitation becomes `user/{uid}`.

Changes to **existing** users are applied to their claims by the "Sync user claims" GitHub Action (every 3 hours, or run it by hand from the Actions tab right away). Removed users lose their sessions then, at the latest within one more hour.

## Development

```bash
npm start                 # against the real Firebase project
npm run emulators         # local Auth + Firestore emulators (needs Java 21+)
npm run seed:emulator     # test company user + admin in the emulators
npm run start:emulator    # app connected to the emulators
```

## Tests

```bash
npm run test:ci           # unit tests (budget maths, numbering, PDF content, translations)
npm run test:rules        # Firestore security rules against a throwaway emulator
npm run test:worker       # image cleaner Worker (token checks, company folders, CORS)
```

To try image deletion locally: copy `cloudflare/image-cleaner/.dev.vars.example` to `.dev.vars` and run `npm run dev` there (the emulator build calls `http://localhost:8787`). It talks to the real Cloudinary account with those keys.

On Windows `test:rules` may leave the emulator's Java process running; stop it before running it again.

## Deploy (GitHub Actions)

| Workflow | When | What |
| --- | --- | --- |
| `firebase-hosting-pull-request.yml` | Every PR | Tests + build, then a temporary preview URL (uses the **real** database). |
| `firebase-deploy.yml` | Push to `main` | Tests + build, then the live website. Nothing is deployed if a test fails. |
| `sync-claims.yml` | Every 3 h + manual | Copies `user/{uid}` into auth custom claims. |
| `backup.yml` | Sunday night + manual | Encrypted Firestore backup (artifact, 90 days). |

Firestore rules and indexes are deployed **by hand** when they change:

```bash
firebase deploy --only firestore
```

### GitHub secrets

| Secret | Used by | Content |
| --- | --- | --- |
| `FIREBASE_SERVICE_ACCOUNT_BUDGETSMANAGER` | PR preview, live deploy | Existing Firebase Hosting service account. |
| `FIREBASE_ADMIN_SERVICE_ACCOUNT` | Claims sync, backup | JSON key of a **separate** service account with *Firebase Authentication Admin* and *Cloud Datastore User*. |
| `BACKUP_PASSPHRASE` | Backup | Long random password. Keep a copy outside GitHub, or backups cannot be decrypted. |

The claims and backup scripts live in `scripts/` with their own dependencies (`npm ci --prefix scripts`). They target the emulators when `FIRESTORE_EMULATOR_HOST` / `FIREBASE_AUTH_EMULATOR_HOST` are set, or the real project with `FIREBASE_PROJECT_ID` + `GOOGLE_APPLICATION_CREDENTIALS`. All accept `--dry-run` where it makes sense.

### Restoring a backup

Download the artifact from the "Firestore backup" run, then:

```bash
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in firestore-YYYY-MM-DD.json.enc -out backup.json
node scripts/restore-firestore.mjs backup.json --only=companies/<companyId> --yes
```

### App Check (optional)

Set `appCheckSiteKey` in `src/environments/environment.ts` to a reCAPTCHA v3 site key registered in Firebase console > App Check. Watch the App Check metrics for a few days and only then enforce it for Firestore.
