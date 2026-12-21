import { EventEmitter } from 'node:events';

const MAX_HISTORY = 60;

/**
 * Periodically polls platform telemetry and keeps a 60-point ring buffer.
 */
export function createTelemetryCollector(platform, { pollIntervalMs = 2000 } = {}) {
  const emitter = new EventEmitter();
  const history = [];
  let latest = null;
  let timer = null;
  let polling = false;

  async function sample() {
    if (polling) return latest;
    polling = true;
    try {
      const snapshot = await platform.collectSnapshot();
      latest = snapshot;
      history.push({
        ts: snapshot.ts,
        tempC: snapshot.gpu?.tempC ?? 0,
        gpuLoadPct: snapshot.gpu?.loadPct ?? 0,
        encoderPct: snapshot.gpu?.encoderPct ?? 0,
        powerW: snapshot.gpu?.powerW ?? 0,
        cpuLoadPct: snapshot.cpu?.loadPct ?? 0
      });
      if (history.length > MAX_HISTORY) {
        history.shift();
      }
      emitter.emit('update', { snapshot, history: [...history] });
      return snapshot;
    } finally {
      polling = false;
    }
  }

  function start() {
    if (timer) return;
    timer = setInterval(() => {
      sample().catch(() => {});
    }, pollIntervalMs);
    timer.unref?.();
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  return {
    start,
    stop,
    sample,
    getLatest: () => latest,
    getHistory: () => [...history],
    onUpdate: (fn) => {
      emitter.on('update', fn);
      return () => emitter.off('update', fn);
    }
  };
}
