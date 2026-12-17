// Exports every Firestore document (all collections and subcollections) to one JSON file.
// The free Spark plan has no managed backups, so this runs weekly in GitHub Actions
// (.github/workflows/maintenance.yml), which encrypts the file before storing it.
//
// Usage: node scripts/backup-firestore.mjs <output.json>
// Restore with scripts/restore-firestore.mjs.
// Cost: one read per document, once per run. (Every document of this app has data,
// so documents that only exist as parents of a subcollection are not searched for.)
import { writeFileSync } from 'node:fs';
import { DocumentReference, GeoPoint, Timestamp } from 'firebase-admin/firestore';
import { initAdmin } from './lib/admin.mjs';

const output = process.argv.slice(2).find(a => !a.startsWith('--'));
if (!output) throw new Error('Usage: node scripts/backup-firestore.mjs <output.json>');

const { db, projectId } = initAdmin();

/** JSON cannot hold Firestore types, so they are tagged and turned back on restore. */
function encode(value) {
  if (value instanceof Timestamp) return { __type: 'timestamp', seconds: value.seconds, nanoseconds: value.nanoseconds };
  if (value instanceof GeoPoint) return { __type: 'geopoint', latitude: value.latitude, longitude: value.longitude };
  if (value instanceof DocumentReference) return { __type: 'ref', path: value.path };
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) return { __type: 'bytes', base64: Buffer.from(value).toString('base64') };
  if (Array.isArray(value)) return value.map(encode);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v)]));
  return value;
}

const documents = [];

async function exportCollection(collection) {
  const snap = await collection.get();
  for (const doc of snap.docs) {
    documents.push({ path: doc.ref.path, data: encode(doc.data()) });
    for (const sub of await doc.ref.listCollections()) await exportCollection(sub);
  }
}

for (const collection of await db.listCollections()) await exportCollection(collection);

writeFileSync(
  output,
  JSON.stringify({ format: 1, projectId, exportedAt: new Date().toISOString(), count: documents.length, documents })
);
console.log(`Exported ${documents.length} documents to ${output}.`);
process.exit(0);
