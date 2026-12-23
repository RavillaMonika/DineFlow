import crypto from 'crypto';

// Read SESSION_SECRET from env when deployed; fallback to CSPRNG in memory (never hardcoded).
const SIGNING_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

const TOKEN_TTL_MS = {
  admin: 12 * 60 * 60 * 1000,    // 12 hours
  kitchen: 12 * 60 * 60 * 1000,  // 12 hours
  customer: 24 * 60 * 60 * 1000, // 24 hours
};

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(input) {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
}

function hmacSign(data) {
  return crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(data)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function safeEqualStrings(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function hashPassword(plain) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(plain), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(plain, storedHash) {
  if (typeof plain !== 'string' || typeof storedHash !== 'string' || !storedHash.includes(':')) {
    return false;
  }
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(plain, salt, 64);
    const stored = Buffer.from(keyHex, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

export function verifyPlainPasscodeTimingSafe(input, expected) {
  if (typeof input !== 'string' || typeof expected !== 'string' || !expected) return false;
  const hashA = crypto.createHash('sha256').update(input).digest();
  const hashB = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function signToken(payload = {}) {
  const role = payload.role || 'customer';
  const ttl = TOKEN_TTL_MS[role] || TOKEN_TTL_MS.customer;
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64UrlEncode(
    JSON.stringify({
      ...payload,
      iat: Date.now(),
      exp: Date.now() + ttl,
    })
  );
  const signature = hmacSign(`${header}.${body}`);
  return `${header}.${body}.${signature}`;
}

export function verifyToken(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = hmacSign(`${header}.${body}`);
  if (!safeEqualStrings(sig, expected)) return null;
  try {
    const parsed = JSON.parse(base64UrlDecode(body));
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function signPaymentConfirmation({ intentId, orderId, amount, customerSessionId, expiresAt }) {
  const payload = `${intentId}|${orderId}|${Number(amount).toFixed(2)}|${customerSessionId}|${new Date(expiresAt).toISOString()}`;
  return hmacSign(`pay:${payload}`);
}

export function verifyPaymentConfirmation({ token, intentId, orderId, amount, customerSessionId, expiresAt }) {
  if (typeof token !== 'string' || !token) return false;
  const expected = signPaymentConfirmation({ intentId, orderId, amount, customerSessionId, expiresAt });
  return safeEqualStrings(token, expected);
}

export function extractBearerToken(req) {
  const header = req.headers?.authorization || req.headers?.Authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return '';
}

export function requireAuth(req, res, next) {
  const token = extractBearerToken(req);
  const claims = verifyToken(token);
  if (!claims || !claims.role) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
  req.auth = claims;
  next();
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    const token = extractBearerToken(req);
    const claims = verifyToken(token);
    if (!claims || !claims.role) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!allowedRoles.includes(claims.role)) {
      return res.status(403).json({ error: 'Access denied for this role.' });
    }
    req.auth = claims;
    next();
  };
}
