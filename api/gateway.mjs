import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';

const COOKIE_NAME = 'cloud_rig_cloud_session';
const SESSION_MAX_AGE = 60 * 60 * 24 * 180; // 180 days

// Authoritative DNS servers for *.ts.net (dnsimple) — zero recursive NXDOMAIN caching
const TS_AUTH_DNS = ['199.247.153.53', '199.247.154.53'];
let cachedHostIp = { host: '', ip: '', expiresAt: 0 };

const TUYA_ENDPOINTS = {
  eu: 'https://openapi.tuyaeu.com',
  eu_west: 'https://openapi-weaz.tuyaeu.com',
  us: 'https://openapi.tuyaus.com',
  cn: 'https://openapi.tuyacn.com',
  in: 'https://openapi.tuyain.com'
};

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders
    }
  });
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getSessionSecret() {
  return process.env.RIG_SESSION_SECRET || process.env.RIG_GATEWAY_SECRET || '';
}

function signSession(secret) {
  const payload = Buffer.from(JSON.stringify({
    sub: 'cloud-rig',
    exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE
  })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySession(token, secret) {
  if (!token || !secret || !token.includes('.')) return false;
  const [payload, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  if (!safeEqual(sig, expected)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return parsed?.sub === 'cloud-rig' && typeof parsed.exp === 'number' && parsed.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return out;
}

function isAuthed(request) {
  const secret = getSessionSecret();
  const authHeader = request.headers.get('authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (verifySession(bearer, secret)) return true;
  }
  const cookies = parseCookies(request.headers.get('cookie'));
  return verifySession(cookies[COOKIE_NAME], secret);
}

function sessionCookie(token) {
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_MAX_AGE}`;
}

function clearCookie() {
  return `${COOKIE_NAME}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;
}

function signBlob(obj, secret) {
  const payload = Buffer.from(JSON.stringify(obj)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyBlob(token, secret) {
  if (!token || !secret || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  if (!safeEqual(sig, expected)) return null;
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function b64urlToBuf(str) {
  const norm = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = norm.length % 4 === 0 ? '' : '='.repeat(4 - (norm.length % 4));
  return Buffer.from(norm + pad, 'base64');
}

function hasTuyaConfig() {
  return Boolean(
    process.env.TUYA_ACCESS_ID &&
    process.env.TUYA_ACCESS_SECRET &&
    process.env.TUYA_DEVICE_ID
  );
}

function signTuya({ accessId, accessSecret, method, pathWithQuery, body = '', accessToken = '' }) {
  const timestamp = String(Date.now());
  const contentHash = crypto.createHash('sha256').update(body).digest('hex');
  const stringToSign = [method.toUpperCase(), contentHash, '', pathWithQuery].join('\n');
  const signStr = accessToken
    ? `${accessId}${accessToken}${timestamp}${stringToSign}`
    : `${accessId}${timestamp}${stringToSign}`;
  const sign = crypto.createHmac('sha256', accessSecret).update(signStr).digest('hex').toUpperCase();
  return { sign, timestamp };
}

async function tuyaSwitch(turnOn) {
  const accessId = process.env.TUYA_ACCESS_ID.trim();
  const accessSecret = process.env.TUYA_ACCESS_SECRET.trim();
  const deviceId = process.env.TUYA_DEVICE_ID.trim();
  const switchCode = (process.env.TUYA_SWITCH_CODE || 'switch_2').trim();
  const region = (process.env.TUYA_REGION || 'eu').trim();
  const base = TUYA_ENDPOINTS[region] || TUYA_ENDPOINTS.eu;

  const tokenPath = '/v1.0/token?grant_type=1';
  const s1 = signTuya({ accessId, accessSecret, method: 'GET', pathWithQuery: tokenPath });
  const r1 = await fetch(`${base}${tokenPath}`, {
    method: 'GET',
    headers: { client_id: accessId, sign: s1.sign, t: s1.timestamp, sign_method: 'HMAC-SHA256' },
    signal: AbortSignal.timeout(6000)
  });
  const d1 = await r1.json();
  if (!d1.success || !d1.result?.access_token) {
    throw new Error(d1.msg || 'Tuya token alınamadı.');
  }

  const token = d1.result.access_token;
  const cmdPath = `/v1.0/iot-03/devices/${encodeURIComponent(deviceId)}/commands`;
  const body = JSON.stringify({ commands: [{ code: switchCode, value: Boolean(turnOn) }] });
  const s2 = signTuya({ accessId, accessSecret, method: 'POST', pathWithQuery: cmdPath, body, accessToken: token });
  const r2 = await fetch(`${base}${cmdPath}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      client_id: accessId,
      access_token: token,
      sign: s2.sign,
      t: s2.timestamp,
      sign_method: 'HMAC-SHA256'
    },
    body,
    signal: AbortSignal.timeout(6000)
  });
  const d2 = await r2.json();
  if (!d2.success) {
    throw new Error(d2.msg || 'Tuya komutu başarısız.');
  }
  return { switchCode, result: d2 };
}

function getUpstreamBase() {
  return String(process.env.RIG_UPSTREAM_URL || '').trim().replace(/\/+$/, '');
}

async function resolveFreshIp(hostname, forceFresh = false) {
  const now = Date.now();
  if (!forceFresh && cachedHostIp.host === hostname && cachedHostIp.ip && now < cachedHostIp.expiresAt) {
    return cachedHostIp.ip;
  }

  // 1. Direct authoritative DNS query for *.ts.net (bypasses AWS VPC 300s NXDOMAIN cache!)
  if (hostname.endsWith('.ts.net')) {
    try {
      const resolver = new dns.Resolver({ timeout: 1800, tries: 1 });
      resolver.setServers(TS_AUTH_DNS);
      const ips = await resolver.resolve4(hostname);
      if (ips && ips.length > 0) {
        cachedHostIp = { host: hostname, ip: ips[0], expiresAt: now + 15000 };
        return ips[0];
      }
    } catch {
      // fall through to DoH
    }
  }

  // 2. Fallback: DNS-over-HTTPS (Google DNS)
  try {
    const r = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(hostname)}&type=A`, {
      signal: AbortSignal.timeout(2000)
    });
    const d = await r.json();
    const ans = (d.Answer || []).find((a) => a.type === 1 && a.data);
    if (ans?.data) {
      cachedHostIp = { host: hostname, ip: ans.data, expiresAt: now + 15000 };
      return ans.data;
    }
  } catch {
    // fall through to system DNS
  }

  return null;
}

function rawUpstreamRequest(urlObj, { ip, method, headers, body, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const isHttps = urlObj.protocol === 'https:';
    const mod = isHttps ? https : http;
    const reqHeaders = { ...headers, Host: urlObj.host };
    const bodyBuf = body ? Buffer.from(body, 'utf8') : null;
    if (bodyBuf) {
      reqHeaders['Content-Length'] = String(bodyBuf.length);
    }

    const opts = {
      host: ip || urlObj.hostname,
      port: urlObj.port ? Number(urlObj.port) : (isHttps ? 443 : 80),
      path: urlObj.pathname + urlObj.search,
      method,
      headers: reqHeaders,
      timeout: timeoutMs
    };
    if (isHttps) {
      opts.servername = urlObj.hostname; // Preserves full TLS SNI + cert verification!
    }

    const req = mod.request(opts, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        resolve({
          status: res.statusCode || 502,
          contentType: String(res.headers['content-type'] || ''),
          buffer: Buffer.concat(chunks)
        });
      });
    });

    req.on('timeout', () => {
      req.destroy(new Error('UPSTREAM_TIMEOUT'));
    });
    req.on('error', reject);
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

async function callUpstream(urlStr, { method = 'GET', headers = {}, body = '', timeoutMs = 8000 } = {}) {
  const urlObj = new URL(urlStr);
  const ip = await resolveFreshIp(urlObj.hostname, false);
  try {
    return await rawUpstreamRequest(urlObj, { ip, method, headers, body, timeoutMs });
  } catch (err) {
    // If cached IP went stale (Funnel IP rotation), force fresh DNS and retry once
    if (cachedHostIp.host === urlObj.hostname) {
      cachedHostIp = { host: '', ip: '', expiresAt: 0 };
      const freshIp = await resolveFreshIp(urlObj.hostname, true);
      if (freshIp && freshIp !== ip) {
        return await rawUpstreamRequest(urlObj, { ip: freshIp, method, headers, body, timeoutMs });
      }
    }
    throw err;
  }
}

async function checkUpstreamHealth() {
  const base = getUpstreamBase();
  if (!base) return { online: false, configured: false };
  try {
    const headers = { Accept: 'application/json' };
    if (process.env.RIG_GATEWAY_SECRET) {
      headers['X-Rig-Gateway-Secret'] = process.env.RIG_GATEWAY_SECRET.trim();
    }
    const res = await callUpstream(`${base}/api/health`, {
      method: 'GET',
      headers,
      timeoutMs: 5000
    });
    if (res.status !== 200) return { online: false, configured: true };
    const data = JSON.parse(res.buffer.toString('utf8'));
    return { online: Boolean(data?.ok), configured: true, hostName: data?.hostName };
  } catch {
    return { online: false, configured: true };
  }
}

async function handle(request) {
  const url = new URL(request.url);
  const routeParam = url.searchParams.get('route') || '';
  const route = routeParam.replace(/^\/+/, '');
  const method = request.method.toUpperCase();
  const switchCode = (process.env.TUYA_SWITCH_CODE || 'switch_2').trim();

  // 1. Auth endpoints
  if (method === 'GET' && route === 'auth/me') {
    const authenticated = isAuthed(request);
    if (!authenticated) {
      return json({ authenticated: false, cloud: true, hasCloudPlug: hasTuyaConfig(), switchCode });
    }
    const health = await checkUpstreamHealth();
    return json({
      authenticated: true,
      cloud: true,
      online: health.online,
      upstreamConfigured: health.configured,
      hasCloudPlug: hasTuyaConfig(),
      switchCode
    });
  }

  if (method === 'POST' && route === 'auth/login') {
    const body = await request.json().catch(() => ({}));
    const expectedPin = process.env.RIG_PIN || '';
    const secret = getSessionSecret();
    if (!expectedPin || !secret) {
      return json({ ok: false, error: 'Sunucu PIN/Secret ayarları eksik.' }, 500);
    }
    if (!safeEqual(String(body?.pin || '').trim(), expectedPin)) {
      await new Promise((r) => setTimeout(r, 450));
      return json({ ok: false, error: 'Hatalı PIN.' }, 401);
    }
    const token = signSession(secret);
    const health = await checkUpstreamHealth();
    return json(
      {
        ok: true,
        token,
        cloud: true,
        online: health.online,
        upstreamConfigured: health.configured,
        hasCloudPlug: hasTuyaConfig(),
        switchCode
      },
      200,
      { 'Set-Cookie': sessionCookie(token) }
    );
  }

  if (method === 'POST' && route === 'auth/logout') {
    return json({ ok: true }, 200, { 'Set-Cookie': clearCookie() });
  }

  // 1b. WebAuthn / Passkey (Touch ID on Mac & Face ID on iPhone)
  if (method === 'GET' && route === 'auth/passkey/options') {
    const secret = getSessionSecret();
    if (!secret) return json({ ok: false, error: 'Sunucu secret eksik.' }, 500);
    const challenge = crypto.randomBytes(32).toString('base64url');
    const rpId = url.hostname;
    const challengeToken = signBlob({
      challenge,
      rpId,
      exp: Math.floor(Date.now() / 1000) + 120
    }, secret);
    return json({ ok: true, challenge, challengeToken, rpId, rpName: 'Cloud Rig' });
  }

  if (method === 'POST' && route === 'auth/passkey/register') {
    if (!isAuthed(request)) {
      return json({ ok: false, error: 'Biyometrik tanımlamak için önce PIN ile giriş yapın.' }, 401);
    }
    const secret = getSessionSecret();
    const body = await request.json().catch(() => ({}));
    const ch = verifyBlob(body?.challengeToken, secret);
    if (!ch || ch.exp < Math.floor(Date.now() / 1000)) {
      return json({ ok: false, error: 'Doğrulama süresi doldu, tekrar deneyin.' }, 400);
    }
    const clientDataBuf = b64urlToBuf(body?.clientDataJSON);
    let clientData;
    try {
      clientData = JSON.parse(clientDataBuf.toString('utf8'));
    } catch {
      return json({ ok: false, error: 'Geçersiz WebAuthn verisi.' }, 400);
    }
    if (clientData.type !== 'webauthn.create' || clientData.challenge !== ch.challenge) {
      return json({ ok: false, error: 'WebAuthn challenge eşleşmedi.' }, 400);
    }
    const originHost = (() => {
      try { return new URL(clientData.origin).hostname; } catch { return ''; }
    })();
    if (originHost !== ch.rpId) {
      return json({ ok: false, error: 'Origin uyuşmazlığı.' }, 400);
    }
    const cid = String(body?.credentialId || '').trim();
    const pubSpki = String(body?.publicKeySpki || '').trim();
    if (!cid || !pubSpki) {
      return json({ ok: false, error: 'Tarayıcı genel anahtarı (publicKey) alınamadı.' }, 400);
    }
    // Validate SPKI DER P-256 public key
    try {
      const keyObj = crypto.createPublicKey({ key: b64urlToBuf(pubSpki), format: 'der', type: 'spki' });
      if (keyObj.type !== 'public') throw new Error('Not public key');
    } catch {
      return json({ ok: false, error: 'Geçersiz donanım anahtarı formatı.' }, 400);
    }

    const passkeyCert = signBlob({ v: 1, cid, pub: pubSpki, rpId: ch.rpId }, secret);
    return json({ ok: true, passkeyCert, credentialId: cid });
  }

  if (method === 'POST' && route === 'auth/passkey/verify') {
    const secret = getSessionSecret();
    const body = await request.json().catch(() => ({}));
    const ch = verifyBlob(body?.challengeToken, secret);
    if (!ch || ch.exp < Math.floor(Date.now() / 1000)) {
      return json({ ok: false, error: 'Doğrulama süresi doldu, tekrar deneyin.' }, 400);
    }
    const cert = verifyBlob(body?.passkeyCert, secret);
    if (!cert || cert.rpId !== ch.rpId || cert.cid !== String(body?.credentialId || '').trim()) {
      return json({ ok: false, error: 'Kayıtlı biyometrik anahtar doğrulanamadı.' }, 401);
    }
    const clientDataBuf = b64urlToBuf(body?.clientDataJSON);
    let clientData;
    try {
      clientData = JSON.parse(clientDataBuf.toString('utf8'));
    } catch {
      return json({ ok: false, error: 'Geçersiz WebAuthn yanıtı.' }, 400);
    }
    if (clientData.type !== 'webauthn.get' || clientData.challenge !== ch.challenge) {
      return json({ ok: false, error: 'Challenge uyuşmadı.' }, 401);
    }
    const originHost = (() => {
      try { return new URL(clientData.origin).hostname; } catch { return ''; }
    })();
    if (originHost !== ch.rpId) {
      return json({ ok: false, error: 'Origin uyuşmazlığı.' }, 401);
    }

    const authDataBuf = b64urlToBuf(body?.authenticatorData);
    const sigBuf = b64urlToBuf(body?.signature);
    if (authDataBuf.length < 37 || sigBuf.length < 32) {
      return json({ ok: false, error: 'Eksik imzalama verisi.' }, 400);
    }
    const expectedRpHash = crypto.createHash('sha256').update(ch.rpId).digest();
    if (!crypto.timingSafeEqual(authDataBuf.subarray(0, 32), expectedRpHash)) {
      return json({ ok: false, error: 'RP ID doğrulaması başarısız.' }, 401);
    }
    const flags = authDataBuf[32];
    if ((flags & 0x01) === 0) {
      return json({ ok: false, error: 'Kullanıcı doğrulaması onaylanmadı.' }, 401);
    }

    const clientDataHash = crypto.createHash('sha256').update(clientDataBuf).digest();
    const signedData = Buffer.concat([authDataBuf, clientDataHash]);
    let verified = false;
    try {
      const pubKey = crypto.createPublicKey({ key: b64urlToBuf(cert.pub), format: 'der', type: 'spki' });
      verified = crypto.verify('sha256', signedData, pubKey, sigBuf);
    } catch {
      verified = false;
    }
    if (!verified) {
      return json({ ok: false, error: 'Biyometrik imza doğrulanamadı.' }, 401);
    }

    const token = signSession(secret);
    const health = await checkUpstreamHealth();
    return json(
      {
        ok: true,
        token,
        cloud: true,
        online: health.online,
        upstreamConfigured: health.configured,
        hasCloudPlug: hasTuyaConfig(),
        switchCode
      },
      200,
      { 'Set-Cookie': sessionCookie(token) }
    );
  }

  // 2. All other routes require authenticated session (Bearer token or HttpOnly cookie)
  if (!isAuthed(request)) {
    return json({ ok: false, error: 'Oturum gerekli. Lütfen PIN ile giriş yapın.' }, 401);
  }

  // 3. Direct cloud smart plug control (works 24/7 even when PC is completely off)
  if (method === 'POST' && route === 'cloud/plug') {
    if (!hasTuyaConfig()) {
      return json({ ok: false, error: 'Bulut Tuya ayarları tanımlı değil.' }, 400);
    }
    const body = await request.json().catch(() => ({}));
    const action = String(body?.action || 'on');
    try {
      if (action === 'on') {
        const res = await tuyaSwitch(true);
        return json({ ok: true, action, message: `Priz (${res.switchCode}) açıldı! PC başlatılıyor...` });
      }
      if (action === 'off') {
        const res = await tuyaSwitch(false);
        return json({ ok: true, action, message: `Priz (${res.switchCode}) kapatıldı.` });
      }
      if (action === 'cycle') {
        await tuyaSwitch(false);
        await new Promise((r) => setTimeout(r, 8000));
        const res = await tuyaSwitch(true);
        return json({ ok: true, action, message: `Priz (${res.switchCode}) 8sn sıfırlanıp yeniden açıldı! PC başlatılıyor...` });
      }
      return json({ ok: false, error: 'Geçersiz priz komutu.' }, 400);
    } catch (err) {
      return json({ ok: false, error: err.message || 'Tuya priz hatası.' }, 502);
    }
  }

  // 4. Proxy all other /api/* calls to Safak-PC over authenticated HTTPS gateway
  const upstreamBase = getUpstreamBase();
  if (!upstreamBase) {
    return json({
      ok: false,
      offline: true,
      upstreamConfigured: false,
      error: 'PC uzaktan köprüsü (RIG_UPSTREAM_URL) henüz bağlı değil.'
    }, 503);
  }

  const forwardUrl = new URL(`${upstreamBase}/api/${route}`);
  for (const [k, v] of url.searchParams.entries()) {
    if (k !== 'route') forwardUrl.searchParams.append(k, v);
  }

  const headers = { Accept: 'application/json' };
  if (process.env.RIG_GATEWAY_SECRET) {
    headers['X-Rig-Gateway-Secret'] = process.env.RIG_GATEWAY_SECRET.trim();
  }

  let bodyText = '';
  if (method !== 'GET' && method !== 'HEAD') {
    bodyText = await request.text();
    if (bodyText) {
      headers['Content-Type'] = 'application/json';
    }
  }

  const timeoutMs = route === 'system/update' ? 45000 : (route === 'files/upload' || route === 'system/disk-clean') ? 30000 : 12000;
  try {
    const upstreamRes = await callUpstream(forwardUrl.toString(), {
      method,
      headers,
      body: bodyText,
      timeoutMs
    });
    if (upstreamRes.contentType.startsWith('image/')) {
      return new Response(upstreamRes.buffer, {
        status: upstreamRes.status,
        headers: {
          'Content-Type': upstreamRes.contentType,
          'Cache-Control': 'no-store'
        }
      });
    }
    const text = upstreamRes.buffer.toString('utf8');
    let parsed;
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = { ok: false, error: text || `HTTP ${upstreamRes.status}` };
    }
    return json(parsed, upstreamRes.status);
  } catch {
    return json({ ok: false, offline: true, error: 'Safak-PC çevrimdışı.' }, 503);
  }
}

export async function GET(request) {
  return handle(request);
}

export async function POST(request) {
  return handle(request);
}
