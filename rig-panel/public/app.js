const $ = (id) => document.getElementById(id);

let pinBuffer = '';
let eventSource = null;
let currentState = null;
let pendingConfirmFn = null;
let toastTimer = null;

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
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    showLoginOverlay('Oturum süresi doldu, tekrar giriş yapın.');
    throw new Error('Unauthorized');
  }
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

function showLoginOverlay(msg = '') {
  $('loginOverlay').classList.remove('hidden');
  $('offlineOverlay').classList.add('hidden');
  $('dashboard').classList.add('hidden');
  $('navTabs').classList.add('hidden');
  $('logoutBtn').classList.add('hidden');
  $('loginError').textContent = msg;
  pinBuffer = '';
  renderPinDisplay();
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
}

function showOfflineOverlay() {
  $('loginOverlay').classList.add('hidden');
  $('dashboard').classList.add('hidden');
  $('navTabs').classList.add('hidden');
  $('offlineOverlay').classList.remove('hidden');
  $('offlineMacText').textContent = localStorage.getItem('rig_mac') || 'F0:2F:74:34:F6:57';
  const cachedWebhook = localStorage.getItem('rig_plug_webhook');
  $('offlinePlugWakeBtn').classList.toggle('hidden', !cachedWebhook);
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
    pinBuffer = '';
    renderPinDisplay();
    $('loginOverlay').classList.add('hidden');
    $('dashboard').classList.remove('hidden');
    $('navTabs').classList.remove('hidden');
    $('logoutBtn').classList.remove('hidden');
    await loadInitialState();
    connectSse();
  } catch {
    $('loginError').textContent = 'Sunucuya ulaşılamadı.';
  }
}

async function loadInitialState() {
  const res = await fetch('/api/state');
  if (res.status === 401) {
    showLoginOverlay();
    return;
  }
  const state = await res.json();
  renderState(state);
}

function connectSse() {
  if (eventSource) eventSource.close();
  eventSource = new EventSource('/api/stream');
  $('sseBadge').textContent = 'Canlı';
  $('sseBadge').className = 'badge ok';
  $('connDot').classList.remove('offline');

  eventSource.addEventListener('telemetry', (event) => {
    try {
      const state = JSON.parse(event.data);
      renderState(state);
      $('sseBadge').textContent = 'Canlı';
      $('sseBadge').className = 'badge ok';
      $('connDot').classList.remove('offline');
    } catch {
      // ignore malformed event
    }
  });

  eventSource.onerror = () => {
    $('sseBadge').textContent = 'Bağlanıyor...';
    $('sseBadge').className = 'badge warn';
    $('connDot').classList.add('offline');
  };
}

function formatUptime(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return `${h}s ${m}dk`;
}

