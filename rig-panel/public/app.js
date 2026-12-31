const $ = (id) => document.getElementById(id);

let pinBuffer = '';
let eventSource = null;
let cloudPollTimer = null;
let wakePollTimer = null;
let cloudMissCount = 0;
let isCloudMode = false;
let hasCloudPlug = false;
let cloudSwitchCode = 'switch_2';
let currentState = null;
let pendingConfirmFn = null;
let toastTimer = null;
let screenClickMode = 'left';

const TOKEN_STORAGE_KEY = 'cloud_rig_token';
const PASSKEY_CERT_KEY = 'cloud_rig_passkey_cert';
const PASSKEY_CID_KEY = 'cloud_rig_passkey_cid';

function biometricLabel() {
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad/i.test(ua)) return 'Face ID';
  if (/Macintosh|Mac OS/i.test(ua)) return 'Touch ID';
  return 'Biyometrik';
}

function supportsPasskey() {
  return Boolean(window.PublicKeyCredential && navigator.credentials && window.isSecureContext);
}

function hasStoredPasskey() {
  try {
    return Boolean(localStorage.getItem(PASSKEY_CERT_KEY) && localStorage.getItem(PASSKEY_CID_KEY));
  } catch {
    return false;
  }
}

function bufToB64url(buf) {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlToUint8(str) {
  const norm = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = norm.length % 4 === 0 ? '' : '='.repeat(4 - (norm.length % 4));
  const bin = atob(norm + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function syncPasskeyButtons() {
  const label = biometricLabel();
  const canUse = supportsPasskey() && isCloudMode;
  const enrolled = hasStoredPasskey();

  const loginBtn = $('passkeyLoginBtn');
  if (loginBtn) {
    loginBtn.textContent = `${label} ile Giriş`;
    loginBtn.classList.toggle('hidden', !(canUse && enrolled));
  }

  const dashBtn = $('setupPasskeyBtn');
  if (dashBtn) {
    dashBtn.textContent = enrolled ? `${label} ✓` : `${label} Ekle`;
    dashBtn.classList.toggle('hidden', !canUse);
  }

  const offBtn = $('offlineSetupPasskeyBtn');
  if (offBtn) {
    offBtn.textContent = enrolled ? `${label} Güncelle ✓` : `${label} Ekle`;
    offBtn.classList.toggle('hidden', !canUse);
  }
}

function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function setStoredToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

function authHeaders(extra = {}) {
  const tok = getStoredToken();
  return tok ? { Authorization: `Bearer ${tok}`, ...extra } : { ...extra };
}

function showToast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3000);
}

async function apiPost(url, body = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    setStoredToken('');
    showLoginOverlay('Oturum süresi doldu, tekrar giriş yapın.');
    throw new Error('Unauthorized');
  }
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

function stopLiveTimers() {
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
  if (cloudPollTimer) {
    clearInterval(cloudPollTimer);
    cloudPollTimer = null;
  }
  if (wakePollTimer) {
    clearInterval(wakePollTimer);
    wakePollTimer = null;
  }
}

function showLoginOverlay(msg = '', { autoPasskey = false } = {}) {
  stopLiveTimers();
  $('loginOverlay').classList.remove('hidden');
  $('offlineOverlay').classList.add('hidden');
  $('dashboard').classList.add('hidden');
  $('openUpdateBtn').classList.add('hidden');
  $('logoutBtn').classList.add('hidden');
  $('loginError').textContent = msg;
  pinBuffer = '';
  renderPinDisplay();
  syncPasskeyButtons();
  if (autoPasskey && isCloudMode && supportsPasskey() && hasStoredPasskey()) {
    setTimeout(() => loginWithPasskey({ silent: true }), 180);
  }
}

function showOfflineOverlay(customStatus = '') {
  if (eventSource) { eventSource.close(); eventSource = null; }
  if (cloudPollTimer) { clearInterval(cloudPollTimer); cloudPollTimer = null; }
  $('loginOverlay').classList.add('hidden');
  $('dashboard').classList.add('hidden');
  $('openUpdateBtn').classList.add('hidden');
  $('logoutBtn').classList.add('hidden');
  $('offlineOverlay').classList.remove('hidden');
  $('connDot').classList.add('offline');
  $('streamBadge').textContent = 'Çevrimdışı';
  $('streamBadge').className = 'pill-badge warn';

  const sockNum = cloudSwitchCode.startsWith('switch_') ? cloudSwitchCode.split('_')[1] : '';
  $('offlineCloudWakeBtn').textContent = sockNum ? `PC'yi Aç (Priz ${sockNum})` : "PC'yi Aç (Akıllı Priz)";
  $('offlineStatusText').textContent = customStatus || 'PC uyku modunda veya kapalı görünüyor.';
  $('offlineCloudControls').classList.toggle('hidden', !(isCloudMode && hasCloudPlug));
  $('offlineLogoutBtn').classList.toggle('hidden', !isCloudMode);
  $('offlineLocalMacRow').classList.toggle('hidden', isCloudMode && hasCloudPlug);

  // Passive background check every 5s in cloud mode so offline screen auto-recovers immediately
  if (isCloudMode && !wakePollTimer) {
    wakePollTimer = setInterval(async () => {
      if (document.hidden || $('offlineOverlay').classList.contains('hidden')) return;
      try {
        const res = await fetch('/api/auth/me', { headers: authHeaders() });
        const data = await res.json();
        if (data.authenticated && data.online) {
          clearInterval(wakePollTimer);
          wakePollTimer = null;
          showDashboard();
          await loadInitialState();
          startLiveUpdates();
        }
      } catch {
        // stay on offline overlay
      }
    }, 5000);
  }

  $('offlineMacText').textContent = localStorage.getItem('rig_mac') || 'F0:2F:74:34:F6:57';
  const cachedWebhook = localStorage.getItem('rig_plug_webhook');
  $('offlinePlugWakeBtn').classList.toggle('hidden', isCloudMode || !cachedWebhook);
  syncPasskeyButtons();
}

function showDashboard() {
  if (wakePollTimer) { clearInterval(wakePollTimer); wakePollTimer = null; }
  $('loginOverlay').classList.add('hidden');
  $('offlineOverlay').classList.add('hidden');
  $('dashboard').classList.remove('hidden');
  $('openUpdateBtn').classList.remove('hidden');
  $('logoutBtn').classList.remove('hidden');
  syncPasskeyButtons();
}

function startLiveUpdates() {
  if (isCloudMode) {
    if (cloudPollTimer) clearInterval(cloudPollTimer);
    cloudMissCount = 0;
    cloudPollTimer = setInterval(async () => {
      if (document.hidden) return;
      await loadInitialState();
    }, 2500);
  } else {
    connectSse();
  }
}

function startWakeReconnectPolling() {
  if (wakePollTimer) clearInterval(wakePollTimer);
  let countdown = 14;
  let attempts = 0;
  $('offlineStatusText').textContent = `Priz açıldı, Safak-PC başlatılıyor (${countdown} sn)...`;
  const tick = async () => {
    if (countdown > 0) {
      countdown -= 1;
      if (countdown > 0) {
        $('offlineStatusText').textContent = `Priz açıldı, Safak-PC başlatılıyor (${countdown} sn)...`;
        return;
      }
      $('offlineStatusText').textContent = 'Safak-PC bağlantısı bekleniyor...';
    }
    attempts += 1;
    if (attempts % 3 !== 1) return; // check every 3 seconds
    try {
      const res = await fetch('/api/auth/me', { headers: authHeaders() });
      const data = await res.json();
      if (data.authenticated && data.online) {
        clearInterval(wakePollTimer);
        wakePollTimer = null;
        showDashboard();
        await loadInitialState();
        startLiveUpdates();
        showToast('Safak-PC çevrimiçi oldu!');
      } else if (attempts >= 180) {
        clearInterval(wakePollTimer);
        wakePollTimer = null;
        $('offlineStatusText').textContent = 'PC henüz yanıt vermedi. Tekrar Kontrol Et veya 10sn Sıfırla deneyin.';
      }
    } catch {
      // keep polling
    }
  };
  wakePollTimer = setInterval(tick, 1000);
}

function renderPinDisplay() {
  $('pinDisplay').textContent = '•'.repeat(pinBuffer.length);
}

async function submitLogin() {
  if (!pinBuffer) return;
  $('loginError').textContent = '';
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: pinBuffer })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      $('loginError').textContent = data.error || 'Giriş başarısız.';
      pinBuffer = '';
      renderPinDisplay();
      return;
    }
    if (data.token) {
      setStoredToken(data.token);
    }
    pinBuffer = '';
    renderPinDisplay();
    if (data.cloud) {
      isCloudMode = true;
      hasCloudPlug = Boolean(data.hasCloudPlug);
      if (data.switchCode) cloudSwitchCode = data.switchCode;
      if (!data.online) {
        showOfflineOverlay(data.upstreamConfigured === false ? 'PC kapalı (uzaktan köprü bekleniyor).' : '');
        return;
      }
    }
    showDashboard();
    await loadInitialState();
    startLiveUpdates();
  } catch {
    $('loginError').textContent = 'Sunucuya ulaşılamadı.';
  }
}

