// Seeds the LOCAL Firebase emulators (never the real project) with a test user and company.
// Usage: npm run emulators   (in one terminal)
//        npm run seed:emulator
//        npm run start:emulator  -> sign in with the credentials below.
const PROJECT = 'demo-budgets';
const AUTH = 'http://localhost:9099';
const FIRESTORE = `http://localhost:8080/v1/projects/${PROJECT}/databases/(default)/documents`;

export const TEST_USER = { email: 'demo@example.test', password: 'demo-password-123' };
const COMPANY_ID = 'demo-company';

const toFields = obj =>
  Object.fromEntries(
    Object.entries(obj).map(([k, v]) => {
      if (typeof v === 'boolean') return [k, { booleanValue: v }];
      if (typeof v === 'number') return [k, { doubleValue: v }];
      if (Array.isArray(v)) return [k, { arrayValue: { values: v.map(s => ({ stringValue: s })) } }];
      return [k, { stringValue: String(v) }];
    })
  );

async function put(path, data) {
  const res = await fetch(`${FIRESTORE}/${path}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ fields: toFields(data) }),
  });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
}

const signUp = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ ...TEST_USER, returnSecureToken: true }),
});
let uid = (await signUp.json()).localId;
if (!uid) {
  const signIn = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...TEST_USER, returnSecureToken: true }),
  });
  uid = (await signIn.json()).localId;
}

await put(`user/${uid}`, { companyId: COMPANY_ID, isAdmin: false, email: TEST_USER.email });
await put(`companies/${COMPANY_ID}`, {
  name: 'Demo Reformas S.L.',
  nif: 'B00000000',
  email: 'info@example.test',
  phone: '900 000 000',
  web: 'www.example.test',
  street: 'C/ Ejemplo 1',
  city: '48000 Bilbao (Bizkaia)',
  icon: '',
  header: ['TRABAJOS VERTICALES', 'IMPERMEABILIZACIÓN', 'PINTURA'],
  conditions: 'Condición de ejemplo 1.\nCondición de ejemplo 2.',
  garanty: 'Garantía de 1 año en acabados.',
});
console.log(`Seeded emulator. Sign in with ${TEST_USER.email} (password in scripts/seed-emulator.mjs).`);
