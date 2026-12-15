/**
 * 元数据层：游戏简介 + 封面。
 * 源优先级：RAWG（需 key，可在界面/配置里填）→ VNDB（免 key，覆盖视觉小说）→ 无
 * 所有结果按 <data>/meta/<id>.json 缓存，默认 7 天内不重复请求。
 */
const fs = require('fs');
const path = require('path');
const store = require('./store.cjs');

const META_DIR = path.join(store.DATA_DIR, 'meta');
const CACHE_MS = 7 * 24 * 3600 * 1000;
const UA = 'GameDeck/1.0 (+local desktop app)';

const ensure = () => fs.mkdirSync(META_DIR, { recursive: true });
const cacheFile = (id) => path.join(META_DIR, id + '.json');

function readCache(id, maxAge = CACHE_MS) {
  try {
    const o = JSON.parse(fs.readFileSync(cacheFile(id), 'utf8'));
    if (maxAge > 0 && Date.now() - new Date(o.fetchedAt).getTime() > maxAge) return null;
    return o;
  } catch { return null; }
}

function writeCache(id, obj) {
  ensure();
  const out = { ...obj, id, fetchedAt: new Date().toISOString() };
  fs.writeFileSync(cacheFile(id), JSON.stringify(out, null, 2), 'utf8');
  return out;
}

/** 「【JD224】xxx_v1.2 官中-全DLC」→「xxx」 */
function cleanName(raw) {
  let s = String(raw || '');
  s = s.replace(/【[^】]*】/g, ' ').replace(/\[[^\]]*\]/g, ' ');
  s = s.replace(/（[^）]*）/g, ' ').replace(/\([^)]*\)/g, ' ');
  s = s.replace(/\bBuild[._ ]?\d+/gi, ' ');
  s = s.replace(/\bv?\d+(\.\d+)+/g, ' ');
  s = s.replace(/\b(官中|中文|全DLC|免安装|绿色版|豪华版|破解版|PC)\b/gi, ' ');
  return s.replace(/\s+/g, ' ').trim() || String(raw || '').trim();
}

