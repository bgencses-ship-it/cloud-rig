import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SLEEP_HELPER_PATH = path.resolve(__dirname, '../../scripts/windows/helpers/sleep-now.ps1');

export const PROTECTED_PROCESS_NAMES = new Set([
  'system',
  'idle',
  'registry',
  'smss',
  'csrss',
  'wininit',
  'services',
  'lsass',
  'svchost',
  'dwm',
  'winlogon',
  'explorer',
  'node',
  'apollo',
  'apolloservice',
  'sunshine',
  'sunshineservice',
  'tailscaled',
  'tailscale-ipn',
  'sshd'
]);

export function isProtectedProcess(name, pid) {
  if (!Number.isInteger(pid) || pid <= 4) return true;
  if (!name) return true;
  const normalized = String(name).toLowerCase().replace(/\.exe$/i, '');
  return PROTECTED_PROCESS_NAMES.has(normalized);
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
          powerLimitW: 320,
          fanPct,
          pstate: streamActive ? 'P0' : 'P8'
        },
        network: {
          lanIp: '192.168.1.150',
          tailscaleIp: '100.84.12.42',
          tailscaleOnline: services.tailscale.running,
          mac: 'AA:BB:CC:DD:EE:FF'
        },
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
    }
  };
}

function createWindowsAdapter() {
  let prevCpu = getCpuTimes();
  let detectedStreamingService = null;
  const nvidiaSmiPath = findNvidiaSmiPath();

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

  async function queryServices() {
    const psScript = `
      $names = @('ApolloService','Apollo','SunshineService','sunshine','Tailscale','sshd','Audiosrv')
      $res = foreach ($n in $names) {
        $s = Get-Service -Name $n -ErrorAction SilentlyContinue
        if ($s) { [PSCustomObject]@{ Name=$s.Name; Status=$s.Status.ToString() } }
      }
      $res | ConvertTo-Json -Compress
    `;
    try {
      const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', psScript], { timeout: 4000 });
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

      return {
        streaming: streamInfo,
        tailscale: { installed: Boolean(ts), running: ts?.Status === 'Running' },
        openssh: { installed: Boolean(ssh), running: ssh?.Status === 'Running' },
        audio: { installed: Boolean(aud), running: aud?.Status === 'Running' }
      };
    } catch {
      return {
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

  async function queryTopProcesses() {
    const psScript = `
      Get-Process | Where-Object { $_.Id -gt 4 -and $_.WorkingSet64 -gt 10MB } |
      Sort-Object WorkingSet64 -Descending | Select-Object -First 12 Id, ProcessName, @{Name='RamMb';Expression={[math]::Round($_.WorkingSet64 / 1MB)}} |
      ConvertTo-Json -Compress
    `;
    try {
      const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', psScript], { timeout: 4000 });
      const raw = stdout.trim();
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      return list.map((p) => {
        const name = `${p.ProcessName}.exe`;
        return {
          pid: p.Id,
          name,
          ramMb: p.RamMb || 0,
          protected: isProtectedProcess(name, p.Id)
        };
      });
    } catch {
      return [];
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

  async function getActivePowerPlan() {
    try {
      const { stdout } = await execFileAsync('powercfg.exe', ['/getactivescheme'], { timeout: 3000 });
      const lower = stdout.toLowerCase();
      if (lower.includes('8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c')) return 'performance';
      if (lower.includes('a1841308-3541-4fab-bc81-f71556f20b0a')) return 'powersaver';
      return 'balanced';
    } catch {
      return 'balanced';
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
      const [gpu, tsStatus, services, processes, powerPlan] = await Promise.all([
        queryNvidiaGpu(),
        queryTailscaleStatus(net.tailscaleIp),
        queryServices(),
        queryTopProcesses(),
        getActivePowerPlan()
      ]);
      const stream = await detectActiveStream(gpu);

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
          mac: net.mac
        },
        services,
        stream,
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

      // Restart CloudRigPanel scheduled task in background after returning HTTP response
      const restartCmd = "Start-Sleep -Seconds 1; Stop-ScheduledTask -TaskName 'CloudRigPanel' -ErrorAction SilentlyContinue; Start-Sleep -Seconds 1; Start-ScheduledTask -TaskName 'CloudRigPanel'";
      import('node:child_process').then(({ spawn }) => {
        const child = spawn('powershell.exe', ['-NoProfile', '-Command', restartCmd], {
          detached: true,
          stdio: 'ignore'
        });
        child.unref();
      }).catch(() => {});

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
      return { ok: true, pid: parsedPid, name: procName, message: `${procName} (PID ${parsedPid}) sonlandırıldı.` };
    }
  };
}

export function createPlatformAdapter({ mock } = {}) {
  const useMock = typeof mock === 'boolean' ? mock : process.platform !== 'win32';
  return useMock ? createMockAdapter() : createWindowsAdapter();
}
