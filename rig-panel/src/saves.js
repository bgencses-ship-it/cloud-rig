import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const MAX_FILES = 2000;
const MAX_TOTAL_BYTES = 100 * 1024 * 1024; // 100 MB
const MAX_BACKUPS_PER_GAME = 5;
const SKIP_NAME_RE = /^\.|^thumbs\.db$|\.tmp$|\.bak$/i;

const NOISY_DIR_RE = /^(microsoft|google|mozilla|adobe|nvidia|packages|temp|cache|programs|node|python|windows|discord|spotify|apple|intel|amd|electron|npm|steam|pip|crashdumps|d3dscache|fontconfig|squirrel|updater|common files|internet explorer|windowsapps|programdata|antigravity|ankerlauncher|net\.ankergames\.launcher|tequila|vodka-continued|cursor|vscode|docker|github|cloudflare|tailscale|apollo|sunshine|moonlight|obs-studio|parsec|razer|logitech|asus|msi|corsair|steelseries|realtek|gigabyte|overwolf|geforce|nv_cache|shadercache|unrealengine|unity|godot|my music|my pictures|my videos|powershell|windowspowershell|custom office templates|iisexpress|visual studio.*|zoom|fax|scanned documents|feedbackhub|downloads|onenote notebooks|desktop)$/i;
const NOISY_SAVE_SUBSTR_RE = /(patch\s*downloader|bootstrapper|tr[\s_-]*yama|türkçe[\s_-]*yama|turkce[\s_-]*yama|mod[\s_-]*manager|crash[\s_-]*report|telemetry|shadercache|shader[\s_-]*cache|^logs?$|^cache$)/i;
const SAVE_FILE_EXT_RE = /\.(sav|save|slot|dat|bin|json|xml|cfg|ini|prof|profile|sii|sl2|sl3|esv|vdf|usr|db|sav\d+|auto|manual|s\d+)$/i;
const SAVE_SUBDIR_RE = /^(remote|saves?|savegames?|profiles?|players\d*|slot\d*|userdata|storage|\d{5,})$/i;
const EMULATOR_SOURCES = new Set(['Goldberg', 'GSE', 'RUNE', 'EMPRESS', 'OnlineFix']);