const norm = (s) => String(s || '').toLowerCase().replace(/[\s:：\-–—·'"!?,.]/g, '');

/**
 * 名称相似度打分。子串命中要求两个名字长度接近，否则「治愈」会把
 * 「治愈我的瘾 第三章」当成命中——这是实测踩过的坑。
 */
function scoreName(cand, target) {
  if (!cand || !target) return 0;
  if (cand === target) return 100;
  const min = Math.min(cand.length, target.length);
  const max = Math.max(cand.length, target.length);
  if (min >= 3 && min / max >= 0.55 && (cand.includes(target) || target.includes(cand))) return 55;
  return 10;
}

async function httpGet(url, opts = {}, timeout = 15000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(url, { ...opts, signal: ctl.signal, headers: { 'User-Agent': UA, ...(opts.headers || {}) } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return Buffer.from(await res.arrayBuffer());
  } finally { clearTimeout(t); }
}

async function httpJson(url, opts = {}, timeout = 15000) {
  return JSON.parse((await httpGet(url, opts, timeout)).toString('utf8'));
}

/* --------------------------------- RAWG --------------------------------- */
async function rawgSearch(name, key) {
  const url = `https://api.rawg.io/api/games?key=${encodeURIComponent(key)}&search=${encodeURIComponent(name)}&page_size=8`;
  const j = await httpJson(url);
  const items = j.results || [];
  if (!items.length) return null;
  const target = norm(name);
  let best = null, bestScore = 0;
  for (const it of items) {
    let score = scoreName(norm(it.name), target);
    if (/dlc|demo|soundtrack|artbook|playtest|bundle/i.test(it.name)) score -= 60;
    const reached = Number(it.added || 0) > 0 ? Math.min(10, Number(it.added) / 500) : 0;
    score += reached;
    if (it.tba) score -= 5;
    if (score > bestScore) { bestScore = score; best = it; }
  }
  return bestScore >= 40 ? best : null;
}

/** RAWG 的英文类型 → 库里用的中文分类 */
const GENRE_ZH = {
  Action: '动作',
  Indie: '独立',
  RPG: '角色扮演',
  Adventure: '冒险',
  Strategy: '策略',
  Shooter: '射击',
  Simulation: '模拟',
  Casual: '休闲',
  Puzzle: '解谜',
  Platformer: '平台跳跃',
  Racing: '竞速',
  Sports: '体育',
  Fighting: '格斗',
  Arcade: '街机',
  'Massively Multiplayer': '网游',
  Family: '家庭',
  Card: '卡牌',
  'Board Games': '桌游',
  Educational: '教育',
};

async function rawgDetail(game, key) {
  const slug = game.slug || game.id;
  const j = await httpJson(`https://api.rawg.io/api/games/${slug}?key=${encodeURIComponent(key)}`);
  const desc = String(j.description_raw || j.description || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const names = (arr, f) => (arr || []).map((x) => x[f || 'name']).filter(Boolean);
  const fields = {
    nameOriginal: j.name_original || '',
    genres: names(j.genres),
    tags: names(j.tags).slice(0, 12),
    platforms: (j.platforms || []).map((p) => (p.platform && p.platform.name) || '').filter(Boolean),
    developers: names(j.developers),
    publishers: names(j.publishers),
    esrb: (j.esrb_rating && j.esrb_rating.name) || '',
    stores: (j.stores || []).map((s) => (s.store && s.store.name) || '').filter(Boolean),
    website: j.website || '',
    metacritic: j.metacritic || 0,
    metacriticUrl: j.metacritic_url || '',
    playtime: j.playtime || 0,
    ratingsCount: j.ratings_count || 0,
    reviewsCount: j.reviews_count || 0,
    redditUrl: j.reddit_url || '',
    added: j.added || 0,
    backgroundImage: j.background_image || '',
    backgroundExtra: j.background_image_additional || '',
    screenshots: (j.short_screenshots || []).map((s) => s.image).slice(0, 4),
  };
  return {
    source: 'rawg',
    key: String(slug),
    title: j.name_original || j.name,
    released: j.released || '',
    rating: j.rating || 0,
    genres: fields.genres,
    desc: desc.slice(0, 600),
    coverUrl: j.background_image || '',
    coverExtra: j.background_image_additional || '',
    screenshots: fields.screenshots,
    fields,
  };
}

/* --------------------------------- VNDB --------------------------------- */
async function vndbSearch(name) {
  const body = {
    filters: ['search', '=', name],
    fields: 'id,title,alttitle,released,rating,image.url,description,length_minutes,tags.name',
    results: 5,
    sort: 'searchrank',
  };
  const j = await httpJson('https://api.vndb.org/kana/vn', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }, 20000);
  const items = j.results || [];
  if (!items.length) return null;
  const target = norm(name);
  let best = null, bestScore = 0;
  for (const it of items) {
    let score = 0;
    for (const c of [it.title, it.alttitle].filter(Boolean).map(norm)) score = Math.max(score, scoreName(c, target));
    if (it.image && it.image.url) score += 10;
    if (score > bestScore) { bestScore = score; best = it; }
  }
  if (bestScore < 45) return null;
  const desc = String(best.description || '').replace(/\[url=[^\]]*\]|\[\/url\]|\[spoiler\]|\[\/spoiler\]/g, ' ')
    .replace(/\s+/g, ' ').trim();
  return {
    source: 'vndb',
    key: best.id,
    title: best.title,
    released: best.released || '',
    rating: best.rating ? Number((best.rating / 10).toFixed(1)) : 0,
    genres: [],
    desc: desc.slice(0, 600),
    coverUrl: (best.image && best.image.url) || '',
    screenshots: [],
  };
}

/* -------------------------------- Bangumi -------------------------------- */
/* bangumi.tv 免费开放，中文条目覆盖国产游戏最好；封面在 lain.bgm.tv */
async function bgmSearch(name) {
  const body = { keyword: String(name), filter: { type: [4] } }; // type 4 = 游戏
  const j = await httpJson('https://api.bgm.tv/v0/search/subjects?limit=8', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
    body: JSON.stringify(body),
  }, 15000);
  const items = j.data || [];
  if (!items.length) return null;
  const target = norm(name);
  let best = null, bestScore = 0;
  for (const it of items) {
    let score = 0;
    for (const c of [it.name_cn, it.name].filter(Boolean).map(norm)) score = Math.max(score, scoreName(c, target));
    if (/番外|扩展包|资料片|DLC|原声|设定集|测试版/i.test(String(it.name_cn || it.name))) score -= 45;
    const imgs = it.images || {};
    if (imgs.large || imgs.common) score += 8;
    if (it.rating && Number(it.rating.score) > 0) score += 3;
    if (score > bestScore) { bestScore = score; best = it; }
  }
  if (bestScore < 45) return null;
  const imgs = best.images || {};
  const summary = String(best.summary || '')
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
  return {
    source: 'bangumi',
    key: String(best.id),
    title: best.name_cn || best.name,
    released: best.date || '',
    rating: best.rating && best.rating.score ? Number((Number(best.rating.score) / 10).toFixed(1)) : 0,
    genres: [],
    desc: summary.slice(0, 600),
    coverUrl: imgs.large || imgs.common || imgs.medium || '',
    screenshots: [],
  };
}

/** 候选搜索词：中文名 → 目录里的英文名 → 手写别名表 */
function candidates(game) {
  const out = [];
  const push = (s) => {
    const v = String(s || '').trim();
    if (v && !out.some((x) => norm(x) === norm(v))) out.push(v);
  };
  push(cleanName(game.name));
  const base = game.dir ? path.basename(String(game.dir)) : '';
  if (base && /^[\x20-\x7e]+$/.test(base) && base.length >= 3) push(cleanName(base));
  push(game.alias || '');
  try {
    const table = JSON.parse(fs.readFileSync(path.join(store.DATA_DIR, 'aliases.json'), 'utf8'));
    const hit = table[game.name];
    if (Array.isArray(hit)) hit.forEach(push);
    else if (hit) push(hit);
  } catch { /* 没有别名表就算了 */ }
  return out;
}

/**
 * 取元数据：先读缓存，再按「源优先」跑一遍。
 * 注意顺序是「源 → 候选名」而不是「候选名 → 源」：
 * 配了 RAWG key 时，要把所有候选名（含别名里的英文名）都先喂给 RAWG，
 * 否则中文名在 RAWG 搜不到就立刻掉到 Bangumi，永远轮不到别名。
 */
async function fetchMeta(game, opts = {}) {
  const cached = readCache(game.id, opts.maxAge ?? CACHE_MS);
  if (cached && !opts.force) return { ok: true, cached: true, ...cached };
  const rawgKey = opts.rawgKey || '';
  const names = candidates(game);
  let err = '';

  const passes = [];
  if (rawgKey) passes.push({ tag: 'RAWG', run: async (n) => { const hit = await rawgSearch(n, rawgKey); return hit ? rawgDetail(hit, rawgKey) : null; } });
  passes.push({ tag: 'Bangumi', run: (n) => bgmSearch(n) });
  passes.push({ tag: 'VNDB', run: (n) => vndbSearch(n) });

  for (const pass of passes) {
    for (const name of names) {
      try {
        const data = await pass.run(name);
        if (data) {
          writeCache(game.id, { ...data, query: name });
          return { ok: true, cached: false, ...data };
        }
      } catch (e) { err = (err ? err + ' / ' : '') + pass.tag + ': ' + e.message; }
    }
  }
  return { ok: false, error: err || '所有源都没搜到', query: names.join(' / ') };
}

const hasCJK = (s) => /[\u4e00-\u9fa5]/.test(String(s || ''));

/** RAWG 有些条目的 description 是「Join Our Discord…」这类垃圾，挡掉 */
const JUNK_DESC = /join our discord|about the game|follow us on|^\.{3}$|^tbd$/i;
function descUsable(desc) {
  const s = String(desc || '').trim();
  if (s.length < 60) return false;
  if (JUNK_DESC.test(s.slice(0, 120))) return false;
  return true;
}

/** 把 RAWG 的类型翻成中文并合并进标签（已有标签保留，最多加 4 个） */
function mergeGenres(game, meta) {
  const raw = (meta.genres || []).length ? meta.genres : ((meta.fields && meta.fields.genres) || []);
  if (!raw.length) return 0;
  const tags = Array.isArray(game.tags) ? game.tags.slice() : [];
  let added = 0;
  for (const g of raw) {
    const zh = GENRE_ZH[g] || g;
    if (tags.length >= 8 || added >= 4) break;
    if (!tags.some((t) => t.toLowerCase() === String(zh).toLowerCase())) { tags.push(zh); added++; }
  }
  if (added) game.tags = tags;
  return added;
}

/** 把元数据写回库：简介为空则填，封面没有则下载，类型并入标签 */
async function enrichGame(lib, game, opts = {}) {
  const meta = await fetchMeta(game, opts);
  if (!meta.ok) return meta;
  let changed = false;
  const incoming = meta.desc;
  if (descUsable(incoming)) {
    const incomingZh = hasCJK(incoming);
    const existingZh = hasCJK(game.desc);
    // 中文简介优先：库里已有中文简介时，不拿 RAWG/VNDB 的英文稿把它顶掉，
    // 英文原文另存 meta.descRaw，界面里可以点开看。Bangumi 来的中文稿始终覆盖。
    const keepExisting = !!game.desc && existingZh && !incomingZh && meta.source !== 'bangumi';
    if (!game.desc || !keepExisting) { game.desc = incoming; changed = true; }
    if (keepExisting) { meta.descRaw = incoming; }
  }
  const fields = meta.fields || null;
  game.meta = {
    source: meta.source, key: meta.key, title: meta.title,
    released: meta.released, rating: meta.rating, fetchedAt: new Date().toISOString(),
    ...(fields ? { fields } : {}),
    genres: meta.genres || (fields && fields.genres) || [],
    ...(meta.descRaw ? { descRaw: meta.descRaw } : {}),
  };
  changed = true;
  if (opts.importGenres !== false) {
    const n = mergeGenres(game, meta);
    if (n) changed = true;
  }
  if (meta.coverUrl && opts.replaceCover !== false) {
    // RAWG 的 background_image 常常是游戏截图而不是封面，已有封面时不用它顶掉
    const hasCover = !!store.coverFile(game.id);
    const rawgScreenshot = meta.source === 'rawg' && hasCover && !opts.forceCover;
    if (!rawgScreenshot) {
      try {
        const img = await httpGet(meta.coverUrl, {}, 25000);
        if (img.length > 8000) {
          const ext = /\.png(\?|$)/i.test(meta.coverUrl) ? 'png' : 'jpg';
          store.saveCoverBuffer(game.id, img, ext);
          changed = true;
        }
      } catch { /* 封面失败不影响简介 */ }
    }
  }
  return { ok: true, changed, ...meta };
}

module.exports = { META_DIR, GENRE_ZH, cleanName, readCache, writeCache, fetchMeta, enrichGame, mergeGenres, rawgSearch, vndbSearch, bgmSearch };