function formatRam(mb) {
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${mb} MB`;
}

function cleanAppName(name) {
  return String(name || '').replace(/\.exe$/i, '');
}

function formatCountdown(sec) {
  if (sec === null || sec === undefined) return 'Oto-Uyku Kapalı';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `Uykuya: ${m}dk ${String(s).padStart(2, '0')}sn`;
}

function renderSparkline(history) {
  const svg = $('sparklineSvg');
  if (!history || history.length < 2) {
    svg.innerHTML = '';
    return;
  }
  const w = 300;
  const h = 58;
  const pad = 4;

  const toPoints = (vals, maxVal) => vals.map((v, i) => {
    const x = (i / (vals.length - 1)) * w;
    const clamped = Math.max(0, Math.min(maxVal, v));
    const y = h - pad - ((clamped / maxVal) * (h - pad * 2));
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');

  const tempPts = toPoints(history.map((p) => p.tempC), 100);
  const loadPts = toPoints(history.map((p) => p.gpuLoadPct), 100);
  const areaPts = `0,${h} ${tempPts} ${w},${h}`;

  svg.innerHTML = `
    <defs>
      <linearGradient id="tempGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#22d3ee" stop-opacity="0.26" />
        <stop offset="100%" stop-color="#22d3ee" stop-opacity="0.0" />
      </linearGradient>
    </defs>
    <polygon fill="url(#tempGrad)" points="${areaPts}" />
    <polyline fill="none" stroke="#22d3ee" stroke-width="2" points="${tempPts}" />
    <polyline fill="none" stroke="#10b981" stroke-width="2" points="${loadPts}" />
  `;
}

function createAppRow(proc) {
  const row = document.createElement('div');
  row.className = 'row-item';

  const left = document.createElement('div');
  left.className = 'row-left';

  const title = document.createElement('span');
  title.className = 'row-title';
  title.textContent = cleanAppName(proc.name);

  const sub = document.createElement('span');
  sub.className = 'muted tabular';
  sub.textContent = formatRam(proc.ramMb);

  left.appendChild(title);
  left.appendChild(sub);

  const killBtn = document.createElement('button');
  killBtn.type = 'button';
  killBtn.className = 'btn-icon-danger';
  killBtn.title = `${cleanAppName(proc.name)} Kapat`;
  killBtn.setAttribute('aria-label', `${cleanAppName(proc.name)} Kapat`);
  killBtn.textContent = '✕';
  killBtn.addEventListener('click', () => {
    openConfirm(`${cleanAppName(proc.name)} uygulamasını kapatmak istediğinize emin misiniz?`, async () => {
      const res = await apiPost(`/api/processes/${proc.pid}/kill`);
      showToast(res.message);
    });
  });

  row.appendChild(left);
  row.appendChild(killBtn);
  return row;
}

function renderAppsModal(procs) {
  const container = $('appsModalList');
  const query = ($('appsSearchInput').value || '').trim().toLowerCase();
  container.innerHTML = '';
  const filtered = procs.filter((p) => !query || cleanAppName(p.name).toLowerCase().includes(query));
  if (filtered.length === 0) {
    container.innerHTML = '<div class="muted" style="text-align:center;padding:14px;">Eşleşen uygulama bulunamadı.</div>';
    return;
  }
  for (const proc of filtered) {
    container.appendChild(createAppRow(proc));
  }
}

function renderState(state) {
  currentState = state;
  const { snapshot, history, watchdog, logs } = state;
  if (!snapshot) return;

  $('hostTitle').textContent = snapshot.hostName || 'CLOUD-RIG';
  $('mockBadge').classList.toggle('hidden', !snapshot.mock);
  $('mockToggleBtn').classList.toggle('hidden', !snapshot.mock);

  if (snapshot.stream?.activeSession) {
    $('streamBadge').textContent = 'Aktif Akış';
    $('streamBadge').className = 'badge cyan';
  } else {
    $('streamBadge').textContent = 'Boşta';
    $('streamBadge').className = 'badge';
  }

  // GPU & CPU
  const gpu = snapshot.gpu || {};
  const cpu = snapshot.cpu || {};
  $('gpuName').textContent = gpu.name || 'NVIDIA GPU';
  $('uptimeText').textContent = formatUptime(snapshot.uptimeSec || 0);

  const tempVal = gpu.tempC ?? 0;
  $('gpuTemp').textContent = `${gpu.tempC ?? '--'} °C`;
  $('gpuTemp').className = `metric-value tabular ${tempVal >= 80 ? 'temp-hot' : tempVal >= 65 ? 'temp-warm' : 'temp-ok'}`;
  $('gpuPstate').textContent = `P-State ${gpu.pstate || '--'}`;

  $('gpuLoad').textContent = `${gpu.loadPct ?? 0}% / ${gpu.encoderPct ?? 0}%`;
  $('gpuLoadBar').style.width = `${Math.min(100, gpu.loadPct ?? 0)}%`;

  const vramUsedGb = ((gpu.vramUsedMb || 0) / 1024).toFixed(1);
  const vramTotalGb = ((gpu.vramTotalMb || 0) / 1024).toFixed(1);
  const vramPct = gpu.vramTotalMb ? Math.round((gpu.vramUsedMb / gpu.vramTotalMb) * 100) : 0;
  $('vramText').textContent = `${vramUsedGb} / ${vramTotalGb} GB`;
  $('vramBar').style.width = `${Math.min(100, vramPct)}%`;

  $('powerText').textContent = `${gpu.powerW ?? 0} W`;
  const ramUsedGb = ((cpu.ramUsedMb || 0) / 1024).toFixed(1);
  $('cpuRamSub').textContent = `CPU ${cpu.loadPct ?? 0}% • RAM ${ramUsedGb} GB`;
  $('fanText').textContent = `Fan ${gpu.fanPct ?? 0}%`;

  renderSparkline(history);

  // Network
  $('lanIpText').textContent = snapshot.network?.lanIp || '--';
  $('tsIpText').textContent = snapshot.network?.tailscaleIp
    ? `${snapshot.network.tailscaleIp} ${snapshot.network.tailscaleOnline ? '●' : '○'}`
    : 'Bağlı değil';
  $('macText').textContent = snapshot.network?.mac || '--';

  // Watchdog
  const svcs = snapshot.services || {};
  const detectedServerName = svcs.streaming?.serverName && svcs.streaming.serverName !== 'None'
    ? svcs.streaming.serverName
    : 'Apollo';
  if ($('restartStreamingBtn')) {
    $('restartStreamingBtn').textContent = `${detectedServerName} Yenile`;
  }

  if (watchdog) {
    $('idleMinutesSelect').value = String(watchdog.idleMinutes);
    $('toggleWatchdogBtn').textContent = watchdog.enabled ? 'Açık' : 'Kapalı';
    $('toggleWatchdogBtn').className = watchdog.enabled ? 'btn-sm btn-emerald' : 'btn-sm';

    $('toggleAutoHealBtn').textContent = detectedServerName;
    $('toggleAutoHealBtn').classList.toggle('active', Boolean(watchdog.autoHealStreaming));

    $('toggleAutoHealTsBtn').textContent = 'Tailscale';
    $('toggleAutoHealTsBtn').classList.toggle('active', Boolean(watchdog.autoHealTailscale));

    if (watchdog.caffeinate?.active) {
      $('watchdogCountdown').textContent = 'İndirme Modu';
      $('watchdogCountdown').className = 'badge cyan';
      $('caffeinateStatus').textContent = watchdog.caffeinate.indefinite
        ? 'Süresiz açık'
        : `Bitiş: ${new Date(watchdog.caffeinate.until).toLocaleTimeString('tr-TR')}`;
    } else {
      $('watchdogCountdown').textContent = formatCountdown(watchdog.remainingSec);
      $('watchdogCountdown').className = watchdog.enabled ? 'badge warn tabular' : 'badge';
      $('caffeinateStatus').textContent = 'Uykuyu engeller';
    }

    $('caffeinatePills').querySelectorAll('button').forEach((btn) => {
      const val = btn.dataset.caff;
      let active = false;
      if (!watchdog.caffeinate?.active && val === 'off') active = true;
      if (watchdog.caffeinate?.active && watchdog.caffeinate.indefinite && val === 'indefinite') active = true;
      if (watchdog.caffeinate?.active && !watchdog.caffeinate.indefinite && val === '2') active = true;
      btn.classList.toggle('active', active);
    });
  }

  // Services (compact 2x2)
  const svcDefs = [
    { key: 'streaming', label: detectedServerName, data: svcs.streaming, restartable: true },
    { key: 'tailscale', label: 'Tailscale', data: svcs.tailscale, restartable: true },
    { key: 'audio', label: 'Ses', data: svcs.audio, restartable: true },
    { key: 'openssh', label: 'OpenSSH', data: svcs.openssh, restartable: false }
  ];
  const servicesList = $('servicesList');
  servicesList.innerHTML = '';
  for (const s of svcDefs) {
    const running = Boolean(s.data?.running);
    const installed = Boolean(s.data?.installed);
    const item = document.createElement('div');
    item.className = 'row-item';
    item.innerHTML = `
      <div class="row-left">
        <span class="row-title"><span class="svc-dot ${running ? '' : 'down'}"></span>${s.label}</span>
        <span class="muted">${!installed ? 'Yok' : running ? 'Aktif' : 'Durdu'}</span>
      </div>
    `;
    if (s.restartable && installed) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-sm btn-ghost';
      btn.textContent = 'Yenile';
      btn.addEventListener('click', async () => {
        try {
          const res = await apiPost(`/api/services/${s.key}/restart`);
          showToast(res.message);
        } catch (err) {
          showToast(err.message);
        }
      });
      item.appendChild(btn);
    }
    servicesList.appendChild(item);
  }

  // Task Manager (Zero Scroll: Top 6 + Full Searchable Modal)
  const userProcs = (snapshot.processes || []).filter((p) => !p.protected);
  $('openAllAppsBtn').textContent = `Tümünü Gör (${userProcs.length})`;
  const appsGrid = $('appsGrid');
  appsGrid.innerHTML = '';
  for (const proc of userProcs.slice(0, 6)) {
    appsGrid.appendChild(createAppRow(proc));
  }
  if (!$('appsModalOverlay').classList.contains('hidden')) {
    renderAppsModal(userProcs);
  }

  // Recent 4 Logs (Zero Inner Scroll)
  const logsList = $('logsList');
  logsList.innerHTML = '';
  for (const entry of [...(logs || [])].reverse().slice(0, 4)) {
    const item = document.createElement('div');
    item.className = `log-item ${entry.level || 'info'}`;
    const time = new Date(entry.ts).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
    item.textContent = `[${time}] ${entry.message}`;
    logsList.appendChild(item);
  }

  // Power Plan, GitHub Repo & Smart Plug
  if (state.githubRepo && document.activeElement !== $('githubRepoInput')) {
    $('githubRepoInput').value = state.githubRepo;
  }
  if (snapshot.powerPlan) {
    $('powerPlanPills').querySelectorAll('button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.plan === snapshot.powerPlan);
    });
  }
  if (snapshot.network?.mac) {
    localStorage.setItem('rig_mac', snapshot.network.mac);
  }
  const sp = state.smartPlug;
  if (sp) {
    if (sp.enabled && sp.mode === 'webhook' && sp.webhookUrl) {
      localStorage.setItem('rig_plug_webhook', sp.webhookUrl);
    } else {
      localStorage.removeItem('rig_plug_webhook');
    }
    $('smartPlugBadge').textContent = sp.enabled ? (sp.mode === 'tuya_cloud' ? 'Tuya' : 'Webhook') : 'Kapalı';
    $('smartPlugBadge').className = sp.enabled ? 'badge ok' : 'badge';
    $('toggleSmartPlugBtn').textContent = sp.enabled ? 'Açık' : 'Kapalı';
    $('toggleSmartPlugBtn').className = sp.enabled ? 'btn-sm btn-emerald' : 'btn-sm';

    if (document.activeElement !== $('smartPlugModeSelect')) $('smartPlugModeSelect').value = sp.mode || 'webhook';
    if (document.activeElement !== $('smartPlugWebhookInput')) $('smartPlugWebhookInput').value = sp.webhookUrl || '';
    if (document.activeElement !== $('tuyaRegionSelect')) $('tuyaRegionSelect').value = sp.tuyaRegion || 'eu';
    if (document.activeElement !== $('tuyaAccessIdInput')) $('tuyaAccessIdInput').value = sp.tuyaAccessId || '';
    if (document.activeElement !== $('tuyaDeviceIdInput')) $('tuyaDeviceIdInput').value = sp.tuyaDeviceId || '';
    $('webhookFields').classList.toggle('hidden', sp.mode === 'tuya_cloud');
    $('tuyaFields').classList.toggle('hidden', sp.mode !== 'tuya_cloud');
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

// Event Listeners
$('numpad').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const key = btn.dataset.key;
  if (key === 'clear') {
    pinBuffer = pinBuffer.slice(0, -1);
    renderPinDisplay();
  } else if (key === 'enter') {
    submitLogin();
  } else if (pinBuffer.length < 12) {
    pinBuffer += key;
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
    $('appsModalOverlay').classList.add('hidden');
    closeConfirm();
  }
});

$('logoutBtn').addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  showLoginOverlay();
});

$('confirmCancelBtn').addEventListener('click', closeConfirm);
$('confirmOkBtn').addEventListener('click', async () => {
  const fn = pendingConfirmFn;
  closeConfirm();
  if (fn) {
    try {
      await fn();
    } catch (err) {
      showToast(err.message);
    }
  }
});

$('openAllAppsBtn').addEventListener('click', () => {
  $('appsSearchInput').value = '';
  const userProcs = (currentState?.snapshot?.processes || []).filter((p) => !p.protected);
  renderAppsModal(userProcs);
  $('appsModalOverlay').classList.remove('hidden');
});

$('closeAppsModalBtn').addEventListener('click', () => {
  $('appsModalOverlay').classList.add('hidden');
});

$('appsSearchInput').addEventListener('input', () => {
  const userProcs = (currentState?.snapshot?.processes || []).filter((p) => !p.protected);
  renderAppsModal(userProcs);
});

$('togglePlugConfigBtn').addEventListener('click', () => {
  $('smartPlugConfigPanel').classList.toggle('hidden');
});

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

document.querySelectorAll('[data-service]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    try {
      const res = await apiPost(`/api/services/${btn.dataset.service}/restart`);
      showToast(res.message);
    } catch (err) {
      showToast(err.message);
    }
  });
});

document.querySelectorAll('[data-launch-app]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    try {
      const res = await apiPost('/api/apps/launch', { app: btn.dataset.launchApp });
      showToast(res.message);
    } catch (err) {
      showToast(err.message);
    }
  });
});

$('terminateStreamBtn').addEventListener('click', () => {
  openConfirm('Aktif yayın oturumunu kesmek istiyor musunuz?', async () => {
    const res = await apiPost('/api/stream/terminate');
    showToast(res.message);
  });
});

$('powerPlanPills').addEventListener('click', async (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  try {
    const res = await apiPost('/api/power/plan', { plan: btn.dataset.plan });
    showToast(res.message);
    await loadInitialState();
  } catch (err) {
    showToast(err.message);
  }
});

$('toggleWatchdogBtn').addEventListener('click', async () => {
  const next = !(currentState?.watchdog?.enabled);
  try {
    await apiPost('/api/watchdog', { enabled: next });
    await loadInitialState();
  } catch (err) {
    showToast(err.message);
  }
});

$('idleMinutesSelect').addEventListener('change', async (e) => {
  try {
    await apiPost('/api/watchdog', { idleMinutes: Number(e.target.value) });
    await loadInitialState();
  } catch (err) {
    showToast(err.message);
  }
});

$('toggleAutoHealBtn').addEventListener('click', async () => {
  const next = !(currentState?.watchdog?.autoHealStreaming);
  try {
    await apiPost('/api/watchdog', { autoHealStreaming: next });
    await loadInitialState();
  } catch (err) {
    showToast(err.message);
  }
});

$('toggleAutoHealTsBtn').addEventListener('click', async () => {
  const next = !(currentState?.watchdog?.autoHealTailscale);
  try {
    await apiPost('/api/watchdog', { autoHealTailscale: next });
    await loadInitialState();
  } catch (err) {
    showToast(err.message);
  }
});

$('caffeinatePills').addEventListener('click', async (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const val = btn.dataset.caff;
  try {
    const payload = val === 'off'
      ? { mode: 'off' }
      : val === 'indefinite'
        ? { mode: 'indefinite' }
        : { hours: Number(val) };
    await apiPost('/api/caffeinate', payload);
    await loadInitialState();
  } catch (err) {
    showToast(err.message);
  }
});

$('smartPlugModeSelect').addEventListener('change', (e) => {
  const isTuya = e.target.value === 'tuya_cloud';
  $('webhookFields').classList.toggle('hidden', isTuya);
  $('tuyaFields').classList.toggle('hidden', !isTuya);
});

$('toggleSmartPlugBtn').addEventListener('click', async () => {
  const next = !(currentState?.smartPlug?.enabled);
  try {
    await apiPost('/api/smartplug', { enabled: next });
    await loadInitialState();
    showToast(next ? 'Akıllı priz açıldı.' : 'Akıllı priz kapatıldı.');
  } catch (err) {
    showToast(err.message);
  }
});

$('saveSmartPlugBtn').addEventListener('click', async () => {
  try {
    await apiPost('/api/smartplug', {
      mode: $('smartPlugModeSelect').value,
      webhookUrl: $('smartPlugWebhookInput').value.trim(),
      tuyaRegion: $('tuyaRegionSelect').value,
      tuyaAccessId: $('tuyaAccessIdInput').value.trim(),
      tuyaAccessSecret: $('tuyaAccessSecretInput').value.trim(),
      tuyaDeviceId: $('tuyaDeviceIdInput').value.trim()
    });
    $('tuyaAccessSecretInput').value = '';
    $('smartPlugConfigPanel').classList.add('hidden');
    await loadInitialState();
    showToast('Akıllı priz ayarları kaydedildi.');
  } catch (err) {
    showToast(err.message);
  }
});

document.querySelectorAll('[data-plug-action]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const act = btn.dataset.plugAction;
    const labels = {
      on: 'Akıllı prizi AÇMAK istiyor musunuz?',
      off: 'UYARI: Akıllı prizi KAPATMAK PC elektriğini aniden keser. Emin misiniz?',
      cycle: 'Akıllı prizi 10 saniye kapatıp yeniden açmak (Hard Reset) istiyor musunuz?'
    };
    openConfirm(labels[act], async () => {
      const res = await apiPost('/api/smartplug/action', { action: act });
      showToast(res.message);
    });
  });
});

$('selfUpdateBtn').addEventListener('click', () => {
  const repo = $('githubRepoInput').value.trim();
  if (!repo) {
    showToast('GitHub repo adını girin (ör. bgencses-ship-it/cloud-rig).');
    return;
  }
  openConfirm(`${repo} üzerinden en güncel sürümü indirip paneli yenilemek istiyor musunuz?`, async () => {
    const res = await apiPost('/api/system/update', { githubRepo: repo });
    showToast(res.message);
    setTimeout(() => window.location.reload(), 4000);
  });
});

$('mockToggleBtn').addEventListener('click', async () => {
  try {
    const res = await apiPost('/api/mock/toggle-stream');
    showToast(res.active ? 'Simülasyon akışı başlatıldı.' : 'Simülasyon akışı durduruldu.');
    await loadInitialState();
  } catch (err) {
    showToast(err.message);
  }
});

const copyText = (text, label) => {
  if (!text || text === '--') return;
  navigator.clipboard?.writeText(text.split(' ')[0]).then(() => showToast(`${label} kopyalandı.`));
};
$('copyLanBtn').addEventListener('click', () => copyText($('lanIpText').textContent, 'LAN IP'));
$('copyTsBtn').addEventListener('click', () => copyText($('tsIpText').textContent, 'Tailscale IP'));
$('copyMacBtn').addEventListener('click', () => copyText($('macText').textContent, 'MAC Adresi'));
$('offlineCopyMacBtn').addEventListener('click', () => copyText($('offlineMacText').textContent, 'MAC Adresi'));

$('offlinePlugWakeBtn').addEventListener('click', async () => {
  const url = localStorage.getItem('rig_plug_webhook');
  if (!url) return;
  try {
    await fetch(url, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'on', source: 'cloud-rig-pwa-offline' })
    });
    showToast('Akıllı priz açma sinyali gönderildi.');
  } catch {
    showToast('Webhook isteği gönderilemedi.');
  }
});

$('offlineRetryBtn').addEventListener('click', () => window.location.reload());

$('navTabs').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const tab = btn.dataset.tab;
  $('navTabs').querySelectorAll('.nav-tab').forEach((t) => t.classList.toggle('active', t === btn));
  document.querySelectorAll('#dashboard [data-section]').forEach((sec) => {
    sec.classList.toggle('hidden', tab !== 'all' && sec.dataset.section !== tab);
  });
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

// Boot
(async function init() {
  try {
    const res = await fetch('/api/auth/me');
    const data = await res.json();
    if (data.authenticated) {
      $('loginOverlay').classList.add('hidden');
      $('offlineOverlay').classList.add('hidden');
      $('dashboard').classList.remove('hidden');
      $('navTabs').classList.remove('hidden');
      $('logoutBtn').classList.remove('hidden');
      await loadInitialState();
      connectSse();
    } else {
      showLoginOverlay();
    }
  } catch {
    showOfflineOverlay();
  }
})();
