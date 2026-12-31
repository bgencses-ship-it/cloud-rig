import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAuthManager } from './auth.js';
import { loadConfig, saveConfig } from './config.js';
import { createNotifier } from './notifier.js';
import { createPlatformAdapter } from './platform.js';
import { createProfileManager } from './profiles.js';
import { createSaveManager } from './saves.js';
import { createSmartPlugManager } from './smartplug.js';
import { createStatsTracker } from './stats.js';
import { createTelemetryCollector } from './telemetry.js';
import { createWatchdog } from './watchdog.js';
import { sendWakeOnLan } from './wol.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error('İstek gövdesi çok büyük.'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('Geçersiz JSON formatı.'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function readRawBody(req, maxBytes = 100 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error('Kayıt paketi 100 MB sınırını aşıyor.'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function serveStatic(reqPath, res) {
  let cleanPath = reqPath === '/' ? '/index.html' : reqPath;
  try {
    cleanPath = decodeURIComponent(cleanPath);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  const targetPath = path.resolve(PUBLIC_DIR, `.${cleanPath}`);
  if (targetPath !== PUBLIC_DIR && !targetPath.startsWith(`${PUBLIC_DIR}${path.sep}`)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
    res.writeHead(404);
    res.end('Not Found');
    return;
  }

  const ext = path.extname(targetPath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': ext === '.html' || ext === '.js' ? 'no-cache' : 'public, max-age=3600'
  });
  fs.createReadStream(targetPath).pipe(res);
}

