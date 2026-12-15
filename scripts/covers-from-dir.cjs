/* 从游戏自己目录里找封面图（很多整合包/网盘资源都自带 cover.jpg / 封面.png）
   只认竖版、够大的图，避免把手机截图当封面。用法：
     node scripts/covers-from-dir.cjs            # 只列候选
     node scripts/covers-from-dir.cjs --apply    # 直接写进 data/covers
*/
const fs = require('fs');
const path = require('path');
const store = require('./store.cjs');

const APPLY = process.argv.includes('--apply');
const NAME_HINT = /(cover|folder|poster|box|封面|海报|图标|icon|logo|title)/i;
const OK_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp']);

function walk(dir, depth, out) {
  if (depth < 0) return;
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (/^(node_modules|_?redist|directx|dotnet|vcredist|engine|binaries|content\/movies)$/i.test(e.name)) continue;
      walk(p, depth - 1, out);
    } else if (OK_EXT.has(path.extname(e.name).toLowerCase())) {
      try {
        const st = fs.statSync(p);
        if (st.size > 30000 && st.size < 12 * 1024 * 1024) out.push({ p, size: st.size, hint: NAME_HINT.test(e.name) ? 1 : 0 });
      } catch {}
    }
  }
}

function imgSize(file) {
  const b = fs.readFileSync(file);
  if (b[0] === 0x89 && b[1] === 0x50) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i < b.length - 9) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      const len = b.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
      }
      i += 2 + len;
    }
  }
  return null;
}

const lib = store.readLib();
const rows = [];
for (const g of lib.games) {
  if (!g.dir || !store.pathExists(g.dir)) continue;
  const cands = [];
  walk(g.dir, 2, cands);
  const scored = [];
  for (const c of cands) {
    const d = imgSize(c.p);
    if (!d || !d.w || !d.h) continue;
    const ar = d.w / d.h;
    if (ar < 0.55 || ar > 0.82) continue;   // 只要竖版
    if (d.w < 260 || d.h < 340) continue;
    scored.push({ ...c, ...d, ar, score: c.hint * 1000 + Math.min(d.w, 900) / 100 + (c.size > 120000 ? 5 : 0) });
  }
  scored.sort((a, b) => b.score - a.score);
  rows.push({ g, best: scored[0], n: scored.length });
}

for (const r of rows) {
  console.log(`${r.g.name}\t${r.n} 张竖图\t${r.best ? path.basename(r.best.p) + ' ' + r.best.w + 'x' + r.best.h : '—'}`);
}

if (APPLY) {
  let done = 0;
  for (const r of rows) {
    if (!r.best) continue;
    const dst = store.coverFile(r.g.id);
    try {
      fs.copyFileSync(r.best.p, dst);
      done++;
    } catch (e) { console.log('复制失败', r.g.name, e.message); }
  }
  console.log('已写入', done, '张');
}