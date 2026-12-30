import { saveConfig } from './config.js';

const MAX_LOGS = 100;
const AUTO_HEAL_WINDOW_MS = 15 * 60 * 1000;
const MAX_HEALS_IN_WINDOW = 3;

/**
 * Manages idle auto-sleep, Caffeinate (download mode), and Apollo/Sunshine auto-healing.
 */
export function createWatchdog({
  getConfig,
  configPath,
  onSleep,
  onDownloadShutdown,
  onRestartStreaming,
  onRestartTailscale,
  onApplyGameProfile,
  onNotify
}) {
  let idleSeconds = 0;
  let lastTickMs = null;
  let caffeinateUntil = null;
  let caffeinateIndefinite = false;
  let downloadShutdownEnabled = false;
  let sawActiveDownload = false;
  let lowSpeedSeconds = 0;
  let consecutiveStreamDown = 0;
  let consecutiveTsDown = 0;
  let healTimestamps = [];
  let tsHealTimestamps = [];
  let activeAutoProfile = null;
  let gamingHoldSec = 0;
  let idleHoldSec = 0;
  let sessionGamingSec = 0;
  let sessionPeakTempC = 0;
  let sessionWh = 0;
  let sessionIdleSec = 0;
  const logs = [];

  function addLog(level, message, ts = Date.now()) {
    logs.push({ ts, level, message });
    if (logs.length > MAX_LOGS) {
      logs.shift();
    }
  }

  addLog('info', 'Watchdog servisi başlatıldı.');

  function setCaffeinate({ mode, hours } = {}, nowMs = Date.now()) {
    if (mode === 'off' || hours === 0) {
      caffeinateUntil = null;
      caffeinateIndefinite = false;
      addLog('info', 'İndirme Modu (Caffeinate) kapatıldı.', nowMs);
      return getState(nowMs);
    }
    if (mode === 'indefinite' || hours === 'indefinite') {
      caffeinateUntil = null;
      caffeinateIndefinite = true;
      idleSeconds = 0;
      addLog('info', 'İndirme Modu süresiz olarak etkinleştirildi.', nowMs);
      return getState(nowMs);
    }
    const hrs = Number(hours);
    if (!Number.isFinite(hrs) || hrs <= 0 || hrs > 24) {
      throw new Error('Geçersiz Caffeinate süresi (1-24 saat arası veya süresiz olmalı).');
    }
    caffeinateIndefinite = false;
    caffeinateUntil = nowMs + Math.round(hrs * 3600 * 1000);
    idleSeconds = 0;
    addLog('info', `İndirme Modu ${hrs} saat boyunca etkinleştirildi.`, nowMs);
    return getState(nowMs);
  }

  function setDownloadAutoShutdown(enabled, nowMs = Date.now()) {
    downloadShutdownEnabled = Boolean(enabled);
    sawActiveDownload = false;
    lowSpeedSeconds = 0;
    if (downloadShutdownEnabled) {
      caffeinateIndefinite = true;
      caffeinateUntil = null;
      idleSeconds = 0;
      addLog('info', 'İndirme Bitince Otomatik Kapat + Priz Kes etkinleştirildi.', nowMs);
    } else {
      addLog('info', 'İndirme Bitince Otomatik Kapat kapatıldı.', nowMs);
    }
    return getState(nowMs);
  }

  function updateSettings({ enabled, idleMinutes, autoHealStreaming, autoHealTailscale, autoGameProfile } = {}) {
    const cfg = getConfig();
    if (typeof enabled === 'boolean') {
      cfg.watchdog.enabled = enabled;
      if (!enabled) idleSeconds = 0;
    }
    if (idleMinutes !== undefined) {
      const mins = Number(idleMinutes);
      if (!Number.isFinite(mins) || mins < 5 || mins > 240) {
        throw new Error('Boşta uyku süresi 5 ile 240 dakika arasında olmalıdır.');
      }
      cfg.watchdog.idleMinutes = Math.round(mins);
    }
    if (typeof autoHealStreaming === 'boolean') {
      cfg.watchdog.autoHealStreaming = autoHealStreaming;
    }
    if (typeof autoHealTailscale === 'boolean') {
      cfg.watchdog.autoHealTailscale = autoHealTailscale;
    }
    if (typeof autoGameProfile === 'boolean') {
      cfg.watchdog.autoGameProfile = autoGameProfile;
      activeAutoProfile = null;
      gamingHoldSec = 0;
      idleHoldSec = 0;
    }
    saveConfig(configPath, cfg);
    addLog('info', `Watchdog güncellendi: Oto-Uyku=${cfg.watchdog.enabled ? `${cfg.watchdog.idleMinutes}dk` : 'Kapalı'}, Oto-Kurtarma=${cfg.watchdog.autoHealStreaming ? 'Açık' : 'Kapalı'}, Tailscale=${cfg.watchdog.autoHealTailscale ? 'Açık' : 'Kapalı'}`);
    return getState();
  }

  function setAutoGameProfile(enabled, nowMs = Date.now()) {
    const cfg = getConfig();
    cfg.watchdog.autoGameProfile = Boolean(enabled);
    activeAutoProfile = null;
    gamingHoldSec = 0;
    idleHoldSec = 0;
    saveConfig(configPath, cfg);
    addLog(
      'info',
      cfg.watchdog.autoGameProfile
        ? 'Oyun Bazlı Otomatik Mod açıldı (Oyunda Performans+165W, Boşta Dengeli+100W).'
        : 'Oyun Bazlı Otomatik Mod kapatıldı.',
      nowMs
    );
    return getState(nowMs);
  }

  function isCaffeinated(nowMs = Date.now()) {
    if (caffeinateIndefinite) return true;
    if (caffeinateUntil && nowMs < caffeinateUntil) return true;
    if (caffeinateUntil && nowMs >= caffeinateUntil) {
      caffeinateUntil = null;
      addLog('info', 'İndirme Modu süresi doldu, normal uyku sayacı devam ediyor.', nowMs);
    }
    return false;
  }

  async function evaluate(snapshot, nowMs = Date.now()) {
    const cfg = getConfig();
    const deltaSec = lastTickMs === null ? 2 : Math.max(1, Math.round((nowMs - lastTickMs) / 1000));
    lastTickMs = nowMs;

    const busy = Boolean(
      snapshot?.stream?.activeSession ||
      (snapshot?.gpu?.encoderPct ?? 0) >= 5 ||
      (snapshot?.gpu?.loadPct ?? 0) >= 25
    );

    const caffeinated = isCaffeinated(nowMs);

    if (busy || caffeinated || !cfg.watchdog.enabled) {
      idleSeconds = 0;
    } else {
      idleSeconds += deltaSec;
      const thresholdSec = cfg.watchdog.idleMinutes * 60;
      if (idleSeconds >= thresholdSec) {
        idleSeconds = 0;
        addLog('warn', `Rig ${cfg.watchdog.idleMinutes} dakika boşta kaldı; otomatik uyku tetikleniyor.`, nowMs);
        if (onNotify) {
          onNotify('idle_sleep', 'Otomatik Uyku', `Safak-PC ${cfg.watchdog.idleMinutes} dk boşta kaldı, uyku moduna alınıyor.`, 60000).catch(() => {});
        }
        if (onSleep) {
          await onSleep();
        }
      }
    }

    // Download-done auto shutdown + smart plug off
    if (downloadShutdownEnabled) {
      const downMBs = Number(snapshot?.network?.downMBs ?? 0);
      if (downMBs >= 1.5) {
        sawActiveDownload = true;
        lowSpeedSeconds = 0;
      } else if (!busy) {
        lowSpeedSeconds += deltaSec;
        const waitTargetSec = sawActiveDownload ? 180 : 300;
        if (lowSpeedSeconds >= waitTargetSec) {
          downloadShutdownEnabled = false;
          sawActiveDownload = false;
          lowSpeedSeconds = 0;
          caffeinateIndefinite = false;
          addLog('warn', 'İndirme tamamlandı; bilgisayar ve akıllı priz otomatik kapatılıyor.', nowMs);
          if (onNotify) {
            await onNotify('dl_done', 'İndirme Tamamlandı', 'Ağ trafiği durdu. Safak-PC ve Priz 2 otomatik kapatılıyor.', 60000, 'high').catch(() => {});
          }
          if (onDownloadShutdown) {
            await onDownloadShutdown();
          }
        }
      } else {
        lowSpeedSeconds = 0;
      }
    }

    // GPU temperature alert notification
    const tempThreshold = Number(cfg.notifications?.gpuTempThreshold) || 84;
    const gpuTemp = Number(snapshot?.gpu?.tempC ?? 0);
    if (gpuTemp >= tempThreshold && onNotify) {
      onNotify('gpu_temp', 'GPU Sıcaklık Uyarısı', `${snapshot?.gpu?.name || 'GPU'} ${gpuTemp}°C seviyesine ulaştı!`, 10 * 60 * 1000, 'high').catch(() => {});
    }

    // Low disk space alert (< 30 GB)
    if (onNotify) {
      for (const d of (snapshot?.disks || [])) {
        if (d && d.drive && Number(d.freeGb) > 0 && Number(d.freeGb) < 30) {
          onNotify(
            `low_disk_${d.drive}`,
            'Düşük Disk Alanı',
            `${d.drive} sürücüsünde yalnızca ${d.freeGb} GB boş yer kaldı.`,
            6 * 3600 * 1000,
            'high'
          ).catch(() => {});
        }
      }
    }

    // Gaming session end summary notification
    const isGamingSession = Boolean(
      snapshot?.stream?.activeSession ||
      (snapshot?.gpu?.encoderPct ?? 0) >= 5 ||
      (snapshot?.gpu?.loadPct ?? 0) >= 35
    );
    if (isGamingSession) {
      sessionGamingSec += deltaSec;
      sessionIdleSec = 0;
      if (gpuTemp > sessionPeakTempC) sessionPeakTempC = gpuTemp;
      const w = Math.max(0, Number(snapshot?.gpu?.powerW || 0)) + 65;
      sessionWh += (w * deltaSec) / 3600;
    } else if (sessionGamingSec > 0) {
      sessionIdleSec += deltaSec;
      if (sessionIdleSec >= 60) {
        if (sessionGamingSec >= 300) {
          const h = Math.floor(sessionGamingSec / 3600);
          const m = Math.floor((sessionGamingSec % 3600) / 60);
          const kwh = (sessionWh / 1000).toFixed(2);
          const tl = ((sessionWh / 1000) * 3.2).toFixed(1);
          const summaryMsg = `Oturum bitti: ${h}s ${m}dk • Peak ${sessionPeakTempC}°C • ~${kwh} kWh (${tl} TL)`;
          addLog('info', summaryMsg, nowMs);
          if (onNotify) {
            onNotify('session_summary', 'Oyun Oturumu Bitti', summaryMsg, 60000).catch(() => {});
          }
        }
        sessionGamingSec = 0;
        sessionPeakTempC = 0;
        sessionWh = 0;
        sessionIdleSec = 0;
      }
    }

    // Auto-heal streaming service if installed and down for 2 consecutive ticks
    const streamSvc = snapshot?.services?.streaming;
    if (cfg.watchdog.autoHealStreaming && streamSvc?.installed) {
      if (!streamSvc.running) {
        consecutiveStreamDown += 1;
        if (consecutiveStreamDown >= 2) {
          healTimestamps = healTimestamps.filter((ts) => nowMs - ts < AUTO_HEAL_WINDOW_MS);
          if (healTimestamps.length < MAX_HEALS_IN_WINDOW) {
            healTimestamps.push(nowMs);
            consecutiveStreamDown = 0;
            addLog('warn', `${streamSvc.serverName} servisi durmuş görünüyor; otomatik kurtarma başlatılıyor.`, nowMs);
            if (onRestartStreaming) {
              try {
                await onRestartStreaming();
                addLog('info', `${streamSvc.serverName} otomatik olarak yeniden başlatıldı.`, nowMs);
                if (onNotify) {
                  onNotify('heal_stream', 'Servis Kurtarıldı', `${streamSvc.serverName} otomatik yeniden başlatıldı.`, 5 * 60 * 1000).catch(() => {});
                }
              } catch (err) {
                addLog('error', `${streamSvc.serverName} kurtarma başarısız: ${err.message}`, nowMs);
              }
            }
          } else if (consecutiveStreamDown === 2) {
            addLog('error', `${streamSvc.serverName} son 15 dakikada 3 kez yeniden başlatıldı; döngüyü önlemek için duraklatıldı.`, nowMs);
          }
        }
      } else {
        consecutiveStreamDown = 0;
      }
    } else {
      consecutiveStreamDown = 0;
    }

    // Auto-heal Tailscale if installed and down for 2 consecutive ticks
    const tsSvc = snapshot?.services?.tailscale;
    if (cfg.watchdog.autoHealTailscale !== false && tsSvc?.installed) {
      if (!tsSvc.running) {
        consecutiveTsDown += 1;
        if (consecutiveTsDown >= 2) {
          tsHealTimestamps = tsHealTimestamps.filter((ts) => nowMs - ts < AUTO_HEAL_WINDOW_MS);
          if (tsHealTimestamps.length < MAX_HEALS_IN_WINDOW) {
            tsHealTimestamps.push(nowMs);
            consecutiveTsDown = 0;
            addLog('warn', 'Tailscale servisi durmuş görünüyor; otomatik kurtarma başlatılıyor.', nowMs);
            if (onRestartTailscale) {
              try {
                await onRestartTailscale();
                addLog('info', 'Tailscale otomatik olarak yeniden başlatıldı.', nowMs);
              } catch (err) {
                addLog('error', `Tailscale kurtarma başarısız: ${err.message}`, nowMs);
              }
            }
          }
        }
      } else {
        consecutiveTsDown = 0;
      }
    } else {
      consecutiveTsDown = 0;
    }

    // Auto Game Profile (Gaming -> Performance + 165W, Idle -> Balanced + 100W)
    if (cfg.watchdog.autoGameProfile) {
      const isGaming = Boolean(
        snapshot?.stream?.activeSession ||
        (snapshot?.gpu?.encoderPct ?? 0) >= 5 ||
        (snapshot?.gpu?.loadPct ?? 0) >= 35
      );
      if (isGaming) {
        gamingHoldSec += deltaSec;
        idleHoldSec = 0;
        if (gamingHoldSec >= 8 && activeAutoProfile !== 'gaming') {
          activeAutoProfile = 'gaming';
          try {
            await onApplyGameProfile?.('gaming');
            addLog('info', 'Oyun algılandı: Performans + 165W profiline geçildi.', nowMs);
          } catch (err) {
            addLog('warn', `Otomatik oyun profili hatası: ${err.message}`, nowMs);
          }
        }
      } else {
        idleHoldSec += deltaSec;
        gamingHoldSec = 0;
        if (idleHoldSec >= 120 && activeAutoProfile !== 'idle') {
          activeAutoProfile = 'idle';
          try {
            await onApplyGameProfile?.('idle');
            addLog('info', 'Sistem boşta: Dengeli + 100W sessiz profiline geçildi.', nowMs);
          } catch (err) {
            addLog('warn', `Otomatik boşta profili hatası: ${err.message}`, nowMs);
          }
        }
      }
    } else {
      activeAutoProfile = null;
      gamingHoldSec = 0;
      idleHoldSec = 0;
    }

    return getState(nowMs);
  }

  function getState(nowMs = Date.now()) {
    const cfg = getConfig();
    const caffeinated = isCaffeinated(nowMs);
    const thresholdSec = cfg.watchdog.idleMinutes * 60;
    const remainingSec = cfg.watchdog.enabled && !caffeinated
      ? Math.max(0, thresholdSec - idleSeconds)
      : null;

    const dlWaitTarget = sawActiveDownload ? 180 : 300;
    return {
      enabled: cfg.watchdog.enabled,
      idleMinutes: cfg.watchdog.idleMinutes,
      autoHealStreaming: cfg.watchdog.autoHealStreaming,
      autoHealTailscale: cfg.watchdog.autoHealTailscale !== false,
      autoGameProfile: Boolean(cfg.watchdog.autoGameProfile),
      activeAutoProfile,
      idleSeconds,
      remainingSec,
      caffeinate: {
        active: caffeinated,
        indefinite: caffeinateIndefinite,
        until: caffeinateUntil
      },
      downloadShutdown: {
        enabled: downloadShutdownEnabled,
        sawActiveDownload,
        lowSpeedSeconds,
        remainingSec: downloadShutdownEnabled ? Math.max(0, dlWaitTarget - lowSpeedSeconds) : null
      }
    };
  }

  return {
    evaluate,
    setCaffeinate,
    setDownloadAutoShutdown,
    setAutoGameProfile,
    updateSettings,
    getState,
    addLog,
    getLogs: () => [...logs]
  };
}
