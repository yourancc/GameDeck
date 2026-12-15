/**
 * GameDeck 数据层 —— GUI(main.js) 与 CLI(cli/gamedeck.cjs) 共用
 * 库文件：<项目根>/data/library.json
 * 封面：  <项目根>/data/covers/<id>.<ext>
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PACKAGED = __dirname.includes('app.asar');

/** 程序所在目录：绿色版 exe 的真实位置 / 开发态的项目根 */
function baseDir() {
  if (process.env.PORTABLE_EXECUTABLE_DIR) return process.env.PORTABLE_EXECUTABLE_DIR;
  if (PACKAGED) return path.dirname(process.execPath);
  return ROOT;
}

/** 数据目录指针文件（放程序旁边，记住用户自定义的数据目录） */
const POINTER_FILE = path.join(baseDir(), 'data-path.txt');

function readPointer() {
  try {
    const p = fs.readFileSync(POINTER_FILE, 'utf8').trim();
    return p ? path.resolve(baseDir(), p) : '';
  } catch { return ''; }
}

/**
 * 数据目录在哪（优先级从高到低）：
 *   1. 环境变量 GAMEDECK_HOME
 *   2. 程序旁边 data-path.txt 里的自定义目录
 *   3. 默认：程序同级 data 目录（绿色版即 exe 同级\data）
 *   4. 同级不可写 → %APPDATA%\GameDeck\data
 */
function resolveDataDir() {
  if (process.env.GAMEDECK_HOME) return path.resolve(process.env.GAMEDECK_HOME);
  const custom = readPointer();
  if (custom) return custom;
  const beside = path.join(baseDir(), 'data');
  try {
    fs.mkdirSync(beside, { recursive: true });
    fs.accessSync(beside, fs.constants.W_OK);
    return beside;
  } catch { /* 装在 Program Files 之类只读位置 */ }
  const appdata = process.env.APPDATA || path.join(require('os').homedir(), 'AppData', 'Roaming');
  return path.join(appdata, 'GameDeck', 'data');
}

const DATA_DIR = resolveDataDir();
const COVER_DIR = path.join(DATA_DIR, 'covers');
const THUMB_DIR = path.join(DATA_DIR, 'thumbs');
const LIB_FILE = path.join(DATA_DIR, 'library.json');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');

/** 设置自定义数据目录（写指针文件；重启生效） */
function setDataDir(dir) {
  const abs = path.resolve(dir);
  fs.mkdirSync(path.join(abs, 'covers'), { recursive: true });
  fs.writeFileSync(POINTER_FILE, abs, 'utf8');
  return abs;
}

/** 恢复默认数据目录（删指针，回到程序同级 data） */
function resetDataDir() {
  try { fs.unlinkSync(POINTER_FILE); } catch { /* 本来没有 */ }
  return path.join(baseDir(), 'data');
}

/** 迁移：把当前数据目录整体搬到新目录（同名文件不覆盖），成功后切换指针 */
function migrateDataDir(toDir) {
  const abs = path.resolve(toDir);
  try {
    if (path.resolve(abs) === path.resolve(DATA_DIR)) return { ok: true, copied: 0, target: abs };
    fs.mkdirSync(abs, { recursive: true });
    let copied = 0;
    const walk = (src, dst) => {
      for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
        const s = path.join(src, ent.name);
        const d = path.join(dst, ent.name);
        if (ent.isDirectory()) { fs.mkdirSync(d, { recursive: true }); walk(s, d); continue; }
        if (/^render-.*\.png$/i.test(ent.name)) continue; // 调试截图不搬
        if (!fs.existsSync(d)) { fs.writeFileSync(d, fs.readFileSync(s)); copied += 1; }
      }
    };
    walk(DATA_DIR, abs);
    setDataDir(abs);
    return { ok: true, copied, target: abs };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e), target: abs };
  }
}

function ensureDirs() {
  fs.mkdirSync(COVER_DIR, { recursive: true });
  fs.mkdirSync(THUMB_DIR, { recursive: true });
}

/* --------------------------- 封面缩略图（首屏提速） --------------------------- */
function thumbFile(id) {
  const p = path.join(THUMB_DIR, id + '.jpg');
  return fs.existsSync(p) ? p : null;
}

/** 缩略图缺失，或比封面旧 */
function thumbStale(id) {
  const cover = coverFile(id);
  if (!cover) return false;
  const t = thumbFile(id);
  if (!t) return true;
  try { return fs.statSync(t).mtimeMs < fs.statSync(cover).mtimeMs; } catch { return true; }
}

function thumbUrl(id) {
  const p = thumbFile(id);
  if (!p) return null;
  return fileUrlV(p);
}

