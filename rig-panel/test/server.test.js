import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createApp } from '../src/server.js';

function makeTempConfigPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rig-srv-'));
  return path.join(dir, 'config.json');
}

test('server integration: health, auth, state, profiles, watchdog, processes, and SSE', async () => {
  const configPath = makeTempConfigPath();
  process.env.RIG_PIN = '2468';
  const app = await createApp({ configPath, mock: true, port: 0, pollIntervalMs: 500 });
  const baseUrl = `http://127.0.0.1:${app.port}`;

  try {
    // 1. Public health
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.mock, true);

    // 2. Protected route rejected without auth
    const unauthRes = await fetch(`${baseUrl}/api/state`);
    assert.equal(unauthRes.status, 401);

    // 3. Login
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '2468' })
    });
    assert.equal(loginRes.status, 200);
    const loginData = await loginRes.json();
    assert.ok(loginData.token);
    const setCookie = loginRes.headers.get('set-cookie');
    assert.ok(setCookie && setCookie.includes('rig_session='));

    const authHeaders = { Authorization: `Bearer ${loginData.token}` };

    // 4. State with Bearer token
    const stateRes = await fetch(`${baseUrl}/api/state`, { headers: authHeaders });
    assert.equal(stateRes.status, 200);
    const state = await stateRes.json();
    assert.equal(state.snapshot.gpu.name, 'NVIDIA GeForce RTX 4080');
    assert.equal(state.profiles.length, 5);

    // 5. Profile switch persistence
    const profRes = await fetch(`${baseUrl}/api/profiles/deck-oled-max/select`, {
      method: 'POST',
      headers: authHeaders
    });
    assert.equal(profRes.status, 200);
    const profData = await profRes.json();
    assert.equal(profData.activeProfileId, 'deck-oled-max');

    // 6. Watchdog update
    const wdRes = await fetch(`${baseUrl}/api/watchdog`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: true, idleMinutes: 45 })
    });
    assert.equal(wdRes.status, 200);
    const wdData = await wdRes.json();
    assert.equal(wdData.watchdog.enabled, true);
    assert.equal(wdData.watchdog.idleMinutes, 45);

    // 7. Service restart
    const svcRes = await fetch(`${baseUrl}/api/services/streaming/restart`, {
      method: 'POST',
      headers: authHeaders
    });
    assert.equal(svcRes.status, 200);

    // 8. Process kill: protected process refused (403), game process allowed (200)
    const protectedKill = await fetch(`${baseUrl}/api/processes/920/kill`, {
      method: 'POST',
      headers: authHeaders
    });
    assert.equal(protectedKill.status, 403);

    const gameKill = await fetch(`${baseUrl}/api/processes/14220/kill`, {
      method: 'POST',
      headers: authHeaders
    });
    assert.equal(gameKill.status, 200);

    // 9. SSE stream delivers initial telemetry event
    const sseText = await new Promise((resolve, reject) => {
      const req = http.get(`${baseUrl}/api/stream`, { headers: authHeaders }, (res) => {
        assert.equal(res.statusCode, 200);
        let buf = '';
        res.on('data', (chunk) => {
          buf += chunk.toString('utf8');
          if (buf.includes('event: telemetry') && buf.includes('\n\n')) {
            req.destroy();
            resolve(buf);
          }
        });
      });
      req.on('error', reject);
      setTimeout(() => {
        req.destroy();
        reject(new Error('SSE timeout'));
      }, 3000);
    });
    assert.ok(sseText.includes('event: telemetry'));
    assert.ok(sseText.includes('RTX 4080'));
  } finally {
    delete process.env.RIG_PIN;
    await app.close();
  }
});
