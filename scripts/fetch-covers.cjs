#!/usr/bin/env node
/**
 * 批量补封面：Steam 商店 → Steam CDN 竖版海报；抓不到再退回 Bing 图片搜索。
 * 用法：
 *   node scripts/fetch-covers.cjs                 # 给所有还没封面的游戏抓
 *   node scripts/fetch-covers.cjs --force         # 全部重抓
 *   node scripts/fetch-covers.cjs --only 双影奇境
 *   node scripts/fetch-covers.cjs --dry           # 只打印会抓什么
 */
const fs = require('fs');
const path = require('path');
const store = require('./store.cjs');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36';
const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const opt = (k) => {
  const i = argv.indexOf(k);
  return i >= 0 ? argv[i + 1] : null;
};

const FORCE = has('--force');
const DRY = has('--dry');
const ONLY = opt('--only') ? opt('--only').split('|').map((s) => s.trim()).filter(Boolean) : null;

/* ------------------------------ 工具函数 ------------------------------ */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function httpGet(url, timeout = 15000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(url, {
      signal: ctl.signal,
      headers: {
        'User-Agent': UA,
        'Accept': 'text/html,application/json,image/*,*/*',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        'Referer': 'https://www.bing.com/',
      },
      redirect: 'follow',
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return Buffer.from(await res.arrayBuffer());
  } finally {
    clearTimeout(t);
  }
}

/** 读图片宽高（jpg/png/webp 足够用） */
function imageSize(buf) {
  // PNG
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) {
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), type: 'png' };
  }
  // GIF
  if (buf.slice(0, 3).toString() === 'GIF') {
    return { w: buf.readUInt16LE(6), h: buf.readUInt16LE(8), type: 'gif' };
  }
  // WEBP (VP8X / VP8)
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') {
    const kind = buf.slice(12, 16).toString();
    if (kind === 'VP8X') return { w: (buf.readUIntLE(24, 3) & 0xffffff) + 1, h: (buf.readUIntLE(27, 3) & 0xffffff) + 1, type: 'webp' };
    return { w: 0, h: 0, type: 'webp' };
  }
  // JPEG：扫 SOF 段
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i < buf.length - 9) {
      if (buf[i] !== 0xff) { i++; continue; }
      const m = buf[i + 1];
      const len = buf.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7), type: 'jpg' };
      }
      i += 2 + len;
    }
    return { w: 0, h: 0, type: 'jpg' };
  }
  return null;
}

/** 把「【JD224】xxx_v1.2 官中-全DLC」洗成搜索用的名字 */
function cleanName(raw) {
  let s = String(raw || '');
  s = s.replace(/【[^】]*】/g, ' ');
  s = s.replace(/\[[^\]]*\]/g, ' ');
  s = s.replace(/（[^）]*）/g, ' ');
  s = s.replace(/\([^)]*\)/g, ' ');
  s = s.replace(/\bBuild[._ ]?\d+/gi, ' ');
  s = s.replace(/\bv?\d+(\.\d+)+/g, ' ');
  s = s.replace(/\b(官中|中文|全DLC|免安装|绿色版|豪华版|破解版|PC|win64)\b/gi, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  return s || String(raw || '').trim();
}

