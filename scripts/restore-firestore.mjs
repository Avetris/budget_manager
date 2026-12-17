// Writes the documents of a backup made by backup-firestore.mjs back into Firestore.
// Existing documents with the same path are overwritten; other documents are left alone.
//
// Usage: node scripts/restore-firestore.mjs <backup.json> [--only=companies/xyz] [--yes]
//   --only=<path prefix>  restore just part of the backup (e.g. one company)
//   --yes                 required when the target is the real project (not the emulators)
//
// To decrypt a backup downloaded from GitHub Actions first:
//   openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in backup.json.enc -out backup.json
import { readFileSync } from 'node:fs';
import { GeoPoint, Timestamp } from 'firebase-admin/firestore';
import { args, initAdmin, usingEmulators } from './lib/admin.mjs';

const input = process.argv.slice(2).find(a => !a.startsWith('--'));
if (!input) throw new Error('Usage: node scripts/restore-firestore.mjs <backup.json> [--only=prefix] [--yes]');
const only = process.argv.slice(2).find(a => a.startsWith('--only='))?.slice('--only='.length);

const { db, projectId } = initAdmin();
if (!usingEmulators && !args.has('--yes')) {
  throw new Error(`This would overwrite documents in the real project "${projectId}". Re-run with --yes to confirm.`);
}

function decode(value) {
  if (Array.isArray(value)) return value.map(decode);
  if (value && typeof value === 'object') {
    switch (value.__type) {
      case 'timestamp': return new Timestamp(value.seconds, value.nanoseconds);
      case 'geopoint': return new GeoPoint(value.latitude, value.longitude);
      case 'ref': return db.doc(value.path);
      case 'bytes': return Buffer.from(value.base64, 'base64');
      default: return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, decode(v)]));
    }
  }
  return value;
}

const backup = JSON.parse(readFileSync(input, 'utf8'));
if (backup.format !== 1) throw new Error('Unknown backup format.');
const docs = backup.documents.filter(d => !only || d.path === only || d.path.startsWith(`${only}/`));
console.log(`Backup of ${backup.projectId} from ${backup.exportedAt}: restoring ${docs.length} of ${backup.count} documents.`);

for (let i = 0; i < docs.length; i += 400) {
  const batch = db.batch();
  docs.slice(i, i + 400).forEach(d => batch.set(db.doc(d.path), decode(d.data)));
  await batch.commit();
}
console.log('Done.');
process.exit(0);
