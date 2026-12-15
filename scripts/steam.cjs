/**
 * Steam 支持：从 steam:// 链接（桌面 .url 快捷方式 / 浏览器拖进来的链接）识别 appid，
 * 再用 Steam 官方商店接口（SteamDB 的数据也来自这里）补齐名字、简介、类型、封面。
 *
 * 网络实测（本机）：store.steampowered.com/api/appdetails 通、steamstatic CDN 通；
 * steamdb.info 被 Cloudflare 挡 403，所以不走 SteamDB 抓取。
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const store = require('./store.cjs');

const STEAM_DIR = path.join(store.DATA_DIR, 'steam');
const CACHE_MS = 7 * 24 * 3600 * 1000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) GameDeck/1.0';
const CDN = 'https://cdn.cloudflare.steamstatic.com/steam/apps';
const SHARED = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps';

const ensure = () => fs.mkdirSync(STEAM_DIR, { recursive: true });
const cacheFile = (appid) => path.join(STEAM_DIR, appid + '.json');

/* --------------------------------- 链接解析 -------------------------------- */

/**
 * 认这些写法：
 *   steam://rungameid/2949580        steam://run/2949580
 *   steam://install/2949580          steam://store/2949580
 *   https://store.steampowered.com/app/2949580/xxx/
 *   2949580
 */
function parseAppid(input) {
  const s = String(input || '').trim();
  if (!s) return '';
  if (/^\d{3,8}$/.test(s)) return s;
  const m =
    s.match(/steam:\/\/(?:rungameid|run|install|store|launch|url\/[a-z]*\/?)\/?(\d{3,8})/i) ||
    s.match(/store\.steampowered\.com\/app\/(\d{3,8})/i) ||
    s.match(/\/(\d{3,8})(?:[/?#]|$)/);
  return m ? m[1] : '';
}

/** .url（Internet 快捷方式）就是 ini：找 URL= 那一行 */
function readUrlFile(p) {
  try {
    const txt = fs.readFileSync(p, 'utf8');
    const m = txt.match(/^\s*URL\s*=\s*(.+)$/im);
    return m ? m[1].trim() : '';
  } catch { return ''; }
}

/** 任意路径 / 文本 → { appid, url } 或 null */
function fromInput(p) {
  const s = String(p || '').trim();
  if (/^steam:\/\//i.test(s) || /store\.steampowered\.com\/app\//i.test(s)) {
    const appid = parseAppid(s);
    return appid ? { appid, url: 'steam://rungameid/' + appid } : null;
  }
  if (/\.url$/i.test(s) && store.pathExists(s)) {
    const u = readUrlFile(s);
    const appid = parseAppid(u);
    return appid ? { appid, url: u || 'steam://rungameid/' + appid, name: path.basename(s, path.extname(s)) } : null;
  }
  return null;
}

/* --------------------------------- 商店数据 -------------------------------- */

async function httpJson(url, timeout = 12000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return JSON.parse(Buffer.from(await res.arrayBuffer()).toString('utf8'));
  } finally { clearTimeout(t); }
}

function readCache(appid, maxAge = CACHE_MS) {
  try {
    const o = JSON.parse(fs.readFileSync(cacheFile(appid), 'utf8'));
    if (maxAge > 0 && Date.now() - new Date(o.fetchedAt).getTime() > maxAge) return null;
    return o;
  } catch { return null; }
}

function writeCache(appid, obj) {
  ensure();
  const out = { ...obj, appid: String(appid), fetchedAt: new Date().toISOString() };
  fs.writeFileSync(cacheFile(appid), JSON.stringify(out, null, 2), 'utf8');
  return out;
}

const stripTags = (html) =>
  String(html || '')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();

/** 取单个 app 的商店数据（带 7 天缓存） */
async function fetchApp(appid, opts = {}) {
  const cached = readCache(appid, opts.maxAge ?? CACHE_MS);
  if (cached && !opts.force) return { ok: true, cached: true, ...cached };
  const lang = opts.lang || 'schinese';
  const url = `https://store.steampowered.com/api/appdetails?appids=${appid}&l=${lang}&cc=cn`;
  const j = await httpJson(url);
  const node = j && j[appid];
  if (!node || !node.success || !node.data) {
    return { ok: false, error: 'Steam 查不到这个 appid（可能是锁区/下架/非游戏）', appid: String(appid) };
  }
  const d = node.data;
  const descZh = stripTags(d.short_description || '');
  const descFull = stripTags(d.detailed_description || '');
  const out = {
    source: 'steam',
    appid: String(appid),
    name: d.name || '',
    type: d.type || '',
    isFree: !!d.is_free,
    released: (d.release_date && d.release_date.date) || '',
    comingSoon: !!(d.release_date && d.release_date.coming_soon),
    developers: d.developers || [],
    publishers: d.publishers || [],
    genres: (d.genres || []).map((g) => g.description).filter(Boolean),
    categories: (d.categories || []).map((c) => c.description).filter(Boolean),
    platforms: Object.entries(d.platforms || {}).filter(([, v]) => v).map(([k]) =>
      ({ windows: 'Windows', mac: 'macOS', linux: 'Linux' }[k] || k)),
    metacritic: (d.metacritic && d.metacritic.score) || 0,
    metacriticUrl: (d.metacritic && d.metacritic.url) || '',
    recommendations: (d.recommendations && d.recommendations.total) || 0,
    website: d.website || '',
    header: d.header_image || '',
    screenshots: (d.screenshots || []).map((s) => s.path_full).slice(0, 4),
    price: d.is_free ? '免费' : ((d.price_overview && d.price_overview.final_formatted) || ''),
    dlcCount: (d.dlc || []).length,
    desc: descZh,
    descFull,
  };
  return { ok: true, cached: false, ...writeCache(appid, out) };
}

/** 竖版封面候选：Steam 的 library_600x900 正好是 2:3，和封面墙一致 */
function coverCandidates(appid) {
  return [
    `${CDN}/${appid}/library_600x900.jpg`,
    `${CDN}/${appid}/library_600x900_2x.jpg`,
    `${SHARED}/${appid}/library_600x900.jpg`,
    `${CDN}/${appid}/header.jpg`,
    `${CDN}/${appid}/capsule_616x353.jpg`,
  ];
}

/** 转成库里 meta 的结构（和 RAWG / Bangumi 保持一致，界面资料卡直接吃） */
function toMeta(app) {
  const fields = {
    nameOriginal: app.name || '',
    genres: app.genres || [],
    tags: (app.categories || []).slice(0, 10),
    platforms: app.platforms || [],
    developers: app.developers || [],
    publishers: app.publishers || [],
    stores: ['Steam'],
    website: app.website || '',
    metacritic: app.metacritic || 0,
    metacriticUrl: app.metacriticUrl || '',
    added: app.recommendations || 0,
    screenshots: app.screenshots || [],
    steamAppid: app.appid,
    reviewScore: app.recommendations ? app.recommendations.toLocaleString() + ' 条评测' : '',
    price: app.price || '',
    dlcCount: app.dlcCount || 0,
  };
  if (app.descFull) fields.descFull = app.descFull.slice(0, 1200);
  return {
    source: 'steam',
    key: app.appid,
    title: app.name || '',
    released: app.released || '',
    rating: app.metacritic ? Number((app.metacritic / 20).toFixed(1)) : 0,
    genres: app.genres || [],
    desc: (app.desc || '').slice(0, 600),
    descRaw: app.descFull ? app.descFull.slice(0, 800) : '',
    coverUrl: coverCandidates(app.appid)[0],
    screenshots: app.screenshots || [],
    fields,
  };
}

/** 下载第一张能用的封面 */
async function downloadCover(appid) {
  for (const url of coverCandidates(appid)) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 20000);
      const res = await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': UA } });
      clearTimeout(t);
      if (!res.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 8000) continue;
      const ext = /\.png$/i.test(url) ? 'png' : 'jpg';
      store.saveCoverBuffer(appid2id(appid), buf, ext);
      return url;
    } catch { /* 换下一张 */ }
  }
  return '';
}

