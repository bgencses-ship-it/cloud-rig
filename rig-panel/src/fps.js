import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PRESENTMON_URL = 'https://github.com/GameTechDev/PresentMon/releases/download/v2.6.1/PresentMon-2.6.1-x64.exe';
const SESSION_NAME = 'CloudRigFPS';
const SAMPLE_WINDOW_MS = 2000;
const MAX_SAMPLES_PER_APP = 400;
const IDLE_STOP_MS = 90000;

const IGNORED_APPS = new Set([
  'dwm.exe',
  'explorer.exe',
  'chrome.exe',
  'msedge.exe',
  'brave.exe',
  'opera.exe',
  'firefox.exe',
  'discord.exe',
  'steam.exe',
  'steamwebhelper.exe',
  'sunshine.exe',
  'apollo.exe',
  'nvcontainer.exe',
  'nvidia overlay.exe',
  'nvidia share.exe',
  'applicationframehost.exe',
  'searchhost.exe',
  'shellexperiencehost.exe',
  'startmenuexperiencehost.exe',
  'textinputhost.exe',
  'lockapp.exe',
  'widgets.exe',
  'taskmgr.exe',
  'powershell.exe',
  'cmd.exe',
  'windowsterminal.exe',
  'code.exe',
  'vodka-launcher.exe'
]);