async function loadInitialState() {
  try {
    const res = await fetch('/api/state', { headers: authHeaders() });
    if (res.status === 401) {
      setStoredToken('');
      showLoginOverlay();
      return;
    }
    const state = await res.json().catch(() => ({}));
    if (res.status === 503 || state.offline) {
      cloudMissCount += 1;
      if (cloudMissCount >= 2 || $('dashboard').classList.contains('hidden')) {
        showOfflineOverlay(state.upstreamConfigured === false ? 'PC kapalı veya uzaktan köprü bekleniyor.' : '');
      }
      return;
    }
    if (!res.ok) return;
    cloudMissCount = 0;
    $('connDot').classList.remove('offline');
    renderState(state);
  } catch {
    if (isCloudMode) {
      cloudMissCount += 1;
      if (cloudMissCount >= 2) showOfflineOverlay();
    }
  }
}

function connectSse() {
  if (eventSource) eventSource.close();
  eventSource = new EventSource('/api/stream');
  $('connDot').classList.remove('offline');

  eventSource.addEventListener('telemetry', (event) => {
    try {
      const state = JSON.parse(event.data);
      renderState(state);
      $('connDot').classList.remove('offline');
    } catch {
      // ignore malformed event
    }
  });

  eventSource.onerror = () => {
    $('connDot').classList.add('offline');
    $('hostSub').textContent = 'Yeniden bağlanıyor...';
  };
}

function formatUptime(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return `${h}s ${m}dk`;
}

