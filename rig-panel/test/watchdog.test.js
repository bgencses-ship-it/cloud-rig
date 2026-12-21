import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createWatchdog } from '../src/watchdog.js';

function makeTempConfig() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rig-wd-'));
  const configPath = path.join(dir, 'config.json');
  const cfg = {
    watchdog: { enabled: true, idleMinutes: 5, autoHealStreaming: true }
  };
  return { configPath, cfg };
}

test('watchdog triggers sleep after idle threshold and resets when busy', async () => {
  const { configPath, cfg } = makeTempConfig();
  let sleepCalls = 0;
  const wd = createWatchdog({
    getConfig: () => cfg,
    configPath,
    onSleep: async () => { sleepCalls += 1; },
    onRestartStreaming: async () => {}
  });

  const idleSnap = {
    stream: { activeSession: false },
    gpu: { encoderPct: 0, loadPct: 5 },
    services: { streaming: { installed: true, running: true, serverName: 'Apollo' } }
  };

  let t = 1_000_000;
  // Advance 200 seconds (below 300s threshold)
  await wd.evaluate(idleSnap, t);
  t += 200_000;
  await wd.evaluate(idleSnap, t);
  assert.equal(sleepCalls, 0);

  // Busy tick resets idle counter
  t += 5_000;
  await wd.evaluate({
    ...idleSnap,
    stream: { activeSession: true }
  }, t);
  assert.equal(wd.getState(t).idleSeconds, 0);

  // Now advance past 300s idle
  t += 2_000;
  await wd.evaluate(idleSnap, t);
  t += 305_000;
  await wd.evaluate(idleSnap, t);
  assert.equal(sleepCalls, 1);
});

test('caffeinate blocks idle sleep in timed and indefinite modes', async () => {
  const { configPath, cfg } = makeTempConfig();
  let sleepCalls = 0;
  const wd = createWatchdog({
    getConfig: () => cfg,
    configPath,
    onSleep: async () => { sleepCalls += 1; }
  });

  const idleSnap = {
    stream: { activeSession: false },
    gpu: { encoderPct: 0, loadPct: 2 },
    services: { streaming: { installed: false, running: false } }
  };

  const t0 = 2_000_000;
  wd.setCaffeinate({ hours: 1 }, t0);
  await wd.evaluate(idleSnap, t0);
  await wd.evaluate(idleSnap, t0 + 1_800_000); // 30 mins later (< 1h)
  assert.equal(sleepCalls, 0);
  assert.equal(wd.getState(t0 + 1_800_000).caffeinate.active, true);

  wd.setCaffeinate({ mode: 'indefinite' }, t0 + 1_800_000);
  await wd.evaluate(idleSnap, t0 + 10_000_000);
  assert.equal(sleepCalls, 0);
});

test('auto-heal restarts streaming service after 2 consecutive down checks and respects cooldown cap', async () => {
  const { configPath, cfg } = makeTempConfig();
  let restartCalls = 0;
  const wd = createWatchdog({
    getConfig: () => cfg,
    configPath,
    onSleep: async () => {},
    onRestartStreaming: async () => { restartCalls += 1; }
  });

  const downSnap = {
    stream: { activeSession: false },
    gpu: { encoderPct: 0, loadPct: 0 },
    services: { streaming: { installed: true, running: false, serverName: 'Apollo' } }
  };

  let t = 5_000_000;
  for (let i = 0; i < 10; i++) {
    t += 2000;
    await wd.evaluate(downSnap, t);
  }
  assert.equal(restartCalls, 3);
});
