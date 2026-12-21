import crypto from 'node:crypto';
import { verifyPin } from './config.js';

const SESSION_COOKIE_NAME = 'rig_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;

function base64UrlEncode(input) {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(input) {
  return Buffer.from(input, 'base64url').toString('utf8');
}

/**
 * Issues an HMAC-SHA256 signed session token.
 */
export function signSessionToken(payload, secret, nowMs = Date.now()) {
  const fullPayload = {
    ...payload,
    iat: nowMs,
    exp: nowMs + SESSION_TTL_MS
  };
  const payloadB64 = base64UrlEncode(JSON.stringify(fullPayload));
  const sigB64 = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

/**
 * Verifies an HMAC-SHA256 signed session token and checks expiration.
 */
export function verifySessionToken(token, secret, nowMs = Date.now()) {
  if (!token || typeof token !== 'string' || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
  const sigBuf = Buffer.from(sigB64);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const payload = JSON.parse(base64UrlDecode(payloadB64));
    if (!payload.exp || nowMs > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

export function getClientIp(req) {
  return req.socket?.remoteAddress || 'unknown';
}

/**
 * Creates authentication helpers, token verification, and per-IP login rate limiting.
 */
export function createAuthManager(getConfig) {
  const failedAttempts = new Map();

  function cleanupAttempts(ip, nowMs) {
    const list = failedAttempts.get(ip) || [];
    const recent = list.filter((ts) => nowMs - ts < RATE_LIMIT_WINDOW_MS);
    if (recent.length > 0) {
      failedAttempts.set(ip, recent);
    } else {
      failedAttempts.delete(ip);
    }
    return recent;
  }

  function authenticateRequest(req, nowMs = Date.now()) {
    const config = getConfig();
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      const verified = verifySessionToken(token, config.sessionSecret, nowMs);
      if (verified) return { authenticated: true, token, session: verified };
    }

    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[SESSION_COOKIE_NAME];
    if (cookieToken) {
      const verified = verifySessionToken(cookieToken, config.sessionSecret, nowMs);
      if (verified) return { authenticated: true, token: cookieToken, session: verified };
    }

    return { authenticated: false };
  }

  function handleLogin(req, pin, nowMs = Date.now()) {
    const ip = getClientIp(req);
    const recent = cleanupAttempts(ip, nowMs);

    if (recent.length >= MAX_FAILED_ATTEMPTS) {
      const oldest = recent[0];
      const retryAfterSec = Math.max(1, Math.ceil((RATE_LIMIT_WINDOW_MS - (nowMs - oldest)) / 1000));
      return {
        ok: false,
        status: 429,
        retryAfterSec,
        error: `Çok fazla hatalı deneme. ${retryAfterSec} saniye sonra tekrar deneyin.`
      };
    }

    const config = getConfig();
    if (!verifyPin(String(pin || ''), config.pinHash, config.pinSalt)) {
      recent.push(nowMs);
      failedAttempts.set(ip, recent);
      const remaining = Math.max(0, MAX_FAILED_ATTEMPTS - recent.length);
      return {
        ok: false,
        status: 401,
        error: remaining > 0
          ? `Hatalı PIN. Kalan deneme hakkı: ${remaining}`
          : 'Çok fazla hatalı deneme. Giriş geçici olarak kilitlendi.'
      };
    }

    failedAttempts.delete(ip);
    const token = signSessionToken({ sub: 'rig-admin' }, config.sessionSecret, nowMs);
    return {
      ok: true,
      status: 200,
      token,
      cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
    };
  }

  function clearSessionCookie() {
    return `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`;
  }

  return {
    authenticateRequest,
    handleLogin,
    clearSessionCookie
  };
}
