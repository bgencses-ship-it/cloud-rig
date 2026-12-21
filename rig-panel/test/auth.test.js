import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createAuthManager, signSessionToken, verifySessionToken } from '../src/auth.js';
import { hashPin, loadConfig, verifyPin } from '../src/config.js';

test('scrypt PIN hashing and verification works and rejects wrong PIN', () => {
  const { pinHash, pinSalt } = hashPin('9876');
  assert.equal(verifyPin('9876', pinHash, pinSalt), true);
  assert.equal(verifyPin('1234', pinHash, pinSalt), false);
});

test('session token signing, verification, tamper rejection, and expiry', () => {
  const secret = 'super-secret-key';
  const now = 1_700_000_000_000;
  const token = signSessionToken({ sub: 'rig-admin' }, secret, now);

  const verified = verifySessionToken(token, secret, now + 1000);
  assert.equal(verified?.sub, 'rig-admin');

  // Tamper signature
  const tampered = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A');
  assert.equal(verifySessionToken(tampered, secret, now + 1000), null);

  // Expired
  assert.equal(verifySessionToken(token, secret, now + 8 * 24 * 3600 * 1000), null);
});

test('login rate limiter locks out after 5 failed attempts', () => {
  const { pinHash, pinSalt } = hashPin('2468');
  const config = { pinHash, pinSalt, sessionSecret: 'abc' };
  const auth = createAuthManager(() => config);
  const req = { headers: {}, socket: { remoteAddress: '10.0.0.5' } };
  const baseNow = 1_700_000_000_000;

  for (let i = 0; i < 5; i++) {
    const res = auth.handleLogin(req, '0000', baseNow + i * 1000);
    assert.equal(res.ok, false);
    assert.equal(res.status, 401);
  }

  // 6th attempt even with correct PIN is rate-limited
  const locked = auth.handleLogin(req, '2468', baseNow + 6000);
  assert.equal(locked.ok, false);
  assert.equal(locked.status, 429);
  assert.ok(locked.retryAfterSec > 0);
});

test('loadConfig strips UTF-8 BOM and hashes plaintext PIN cleanly', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rig-bom-'));
  const cfgPath = path.join(dir, 'config.json');
  fs.writeFileSync(cfgPath, '\uFEFF' + JSON.stringify({ port: 8787, pin: '2312' }), 'utf8');

  const { config } = loadConfig({ configPath: cfgPath, envPin: '' });
  assert.equal(config.port, 8787);
  assert.equal(verifyPin('2312', config.pinHash, config.pinSalt), true);
  assert.equal('pin' in config, false);
});
