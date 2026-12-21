import crypto from 'node:crypto';
import { saveConfig } from './config.js';

const TUYA_ENDPOINTS = {
  eu: 'https://openapi.tuyaeu.com',
  eu_west: 'https://openapi-weaz.tuyaeu.com',
  us: 'https://openapi.tuyaus.com',
  cn: 'https://openapi.tuyacn.com',
  in: 'https://openapi.tuyain.com'
};

/**
 * Signs a Tuya Cloud OpenAPI v2.0 request using HMAC-SHA256.
 */
export function signTuyaRequest({
  accessId,
  accessSecret,
  method,
  pathWithQuery,
  body = '',
  timestamp = String(Date.now()),
  nonce = '',
  accessToken = ''
}) {
  const contentHash = crypto.createHash('sha256').update(body).digest('hex');
  const stringToSign = [method.toUpperCase(), contentHash, '', pathWithQuery].join('\n');
  const signStr = accessToken
    ? `${accessId}${accessToken}${timestamp}${nonce}${stringToSign}`
    : `${accessId}${timestamp}${nonce}${stringToSign}`;

  const sign = crypto
    .createHmac('sha256', accessSecret)
    .update(signStr)
    .digest('hex')
    .toUpperCase();

  return { sign, timestamp, nonce };
}

async function fetchTuyaToken(cfg) {
  const baseUrl = TUYA_ENDPOINTS[cfg.tuyaRegion || 'eu'] || TUYA_ENDPOINTS.eu;
  const pathWithQuery = '/v1.0/token?grant_type=1';
  const { sign, timestamp } = signTuyaRequest({
    accessId: cfg.tuyaAccessId,
    accessSecret: cfg.tuyaAccessSecret,
    method: 'GET',
    pathWithQuery
  });

  const res = await fetch(`${baseUrl}${pathWithQuery}`, {
    method: 'GET',
    headers: {
      client_id: cfg.tuyaAccessId,
      sign,
      t: timestamp,
      sign_method: 'HMAC-SHA256'
    }
  });
  const data = await res.json();
  if (!data.success || !data.result?.access_token) {
    throw new Error(data.msg || 'Tuya token alinamadi.');
  }
  return data.result.access_token;
}

