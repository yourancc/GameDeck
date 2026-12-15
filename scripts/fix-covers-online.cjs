#!/usr/bin/env node
/**
 * 用在线资料源（Bangumi / VNDB）给指定游戏补封面，命中不了就删掉旧封面留占位。
 * 用法：node scripts/fix-covers-online.cjs
 * 映射表在下面 TARGETS，按需改。
 */
const fs = require('fs');
const http = require('http');
const https = require('https');
const store = require('./store.cjs');
const meta = require('./meta.cjs');

const TARGETS = [
  { name: '這個面試有點硬2', queries: ['面試有點硬', '面试有点硬', 'The Interview'] },
  { name: '光明领主', queries: ['Bright Lord'] },
  { name: '模拟老爹', queries: ['Sim Daddy'] },
  { name: '湮灭', queries: ['湮灭 游戏', 'Annihilated Reverie'] },
  { name: '还不错的修仙搜打撤', queries: ['修仙搜打撤'] },
];

function download(url, redirect = 0) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https') ? https : http;
    const req = lib.get(url, { headers: { 'User-Agent': 'GameDeck/1.0' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirect < 4) {
        res.resume();
        return resolve(download(res.headers.location, redirect + 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
    });
    req.on('error', reject);
    req.setTimeout(25000, () => req.destroy(new Error('timeout')));
  });
}

(async () => {
  const lib = store.readLib();
  for (const t of TARGETS) {
    const g = lib.games.find((x) => x.name === t.name) || lib.games.find((x) => x.name.includes(t.name));
    if (!g) { console.log(`✗ 库里没有「${t.name}」`); continue; }
    let hit = null;
    for (const q of t.queries) {
      try {
        const b = await meta.bgmSearch(q);
        if (b && b.coverUrl) { hit = b; break; }
      } catch (e) { /* 忽略，换下一个 */ }
      try {
        const v = await meta.vndbSearch(q);
        if (v && v.coverUrl) { hit = v; break; }
      } catch (e) { /* 忽略 */ }
      await new Promise((r) => setTimeout(r, 900));
    }
    if (hit) {
      try {
        const buf = await download(hit.coverUrl);
        if (buf.length > 8000) {
          store.saveCoverBuffer(g.id, buf, /\.png(\?|$)/i.test(hit.coverUrl) ? 'png' : 'jpg');
          console.log(`✓ ${g.name}  [${hit.source}] ${hit.title}  ${(buf.length / 1024).toFixed(0)}KB`);
          continue;
        }
      } catch (e) { console.log(`  ↳ ${g.name} 下载失败：${e.message}`); }
    }
    const f = store.coverFile(g.id);
    if (f) { fs.unlinkSync(f); console.log(`— ${g.name} 没有可靠封面，已删旧图改用渐变占位`); }
    else console.log(`— ${g.name} 保持占位`);
  }
})();