function safeEqualSecret(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isExternalFunnelRequest(req) {
  if (req.headers['tailscale-funnel-request']) return true;
  const host = String(req.headers.host || '').toLowerCase();
  return host.endsWith('.ts.net') || host.includes('.ts.net:');
}

export async function createApp(options = {}) {
  const isMock = typeof options.mock === 'boolean'
    ? options.mock
    : (process.env.RIG_MOCK === '1' || process.argv.includes('--mock') || process.platform !== 'win32');

  const { config, configPath, usedDefaultPin } = loadConfig({
    configPath: options.configPath,
    mock: isMock
  });

  const getConfig = () => config;
  const auth = createAuthManager(getConfig);
  const platform = options.platform || createPlatformAdapter({ mock: isMock });
  const profiles = createProfileManager({ getConfig, configPath });
  const smartPlug = createSmartPlugManager({ getConfig, configPath, isMock });
  const notifier = createNotifier({ getConfig, configPath, isMock });
  const stats = createStatsTracker({ configPath, isMock });
  const telemetry = createTelemetryCollector(platform, {
    pollIntervalMs: options.pollIntervalMs || 2000
  });
  const saveManager = createSaveManager({
    configPath,
    isMock,
    getRunningProcesses: () => telemetry.getLatest()?.processes || []
  });

  const watchdog = createWatchdog({
    getConfig,
    configPath,
    onSleep: async () => {
      await platform.executePowerAction('sleep');
    },
    onDownloadShutdown: async () => {
      try {
        await smartPlug.schedulePowerOff(35);
      } catch {
        // continue with safe shutdown
      }
      await platform.executePowerAction('shutdown');
    },
    onRestartStreaming: async () => {
      await platform.restartService('streaming');
    },
    onRestartTailscale: async () => {
      await platform.restartService('tailscale');
    },
    onNotify: async (key, title, message, cooldownMs, priority) => {
      await notifier.send(title, message, { key, cooldownMs, priority });
    }
  });

  const sseClients = new Set();
  let prevStreamActive = null;
  let iconRestoreTimer = null;

  function buildFullState(snapshot, history) {
    return {
      snapshot: snapshot || telemetry.getLatest(),
      history: history || telemetry.getHistory(),
      profiles: profiles.listProfiles(),
      activeProfileId: config.activeProfileId,
      watchdog: watchdog.getState(),
      smartPlug: smartPlug.getPublicConfig(),
      notifications: notifier.getPublicConfig(),
      stats: stats.getSummary(),
      githubRepo: config.githubRepo || '',
      logs: watchdog.getLogs()
    };
  }

  const unsubscribeTelemetry = telemetry.onUpdate(async ({ snapshot, history }) => {
    try {
      stats.record(snapshot);
      await watchdog.evaluate(snapshot);
    } catch (err) {
      watchdog.addLog('error', `Watchdog değerlendirme hatası: ${err.message}`);
    }

    const curStreamActive = Boolean(snapshot?.stream?.activeSession);
    if (prevStreamActive !== null && curStreamActive !== prevStreamActive) {
      clearTimeout(iconRestoreTimer);
      try {
        const iconSt = platform.getDesktopIconState?.();
        if (iconSt?.autoRestore && Array.isArray(iconSt.layouts) && iconSt.layouts.length > 0) {
          iconRestoreTimer = setTimeout(async () => {
            try {
              const r = await platform.restoreDesktopIcons?.({ silentIfMissing: true });
              if (r?.restoredCount > 0) {
                watchdog.addLog('info', r.message);
              }
            } catch {
              // ignore silent auto-restore errors
            }
          }, 4500);
          iconRestoreTimer.unref?.();
        }
      } catch {
        // ignore
      }
    }
    prevStreamActive = curStreamActive;

    if (sseClients.size === 0) return;
    const payload = `event: telemetry\ndata: ${JSON.stringify(buildFullState(snapshot, history))}\n\n`;
    for (const client of sseClients) {
      if (!client.writableEnded) {
        client.write(payload);
      }
    }
  });

  // Perform initial telemetry sample before accepting requests
  await telemetry.sample();
  telemetry.start();

  const keepAliveTimer = setInterval(() => {
    for (const client of sseClients) {
      if (!client.writableEnded) {
        client.write(': keepalive\n\n');
      }
    }
  }, 15000);
  keepAliveTimer.unref?.();

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname;
      const method = req.method || 'GET';

      const gatewaySecret = String(config.gatewaySecret || '').trim();
      const headerGatewaySecret = String(req.headers['x-rig-gateway-secret'] || '').trim();
      const isValidGateway = Boolean(gatewaySecret && safeEqualSecret(headerGatewaySecret, gatewaySecret));

      // Block unauthenticated public internet requests arriving via Tailscale Funnel
      if (isExternalFunnelRequest(req) && !isValidGateway) {
        return sendJson(res, 403, { ok: false, error: 'Yetkisiz gateway erişimi.' });
      }

      // Public endpoints
      if (method === 'GET' && pathname === '/api/health') {
        const latest = telemetry.getLatest();
        return sendJson(res, 200, {
          ok: true,
          mock: platform.isMock,
          hostName: latest?.hostName || config.hostName,
          uptimeSec: latest?.uptimeSec || 0,
          activeStream: Boolean(latest?.stream?.activeSession)
        });
      }

      if (method === 'GET' && pathname === '/api/auth/me') {
        const session = auth.authenticateRequest(req);
        return sendJson(res, 200, { authenticated: session.authenticated });
      }

      if (method === 'POST' && pathname === '/api/auth/login') {
        const body = await readJsonBody(req);
        const result = auth.handleLogin(req, body?.pin);
        if (!result.ok) {
          const headers = result.retryAfterSec ? { 'Retry-After': String(result.retryAfterSec) } : {};
          return sendJson(res, result.status, { ok: false, error: result.error }, headers);
        }
        watchdog.addLog('info', 'Panel oturumu açıldı.');
        return sendJson(
          res,
          200,
          { ok: true, token: result.token },
          { 'Set-Cookie': result.cookie }
        );
      }

      if (method === 'POST' && pathname === '/api/auth/logout') {
        return sendJson(res, 200, { ok: true }, { 'Set-Cookie': auth.clearSessionCookie() });
      }

      // Protected /api/* endpoints
      if (pathname.startsWith('/api/')) {
        const session = auth.authenticateRequest(req);
        if (!session.authenticated && !isValidGateway) {
          return sendJson(res, 401, { ok: false, error: 'Oturum gerekli. Lütfen PIN ile giriş yapın.' });
        }

        if (method === 'GET' && pathname === '/api/state') {
          return sendJson(res, 200, buildFullState());
        }

        if (method === 'GET' && pathname === '/api/stream') {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive'
          });
          sseClients.add(res);
          const initial = `event: telemetry\ndata: ${JSON.stringify(buildFullState())}\n\n`;
          res.write(initial);

          req.on('close', () => {
            sseClients.delete(res);
          });
          return;
        }

        if (method === 'POST' && pathname.startsWith('/api/power/')) {
          const action = pathname.slice('/api/power/'.length);
          if (action === 'wol') {
            const body = await readJsonBody(req);
            const result = await sendWakeOnLan({
              mac: body?.mac,
              broadcast: body?.broadcast || '255.255.255.255',
              port: body?.port ? Number(body.port) : 9
            });
            watchdog.addLog('info', `Wake-on-LAN paketi gönderildi: ${result.mac}`);
            return sendJson(res, 200, result);
          }

          if (action === 'plan') {
            const body = await readJsonBody(req);
            const result = await platform.setPowerPlan(body?.plan);
            watchdog.addLog('info', result.message);
            await telemetry.sample();
            return sendJson(res, 200, result);
          }

          if (action === 'close-game') {
            const latest = telemetry.getLatest();
            const killable = (latest?.processes || []).filter((p) => !p.protected).slice(0, 1);
            if (killable.length === 0) {
              return sendJson(res, 200, { ok: true, closedCount: 0, message: 'Kapatılacak aktif oyun/uygulama bulunamadı.' });
            }
            const target = killable[0];
            await platform.killProcess(target.pid);
            watchdog.addLog('warn', `Oyun kapatıldı: ${target.name} (PID ${target.pid})`);
            await telemetry.sample();
            return sendJson(res, 200, { ok: true, closedCount: 1, name: target.name, message: `${target.name} kapatıldı.` });
          }

          if (action === 'finish-and-sleep' || action === 'finish-and-shutdown') {
            const targetPower = action === 'finish-and-shutdown' ? 'shutdown' : 'sleep';
            const latest = telemetry.getLatest();
            const killable = (latest?.processes || []).filter((p) => !p.protected).slice(0, 4);
            for (const proc of killable) {
              try {
                await platform.killProcess(proc.pid);
              } catch {
                // ignore if already exited
              }
            }
            let plugScheduled = false;
            if (targetPower === 'shutdown') {
              try {
                const sched = await smartPlug.schedulePowerOff(35);
                plugScheduled = Boolean(sched?.scheduled);
                if (plugScheduled) {
                  watchdog.addLog('info', 'Akıllı priz 35 saniye sonra otomatik kapanacak şekilde zamanlandı.');
                }
              } catch (plugErr) {
                watchdog.addLog('warn', `Akıllı priz kapanış zamanlaması atlandı: ${plugErr.message}`);
              }
            }
            watchdog.addLog('warn', `Oyun Bitti makrosu: süreçler kapatıldı, 3 saniye içinde ${targetPower === 'shutdown' ? 'kapatılıyor' : 'uyku moduna geçiliyor'}.`);
            setTimeout(() => {
              platform.executePowerAction(targetPower).catch(() => {});
            }, 2500).unref?.();
            return sendJson(res, 200, {
              ok: true,
              closedCount: killable.length,
              plugScheduled,
              message: targetPower === 'shutdown'
                ? (plugScheduled
                  ? 'Oyunlar kapatıldı, PC kapatılıyor (35sn sonra priz de kapanacak).'
                  : 'Oyunlar kapatıldı, bilgisayar tamamen kapatılıyor.')
                : 'Oyunlar kapatıldı, bilgisayar uyku moduna alınıyor.'
            });
          }

          let plugScheduled = false;
          if (action === 'shutdown') {
            try {
              const sched = await smartPlug.schedulePowerOff(35);
              plugScheduled = Boolean(sched?.scheduled);
              if (plugScheduled) {
                watchdog.addLog('info', 'Akıllı priz 35 saniye sonra otomatik kapanacak şekilde zamanlandı.');
              }
            } catch (plugErr) {
              watchdog.addLog('warn', `Akıllı priz kapanış zamanlaması atlandı: ${plugErr.message}`);
            }
          }

          const result = await platform.executePowerAction(action);
          watchdog.addLog('warn', `Güç işlemi: ${result.message}`);
          return sendJson(res, 200, {
            ...result,
            plugScheduled,
            message: plugScheduled
              ? 'Bilgisayar kapatılıyor, 35 saniye sonra akıllı priz de otomatik kapanacak.'
              : result.message
          });
        }

        const serviceMatch = pathname.match(/^\/api\/services\/([a-z]+)\/restart$/);
        if (method === 'POST' && serviceMatch) {
          const key = serviceMatch[1];
          const result = await platform.restartService(key);
          watchdog.addLog('info', result.message);
          await telemetry.sample();
          return sendJson(res, 200, result);
        }

        const profileMatch = pathname.match(/^\/api\/profiles\/([a-z0-9-]+)\/select$/);
        if (method === 'POST' && profileMatch) {
          const profileId = profileMatch[1];
          const result = profiles.selectProfile(profileId);
          watchdog.addLog('info', `Profil seçildi: ${result.profile.title}`);
          return sendJson(res, 200, { ok: true, ...result });
        }

        if (method === 'POST' && pathname === '/api/watchdog') {
          const body = await readJsonBody(req);
          const state = watchdog.updateSettings(body);
          return sendJson(res, 200, { ok: true, watchdog: state });
        }

        if (method === 'POST' && pathname === '/api/watchdog/download-shutdown') {
          const body = await readJsonBody(req);
          const state = watchdog.setDownloadAutoShutdown(Boolean(body?.enabled));
          return sendJson(res, 200, { ok: true, watchdog: state });
        }

        if (method === 'GET' && pathname === '/api/stats') {
          return sendJson(res, 200, { ok: true, stats: stats.getSummary() });
        }

        if (method === 'POST' && pathname === '/api/gpu/power-limit') {
          const body = await readJsonBody(req);
          const result = await platform.setGpuPowerLimit(body?.watts);
          watchdog.addLog('info', result.message);
          await telemetry.sample();
          return sendJson(res, 200, result);
        }

        if (method === 'GET' && pathname === '/api/screen/capture') {
          const shot = await platform.captureScreen();
          res.writeHead(200, {
            'Content-Type': shot.contentType,
            'Cache-Control': 'no-store'
          });
          res.end(shot.buffer);
          return;
        }

        if (method === 'POST' && pathname === '/api/screen/key') {
          const body = await readJsonBody(req);
          const result = await platform.sendKey(String(body?.key || '').trim());
          watchdog.addLog('info', result.message);
          return sendJson(res, 200, result);
        }

        if (method === 'POST' && pathname === '/api/screen/click') {
          const body = await readJsonBody(req);
          const result = await platform.clickScreen(Number(body?.x), Number(body?.y), body?.button || 'left');
          return sendJson(res, 200, result);
        }

        if (method === 'POST' && pathname === '/api/screen/type') {
          const body = await readJsonBody(req);
          const result = await platform.typeText(body?.text);
          watchdog.addLog('info', result.message);
          return sendJson(res, 200, result);
        }

        if (method === 'POST' && pathname === '/api/clipboard') {
          const body = await readJsonBody(req);
          const result = await platform.setClipboard(body?.text);
          watchdog.addLog('info', result.message);
          return sendJson(res, 200, result);
        }

        if (method === 'POST' && pathname === '/api/audio/volume') {
          const body = await readJsonBody(req);
          const result = await platform.setVolume({ level: body?.level, mute: body?.mute });
          watchdog.addLog('info', result.message);
          return sendJson(res, 200, result);
        }

        if (method === 'POST' && pathname === '/api/system/ram-boost') {
          const result = await platform.ramBoost();
          watchdog.addLog('info', result.message);
          await telemetry.sample();
          return sendJson(res, 200, result);
        }

        if (method === 'POST' && pathname === '/api/system/disk-clean') {
          const result = await platform.cleanDisk();
          watchdog.addLog('info', result.message);
          await telemetry.sample();
          return sendJson(res, 200, result);
        }

        if (method === 'POST' && pathname === '/api/network/ping-test') {
          const result = await platform.runNetTest();
          watchdog.addLog('info', result.message);
          return sendJson(res, 200, result);
        }

        if (method === 'GET' && pathname === '/api/desktop/icons') {
          return sendJson(res, 200, platform.getDesktopIconState());
        }

        if (method === 'POST' && pathname === '/api/desktop/icons/save') {
          const result = await platform.saveDesktopIcons();
          watchdog.addLog('info', result.message);
          return sendJson(res, 200, result);
        }

        if (method === 'POST' && pathname === '/api/desktop/icons/restore') {
          const result = await platform.restoreDesktopIcons();
          watchdog.addLog('info', result.message);
          return sendJson(res, 200, result);
        }

        if (method === 'POST' && pathname === '/api/desktop/icons/auto') {
          const body = await readJsonBody(req);
          const result = platform.setDesktopIconAutoRestore(Boolean(body?.enabled));
          watchdog.addLog('info', `Çözünürlükte otomatik simge düzeltme ${result.autoRestore ? 'açıldı' : 'kapatıldı'}.`);
          return sendJson(res, 200, result);
        }

        if (method === 'POST' && pathname === '/api/system/recover') {
          const body = await readJsonBody(req);
          const result = await platform.emergencyRecover(body?.kind);
          watchdog.addLog('warn', result.message);
          return sendJson(res, 200, result);
        }

        if (method === 'POST' && pathname === '/api/files/upload') {
          const body = await readJsonBody(req, 5 * 1024 * 1024);
          const result = await platform.saveUploadedFile(body?.fileName, body?.dataBase64);
          watchdog.addLog('info', result.message);
          return sendJson(res, 200, result);
        }

        if (method === 'POST' && pathname === '/api/notifications') {
          const body = await readJsonBody(req);
          const updated = notifier.updateConfig(body || {});
          watchdog.addLog('info', `Bildirim ayarları güncellendi (${updated.enabled ? updated.mode : 'Kapalı'}).`);
          return sendJson(res, 200, { ok: true, notifications: updated });
        }

        if (method === 'POST' && pathname === '/api/notifications/test') {
          const result = await notifier.send(
            'Cloud Rig Test',
            'Safak-PC bildirim bağlantısı başarıyla çalışıyor!',
            { force: true }
          );
          watchdog.addLog('info', result.message || 'Test bildirimi gönderildi.');
          return sendJson(res, 200, result);
        }

        if (method === 'POST' && pathname === '/api/caffeinate') {
          const body = await readJsonBody(req);
          const state = watchdog.setCaffeinate(body);
          return sendJson(res, 200, { ok: true, watchdog: state });
        }

        if (method === 'GET' && pathname === '/api/smartplug') {
          return sendJson(res, 200, { ok: true, smartPlug: smartPlug.getPublicConfig() });
        }

        if (method === 'POST' && pathname === '/api/smartplug') {
          const body = await readJsonBody(req);
          const updated = smartPlug.updateConfig(body);
          watchdog.addLog('info', `Akıllı priz ayarları güncellendi (${updated.mode}).`);
          return sendJson(res, 200, { ok: true, smartPlug: updated });
        }

        if (method === 'GET' && pathname === '/api/smartplug/sync') {
          return sendJson(res, 200, { ok: true, smartPlug: smartPlug.getFullConfig() });
        }

        if (method === 'POST' && pathname === '/api/smartplug/action') {
          const body = await readJsonBody(req);
          const result = await smartPlug.executeAction(body?.action);
          watchdog.addLog('warn', result.message);
          return sendJson(res, 200, result);
        }

        if (method === 'GET' && pathname === '/api/apps') {
          const apps = await platform.listApolloApps();
          return sendJson(res, 200, { ok: true, apps });
        }

        if (method === 'POST' && pathname === '/api/apps/launch') {
          const body = await readJsonBody(req);
          const result = await platform.launchApp(body?.app, config.vodkaPath);
          watchdog.addLog('info', result.message);
          return sendJson(res, 200, result);
        }

        if (method === 'POST' && pathname === '/api/stream/terminate') {
          const result = await platform.terminateStream();
          watchdog.addLog('warn', result.message);
          await telemetry.sample();
          return sendJson(res, 200, result);
        }

        if (method === 'POST' && pathname === '/api/system/gateway') {
          const body = await readJsonBody(req);
          const nextSecret = String(body?.gatewaySecret || '').trim();
          if (nextSecret.length < 16) {
            return sendJson(res, 400, { ok: false, error: 'Gateway anahtarı en az 16 karakter olmalıdır.' });
          }
          config.gatewaySecret = nextSecret;
          saveConfig(configPath, config);
          watchdog.addLog('info', 'Bulut Gateway güvenlik anahtarı yapılandırıldı.');
          return sendJson(res, 200, { ok: true, message: 'Gateway anahtarı kaydedildi.' });
        }

        if (method === 'POST' && pathname === '/api/system/update') {
          const body = await readJsonBody(req);
          const repo = body?.githubRepo ? String(body.githubRepo).trim() : (config.githubRepo || '');
          if (repo && repo !== config.githubRepo) {
            config.githubRepo = repo;
            saveConfig(configPath, config);
          }
          const result = await platform.selfUpdate(repo);
          watchdog.addLog('info', result.message);
          return sendJson(res, 200, result);
        }

        if (method === 'GET' && pathname === '/api/saves') {
          return sendJson(res, 200, {
            ok: true,
            games: saveManager.listGames(),
            suggestions: saveManager.suggestMatches(),
            deckInventory: saveManager.getDeckInventory()
          });
        }

        if (method === 'POST' && pathname === '/api/saves') {
          const body = await readJsonBody(req);
          const game = saveManager.upsertGame(body || {});
          watchdog.addLog('info', `Bulut kayıt eşlemesi kaydedildi: ${game.name}`);
          return sendJson(res, 200, { ok: true, game });
        }

        if (method === 'GET' && pathname === '/api/saves/scan-pc') {
          const candidates = await saveManager.scanPcSaveCandidatesWithNames();
          return sendJson(res, 200, { ok: true, candidates });
        }

        if (method === 'POST' && pathname === '/api/saves/deck-inventory') {
          const body = await readJsonBody(req, 512 * 1024);
          const deckInventory = saveManager.updateDeckInventory(body || {});
          return sendJson(res, 200, { ok: true, deckInventory });
        }

        const saveDelMatch = pathname.match(/^\/api\/saves\/([a-z0-9-]+)(?:\/delete)?$/);
        if ((method === 'DELETE' && pathname.match(/^\/api\/saves\/([a-z0-9-]+)$/)) || (method === 'POST' && pathname.endsWith('/delete') && saveDelMatch)) {
          const result = saveManager.deleteGame(saveDelMatch[1]);
          watchdog.addLog('info', result.message);
          return sendJson(res, 200, result);
        }

        const saveDlMatch = pathname.match(/^\/api\/saves\/([a-z0-9-]+)\/download$/);
        if (method === 'GET' && saveDlMatch) {
          const { buffer, meta } = await saveManager.downloadSaveZip(saveDlMatch[1]);
          res.writeHead(200, {
            'Content-Type': 'application/zip',
            'Content-Length': String(buffer.length),
            'X-Save-Hash': meta.hash || '',
            'X-Save-Mtime': String(meta.newestMtimeMs || 0),
            'Cache-Control': 'no-store'
          });
          res.end(buffer);
          return;
        }

        const saveUpMatch = pathname.match(/^\/api\/saves\/([a-z0-9-]+)\/upload$/);
        if (method === 'POST' && saveUpMatch) {
          const zipBuf = await readRawBody(req, 100 * 1024 * 1024);
          const result = await saveManager.uploadSaveZip(saveUpMatch[1], zipBuf);
          watchdog.addLog('info', result.message);
          return sendJson(res, 200, result);
        }

        const saveMarkMatch = pathname.match(/^\/api\/saves\/([a-z0-9-]+)\/mark-synced$/);
        if (method === 'POST' && saveMarkMatch) {
          const body = await readJsonBody(req);
          const game = saveManager.recordSync(saveMarkMatch[1], body || {});
          return sendJson(res, 200, { ok: true, game });
        }

        const saveBackupsMatch = pathname.match(/^\/api\/saves\/([a-z0-9-]+)\/backups$/);
        if (method === 'GET' && saveBackupsMatch) {
          return sendJson(res, 200, { ok: true, backups: saveManager.listBackups(saveBackupsMatch[1]) });
        }

        const saveRestoreMatch = pathname.match(/^\/api\/saves\/([a-z0-9-]+)\/restore$/);
        if (method === 'POST' && saveRestoreMatch) {
          const body = await readJsonBody(req);
          const result = await saveManager.restoreBackup(saveRestoreMatch[1], body?.backupName);
          watchdog.addLog('warn', result.message);
          return sendJson(res, 200, result);
        }

        const killMatch = pathname.match(/^\/api\/processes\/(\d+)\/kill$/);
        if (method === 'POST' && killMatch) {
          const pid = Number(killMatch[1]);
          const result = await platform.killProcess(pid);
          watchdog.addLog('warn', result.message);
          await telemetry.sample();
          return sendJson(res, 200, result);
        }

        if (method === 'POST' && pathname === '/api/mock/toggle-stream') {
          if (!platform.isMock || typeof platform.toggleMockStream !== 'function') {
            return sendJson(res, 404, { ok: false, error: 'Yalnızca simülasyon modunda kullanılabilir.' });
          }
          const body = await readJsonBody(req);
          const active = platform.toggleMockStream(body?.active);
          watchdog.addLog('info', `Simülasyon akışı ${active ? 'başlatıldı' : 'durduruldu'}.`);
          await telemetry.sample();
          return sendJson(res, 200, { ok: true, active });
        }

        return sendJson(res, 404, { ok: false, error: 'API uç noktası bulunamadı.' });
      }

      // Static frontend
      if (method === 'GET' || method === 'HEAD') {
        return serveStatic(pathname, res);
      }

      res.writeHead(405);
      res.end('Method Not Allowed');
    } catch (err) {
      const status = err.status || 400;
      if (!res.headersSent) {
        sendJson(res, status, { ok: false, error: err.message || 'Sunucu hatası' });
      }
    }
  });

  const listenPort = options.port !== undefined ? options.port : Number(process.env.PORT || config.port || 8787);
  const listenHost = options.host || config.bindAddress || '0.0.0.0';

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(listenPort, listenHost, resolve);
  });

  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : listenPort;

  async function close() {
    clearInterval(keepAliveTimer);
    clearTimeout(iconRestoreTimer);
    stats.flush(true);
    telemetry.stop();
    platform.close?.();
    unsubscribeTelemetry();
    for (const client of sseClients) {
      client.end();
    }
    sseClients.clear();
    await new Promise((resolve) => server.close(resolve));
  }

  return {
    server,
    port: actualPort,
    isMock: platform.isMock,
    usedDefaultPin,
    platform,
    watchdog,
    close
  };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  createApp()
    .then((app) => {
      const modeLabel = app.isMock ? 'SIMÜLASYON (MOCK)' : 'WINDOWS CANLI';
      console.log(`\n=== Cloud Rig Panel [${modeLabel}] ===`);
      console.log(`Adres : http://localhost:${app.port}`);
      if (app.usedDefaultPin) {
        console.log('Varsayılan PIN : 2468 (Üretim için RIG_PIN veya config.json ile değiştirin)');
      }
      console.log('Durdurmak için Ctrl+C.\n');

      const shutdown = async () => {
        await app.close();
        process.exit(0);
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('Sunucu başlatılamadı:', err);
      process.exit(1);
    });
}