async function sendTuyaCommands(cfg, commands) {
  const baseUrl = TUYA_ENDPOINTS[cfg.tuyaRegion || 'eu'] || TUYA_ENDPOINTS.eu;
  const token = await fetchTuyaToken(cfg);
  const pathWithQuery = `/v1.0/iot-03/devices/${encodeURIComponent(cfg.tuyaDeviceId)}/commands`;
  const body = JSON.stringify({ commands });
  const { sign, timestamp } = signTuyaRequest({
    accessId: cfg.tuyaAccessId,
    accessSecret: cfg.tuyaAccessSecret,
    method: 'POST',
    pathWithQuery,
    body,
    accessToken: token
  });

  const res = await fetch(`${baseUrl}${pathWithQuery}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      client_id: cfg.tuyaAccessId,
      access_token: token,
      sign,
      t: timestamp,
      sign_method: 'HMAC-SHA256'
    },
    body
  });
  const data = await res.json();
  if (!data.success) {
    throw new Error(data.msg || 'Tuya komutu basarisiz.');
  }
  return data;
}

async function sendTuyaSwitchCommand(cfg, turnOn) {
  return sendTuyaCommands(cfg, [{ code: cfg.tuyaSwitchCode || 'switch_1', value: Boolean(turnOn) }]);
}

function getCountdownCode(switchCode) {
  const m = String(switchCode || 'switch_1').match(/^switch_(\d+)$/);
  if (m) return `countdown_${m[1]}`;
  return 'countdown_1';
}

export function createSmartPlugManager({ getConfig, configPath, isMock = false }) {
  function getPublicConfig() {
    const sp = getConfig().smartPlug || {};
    return {
      enabled: Boolean(sp.enabled),
      mode: sp.mode || 'webhook',
      webhookUrl: sp.webhookUrl || '',
      hasAuthHeader: Boolean(sp.authHeader),
      tuyaRegion: sp.tuyaRegion || 'eu',
      tuyaAccessId: sp.tuyaAccessId || '',
      hasTuyaSecret: Boolean(sp.tuyaAccessSecret),
      tuyaDeviceId: sp.tuyaDeviceId || '',
      tuyaSwitchCode: sp.tuyaSwitchCode || 'switch_1'
    };
  }

  function updateConfig(patch = {}) {
    const cfg = getConfig();
    const current = cfg.smartPlug || {};
    const next = {
      ...current,
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : Boolean(current.enabled),
      mode: patch.mode === 'tuya_cloud' ? 'tuya_cloud' : (patch.mode === 'webhook' ? 'webhook' : (current.mode || 'webhook')),
      webhookUrl: patch.webhookUrl !== undefined ? String(patch.webhookUrl).trim() : (current.webhookUrl || ''),
      authHeader: patch.authHeader !== undefined && patch.authHeader !== '' ? String(patch.authHeader).trim() : (current.authHeader || ''),
      tuyaRegion: patch.tuyaRegion ? String(patch.tuyaRegion).trim() : (current.tuyaRegion || 'eu'),
      tuyaAccessId: patch.tuyaAccessId !== undefined ? String(patch.tuyaAccessId).trim() : (current.tuyaAccessId || ''),
      tuyaAccessSecret: patch.tuyaAccessSecret !== undefined && patch.tuyaAccessSecret !== '' ? String(patch.tuyaAccessSecret).trim() : (current.tuyaAccessSecret || ''),
      tuyaDeviceId: patch.tuyaDeviceId !== undefined ? String(patch.tuyaDeviceId).trim() : (current.tuyaDeviceId || ''),
      tuyaSwitchCode: patch.tuyaSwitchCode ? String(patch.tuyaSwitchCode).trim() : (current.tuyaSwitchCode || 'switch_1')
    };
    cfg.smartPlug = next;
    saveConfig(configPath, cfg);
    return getPublicConfig();
  }

  async function executeAction(action) {
    if (!['on', 'off', 'cycle'].includes(action)) {
      throw new Error(`Gecersiz akilli priz islemi: ${action}`);
    }
    const sp = getConfig().smartPlug || {};
    if (!sp.enabled) {
      throw new Error('Akilli priz entegrasyonu kapali. Once ayarlardan etkinlestirin.');
    }

    if (isMock) {
      const labels = {
        on: 'Akilli priz ACILDI (Simulasyon).',
        off: 'Akilli priz KAPATILDI (Simulasyon).',
        cycle: 'Akilli priz 10 sn kapatilip yeniden ACILDI (Simulasyon).'
      };
      return { ok: true, action, simulated: true, message: labels[action] };
    }

    if (sp.mode === 'tuya_cloud') {
      if (!sp.tuyaAccessId || !sp.tuyaAccessSecret || !sp.tuyaDeviceId) {
        throw new Error('Tuya Cloud Access ID, Secret ve Device ID gerekli.');
      }
      if (action === 'on') {
        await sendTuyaSwitchCommand(sp, true);
        return { ok: true, action, message: 'Tuya akilli priz acildi.' };
      }
      if (action === 'off') {
        await sendTuyaSwitchCommand(sp, false);
        return { ok: true, action, message: 'Tuya akilli priz kapatildi.' };
      }
      await sendTuyaSwitchCommand(sp, false);
      setTimeout(() => {
        sendTuyaSwitchCommand(sp, true).catch(() => {});
      }, 10000).unref?.();
      return { ok: true, action, message: 'Tuya priz kapatildi, 10 saniye sonra otomatik acilacak.' };
    }

    // Webhook mode (Tuya Tap-to-Run / IFTTT / Home Assistant / Make)
    if (!sp.webhookUrl) {
      throw new Error('Webhook URL tanimli degil.');
    }
    const headers = { 'Content-Type': 'application/json' };
    if (sp.authHeader) {
      headers.Authorization = sp.authHeader;
    }
    const res = await fetch(sp.webhookUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({ action, source: 'cloud-rig-panel', ts: Date.now() })
    });
    if (!res.ok) {
      throw new Error(`Webhook HTTP ${res.status} hatasi dondu.`);
    }
    return { ok: true, action, message: `Akilli priz webhook tetiklendi (${action}).` };
  }

  function getFullConfig() {
    const sp = getConfig().smartPlug || {};
    return {
      enabled: Boolean(sp.enabled),
      mode: sp.mode || 'webhook',
      webhookUrl: sp.webhookUrl || '',
      tuyaRegion: sp.tuyaRegion || 'eu',
      tuyaAccessId: sp.tuyaAccessId || '',
      tuyaAccessSecret: sp.tuyaAccessSecret || '',
      tuyaDeviceId: sp.tuyaDeviceId || '',
      tuyaSwitchCode: sp.tuyaSwitchCode || 'switch_1'
    };
  }

  async function schedulePowerOff(delaySec = 35) {
    const sp = getConfig().smartPlug || {};
    if (!sp.enabled) {
      return { ok: false, scheduled: false };
    }
    const sec = Math.max(15, Math.min(300, Math.round(Number(delaySec) || 35)));
    if (isMock) {
      return { ok: true, scheduled: true, delaySec: sec, simulated: true };
    }
    if (sp.mode === 'tuya_cloud') {
      if (!sp.tuyaAccessId || !sp.tuyaAccessSecret || !sp.tuyaDeviceId) {
        return { ok: false, scheduled: false };
      }
      const countdownCode = getCountdownCode(sp.tuyaSwitchCode);
      await sendTuyaCommands(sp, [{ code: countdownCode, value: sec }]);
      return { ok: true, scheduled: true, delaySec: sec, code: countdownCode };
    }
    return { ok: false, scheduled: false };
  }

  return {
    getPublicConfig,
    getFullConfig,
    updateConfig,
    executeAction,
    schedulePowerOff
  };
}
