// Cloudflare Worker that deletes budget images from Cloudinary for the BudgetsManager app.
//
// Deleting needs the Cloudinary API secret, which must never be in the browser. The app
// decides when an image is no longer used (no budget and no saved version uses it) and
// calls this endpoint; the Worker checks who is asking and that the image belongs to
// their company, then deletes it.
//
//   POST /delete   Authorization: Bearer <Firebase ID token>
//                  { "companyId": "...", "urls": ["https://res.cloudinary.com/..."] }
//   -> 200 { "results": { "<url>": "deleted" | "not_found" | "forbidden" | "invalid" | "error" } }
//
// Configuration (wrangler.toml [vars] + `wrangler secret put CLOUDINARY_API_SECRET`):
//   FIREBASE_PROJECT_ID, CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET,
//   ALLOWED_ORIGINS (comma separated), IMAGE_FOLDER (default budget_manager)
// Local testing only: FIREBASE_EMULATOR=true accepts unsigned emulator tokens and
// FIRESTORE_URL / CLOUDINARY_API_URL point to local servers. Never set them in production.

const GOOGLE_JWKS = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const MAX_URLS = 50;

let jwksCache = { keys: null, expires: 0 };

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: cors ? 204 : 403, headers: cors ?? {} });
    if (!cors) return json({ error: 'origin not allowed' }, 403);

    const url = new URL(request.url);
    if (request.method !== 'POST' || url.pathname !== '/delete') return json({ error: 'not found' }, 404, cors);

    let user;
    try {
      user = await verifyIdToken(request.headers.get('Authorization'), env);
    } catch (error) {
      return json({ error: 'unauthenticated', detail: String(error.message ?? error) }, 401, cors);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: 'invalid body' }, 400, cors);
    }
    const companyId = typeof body?.companyId === 'string' ? body.companyId : '';
    const urls = Array.isArray(body?.urls) ? [...new Set(body.urls.filter(u => typeof u === 'string'))] : [];
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(companyId) || urls.length === 0 || urls.length > MAX_URLS) {
      return json({ error: 'invalid body' }, 400, cors);
    }

    if (!(await canUseCompany(user, companyId, env))) return json({ error: 'forbidden' }, 403, cors);

    const results = {};
    const toDelete = new Map(); // publicId -> url
    for (const imageUrl of urls) {
      const publicId = publicIdOf(imageUrl, env);
      if (!publicId) {
        results[imageUrl] = 'invalid';
        continue;
      }
      try {
        const owner = await assetFolderOf(publicId, env);
        if (owner === null) results[imageUrl] = 'not_found';
        else if (belongsToCompany(owner, companyId, env)) toDelete.set(publicId, imageUrl);
        else results[imageUrl] = 'forbidden';
      } catch (error) {
        console.error('lookup failed', publicId, error);
        results[imageUrl] = 'error';
      }
    }

    if (toDelete.size > 0) {
      try {
        const deleted = await destroy([...toDelete.keys()], env);
        for (const [publicId, imageUrl] of toDelete) {
          const status = deleted[publicId];
          results[imageUrl] = status === 'deleted' || status === 'not_found' ? status : 'error';
        }
      } catch (error) {
        console.error('delete failed', error);
        for (const imageUrl of toDelete.values()) results[imageUrl] = 'error';
      }
    }

    return json({ results }, 200, cors);
  },
};

// ---------------------------------------------------------------- HTTP helpers

function json(data, status, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin');
  const allowed = String(env.ALLOWED_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return null;
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

// ---------------------------------------------------------------- Firebase auth

function b64urlDecode(part) {
  const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
  return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
}

const decodeJson = part => JSON.parse(new TextDecoder().decode(b64urlDecode(part)));

async function googleKeys() {
  if (jwksCache.keys && Date.now() < jwksCache.expires) return jwksCache.keys;
  const res = await fetch(GOOGLE_JWKS);
  if (!res.ok) throw new Error(`could not load signing keys (${res.status})`);
  const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('Cache-Control') ?? '')?.[1] ?? 3600);
  jwksCache = { keys: (await res.json()).keys, expires: Date.now() + maxAge * 1000 };
  return jwksCache.keys;
}

