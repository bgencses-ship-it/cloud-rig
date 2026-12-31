import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createFpsMonitor } from './fps.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SLEEP_HELPER_PATH = path.resolve(__dirname, '../../scripts/windows/helpers/sleep-now.ps1');

export const PROTECTED_PROCESS_NAMES = new Set([
  'system',
  'idle',
  'registry',
  'memory compression',
  'smss',
  'csrss',
  'wininit',
  'services',
  'lsass',
  'svchost',
  'dwm',
  'winlogon',
  'node'
]);

export const RAM_BOOST_ALLOWLIST = new Set([
  'chrome',
  'msedge',
  'brave',
  'opera',
  'firefox',
  'discord',
  'spotify',
  'epicgameslauncher',
  'riotclientservices',
  'onedrive',
  'teams',
  'ms-teams',
  'slack',
  'whatsapp'
]);

export function isProtectedProcess(name, pid) {
  if (!Number.isInteger(pid) || pid <= 4) return true;
  if (!name) return true;
  const normalized = String(name).toLowerCase().replace(/\.exe$/i, '');
  return PROTECTED_PROCESS_NAMES.has(normalized);
}

/**
 * Parses `tasklist.exe /FO CSV /NH` output across English and Turkish Windows locales.
 */
export function parseTasklistCsv(csvText) {
  const results = [];
  for (const rawLine of String(csvText || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || !line.startsWith('"')) continue;
    const cols = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        cols.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    cols.push(cur);
    if (cols.length < 5) continue;
    const name = cols[0].trim();
    const pid = Number.parseInt(cols[1].trim(), 10);
    const kbDigits = cols[4].replace(/[^\d]/g, '');
    const ramMb = kbDigits ? Math.round(Number.parseInt(kbDigits, 10) / 1024) : 0;
    if (!name || !Number.isInteger(pid) || pid <= 4 || ramMb < 5) continue;
    results.push({
      pid,
      name,
      ramMb,
      protected: isProtectedProcess(name, pid)
    });
  }
  results.sort((a, b) => b.ramMb - a.ramMb);
  return results.slice(0, 25);
}

function isTailscaleIp(ip) {
  if (!ip) return false;
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some(Number.isNaN)) return false;
  // CGNAT 100.64.0.0/10
  return parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
}

function detectNetworkInterfaces() {
  const ifaces = os.networkInterfaces();
  let lanIp = null;
  let tailscaleIp = null;
  let mac = null;

  for (const [name, addrs] of Object.entries(ifaces)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family !== 'IPv4' || addr.internal) continue;
      if (addr.address.startsWith('169.254.')) continue; // APIPA
      if (isTailscaleIp(addr.address) || name.toLowerCase().includes('tailscale')) {
        if (!tailscaleIp) tailscaleIp = addr.address;
      } else if (!lanIp) {
        lanIp = addr.address;
        if (addr.mac && addr.mac !== '00:00:00:00:00:00') {
          mac = addr.mac.toUpperCase();
        }
      }
    }
  }
  return { lanIp, tailscaleIp, mac };
}

function getCpuTimes() {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq;
  }
  return { idle, total };
}

function findNvidiaSmiPath() {
  const candidates = [
    'nvidia-smi',
    'C:\\Windows\\System32\\nvidia-smi.exe',
    'C:\\Program Files\\NVIDIA Corporation\\NVSMI\\nvidia-smi.exe'
  ];
  for (const candidate of candidates) {
    if (candidate === 'nvidia-smi') return candidate;
    if (fs.existsSync(candidate)) return candidate;
  }
  return 'nvidia-smi';
}

