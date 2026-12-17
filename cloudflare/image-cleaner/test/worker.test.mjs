// Run with: npm test  (in cloudflare/image-cleaner). No network: every external call is mocked.
import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import worker, { publicIdOf, resetKeyCacheForTests } from '../src/index.js';

const PROJECT = 'budgetsmanager';
const ORIGIN = 'https://budgetsmanager.web.app';
const env = {
  FIREBASE_PROJECT_ID: PROJECT,
  CLOUDINARY_CLOUD_NAME: 'avetrisbm',
  CLOUDINARY_API_KEY: 'key',
  CLOUDINARY_API_SECRET: 'secret',
  IMAGE_FOLDER: 'budget_manager',
  ALLOWED_ORIGINS: `${ORIGIN},http://localhost:4200`,
};

const img = id => `https://res.cloudinary.com/avetrisbm/image/upload/v1712345/${id}.jpg`;

// ------------------------------------------------------------- token signing
const { privateKey, publicKey } = await crypto.subtle.generateKey(
  { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
  true,
  ['sign', 'verify']
);
const publicJwk = { ...(await crypto.subtle.exportKey('jwk', publicKey)), kid: 'test-kid', alg: 'RS256', use: 'sig' };
const otherKeys = await crypto.subtle.generateKey(
  { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
  true,
  ['sign', 'verify']
);

const b64url = bytes => Buffer.from(bytes).toString('base64url');
async function token(claims = {}, { key = privateKey, kid = 'test-kid' } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' }));
  const body = b64url(
    JSON.stringify({
      aud: PROJECT,
      iss: `https://securetoken.google.com/${PROJECT}`,
      sub: 'user-1',
      iat: now - 10,
      exp: now + 3600,
      ...claims,
    })
  );
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${b64url(new Uint8Array(sig))}`;
}

// ------------------------------------------------------------- fake services
let assets; // publicId -> asset_folder
let profiles; // uid -> { companyId?, isAdmin? }
let deletedIds;
const realFetch = globalThis.fetch;

globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  if (url.hostname === 'www.googleapis.com') {
    return Response.json({ keys: [publicJwk] }, { headers: { 'Cache-Control': 'max-age=600' } });
  }
  if (url.hostname === 'firestore.googleapis.com') {
    const uid = decodeURIComponent(url.pathname.split('/').pop());
    const p = profiles[uid];
    if (!p) return Response.json({ error: { status: 'PERMISSION_DENIED' } }, { status: 403 });
    return Response.json({
      fields: {
        ...(p.companyId ? { companyId: { stringValue: p.companyId } } : {}),
        isAdmin: { booleanValue: p.isAdmin === true },
      },
    });
  }
  if (url.hostname === 'api.cloudinary.com') {
    assert.equal(init.headers.Authorization, `Basic ${btoa('key:secret')}`);
    const base = '/v1_1/avetrisbm/resources/image/upload';
    if ((init.method ?? 'GET') === 'DELETE') {
      const ids = url.searchParams.getAll('public_ids[]');
      deletedIds.push(...ids);
      return Response.json({ deleted: Object.fromEntries(ids.map(id => [id, 'deleted'])) });
    }
    const publicId = decodeURIComponent(url.pathname.slice(base.length + 1));
    if (!(publicId in assets)) return Response.json({ error: { message: 'not found' } }, { status: 404 });
    return Response.json({ public_id: publicId, asset_folder: assets[publicId] });
  }
  throw new Error(`unexpected fetch ${url}`);
};
after(() => (globalThis.fetch = realFetch));

beforeEach(() => {
  resetKeyCacheForTests();
  deletedIds = [];
  assets = {
    a1: 'budget_manager/company-a/budget-1',
    a2: 'budget_manager/company-a/logo',
    b1: 'budget_manager/company-b/budget-9',
  };
  profiles = { 'user-1': { companyId: 'company-a' } };
});

async function call({ auth, body, origin = ORIGIN, method = 'POST', path = '/delete' } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (origin) headers.Origin = origin;
  if (auth) headers.Authorization = `Bearer ${auth}`;
  const res = await worker.fetch(
    new Request(`https://cleaner.example.workers.dev${path}`, {
      method,
      headers,
      body: method === 'POST' ? JSON.stringify(body) : undefined,
    }),
    env
  );
  return { status: res.status, headers: res.headers, body: res.status === 204 ? null : await res.json() };
}