/** Verifies a Firebase Auth ID token (RS256, signed by Google) and returns its claims. */
export async function verifyIdToken(header, env) {
  const token = /^Bearer (.+)$/.exec(header ?? '')?.[1];
  if (!token) throw new Error('missing token');
  const [h, p, s] = token.split('.');
  if (!h || !p) throw new Error('malformed token');
  const head = decodeJson(h);
  const claims = decodeJson(p);

  const projectId = env.FIREBASE_PROJECT_ID;
  const now = Math.floor(Date.now() / 1000);
  if (claims.aud !== projectId) throw new Error('wrong audience');
  if (claims.iss !== `https://securetoken.google.com/${projectId}`) throw new Error('wrong issuer');
  if (typeof claims.sub !== 'string' || !claims.sub) throw new Error('no subject');
  if (!(claims.exp > now)) throw new Error('expired');
  if (!(claims.iat <= now + 300)) throw new Error('issued in the future');

  if (env.FIREBASE_EMULATOR === 'true') return { ...claims, __raw: token }; // emulator tokens are unsigned

  if (head.alg !== 'RS256' || !head.kid || !s) throw new Error('unsupported token');
  const jwk = (await googleKeys()).find(k => k.kid === head.kid);
  if (!jwk) throw new Error('unknown signing key');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlDecode(s), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) throw new Error('bad signature');
  // The raw token is kept to read the user's profile with their own permissions.
  return { ...claims, __raw: token };
}

/**
 * Same access rules as Firestore: synced custom claims (bm/cid/adm) when present,
 * otherwise the user's profile document, read with the user's own token.
 */
async function canUseCompany(claims, companyId, env) {
  if (claims.bm != null) return claims.adm === true || claims.cid === companyId;
  const base = env.FIRESTORE_URL || 'https://firestore.googleapis.com';
  const res = await fetch(
    `${base}/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents/user/${encodeURIComponent(claims.sub)}`,
    { headers: { Authorization: `Bearer ${claims.__raw}` } }
  );
  if (!res.ok) return false;
  const fields = (await res.json()).fields ?? {};
  return fields.isAdmin?.booleanValue === true || fields.companyId?.stringValue === companyId;
}

// ---------------------------------------------------------------- Cloudinary

const folderRoot = env => (env.IMAGE_FOLDER || 'budget_manager').replace(/\/+$/, '');

/** Public id of an image of OUR Cloudinary account, or null for any other URL. */
export function publicIdOf(url, env) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'res.cloudinary.com') return null;
  const prefix = `/${env.CLOUDINARY_CLOUD_NAME}/image/upload/`;
  if (!parsed.pathname.startsWith(prefix)) return null;
  const match = /^(?:[^/]+\/)*?v\d+\/(.+)\.[a-z0-9]+$/i.exec(decodeURIComponent(parsed.pathname.slice(prefix.length)));
  return match ? match[1] : null;
}

function belongsToCompany({ assetFolder, publicId }, companyId, env) {
  const prefix = `${folderRoot(env)}/${companyId}/`;
  return (assetFolder ? `${assetFolder}/` : '').startsWith(prefix) || publicId.startsWith(prefix);
}

function cloudinaryAuth(env) {
  return `Basic ${btoa(`${env.CLOUDINARY_API_KEY}:${env.CLOUDINARY_API_SECRET}`)}`;
}

const apiBase = env => `${env.CLOUDINARY_API_URL || 'https://api.cloudinary.com'}/v1_1/${env.CLOUDINARY_CLOUD_NAME}`;

/** Where the image lives (its folder decides which company owns it); null if it does not exist. */
async function assetFolderOf(publicId, env) {
  const path = publicId.split('/').map(encodeURIComponent).join('/');
  const res = await fetch(`${apiBase(env)}/resources/image/upload/${path}`, { headers: { Authorization: cloudinaryAuth(env) } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Cloudinary lookup ${res.status}`);
  const data = await res.json();
  return { assetFolder: data.asset_folder ?? data.folder ?? '', publicId: data.public_id ?? publicId };
}

async function destroy(publicIds, env) {
  const params = new URLSearchParams();
  publicIds.forEach(id => params.append('public_ids[]', id));
  const res = await fetch(`${apiBase(env)}/resources/image/upload?${params}`, {
    method: 'DELETE',
    headers: { Authorization: cloudinaryAuth(env) },
  });
  if (!res.ok) throw new Error(`Cloudinary delete ${res.status}`);
  return (await res.json()).deleted ?? {};
}

export function resetKeyCacheForTests() {
  jwksCache = { keys: null, expires: 0 };
}