function createMockAdapter() {
  let streamActive = false;
  let tick = 0;
  let lastAction = null;
  let powerPlan = 'performance';
  let mockPowerLimitW = 165;
  let mockVolume = 65;
  let mockMuted = false;
  let lastClipboard = '';
  const mockIconState = {
    autoRestore: true,
    layouts: {
      '2560x1600': { savedAt: Date.now(), count: 14 }
    }
  };
  const services = {
    streaming: { name: 'SunshineService', displayName: 'Sunshine', installed: true, running: true },
    tailscale: { name: 'Tailscale', displayName: 'Tailscale', installed: true, running: true },
    openssh: { name: 'sshd', displayName: 'OpenSSH', installed: true, running: true },
    audio: { name: 'Audiosrv', displayName: 'Windows Audio', installed: true, running: true }
  };

  let mockProcesses = [
    { pid: 14220, name: 'Cyberpunk2077.exe', ramMb: 6840 },
    { pid: 9812, name: 'steamwebhelper.exe', ramMb: 640 },
    { pid: 8420, name: 'steam.exe', ramMb: 412 },
    { pid: 4120, name: 'sunshine.exe', ramMb: 185 },
    { pid: 3310, name: 'nvcontainer.exe', ramMb: 142 },
    { pid: 2104, name: 'tailscaled.exe', ramMb: 78 },
    { pid: 1800, name: 'Discord.exe', ramMb: 320 },
    { pid: 920, name: 'svchost.exe', ramMb: 110 }
  ];

  return {
    isMock: true,
    toggleMockStream(forceState) {
      streamActive = typeof forceState === 'boolean' ? forceState : !streamActive;
      return streamActive;
    },
    async collectSnapshot() {
      tick += 1;
      const wave = Math.sin(tick / 4);
      const gpuLoadPct = streamActive
        ? Math.round(78 + wave * 12)
        : Math.round(3 + Math.abs(wave) * 4);
      const encoderPct = streamActive
        ? Math.round(34 + wave * 8)
        : 0;
      const decoderPct = streamActive ? 4 : 0;
      const tempC = streamActive
        ? Math.round(67 + wave * 3)
        : Math.round(38 + wave * 1.5);
      const powerW = streamActive
        ? Math.round(245 + wave * 25)
        : Math.round(24 + Math.abs(wave) * 4);
      const fanPct = streamActive ? Math.round(56 + wave * 5) : 30;
      const vramUsedMb = streamActive ? 9420 : 1280;

      const totalRamMb = 32768;
      const usedRamMb = streamActive ? 18450 + Math.round(wave * 180) : 7820;

      return {
        ts: Date.now(),
        mock: true,
        hostName: 'CLOUD-RIG-MOCK',
        uptimeSec: 14820 + tick * 2,
        cpu: {
          loadPct: streamActive ? Math.round(42 + wave * 8) : Math.round(6 + Math.abs(wave) * 3),
          ramUsedMb: usedRamMb,
          ramTotalMb: totalRamMb
        },
        gpu: {
          available: true,
          name: 'NVIDIA GeForce RTX 4080',
          tempC,
          loadPct: gpuLoadPct,
          encoderPct,
          decoderPct,
          vramUsedMb,
          vramTotalMb: 16384,
          powerW,
          powerLimitW: mockPowerLimitW,
          fanPct,
          pstate: streamActive ? 'P0' : 'P8'
        },
        network: {
          lanIp: '192.168.1.150',
          tailscaleIp: '100.84.12.42',
          tailscaleOnline: services.tailscale.running,
          mac: 'AA:BB:CC:DD:EE:FF',
          downMBs: streamActive ? Number((1.4 + Math.abs(wave) * 1.2).toFixed(1)) : Number((42.5 + wave * 6.5).toFixed(1)),
          upMBs: streamActive ? Number((14.2 + wave * 2.1).toFixed(1)) : 0.6
        },
        disks: [
          { drive: 'C:', freeGb: 248, totalGb: 930 },
          { drive: 'D:', freeGb: 612, totalGb: 1862 }
        ],
        services: {
          streaming: {
            serverName: services.streaming.displayName,
            serviceName: services.streaming.name,
            installed: services.streaming.installed,
            running: services.streaming.running
          },
          tailscale: {
            installed: services.tailscale.installed,
            running: services.tailscale.running
          },
          openssh: {
            installed: services.openssh.installed,
            running: services.openssh.running
          },
          audio: {
            installed: services.audio.installed,
            running: services.audio.running
          }
        },
        stream: {
          activeSession: streamActive,
          activePorts: streamActive ? [47998, 48010] : [],
          clientHint: streamActive ? 'Steam Deck OLED (LAN)' : null
        },
        fps: streamActive
          ? {
              available: true,
              installing: false,
              active: true,
              fps: Math.round(60 + wave * 4),
              frameTimeMs: Number((1000 / (60 + wave * 4)).toFixed(1)),
              low1PctFps: Math.round(53 + wave * 3),
              app: 'Cyberpunk2077'
            }
          : {
              available: true,
              installing: false,
              active: false,
              fps: null,
              frameTimeMs: null,
              low1PctFps: null,
              app: null
            },
        processes: mockProcesses.map((p) => ({
          ...p,
          protected: isProtectedProcess(p.name, p.pid)
        })),
        powerPlan,
        lastSimulatedAction: lastAction
      };
    },
    async setPowerPlan(plan) {
      if (!['balanced', 'performance', 'powersaver'].includes(plan)) {
        throw new Error(`Geçersiz güç planı: ${plan}`);
      }
      powerPlan = plan;
      return { ok: true, plan, simulated: true, message: `Güç planı değiştirildi: ${plan} (Simülasyon).` };
    },
    async listApolloApps() {
      return [
        { name: 'Desktop', key: 'apollo:Desktop' },
        { name: 'Steam Big Picture', key: 'steam-bigpicture' },
        { name: 'VODKA Launcher', key: 'vodka' },
        { name: 'Spider-Man 2', key: 'apollo:Spider-Man 2' }
      ];
    },
    async terminateStream() {
      streamActive = false;
      return { ok: true, simulated: true, message: 'Aktif yayın oturumu sonlandırıldı (Simülasyon).' };
    },
    async selfUpdate(githubRepo) {
      if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(String(githubRepo || ''))) {
        throw new Error('Geçersiz GitHub repo formatı (örnek: kullanici/cloud-rig).');
      }
      return { ok: true, simulated: true, message: `${githubRepo} üzerinden güncelleme tamamlandı (Simülasyon).` };
    },
    async restartService(key) {
      if (!services[key]) {
        throw new Error(`Bilinmeyen servis anahtarı: ${key}`);
      }
      services[key].running = true;
      lastAction = { type: 'restart-service', key, ts: Date.now() };
      return { ok: true, service: services[key].name, message: `${services[key].displayName} yeniden başlatıldı (Simülasyon).` };
    },
    async executePowerAction(action) {
      const allowed = new Set(['sleep', 'reboot', 'shutdown', 'lock', 'launch-steam-bigpicture']);
      if (!allowed.has(action)) {
        throw new Error(`İzin verilmeyen güç işlemi: ${action}`);
      }
      lastAction = { type: 'power', action, ts: Date.now() };
      const labels = {
        sleep: 'Bilgisayar uyku moduna alındı (Simülasyon).',
        reboot: 'Bilgisayar yeniden başlatılıyor (Simülasyon).',
        shutdown: 'Bilgisayar kapatılıyor (Simülasyon).',
        lock: 'Oturum kilitlendi (Simülasyon).',
        'launch-steam-bigpicture': 'Steam Big Picture başlatıldı (Simülasyon).'
      };
      return { ok: true, action, simulated: true, message: labels[action] };
    },
    async launchApp(appKey) {
      const labels = {
        vodka: 'VODKA Launcher başlatıldı (Simülasyon).',
        'steam-bigpicture': 'Steam Big Picture başlatıldı (Simülasyon).'
      };
      if (String(appKey).startsWith('apollo:')) {
        const name = String(appKey).slice(7);
        lastAction = { type: 'launch-app', appKey, ts: Date.now() };
        return { ok: true, app: appKey, simulated: true, message: `${name} başlatıldı (Simülasyon).` };
      }
      if (!labels[appKey]) {
        throw new Error(`Bilinmeyen uygulama: ${appKey}`);
      }
      lastAction = { type: 'launch-app', appKey, ts: Date.now() };
      return { ok: true, app: appKey, simulated: true, message: labels[appKey] };
    },
    async killProcess(pid) {
      const parsedPid = Number(pid);
      const proc = mockProcesses.find((p) => p.pid === parsedPid);
      if (!proc) {
        throw new Error(`PID ${parsedPid} bulunamadı.`);
      }
      if (isProtectedProcess(proc.name, proc.pid)) {
        const err = new Error(`Korumalı sistem/rig süreci sonlandırılamaz: ${proc.name}`);
        err.status = 403;
        throw err;
      }
      mockProcesses = mockProcesses.filter((p) => p.pid !== parsedPid);
      return { ok: true, pid: parsedPid, name: proc.name, message: `${proc.name} (PID ${parsedPid}) sonlandırıldı (Simülasyon).` };
    },
    setMockServiceRunning(key, running) {
      if (services[key]) services[key].running = Boolean(running);
    },
    async captureScreen() {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><rect width="960" height="540" fill="#0b0e14"/><text x="480" y="260" fill="#38bdf8" font-family="sans-serif" font-size="28" text-anchor="middle">CLOUD-RIG-MOCK • Canlı Masaüstü Önizleme</text><text x="480" y="302" fill="#7c879b" font-family="sans-serif" font-size="16" text-anchor="middle">${new Date().toLocaleTimeString('tr-TR')}</text></svg>`;
      return { contentType: 'image/svg+xml', buffer: Buffer.from(svg, 'utf8') };
    },
    async sendKey(key) {
      const allowed = new Set(['enter', 'esc', 'space', 'alt_f4', 'alt_tab', 'win_d', 'alt_enter', 'win_alt_b', 'f5', 'f7', 'f9', 'f10']);
      if (!allowed.has(key)) throw new Error(`Geçersiz tuş: ${key}`);
      return { ok: true, key, simulated: true, message: `${key.toUpperCase()} tuşu gönderildi (Simülasyon).` };
    },
    async cleanDisk() {
      return { ok: true, freedMb: 482, simulated: true, message: 'Disk temizlendi: ~482 MB alan açıldı (Simülasyon).' };
    },
    async runNetTest() {
      return {
        ok: true,
        target: '1.1.1.1',
        avgMs: 9,
        jitterMs: 1,
        lossPct: 0,
        status: 'good',
        simulated: true,
        message: 'Ağ Temiz: 9 ms · Jitter 1 ms · Kayıp %0 (Simülasyon)'
      };
    },
    async setGpuPowerLimit(watts) {
      const w = Math.round(Number(watts));
      if (!Number.isFinite(w) || w < 100 || w > 180) {
        throw new Error('GPU güç limiti 100W ile 180W arasında olmalıdır.');
      }
      mockPowerLimitW = w;
      return { ok: true, watts: w, simulated: true, message: `GPU güç limiti ${w}W olarak ayarlandı (Simülasyon).` };
    },
    async clickScreen(normX, normY, button = 'left') {
      const x = Number(normX);
      const y = Number(normY);
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) {
        throw new Error('Geçersiz ekran koordinatı.');
      }
      if (!['left', 'right', 'double'].includes(button)) {
        throw new Error(`Geçersiz fare tuşu: ${button}`);
      }
      return { ok: true, x, y, button, simulated: true, message: `Tıklandı (${button}) (Simülasyon).` };
    },
    async setClipboard(text) {
      if (typeof text !== 'string' || !text.trim()) {
        throw new Error('Panoya kopyalanacak metin boş olamaz.');
      }
      if (text.length > 20000) {
        throw new Error('Metin çok uzun (en fazla 20.000 karakter).');
      }
      lastClipboard = text;
      return { ok: true, length: lastClipboard.length, simulated: true, message: 'PC panosuna kopyalandı (Simülasyon).' };
    },
    async typeText(text) {
      if (typeof text !== 'string' || !text.trim()) {
        throw new Error('Yazılacak metin boş olamaz.');
      }
      if (text.length > 2000) {
        throw new Error('Metin çok uzun (en fazla 2.000 karakter).');
      }
      return { ok: true, length: text.length, simulated: true, message: 'Metin yazıldı (Simülasyon).' };
    },
    async setVolume({ level, mute } = {}) {
      const hasMute = typeof mute === 'boolean';
      const hasLevel = level !== undefined && level !== null && level !== '';
      if (!hasMute && !hasLevel) {
        throw new Error('Ses seviyesi veya sessize alma bilgisi gerekli.');
      }
      if (hasLevel) {
        const lvl = Math.round(Number(level));
        if (!Number.isFinite(lvl) || lvl < 0 || lvl > 100) {
          throw new Error('Ses seviyesi 0 ile 100 arasında olmalıdır.');
        }
        mockVolume = lvl;
      }
      if (hasMute) {
        mockMuted = mute;
      }
      return {
        ok: true,
        level: mockVolume,
        mute: mockMuted,
        simulated: true,
        message: mockMuted ? 'Ses kapatıldı (Simülasyon).' : `Ses seviyesi %${mockVolume} (Simülasyon).`
      };
    },
    async ramBoost() {
      const closed = [];
      let freedMb = 0;
      const kept = [];
      for (const proc of mockProcesses) {
        const base = String(proc.name || '').toLowerCase().replace(/\.exe$/i, '');
        if (!isProtectedProcess(proc.name, proc.pid) && RAM_BOOST_ALLOWLIST.has(base)) {
          closed.push(proc.name);
          freedMb += proc.ramMb || 0;
        } else {
          kept.push(proc);
        }
      }
      mockProcesses = kept;
      return {
        ok: true,
        closedCount: closed.length,
        freedMb,
        closedNames: closed,
        simulated: true,
        message: closed.length > 0
          ? `${closed.length} gereksiz uygulama kapatıldı, ~${freedMb} MB RAM açıldı (Simülasyon).`
          : 'Kapatılacak gereksiz arka plan uygulaması bulunamadı (Simülasyon).'
      };
    },
    async emergencyRecover(kind) {
      if (kind !== 'explorer' && kind !== 'gpu_driver') {
        throw new Error(`Geçersiz kurtarma komutu: ${kind}`);
      }
      return {
        ok: true,
        kind,
        simulated: true,
        message: kind === 'explorer'
          ? 'Windows Explorer yeniden başlatıldı (Simülasyon).'
          : 'GPU sürücüsü sıfırlama sinyali gönderildi (Simülasyon).'
      };
    },
    async saveUploadedFile(fileName, dataBase64) {
      const base = path.basename(String(fileName || '')).replace(/[^a-zA-Z0-9._\-\sçğıöşüÇĞİÖŞÜ]/g, '_').trim();
      if (!base || base === '.' || base === '..') {
        throw new Error('Geçersiz dosya adı.');
      }
      const buf = Buffer.from(String(dataBase64 || ''), 'base64');
      if (buf.length === 0) {
        throw new Error('Dosya içeriği boş.');
      }
      if (buf.length > 3 * 1024 * 1024) {
        throw new Error('Dosya boyutu 3 MB sınırını aşıyor.');
      }
      return {
        ok: true,
        fileName: base,
        sizeBytes: buf.length,
        savedPath: `C:\\Users\\Safak\\Downloads\\${base}`,
        simulated: true,
        message: `${base} indirilenlere kaydedildi (Simülasyon).`
      };
    },
    getDesktopIconState() {
      return {
        ok: true,
        autoRestore: mockIconState.autoRestore,
        layouts: Object.entries(mockIconState.layouts).map(([resolution, v]) => ({
          resolution,
          count: v.count,
          savedAt: v.savedAt
        }))
      };
    },
    setDesktopIconAutoRestore(enabled) {
      mockIconState.autoRestore = Boolean(enabled);
      return this.getDesktopIconState();
    },
    async saveDesktopIcons() {
      mockIconState.layouts['2560x1600'] = { savedAt: Date.now(), count: 14 };
      return {
        ok: true,
        resolution: '2560x1600',
        count: 14,
        simulated: true,
        message: '2560x1600 için 14 simge konumu kaydedildi (Simülasyon).'
      };
    },
    async restoreDesktopIcons() {
      return {
        ok: true,
        resolution: '2560x1600',
        restoredCount: 14,
        simulated: true,
        message: '2560x1600 simge düzeni geri yüklendi (14 simge, Simülasyon).'
      };
    },
    close() {}
  };
}

function createWindowsAdapter() {
  let prevCpu = getCpuTimes();
  let prevNetStats = null;
  let lastNetSpeed = { downMBs: 0, upMBs: 0 };
  let lastNetQueryMs = 0;
  let cachedDisks = [];
  let lastDiskQueryMs = 0;
  let cachedServices = null;
  let lastServicesQueryMs = 0;
  let cachedProcesses = [];
  let lastProcessesQueryMs = 0;
  let cachedPowerPlan = 'balanced';
  let lastPowerPlanQueryMs = 0;
  let detectedStreamingService = null;
  const nvidiaSmiPath = findNvidiaSmiPath();
  const fpsMonitor = createFpsMonitor({ isMock: false });
  const iconPublicDir = path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'CloudRig');
  const iconStorePath = path.join(iconPublicDir, 'icon-layouts.json');

  function loadIconStore() {
    if (fs.existsSync(iconStorePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(iconStorePath, 'utf8').replace(/^\uFEFF/, ''));
        if (parsed && typeof parsed === 'object') {
          return { autoRestore: parsed.autoRestore !== false, layouts: parsed.layouts || {} };
        }
      } catch {
        // fallback to default
      }
    }
    return { autoRestore: true, layouts: {} };
  }

  function saveIconStore(store) {
    fs.mkdirSync(iconPublicDir, { recursive: true });
    const tmp = `${iconStorePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
    fs.renameSync(tmp, iconStorePath);
  }

  async function runInteractivePs(taskName, psContent, timeoutMs = 8000) {
    const tmpDir = path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'CloudRig');
    fs.mkdirSync(tmpDir, { recursive: true });
    const scriptPath = path.join(tmpDir, `${taskName}.ps1`);
    const vbsPath = path.join(tmpDir, `${taskName}.vbs`);
    fs.writeFileSync(scriptPath, psContent, 'utf8');
    const runnerPs = `
      $ErrorActionPreference = 'Stop'
      $vbs = 'CreateObject("WScript.Shell").Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -File ""${scriptPath.replace(/'/g, "''")}""", 0, False'
      [System.IO.File]::WriteAllText('${vbsPath.replace(/'/g, "''")}', $vbs)
      $arg = '//B //Nologo "${vbsPath.replace(/'/g, "''")}"'
      $act = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument $arg
      $prin = New-ScheduledTaskPrincipal -GroupId 'BUILTIN\\Users' -RunLevel Highest
      $set = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
      Register-ScheduledTask -TaskName '${taskName}' -Action $act -Principal $prin -Settings $set -Force | Out-Null
      Start-ScheduledTask -TaskName '${taskName}'
    `;
    await execFileAsync('powershell.exe', ['-NoProfile', '-Command', runnerPs], { timeout: timeoutMs });
  }

  async function queryNetworkSpeed() {
    const now = Date.now();
    if (lastNetQueryMs > 0 && now - lastNetQueryMs < 4000) {
      return lastNetSpeed;
    }
    const psScript = `
      $s = Get-NetAdapterStatistics -ErrorAction SilentlyContinue | Where-Object { $_.ReceivedBytes -gt 0 -and $_.Name -notmatch 'Tailscale|Loopback' }
      $rx = ($s | Measure-Object ReceivedBytes -Sum).Sum
      $tx = ($s | Measure-Object SentBytes -Sum).Sum
      [PSCustomObject]@{ rx = [double]$rx; tx = [double]$tx } | ConvertTo-Json -Compress
    `;
    try {
      const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', psScript], { timeout: 6000 });
      const parsed = JSON.parse(stdout.trim() || '{}');
      const doneMs = Date.now();
      const rx = Number(parsed.rx) || 0;
      const tx = Number(parsed.tx) || 0;
      if (prevNetStats && doneMs > prevNetStats.ts && rx >= prevNetStats.rx && tx >= prevNetStats.tx) {
        const dtSec = (doneMs - prevNetStats.ts) / 1000;
        lastNetSpeed = {
          downMBs: Number(((rx - prevNetStats.rx) / dtSec / (1024 * 1024)).toFixed(1)),
          upMBs: Number(((tx - prevNetStats.tx) / dtSec / (1024 * 1024)).toFixed(1))
        };
      }
      prevNetStats = { ts: doneMs, rx, tx };
      lastNetQueryMs = doneMs;
      return lastNetSpeed;
    } catch {
      return lastNetSpeed;
    }
  }

  async function queryDisks() {
    const now = Date.now();
    if (cachedDisks.length > 0 && now - lastDiskQueryMs < 30000) {
      return cachedDisks;
    }
    const psScript = `
      Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | Select-Object DeviceID, @{N='FreeGb';E={[math]::Round($_.FreeSpace/1GB)}}, @{N='TotalGb';E={[math]::Round($_.Size/1GB)}} | ConvertTo-Json -Compress
    `;
    try {
      const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', psScript], { timeout: 4000 });
      const raw = stdout.trim();
      if (!raw) return cachedDisks;
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      cachedDisks = list
        .filter((d) => d && d.DeviceID && d.TotalGb > 0)
        .map((d) => ({ drive: d.DeviceID, freeGb: Number(d.FreeGb) || 0, totalGb: Number(d.TotalGb) || 0 }));
      lastDiskQueryMs = now;
    } catch {
      // keep previous cache
    }
    return cachedDisks;
  }

  async function queryNvidiaGpu() {
    try {
      const { stdout } = await execFileAsync(nvidiaSmiPath, [
        '--query-gpu=name,temperature.gpu,utilization.gpu,utilization.encoder,utilization.decoder,memory.used,memory.total,power.draw,power.limit,fan.speed,pstate',
        '--format=csv,noheader,nounits'
      ], { timeout: 3000 });

      const line = stdout.trim().split(/\r?\n/)[0];
      if (!line) throw new Error('Empty nvidia-smi output');
      const cols = line.split(',').map((s) => s.trim());
      const num = (v) => {
        const n = Number.parseFloat(v);
        return Number.isFinite(n) ? Math.round(n) : 0;
      };
      return {
        available: true,
        name: cols[0] || 'NVIDIA GPU',
        tempC: num(cols[1]),
        loadPct: num(cols[2]),
        encoderPct: num(cols[3]),
        decoderPct: num(cols[4]),
        vramUsedMb: num(cols[5]),
        vramTotalMb: num(cols[6]),
        powerW: num(cols[7]),
        powerLimitW: num(cols[8]),
        fanPct: num(cols[9]),
        pstate: cols[10] || 'P0'
      };
    } catch {
      return {
        available: false,
        name: 'NVIDIA GPU (Okunamadı)',
        tempC: 0,
        loadPct: 0,
        encoderPct: 0,
        decoderPct: 0,
        vramUsedMb: 0,
        vramTotalMb: 0,
        powerW: 0,
        powerLimitW: 0,
        fanPct: 0,
        pstate: 'N/A'
      };
    }
  }

  async function queryTailscaleStatus(fallbackIp) {
    try {
      const { stdout } = await execFileAsync('tailscale', ['status', '--json'], { timeout: 3000 });
      const data = JSON.parse(stdout);
      const ips = data?.Self?.TailscaleIPs || [];
      const v4 = ips.find((ip) => !ip.includes(':')) || fallbackIp;
      return {
        tailscaleIp: v4 || null,
        tailscaleOnline: data?.Self?.Online === true || data?.BackendState === 'Running'
      };
    } catch {
      return {
        tailscaleIp: fallbackIp || null,
        tailscaleOnline: Boolean(fallbackIp)
      };
    }
  }

  async function queryServices(force = false) {
    const now = Date.now();
    if (!force && cachedServices && now - lastServicesQueryMs < 10000) {
      return cachedServices;
    }
    const psScript = `
      $names = @('ApolloService','Apollo','SunshineService','sunshine','Tailscale','sshd','Audiosrv')
      $res = foreach ($n in $names) {
        $s = Get-Service -Name $n -ErrorAction SilentlyContinue
        if ($s) { [PSCustomObject]@{ Name=$s.Name; Status=$s.Status.ToString() } }
      }
      $res | ConvertTo-Json -Compress
    `;
    try {
      const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', psScript], { timeout: 6000 });
      const raw = stdout.trim();
      const parsed = raw ? JSON.parse(raw) : [];
      const list = Array.isArray(parsed) ? parsed : [parsed];
      const byName = new Map(list.map((item) => [item.Name.toLowerCase(), item]));

      const streamCandidates = [
        { key: 'sunshineservice', label: 'Sunshine' },
        { key: 'sunshine', label: 'Sunshine' },
        { key: 'apolloservice', label: 'Apollo' },
        { key: 'apollo', label: 'Apollo' }
      ];

      let streamInfo = { serverName: 'None', serviceName: null, installed: false, running: false };
      for (const c of streamCandidates) {
        const match = byName.get(c.key);
        if (match) {
          detectedStreamingService = match.Name;
          streamInfo = {
            serverName: c.label,
            serviceName: match.Name,
            installed: true,
            running: match.Status === 'Running'
          };
          break;
        }
      }

      const ts = byName.get('tailscale');
      const ssh = byName.get('sshd');
      const aud = byName.get('audiosrv');

      cachedServices = {
        streaming: streamInfo,
        tailscale: { installed: Boolean(ts), running: ts?.Status === 'Running' },
        openssh: { installed: Boolean(ssh), running: ssh?.Status === 'Running' },
        audio: { installed: Boolean(aud), running: aud?.Status === 'Running' }
      };
      lastServicesQueryMs = Date.now();
      return cachedServices;
    } catch {
      return cachedServices || {
        streaming: { serverName: 'None', serviceName: null, installed: false, running: false },
        tailscale: { installed: false, running: false },
        openssh: { installed: false, running: false },
        audio: { installed: false, running: false }
      };
    }
  }

  async function detectActiveStream(gpu) {
    const streamPorts = [47984, 47989, 47998, 47999, 48000, 48010];
    const activePorts = new Set();
    try {
      const { stdout } = await execFileAsync('netstat.exe', ['-ano'], { timeout: 3000 });
      for (const line of stdout.split(/\r?\n/)) {
        if (!line.includes('ESTABLISHED') && !line.includes('UDP')) continue;
        for (const p of streamPorts) {
          if (line.includes(`:${p} `)) activePorts.add(p);
        }
      }
    } catch {
      // ignore netstat failures
    }
    const activeSession = activePorts.has(47998) || activePorts.has(48010) || gpu.encoderPct >= 5;
    return {
      activeSession,
      activePorts: Array.from(activePorts),
      clientHint: activeSession ? 'Aktif Moonlight Akışı' : null
    };
  }

  async function queryTopProcesses(force = false) {
    const now = Date.now();
    if (!force && cachedProcesses.length > 0 && now - lastProcessesQueryMs < 5000) {
      return cachedProcesses;
    }
    try {
      // Native tasklist.exe runs in ~40ms even at 95%+ CPU load (no PowerShell CLR startup overhead)
      const { stdout } = await execFileAsync('tasklist.exe', ['/FO', 'CSV', '/NH'], {
        timeout: 4000,
        maxBuffer: 2 * 1024 * 1024
      });
      const parsed = parseTasklistCsv(stdout);
      if (parsed.length > 0) {
        cachedProcesses = parsed;
        lastProcessesQueryMs = Date.now();
      }
      return cachedProcesses;
    } catch {
      return cachedProcesses;
    }
  }

  function findAppsJsonPath() {
    const candidates = [
      'C:\\Program Files\\Apollo\\config\\apps.json',
      'C:\\Program Files\\Sunshine\\config\\apps.json',
      path.join(process.env.ProgramData || 'C:\\ProgramData', 'Apollo', 'apps.json'),
      path.join(process.env.ProgramData || 'C:\\ProgramData', 'Sunshine', 'apps.json')
    ];
    return candidates.find((p) => fs.existsSync(p)) || null;
  }

  async function getActivePowerPlan(force = false) {
    const now = Date.now();
    if (!force && lastPowerPlanQueryMs > 0 && now - lastPowerPlanQueryMs < 15000) {
      return cachedPowerPlan;
    }
    try {
      const { stdout } = await execFileAsync('powercfg.exe', ['/getactivescheme'], { timeout: 4000 });
      const lower = stdout.toLowerCase();
      if (lower.includes('8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c')) cachedPowerPlan = 'performance';
      else if (lower.includes('a1841308-3541-4fab-bc81-f71556f20b0a')) cachedPowerPlan = 'powersaver';
      else cachedPowerPlan = 'balanced';
      lastPowerPlanQueryMs = Date.now();
      return cachedPowerPlan;
    } catch {
      return cachedPowerPlan;
    }
  }

  return {
    isMock: false,
    async collectSnapshot() {
      const curCpu = getCpuTimes();
      const idleDelta = curCpu.idle - prevCpu.idle;
      const totalDelta = curCpu.total - prevCpu.total;
      prevCpu = curCpu;
      const cpuLoadPct = totalDelta > 0 ? Math.max(0, Math.min(100, Math.round((1 - idleDelta / totalDelta) * 100))) : 0;

      const net = detectNetworkInterfaces();
      const [gpu, tsStatus, services, processes, powerPlan, netSpeed, disks] = await Promise.all([
        queryNvidiaGpu(),
        queryTailscaleStatus(net.tailscaleIp),
        queryServices(),
        queryTopProcesses(),
        getActivePowerPlan(),
        queryNetworkSpeed(),
        queryDisks()
      ]);
      const stream = await detectActiveStream(gpu);
      fpsMonitor.touch(Boolean(stream.activeSession || (gpu.loadPct ?? 0) >= 15));
      const fps = fpsMonitor.getMetrics();

      const totalRamMb = Math.round(os.totalmem() / (1024 * 1024));
      const freeRamMb = Math.round(os.freemem() / (1024 * 1024));

      return {
        ts: Date.now(),
        mock: false,
        hostName: os.hostname(),
        uptimeSec: Math.round(os.uptime()),
        cpu: {
          loadPct: cpuLoadPct,
          ramUsedMb: Math.max(0, totalRamMb - freeRamMb),
          ramTotalMb: totalRamMb
        },
        gpu,
        network: {
          lanIp: net.lanIp,
          tailscaleIp: tsStatus.tailscaleIp,
          tailscaleOnline: tsStatus.tailscaleOnline,
          mac: net.mac,
          downMBs: netSpeed.downMBs,
          upMBs: netSpeed.upMBs
        },
        disks,
        services,
        stream,
        fps,
        processes,
        powerPlan
      };
    },
    async setPowerPlan(plan) {
      const guids = {
        balanced: '381b4222-f694-41f0-9685-ff5bb260df2e',
        performance: '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c',
        powersaver: 'a1841308-3541-4fab-bc81-f71556f20b0a'
      };
      const guid = guids[plan];
      if (!guid) throw new Error(`Geçersiz güç planı: ${plan}`);
      await execFileAsync('powercfg.exe', ['/setactive', guid], { timeout: 4000 });
      cachedPowerPlan = plan;
      lastPowerPlanQueryMs = Date.now();
      return { ok: true, plan, message: `Windows güç planı değiştirildi: ${plan}` };
    },
    async listApolloApps() {
      const apps = [{ name: 'Steam Big Picture', key: 'steam-bigpicture' }, { name: 'VODKA Launcher', key: 'vodka' }];
      const jsonPath = findAppsJsonPath();
      if (!jsonPath) return apps;
      try {
        const raw = fs.readFileSync(jsonPath, 'utf8').replace(/^\uFEFF/, '');
        const parsed = JSON.parse(raw);
        for (const item of parsed?.apps || []) {
          if (item?.name && item.name !== 'Steam Big Picture') {
            apps.push({ name: item.name, key: `apollo:${item.name}` });
          }
        }
      } catch {
        // ignore parse errors
      }
      return apps;
    },
    async terminateStream() {
      return this.restartService('streaming');
    },
    async selfUpdate(githubRepo) {
      const repo = String(githubRepo || '').trim();
      if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repo)) {
        throw new Error('Geçersiz GitHub repo formatı (örnek: kullanici/cloud-rig).');
      }
      const panelRoot = path.resolve(__dirname, '..');
      const zipUrl = `https://github.com/${repo}/archive/refs/heads/main.zip`;
      const psScript = `
        $ErrorActionPreference = 'Stop'
        $z = Join-Path $env:TEMP 'CloudRigSelfUpdate.zip'
        $t = Join-Path $env:TEMP 'CloudRigSelfUpdate'
        Invoke-WebRequest -Uri '${zipUrl}' -OutFile $z -TimeoutSec 30
        Remove-Item $t -Recurse -Force -ErrorAction SilentlyContinue
        Expand-Archive -Path $z -DestinationPath $t -Force
        $root = Get-ChildItem -Path $t -Directory | Select-Object -First 1
        Copy-Item (Join-Path $root.FullName 'rig-panel\\src\\*') '${panelRoot.replace(/'/g, "''")}\\src' -Recurse -Force
        Copy-Item (Join-Path $root.FullName 'rig-panel\\public\\*') '${panelRoot.replace(/'/g, "''")}\\public' -Recurse -Force
        Remove-Item $z -Force -ErrorAction SilentlyContinue
        Remove-Item $t -Recurse -Force -ErrorAction SilentlyContinue
      `;
      await execFileAsync('powershell.exe', ['-NoProfile', '-Command', psScript], { timeout: 60000 });

      // Spawn restart outside Scheduled Task job object via WMI/CIM so Stop-ScheduledTask won't kill the restarter
      const innerCmd = "powershell.exe -NoProfile -WindowStyle Hidden -Command \"Start-Sleep 2; Stop-ScheduledTask -TaskName 'CloudRigPanel' -ErrorAction SilentlyContinue; Start-Sleep 1; Start-ScheduledTask -TaskName 'CloudRigPanel'\"";
      const launcherPs = `Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = '${innerCmd.replace(/'/g, "''")}' } | Out-Null`;
      execFileAsync('powershell.exe', ['-NoProfile', '-Command', launcherPs], { timeout: 10000 }).catch(() => {});

      return { ok: true, message: 'Panel GitHub üzerinden güncellendi! 3 saniye içinde yeniden başlıyor...' };
    },
    async restartService(key) {
      let targetName = null;
      if (key === 'streaming') {
        if (!detectedStreamingService) {
          await queryServices();
        }
        targetName = detectedStreamingService || 'SunshineService';
      } else if (key === 'tailscale') {
        targetName = 'Tailscale';
      } else if (key === 'audio') {
        targetName = 'Audiosrv';
      } else {
        throw new Error(`İzin verilmeyen servis: ${key}`);
      }

      await execFileAsync('powershell.exe', [
        '-NoProfile',
        '-Command',
        `Restart-Service -Name '${targetName}' -Force`
      ], { timeout: 15000 });

      return { ok: true, service: targetName, message: `${targetName} yeniden başlatıldı.` };
    },
    async executePowerAction(action) {
      switch (action) {
        case 'sleep':
          await execFileAsync('powershell.exe', [
            '-NoProfile',
            '-ExecutionPolicy',
            'Bypass',
            '-File',
            SLEEP_HELPER_PATH
          ], { timeout: 10000 });
          return { ok: true, action, message: 'Bilgisayar uyku moduna geçiyor.' };
        case 'reboot':
          await execFileAsync('shutdown.exe', ['/r', '/f', '/t', '3', '/c', 'Cloud Rig Panel'], { timeout: 5000 });
          return { ok: true, action, message: 'Bilgisayar 3 saniye içinde yeniden başlatılacak.' };
        case 'shutdown':
          await execFileAsync('shutdown.exe', ['/s', '/f', '/t', '3', '/c', 'Cloud Rig Panel'], { timeout: 5000 });
          return { ok: true, action, message: 'Bilgisayar 3 saniye içinde kapatılacak.' };
        case 'lock': {
          const tsdisconPath = 'C:\\Windows\\System32\\tsdiscon.exe';
          if (fs.existsSync(tsdisconPath)) {
            await execFileAsync(tsdisconPath, ['console'], { timeout: 5000 });
          } else {
            await execFileAsync('rundll32.exe', ['user32.dll,LockWorkStation'], { timeout: 5000 });
          }
          return { ok: true, action, message: 'Windows oturumu kilitlendi.' };
        }
        case 'launch-steam-bigpicture':
          await execFileAsync('powershell.exe', [
            '-NoProfile',
            '-Command',
            "Start-Process 'steam://open/bigpicture'"
          ], { timeout: 5000 });
          return { ok: true, action, message: 'Steam Big Picture açılıyor.' };
        default:
          throw new Error(`İzin verilmeyen güç işlemi: ${action}`);
      }
    },
    async launchApp(appKey, customPath) {
      if (appKey === 'steam-bigpicture') {
        await execFileAsync('powershell.exe', [
          '-NoProfile',
          '-Command',
          "Start-Process 'steam://open/bigpicture'"
        ], { timeout: 5000 });
        return { ok: true, app: appKey, message: 'Steam Big Picture başlatılıyor.' };
      }
      if (appKey === 'vodka') {
        const candidates = [
          customPath,
          path.join(process.env.LOCALAPPDATA || '', 'Programs', 'VODKA', 'vodka-launcher.exe'),
          path.join(process.env.LOCALAPPDATA || '', 'VODKA', 'vodka-launcher.exe'),
          'C:\\VODKA\\vodka-launcher.exe',
          'C:\\Program Files\\VODKA\\vodka-launcher.exe'
        ].filter(Boolean);
        const found = candidates.find((p) => fs.existsSync(p));
        if (!found) {
          throw new Error('vodka-launcher.exe bulunamadı. config.json içine vodkaPath ekleyebilirsiniz.');
        }
        await execFileAsync('powershell.exe', [
          '-NoProfile',
          '-Command',
          `Start-Process -FilePath '${found.replace(/'/g, "''")}'`
        ], { timeout: 5000 });
        return { ok: true, app: appKey, path: found, message: 'VODKA Launcher başlatıldı.' };
      }
      if (String(appKey).startsWith('apollo:')) {
        const targetName = String(appKey).slice(7);
        const jsonPath = findAppsJsonPath();
        if (!jsonPath) throw new Error('Apollo/Sunshine apps.json bulunamadı.');
        const raw = fs.readFileSync(jsonPath, 'utf8').replace(/^\uFEFF/, '');
        const parsed = JSON.parse(raw);
        const match = (parsed?.apps || []).find((a) => a?.name === targetName);
        if (!match || !match.cmd) {
          throw new Error(`Uygulama komutu bulunamadı: ${targetName}`);
        }
        await execFileAsync('powershell.exe', [
          '-NoProfile',
          '-Command',
          `Start-Process -FilePath '${String(match.cmd).replace(/'/g, "''")}'`
        ], { timeout: 5000 });
        return { ok: true, app: appKey, message: `${targetName} başlatıldı.` };
      }
      throw new Error(`İzin verilmeyen uygulama: ${appKey}`);
    },
    async killProcess(pid) {
      const parsedPid = Number(pid);
      if (!Number.isInteger(parsedPid) || parsedPid <= 4) {
        const err = new Error('Geçersiz veya korumalı PID.');
        err.status = 403;
        throw err;
      }

      const { stdout } = await execFileAsync('powershell.exe', [
        '-NoProfile',
        '-Command',
        `(Get-Process -Id ${parsedPid} -ErrorAction SilentlyContinue).ProcessName`
      ], { timeout: 4000 });

      const procName = stdout.trim();
      if (!procName) {
        throw new Error(`PID ${parsedPid} bulunamadı.`);
      }
      if (isProtectedProcess(procName, parsedPid)) {
        const err = new Error(`Korumalı sistem/rig süreci sonlandırılamaz: ${procName}`);
        err.status = 403;
        throw err;
      }

      await execFileAsync('taskkill.exe', ['/PID', String(parsedPid), '/F'], { timeout: 5000 });
      cachedProcesses = cachedProcesses.filter((p) => p.pid !== parsedPid);
      lastProcessesQueryMs = 0;
      return { ok: true, pid: parsedPid, name: procName, message: `${procName} (PID ${parsedPid}) sonlandırıldı.` };
    },
    async captureScreen() {
      const tmpDir = path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'CloudRig');
      fs.mkdirSync(tmpDir, { recursive: true });
      const imgPath = path.join(tmpDir, 'screen.jpg');
      const errPath = path.join(tmpDir, 'screen.err');
      const scriptPath = path.join(tmpDir, 'capture.ps1');
      const capturePs = `
$ErrorActionPreference = 'Stop'
try {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public class DpiFix { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }' -ErrorAction SilentlyContinue
  try { [DpiFix]::SetProcessDPIAware() | Out-Null } catch {}
  $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  if ($bounds.Width -le 0 -or $bounds.Height -le 0) {
    throw 'Aktif ekran bulunamadi (headless modda yayin veya sanal ekran acik olmali).'
  }
  $bmp = New-Object System.Drawing.Bitmap -ArgumentList $bounds.Width, $bounds.Height
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
  $g.Dispose()
  $maxW = 1280
  if ($bmp.Width -gt $maxW) {
    $newH = [int]([math]::Round($bmp.Height * ($maxW / $bmp.Width)))
    $scaled = New-Object System.Drawing.Bitmap -ArgumentList $maxW, $newH
    $sg = [System.Drawing.Graphics]::FromImage($scaled)
    $sg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $sg.DrawImage($bmp, 0, 0, $maxW, $newH)
    $sg.Dispose()
    $bmp.Dispose()
    $bmp = $scaled
  }
  $bmp.Save('${imgPath.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Jpeg)
  $bmp.Dispose()
  Remove-Item '${errPath.replace(/'/g, "''")}' -Force -ErrorAction SilentlyContinue
} catch {
  $_.Exception.Message | Set-Content -Path '${errPath.replace(/'/g, "''")}' -Encoding UTF8
}
`;
      fs.writeFileSync(scriptPath, capturePs, 'utf8');
      try { fs.unlinkSync(errPath); } catch {}
      const beforeMtime = fs.existsSync(imgPath) ? fs.statSync(imgPath).mtimeMs : 0;

      const runnerPs = `
        $ErrorActionPreference = 'Stop'
        $vbsPath = '${path.join(tmpDir, 'capture.vbs').replace(/'/g, "''")}'
        $vbs = 'CreateObject("WScript.Shell").Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -File ""${scriptPath.replace(/'/g, "''")}""", 0, False'
        [System.IO.File]::WriteAllText($vbsPath, $vbs)
        $taskName = 'CloudRigScreenCap'
        $arg = '//B //Nologo "' + $vbsPath + '"'
        $act = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument $arg
        $prin = New-ScheduledTaskPrincipal -GroupId 'BUILTIN\\Users' -RunLevel Highest
        $set = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
        Register-ScheduledTask -TaskName $taskName -Action $act -Principal $prin -Settings $set -Force | Out-Null
        Start-ScheduledTask -TaskName $taskName
      `;
      await execFileAsync('powershell.exe', ['-NoProfile', '-Command', runnerPs], { timeout: 8000 });

      const deadline = Date.now() + 6000;
      while (Date.now() < deadline) {
        if (fs.existsSync(errPath)) {
          const errMsg = fs.readFileSync(errPath, 'utf8').trim();
          if (errMsg) {
            if (errMsg.toLowerCase().includes('handle is invalid')) {
              throw new Error('Şu an aktif ekran bağlı değil (Moonlight yayını veya sanal ekran açıkken görüntü alınabilir).');
            }
            throw new Error(`Ekran hatası: ${errMsg}`);
          }
        }
        if (fs.existsSync(imgPath)) {
          const st = fs.statSync(imgPath);
          if (st.mtimeMs > beforeMtime && st.size > 1000) {
            return { contentType: 'image/jpeg', buffer: fs.readFileSync(imgPath) };
          }
        }
        await new Promise((r) => setTimeout(r, 150));
      }
      let diag = '';
      try {
        const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', '(Get-ScheduledTaskInfo -TaskName CloudRigScreenCap).LastTaskResult'], { timeout: 3000 });
        diag = ` [kod: ${stdout.trim()}]`;
      } catch {}
      throw new Error(`Ekran görüntüsü alınamadı (oturum kilitli veya aktif ekran kapalı olabilir).${diag}`);
    },
    async sendKey(key) {
      const keyDefs = {
        enter: { vk: 0x0D, mod1: 0, mod2: 0 },
        esc: { vk: 0x1B, mod1: 0, mod2: 0 },
        space: { vk: 0x20, mod1: 0, mod2: 0 },
        alt_f4: { vk: 0x73, mod1: 0x12, mod2: 0 },
        alt_tab: { vk: 0x09, mod1: 0x12, mod2: 0 },
        win_d: { vk: 0x44, mod1: 0x5B, mod2: 0 },
        alt_enter: { vk: 0x0D, mod1: 0x12, mod2: 0 },
        win_alt_b: { vk: 0x42, mod1: 0x5B, mod2: 0x12 },
        f5: { vk: 0x74, mod1: 0, mod2: 0 },
        f7: { vk: 0x76, mod1: 0, mod2: 0 },
        f9: { vk: 0x78, mod1: 0, mod2: 0 },
        f10: { vk: 0x79, mod1: 0, mod2: 0 }
      };
      const def = keyDefs[key];
      if (!def) {
        throw new Error(`İzin verilmeyen tuş: ${key}`);
      }
      const keyPs = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Threading;
public class KeyInject {
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint uCode, uint uMapType);
  [DllImport("user32.dll")] static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  const uint KEYEVENTF_KEYUP = 0x0002;
  public static void Tap(byte vk, byte mod1, byte mod2) {
    byte m1Scan = mod1 != 0 ? (byte)MapVirtualKey(mod1, 0) : (byte)0;
    byte m2Scan = mod2 != 0 ? (byte)MapVirtualKey(mod2, 0) : (byte)0;
    byte scan = (byte)MapVirtualKey(vk, 0);
    if (mod1 != 0) { keybd_event(mod1, m1Scan, 0, UIntPtr.Zero); Thread.Sleep(30); }
    if (mod2 != 0) { keybd_event(mod2, m2Scan, 0, UIntPtr.Zero); Thread.Sleep(30); }
    keybd_event(vk, scan, 0, UIntPtr.Zero);
    Thread.Sleep(60);
    keybd_event(vk, scan, KEYEVENTF_KEYUP, UIntPtr.Zero);
    if (mod2 != 0) { Thread.Sleep(30); keybd_event(mod2, m2Scan, KEYEVENTF_KEYUP, UIntPtr.Zero); }
    if (mod1 != 0) { Thread.Sleep(30); keybd_event(mod1, m1Scan, KEYEVENTF_KEYUP, UIntPtr.Zero); }
  }
}
"@
[KeyInject]::Tap(${def.vk}, ${def.mod1}, ${def.mod2})
`;
      await runInteractivePs('CloudRigKeySend', keyPs, 6000);
      return { ok: true, key, message: `${key.toUpperCase()} tuşu gönderildi.` };
    },
    async cleanDisk() {
      const psScript = `
        $ErrorActionPreference = 'SilentlyContinue'
        $before = [double](Get-PSDrive C).Free
        $paths = @(
          'C:\\Windows\\Temp\\*',
          'C:\\Users\\*\\AppData\\Local\\Temp\\*',
          'C:\\Users\\*\\AppData\\Local\\D3DSCache\\*',
          'C:\\Users\\*\\AppData\\Local\\NVIDIA\\DXCache\\*'
        )
        foreach ($p in $paths) {
          Remove-Item -Path $p -Recurse -Force -ErrorAction SilentlyContinue
        }
        Clear-RecycleBin -Force -ErrorAction SilentlyContinue
        $after = [double](Get-PSDrive C).Free
        $freed = [math]::Max(0, [math]::Round(($after - $before) / 1048576))
        [PSCustomObject]@{ freedMb = [int]$freed } | ConvertTo-Json -Compress
      `;
      const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', psScript], { timeout: 25000 });
      let freedMb = 0;
      try {
        const parsed = JSON.parse(stdout.trim() || '{}');
        freedMb = Math.max(0, Number(parsed.freedMb) || 0);
      } catch {
        freedMb = 0;
      }
      lastDiskQueryMs = 0;
      return {
        ok: true,
        freedMb,
        message: freedMb > 0
          ? `Disk temizlendi: ~${freedMb} MB alan açıldı.`
          : 'Temizlenecek geçici dosya bulunamadı.'
      };
    },
    async runNetTest() {
      const psScript = `
        $res = Test-Connection -ComputerName 1.1.1.1 -Count 4 -ErrorAction SilentlyContinue
        $times = @()
        foreach ($r in $res) {
          if ($null -ne $r.ResponseTime) { $times += [int]$r.ResponseTime }
        }
        [PSCustomObject]@{ times = $times } | ConvertTo-Json -Compress
      `;
      const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', psScript], { timeout: 10000 });
      let times = [];
      try {
        const parsed = JSON.parse(stdout.trim() || '{}');
        if (Array.isArray(parsed.times)) times = parsed.times.map(Number).filter(Number.isFinite);
        else if (typeof parsed.times === 'number') times = [parsed.times];
      } catch {
        times = [];
      }
      const sent = 4;
      const received = times.length;
      const lossPct = Math.round(((sent - received) / sent) * 100);
      const avgMs = received ? Math.round(times.reduce((a, b) => a + b, 0) / received) : 0;
      let jitterMs = 0;
      if (received >= 2) {
        let diffSum = 0;
        for (let i = 1; i < received; i += 1) diffSum += Math.abs(times[i] - times[i - 1]);
        jitterMs = Math.round(diffSum / (received - 1));
      }
      const status = lossPct > 0 || avgMs >= 60 ? 'bad' : (avgMs >= 30 || jitterMs >= 10 ? 'warn' : 'good');
      const message = status === 'good'
        ? `Ağ Temiz: ${avgMs} ms · Jitter ${jitterMs} ms · Kayıp %${lossPct}`
        : `Ağ Uyarısı: ${avgMs} ms · Jitter ${jitterMs} ms · Kayıp %${lossPct}`;
      return { ok: true, target: '1.1.1.1', avgMs, jitterMs, lossPct, status, message };
    },
    async setGpuPowerLimit(watts) {
      const w = Math.round(Number(watts));
      if (!Number.isFinite(w) || w < 100 || w > 180) {
        throw new Error('GPU güç limiti 100W ile 180W arasında olmalıdır.');
      }
      await execFileAsync(nvidiaSmiPath, ['-pl', String(w)], { timeout: 5000 });
      return { ok: true, watts: w, message: `RTX güç limiti ${w}W olarak ayarlandı.` };
    },
    async clickScreen(normX, normY, button = 'left') {
      const x = Number(normX);
      const y = Number(normY);
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) {
        throw new Error('Geçersiz ekran koordinatı.');
      }
      if (!['left', 'right', 'double'].includes(button)) {
        throw new Error(`Geçersiz fare tuşu: ${button}`);
      }
      const clickPs = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Threading;
public class MouseInject {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int nIndex);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, UIntPtr dwExtraInfo);
  public static void DoClick(double nx, double ny, string btn) {
    SetProcessDPIAware();
    int w = GetSystemMetrics(0);
    int h = GetSystemMetrics(1);
    if (w <= 0 || h <= 0) return;
    int px = (int)Math.Round(nx * w);
    int py = (int)Math.Round(ny * h);
    SetCursorPos(px, py);
    Thread.Sleep(40);
    if (btn == "right") {
      mouse_event(0x0008, 0, 0, 0, UIntPtr.Zero);
      Thread.Sleep(35);
      mouse_event(0x0010, 0, 0, 0, UIntPtr.Zero);
    } else if (btn == "double") {
      mouse_event(0x0002, 0, 0, 0, UIntPtr.Zero);
      Thread.Sleep(30);
      mouse_event(0x0004, 0, 0, 0, UIntPtr.Zero);
      Thread.Sleep(70);
      mouse_event(0x0002, 0, 0, 0, UIntPtr.Zero);
      Thread.Sleep(30);
      mouse_event(0x0004, 0, 0, 0, UIntPtr.Zero);
    } else {
      mouse_event(0x0002, 0, 0, 0, UIntPtr.Zero);
      Thread.Sleep(35);
      mouse_event(0x0004, 0, 0, 0, UIntPtr.Zero);
    }
  }
}
"@
[MouseInject]::DoClick(${x.toFixed(6)}, ${y.toFixed(6)}, '${button}')
`;
      await runInteractivePs('CloudRigMouseClick', clickPs, 7000);
      return { ok: true, x, y, button, message: `Ekran tıklandı (${button}).` };
    },
    async setClipboard(text) {
      if (typeof text !== 'string' || !text.trim()) {
        throw new Error('Panoya kopyalanacak metin boş olamaz.');
      }
      if (text.length > 20000) {
        throw new Error('Metin çok uzun (en fazla 20.000 karakter).');
      }
      const tmpDir = path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'CloudRig');
      fs.mkdirSync(tmpDir, { recursive: true });
      const clipTxtPath = path.join(tmpDir, 'clip.txt');
      fs.writeFileSync(clipTxtPath, text, 'utf8');
      const clipPs = `$t = Get-Content -Path '${clipTxtPath.replace(/'/g, "''")}' -Raw -Encoding UTF8; Set-Clipboard -Value $t`;
      await runInteractivePs('CloudRigClip', clipPs, 7000);
      return { ok: true, length: text.length, message: 'Metin PC panosuna kopyalandı.' };
    },
    async typeText(text) {
      if (typeof text !== 'string' || !text.trim()) {
        throw new Error('Yazılacak metin boş olamaz.');
      }
      if (text.length > 2000) {
        throw new Error('Metin çok uzun (en fazla 2.000 karakter).');
      }
      const tmpDir = path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'CloudRig');
      fs.mkdirSync(tmpDir, { recursive: true });
      const typeTxtPath = path.join(tmpDir, 'type.txt');
      fs.writeFileSync(typeTxtPath, text, 'utf8');
      const typePs = `
$t = Get-Content -Path '${typeTxtPath.replace(/'/g, "''")}' -Raw -Encoding UTF8
Set-Clipboard -Value $t
Start-Sleep -Milliseconds 60
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Threading;
public class PasteInject {
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint uCode, uint uMapType);
  [DllImport("user32.dll")] static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  const uint KEYEVENTF_KEYUP = 0x0002;
  public static void Paste() {
    byte ctrl = (byte)MapVirtualKey(0x11, 0);
    byte vkey = (byte)MapVirtualKey(0x56, 0);
    keybd_event(0x11, ctrl, 0, UIntPtr.Zero);
    Thread.Sleep(35);
    keybd_event(0x56, vkey, 0, UIntPtr.Zero);
    Thread.Sleep(45);
    keybd_event(0x56, vkey, KEYEVENTF_KEYUP, UIntPtr.Zero);
    Thread.Sleep(35);
    keybd_event(0x11, ctrl, KEYEVENTF_KEYUP, UIntPtr.Zero);
  }
}
"@
[PasteInject]::Paste()
`;
      await runInteractivePs('CloudRigTypeText', typePs, 7000);
      return { ok: true, length: text.length, message: 'Metin PC\'ye yazıldı.' };
    },
    async setVolume({ level, mute } = {}) {
      const hasMute = typeof mute === 'boolean';
      const hasLevel = level !== undefined && level !== null && level !== '';
      if (!hasMute && !hasLevel) {
        throw new Error('Ses seviyesi veya sessize alma bilgisi gerekli.');
      }
      let lvl = null;
      if (hasLevel) {
        lvl = Math.round(Number(level));
        if (!Number.isFinite(lvl) || lvl < 0 || lvl > 100) {
          throw new Error('Ses seviyesi 0 ile 100 arasında olmalıdır.');
        }
      }
      const volScalar = lvl !== null ? (lvl / 100).toFixed(2) : '-1';
      const muteVal = hasMute ? (mute ? '1' : '0') : '-1';
      const volPs = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int NotImpl1(); int NotImpl2(); int NotImpl3(); int NotImpl4();
  int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);
  int NotImpl5();
  int GetMasterVolumeLevelScalar(out float pfLevel);
  int NotImpl6(); int NotImpl7(); int NotImpl8(); int NotImpl9();
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext);
  int GetMute(out bool pbMute);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
  int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
}
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
  int NotImpl1();
  int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppDevice);
}
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumeratorComObject {}
public class AudioCtrl {
  public static void Apply(float scalar, int muteFlag) {
    var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
    IMMDevice dev;
    enumerator.GetDefaultAudioEndpoint(0, 1, out dev);
    var iid = typeof(IAudioEndpointVolume).GUID;
    object epvObj;
    dev.Activate(ref iid, 23, IntPtr.Zero, out epvObj);
    var epv = (IAudioEndpointVolume)epvObj;
    if (scalar >= 0f) epv.SetMasterVolumeLevelScalar(scalar, Guid.Empty);
    if (muteFlag >= 0) epv.SetMute(muteFlag == 1, Guid.Empty);
  }
}
"@
[AudioCtrl]::Apply(${volScalar}f, ${muteVal})
`;
      await runInteractivePs('CloudRigAudioVol', volPs, 7000);
      return {
        ok: true,
        level: lvl,
        mute: hasMute ? mute : undefined,
        message: hasMute
          ? (mute ? 'PC sesi kapatıldı.' : 'PC sesi açıldı.')
          : `Ses seviyesi %${lvl} olarak ayarlandı.`
      };
    },
    async ramBoost() {
      const { stdout } = await execFileAsync('tasklist.exe', ['/FO', 'CSV', '/NH'], {
        timeout: 4000,
        maxBuffer: 2 * 1024 * 1024
      });
      const targets = [];
      for (const rawLine of String(stdout || '').split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || !line.startsWith('"')) continue;
        const cols = line.slice(1, -1).split('","');
        if (cols.length < 5) continue;
        const name = cols[0].trim();
        const pid = Number.parseInt(cols[1].trim(), 10);
        const kbDigits = cols[4].replace(/[^\d]/g, '');
        const ramMb = kbDigits ? Math.round(Number.parseInt(kbDigits, 10) / 1024) : 0;
        const base = name.toLowerCase().replace(/\.exe$/i, '');
        if (!isProtectedProcess(name, pid) && RAM_BOOST_ALLOWLIST.has(base)) {
          targets.push({ pid, name, ramMb });
        }
      }
      let closedCount = 0;
      let freedMb = 0;
      const closedSet = new Set();
      for (const t of targets) {
        try {
          await execFileAsync('taskkill.exe', ['/PID', String(t.pid), '/F'], { timeout: 3000 });
          closedCount += 1;
          freedMb += t.ramMb;
          closedSet.add(t.name);
        } catch {
          // ignore already exited
        }
      }
      lastProcessesQueryMs = 0;
      return {
        ok: true,
        closedCount,
        freedMb,
        closedNames: Array.from(closedSet),
        message: closedCount > 0
          ? `${closedCount} gereksiz süreç kapatıldı, ~${freedMb} MB RAM açıldı.`
          : 'Kapatılacak gereksiz arka plan uygulaması bulunamadı.'
      };
    },
    async emergencyRecover(kind) {
      if (kind === 'explorer') {
        await runInteractivePs(
          'CloudRigRecover',
          'Stop-Process -Name explorer -Force -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 600; Start-Process explorer.exe',
          7000
        );
        return { ok: true, kind, message: 'Windows Explorer yeniden başlatıldı.' };
      }
      if (kind === 'gpu_driver') {
        const gpuResetPs = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Threading;
public class GpuResetInject {
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint uCode, uint uMapType);
  [DllImport("user32.dll")] static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  const uint KEYEVENTF_KEYUP = 0x0002;
  public static void Trigger() {
    byte lwin = (byte)MapVirtualKey(0x5B, 0);
    byte ctrl = (byte)MapVirtualKey(0x11, 0);
    byte shift = (byte)MapVirtualKey(0x10, 0);
    byte bkey = (byte)MapVirtualKey(0x42, 0);
    keybd_event(0x5B, lwin, 0, UIntPtr.Zero);
    keybd_event(0x11, ctrl, 0, UIntPtr.Zero);
    keybd_event(0x10, shift, 0, UIntPtr.Zero);
    Thread.Sleep(40);
    keybd_event(0x42, bkey, 0, UIntPtr.Zero);
    Thread.Sleep(60);
    keybd_event(0x42, bkey, KEYEVENTF_KEYUP, UIntPtr.Zero);
    keybd_event(0x10, shift, KEYEVENTF_KEYUP, UIntPtr.Zero);
    keybd_event(0x11, ctrl, KEYEVENTF_KEYUP, UIntPtr.Zero);
    keybd_event(0x5B, lwin, KEYEVENTF_KEYUP, UIntPtr.Zero);
  }
}
"@
[GpuResetInject]::Trigger()
`;
        await runInteractivePs('CloudRigGpuReset', gpuResetPs, 7000);
        return { ok: true, kind, message: 'GPU sürücüsü sıfırlama (Win+Ctrl+Shift+B) gönderildi.' };
      }
      throw new Error(`Geçersiz kurtarma komutu: ${kind}`);
    },
    async saveUploadedFile(fileName, dataBase64) {
      const base = path.basename(String(fileName || '')).replace(/[^a-zA-Z0-9._\-\sçğıöşüÇĞİÖŞÜ]/g, '_').trim();
      if (!base || base === '.' || base === '..') {
        throw new Error('Geçersiz dosya adı.');
      }
      const buf = Buffer.from(String(dataBase64 || ''), 'base64');
      if (buf.length === 0) {
        throw new Error('Dosya içeriği boş.');
      }
      if (buf.length > 3 * 1024 * 1024) {
        throw new Error('Dosya boyutu 3 MB sınırını aşıyor.');
      }
      let targetDir = 'C:\\Users\\Public\\Downloads';
      try {
        const usersRoot = 'C:\\Users';
        const skip = new Set(['public', 'default', 'default user', 'all users']);
        const dirs = fs.readdirSync(usersRoot, { withFileTypes: true })
          .filter((d) => d.isDirectory() && !skip.has(d.name.toLowerCase()))
          .map((d) => d.name);
        dirs.sort((a, b) => (a.toLowerCase() === 'safak' ? -1 : b.toLowerCase() === 'safak' ? 1 : 0));
        for (const u of dirs) {
          const dl = path.join(usersRoot, u, 'Downloads');
          if (fs.existsSync(dl)) {
            targetDir = dl;
            break;
          }
        }
      } catch {
        // fallback to Public Downloads
      }
      fs.mkdirSync(targetDir, { recursive: true });
      let targetPath = path.join(targetDir, base);
      if (fs.existsSync(targetPath)) {
        const ext = path.extname(base);
        const stem = ext ? base.slice(0, -ext.length) : base;
        targetPath = path.join(targetDir, `${stem}_${Date.now()}${ext}`);
      }
      fs.writeFileSync(targetPath, buf);
      return {
        ok: true,
        fileName: path.basename(targetPath),
        sizeBytes: buf.length,
        savedPath: targetPath,
        message: `${path.basename(targetPath)} (${Math.max(1, Math.round(buf.length / 1024))} KB) Downloads klasörüne kaydedildi.`
      };
    },
    getDesktopIconState() {
      const store = loadIconStore();
      return {
        ok: true,
        autoRestore: store.autoRestore !== false,
        layouts: Object.entries(store.layouts || {}).map(([resolution, v]) => ({
          resolution,
          count: v?.count || 0,
          savedAt: v?.savedAt || 0
        }))
      };
    },
    setDesktopIconAutoRestore(enabled) {
      const store = loadIconStore();
      store.autoRestore = Boolean(enabled);
      saveIconStore(store);
      return this.getDesktopIconState();
    },
    async saveDesktopIcons() {
      fs.mkdirSync(iconPublicDir, { recursive: true });
      const outPath = path.join(iconPublicDir, 'icons-save-out.json');
      const errPath = path.join(iconPublicDir, 'icons-save-err.txt');
      try { fs.unlinkSync(errPath); } catch {}
      const beforeMtime = fs.existsSync(outPath) ? fs.statSync(outPath).mtimeMs : 0;

      const savePs = `
$ErrorActionPreference = 'Stop'
try {
Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public class DesktopIconReader {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int nIndex);
  [DllImport("user32.dll")] static extern IntPtr FindWindow(string lpClassName, string lpWindowName);
  [DllImport("user32.dll")] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr childAfter, string cls, string title);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr hObject);
  [DllImport("kernel32.dll")] static extern IntPtr VirtualAllocEx(IntPtr hProcess, IntPtr lpAddress, uint dwSize, uint flAllocationType, uint flProtect);
  [DllImport("kernel32.dll")] static extern bool VirtualFreeEx(IntPtr hProcess, IntPtr lpAddress, uint dwSize, uint dwFreeType);
  [DllImport("kernel32.dll")] static extern bool ReadProcessMemory(IntPtr hProcess, IntPtr lpBaseAddress, byte[] lpBuffer, uint nSize, out IntPtr lpNumberOfBytesRead);
  [DllImport("kernel32.dll")] static extern bool WriteProcessMemory(IntPtr hProcess, IntPtr lpBaseAddress, byte[] lpBuffer, uint nSize, out IntPtr lpNumberOfBytesWritten);

  [StructLayout(LayoutKind.Sequential)]
  struct LVITEMW {
    public uint mask;
    public int iItem;
    public int iSubItem;
    public uint state;
    public uint stateMask;
    public IntPtr pszText;
    public int cchTextMax;
    public int iImage;
    public IntPtr lParam;
  }

  static IntPtr FindDesktopListView() {
    IntPtr progman = FindWindow("Progman", null);
    IntPtr defView = progman != IntPtr.Zero ? FindWindowEx(progman, IntPtr.Zero, "SHELLDLL_DefView", null) : IntPtr.Zero;
    if (defView == IntPtr.Zero) {
      EnumWindows((hWnd, lParam) => {
        IntPtr dv = FindWindowEx(hWnd, IntPtr.Zero, "SHELLDLL_DefView", null);
        if (dv != IntPtr.Zero) { defView = dv; return false; }
        return true;
      }, IntPtr.Zero);
    }
    return defView != IntPtr.Zero ? FindWindowEx(defView, IntPtr.Zero, "SysListView32", "FolderView") : IntPtr.Zero;
  }

  public static Dictionary<string, object> Capture() {
    SetProcessDPIAware();
    int w = GetSystemMetrics(0);
    int h = GetSystemMetrics(1);
    IntPtr lv = FindDesktopListView();
    if (lv == IntPtr.Zero) throw new Exception("Masaüstü simge listesi bulunamadı.");
    uint pid;
    GetWindowThreadProcessId(lv, out pid);
    IntPtr proc = OpenProcess(0x0038, false, pid);
    if (proc == IntPtr.Zero) throw new Exception("Explorer erişimi reddedildi.");
    IntPtr remoteMem = VirtualAllocEx(proc, IntPtr.Zero, 4096, 0x3000, 0x04);
    try {
      int count = (int)SendMessage(lv, 0x1004, IntPtr.Zero, IntPtr.Zero);
      var items = new Dictionary<string, Dictionary<string, int>>();
      int lvSize = Marshal.SizeOf(typeof(LVITEMW));
      IntPtr textPtr = new IntPtr(remoteMem.ToInt64() + 256);
      byte[] ptBuf = new byte[8];
      byte[] txtBuf = new byte[520];
      for (int i = 0; i < count; i++) {
        SendMessage(lv, 0x1010, (IntPtr)i, remoteMem);
        IntPtr br;
        ReadProcessMemory(proc, remoteMem, ptBuf, 8, out br);
        int ix = BitConverter.ToInt32(ptBuf, 0);
        int iy = BitConverter.ToInt32(ptBuf, 4);

        var lvi = new LVITEMW();
        lvi.mask = 1;
        lvi.iItem = i;
        lvi.iSubItem = 0;
        lvi.pszText = textPtr;
        lvi.cchTextMax = 260;
        byte[] lviBytes = new byte[lvSize];
        IntPtr localPtr = Marshal.AllocHGlobal(lvSize);
        Marshal.StructureToPtr(lvi, localPtr, false);
        Marshal.Copy(localPtr, lviBytes, 0, lvSize);
        Marshal.FreeHGlobal(localPtr);

        IntPtr bw;
        WriteProcessMemory(proc, remoteMem, lviBytes, (uint)lvSize, out bw);
        int len = (int)SendMessage(lv, 0x1073, (IntPtr)i, remoteMem);
        if (len > 0) {
          ReadProcessMemory(proc, textPtr, txtBuf, (uint)Math.Min(518, len * 2), out br);
          string name = Encoding.Unicode.GetString(txtBuf, 0, Math.Min(518, len * 2)).TrimEnd('\\0');
          if (!string.IsNullOrEmpty(name)) {
            items[name] = new Dictionary<string, int> { { "x", ix }, { "y", iy } };
          }
        }
      }
      return new Dictionary<string, object> {
        { "ok", true },
        { "resolution", w + "x" + h },
        { "count", items.Count },
        { "items", items }
      };
    } finally {
      VirtualFreeEx(proc, remoteMem, 0, 0x8000);
      CloseHandle(proc);
    }
  }
}
"@
$res = [DesktopIconReader]::Capture()
$res | ConvertTo-Json -Depth 4 -Compress | Set-Content -Path '${outPath.replace(/'/g, "''")}' -Encoding UTF8
} catch {
  $_.Exception.Message | Set-Content -Path '${errPath.replace(/'/g, "''")}' -Encoding UTF8
}
`;
      await runInteractivePs('CloudRigIconsSave', savePs, 8000);
      const deadline = Date.now() + 6000;
      while (Date.now() < deadline) {
        if (fs.existsSync(errPath)) {
          const msg = fs.readFileSync(errPath, 'utf8').trim();
          if (msg) throw new Error(msg);
        }
        if (fs.existsSync(outPath)) {
          const st = fs.statSync(outPath);
          if (st.mtimeMs > beforeMtime && st.size > 10) {
            const parsed = JSON.parse(fs.readFileSync(outPath, 'utf8').replace(/^\uFEFF/, ''));
            const store = loadIconStore();
            store.layouts[parsed.resolution] = {
              savedAt: Date.now(),
              count: parsed.count || 0,
              items: parsed.items || {}
            };
            saveIconStore(store);
            return {
              ok: true,
              resolution: parsed.resolution,
              count: parsed.count || 0,
              message: `${parsed.resolution} için ${parsed.count || 0} masaüstü simgesi kaydedildi.`
            };
          }
        }
        await new Promise((r) => setTimeout(r, 150));
      }
      throw new Error('Masaüstü simge konumu okunamadı (zaman aşımı).');
    },
    async restoreDesktopIcons({ silentIfMissing = false } = {}) {
      const store = loadIconStore();
      if (!store.layouts || Object.keys(store.layouts).length === 0) {
        if (silentIfMissing) return { ok: true, skipped: true, restoredCount: 0 };
        throw new Error('Henüz kaydedilmiş bir masaüstü simge düzeni yok.');
      }
      fs.mkdirSync(iconPublicDir, { recursive: true });
      const outPath = path.join(iconPublicDir, 'icons-restore-out.json');
      const errPath = path.join(iconPublicDir, 'icons-restore-err.txt');
      try { fs.unlinkSync(errPath); } catch {}
      const beforeMtime = fs.existsSync(outPath) ? fs.statSync(outPath).mtimeMs : 0;

      const restorePs = `
$ErrorActionPreference = 'Stop'
try {
Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public class DesktopIconRestorer {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int nIndex);
  [DllImport("user32.dll")] static extern IntPtr FindWindow(string lpClassName, string lpWindowName);
  [DllImport("user32.dll")] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr childAfter, string cls, string title);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr hObject);
  [DllImport("kernel32.dll")] static extern IntPtr VirtualAllocEx(IntPtr hProcess, IntPtr lpAddress, uint dwSize, uint flAllocationType, uint flProtect);
  [DllImport("kernel32.dll")] static extern bool VirtualFreeEx(IntPtr hProcess, IntPtr lpAddress, uint dwSize, uint dwFreeType);
  [DllImport("kernel32.dll")] static extern bool ReadProcessMemory(IntPtr hProcess, IntPtr lpBaseAddress, byte[] lpBuffer, uint nSize, out IntPtr lpNumberOfBytesRead);
  [DllImport("kernel32.dll")] static extern bool WriteProcessMemory(IntPtr hProcess, IntPtr lpBaseAddress, byte[] lpBuffer, uint nSize, out IntPtr lpNumberOfBytesWritten);

  [StructLayout(LayoutKind.Sequential)]
  struct LVITEMW {
    public uint mask;
    public int iItem;
    public int iSubItem;
    public uint state;
    public uint stateMask;
    public IntPtr pszText;
    public int cchTextMax;
    public int iImage;
    public IntPtr lParam;
  }

  static IntPtr FindDesktopListView() {
    IntPtr progman = FindWindow("Progman", null);
    IntPtr defView = progman != IntPtr.Zero ? FindWindowEx(progman, IntPtr.Zero, "SHELLDLL_DefView", null) : IntPtr.Zero;
    if (defView == IntPtr.Zero) {
      EnumWindows((hWnd, lParam) => {
        IntPtr dv = FindWindowEx(hWnd, IntPtr.Zero, "SHELLDLL_DefView", null);
        if (dv != IntPtr.Zero) { defView = dv; return false; }
        return true;
      }, IntPtr.Zero);
    }
    return defView != IntPtr.Zero ? FindWindowEx(defView, IntPtr.Zero, "SysListView32", "FolderView") : IntPtr.Zero;
  }

  public static string GetResolution() {
    SetProcessDPIAware();
    return GetSystemMetrics(0) + "x" + GetSystemMetrics(1);
  }

  public static int Restore(Dictionary<string, int[]> targetCoords) {
    SetProcessDPIAware();
    IntPtr lv = FindDesktopListView();
    if (lv == IntPtr.Zero) throw new Exception("Masaüstü simge listesi bulunamadı.");
    uint pid;
    GetWindowThreadProcessId(lv, out pid);
    IntPtr proc = OpenProcess(0x0038, false, pid);
    if (proc == IntPtr.Zero) throw new Exception("Explorer erişimi reddedildi.");
    IntPtr remoteMem = VirtualAllocEx(proc, IntPtr.Zero, 4096, 0x3000, 0x04);
    int restored = 0;
    try {
      int count = (int)SendMessage(lv, 0x1004, IntPtr.Zero, IntPtr.Zero);
      int lvSize = Marshal.SizeOf(typeof(LVITEMW));
      IntPtr textPtr = new IntPtr(remoteMem.ToInt64() + 256);
      byte[] txtBuf = new byte[520];
      for (int i = 0; i < count; i++) {
        var lvi = new LVITEMW();
        lvi.mask = 1;
        lvi.iItem = i;
        lvi.iSubItem = 0;
        lvi.pszText = textPtr;
        lvi.cchTextMax = 260;
        byte[] lviBytes = new byte[lvSize];
        IntPtr localPtr = Marshal.AllocHGlobal(lvSize);
        Marshal.StructureToPtr(lvi, localPtr, false);
        Marshal.Copy(localPtr, lviBytes, 0, lvSize);
        Marshal.FreeHGlobal(localPtr);

        IntPtr bw;
        WriteProcessMemory(proc, remoteMem, lviBytes, (uint)lvSize, out bw);
        int len = (int)SendMessage(lv, 0x1073, (IntPtr)i, remoteMem);
        if (len > 0) {
          IntPtr br;
          ReadProcessMemory(proc, textPtr, txtBuf, (uint)Math.Min(518, len * 2), out br);
          string name = Encoding.Unicode.GetString(txtBuf, 0, Math.Min(518, len * 2)).TrimEnd('\\0');
          if (!string.IsNullOrEmpty(name) && targetCoords.ContainsKey(name)) {
            int[] xy = targetCoords[name];
            IntPtr lparam = (IntPtr)((xy[1] << 16) | (xy[0] & 0xFFFF));
            SendMessage(lv, 0x100F, (IntPtr)i, lparam);
            restored++;
          }
        }
      }
      return restored;
    } finally {
      VirtualFreeEx(proc, remoteMem, 0, 0x8000);
      CloseHandle(proc);
    }
  }
}
"@
$resStr = [DesktopIconRestorer]::GetResolution()
$store = Get-Content -Path '${iconStorePath.replace(/'/g, "''")}' -Raw -Encoding UTF8 | ConvertFrom-Json
$layoutProp = $store.layouts.PSObject.Properties[$resStr]
if ($null -eq $layoutProp) {
  [PSCustomObject]@{ ok = $false; missing = $true; resolution = $resStr } | ConvertTo-Json -Compress | Set-Content -Path '${outPath.replace(/'/g, "''")}' -Encoding UTF8
} else {
  $dict = New-Object 'System.Collections.Generic.Dictionary[string,int[]]'
  foreach ($p in $layoutProp.Value.items.PSObject.Properties) {
    $dict[$p.Name] = @([int]$p.Value.x, [int]$p.Value.y)
  }
  $cnt = [DesktopIconRestorer]::Restore($dict)
  [PSCustomObject]@{ ok = $true; resolution = $resStr; restoredCount = $cnt } | ConvertTo-Json -Compress | Set-Content -Path '${outPath.replace(/'/g, "''")}' -Encoding UTF8
}
} catch {
  $_.Exception.Message | Set-Content -Path '${errPath.replace(/'/g, "''")}' -Encoding UTF8
}
`;
      await runInteractivePs('CloudRigIconsRestore', restorePs, 8000);
      const deadline = Date.now() + 6000;
      while (Date.now() < deadline) {
        if (fs.existsSync(errPath)) {
          const msg = fs.readFileSync(errPath, 'utf8').trim();
          if (msg) throw new Error(msg);
        }
        if (fs.existsSync(outPath)) {
          const st = fs.statSync(outPath);
          if (st.mtimeMs > beforeMtime && st.size > 10) {
            const parsed = JSON.parse(fs.readFileSync(outPath, 'utf8').replace(/^\uFEFF/, ''));
            if (parsed.missing) {
              if (silentIfMissing) return { ok: true, skipped: true, resolution: parsed.resolution, restoredCount: 0 };
              throw new Error(`${parsed.resolution} çözünürlüğü için henüz kayıtlı düzen yok.`);
            }
            return {
              ok: true,
              resolution: parsed.resolution,
              restoredCount: parsed.restoredCount || 0,
              message: `${parsed.resolution} simge düzeni geri yüklendi (${parsed.restoredCount || 0} simge).`
            };
          }
        }
        await new Promise((r) => setTimeout(r, 150));
      }
      throw new Error('Masaüstü simge düzeni geri yüklenemedi (zaman aşımı).');
    },
    close() {
      fpsMonitor.stop();
    }
  };
}

export function createPlatformAdapter({ mock } = {}) {
  const useMock = typeof mock === 'boolean' ? mock : process.platform !== 'win32';
  return useMock ? createMockAdapter() : createWindowsAdapter();
}
