import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_CONFIG_PATH = path.resolve(__dirname, '../config.json');

export const DEFAULT_PROFILES = [
  {
    id: 'deck-oled-native',
    title: 'Deck OLED (GTA / Ağır Oyun)',
    subtitle: '1280x800 • 90Hz • HDR • HEVC 10-bit',
    resolution: '1280x800',
    refreshHz: 90,
    hdr: true,
    codecHint: 'HEVC 10-bit',
    bitrateLanMbps: 140,
    bitrateRemoteMbps: 20,
    notes: 'GTA ve CPU/GPU yoğun oyunlarda sıfır takılma ve 90 FPS için test edilmiş ideal ayar.'
  },
  {
    id: 'deck-oled-max',
    title: 'Deck OLED Max (Hafif Oyun)',
    subtitle: '1280x800 • 90Hz • HDR • Ultra Bitrate',
    resolution: '1280x800',
    refreshHz: 90,
    hdr: true,
    codecHint: 'HEVC 10-bit',
    bitrateLanMbps: 250,
    bitrateRemoteMbps: 25,
    notes: 'Spider-Man 2 gibi GPU boşluğu kalan oyunlarda maksimum bitrate ve keskinlik.'
  },
  {
    id: 'macbook-metal',
    title: 'MacBook Air (Metal)',
    subtitle: '2560x1600 • Metal HEVC • Ultra Akıcı',
    resolution: '2560x1600',
    refreshHz: 90,
    hdr: true,
    codecHint: 'HEVC (Metal)',
    bitrateLanMbps: 280,
    bitrateRemoteMbps: 35,
    notes: 'Apple Silicon Metal donanımsal decoder ile 250-300 Mbps akıcı masaüstü ve oyun.'
  },
  {
    id: 'deck-remote',
    title: 'Dış Ağ (Tailscale)',
    subtitle: '1280x800 • 60Hz • Düşük Bant Genişliği',
    resolution: '1280x800',
    refreshHz: 60,
    hdr: false,
    codecHint: 'HEVC',
    bitrateLanMbps: 40,
    bitrateRemoteMbps: 18,
    notes: 'Ev dışından Tailscale üzerinden bağlanırken upload limitine takılmadan akıcı oyun sağlar.'
  },
  {
    id: 'maintenance',
    title: 'Bakım / Masaüstü',
    subtitle: '1920x1080 • 60Hz • SDR',
    resolution: '1920x1080',
    refreshHz: 60,
    hdr: false,
    codecHint: 'H.264 / HEVC',
    bitrateLanMbps: 25,
    bitrateRemoteMbps: 12,
    notes: 'Windows ayarları, sürücü güncellemesi veya masaüstü yönetimi için net 1080p görünüm.'
  }
];

/**
 * Hashes a PIN using scrypt with a random or provided hex salt.
 * @param {string} pin
 * @param {string} [salt]
 * @returns {{ pinHash: string, pinSalt: string }}
 */
export function hashPin(pin, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(String(pin), salt, 64).toString('hex');
  return { pinHash: derived, pinSalt: salt };
}

/**
 * Verifies a candidate PIN against stored scrypt hash and salt in constant time.
 * @param {string} pin
 * @param {string} pinHash
 * @param {string} pinSalt
 * @returns {boolean}
 */
export function verifyPin(pin, pinHash, pinSalt) {
  if (!pin || !pinHash || !pinSalt) return false;
  try {
    const candidate = crypto.scryptSync(String(pin), pinSalt, 64);
    const expected = Buffer.from(pinHash, 'hex');
    if (candidate.length !== expected.length) return false;
    return crypto.timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}

function buildDefaultConfig(mock = false) {
  const { pinHash, pinSalt } = hashPin('2468');
  return {
    hostName: mock ? 'CLOUD-RIG-MOCK' : os.hostname(),
    port: 8787,
    bindAddress: '0.0.0.0',
    githubRepo: 'bgencses-ship-it/cloud-rig',
    pinHash,
    pinSalt,
    sessionSecret: crypto.randomBytes(32).toString('hex'),
    activeProfileId: 'deck-oled-native',
    watchdog: {
      enabled: false,
      idleMinutes: 30,
      autoHealStreaming: true,
      autoHealTailscale: true
    },
    smartPlug: {
      enabled: false,
      webhookUrl: '',
      authHeader: ''
    },
    profiles: DEFAULT_PROFILES
  };
}

/**
 * Loads configuration from disk (or creates defaults), ensuring plaintext PINs
 * are converted to salted scrypt hashes and never retained in plaintext.
 */
export function loadConfig({ configPath, mock = false, envPin = process.env.RIG_PIN } = {}) {
  const resolvedPath = configPath || process.env.RIG_CONFIG_PATH || DEFAULT_CONFIG_PATH;
  let raw = {};
  let fileExists = false;

  if (fs.existsSync(resolvedPath)) {
    fileExists = true;
    const text = fs.readFileSync(resolvedPath, 'utf8').replace(/^\uFEFF/, '');
    raw = JSON.parse(text);
  }

  const defaults = buildDefaultConfig(mock);
  const merged = {
    ...defaults,
    ...raw,
    watchdog: { ...defaults.watchdog, ...(raw.watchdog || {}) },
    smartPlug: { ...defaults.smartPlug, ...(raw.smartPlug || {}) },
    profiles: Array.isArray(raw.profiles) && raw.profiles.length > 0 ? raw.profiles : defaults.profiles
  };

  let shouldPersist = !fileExists;
  let usedDefaultPin = false;

  if (raw.pin && !raw.pinHash) {
    const hashed = hashPin(String(raw.pin));
    merged.pinHash = hashed.pinHash;
    merged.pinSalt = hashed.pinSalt;
    delete merged.pin;
    shouldPersist = true;
  } else {
    delete merged.pin;
  }

  if (!raw.sessionSecret) {
    merged.sessionSecret = crypto.randomBytes(32).toString('hex');
    shouldPersist = true;
  }

  if (!fileExists) {
    usedDefaultPin = !envPin;
  }

  if (shouldPersist && resolvedPath) {
    saveConfig(resolvedPath, merged);
  }

  // Env PIN overrides in-memory only so user config file is not unexpectedly overwritten.
  if (envPin) {
    const hashed = hashPin(String(envPin));
    merged.pinHash = hashed.pinHash;
    merged.pinSalt = hashed.pinSalt;
    usedDefaultPin = false;
  }

  return {
    config: merged,
    configPath: resolvedPath,
    usedDefaultPin
  };
}

/**
 * Persists sanitized config (without plaintext PIN) atomically to disk.
 */
export function saveConfig(configPath, config) {
  if (!configPath) return;
  const dir = path.dirname(configPath);
  fs.mkdirSync(dir, { recursive: true });
  const toSave = { ...config };
  delete toSave.pin;
  const tmpPath = `${configPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(toSave, null, 2) + '\n', 'utf8');
  fs.renameSync(tmpPath, configPath);
}