function formatRam(mb) {
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`;
}

function cleanAppName(name) {
  return String(name || '').replace(/\.exe$/i, '');
}

function renderSparkline(history) {
  const svg = $('sparklineSvg');
  if (!history || history.length < 2) {
    svg.innerHTML = '';
    return;
  }
  const w = 300;
  const h = 62;
  const pad = 4;

  const toPts = (vals, maxVal) => vals.map((v, i) => {
    const x = (i / (vals.length - 1)) * w;
    const clamped = Math.max(0, Math.min(maxVal, v));
    const y = h - pad - ((clamped / maxVal) * (h - pad * 2));
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');

  const tempPts = toPts(history.map((p) => p.tempC), 100);
  const loadPts = toPts(history.map((p) => p.gpuLoadPct), 100);
  const areaPts = `0,${h} ${tempPts} ${w},${h}`;

  svg.innerHTML = `
    <defs>
      <linearGradient id="tempFill" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.25" />
        <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.0" />
      </linearGradient>
    </defs>
    <polygon fill="url(#tempFill)" points="${areaPts}" />
    <polyline fill="none" stroke="#38bdf8" stroke-width="2" points="${tempPts}" />
    <polyline fill="none" stroke="#10b981" stroke-width="2" points="${loadPts}" />
  `;
}

function createAppRow(proc) {
  const row = document.createElement('div');
  row.className = 'app-row';

  const info = document.createElement('div');
  info.className = 'app-info';

  const name = document.createElement('span');
  name.className = 'app-name';
  name.textContent = cleanAppName(proc.name);

  const ram = document.createElement('span');
  ram.className = 'app-ram tabular';
  ram.textContent = formatRam(proc.ramMb);

  info.appendChild(name);
  info.appendChild(ram);

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn-x';
  btn.title = `${cleanAppName(proc.name)} Kapat`;
  btn.setAttribute('aria-label', `${cleanAppName(proc.name)} Kapat`);
  btn.textContent = '✕';
  btn.addEventListener('click', () => {
    openConfirm(`${cleanAppName(proc.name)} uygulamasını kapatmak istediğinize emin misiniz?`, async () => {
      const res = await apiPost(`/api/processes/${proc.pid}/kill`);
      showToast(res.message);
    });
  });

  row.appendChild(info);
  row.appendChild(btn);
  return row;
}

function renderAppsModal(procs) {
  const container = $('appsModalList');
  const query = ($('appsSearchInput').value || '').trim().toLowerCase();
  container.innerHTML = '';
  const filtered = procs.filter((p) => !query || cleanAppName(p.name).toLowerCase().includes(query));
  if (filtered.length === 0) {
    container.innerHTML = '<div class="muted" style="text-align:center;padding:16px;">Eşleşen uygulama yok.</div>';
    return;
  }
  for (const p of filtered) container.appendChild(createAppRow(p));
}

function renderLogsModal(logs) {
  const list = $('logsModalList');
  list.innerHTML = '';
  for (const entry of [...(logs || [])].reverse()) {
    const div = document.createElement('div');
    div.className = `log-entry ${entry.level || 'info'}`;
    const time = new Date(entry.ts).toLocaleTimeString('tr-TR');
    div.textContent = `[${time}] ${entry.message}`;
    list.appendChild(div);
  }
}

function renderState(state) {
  currentState = state;
  const { snapshot, history, watchdog, logs } = state;
  if (!snapshot) return;

  const gpu = snapshot.gpu || {};
  const cpu = snapshot.cpu || {};
  const svcs = snapshot.services || {};
  const detectedServer = svcs.streaming?.serverName && svcs.streaming.serverName !== 'None'
    ? svcs.streaming.serverName
    : 'Apollo';

  $('hostTitle').textContent = snapshot.hostName || 'Safak-PC';
  $('hostSub').textContent = `${gpu.name ? gpu.name.replace('NVIDIA GeForce ', '') : 'GPU'} • ${formatUptime(snapshot.uptimeSec || 0)}`;
  $('mockBadge').classList.toggle('hidden', !snapshot.mock);
  $('mockToggleBtn').classList.toggle('hidden', !snapshot.mock);

  if (snapshot.stream?.activeSession) {
    $('streamBadge').textContent = 'Aktif Akış';
    $('streamBadge').className = 'pill-badge stream';
  } else {
    $('streamBadge').textContent = 'Canlı';
    $('streamBadge').className = 'pill-badge live';
  }

  // Hero KPIs
  const tempVal = gpu.tempC ?? 0;
  $('gpuTemp').textContent = `${gpu.tempC ?? '--'} °C`;
  $('gpuTemp').className = `kpi-val tabular ${tempVal >= 80 ? 'temp-hot' : tempVal >= 65 ? 'temp-warm' : 'temp-ok'}`;
  $('gpuTempSub').textContent = `Fan %${gpu.fanPct ?? 0} • ${gpu.pstate || '--'}`;

  $('gpuLoad').textContent = `${gpu.loadPct ?? 0}%`;
  $('nvencSub').textContent = `NVENC ${gpu.encoderPct ?? 0}%`;
  $('gpuLoadBar').style.width = `${Math.min(100, gpu.loadPct ?? 0)}%`;

  const vramUsed = ((gpu.vramUsedMb || 0) / 1024).toFixed(1);
  const vramTotal = ((gpu.vramTotalMb || 0) / 1024).toFixed(1);
  const vramPct = gpu.vramTotalMb ? Math.round((gpu.vramUsedMb / gpu.vramTotalMb) * 100) : 0;
  $('vramText').textContent = `${vramUsed} GB`;
  $('vramSub').textContent = `/ ${vramTotal} GB`;
  $('vramBar').style.width = `${Math.min(100, vramPct)}%`;

  $('powerText').textContent = `${gpu.powerW ?? 0} W`;
  const ramUsed = ((cpu.ramUsedMb || 0) / 1024).toFixed(1);
  $('sysSub').textContent = `CPU ${cpu.loadPct ?? 0}% • RAM ${ramUsed} GB`;
  $('gpuName').textContent = gpu.name || 'NVIDIA GPU';

  // Live game FPS, download speed, stream health & free disk space
  const fpsData = snapshot.fps || {};
  const fpsEl = $('fpsStatText');
  if (fpsData.active && fpsData.fps) {
    fpsEl.classList.remove('hidden');
    fpsEl.textContent = `FPS: ${fpsData.fps} (${fpsData.frameTimeMs}ms • %1: ${fpsData.low1PctFps})`;
    fpsEl.className = fpsData.fps >= 55 ? 'stat-pill ok' : fpsData.fps >= 35 ? 'stat-pill warn' : 'stat-pill hot';
  } else if (fpsData.installing) {
    fpsEl.classList.remove('hidden');
    fpsEl.textContent = 'FPS: Hazırlanıyor...';
    fpsEl.className = 'stat-pill';
  } else {
    fpsEl.classList.add('hidden');
  }

  const downMBs = Number(snapshot.network?.downMBs ?? 0);
  const upMBs = Number(snapshot.network?.upMBs ?? 0);
  $('netSpeedText').textContent = `Ağ: ↓ ${downMBs.toFixed(1)} MB/s • ↑ ${upMBs.toFixed(1)} MB/s`;
  $('netSpeedText').classList.toggle('active', downMBs >= 1.5);

  const healthEl = $('streamHealthText');
  const isGamingNow = Boolean(snapshot.stream?.activeSession || (gpu.loadPct ?? 0) >= 35);
  if (isGamingNow) {
    if (tempVal >= 83) {
      healthEl.textContent = `Sıcaklık Yüksek (${tempVal}°C)`;
      healthEl.className = 'stat-pill hot';
    } else if ((gpu.encoderPct ?? 0) >= 88) {
      healthEl.textContent = `NVENC Yoğun (%${gpu.encoderPct})`;
      healthEl.className = 'stat-pill warn';
    } else if ((gpu.loadPct ?? 0) >= 97) {
      healthEl.textContent = `GPU Tam Yük (%${gpu.loadPct})`;
      healthEl.className = 'stat-pill warn';
    } else if ((cpu.loadPct ?? 0) >= 92) {
      healthEl.textContent = `CPU Darboğaz (%${cpu.loadPct})`;
      healthEl.className = 'stat-pill warn';
    } else {
      healthEl.textContent = 'Yayın Sağlıklı';
      healthEl.className = 'stat-pill ok';
    }
  } else {
    healthEl.textContent = 'Sistem Hazır';
    healthEl.className = 'stat-pill';
  }

  const disks = snapshot.disks || [];
  $('disksText').textContent = disks.length
    ? `Disk: ${disks.map((d) => `${d.drive} ${d.freeGb} GB boş`).join(' • ')}`
    : 'Disk: --';

  renderSparkline(history);

  // Automation / Watchdog
  $('healStreamLabel').textContent = detectedServer;
  if (watchdog) {
    $('toggleWatchdogSwitch').classList.toggle('on', Boolean(watchdog.enabled));
    $('toggleAutoHealSwitch').classList.toggle('on', Boolean(watchdog.autoHealStreaming));
    $('toggleAutoHealTsSwitch').classList.toggle('on', Boolean(watchdog.autoHealTailscale));

    $('idleMinutesBar').querySelectorAll('button').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.mins) === Number(watchdog.idleMinutes));
    });

    if (watchdog.downloadShutdown?.enabled) {
      $('watchdogBadge').textContent = 'İndirme Takibi';
      $('watchdogBadge').className = 'pill-badge stream';
    } else if (watchdog.enabled && watchdog.remainingSec !== null) {
      const m = Math.floor(watchdog.remainingSec / 60);
      $('watchdogBadge').textContent = `Uykuya ${m} dk`;
      $('watchdogBadge').className = 'pill-badge warn tabular';
    } else {
      $('watchdogBadge').textContent = 'Oto-Uyku Kapalı';
      $('watchdogBadge').className = 'pill-badge';
    }

    const dl = watchdog.downloadShutdown;
    if (dl) {
      $('toggleDlShutdownSwitch').classList.toggle('on', Boolean(dl.enabled));
      if (dl.enabled) {
        if (downMBs >= 1.5) {
          $('dlShutdownSub').textContent = `İndirme izleniyor • ↓ ${downMBs.toFixed(1)} MB/s`;
        } else if (dl.remainingSec !== null) {
          const rm = Math.floor(dl.remainingSec / 60);
          const rs = dl.remainingSec % 60;
          $('dlShutdownSub').textContent = `Trafik durdu • ${rm}dk ${rs}sn sonra kapanacak`;
        } else {
          $('dlShutdownSub').textContent = 'Aktif (indirme bekleniyor)';
        }
      } else {
        $('dlShutdownSub').textContent = 'Kapalı';
      }
    }
  }

  // Task Manager (Top 5 clean rows — zero scroll)
  const userProcs = (snapshot.processes || []).filter((p) => !p.protected);
  $('openAllAppsBtn').textContent = `Tümünü Gör (${userProcs.length})`;
  const appsList = $('appsList');
  appsList.innerHTML = '';
  for (const p of userProcs.slice(0, 5)) {
    appsList.appendChild(createAppRow(p));
  }
  if (!$('appsModal').classList.contains('hidden')) {
    renderAppsModal(userProcs);
  }

  // Services (2x2 clean tiles with ↻ button)
  const svcDefs = [
    { key: 'streaming', label: detectedServer, data: svcs.streaming, restartable: true },
    { key: 'tailscale', label: 'Tailscale', data: svcs.tailscale, restartable: true },
    { key: 'audio', label: 'Ses', data: svcs.audio, restartable: true },
    { key: 'openssh', label: 'OpenSSH', data: svcs.openssh, restartable: false }
  ];
  const svcGrid = $('servicesGrid');
  svcGrid.innerHTML = '';
  for (const s of svcDefs) {
    const running = Boolean(s.data?.running);
    const installed = Boolean(s.data?.installed);
    const tile = document.createElement('div');
    tile.className = 'svc-tile';
    tile.innerHTML = `<span class="svc-name"><span class="dot ${running ? '' : 'down'}"></span>${s.label}</span>`;
    if (s.restartable && installed) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-icon';
      btn.title = `${s.label} Yeniden Başlat`;
      btn.textContent = '↻';
      btn.addEventListener('click', async () => {
        try {
          const res = await apiPost(`/api/services/${s.key}/restart`);
          showToast(res.message);
        } catch (err) {
          showToast(err.message);
        }
      });
      tile.appendChild(btn);
    }
    svcGrid.appendChild(tile);
  }

  // Network pills
  $('lanIpText').textContent = snapshot.network?.lanIp || '--';
  $('tsIpText').textContent = snapshot.network?.tailscaleIp || 'Bağlı değil';
  $('macText').textContent = snapshot.network?.mac || '--';
  if (snapshot.network?.mac) localStorage.setItem('rig_mac', snapshot.network.mac);

  // Smart Plug state
  const sp = state.smartPlug;
  if (sp) {
    if (sp.enabled && sp.mode === 'webhook' && sp.webhookUrl) {
      localStorage.setItem('rig_plug_webhook', sp.webhookUrl);
    } else {
      localStorage.removeItem('rig_plug_webhook');
    }
    const sockLabel = sp.tuyaSwitchCode && sp.tuyaSwitchCode.startsWith('switch_')
      ? `Priz ${sp.tuyaSwitchCode.split('_')[1]}`
      : 'Tuya';
    $('smartPlugBadge').textContent = sp.enabled ? (sp.mode === 'tuya_cloud' ? `Tuya · ${sockLabel}` : 'Webhook') : 'Kapalı';
    $('smartPlugBadge').className = sp.enabled ? 'pill-badge live' : 'pill-badge';
    $('toggleSmartPlugSwitch').classList.toggle('on', Boolean(sp.enabled));

    if (document.activeElement !== $('smartPlugModeSelect')) $('smartPlugModeSelect').value = sp.mode || 'webhook';
    if (document.activeElement !== $('smartPlugWebhookInput')) $('smartPlugWebhookInput').value = sp.webhookUrl || '';
    if (document.activeElement !== $('tuyaRegionSelect')) $('tuyaRegionSelect').value = sp.tuyaRegion || 'eu';
    if (document.activeElement !== $('tuyaAccessIdInput')) $('tuyaAccessIdInput').value = sp.tuyaAccessId || '';
    if (document.activeElement !== $('tuyaDeviceIdInput')) $('tuyaDeviceIdInput').value = sp.tuyaDeviceId || '';
    if (document.activeElement !== $('tuyaSwitchCodeSelect')) $('tuyaSwitchCodeSelect').value = sp.tuyaSwitchCode || 'switch_1';
    $('webhookFields').classList.toggle('hidden', sp.mode === 'tuya_cloud');
    $('tuyaFields').classList.toggle('hidden', sp.mode !== 'tuya_cloud');
  }

  // Notifications state
  const notif = state.notifications;
  if (notif) {
    $('openNotifBtn').textContent = notif.enabled ? 'Bildirim • Açık' : 'Bildirim';
    $('toggleNotifSwitch').classList.toggle('on', Boolean(notif.enabled));
    if (document.activeElement !== $('notifModeSelect')) $('notifModeSelect').value = notif.mode || 'ntfy';
    if (document.activeElement !== $('ntfyTopicInput')) $('ntfyTopicInput').value = notif.ntfyTopic || '';
    if (document.activeElement !== $('tgChatIdInput')) $('tgChatIdInput').value = notif.telegramChatId || '';
    if (document.activeElement !== $('gpuTempThresholdInput')) $('gpuTempThresholdInput').value = String(notif.gpuTempThreshold || 84);
    $('ntfyFields').classList.toggle('hidden', notif.mode === 'telegram');
    $('telegramFields').classList.toggle('hidden', notif.mode !== 'telegram');
  }

  // GitHub Repo & Latest Log
  if (state.githubRepo && document.activeElement !== $('githubRepoInput')) {
    $('githubRepoInput').value = state.githubRepo;
  }
  const latest = (logs || [])[logs.length - 1];
  if (latest) {
    const t = new Date(latest.ts).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
    $('latestLogText').textContent = `[${t}] ${latest.message}`;
  }
  if (!$('logsModal').classList.contains('hidden')) {
    renderLogsModal(logs);
  }
  if (!$('statsModal').classList.contains('hidden') && state.stats) {
    renderStatsModal(state.stats);
  }
}

function renderStatsModal(stats) {
  if (!stats) return;
  const today = stats.today || {};
  const week = stats.weekTotals || {};
  $('statTodayGame').textContent = formatUptime(today.gamingSec || 0);
  $('statTodayPeak').textContent = `Peak ${today.peakTempC || 0}°C • ${today.peakPowerW || 0}W`;
  $('statTodayEnergy').textContent = `${Number(today.kwh || 0).toFixed(2)} kWh`;
  $('statTodayTl').textContent = `~${Number(today.estimatedTl || 0).toFixed(1)} TL`;
  $('statWeekGame').textContent = formatUptime(week.gamingSec || 0);
  $('statWeekActive').textContent = `Açık: ${formatUptime(week.activeSec || 0)}`;
  $('statWeekEnergy').textContent = `${Number(week.kwh || 0).toFixed(2)} kWh`;
  $('statWeekTl').textContent = `~${Number(week.estimatedTl || 0).toFixed(1)} TL`;

  const bars = $('statsChartBars');
  bars.innerHTML = '';
  const days = stats.last7Days || [];
  const maxSec = Math.max(60, ...days.map((d) => d.gamingSec || 0));
  for (const d of days) {
    const col = document.createElement('div');
    col.className = 'stats-bar-col';
    const pct = Math.max(6, Math.round(((d.gamingSec || 0) / maxSec) * 100));
    const hrsText = d.gamingSec >= 3600
      ? `${(d.gamingSec / 3600).toFixed(1)}s`
      : `${Math.round((d.gamingSec || 0) / 60)}dk`;
    col.innerHTML = `
      <span class="stats-bar-val tabular">${hrsText}</span>
      <div class="stats-bar-fill" style="height:${Math.round(pct * 0.55)}px;"></div>
      <span class="stats-bar-lbl tabular">${d.label}</span>
    `;
    bars.appendChild(col);
  }
}

function openConfirm(message, fn) {
  $('confirmMessage').textContent = message;
  pendingConfirmFn = fn;
  $('confirmOverlay').classList.remove('hidden');
}

function closeConfirm() {
  pendingConfirmFn = null;
  $('confirmOverlay').classList.add('hidden');
}

// Event bindings
$('numpad').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const k = btn.dataset.key;
  if (k === 'clear') {
    pinBuffer = pinBuffer.slice(0, -1);
    renderPinDisplay();
  } else if (k === 'enter') {
    submitLogin();
  } else if (pinBuffer.length < 12) {
    pinBuffer += k;
    renderPinDisplay();
  }
});

document.addEventListener('keydown', (e) => {
  if (!$('loginOverlay').classList.contains('hidden')) {
    if (/^\d$/.test(e.key) && pinBuffer.length < 12) {
      pinBuffer += e.key;
      renderPinDisplay();
    } else if (e.key === 'Backspace') {
      pinBuffer = pinBuffer.slice(0, -1);
      renderPinDisplay();
    } else if (e.key === 'Enter') {
      submitLogin();
    }
  } else if (e.key === 'Escape') {
    $('appsModal').classList.add('hidden');
    $('plugModal').classList.add('hidden');
    $('updateModal').classList.add('hidden');
    $('logsModal').classList.add('hidden');
    $('screenModal').classList.add('hidden');
    $('toolsModal').classList.add('hidden');
    $('statsModal').classList.add('hidden');
    $('savesModal').classList.add('hidden');
    $('notifModal').classList.add('hidden');
    closeConfirm();
  }
});

$('logoutBtn').addEventListener('click', async () => {
  setStoredToken('');
  await fetch('/api/auth/logout', { method: 'POST', headers: authHeaders() }).catch(() => {});
  showLoginOverlay();
});

$('confirmCancelBtn').addEventListener('click', closeConfirm);
$('confirmOkBtn').addEventListener('click', async () => {
  const fn = pendingConfirmFn;
  closeConfirm();
  if (fn) {
    try { await fn(); } catch (err) { showToast(err.message); }
  }
});

// Quick Actions
document.querySelectorAll('[data-action]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    try {
      const res = await apiPost(`/api/power/${btn.dataset.action}`);
      showToast(res.message);
    } catch (err) {
      showToast(err.message);
    }
  });
});

document.querySelectorAll('[data-confirm-action]').forEach((btn) => {
  btn.addEventListener('click', () => {
    openConfirm(btn.dataset.confirmLabel, async () => {
      const res = await apiPost(`/api/power/${btn.dataset.confirmAction}`);
      showToast(res.message);
    });
  });
});

$('terminateStreamBtn').addEventListener('click', () => {
  openConfirm('Aktif yayın oturumunu kesmek istiyor musunuz?', async () => {
    const res = await apiPost('/api/stream/terminate');
    showToast(res.message);
  });
});

$('ramBoostBtn').addEventListener('click', async () => {
  const btn = $('ramBoostBtn');
  btn.disabled = true;
  try {
    const res = await apiPost('/api/system/ram-boost');
    showToast(res.message);
    await loadInitialState();
  } catch (err) {
    showToast(err.message);
  } finally {
    btn.disabled = false;
  }
});

// Watchdog & Automation
$('toggleWatchdogSwitch').addEventListener('click', async () => {
  try {
    await apiPost('/api/watchdog', { enabled: !(currentState?.watchdog?.enabled) });
    await loadInitialState();
  } catch (err) { showToast(err.message); }
});

$('idleMinutesBar').addEventListener('click', async (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  try {
    await apiPost('/api/watchdog', { idleMinutes: Number(btn.dataset.mins) });
    await loadInitialState();
  } catch (err) { showToast(err.message); }
});

$('toggleAutoHealSwitch').addEventListener('click', async () => {
  try {
    await apiPost('/api/watchdog', { autoHealStreaming: !(currentState?.watchdog?.autoHealStreaming) });
    await loadInitialState();
  } catch (err) { showToast(err.message); }
});

$('toggleAutoHealTsSwitch').addEventListener('click', async () => {
  try {
    await apiPost('/api/watchdog', { autoHealTailscale: !(currentState?.watchdog?.autoHealTailscale) });
    await loadInitialState();
  } catch (err) { showToast(err.message); }
});

$('toggleDlShutdownSwitch').addEventListener('click', async () => {
  try {
    const nextEnabled = !(currentState?.watchdog?.downloadShutdown?.enabled);
    await apiPost('/api/watchdog/download-shutdown', { enabled: nextEnabled });
    showToast(nextEnabled ? 'İndirme bitince PC + Priz otomatik kapanacak.' : 'İndirme bitince kapatma iptal edildi.');
    await loadInitialState();
  } catch (err) { showToast(err.message); }
});

// Live Screen Preview & Quick Keys
let lastScreenBlobUrl = null;
async function loadScreenCapture() {
  const img = $('screenPreviewImg');
  const txt = $('screenStatusText');
  txt.classList.remove('hidden');
  txt.textContent = 'Ekran görüntüsü alınıyor...';
  try {
    const res = await fetch(`/api/screen/capture?ts=${Date.now()}`, { headers: authHeaders() });
    if (res.status === 401) {
      setStoredToken('');
      $('screenModal').classList.add('hidden');
      showLoginOverlay('Oturum süresi doldu.');
      return;
    }
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `HTTP ${res.status}`);
    }
    const blob = await res.blob();
    if (lastScreenBlobUrl) URL.revokeObjectURL(lastScreenBlobUrl);
    lastScreenBlobUrl = URL.createObjectURL(blob);
    img.src = lastScreenBlobUrl;
    img.classList.remove('hidden');
    txt.classList.add('hidden');
  } catch (err) {
    img.classList.add('hidden');
    txt.classList.remove('hidden');
    txt.textContent = err.message || 'Ekran görüntüsü alınamadı.';
  }
}

$('openScreenBtn').addEventListener('click', () => {
  $('screenModal').classList.remove('hidden');
  loadScreenCapture();
});
$('refreshScreenBtn').addEventListener('click', loadScreenCapture);
$('closeScreenModalBtn').addEventListener('click', () => $('screenModal').classList.add('hidden'));

document.querySelectorAll('[data-send-key]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const key = btn.dataset.sendKey;
    try {
      const res = await apiPost('/api/screen/key', { key });
      showToast(res.message);
      setTimeout(loadScreenCapture, 1200);
    } catch (err) {
      showToast(err.message);
    }
  });
});

$('screenClickModeBar').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  screenClickMode = btn.dataset.clickMode || 'left';
  $('screenClickModeBar').querySelectorAll('button').forEach((b) => {
    b.classList.toggle('active', b === btn);
  });
});

$('screenPreviewImg').addEventListener('click', async (e) => {
  const img = $('screenPreviewImg');
  const rect = img.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
  const dot = $('screenClickDot');
  dot.style.left = `${(x * 100).toFixed(1)}%`;
  dot.style.top = `${(y * 100).toFixed(1)}%`;
  dot.classList.remove('hidden');
  dot.style.animation = 'none';
  void dot.offsetWidth;
  dot.style.animation = '';
  try {
    const res = await apiPost('/api/screen/click', { x, y, button: screenClickMode });
    showToast(res.message);
    setTimeout(loadScreenCapture, 900);
  } catch (err) {
    showToast(err.message);
  }
});

async function submitScreenType() {
  const input = $('screenTypeInput');
  const text = input.value;
  if (!text.trim()) return;
  try {
    const res = await apiPost('/api/screen/type', { text });
    input.value = '';
    showToast(res.message);
    setTimeout(loadScreenCapture, 900);
  } catch (err) {
    showToast(err.message);
  }
}

$('screenTypeSendBtn').addEventListener('click', submitScreenType);
$('screenTypeInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    submitScreenType();
  }
});

// Quick Tools Modal (Volume, Clipboard, File Upload, Emergency Recovery, Desktop Icons)
async function loadDesktopIconState() {
  try {
    const res = await fetch('/api/desktop/icons', { headers: authHeaders() });
    const data = await res.json();
    if (!res.ok || !data.ok) return;
    $('toggleIconAutoRestore').classList.toggle('on', Boolean(data.autoRestore));
    const list = data.layouts || [];
    $('iconLayoutsSummary').textContent = list.length > 0
      ? `Kayıtlı: ${list.map((l) => `${l.resolution} (${l.count})`).join(', ')}`
      : 'Henüz kayıtlı düzen yok';
  } catch {
    // ignore
  }
}

$('openToolsBtn').addEventListener('click', () => {
  $('toolsModal').classList.remove('hidden');
  loadDesktopIconState();
});
$('closeToolsModalBtn').addEventListener('click', () => $('toolsModal').classList.add('hidden'));

$('volumeSlider').addEventListener('input', (e) => {
  $('volumeValText').textContent = `%${e.target.value}`;
});
$('volumeSlider').addEventListener('change', async (e) => {
  try {
    const res = await apiPost('/api/audio/volume', { level: Number(e.target.value) });
    showToast(res.message);
  } catch (err) { showToast(err.message); }
});
$('volMuteBtn').addEventListener('click', async () => {
  try {
    const res = await apiPost('/api/audio/volume', { mute: true });
    showToast(res.message);
  } catch (err) { showToast(err.message); }
});
$('volUnmuteBtn').addEventListener('click', async () => {
  try {
    const res = await apiPost('/api/audio/volume', { mute: false });
    showToast(res.message);
  } catch (err) { showToast(err.message); }
});

$('sendClipboardBtn').addEventListener('click', async () => {
  const input = $('clipboardInput');
  const text = input.value;
  if (!text.trim()) {
    showToast('Panoya göndermek için metin girin.');
    return;
  }
  try {
    const res = await apiPost('/api/clipboard', { text });
    input.value = '';
    showToast(res.message);
  } catch (err) { showToast(err.message); }
});

$('uploadFileBtn').addEventListener('click', () => {
  const file = $('fileUploadInput').files?.[0];
  if (!file) {
    showToast('Önce bir dosya seçin.');
    return;
  }
  if (file.size > 3 * 1024 * 1024) {
    showToast('Dosya boyutu en fazla 3 MB olabilir.');
    return;
  }
  const btn = $('uploadFileBtn');
  const statusEl = $('uploadStatusText');
  btn.disabled = true;
  statusEl.textContent = `${file.name} yükleniyor...`;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const resultStr = String(reader.result || '');
      const base64 = resultStr.includes(',') ? resultStr.split(',')[1] : resultStr;
      const res = await apiPost('/api/files/upload', { fileName: file.name, dataBase64: base64 });
      statusEl.textContent = res.message;
      $('fileUploadInput').value = '';
      showToast(res.message);
    } catch (err) {
      statusEl.textContent = err.message;
      showToast(err.message);
    } finally {
      btn.disabled = false;
    }
  };
  reader.onerror = () => {
    btn.disabled = false;
    statusEl.textContent = 'Dosya okunamadı.';
  };
  reader.readAsDataURL(file);
});

$('diskCleanBtn').addEventListener('click', async () => {
  const btn = $('diskCleanBtn');
  const diag = $('toolDiagText');
  btn.disabled = true;
  diag.textContent = 'Geçici dosyalar temizleniyor...';
  try {
    const res = await apiPost('/api/system/disk-clean');
    diag.textContent = res.message;
    showToast(res.message);
    await loadInitialState();
  } catch (err) {
    diag.textContent = err.message;
    showToast(err.message);
  } finally {
    btn.disabled = false;
  }
});

$('pingTestBtn').addEventListener('click', async () => {
  const btn = $('pingTestBtn');
  const diag = $('toolDiagText');
  btn.disabled = true;
  diag.textContent = 'Ping ve jitter ölçülüyor...';
  try {
    const res = await apiPost('/api/network/ping-test');
    diag.textContent = res.message;
    showToast(res.message);
  } catch (err) {
    diag.textContent = err.message;
    showToast(err.message);
  } finally {
    btn.disabled = false;
  }
});

$('toggleIconAutoRestore').addEventListener('click', async () => {
  const next = !$('toggleIconAutoRestore').classList.contains('on');
  try {
    const res = await apiPost('/api/desktop/icons/auto', { enabled: next });
    $('toggleIconAutoRestore').classList.toggle('on', Boolean(res.autoRestore));
    showToast(res.autoRestore ? 'Çözünürlük değişince otomatik düzeltme açıldı.' : 'Otomatik düzeltme kapatıldı.');
  } catch (err) { showToast(err.message); }
});

$('saveIconsBtn').addEventListener('click', async () => {
  const btn = $('saveIconsBtn');
  btn.disabled = true;
  try {
    const res = await apiPost('/api/desktop/icons/save');
    showToast(res.message);
    await loadDesktopIconState();
  } catch (err) {
    showToast(err.message);
  } finally {
    btn.disabled = false;
  }
});

$('restoreIconsBtn').addEventListener('click', async () => {
  const btn = $('restoreIconsBtn');
  btn.disabled = true;
  try {
    const res = await apiPost('/api/desktop/icons/restore');
    showToast(res.message);
  } catch (err) {
    showToast(err.message);
  } finally {
    btn.disabled = false;
  }
});

$('recoverExplorerBtn').addEventListener('click', () => {
  openConfirm('Windows Explorer yeniden başlatılsın mı?', async () => {
    const res = await apiPost('/api/system/recover', { kind: 'explorer' });
    showToast(res.message);
  });
});

$('recoverGpuBtn').addEventListener('click', () => {
  openConfirm('GPU sürücüsü sıfırlama (Win+Ctrl+Shift+B) gönderilsin mi?', async () => {
    const res = await apiPost('/api/system/recover', { kind: 'gpu_driver' });
    showToast(res.message);
  });
});

// Stats Modal
$('openStatsBtn').addEventListener('click', async () => {
  $('statsModal').classList.remove('hidden');
  if (currentState?.stats) renderStatsModal(currentState.stats);
  try {
    const res = await fetch('/api/stats', { headers: authHeaders() });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.stats) renderStatsModal(data.stats);
  } catch {
    // keep cached stats
  }
});
$('closeStatsModalBtn').addEventListener('click', () => $('statsModal').classList.add('hidden'));

// Cloud Saves Modal (PC <-> Steam Deck)
function fmtSaveBytes(bytes) {
  if (!bytes) return '0 B';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function fmtSaveTime(ms) {
  if (!ms) return '--';
  return new Date(ms).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function renderSavesGamesList(games) {
  const list = $('savesGamesList');
  list.innerHTML = '';
  if (!games || games.length === 0) {
    list.innerHTML = '<div class="muted" style="text-align:center;padding:12px;">Henüz eşlenmiş oyun yok. Yukarıdan otomatik eşleşmelere tıkla veya aşağıdan PC ve Deck kaydını seç.</div>';
    return;
  }
  for (const g of games) {
    const card = document.createElement('div');
    card.className = 'app-row';
    card.style.flexDirection = 'column';
    card.style.alignItems = 'stretch';
    card.style.gap = '8px';

    const pcInfo = g.pcMeta?.exists && g.pcMeta?.fileCount > 0
      ? `PC: ${fmtSaveBytes(g.pcMeta.totalBytes)} · ${fmtSaveTime(g.pcMeta.newestMtimeMs)}`
      : 'PC: Klasör boş / yok';
    const syncInfo = g.lastSyncAt ? `Son: ${fmtSaveTime(g.lastSyncAt)}` : 'Henüz eşitlenmedi';

    const top = document.createElement('div');
    top.style.display = 'flex';
    top.style.justifyContent = 'space-between';
    top.style.alignItems = 'center';
    top.style.gap = '8px';
    const infoDiv = document.createElement('div');
    infoDiv.style.minWidth = '0';
    infoDiv.style.flex = '1';
    infoDiv.title = `PC: ${g.pcPath || '--'}\nDeck: ${g.deckPath || 'Atanmadı'}`;
    infoDiv.innerHTML = `
      <div class="app-name">${g.name}</div>
      <div class="muted tabular" style="font-size:0.74rem;">${pcInfo} • ${syncInfo}</div>
    `;
    top.appendChild(infoDiv);

    const actions = document.createElement('div');
    actions.style.display = 'flex';
    actions.style.gap = '6px';
    actions.style.flexShrink = '0';

    const bkpBtn = document.createElement('button');
    bkpBtn.type = 'button';
    bkpBtn.className = 'btn-top';
    bkpBtn.textContent = `Yedekler (${g.backupCount || 0})`;

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-x';
    delBtn.textContent = '✕';
    delBtn.addEventListener('click', () => {
      openConfirm(`${g.name} eşlemesini silmek istiyor musunuz? (Kayıt dosyaları silinmez)`, async () => {
        const res = await apiPost(`/api/saves/${g.id}/delete`);
        showToast(res.message);
        await loadSavesModal();
      });
    });

    actions.appendChild(bkpBtn);
    actions.appendChild(delBtn);
    top.appendChild(actions);
    card.appendChild(top);

    const bkpBox = document.createElement('div');
    bkpBox.className = 'app-list hidden';
    card.appendChild(bkpBox);

    bkpBtn.addEventListener('click', async () => {
      if (!bkpBox.classList.contains('hidden')) {
        bkpBox.classList.add('hidden');
        return;
      }
      bkpBox.innerHTML = '<div class="muted" style="font-size:0.75rem;">Yedekler yükleniyor...</div>';
      bkpBox.classList.remove('hidden');
      try {
        const r = await fetch(`/api/saves/${g.id}/backups`, { headers: authHeaders() });
        const d = await r.json();
        const items = d.backups || [];
        bkpBox.innerHTML = '';
        if (items.length === 0) {
          bkpBox.innerHTML = '<div class="muted" style="font-size:0.75rem;">Henüz yedek yok (üzerine yazıldığında otomatik oluşur).</div>';
          return;
        }
        for (const b of items) {
          const row = document.createElement('div');
          row.className = 'seg-head';
          row.innerHTML = `<span class="muted tabular" style="font-size:0.75rem;">${b.name} (${fmtSaveBytes(b.sizeBytes)})</span>`;
          const rstBtn = document.createElement('button');
          rstBtn.type = 'button';
          rstBtn.className = 'btn-top';
          rstBtn.textContent = 'Geri Yükle';
          rstBtn.addEventListener('click', () => {
            openConfirm(`${g.name} için ${b.name} yedeğini PC'ye geri yüklemek istiyor musunuz?`, async () => {
              const rr = await apiPost(`/api/saves/${g.id}/restore`, { backupName: b.name });
              showToast(rr.message);
              await loadSavesModal();
            });
          });
          row.appendChild(rstBtn);
          bkpBox.appendChild(row);
        }
      } catch (err) {
        bkpBox.innerHTML = `<div class="muted" style="font-size:0.75rem;">${err.message}</div>`;
      }
    });

    list.appendChild(card);
  }
}