/** file:// URL 带上 mtime，换图后能立刻刷新缓存 */
function fileUrlV(p) {
  let v = 0;
  try { v = Math.floor(fs.statSync(p).mtimeMs); } catch { /* ignore */ }
  return 'file:///' + p.replace(/\\/g, '/').replace(/^\/+/, '') + '?v=' + v;
}

/** 用 Electron 的 nativeImage 生成 360px 宽 JPEG 缩略图；返回是否成功 */
function makeThumb(id, nativeImage) {
  try {
    const cover = coverFile(id);
    if (!cover || !nativeImage) return false;
    let img = nativeImage.createFromPath(cover);
    if (!img || img.isEmpty()) return false;
    if (img.getSize().width > 360) img = img.resize({ width: 360, quality: 'good' });
    fs.mkdirSync(THUMB_DIR, { recursive: true });
    fs.writeFileSync(path.join(THUMB_DIR, id + '.jpg'), img.toJPEG(84));
    return true;
  } catch { return false; }
}

const DEFAULT_LIB = { version: 1, updatedAt: null, games: [], broken: [] };

/* ------------------------------- 配置（扫描目录） ------------------------------- */
const DEFAULT_SCAN_ROOTS = [
  { path: 'D:\\game', enabled: true },
  { path: 'E:\\game', enabled: true },
  { path: 'D:\\steam\\steamapps\\common', enabled: true },
  { path: 'E:\\SteamLibrary\\steamapps\\common', enabled: true },
  { path: 'D:\\WeGameApps', enabled: true },
  { path: 'D:\\CAGAMEGames', enabled: true },
  { path: 'E:\\NewBeeBoxApps', enabled: true },
  { path: 'D:\\soft', enabled: true },
];
const DEFAULT_CONFIG = { version: 1, scanRoots: DEFAULT_SCAN_ROOTS, depth: 3, rawgKey: '' };

function readConfig() {
  ensureDirs();
  try {
    const raw = fs.readFileSync(CONFIG_FILE, 'utf8');
    const cfg = JSON.parse(raw);
    cfg.scanRoots = (Array.isArray(cfg.scanRoots) ? cfg.scanRoots : [])
      .map((r) => (typeof r === 'string' ? { path: r, enabled: true } : r))
      .filter((r) => r && r.path);
    cfg.depth = Number(cfg.depth) || 3;
    cfg.rawgKey = String(cfg.rawgKey || '').trim();
    cfg.ui = cfg.ui && typeof cfg.ui === 'object' ? cfg.ui : { lang: 'zh-CN' };
    return cfg;
  } catch {
    return JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  }
}

function writeConfig(cfg) {
  ensureDirs();
  const ui = cfg.ui && typeof cfg.ui === 'object' ? cfg.ui : {};
  const out = {
    version: 1,
    scanRoots: (cfg.scanRoots || []).map((r) => ({ path: String(r.path), enabled: r.enabled !== false })),
    depth: Math.min(5, Math.max(1, Number(cfg.depth) || 3)),
    rawgKey: String(cfg.rawgKey || '').trim(),
    ui: { lang: String(ui.lang || 'zh-CN') },
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(out, null, 2), 'utf8');
  return out;
}

function readLib() {
  ensureDirs();
  try {
    const raw = fs.readFileSync(LIB_FILE, 'utf8');
    const lib = JSON.parse(raw);
    lib.games = Array.isArray(lib.games) ? lib.games : [];
    lib.broken = Array.isArray(lib.broken) ? lib.broken : [];
    return lib;
  } catch (e) {
    return JSON.parse(JSON.stringify(DEFAULT_LIB));
  }
}

function writeLib(lib) {
  ensureDirs();
  lib.updatedAt = new Date().toISOString();
  const tmp = LIB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(lib, null, 2), 'utf8');
  fs.renameSync(tmp, LIB_FILE);
  return lib;
}

function makeId(name, dir) {
  const h = crypto.createHash('sha1').update(String(name) + '|' + String(dir || '')).digest('hex');
  return 'g_' + h.slice(0, 10);
}

/** "13.50 GB" -> bytes */
function parseSize(text) {
  if (!text) return 0;
  const m = String(text).match(/([\d.]+)\s*(TB|GB|MB|KB|B)/i);
  if (!m) return 0;
  const n = parseFloat(m[1]);
  const unit = m[2].toUpperCase();
  const mul = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3, TB: 1024 ** 4 }[unit] || 1;
  return Math.round(n * mul);
}

function fmtSize(bytes) {
  if (!bytes || bytes <= 0) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0, n = bytes;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return (i <= 1 ? n.toFixed(0) : n.toFixed(2)) + ' ' + u[i];
}

function fmtDuration(sec) {
  sec = Math.max(0, Math.round(sec || 0));
  if (sec < 60) return sec + ' 秒';
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  if (h <= 0) return m + ' 分钟';
  return h + ' 小时' + (m ? ' ' + m + ' 分' : '');
}

