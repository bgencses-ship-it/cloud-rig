import { saveConfig } from './config.js';

/**
 * Zero-dependency push notification manager supporting ntfy.sh (no account needed)
 * and Telegram Bot API, with built-in per-event cooldown protection.
 */
export function createNotifier({ getConfig, configPath, isMock = false }) {
  const lastSentByKey = new Map();

  function getPublicConfig() {
    const n = getConfig().notifications || {};
    return {
      enabled: Boolean(n.enabled),
      mode: n.mode === 'telegram' ? 'telegram' : 'ntfy',
      ntfyUrl: n.ntfyUrl || 'https://ntfy.sh',
      ntfyTopic: n.ntfyTopic || '',
      hasTelegramToken: Boolean(n.telegramBotToken),
      telegramChatId: n.telegramChatId || '',
      gpuTempThreshold: Number(n.gpuTempThreshold) || 84
    };
  }

  function updateConfig(patch = {}) {
    const cfg = getConfig();
    const current = cfg.notifications || {};
    const threshold = patch.gpuTempThreshold !== undefined
      ? Math.max(65, Math.min(95, Math.round(Number(patch.gpuTempThreshold) || 84)))
      : (Number(current.gpuTempThreshold) || 84);

    const next = {
      ...current,
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : Boolean(current.enabled),
      mode: patch.mode === 'telegram' ? 'telegram' : (patch.mode === 'ntfy' ? 'ntfy' : (current.mode || 'ntfy')),
      ntfyUrl: patch.ntfyUrl !== undefined ? String(patch.ntfyUrl).trim().replace(/\/+$/, '') || 'https://ntfy.sh' : (current.ntfyUrl || 'https://ntfy.sh'),
      ntfyTopic: patch.ntfyTopic !== undefined ? String(patch.ntfyTopic).trim() : (current.ntfyTopic || ''),
      telegramBotToken: patch.telegramBotToken !== undefined && patch.telegramBotToken !== '' ? String(patch.telegramBotToken).trim() : (current.telegramBotToken || ''),
      telegramChatId: patch.telegramChatId !== undefined ? String(patch.telegramChatId).trim() : (current.telegramChatId || ''),
      gpuTempThreshold: threshold
    };
    cfg.notifications = next;
    saveConfig(configPath, cfg);
    return getPublicConfig();
  }

  async function send(title, message, { key = null, cooldownMs = 0, priority = 'default', force = false } = {}) {
    const n = getConfig().notifications || {};
    if (!force && !n.enabled) {
      return { ok: false, skipped: true, reason: 'disabled' };
    }

    const now = Date.now();
    if (!force && key && cooldownMs > 0) {
      const prev = lastSentByKey.get(key) || 0;
      if (now - prev < cooldownMs) {
        return { ok: false, skipped: true, reason: 'cooldown' };
      }
    }

    if (isMock) {
      if (key) lastSentByKey.set(key, now);
      return { ok: true, simulated: true, message: `Bildirim gönderildi (Simülasyon): ${title}` };
    }

    if (n.mode === 'telegram') {
      if (!n.telegramBotToken || !n.telegramChatId) {
        throw new Error('Telegram Bot Token ve Chat ID gerekli.');
      }
      const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(n.telegramBotToken)}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: n.telegramChatId,
          text: `⚡ ${title}\n${message}`
        }),
        signal: AbortSignal.timeout(6000)
      });
      if (!res.ok) {
        throw new Error(`Telegram HTTP ${res.status}`);
      }
      if (key) lastSentByKey.set(key, now);
      return { ok: true, message: 'Telegram bildirimi gönderildi.' };
    }

    // Default: ntfy.sh
    if (!n.ntfyTopic) {
      throw new Error('ntfy konu adı (topic) tanımlı değil.');
    }
    const base = (n.ntfyUrl || 'https://ntfy.sh').replace(/\/+$/, '');
    const res = await fetch(`${base}/${encodeURIComponent(n.ntfyTopic)}`, {
      method: 'POST',
      headers: {
        Title: title,
        Priority: priority,
        Tags: 'desktop_computer'
      },
      body: String(message || ''),
      signal: AbortSignal.timeout(6000)
    });
    if (!res.ok) {
      throw new Error(`ntfy HTTP ${res.status}`);
    }
    if (key) lastSentByKey.set(key, now);
    return { ok: true, message: 'iPhone bildirimi (ntfy) gönderildi.' };
  }

  return {
    getPublicConfig,
    updateConfig,
    send
  };
}