/* 封面文件按游戏 id 存，这里要知道 id，所以调用前先绑定 */
let idForAppid = {};
function bindId(appid, id) { idForAppid[String(appid)] = id; }
const appid2id = (appid) => idForAppid[String(appid)] || 'steam_' + appid;

/**
 * 把 Steam 数据写进库里的游戏：名字（占位名才覆盖）、简介、资料卡、官方竖版封面。
 * opts: { force, replaceCover, importGenres, save(lib) }
 */
async function enrichGame(lib, game, opts = {}) {
  const appid = String(game.steam || '');
  if (!appid) return { ok: false, error: '没有 steam appid' };
  bindId(appid, game.id);
  const r = await fetchApp(appid, { force: opts.force, lang: opts.lang });
  if (!r.ok) return r;
  const m = toMeta(r);
  let changed = false;

  // 占位名（Steam 游戏 2949580）/ 目录码名（LIUYIN_JJ、METAGHOST）被真实名字替换
  const placeholder = /^steam\s*(游戏)?\s*\d*$/i.test(String(game.name || '').trim());
  const codeName = /^[A-Za-z0-9 _\-.]{3,}$/.test(String(game.name || '').trim()) &&
    (/_/.test(game.name) || game.name === String(game.name).toUpperCase());
  if (m.title && (placeholder || codeName || !game.name || opts.forceName)) {
    if (game.name && game.name !== m.title && !placeholder) game.prevName = game.name;
    game.name = m.title;
    changed = true;
  }
  if (m.desc && (!game.desc || opts.force)) { game.desc = m.desc; changed = true; }
  game.meta = {
    source: m.source, key: m.key, title: m.title, released: m.released,
    rating: m.rating, fetchedAt: new Date().toISOString(),
    genres: m.genres, fields: m.fields,
    ...(m.descRaw ? { descRaw: m.descRaw } : {}),
  };
  changed = true;
  if (opts.importGenres !== false) {
    const tags = Array.isArray(game.tags) ? game.tags.slice() : [];
    let added = 0;
    for (const g of m.genres) {
      if (tags.length >= 8 || added >= 4) break;
      if (!tags.some((t) => t.toLowerCase() === String(g).toLowerCase())) { tags.push(g); added++; }
    }
    if (added) { game.tags = tags; changed = true; }
  }
  if (opts.replaceCover !== false) {
    const url = await downloadCover(appid);
    if (url) changed = true;
  }
  // 安装目录（能找到就记下来，方便「打开目录」和磁盘体检）
  if (!game.dir) {
    const dir = findInstallDir(appid);
    if (dir) { game.dir = dir; changed = true; }
  }
  return { ok: true, changed, ...m, name: game.name, desc: game.desc };
}