let lastSaveSuggestions = [];

function renderSaveSuggestions(suggestions) {
  lastSaveSuggestions = Array.isArray(suggestions) ? suggestions : [];
  const box = $('savesSuggestionsBox');
  const list = $('savesSuggestionsList');
  const addAllBtn = $('addAllSuggestionsBtn');
  list.innerHTML = '';
  if (lastSaveSuggestions.length === 0) {
    box.classList.add('hidden');
    addAllBtn.classList.add('hidden');
    return;
  }
  box.classList.remove('hidden');
  addAllBtn.classList.toggle('hidden', lastSaveSuggestions.length < 2);
  for (const s of lastSaveSuggestions) {
    const row = document.createElement('div');
    row.className = 'app-row';
    row.style.borderColor = 'rgba(16,185,129,0.35)';
    row.style.background = 'rgba(16,185,129,0.06)';
    const info = document.createElement('div');
    info.style.minWidth = '0';
    info.style.flex = '1';
    info.title = `PC: ${s.pcPath || '--'}\nDeck: ${s.deckPath || '--'}`;
    info.innerHTML = `
      <div class="app-name">${s.name}</div>
      <div class="muted" style="font-size:0.71rem;color:var(--emerald);">${s.reason}</div>
    `;
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'btn-emerald';
    addBtn.style.minHeight = '32px';
    addBtn.style.padding = '0 10px';
    addBtn.style.fontSize = '0.78rem';
    addBtn.style.flexShrink = '0';
    addBtn.textContent = '+ Eşle';
    addBtn.addEventListener('click', async () => {
      addBtn.disabled = true;
      try {
        await apiPost('/api/saves', { name: s.name, pcPath: s.pcPath, deckPath: s.deckPath, autoSync: true });
        showToast(`${s.name} otomatik eşlendi!`);
        await loadSavesModal();
      } catch (err) {
        addBtn.disabled = false;
        showToast(err.message);
      }
    });
    row.appendChild(info);
    row.appendChild(addBtn);
    list.appendChild(row);
  }
}

