// Security rules tests. Run with:  npm run test:rules
// (starts a throwaway Firestore emulator, runs these tests with node:test, stops it).
import { after, before, beforeEach, describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';

const A = 'company-a';
const B = 'company-b';

let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-budgets',
    firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8') },
  });
});

after(() => env?.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await db.doc(`companies/${A}`).set({ name: 'A' });
    await db.doc(`companies/${B}`).set({ name: 'B' });
    await db.doc(`companies/${A}/budgets/b1`).set({ companyId: A, number: '2026-001' });
    await db.doc(`companies/${A}/budgets/b1/versions/v1`).set({ version: 1 });
    await db.doc(`companies/${A}/catalog/tasks`).set({ items: {} });
    // Users that only have a profile document (no custom claims yet).
    await db.doc('user/member-doc').set({ companyId: A, isAdmin: false, email: 'm@example.test' });
    await db.doc('user/admin-doc').set({ isAdmin: true, email: 'admin@example.test' });
    await db.doc('user_temp/new@example.test').set({ companyId: A, isAdmin: false, email: 'new@example.test' });
  });
});

const anon = () => env.unauthenticatedContext().firestore();
const memberByDoc = () => env.authenticatedContext('member-doc', { email: 'm@example.test' }).firestore();
const adminByDoc = () => env.authenticatedContext('admin-doc', { email: 'admin@example.test' }).firestore();
// Users with synced claims and NO profile document: proves the rules do not read it.
const memberByClaims = () => env.authenticatedContext('member-claims', { bm: 1, cid: A }).firestore();
const adminByClaims = () => env.authenticatedContext('admin-claims', { bm: 1, adm: true }).firestore();
const outsider = () => env.authenticatedContext('outsider', { email: 'x@example.test' }).firestore();
const invitee = () => env.authenticatedContext('new-user', { email: 'new@example.test' }).firestore();

describe('company data', () => {
  for (const [name, db] of [
    ['member by profile doc', memberByDoc],
    ['member by claims', memberByClaims],
  ]) {
    it(`${name} can use its own company`, async () => {
      await assertSucceeds(db().doc(`companies/${A}`).get());
      await assertSucceeds(db().doc(`companies/${A}/budgets/b1`).get());
      await assertSucceeds(db().collection(`companies/${A}/budgets`).get());
      await assertSucceeds(db().doc(`companies/${A}/catalog/tasks`).set({ items: { t1: { title: 'x' } } }));
      await assertSucceeds(db().doc(`companies/${A}/budgets/b2`).set({ companyId: A, number: '2026-002' }));
    });

    it(`${name} cannot touch another company`, async () => {
      await assertFails(db().doc(`companies/${B}`).get());
      await assertFails(db().collection(`companies/${B}/budgets`).get());
      await assertFails(db().doc(`companies/${B}/catalog/tasks`).get());
      await assertFails(db().doc(`companies/${B}/budgets/x`).set({ companyId: B }));
    });

    it(`${name} cannot list companies or hard-delete budgets`, async () => {
      await assertFails(db().collection('companies').get());
      await assertFails(db().doc(`companies/${A}/budgets/b1`).delete());
    });
  }

  it('rejects a budget whose companyId does not match its path', async () => {
    await assertFails(memberByClaims().doc(`companies/${A}/budgets/b3`).set({ companyId: B }));
  });

  it('only allows the tasks and clients catalogs', async () => {
    await assertSucceeds(memberByClaims().doc(`companies/${A}/catalog/clients`).set({ items: {} }));
    await assertFails(memberByClaims().doc(`companies/${A}/catalog/other`).set({ items: {} }));
  });

  it('lets a member delete a budget: versions removed, marker left', async () => {
    const db = memberByClaims();
    await assertSucceeds(db.doc(`companies/${A}/budgets/b1/versions/v1`).delete());
    await assertSucceeds(db.doc(`companies/${A}/budgets/b1`).set({ companyId: A, number: '2026-001', deleted: true }));
  });

  it('keeps saved PDF versions immutable', async () => {
    const db = memberByClaims();
    await assertSucceeds(db.doc(`companies/${A}/budgets/b1/versions/v2`).set({ version: 2 }));
    await assertFails(db.doc(`companies/${A}/budgets/b1/versions/v1`).update({ version: 9 }));
    await assertSucceeds(db.doc(`companies/${A}/budgets/b1/versions/v1`).delete());
  });

  it('denies everything to signed-out visitors and users without access', async () => {
    await assertFails(anon().doc(`companies/${A}`).get());
    await assertFails(outsider().doc(`companies/${A}`).get());
    await assertFails(outsider().doc(`companies/${A}/budgets/b1`).get());
  });
});

describe('admins', () => {
  for (const [name, db] of [
    ['admin by profile doc', adminByDoc],
    ['admin by claims', adminByClaims],
  ]) {
    it(`${name} sees and manages every company`, async () => {
      await assertSucceeds(db().collection('companies').get());
      await assertSucceeds(db().doc(`companies/${B}/budgets/b9`).set({ companyId: B }));
      await assertSucceeds(db().doc('companies/new-co').set({ name: 'New' }));
    });

    it(`${name} manages users and invitations`, async () => {
      await assertSucceeds(db().collection('user').get());
      await assertSucceeds(db().collection('user_temp').get());
      await assertSucceeds(db().doc('user_temp/other@example.test').set({ companyId: B, isAdmin: false, email: 'other@example.test' }));
      await assertSucceeds(db().doc('user_temp/new@example.test').delete());
      await assertSucceeds(db().doc('user/member-doc').update({ companyId: B }));
    });
  }

  it('a claim for another company does not grant admin rights', async () => {
    await assertFails(memberByClaims().collection('user').get());
    await assertFails(memberByClaims().doc('user_temp/x@example.test').set({ isAdmin: true }));
  });
});

describe('first login (invitation)', () => {
  it('lets the invited user copy exactly their invitation', async () => {
    const db = invitee();
    await assertSucceeds(db.doc('user_temp/new@example.test').get());
    await assertSucceeds(db.doc('user/new-user').set({ companyId: A, isAdmin: false, email: 'new@example.test' }));
    await assertSucceeds(db.doc('user_temp/new@example.test').delete());
  });

  it('rejects an invitation copied with extra rights', async () => {
    await assertFails(invitee().doc('user/new-user').set({ companyId: A, isAdmin: true, email: 'new@example.test' }));
    await assertFails(invitee().doc('user/new-user').set({ companyId: B, isAdmin: false, email: 'new@example.test' }));
  });

  it('does not let anyone create a profile without an invitation or edit their own', async () => {
    await assertFails(outsider().doc('user/outsider').set({ companyId: A, isAdmin: false, email: 'x@example.test' }));
    await assertFails(memberByDoc().doc('user/member-doc').update({ isAdmin: true }));
    await assertFails(outsider().doc('user_temp/new@example.test').get());
  });
});
