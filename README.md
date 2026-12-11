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
| `companies/{companyId}/budgets/{id}` | Budget. `updatedAt` (server time) drives the incremental sync; delete is soft (`deleted: true`). |
| `companies/{companyId}/budgets/{id}/versions/{vid}` | Saved PDF version: a frozen snapshot of the budget + company data (a few KB), not the PDF file. |
| `deleted_images/{id}` | Images removed from budgets, queued for a future Cloudinary cleanup job. |

## How Firestore reads are kept low

- Firestore persistent cache (IndexedDB) is enabled with unlimited size; data is read from the device first.
- Budgets: only documents changed since the newest cached `updatedAt` are requested (`where updatedAt > last`). With no changes, opening the app costs 1 read instead of 1 per budget.
- Tasks and clients: 1 read each (single catalog document).
- Saved versions are only read when the versions dialog of a budget is opened.
- Writes do not wait for the server, so the app keeps working offline and syncs later.
- Note: security rules look up `user/{uid}`, which adds 1 billed read per request.

## Offline

- The Angular service worker caches the app, translations, fonts and Cloudinary images.
- Firestore queues writes while offline. New images need a connection (they are uploaded to Cloudinary).

## Development

```bash
npm start                 # against the real Firebase project
npm run emulators         # local Auth + Firestore emulators (needs Java)
npm run seed:emulator     # test user + company in the emulators
npm run start:emulator    # app connected to the emulators
```

## Deploy

```bash
npm run build
firebase deploy --only hosting,firestore:rules
```

## Development server

To start a local development server, run:

```bash
ng serve
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Running unit tests

To execute unit tests with the [Karma](https://karma-runner.github.io) test runner, use the following command:

```bash
ng test
```

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.