async function loadSavesModal({ scanPc = false } = {}) {
  try {
    const res = await fetch('/api/saves', { headers: authHeaders() });
    const data = await res.json();
    if (res.ok && data.ok) {
      renderSaveSuggestions(data.suggestions || []);
      renderSavesGamesList(data.games || []);
      const deckSel = $('saveDeckScanSelect');
      deckSel.innerHTML = '<option value="">Steam Deck\'teki oyun kaydını seç...</option>';
      const inv = data.deckInventory || {};
      const deckBanner = $('savesDeckBanner');
      if (deckBanner) {
        const deckCount = (inv.candidates || []).length;
        if (deckCount > 0) {
          deckBanner.textContent = `Steam Deck bağlı • ${deckCount} kayıt klasörü hazır (Son: ${fmtSaveTime(inv.updatedAt)})`;
          deckBanner.style.color = 'var(--muted)';
          deckBanner.style.borderColor = 'rgba(255,255,255,0.08)';
          deckBanner.style.background = 'rgba(255,255,255,0.04)';
        } else {
          deckBanner.textContent = "Steam Deck henüz kayıt listesini göndermedi. Deck'te Cloud Rig eklentisini açıp 1 kez 'Save Eşitle'ye bas — oyunlar otomatik eşleşecek.";
          deckBanner.style.color = '#fbbf24';
          deckBanner.style.borderColor = 'rgba(245,158,11,0.35)';
          deckBanner.style.background = 'rgba(245,158,11,0.08)';
        }
      }
      for (const c of (inv.candidates || [])) {
        const opt = document.createElement('option');
        opt.value = c.path;
        opt.dataset.gameName = c.gameName || '';
        opt.textContent = c.label || c.path;
        deckSel.appendChild(opt);
      }
    }
    if (scanPc) {
      const sr = await fetch('/api/saves/scan-pc', { headers: authHeaders() });
      const sd = await sr.json();
      if (sr.ok && sd.ok) {
        const pcSel = $('savePcScanSelect');
        pcSel.innerHTML = '<option value="">PC\'deki oyun kaydını seç...</option>';
        for (const c of (sd.candidates || [])) {
          const opt = document.createElement('option');
          opt.value = c.path;
          opt.dataset.gameName = c.gameName || '';
          opt.dataset.label = c.label || '';
          opt.textContent = `${c.label || c.path} — ${c.fileCount || 0} dosya · ${fmtSaveBytes(c.totalBytes || 0)} · ${fmtSaveTime(c.mtimeMs)}`;
          pcSel.appendChild(opt);
        }
      }
    }
  } catch (err) {
    showToast(err.message || 'Kayıtlar yüklenemedi.');
  }
}