function normSlug(str) {
  return String(str || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function normWords(str) {
  return String(str || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);
}

function baseFolderName(p) {
  const clean = String(p || '').replace(/[\\/]+$/, '');
  const parts = clean.split(/[\\/]/);
  return parts[parts.length - 1] || '';
}

function slugifyId(name) {
  const slug = String(name || '')
    .toLowerCase()
    .replace(/[çğıöşü]/g, (ch) => ({ ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' }[ch] || ch))
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || `game-${Date.now()}`;
}

function formatBackupStamp(nowMs = Date.now()) {
  const d = new Date(nowMs);
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${pad(d.getMilliseconds(), 3)}`;
}

function findUserProfileDir() {
  if (process.platform !== 'win32') return os.homedir();
  const usersRoot = 'C:\\Users';
  try {
    const skip = new Set(['public', 'default', 'default user', 'all users']);
    const dirs = fs.readdirSync(usersRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !skip.has(d.name.toLowerCase()))
      .map((d) => d.name);
    dirs.sort((a, b) => (a.toLowerCase() === 'safak' ? -1 : b.toLowerCase() === 'safak' ? 1 : 0));
    if (dirs.length > 0) return path.join(usersRoot, dirs[0]);
  } catch {
    // fallback
  }
  return process.env.USERPROFILE || os.homedir();
}

/**
 * Deterministic cross-platform directory hash & metadata (must match decky-plugin/main.py).
 */
export function computeDirMeta(dirPath) {
  if (!dirPath || !fs.existsSync(dirPath)) {
    return { exists: false, hash: null, newestMtimeMs: 0, totalBytes: 0, fileCount: 0 };
  }
  let stat;
  try {
    stat = fs.statSync(dirPath);
  } catch {
    return { exists: false, hash: null, newestMtimeMs: 0, totalBytes: 0, fileCount: 0 };
  }
  if (!stat.isDirectory()) {
    return { exists: false, hash: null, newestMtimeMs: 0, totalBytes: 0, fileCount: 0 };
  }

  const files = [];
  let totalBytes = 0;

  function walk(curDir) {
    if (files.length >= MAX_FILES) return;
    let entries = [];
    try {
      entries = fs.readdirSync(curDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (files.length >= MAX_FILES) break;
      if (SKIP_NAME_RE.test(entry.name)) continue;
      if (entry.isSymbolicLink()) continue;
      const full = path.join(curDir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        try {
          const st = fs.statSync(full);
          if (totalBytes + st.size > MAX_TOTAL_BYTES) continue;
          const rel = path.relative(dirPath, full).split(path.sep).join('/');
          files.push({ full, rel, size: st.size, mtimeMs: st.mtimeMs });
          totalBytes += st.size;
        } catch {
          // ignore unreadable file
        }
      }
    }
  }

  walk(dirPath);

  if (files.length === 0) {
    return { exists: true, hash: null, newestMtimeMs: 0, totalBytes: 0, fileCount: 0 };
  }

  files.sort((a, b) => {
    const al = a.rel.toLowerCase();
    const bl = b.rel.toLowerCase();
    return al < bl ? -1 : al > bl ? 1 : 0;
  });

  const hasher = crypto.createHash('sha256');
  let newestMtimeMs = 0;
  for (const f of files) {
    if (f.mtimeMs > newestMtimeMs) newestMtimeMs = f.mtimeMs;
    hasher.update(Buffer.from(`${f.rel.toLowerCase()}\0${f.size}\0`, 'utf8'));
    hasher.update(fs.readFileSync(f.full));
  }

  return {
    exists: true,
    hash: hasher.digest('hex'),
    newestMtimeMs: Math.round(newestMtimeMs),
    totalBytes,
    fileCount: files.length
  };
}

async function zipDirToBuffer(dirPath) {
  const tmpZip = path.join(os.tmpdir(), `cloudrig-save-${Date.now()}-${Math.random().toString(36).slice(2)}.zip`);
  try {
    if (process.platform === 'win32') {
      const escapedSrc = `${dirPath.replace(/'/g, "''")}\\*`;
      const escapedZip = tmpZip.replace(/'/g, "''");
      await execFileAsync('powershell.exe', [
        '-NoProfile',
        '-Command',
        `Compress-Archive -Path '${escapedSrc}' -DestinationPath '${escapedZip}' -Force`
      ], { timeout: 30000 });
    } else {
      await execFileAsync('zip', ['-qr', tmpZip, '.'], { cwd: dirPath, timeout: 30000 });
    }
    return fs.readFileSync(tmpZip);
  } finally {
    try { fs.unlinkSync(tmpZip); } catch {}
  }
}

async function unzipBufferToDir(zipBuffer, targetDir) {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const tmpZip = path.join(os.tmpdir(), `cloudrig-in-${stamp}.zip`);
  const stageDir = path.join(os.tmpdir(), `cloudrig-stage-${stamp}`);
  try {
    fs.writeFileSync(tmpZip, zipBuffer);
    fs.mkdirSync(stageDir, { recursive: true });
    if (process.platform === 'win32') {
      await execFileAsync('powershell.exe', [
        '-NoProfile',
        '-Command',
        `Expand-Archive -Path '${tmpZip.replace(/'/g, "''")}' -DestinationPath '${stageDir.replace(/'/g, "''")}' -Force`
      ], { timeout: 30000 });
    } else {
      await execFileAsync('unzip', ['-qo', tmpZip, '-d', stageDir], { timeout: 30000 });
    }

    // Verify no symlink escapes inside staging
    const verifyClean = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isSymbolicLink()) throw new Error('Güvenlik: ZIP içinde sembolik bağ yasaktır.');
        if (entry.isDirectory()) verifyClean(path.join(dir, entry.name));
      }
    };
    verifyClean(stageDir);

    fs.mkdirSync(targetDir, { recursive: true });
    for (const entry of fs.readdirSync(targetDir)) {
      fs.rmSync(path.join(targetDir, entry), { recursive: true, force: true });
    }
    for (const entry of fs.readdirSync(stageDir)) {
      fs.cpSync(path.join(stageDir, entry), path.join(targetDir, entry), { recursive: true });
    }
  } finally {
    try { fs.unlinkSync(tmpZip); } catch {}
    try { fs.rmSync(stageDir, { recursive: true, force: true }); } catch {}
  }
}

function inspectSaveDirQuick(dirPath, maxDepth = 3, maxFiles = 250) {
  let fileCount = 0;
  let totalBytes = 0;
  let newestMtimeMs = 0;
  let hasSaveLike = false;

  const walk = (dir, depth) => {
    if (fileCount >= maxFiles || depth > maxDepth) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (fileCount >= maxFiles) break;
      if (SKIP_NAME_RE.test(entry.name) || entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SAVE_SUBDIR_RE.test(entry.name)) hasSaveLike = true;
        walk(full, depth + 1);
      } else if (entry.isFile()) {
        try {
          const st = fs.statSync(full);
          fileCount += 1;
          totalBytes += st.size;
          const m = Math.round(st.mtimeMs);
          if (m > newestMtimeMs) newestMtimeMs = m;
          if (!hasSaveLike && SAVE_FILE_EXT_RE.test(entry.name)) hasSaveLike = true;
        } catch {
          // ignore unreadable file
        }
      }
    }
  };

  walk(dirPath, 0);
  return { fileCount, totalBytes, newestMtimeMs, hasSaveLike };
}

export function createSaveManager({ configPath, isMock = false, getRunningProcesses } = {}) {
  const savesPath = configPath ? path.join(path.dirname(configPath), 'saves.json') : null;
  const backupRoot = isMock
    ? path.join(os.tmpdir(), 'cloudrig-mock-save-backups')
    : path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'CloudRig', 'SaveBackups');

  let state = {
    games: [],
    deckInventory: { updatedAt: null, games: [], candidates: [] },
    appNameCache: {}
  };

  if (savesPath && fs.existsSync(savesPath)) {
    try {
      const raw = fs.readFileSync(savesPath, 'utf8').replace(/^\uFEFF/, '');
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.games)) {
        state.games = parsed.games;
      }
      if (parsed && parsed.deckInventory) {
        state.deckInventory = parsed.deckInventory;
      }
      if (parsed && parsed.appNameCache && typeof parsed.appNameCache === 'object') {
        state.appNameCache = parsed.appNameCache;
      }
    } catch {
      // start fresh on corrupt file
    }
  }

  function persist() {
    if (!savesPath) return;
    fs.mkdirSync(path.dirname(savesPath), { recursive: true });
    const tmp = `${savesPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, savesPath);
  }

  function findGame(id) {
    const g = state.games.find((item) => item.id === id);
    if (!g) {
      throw Object.assign(new Error(`Oyun bulunamadı: ${id}`), { status: 404 });
    }
    return g;
  }

  function isGameRunningOnPc(game) {
    const procName = String(game?.processName || '').trim().toLowerCase().replace(/\.exe$/i, '');
    if (!procName) return false;
    const running = getRunningProcesses?.() || [];
    return running.some((p) => String(p.name || '').toLowerCase().replace(/\.exe$/i, '') === procName);
  }

  function listBackups(gameId) {
    const dir = path.join(backupRoot, gameId);
    if (!fs.existsSync(dir)) return [];
    const items = [];
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith('.zip')) continue;
      try {
        const st = fs.statSync(path.join(dir, name));
        items.push({ name, sizeBytes: st.size, mtimeMs: Math.round(st.mtimeMs) });
      } catch {
        // ignore
      }
    }
    items.sort((a, b) => b.mtimeMs - a.mtimeMs);
    return items;
  }

  async function createBackup(gameId, pcPath) {
    const meta = computeDirMeta(pcPath);
    if (!meta.exists || meta.fileCount === 0) return null;
    const dir = path.join(backupRoot, gameId);
    fs.mkdirSync(dir, { recursive: true });
    const buf = await zipDirToBuffer(pcPath);
    const name = `${formatBackupStamp()}.zip`;
    fs.writeFileSync(path.join(dir, name), buf);
    const all = listBackups(gameId);
    for (const old of all.slice(MAX_BACKUPS_PER_GAME)) {
      try { fs.unlinkSync(path.join(dir, old.name)); } catch {}
    }
    return name;
  }

  async function restoreBackup(gameId, backupName) {
    const game = findGame(gameId);
    if (!/^[a-zA-Z0-9._-]+\.zip$/.test(String(backupName || ''))) {
      throw new Error('Geçersiz yedek dosya adı.');
    }
    if (isGameRunningOnPc(game)) {
      throw Object.assign(new Error('Oyun şu an PC\'de açık, kapatınca geri yükleyin.'), { status: 423 });
    }
    const backupFile = path.join(backupRoot, gameId, backupName);
    if (!fs.existsSync(backupFile)) {
      throw Object.assign(new Error('Yedek dosyası bulunamadı.'), { status: 404 });
    }
    const buf = fs.readFileSync(backupFile);
    await createBackup(gameId, game.pcPath);
    await unzipBufferToDir(buf, game.pcPath);
    game.lastSyncHash = null;
    game.lastSyncAt = Date.now();
    game.lastSyncDirection = 'restore';
    persist();
    return { ok: true, game, pcMeta: computeDirMeta(game.pcPath), message: `${game.name} yedeği (${backupName}) geri yüklendi.` };
  }

  function listGames() {
    return state.games.map((g) => ({
      ...g,
      pcMeta: computeDirMeta(g.pcPath),
      backupCount: listBackups(g.id).length
    }));
  }

  function upsertGame({ id, name, pcPath, deckPath, processName, autoSync } = {}) {
    const cleanName = String(name || '').trim();
    const cleanPc = String(pcPath || '').trim();
    const cleanDeck = String(deckPath || '').trim();
    if (!cleanName) throw new Error('Oyun adı boş olamaz.');
    if (!cleanPc) throw new Error('PC kayıt klasörü boş olamaz.');

    let existing = id ? state.games.find((g) => g.id === id) : null;
    if (!existing) {
      let candidateId = slugifyId(cleanName);
      if (state.games.some((g) => g.id === candidateId)) {
        candidateId = `${candidateId}-${Date.now().toString().slice(-4)}`;
      }
      existing = {
        id: candidateId,
        name: cleanName,
        pcPath: cleanPc,
        deckPath: cleanDeck,
        processName: String(processName || '').trim(),
        autoSync: autoSync !== false,
        lastSyncHash: null,
        lastSyncAt: null,
        lastSyncDirection: null
      };
      state.games.push(existing);
    } else {
      existing.name = cleanName;
      existing.pcPath = cleanPc;
      if (deckPath !== undefined) existing.deckPath = cleanDeck;
      if (processName !== undefined) existing.processName = String(processName || '').trim();
      if (typeof autoSync === 'boolean') existing.autoSync = autoSync;
    }
    persist();
    return {
      ...existing,
      pcMeta: computeDirMeta(existing.pcPath),
      backupCount: listBackups(existing.id).length
    };
  }

  function deleteGame(id) {
    const before = state.games.length;
    state.games = state.games.filter((g) => g.id !== id);
    if (state.games.length === before) {
      throw Object.assign(new Error('Oyun bulunamadı.'), { status: 404 });
    }
    persist();
    return { ok: true, message: 'Oyun eşlemesi silindi (kayıt dosyalarına dokunulmadı).' };
  }

  function recordSync(id, { hash, direction, ts = Date.now() } = {}) {
    const game = findGame(id);
    if (hash !== undefined) game.lastSyncHash = hash;
    if (direction) game.lastSyncDirection = direction;
    game.lastSyncAt = ts;
    persist();
    return {
      ...game,
      pcMeta: computeDirMeta(game.pcPath),
      backupCount: listBackups(game.id).length
    };
  }

  function updateDeckInventory({ games, candidates } = {}) {
    state.deckInventory = {
      updatedAt: Date.now(),
      games: Array.isArray(games) ? games.slice(0, 100) : [],
      candidates: Array.isArray(candidates) ? candidates.slice(0, 100) : []
    };
    persist();
    return state.deckInventory;
  }

  function getDeckInventory() {
    return state.deckInventory;
  }

  async function downloadSaveZip(id) {
    const game = findGame(id);
    if (isGameRunningOnPc(game)) {
      throw Object.assign(new Error('Oyun şu an PC\'de açık, kapatınca eşitlenecek.'), { status: 423 });
    }
    const meta = computeDirMeta(game.pcPath);
    if (!meta.exists || meta.fileCount === 0) {
      throw Object.assign(new Error('PC kayıt klasörü boş veya bulunamadı.'), { status: 404 });
    }
    const buffer = await zipDirToBuffer(game.pcPath);
    return { buffer, meta, game };
  }

  async function uploadSaveZip(id, zipBuffer) {
    const game = findGame(id);
    if (!Buffer.isBuffer(zipBuffer) || zipBuffer.length === 0) {
      throw new Error('Boş kayıt paketi.');
    }
    if (zipBuffer.length > MAX_TOTAL_BYTES) {
      throw Object.assign(new Error('Kayıt paketi 100 MB sınırını aşıyor.'), { status: 413 });
    }
    if (isGameRunningOnPc(game)) {
      throw Object.assign(new Error('Oyun şu an PC\'de açık, kapatınca eşitlenecek.'), { status: 423 });
    }
    await createBackup(game.id, game.pcPath);
    await unzipBufferToDir(zipBuffer, game.pcPath);
    const pcMeta = computeDirMeta(game.pcPath);
    const updated = recordSync(game.id, { hash: pcMeta.hash, direction: 'deck_to_pc' });
    return {
      ok: true,
      game: updated,
      pcMeta,
      message: `${game.name} kaydı Steam Deck'ten PC'ye eşitlendi.`
    };
  }

  function scanPcSaveCandidates() {
    if (isMock || process.platform !== 'win32') {
      return [
        { label: "Marvel's Spider-Man 2 (Belgeler)", folderName: "Marvel's Spider-Man 2", gameName: "Marvel's Spider-Man 2", path: "C:\\Users\\Safak\\Documents\\Marvel's Spider-Man 2", mtimeMs: Date.now() - 3600000, fileCount: 4, totalBytes: 2457600, source: 'Documents' },
        { label: 'Goldberg / 1817070', folderName: '1817070', path: 'C:\\Users\\Safak\\AppData\\Roaming\\Goldberg SteamEmu Saves\\1817070', mtimeMs: Date.now() - 7200000, fileCount: 6, totalBytes: 512000, source: 'Goldberg' },
        { label: 'RUNE / 2515020', folderName: '2515020', path: 'C:\\Users\\Public\\Documents\\Steam\\RUNE\\2515020', mtimeMs: Date.now() - 86400000, fileCount: 3, totalBytes: 128000, source: 'RUNE' }
      ];
    }

    const userDir = findUserProfileDir();
    const roots = [
      { dir: path.join(userDir, 'Documents', 'My Games'), source: 'My Games' },
      { dir: path.join(userDir, 'Documents'), source: 'Belgeler' },
      { dir: path.join(userDir, 'OneDrive', 'Documents', 'My Games'), source: 'OneDrive My Games' },
      { dir: path.join(userDir, 'OneDrive', 'Documents'), source: 'OneDrive Belgeler' },
      { dir: path.join(userDir, 'OneDrive', 'Belgeler', 'My Games'), source: 'OneDrive My Games' },
      { dir: path.join(userDir, 'OneDrive', 'Belgeler'), source: 'OneDrive Belgeler' },
      { dir: path.join(userDir, 'Saved Games'), source: 'Kaydedilen Oyunlar' },
      { dir: path.join(userDir, 'AppData', 'Local', 'Activision'), source: 'Activision' },
      { dir: path.join(userDir, 'AppData', 'Roaming', 'Goldberg SteamEmu Saves'), source: 'Goldberg' },
      { dir: path.join(userDir, 'AppData', 'Roaming', 'GSE Saves'), source: 'GSE' },
      { dir: path.join(userDir, 'AppData', 'Roaming', 'EMPRESS'), source: 'EMPRESS' },
      { dir: 'C:\\Users\\Public\\Documents\\Steam\\RUNE', source: 'RUNE' },
      { dir: 'C:\\Users\\Public\\Documents\\Steam\\EMPRESS', source: 'EMPRESS' },
      { dir: 'C:\\Users\\Public\\Documents\\OnlineFix', source: 'OnlineFix' }
    ];

    const seen = new Set();
    const candidates = [];

    for (const r of roots) {
      if (!fs.existsSync(r.dir)) continue;
      let entries = [];
      try {
        entries = fs.readdirSync(r.dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const lowerName = entry.name.toLowerCase();
        if (entry.name.startsWith('.') || NOISY_DIR_RE.test(entry.name) || NOISY_SAVE_SUBSTR_RE.test(entry.name)) continue;
        if ((r.source === 'Belgeler' || r.source === 'OneDrive Belgeler') && lowerName === 'my games') continue;
        if ((r.source === 'Goldberg' || r.source === 'GSE') && lowerName === 'settings') continue;
        const full = path.join(r.dir, entry.name);
        const key = full.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        try {
          const info = inspectSaveDirQuick(full);
          if (info.fileCount === 0) continue;
          if (!EMULATOR_SOURCES.has(r.source) && !info.hasSaveLike) continue;
          const st = fs.statSync(full);
          const effectiveMtime = info.newestMtimeMs || Math.round(st.mtimeMs);
          const cachedName = state.appNameCache?.[entry.name] || '';
          candidates.push({
            label: cachedName ? `${cachedName} (${r.source})` : `${entry.name} (${r.source})`,
            folderName: entry.name,
            gameName: cachedName || undefined,
            path: full,
            mtimeMs: effectiveMtime,
            fileCount: info.fileCount,
            totalBytes: info.totalBytes,
            source: r.source
          });
        } catch {
          // ignore
        }
      }
    }

    candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
    return candidates.slice(0, 40);
  }

  async function resolveSteamAppName(appId) {
    try {
      const res = await fetch(`https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(appId)}&filters=basic`, {
        signal: AbortSignal.timeout(3000)
      });
      if (!res.ok) return '';
      const data = await res.json();
      const entry = data?.[appId];
      if (entry?.success && entry?.data?.name) {
        return String(entry.data.name).trim();
      }
    } catch {
      // ignore network/timeout errors
    }
    return '';
  }

  async function scanPcSaveCandidatesWithNames() {
    const candidates = scanPcSaveCandidates();
    if (isMock) return candidates;
    const unknownIds = [...new Set(
      candidates
        .map((c) => String(c.folderName || ''))
        .filter((name) => /^\d{4,8}$/.test(name) && !state.appNameCache?.[name])
    )];
    if (unknownIds.length === 0) return candidates;

    const resolved = await Promise.all(unknownIds.map(async (id) => [id, await resolveSteamAppName(id)]));
    let updated = false;
    for (const [id, name] of resolved) {
      if (name) {
        state.appNameCache[id] = name;
        updated = true;
      }
    }
    if (!updated) return candidates;
    persist();
    return scanPcSaveCandidates();
  }

  function suggestMatches() {
    const deckCandidates = state.deckInventory?.candidates || [];
    if (deckCandidates.length === 0) return [];
    const pcCandidates = scanPcSaveCandidates();
    const mappedPc = new Set(state.games.map((g) => String(g.pcPath || '').toLowerCase()));
    const mappedDeck = new Set(state.games.map((g) => String(g.deckPath || '').toLowerCase()));

    const pairs = [];
    for (const pc of pcCandidates) {
      if (!pc?.path || mappedPc.has(pc.path.toLowerCase())) continue;
      const pcLeaf = String(pc.folderName || baseFolderName(pc.path));
      const pcMatchName = String(pc.gameName || pcLeaf);
      const pcLeafLower = pcLeaf.toLowerCase();
      const pcSlug = normSlug(pcMatchName);
      const pcWords = new Set([...normWords(pcLeaf), ...normWords(pc.gameName || '')]);

      for (const dk of deckCandidates) {
        if (!dk?.path || mappedDeck.has(dk.path.toLowerCase())) continue;
        const dkLeaf = String(dk.folderName || baseFolderName(dk.path));
        const dkLeafLower = dkLeaf.toLowerCase();
        const dkSlug = normSlug(dkLeaf);
        const dkGameName = String(dk.gameName || '').trim();
        const dkGameSlug = normSlug(dkGameName);
        const dkWords = new Set([...normWords(dkLeaf), ...normWords(dkGameName)]);

        let score = 0;
        let reason = '';
        if (pcLeafLower && pcLeafLower === dkLeafLower && pcLeafLower.length >= 3) {
          score = 100;
          reason = 'Birebir klasör eşleşmesi';
        } else if ((pcSlug.length >= 4 && pcSlug === dkSlug) || (pcSlug.length >= 4 && pcSlug === dkGameSlug)) {
          score = 88;
          reason = 'Oyun adı eşleşmesi';
        } else {
          let shared = 0;
          for (const w of pcWords) {
            if (dkWords.has(w)) shared += 1;
          }
          const contains =
            (pcSlug.length >= 6 && dkSlug.length >= 6 && (pcSlug.includes(dkSlug) || dkSlug.includes(pcSlug))) ||
            (pcSlug.length >= 6 && dkGameSlug.length >= 6 && (pcSlug.includes(dkGameSlug) || dkGameSlug.includes(pcSlug)));
          if (shared >= 2 || contains) {
            score = 72;
            reason = 'İsim benzerliği';
          }
        }

        if (score >= 70) {
          const displayName = dkGameName && !/^app \d+$/i.test(dkGameName) ? dkGameName : (pc.gameName || pcLeaf);
          pairs.push({
            name: displayName,
            pcPath: pc.path,
            deckPath: dk.path,
            reason,
            score,
            pcMtimeMs: pc.mtimeMs || 0,
            deckMtimeMs: dk.mtimeMs || 0
          });
        }
      }
    }

    pairs.sort((a, b) => (b.score - a.score) || (Math.max(b.pcMtimeMs, b.deckMtimeMs) - Math.max(a.pcMtimeMs, a.deckMtimeMs)));
    const usedPc = new Set();
    const usedDeck = new Set();
    const out = [];
    for (const p of pairs) {
      const pk = p.pcPath.toLowerCase();
      const dk = p.deckPath.toLowerCase();
      if (usedPc.has(pk) || usedDeck.has(dk)) continue;
      usedPc.add(pk);
      usedDeck.add(dk);
      out.push(p);
    }
    return out;
  }

  return {
    listGames,
    upsertGame,
    deleteGame,
    recordSync,
    updateDeckInventory,
    getDeckInventory,
    listBackups,
    restoreBackup,
    downloadSaveZip,
    uploadSaveZip,
    scanPcSaveCandidates,
    scanPcSaveCandidatesWithNames,
    suggestMatches
  };
}