export function createFpsMonitor({ isMock = false } = {}) {
  if (isMock || process.platform !== 'win32') {
    return {
      touch() {},
      getMetrics() {
        return {
          available: false,
          installing: false,
          active: false,
          fps: null,
          frameTimeMs: null,
          low1PctFps: null,
          app: null
        };
      },
      stop() {}
    };
  }

  const installDir = path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'CloudRig');
  const binPath = path.join(installDir, 'PresentMon.exe');

  let downloading = false;
  let lastDownloadFailMs = 0;
  let child = null;
  let lastSpawnMs = 0;
  let lastActiveMs = 0;
  let lineBuffer = '';
  let appIdx = -1;
  let msIdx = -1;
  const samplesByApp = new Map();

  function hasValidBinary() {
    try {
      return fs.existsSync(binPath) && fs.statSync(binPath).size > 200 * 1024;
    } catch {
      return false;
    }
  }

  async function ensureBinary() {
    if (hasValidBinary() || downloading) return;
    if (lastDownloadFailMs && Date.now() - lastDownloadFailMs < 5 * 60 * 1000) return;

    downloading = true;
    const tmpPath = `${binPath}.tmp`;
    try {
      fs.mkdirSync(installDir, { recursive: true });
      const res = await fetch(PRESENTMON_URL, {
        headers: { 'User-Agent': 'CloudRigPanel' },
        redirect: 'follow',
        signal: AbortSignal.timeout(45000)
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 200 * 1024) {
        throw new Error('İndirilen PresentMon dosyası eksik.');
      }
      fs.writeFileSync(tmpPath, buf);
      fs.renameSync(tmpPath, binPath);
    } catch {
      lastDownloadFailMs = Date.now();
      try { fs.unlinkSync(tmpPath); } catch {}
    } finally {
      downloading = false;
    }
  }

  function handleLine(rawLine) {
    const line = rawLine.trim();
    if (!line) return;
    const cols = line.split(',');

    if (appIdx === -1 || msIdx === -1) {
      const lowerCols = cols.map((c) => c.trim().toLowerCase());
      if (lowerCols.includes('application')) {
        appIdx = lowerCols.indexOf('application');
        msIdx = lowerCols.indexOf('msbetweenpresents');
        if (msIdx === -1) msIdx = lowerCols.indexOf('frametime');
        if (msIdx === -1) msIdx = lowerCols.indexOf('msbetweenappstart');
      }
      return;
    }

    if (cols.length <= Math.max(appIdx, msIdx)) return;
    const app = cols[appIdx].trim();
    if (!app || IGNORED_APPS.has(app.toLowerCase())) return;

    const ms = Number.parseFloat(cols[msIdx]);
    if (!Number.isFinite(ms) || ms <= 0.2 || ms > 2000) return;

    let arr = samplesByApp.get(app);
    if (!arr) {
      arr = [];
      samplesByApp.set(app, arr);
    }
    arr.push({ ts: Date.now(), ms });
    if (arr.length > MAX_SAMPLES_PER_APP) {
      arr.splice(0, arr.length - MAX_SAMPLES_PER_APP);
    }
  }

  function startChild() {
    if (child || !hasValidBinary()) return;
    const now = Date.now();
    if (now - lastSpawnMs < 5000) return;
    lastSpawnMs = now;
    lineBuffer = '';
    appIdx = -1;
    msIdx = -1;

    try {
      const proc = spawn(binPath, [
        '--output_stdout',
        '--no_console_stats',
        '--no_track_gpu',
        '--no_track_input',
        '--no_track_display',
        '--stop_existing_session',
        '--session_name', SESSION_NAME
      ], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      });
      child = proc;

      proc.stdout?.on('data', (chunk) => {
        lineBuffer += chunk.toString('utf8');
        const lines = lineBuffer.split(/\r?\n/);
        lineBuffer = lines.pop() || '';
        for (const l of lines) handleLine(l);
      });

      proc.on('exit', () => {
        if (child === proc) {
          child = null;
        }
      });
      proc.on('error', () => {
        if (child === proc) {
          child = null;
        }
      });
    } catch {
      child = null;
    }
  }

  function stopChild() {
    if (child) {
      try { child.kill(); } catch {}
      child = null;
    }
    lineBuffer = '';
    appIdx = -1;
    msIdx = -1;
    samplesByApp.clear();
  }

  function touch(shouldRun) {
    const now = Date.now();
    if (shouldRun) {
      lastActiveMs = now;
      if (!hasValidBinary()) {
        ensureBinary();
        return;
      }
      if (!child) {
        startChild();
      }
    } else if (child && lastActiveMs > 0 && now - lastActiveMs > IDLE_STOP_MS) {
      stopChild();
    }
  }

  function getMetrics(nowMs = Date.now()) {
    const cutoff = nowMs - SAMPLE_WINDOW_MS;
    let bestApp = null;
    let bestSamples = null;

    for (const [app, arr] of samplesByApp.entries()) {
      const fresh = arr.filter((s) => s.ts >= cutoff);
      if (fresh.length === 0) {
        samplesByApp.delete(app);
        continue;
      }
      samplesByApp.set(app, fresh);
      if (fresh.length >= 3 && (!bestSamples || fresh.length > bestSamples.length)) {
        bestApp = app;
        bestSamples = fresh;
      }
    }

    if (!bestApp || !bestSamples) {
      return {
        available: hasValidBinary(),
        installing: downloading,
        active: false,
        fps: null,
        frameTimeMs: null,
        low1PctFps: null,
        app: null
      };
    }

    const msList = bestSamples.map((s) => s.ms);
    const sumMs = msList.reduce((acc, v) => acc + v, 0);
    const avgMs = sumMs / msList.length;
    const fps = Math.max(1, Math.min(999, Math.round(1000 / avgMs)));
    const frameTimeMs = Number(avgMs.toFixed(1));

    const sortedDesc = [...msList].sort((a, b) => b - a);
    const lowCount = Math.max(1, Math.ceil(sortedDesc.length * 0.01));
    const lowAvgMs = sortedDesc.slice(0, lowCount).reduce((acc, v) => acc + v, 0) / lowCount;
    const low1PctFps = Math.max(1, Math.min(fps, Math.round(1000 / lowAvgMs)));

    return {
      available: true,
      installing: false,
      active: true,
      fps,
      frameTimeMs,
      low1PctFps,
      app: bestApp.replace(/\.exe$/i, '')
    };
  }

  return {
    touch,
    getMetrics,
    stop: stopChild
  };
}