$('openSavesBtn').addEventListener('click', () => {
  $('savesModal').classList.remove('hidden');
  loadSavesModal({ scanPc: true });
});
$('closeSavesModalBtn').addEventListener('click', () => $('savesModal').classList.add('hidden'));
$('scanSavesBtn').addEventListener('click', async () => {
  await loadSavesModal({ scanPc: true });
  showToast('PC ve Deck kayıt klasörleri tarandı.');
});
$('addAllSuggestionsBtn').addEventListener('click', async () => {
  const btn = $('addAllSuggestionsBtn');
  btn.disabled = true;
  let added = 0;
  try {
    for (const s of [...lastSaveSuggestions]) {
      await apiPost('/api/saves', { name: s.name, pcPath: s.pcPath, deckPath: s.deckPath, autoSync: true });
      added += 1;
    }
    showToast(`${added} oyun otomatik eşlendi!`);
    await loadSavesModal();
  } catch (err) {
    showToast(err.message);
  } finally {
    btn.disabled = false;
  }
});
let saveGameNameAutoFilled = false;
$('saveGameNameInput').addEventListener('input', () => {
  saveGameNameAutoFilled = false;
});
$('savePcScanSelect').addEventListener('change', (e) => {
  if (!e.target.value) return;
  $('savePcPathInput').value = e.target.value;
  if (!$('saveGameNameInput').value.trim() || saveGameNameAutoFilled) {
    const opt = e.target.selectedOptions[0];
    const derived = (opt?.dataset?.gameName || (opt?.dataset?.label || '').replace(/\s*\([^)]*\)\s*$/, '')).trim();
    if (derived) {
      $('saveGameNameInput').value = derived;
      saveGameNameAutoFilled = true;
    }
  }
});
$('saveDeckScanSelect').addEventListener('change', (e) => {
  if (!e.target.value) return;
  $('saveDeckPathInput').value = e.target.value;
  if (!$('saveGameNameInput').value.trim() || saveGameNameAutoFilled) {
    const gn = (e.target.selectedOptions[0]?.dataset?.gameName || '').trim();
    if (gn) {
      $('saveGameNameInput').value = gn;
      saveGameNameAutoFilled = true;
    }
  }
});
$('addSaveGameBtn').addEventListener('click', async () => {
  try {
    let gameName = $('saveGameNameInput').value.trim();
    if (!gameName) {
      const pcOpt = $('savePcScanSelect').selectedOptions[0];
      const dkOpt = $('saveDeckScanSelect').selectedOptions[0];
      gameName = (
        pcOpt?.dataset?.gameName ||
        (pcOpt?.dataset?.label || '').replace(/\s*\([^)]*\)\s*$/, '') ||
        dkOpt?.dataset?.gameName ||
        ''
      ).trim();
    }
    const res = await apiPost('/api/saves', {
      name: gameName,
      pcPath: $('savePcPathInput').value.trim(),
      deckPath: $('saveDeckPathInput').value.trim(),
      processName: $('saveProcNameInput').value.trim(),
      autoSync: true
    });
    $('saveGameNameInput').value = '';
    $('savePcPathInput').value = '';
    $('saveDeckPathInput').value = '';
    $('saveProcNameInput').value = '';
    $('savePcScanSelect').value = '';
    $('saveDeckScanSelect').value = '';
    saveGameNameAutoFilled = false;
    showToast(`${res.game.name} eşlendi!`);
    await loadSavesModal();
  } catch (err) {
    showToast(err.message);
  }
});

