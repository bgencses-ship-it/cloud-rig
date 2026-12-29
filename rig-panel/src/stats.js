import fs from 'node:fs';
import path from 'node:path';

const TL_PER_KWH = 3.2;
const SYSTEM_BASE_W = 65;
const MAX_DAYS = 30;
const SAVE_INTERVAL_MS = 60000;

function formatLocalDateKey(nowMs = Date.now()) {
  const d = new Date(nowMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDayLabel(dateKey) {
  const parts = String(dateKey).split('-');
  if (parts.length !== 3) return dateKey;
  return `${parts[2]}.${parts[1]}`;
}

function roundNum(val, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round((Number(val) || 0) * factor) / factor;
}

export function createStatsTracker({ configPath, isMock = false } = {}) {
  const statsPath = !isMock && configPath
    ? path.join(path.dirname(configPath), 'stats.json')
    : null;

  let data = { days: {} };
  let lastTickMs = null;
  let lastSavedMs = 0;
  let dirty = false;

  if (statsPath && fs.existsSync(statsPath)) {
    try {
      const raw = fs.readFileSync(statsPath, 'utf8').replace(/^\uFEFF/, '');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.days === 'object' && parsed.days !== null) {
        data = { days: parsed.days };
      }
    } catch {
      data = { days: {} };
    }
  }

  function pruneOldDays(nowMs = Date.now()) {
    const cutoffMs = nowMs - MAX_DAYS * 86400 * 1000;
    const cutoffKey = formatLocalDateKey(cutoffMs);
    for (const key of Object.keys(data.days)) {
      if (key < cutoffKey) {
        delete data.days[key];
      }
    }
  }

  function flush(force = false) {
    if (!statsPath || (!dirty && !force)) return;
    try {
      const dir = path.dirname(statsPath);
      fs.mkdirSync(dir, { recursive: true });
      const tmpPath = `${statsPath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
      fs.renameSync(tmpPath, statsPath);
      dirty = false;
      lastSavedMs = Date.now();
    } catch {
      // ignore non-fatal stats write failures
    }
  }

  function ensureDay(key) {
    if (!data.days[key]) {
      data.days[key] = {
        gamingSec: 0,
        activeSec: 0,
        whTotal: 0,
        peakTempC: 0,
        peakPowerW: 0
      };
    }
    return data.days[key];
  }

  function record(snapshot, nowMs = Date.now()) {
    if (!snapshot) return;
    const deltaSec = lastTickMs === null
      ? 2
      : Math.max(1, Math.min(15, Math.round((nowMs - lastTickMs) / 1000)));
    lastTickMs = nowMs;

    const key = formatLocalDateKey(nowMs);
    const day = ensureDay(key);
    day.activeSec += deltaSec;

    const gaming = Boolean(
      snapshot?.stream?.activeSession ||
      (snapshot?.gpu?.encoderPct ?? 0) >= 5 ||
      (snapshot?.gpu?.loadPct ?? 0) >= 35
    );
    if (gaming) {
      day.gamingSec += deltaSec;
    }

    const gpuPower = Math.max(0, Number(snapshot?.gpu?.powerW || 0));
    const totalWatts = gpuPower + SYSTEM_BASE_W;
    day.whTotal += (totalWatts * deltaSec) / 3600;

    const tempC = Number(snapshot?.gpu?.tempC || 0);
    if (tempC > day.peakTempC) day.peakTempC = tempC;
    if (gpuPower > day.peakPowerW) day.peakPowerW = gpuPower;

    dirty = true;
    pruneOldDays(nowMs);

    if (statsPath && nowMs - lastSavedMs >= SAVE_INTERVAL_MS) {
      flush();
    }
  }

  function toDaySummary(key, raw) {
    const rec = raw || { gamingSec: 0, activeSec: 0, whTotal: 0, peakTempC: 0, peakPowerW: 0 };
    const kwh = rec.whTotal / 1000;
    return {
      date: key,
      label: formatDayLabel(key),
      gamingSec: Math.round(rec.gamingSec || 0),
      activeSec: Math.round(rec.activeSec || 0),
      kwh: roundNum(kwh, 2),
      estimatedTl: roundNum(kwh * TL_PER_KWH, 1),
      peakTempC: Math.round(rec.peakTempC || 0),
      peakPowerW: Math.round(rec.peakPowerW || 0)
    };
  }

  function getSummary(nowMs = Date.now()) {
    const todayKey = formatLocalDateKey(nowMs);
    const today = toDaySummary(todayKey, data.days[todayKey]);

    const last7Days = [];
    let weekGamingSec = 0;
    let weekActiveSec = 0;
    let weekWh = 0;
    let weekPeakTempC = 0;
    let weekPeakPowerW = 0;

    for (let i = 6; i >= 0; i -= 1) {
      const dayKey = formatLocalDateKey(nowMs - i * 86400 * 1000);
      const raw = data.days[dayKey];
      const summary = toDaySummary(dayKey, raw);
      last7Days.push(summary);
      weekGamingSec += summary.gamingSec;
      weekActiveSec += summary.activeSec;
      weekWh += raw?.whTotal || 0;
      if (summary.peakTempC > weekPeakTempC) weekPeakTempC = summary.peakTempC;
      if (summary.peakPowerW > weekPeakPowerW) weekPeakPowerW = summary.peakPowerW;
    }

    const weekKwh = weekWh / 1000;
    return {
      today,
      last7Days,
      weekTotals: {
        gamingSec: weekGamingSec,
        activeSec: weekActiveSec,
        kwh: roundNum(weekKwh, 2),
        estimatedTl: roundNum(weekKwh * TL_PER_KWH, 1),
        peakTempC: weekPeakTempC,
        peakPowerW: weekPeakPowerW
      },
      tlPerKwh: TL_PER_KWH
    };
  }

  return {
    record,
    getSummary,
    flush
  };
}