function coverFile(id) {
  ensureDirs();
  for (const ext of ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif']) {
    const p = path.join(COVER_DIR, id + '.' + ext);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/** 返回可给渲染进程用的 file:// URL，没有则 null */
function coverUrl(id) {
  const p = coverFile(id);
  if (!p) return null;
  return fileUrlV(p);
}

function saveCover(id, srcPath) {
  ensureDirs();
  const ext = (path.extname(srcPath) || '.jpg').toLowerCase().replace('.', '');
  const dest = path.join(COVER_DIR, id + '.' + (ext === 'jpeg' ? 'jpg' : ext));
  fs.copyFileSync(srcPath, dest);
  return dest;
}

function saveCoverBuffer(id, buf, ext) {
  ensureDirs();
  const dest = path.join(COVER_DIR, id + '.' + (ext || 'jpg'));
  fs.writeFileSync(dest, buf);
  return dest;
}

/** 目录/文件是否存在 */
function pathExists(p) {
  if (!p) return false;
  try { return fs.existsSync(p); } catch { return false; }
}

/** 目录占用（快速：只统计文件大小，跳过符号链接） */
function dirSize(dir, budgetMs = 4000) {
  const start = Date.now();
  let total = 0;
  const stack = [dir];
  while (stack.length) {
    if (Date.now() - start > budgetMs) break;
    const cur = stack.pop();
    let ents;
    try { ents = fs.readdirSync(cur, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      const p = path.join(cur, e.name);
      try {
        if (e.isDirectory()) stack.push(p);
        else if (e.isFile()) total += fs.statSync(p).size;
      } catch { /* 无权限跳过 */ }
    }
  }
  return total;
}

/**
 * 移入回收站（可还原）。recursive 时按目录处理。
 * 用 Microsoft.VisualBasic.FileIO.FileSystem，带回退到永久删除。
 */
function toRecycleBin(targets, recursive = true) {
  const list = [].concat(targets).filter(Boolean);
  if (!list.length) return { ok: true, count: 0 };
  const ps = list.map((p) => {
    const safe = p.replace(/'/g, "''");
    const isDir = fs.existsSync(p) && fs.statSync(p).isDirectory();
    if (isDir) {
      return `if (Test-Path -LiteralPath '${safe}') { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory('${safe}','OnlyErrorDialogs','SendToRecycleBin') }`;
    }
    return `if (Test-Path -LiteralPath '${safe}') { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile('${safe}','OnlyErrorDialogs','SendToRecycleBin') }`;
  }).join('; ');
  const script = `Add-Type -AssemblyName Microsoft.VisualBasic; ${ps}`;
  try {
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      stdio: 'pipe', timeout: 120000, windowsHide: true,
    });
    return { ok: true, count: list.length };
  } catch (e) {
    return { ok: false, error: String(e.stderr || e.message || e) };
  }
}

/* ------------------------------ 卸载程序探测 ------------------------------ */
const UNINST_RE = /(unins|uninst|uninstal|uninstall|uninstaller|反安装|卸载)/i;
const JUNK_DIR = /^(redist|_commonredist|engine|node_modules|\.git|directx|vcredist|support|dx)$/i;

function uninstScore(p) {
  const base = path.basename(p).toLowerCase();
  let s = 0;
  if (/unins\d*\.exe$/.test(base)) s += 5;      // Inno Setup 常见
  if (/uninstall|uninst/.test(base)) s += 3;
  if (base.includes('卸载')) s += 3;
  try { s += Math.min(2, fs.statSync(p).size / (5 * 1024 * 1024)); } catch { }
  return s;
}

/**
 * 在游戏目录里找卸载程序（先根目录，再往下 2 层，跳过 redist/engine 之类）
 * @returns {string|null} 卸载程序完整路径
 */
function findUninstaller(dir, depth = 2) {
  if (!dir || !pathExists(dir)) return null;
  const queue = [{ d: dir, lv: 0 }];
  let visited = 0;
  while (queue.length && visited < 80) {
    const { d, lv } = queue.shift();
    visited++;
    let ents;
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    const cands = [];
    for (const e of ents) {
      if (e.isDirectory()) {
        if (lv < depth && !JUNK_DIR.test(e.name)) queue.push({ d: path.join(d, e.name), lv: lv + 1 });
        continue;
      }
      if (!e.isFile() || !/\.exe$/i.test(e.name)) continue;
      if (UNINST_RE.test(e.name)) cands.push(path.join(d, e.name));
    }
    if (cands.length) return cands.sort((a, b) => uninstScore(b) - uninstScore(a))[0];
  }
  return null;
}

/** 目录里还有没有 exe（深度 2），用于判断卸载是否已完成 */
function hasAnyExe(dir) {
  if (!dir || !pathExists(dir)) return false;
  const queue = [{ d: dir, lv: 0 }];
  let visited = 0;
  while (queue.length && visited < 40) {
    const { d, lv } = queue.shift();
    visited++;
    let ents;
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      if (e.isDirectory()) {
        if (lv < 2) queue.push({ d: path.join(d, e.name), lv: lv + 1 });
        continue;
      }
      if (/\.exe$/i.test(e.name)) return true;
    }
  }
  return false;
}

function findBy(lib, key) {
  const k = String(key || '').trim();
  if (!k) return null;
  return (
    lib.games.find((g) => g.id === k) ||
    lib.games.find((g) => g.name === k) ||
    lib.games.find((g) => g.name.toLowerCase() === k.toLowerCase()) ||
    lib.games.find((g) => g.name.includes(k)) ||
    null
  );
}

/** 新增或按 name/dir 合并 */
function upsertGame(lib, input) {
  const now = new Date().toISOString();
  const dir = input.dir || (input.exe ? guessRoot(input.exe) : '');
  const id = input.id || makeId(input.name, dir);
  let g = lib.games.find((x) => x.id === id);
  const base = {
    id,
    name: input.name,
    tags: normalizeTags(input.tags),
    group: input.group || guessGroup(dir || input.exe || ''),
    dir,
    exe: input.exe || '',
    lnk: input.lnk || '',
    steam: input.steam ? String(input.steam) : '',
    url: input.url || '',
    sizeBytes: Number(input.sizeBytes || 0),
    desc: input.desc || '',
    cover: input.cover || null,
    favorite: !!input.favorite,
    hidden: false,
    playCount: 0,
    playSeconds: 0,
    lastPlayedAt: null,
    addedAt: now,
    source: input.source || 'manual',
  };
  if (g) {
    Object.assign(g, {
      name: input.name ?? g.name,
      tags: input.tags !== undefined ? normalizeTags(input.tags) : g.tags,
      group: input.group ?? g.group,
      dir: dir || g.dir,
      exe: input.exe ?? g.exe,
      lnk: input.lnk ?? g.lnk,
      steam: input.steam || g.steam || '',
      url: input.url || g.url || '',
      sizeBytes: input.sizeBytes ?? g.sizeBytes,
      desc: input.desc ?? g.desc,
      cover: input.cover ?? g.cover,
      favorite: input.favorite ?? g.favorite,
    });
    return { game: g, created: false };
  }
  g = base;
  lib.games.push(g);
  return { game: g, created: true };
}

function normalizeTags(tags) {
  if (!tags) return [];
  const arr = Array.isArray(tags) ? tags : String(tags).split(/[,，/|、]/);
  const out = [];
  for (const t of arr) {
    const v = String(t).trim();
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}

function guessGroup(p) {
  const m = String(p).match(/^([A-Za-z]):\\/);
  return m ? m[1].toUpperCase() + ' 盘' : '';
}

/** exe 藏在 bin\Win64\Binaries 这类子目录时，向上回溯到真正的游戏根目录 */
const SUBDIR_HINT = /^(win64|win32|bin|bin64|binaries|x64|x86|game|games|release|dist|build)$/i;
function guessRoot(exePath) {
  if (!exePath) return '';
  let dir = path.dirname(exePath);
  for (let i = 0; i < 3; i++) {
    const parent = path.dirname(dir);
    if (parent === dir) break;
    if (SUBDIR_HINT.test(path.basename(dir))) dir = parent;
    else break;
  }
  return dir;
}

/** 扫描时目录名是 Build.2666 / 1.0.3 这种版本号，就往上取一层真名 */
const VERSIONISH = /^(build[._\- ]?\d*|v?\d+(\.\d+)+|\d{3,}|pc|game|games|bin|win32|win64|x64|binaries|client|app)$/i;
function prettyName(dir) {
  let cur = dir;
  let name = path.basename(cur);
  for (let i = 0; i < 3 && VERSIONISH.test(name); i++) {
    const up = path.dirname(cur);
    if (up === cur) break;
    cur = up;
    name = path.basename(cur);
  }
  return name;
}

module.exports = {
  ROOT, DATA_DIR, COVER_DIR, THUMB_DIR, LIB_FILE, CONFIG_FILE,
  POINTER_FILE, baseDir, readPointer, setDataDir, resetDataDir, migrateDataDir,
  thumbFile, thumbStale, thumbUrl, makeThumb,
  DEFAULT_CONFIG, DEFAULT_SCAN_ROOTS,
  readConfig, writeConfig,
  ensureDirs, readLib, writeLib, makeId,
  parseSize, fmtSize, fmtDuration,
  coverFile, coverUrl, saveCover, saveCoverBuffer,
  pathExists, dirSize, toRecycleBin,
  findUninstaller, hasAnyExe,
  findBy, upsertGame, normalizeTags, guessGroup, guessRoot, prettyName,
};