// Notifications Modal
$('openNotifBtn').addEventListener('click', () => $('notifModal').classList.remove('hidden'));
$('closeNotifModalBtn').addEventListener('click', () => $('notifModal').classList.add('hidden'));
$('notifModeSelect').addEventListener('change', (e) => {
  const isTg = e.target.value === 'telegram';
  $('ntfyFields').classList.toggle('hidden', isTg);
  $('telegramFields').classList.toggle('hidden', !isTg);
});
$('toggleNotifSwitch').addEventListener('click', async () => {
  try {
    await apiPost('/api/notifications', { enabled: !(currentState?.notifications?.enabled) });
    await loadInitialState();
  } catch (err) { showToast(err.message); }
});
$('saveNotifBtn').addEventListener('click', async () => {
  try {
    await apiPost('/api/notifications', {
      mode: $('notifModeSelect').value,
      ntfyTopic: $('ntfyTopicInput').value.trim(),
      telegramBotToken: $('tgBotTokenInput').value.trim(),
      telegramChatId: $('tgChatIdInput').value.trim(),
      gpuTempThreshold: Number($('gpuTempThresholdInput').value) || 84
    });
    $('tgBotTokenInput').value = '';
    $('notifModal').classList.add('hidden');
    await loadInitialState();
    showToast('Bildirim ayarları kaydedildi.');
  } catch (err) { showToast(err.message); }
});
$('testNotifBtn').addEventListener('click', async () => {
  try {
    // Save current inputs before testing so user doesn't have to click twice
    await apiPost('/api/notifications', {
      enabled: true,
      mode: $('notifModeSelect').value,
      ntfyTopic: $('ntfyTopicInput').value.trim(),
      telegramBotToken: $('tgBotTokenInput').value.trim(),
      telegramChatId: $('tgChatIdInput').value.trim(),
      gpuTempThreshold: Number($('gpuTempThresholdInput').value) || 84
    });
    const res = await apiPost('/api/notifications/test');
    showToast(res.message || 'Test bildirimi gönderildi!');
    await loadInitialState();
  } catch (err) { showToast(err.message); }
});

// Modals
$('openAllAppsBtn').addEventListener('click', () => {
  $('appsSearchInput').value = '';
  renderAppsModal((currentState?.snapshot?.processes || []).filter((p) => !p.protected));
  $('appsModal').classList.remove('hidden');
});
$('closeAppsModalBtn').addEventListener('click', () => $('appsModal').classList.add('hidden'));
$('appsSearchInput').addEventListener('input', () => {
  renderAppsModal((currentState?.snapshot?.processes || []).filter((p) => !p.protected));
});

$('openPlugSettingsBtn').addEventListener('click', () => $('plugModal').classList.remove('hidden'));
$('closePlugModalBtn').addEventListener('click', () => $('plugModal').classList.add('hidden'));

$('openUpdateBtn').addEventListener('click', () => $('updateModal').classList.remove('hidden'));
$('closeUpdateModalBtn').addEventListener('click', () => $('updateModal').classList.add('hidden'));

$('openLogsBtn').addEventListener('click', () => {
  renderLogsModal(currentState?.logs || []);
  $('logsModal').classList.remove('hidden');
});
$('closeLogsModalBtn').addEventListener('click', () => $('logsModal').classList.add('hidden'));

// Smart Plug Actions & Config
$('smartPlugModeSelect').addEventListener('change', (e) => {
  const isTuya = e.target.value === 'tuya_cloud';
  $('webhookFields').classList.toggle('hidden', isTuya);
  $('tuyaFields').classList.toggle('hidden', !isTuya);
});

$('toggleSmartPlugSwitch').addEventListener('click', async () => {
  try {
    await apiPost('/api/smartplug', { enabled: !(currentState?.smartPlug?.enabled) });
    await loadInitialState();
  } catch (err) { showToast(err.message); }
});

$('saveSmartPlugBtn').addEventListener('click', async () => {
  try {
    await apiPost('/api/smartplug', {
      mode: $('smartPlugModeSelect').value,
      webhookUrl: $('smartPlugWebhookInput').value.trim(),
      tuyaRegion: $('tuyaRegionSelect').value,
      tuyaAccessId: $('tuyaAccessIdInput').value.trim(),
      tuyaAccessSecret: $('tuyaAccessSecretInput').value.trim(),
      tuyaDeviceId: $('tuyaDeviceIdInput').value.trim(),
      tuyaSwitchCode: $('tuyaSwitchCodeSelect').value
    });
    $('tuyaAccessSecretInput').value = '';
    $('plugModal').classList.add('hidden');
    await loadInitialState();
    showToast('Akıllı priz ayarları kaydedildi.');
  } catch (err) { showToast(err.message); }
});

document.querySelectorAll('[data-plug-action]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const act = btn.dataset.plugAction;
    const labels = {
      on: 'Akıllı prizi AÇMAK istiyor musunuz?',
      off: 'UYARI: Akıllı prizi KAPATMAK PC elektriğini aniden keser. Emin misiniz?',
      cycle: 'Akıllı prizi 10 saniye kapatıp yeniden açmak istiyor musunuz?'
    };
    openConfirm(labels[act], async () => {
      const res = await apiPost('/api/smartplug/action', { action: act });
      showToast(res.message);
    });
  });
});

// Self-Update
$('runSelfUpdateBtn').addEventListener('click', () => {
  const repo = $('githubRepoInput').value.trim() || 'bgencses-ship-it/cloud-rig';
  $('updateModal').classList.add('hidden');
  openConfirm(`${repo} üzerinden en güncel sürümü indirip paneli yenilemek istiyor musunuz?`, async () => {
    const res = await apiPost('/api/system/update', { githubRepo: repo });
    showToast(res.message);
    setTimeout(() => window.location.reload(), 4000);
  });
});