describe('image cleaner worker', () => {
  it('deletes images of the caller\'s company (profile document, no claims)', async () => {
    const res = await call({ auth: await token(), body: { companyId: 'company-a', urls: [img('a1'), img('a2')] } });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.results, { [img('a1')]: 'deleted', [img('a2')]: 'deleted' });
    assert.deepEqual(deletedIds.sort(), ['a1', 'a2']);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  });

  it('uses synced claims when present', async () => {
    profiles = {}; // the profile is not needed
    const res = await call({ auth: await token({ bm: 1, cid: 'company-a' }), body: { companyId: 'company-a', urls: [img('a1')] } });
    assert.deepEqual(res.body.results, { [img('a1')]: 'deleted' });
  });

  it('lets admins delete in any company', async () => {
    const res = await call({ auth: await token({ bm: 1, adm: true }), body: { companyId: 'company-b', urls: [img('b1')] } });
    assert.deepEqual(res.body.results, { [img('b1')]: 'deleted' });
  });

  it('refuses another company', async () => {
    const res = await call({ auth: await token(), body: { companyId: 'company-b', urls: [img('b1')] } });
    assert.equal(res.status, 403);
    assert.deepEqual(deletedIds, []);
  });

  it('never deletes an image stored in another company\'s folder', async () => {
    const res = await call({ auth: await token(), body: { companyId: 'company-a', urls: [img('b1'), img('a1')] } });
    assert.deepEqual(res.body.results, { [img('b1')]: 'forbidden', [img('a1')]: 'deleted' });
    assert.deepEqual(deletedIds, ['a1']);
  });

  it('rejects URLs of other Cloudinary accounts or other sites', async () => {
    const res = await call({
      auth: await token(),
      body: {
        companyId: 'company-a',
        urls: ['https://res.cloudinary.com/someoneelse/image/upload/v1/a1.jpg', 'https://evil.example/a1.jpg', 'nonsense'],
      },
    });
    assert.deepEqual(Object.values(res.body.results), ['invalid', 'invalid', 'invalid']);
    assert.deepEqual(deletedIds, []);
  });

  it('reports images that no longer exist as not_found', async () => {
    const res = await call({ auth: await token(), body: { companyId: 'company-a', urls: [img('gone')] } });
    assert.deepEqual(res.body.results, { [img('gone')]: 'not_found' });
  });

  it('rejects missing, forged, expired and foreign tokens', async () => {
    const body = { companyId: 'company-a', urls: [img('a1')] };
    assert.equal((await call({ body })).status, 401);
    assert.equal((await call({ auth: await token({}, { key: otherKeys.privateKey }), body })).status, 401);
    assert.equal((await call({ auth: await token({}, { kid: 'unknown' }), body })).status, 401);
    assert.equal((await call({ auth: await token({ exp: Math.floor(Date.now() / 1000) - 1 }), body })).status, 401);
    assert.equal((await call({ auth: await token({ aud: 'other-project' }), body })).status, 401);
    const unsigned = (await token()).split('.').slice(0, 2).join('.') + '.';
    assert.equal((await call({ auth: unsigned, body })).status, 401);
    assert.deepEqual(deletedIds, []);
  });

  it('only answers allowed origins', async () => {
    const body = { companyId: 'company-a', urls: [img('a1')] };
    assert.equal((await call({ auth: await token(), body, origin: 'https://evil.example' })).status, 403);
    assert.equal((await call({ auth: await token(), body, origin: null })).status, 403);
    assert.equal((await call({ method: 'OPTIONS' })).status, 204);
    assert.deepEqual(deletedIds, []);
  });

  it('validates the request body', async () => {
    const auth = await token();
    assert.equal((await call({ auth, body: { companyId: 'company-a', urls: [] } })).status, 400);
    assert.equal((await call({ auth, body: { companyId: '../x', urls: [img('a1')] } })).status, 400);
    const many = Array.from({ length: 51 }, (_, i) => img(`x${i}`));
    assert.equal((await call({ auth, body: { companyId: 'company-a', urls: many } })).status, 400);
    assert.equal((await call({ auth, body: {}, path: '/other' })).status, 404);
  });

  it('extracts public ids, with folders and transformations', () => {
    assert.equal(publicIdOf(img('a1'), env), 'a1');
    assert.equal(publicIdOf('https://res.cloudinary.com/avetrisbm/image/upload/c_limit,w_400/v1/f/g/h.png', env), 'f/g/h');
    assert.equal(publicIdOf('http://res.cloudinary.com/avetrisbm/image/upload/v1/a1.jpg', env), null);
  });
});