/* -------------------------------- 安装目录 -------------------------------- */

/** 从注册表拿 Steam 根目录 */
function steamRoot() {
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], {
      encoding: 'utf8', windowsHide: true, timeout: 5000,
    });
    const m = out.match(/SteamPath\s+REG_SZ\s+(.+)/i);
    if (m) return m[1].trim().replace(/\//g, '\\');
  } catch { /* 试默认路径 */ }
  for (const p of ['C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam', 'D:\\Steam']) {
    if (store.pathExists(p)) return p;
  }
  return '';
}

/** 所有库目录：主库 + libraryfolders.vdf 里的 */
function libraryDirs(root) {
  const out = [];
  const push = (p) => { if (p && !out.some((x) => x.toLowerCase() === p.toLowerCase())) out.push(p); };
  push(root);
  const vdf = path.join(root, 'steamapps', 'libraryfolders.vdf');
  try {
    const txt = fs.readFileSync(vdf, 'utf8');
    for (const m of txt.matchAll(/"path"\s+"([^"]+)"/g)) push(m[1].replace(/\\\\/g, '\\'));
  } catch { /* 老版本没有这个文件 */ }
  return out;
}

/** appmanifest_<appid>.acf 里有 installdir，拼出真实安装目录 */
function findInstallDir(appid) {
  const root = steamRoot();
  if (!root) return '';
  for (const lib of libraryDirs(root)) {
    const acf = path.join(lib, 'steamapps', `appmanifest_${appid}.acf`);
    if (!store.pathExists(acf)) continue;
    try {
      const txt = fs.readFileSync(acf, 'utf8');
      const m = txt.match(/"installdir"\s+"([^"]+)"/i);
      if (!m) continue;
      const dir = path.join(lib, 'steamapps', 'common', m[1]);
      if (store.pathExists(dir)) return dir;
    } catch { /* 下一个库 */ }
  }
  return '';
}

const launchUrl = (appid) => 'steam://rungameid/' + appid;
const storeUrl = (appid) => 'https://store.steampowered.com/app/' + appid + '/';
const uninstallUrl = (appid) => 'steam://uninstall/' + appid;

const normName = (s) => String(s || '').toLowerCase().replace(/[\s:：\-–—_·'"!?,.]/g, '');

/**
 * 库里是不是已经有这一款了？
 * 依次按 appid → 安装目录（exe 在目录里也算）→ 名字 匹配，
 * 命中就复用原条目（把 steam 字段补上），避免同一个游戏出现两条。
 */
function findExisting(lib, appid, name) {
  const a = String(appid || '');
  const byApp = lib.games.find((g) => String(g.steam || '') === a);
  if (byApp) return { game: byApp, how: 'appid', dir: findInstallDir(a) };

  const dir = findInstallDir(a);
  if (dir) {
    const d = dir.replace(/\\+$/, '').toLowerCase();
    const byDir = lib.games.find((g) => {
      const gd = String(g.dir || '').replace(/\\+$/, '').toLowerCase();
      const ge = String(g.exe || '').toLowerCase();
      return gd === d || (ge && ge.startsWith(d + '\\'));
    });
    if (byDir) return { game: byDir, how: 'dir', dir };
  }

  const n = normName(name);
  if (n.length >= 2) {
    const byName = lib.games.find((g) => normName(g.name) === n);
    if (byName) return { game: byName, how: 'name', dir };
  }
  return { game: null, dir };
}

module.exports = {
  STEAM_DIR, parseAppid, readUrlFile, fromInput, fetchApp, toMeta,
  coverCandidates, enrichGame, findInstallDir, steamRoot, libraryDirs,
  launchUrl, storeUrl, uninstallUrl, bindId, findExisting,
};