/* ------------------------------ 提供方 ------------------------------ */
async function trySteam(name) {
  const q = encodeURIComponent(name);
  const buf = await httpGet(`https://store.steampowered.com/api/storesearch/?term=${q}&l=schinese&cc=CN`);
  const json = JSON.parse(buf.toString('utf8'));
  const items = json.items || [];
  if (!items.length) return null;
  // 名字要沾点边，避免「归家」搜到「归家异途2」这种跑偏
  const norm = (s) => String(s).toLowerCase().replace(/[\s:\-–—·'"!?,.]/g, '');
  const target = norm(name);
  const scored = items
    .map((it) => {
      const n = norm(it.name);
      let score = 0;
      if (n === target) score += 100;
      else if (n.includes(target) || target.includes(n)) score += 60;
      if (/demo|playtest|dedicated server|soundtrack|artbook/i.test(it.name)) score -= 200;
      score += Math.min(20, (it.metascore || 0) / 5);
      return { it, score };
    })
    .sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (!best || best.score < 40) return null;

  const appid = best.it.id;
  const urls = [
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900_2x.jpg`,
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900.jpg`,
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`,
  ];
  for (const u of urls) {
    try {
      const img = await httpGet(u);
      const size = imageSize(img);
      if (img.length > 8000 && size && size.w > 200) {
        return { buf: img, ext: size.type === 'png' ? 'png' : 'jpg', from: 'steam', matched: best.it.name, appid, size };
      }
    } catch { /* 下一个 */ }
  }
  return null;
}

async function tryBing(name) {
  // 三组查询词轮流试，偏「官方海报」而不是随手截图
  const queries = [
    `${name} 游戏 封面 竖版 海报`,
    `${name} steam 封面`,
    `${name} 游戏 主视觉`,
  ];
  const cands = [];
  const seen = new Set();
  for (const q of queries) {
    let html;
    try {
      html = (await httpGet(`https://cn.bing.com/images/search?q=${encodeURIComponent(q)}&form=HDRSC2&first=1&mkt=zh-CN`, 12000)).toString('utf8');
    } catch { continue; }
    const re = /murl&quot;:&quot;(https?:\/\/[^&"]+?)&quot;/g;
    let m;
    while ((m = re.exec(html))) {
      const u = m[1].replace(/\\\//g, '/');
      if (!/\.(jpe?g|png|webp)(\?|$)/i.test(u)) continue;
      if (seen.has(u)) continue;
      seen.add(u);
      cands.push(u);
    }
    if (cands.length >= 24) break;
  }
  if (!cands.length) return null;

  const good = [];
  for (const u of cands.slice(0, 24)) {
    const host = (u.match(/^https?:\/\/([^/]+)/) || [])[1] || '';
    // 明显是广告/电商/表情包的图先排除
    if (/alicdn|taobao|tmall|jd\.com|zhimg|baidu\.com\/sf|gifting|sohu|zhihu|weibo|xhscdn/i.test(host)) continue;
    try {
      const img = await httpGet(u, 12000);
      if (img.length < 20000) continue;
      const size = imageSize(img);
      if (!size || !size.w || size.w < 300) continue;
      const ratio = size.h / size.w;
      if (ratio < 0.45) continue;                     // 太扁的横图不要
      let score = 0;
      if (/steamstatic|akamai|steamgriddb|imgix/i.test(host)) score += 80;  // 真·Steam 海报
      if (ratio > 1.15) score += 40;                  // 竖版
      else if (ratio > 0.85) score += 22;
      if (size.w >= 600) score += 12;
      if (img.length > 120000) score += 6;
      score += Math.min(20, size.w / 120);
      good.push({ buf: img, ext: size.type === 'png' ? 'png' : 'jpg', size, url: u, host, score });
    } catch { /* 这张挂了 */ }
    if (good.length >= 12) break;
  }
  if (!good.length) return null;
  good.sort((a, b) => b.score - a.score);
  const best = good[0];
  return { buf: best.buf, ext: best.ext, from: 'bing:' + best.host, size: best.size };
}

/* -------------------------------- 主流程 -------------------------------- */
(async () => {
  const lib = store.readLib();
  const list = lib.games.filter((g) => (!ONLY || ONLY.some((k) => g.name.includes(k))));
  const todo = list.filter((g) => FORCE || !store.coverFile(g.id));
  console.log(`库内 ${lib.games.length} 款，本次处理 ${todo.length} 款${FORCE ? '（强制重抓）' : '（缺封面的）'}`);

  const report = [];
  let idx = 0;
  for (const g of todo) {
    idx++;
    const name = cleanName(g.name);
    const tag = `[${idx}/${todo.length}] ${g.name}`;
    if (DRY) { console.log(`${tag}  → 搜索词「${name}」`); continue; }
    let hit = null;
    try { hit = await trySteam(name); } catch (e) { /* 网络问题就往下走 */ }
    if (!hit) {
      try { hit = await tryBing(name); } catch (e) { /* 两个都挂 */ }
    }
    if (hit) {
      store.saveCoverBuffer(g.id, hit.buf, hit.ext);
      report.push({ name: g.name, ok: true, from: hit.from, size: hit.size, matched: hit.matched || '' });
      console.log(`${tag}  ✓ ${hit.from.split(':')[0]} ${hit.size.w}x${hit.size.h}${hit.matched ? ' ← ' + hit.matched : ''}`);
    } else {
      report.push({ name: g.name, ok: false });
      console.log(`${tag}  ✗ 没找到`);
    }
    await sleep(220);
  }

  const ok = report.filter((r) => r.ok).length;
  console.log(`\n完成：成功 ${ok} / ${report.length}`);
  if (report.some((r) => !r.ok)) {
    console.log('未成功：' + report.filter((r) => !r.ok).map((r) => r.name).join('、'));
  }
  fs.writeFileSync(path.join(store.DATA_DIR, 'cover-report.json'), JSON.stringify(report, null, 2), 'utf8');
})();