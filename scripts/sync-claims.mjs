// Copies each user's access (user/{uid}: companyId, isAdmin) into their Firebase Auth
// custom claims, so the Firestore rules can check access without reading user/{uid}
// on every request (one billed read saved per request).
//
//   claims = { bm: 1, cid?: companyId, adm?: true }     (bm marks "claims are present")
//
// Users whose access was reduced or removed also get their refresh tokens revoked, so
// the old claims stop working within an hour at most (when their ID token expires).
//
// Usage: node scripts/sync-claims.mjs [--dry-run]
// Runs every 3 hours in .github/workflows/sync-claims.yml and can be started by hand there.
import { dryRun, initAdmin } from './lib/admin.mjs';

const { db, auth } = initAdmin();

const profiles = new Map();
for (const doc of (await db.collection('user').get()).docs) profiles.set(doc.id, doc.data());

function desiredClaims(profile) {
  if (!profile) return null;
  return {
    bm: 1,
    ...(profile.companyId ? { cid: String(profile.companyId) } : {}),
    ...(profile.isAdmin === true ? { adm: true } : {}),
  };
}

const ours = claims => ({ bm: claims?.bm, cid: claims?.cid, adm: claims?.adm });
const same = (a, b) => a.bm === b.bm && a.cid === b.cid && a.adm === b.adm;

let checked = 0;
let updated = 0;
let revoked = 0;
let pageToken;
do {
  const page = await auth.listUsers(1000, pageToken);
  for (const user of page.users) {
    checked++;
    const current = user.customClaims ?? {};
    const desired = desiredClaims(profiles.get(user.uid));
    if (same(ours(current), ours(desired))) continue;

    // Keep any claim that is not ours; replace ours.
    const { bm, cid, adm, ...others } = current;
    const next = { ...others, ...(desired ?? {}) };
    const lostAccess = bm != null && (!desired || desired.cid !== cid || (adm === true && desired.adm !== true));

    console.log(
      `${dryRun ? '[dry run] ' : ''}${user.email ?? user.uid}: ${JSON.stringify(ours(current))} -> ${JSON.stringify(ours(desired))}` +
        (lostAccess ? ' (access reduced: revoking sessions)' : '')
    );
    if (dryRun) continue;
    await auth.setCustomUserClaims(user.uid, Object.keys(next).length ? next : null);
    updated++;
    if (lostAccess) {
      await auth.revokeRefreshTokens(user.uid);
      revoked++;
    }
  }
  pageToken = page.pageToken;
} while (pageToken);

console.log(`Checked ${checked} users, updated ${updated}, revoked sessions of ${revoked}.`);
process.exit(0);
