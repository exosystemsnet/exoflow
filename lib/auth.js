import crypto from 'node:crypto';

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

// In-memory session signing secret fallback (never persisted to repo/files)
const SESSION_HMAC_SECRET = process.env.EXOFLOW_SESSION_SECRET || crypto.randomBytes(32).toString('hex');

// Fallback memory store when DB worker is mid-boot; mirrored to DB once ready
const memorySessions = new Map();

export function hashPasscode(passcode, saltHex = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(String(passcode), saltHex, 64).toString('hex');
  return `scrypt:${saltHex}:${derived}`;
}

export function verifyPasscodeHash(passcode, stored) {
  if (!stored || typeof stored !== 'string') return false;
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, saltHex, expectedHex] = parts;
  const actualBuf = crypto.scryptSync(String(passcode), saltHex, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function constantTimeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function getEnvPasscode() {
  const raw = (process.env.EXOFLOW_CONSOLE_PASSCODE || '').trim();
  return raw.length > 0 ? raw : null;
}

export function hashToken(token) {
  return crypto.createHmac('sha256', SESSION_HMAC_SECRET).update(String(token)).digest('hex');
}

export async function getAuthStatus(dbosClient, bearerToken) {
  const envPass = getEnvPasscode();
  let dbState = { claimed: false, claimedBy: null };
  try {
    dbState = await dbosClient.request('GET', '/auth/state');
  } catch {
    dbState = { claimed: false, claimedBy: null };
  }

  let authenticated = false;
  let actor = null;
  if (bearerToken) {
    const sess = await verifySessionToken(dbosClient, bearerToken);
    if (sess) {
      authenticated = true;
      actor = sess.actor;
    }
  }

  return {
    ok: true,
    authenticated,
    actor,
    envPasscodeConfigured: Boolean(envPass),
    setupRequired: !envPass && !dbState.claimed,
    claimedBy: dbState.claimedBy || null,
  };
}

export async function claimFirstRunPasscode(dbosClient, { passcode, actor }) {
  if (getEnvPasscode()) {
    return { ok: false, status: 409, error: 'Server passcode is configured via environment secret; claim is disabled.' };
  }
  const cleanPass = typeof passcode === 'string' ? passcode : '';
  if (cleanPass.length < 8) {
    return { ok: false, status: 400, error: 'Passcode must be at least 8 characters.' };
  }
  const cleanActor = typeof actor === 'string' && actor.trim() ? actor.trim().slice(0, 80) : 'owner';
  const passwordHash = hashPasscode(cleanPass);

  const res = await dbosClient.request('POST', '/auth/claim', {
    passwordHash,
    claimedBy: cleanActor,
  });
  if (!res.ok) {
    return { ok: false, status: res.status || 409, error: res.error || 'Admin passcode already claimed.' };
  }

  const session = await issueSession(dbosClient, cleanActor);
  return { ok: true, status: 201, ...session };
}

export async function unlockWithPasscode(dbosClient, { passcode, actor }) {
  const cleanPass = typeof passcode === 'string' ? passcode : '';
  if (!cleanPass) {
    return { ok: false, status: 400, error: 'Passcode is required.' };
  }

  const envPass = getEnvPasscode();
  const requestedActor = typeof actor === 'string' && actor.trim() ? actor.trim().slice(0, 80) : 'owner';

  if (envPass) {
    if (!constantTimeEqualStr(cleanPass, envPass)) {
      return { ok: false, status: 401, error: 'Invalid passcode.' };
    }
    const session = await issueSession(dbosClient, requestedActor);
    return { ok: true, status: 200, ...session };
  }

  const state = await dbosClient.request('GET', '/auth/state');
  if (!state.claimed || !state.passwordHash) {
    return { ok: false, status: 409, error: 'No admin passcode has been claimed yet.' };
  }
  if (!verifyPasscodeHash(cleanPass, state.passwordHash)) {
    return { ok: false, status: 401, error: 'Invalid passcode.' };
  }

  const resolvedActor = requestedActor !== 'owner' ? requestedActor : state.claimedBy || 'owner';
  const session = await issueSession(dbosClient, resolvedActor);
  return { ok: true, status: 200, ...session };
}

async function issueSession(dbosClient, actor) {
  const token = `exf_${crypto.randomBytes(32).toString('base64url')}`;
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  memorySessions.set(tokenHash, { actor, expiresAtMs: Date.now() + SESSION_TTL_MS, expiresAt });
  try {
    await dbosClient.request('POST', '/auth/session', { tokenHash, actor, expiresAt });
  } catch {
    // Keep memory session active even if worker is flushing
  }
  return { token, actor, expiresAt };
}

export async function verifySessionToken(dbosClient, bearerToken) {
  if (!bearerToken || typeof bearerToken !== 'string') return null;
  const tokenHash = hashToken(bearerToken);
  const cached = memorySessions.get(tokenHash);
  if (cached) {
    if (cached.expiresAtMs > Date.now()) {
      return { actor: cached.actor, expiresAt: cached.expiresAt };
    }
    memorySessions.delete(tokenHash);
  }
  try {
    const res = await dbosClient.request('POST', '/auth/session/verify', { tokenHash });
    if (res && res.ok && res.actor) {
      memorySessions.set(tokenHash, {
        actor: res.actor,
        expiresAtMs: Date.parse(res.expiresAt) || Date.now() + 60_000,
        expiresAt: res.expiresAt,
      });
      return { actor: res.actor, expiresAt: res.expiresAt };
    }
  } catch {
    return null;
  }
  return null;
}

export async function revokeSessionToken(dbosClient, bearerToken) {
  if (!bearerToken) return;
  const tokenHash = hashToken(bearerToken);
  memorySessions.delete(tokenHash);
  try {
    await dbosClient.request('POST', '/auth/session/revoke', { tokenHash });
  } catch {
    // Ignore revoke error if already expired
  }
}

export function extractBearerToken(req) {
  const raw = String(req.headers.authorization || '');
  if (!raw.startsWith('Bearer ')) return null;
  const token = raw.slice('Bearer '.length).trim();
  return token || null;
}
