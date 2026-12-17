// Shared Firebase Admin setup for the maintenance scripts (claims sync, image cleanup,
// backup/restore). They run in GitHub Actions or on your machine, never in the browser.
//
// Target selection:
//   - Emulators: set FIRESTORE_EMULATOR_HOST / FIREBASE_AUTH_EMULATOR_HOST
//     (e.g. localhost:8080 / localhost:9099). Project defaults to demo-budgets.
//   - Real project: set FIREBASE_PROJECT_ID and GOOGLE_APPLICATION_CREDENTIALS
//     (path to a service account JSON key).
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

export const usingEmulators = Boolean(process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST);

export function initAdmin() {
  const projectId = process.env.FIREBASE_PROJECT_ID || (usingEmulators ? 'demo-budgets' : undefined);
  if (!projectId) {
    throw new Error(
      'Set FIREBASE_PROJECT_ID (and GOOGLE_APPLICATION_CREDENTIALS) for the real project, ' +
        'or FIRESTORE_EMULATOR_HOST / FIREBASE_AUTH_EMULATOR_HOST for the emulators.'
    );
  }
  const app = initializeApp(usingEmulators ? { projectId } : { projectId, credential: applicationDefault() });
  console.log(`Target: ${projectId}${usingEmulators ? ' (emulators)' : ''}`);
  return { app, projectId, db: getFirestore(app), auth: getAuth(app) };
}

export const args = new Set(process.argv.slice(2));
export const dryRun = args.has('--dry-run');
