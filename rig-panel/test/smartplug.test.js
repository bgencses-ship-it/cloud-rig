import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createApp } from '../src/server.js';
import { signTuyaRequest } from '../src/smartplug.js';

test('signTuyaRequest produces deterministic 64-char uppercase HMAC-SHA256 signature', () => {
  const res = signTuyaRequest({
    accessId: 'test-id',
    accessSecret: 'test-secret',
    method: 'GET',
    pathWithQuery: '/v1.0/token?grant_type=1',
    timestamp: '1700000000000'
  });
  assert.equal(res.sign.length, 64);
  assert.match(res.sign, /^[0-9A-F]{64}$/);
  assert.equal(res.timestamp, '1700000000000');
});

test('smartplug and app launcher endpoints work in mock mode', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rig-sp-'));
  const configPath = path.join(dir, 'config.json');
  process.env.RIG_PIN = '2312';
  const app = await createApp({ configPath, mock: true, port: 0, pollIntervalMs: 500 });
  const baseUrl = `http://127.0.0.1:${app.port}`;

  try {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '2312' })
    });
    const { token } = await loginRes.json();
    const authHeaders = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    };

    // Enable smart plug in webhook mode
    const cfgRes = await fetch(`${baseUrl}/api/smartplug`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        enabled: true,
        mode: 'webhook',
        webhookUrl: 'https://example.com/hook'
      })
    });
    assert.equal(cfgRes.status, 200);
    const cfgData = await cfgRes.json();
    assert.equal(cfgData.smartPlug.enabled, true);

    // Trigger simulated smart plug action
    const actRes = await fetch(`${baseUrl}/api/smartplug/action`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ action: 'cycle' })
    });
    assert.equal(actRes.status, 200);
    const actData = await actRes.json();
    assert.equal(actData.ok, true);
    assert.equal(actData.simulated, true);

    // Launch VODKA Launcher in mock mode
    const appRes = await fetch(`${baseUrl}/api/apps/launch`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ app: 'vodka' })
    });
    assert.equal(appRes.status, 200);
    const appData = await appRes.json();
    assert.equal(appData.ok, true);
    assert.equal(appData.app, 'vodka');

    // List Apollo apps
    const listRes = await fetch(`${baseUrl}/api/apps`, { headers: authHeaders });
    assert.equal(listRes.status, 200);
    const listData = await listRes.json();
    assert.ok(Array.isArray(listData.apps) && listData.apps.length >= 2);

    // Switch Windows power plan
    const planRes = await fetch(`${baseUrl}/api/power/plan`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ plan: 'balanced' })
    });
    assert.equal(planRes.status, 200);
    const planData = await planRes.json();
    assert.equal(planData.plan, 'balanced');

    // Close active game only
    const closeGameRes = await fetch(`${baseUrl}/api/power/close-game`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({})
    });
    assert.equal(closeGameRes.status, 200);
    const closeGameData = await closeGameRes.json();
    assert.equal(closeGameData.ok, true);

    // Finish-and-sleep macro
    const finishRes = await fetch(`${baseUrl}/api/power/finish-and-sleep`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({})
    });
    assert.equal(finishRes.status, 200);
    const finishData = await finishRes.json();
    assert.equal(finishData.ok, true);

    // Self-update validation & mock execution
    const badUpd = await fetch(`${baseUrl}/api/system/update`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ githubRepo: 'invalid repo!' })
    });
    assert.equal(badUpd.status, 400);

    const goodUpd = await fetch(`${baseUrl}/api/system/update`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ githubRepo: 'safak/cloud-rig' })
    });
    assert.equal(goodUpd.status, 200);
    const updData = await goodUpd.json();
    assert.equal(updData.ok, true);
  } finally {
    delete process.env.RIG_PIN;
    await app.close();
  }
});