// Copy & Mock & Offline
const copyVal = (id, label) => {
  const txt = $(id).textContent;
  if (!txt || txt === '--' || txt === 'Bağlı değil') return;
  navigator.clipboard?.writeText(txt).then(() => showToast(`${label} kopyalandı.`));
};
$('copyLanBtn').addEventListener('click', () => copyVal('lanIpText', 'LAN IP'));
$('copyTsBtn').addEventListener('click', () => copyVal('tsIpText', 'Tailscale IP'));
$('copyMacBtn').addEventListener('click', () => copyVal('macText', 'MAC'));
$('offlineCopyMacBtn').addEventListener('click', () => copyVal('offlineMacText', 'MAC'));

$('mockToggleBtn').addEventListener('click', async () => {
  try {
    const res = await apiPost('/api/mock/toggle-stream');
    showToast(res.active ? 'Simülasyon akışı açıldı.' : 'Simülasyon akışı kapatıldı.');
    await loadInitialState();
  } catch (err) { showToast(err.message); }
});

$('offlineCloudWakeBtn').addEventListener('click', async () => {
  const btn = $('offlineCloudWakeBtn');
  btn.disabled = true;
  try {
    const res = await apiPost('/api/cloud/plug', { action: 'on' });
    showToast(res.message);
    $('offlineStatusText').textContent = 'Priz açıldı, Safak-PC başlatılıyor (~20 sn)...';
    startWakeReconnectPolling();
  } catch (err) {
    showToast(err.message);
  } finally {
    btn.disabled = false;
  }
});

$('offlineCloudCycleBtn').addEventListener('click', () => {
  openConfirm('Prizi 8 saniye kapatıp tekrar açarak PC\'yi başlatmak istiyor musunuz?', async () => {
    $('offlineStatusText').textContent = 'Priz sıfırlanıyor (8 sn)...';
    const res = await apiPost('/api/cloud/plug', { action: 'cycle' });
    showToast(res.message);
    $('offlineStatusText').textContent = 'Priz yeniden açıldı, Safak-PC bekleniyor (~20 sn)...';
    startWakeReconnectPolling();
  });
});

$('offlineCloudOffBtn').addEventListener('click', () => {
  openConfirm('Akıllı prizi tamamen kapatmak istiyor musunuz?', async () => {
    const res = await apiPost('/api/cloud/plug', { action: 'off' });
    showToast(res.message);
    $('offlineStatusText').textContent = 'Akıllı priz kapatıldı.';
  });
});

async function registerPasskey() {
  const label = biometricLabel();
  if (!supportsPasskey()) {
    showToast(`${label} bu tarayıcıda desteklenmiyor.`);
    return;
  }
  try {
    const optRes = await fetch('/api/auth/passkey/options', { headers: authHeaders() });
    const opts = await optRes.json();
    if (!optRes.ok || !opts.ok) throw new Error(opts.error || 'Biyometrik başlatılamadı.');

    const cred = await navigator.credentials.create({
      publicKey: {
        challenge: b64urlToUint8(opts.challenge),
        rp: { id: opts.rpId, name: opts.rpName || 'Cloud Rig' },
        user: {
          id: new TextEncoder().encode('safak-cloud-rig-user'),
          name: 'Safak-PC',
          displayName: 'Cloud Rig'
        },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred'
        },
        timeout: 60000,
        attestation: 'none'
      }
    });
    if (!cred || !cred.response || typeof cred.response.getPublicKey !== 'function') {
      throw new Error('Tarayıcı donanım anahtarı döndürmedi.');
    }
    const spki = cred.response.getPublicKey();
    if (!spki) throw new Error('Genel anahtar okunamadı.');

    const saveRes = await apiPost('/api/auth/passkey/register', {
      challengeToken: opts.challengeToken,
      credentialId: bufToB64url(cred.rawId),
      clientDataJSON: bufToB64url(cred.response.clientDataJSON),
      publicKeySpki: bufToB64url(spki)
    });
    localStorage.setItem(PASSKEY_CERT_KEY, saveRes.passkeyCert);
    localStorage.setItem(PASSKEY_CID_KEY, saveRes.credentialId);
    syncPasskeyButtons();
    showToast(`${label} başarıyla tanımlandı!`);
  } catch (err) {
    if (err?.name === 'NotAllowedError') {
      showToast(`${label} işlemi iptal edildi.`);
    } else {
      showToast(err?.message || `${label} tanımlanamadı.`);
    }
  }
}

let passkeyBusy = false;

async function loginWithPasskey({ silent = false } = {}) {
  if (passkeyBusy) return;
  const label = biometricLabel();
  const cert = localStorage.getItem(PASSKEY_CERT_KEY);
  const cid = localStorage.getItem(PASSKEY_CID_KEY);
  if (!cert || !cid) return;
  passkeyBusy = true;
  if (!silent) $('loginError').textContent = '';
  try {
    const optRes = await fetch('/api/auth/passkey/options');
    const opts = await optRes.json();
    if (!optRes.ok || !opts.ok) throw new Error(opts.error || 'Biyometrik başlatılamadı.');

    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge: b64urlToUint8(opts.challenge),
        rpId: opts.rpId,
        allowCredentials: [{ id: b64urlToUint8(cid), type: 'public-key', transports: ['internal'] }],
        userVerification: 'required',
        timeout: 60000
      }
    });
    if (!assertion || !assertion.response) throw new Error(`${label} doğrulanamadı.`);

    const res = await fetch('/api/auth/passkey/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        challengeToken: opts.challengeToken,
        passkeyCert: cert,
        credentialId: bufToB64url(assertion.rawId),
        clientDataJSON: bufToB64url(assertion.response.clientDataJSON),
        authenticatorData: bufToB64url(assertion.response.authenticatorData),
        signature: bufToB64url(assertion.response.signature)
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `${label} girişi başarısız.`);
    }
    if (data.token) setStoredToken(data.token);
    if (data.cloud) {
      isCloudMode = true;
      hasCloudPlug = Boolean(data.hasCloudPlug);
      if (data.switchCode) cloudSwitchCode = data.switchCode;
      if (!data.online) {
        showOfflineOverlay(data.upstreamConfigured === false ? 'PC kapalı (uzaktan köprü bekleniyor).' : '');
        return;
      }
    }
    showDashboard();
    await loadInitialState();
    startLiveUpdates();
  } catch (err) {
    if (!silent && err?.name !== 'NotAllowedError') {
      $('loginError').textContent = err?.message || `${label} girişi başarısız.`;
    }
  } finally {
    passkeyBusy = false;
  }
}

$('passkeyLoginBtn').addEventListener('click', () => loginWithPasskey({ silent: false }));
$('setupPasskeyBtn').addEventListener('click', registerPasskey);
$('offlineSetupPasskeyBtn').addEventListener('click', registerPasskey);

$('offlineLogoutBtn').addEventListener('click', async () => {
  setStoredToken('');
  await fetch('/api/auth/logout', { method: 'POST', headers: authHeaders() }).catch(() => {});
  showLoginOverlay();
});

$('offlinePlugWakeBtn').addEventListener('click', async () => {
  const url = localStorage.getItem('rig_plug_webhook');
  if (!url) return;
  try {
    await fetch(url, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'on' }) });
    showToast('Akıllı priz açma sinyali gönderildi.');
  } catch { showToast('Webhook gönderilemedi.'); }
});

$('offlineRetryBtn').addEventListener('click', async () => {
  if (!isCloudMode) {
    window.location.reload();
    return;
  }
  $('offlineStatusText').textContent = 'Safak-PC kontrol ediliyor...';
  try {
    const res = await fetch('/api/auth/me', { headers: authHeaders() });
    const data = await res.json();
    if (!data.authenticated) {
      setStoredToken('');
      showLoginOverlay();
      return;
    }
    if (data.online) {
      showDashboard();
      await loadInitialState();
      startLiveUpdates();
      showToast('Safak-PC bağlandı!');
    } else {
      $('offlineStatusText').textContent = 'Safak-PC hâlâ çevrimdışı görünüyor.';
    }
  } catch {
    $('offlineStatusText').textContent = 'Bağlantı kontrol edilemedi.';
  }
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

// Boot
(async function init() {
  try {
    const res = await fetch('/api/auth/me', { headers: authHeaders() });
    const data = await res.json();
    if (data.cloud) {
      isCloudMode = true;
      hasCloudPlug = Boolean(data.hasCloudPlug);
      if (data.switchCode) cloudSwitchCode = data.switchCode;
    }
    if (data.authenticated) {
      if (isCloudMode && !data.online) {
        showOfflineOverlay(data.upstreamConfigured === false ? 'PC kapalı (uzaktan köprü henüz bağlı değil).' : '');
      } else {
        showDashboard();
        await loadInitialState();
        startLiveUpdates();
      }
    } else {
      showLoginOverlay('', { autoPasskey: true });
    }
  } catch {
    showOfflineOverlay();
  }
})();
