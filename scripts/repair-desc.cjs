#!/usr/bin/env node
/**
 * 修简介：RAWG/VNDB 抓回来的英文稿会把中文简介顶掉，这里用
 * 1) 原始《游戏清单.md》里的中文简介  2) Bangumi 中文条目  两条路恢复。
 * 被替换掉的英文稿不丢，挪到 game.meta.descRaw（详情页可展开看）。
 *
 * 用法：
 *   node scripts/repair-desc.cjs            # 只修「没有中文」的条目
 *   node scripts/repair-desc.cjs --dry      # 只打印，不写库
 */
const fs = require('fs');
const path = require('path');
const store = require('./store.cjs');
const meta = require('./meta.cjs');

const DRY = process.argv.includes('--dry');
const hasCJK = (s) => /[\u4e00-\u9fa5]/.test(String(s || ''));
const JUNK = /join our discord|about the game|add our games to your wishlist|^use arrow keys/i;

const MD_CANDIDATES = [
  'D:\\游戏快捷方式\\游戏清单.md',
  path.join(process.env.USERPROFILE || '', 'Desktop', '游戏清单.md'),
];

function loadMdDesc() {
  const map = new Map();
  const file = MD_CANDIDATES.find((f) => fs.existsSync(f));
  if (!file) return map;
  const text = fs.readFileSync(file, 'utf8');
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith('|')) continue;
    const cells = line.split('|').map((s) => s.trim());
    // ['', 名称, 类型, 大小, 路径, 简介, '']
    if (cells.length < 7) continue;
    const name = cells[1];
    const desc = cells[5];
    if (!name || /^游戏名称$/.test(name) || /^-+$/.test(name)) continue;
    if (desc && hasCJK(desc)) map.set(name, desc);
  }
  return map;
}

(async () => {
  const lib = store.readLib();
  const md = loadMdDesc();
  console.log(`清单中文简介 ${md.size} 条`);

  let fixed = 0, failed = [];
  for (const g of lib.games) {
    const bad = !g.desc || !hasCJK(g.desc) || JUNK.test(g.desc.slice(0, 160));
    if (!bad) continue;

    let next = md.get(g.name) || '';
    let from = '清单';

    if (!next) {
      // 清单里没有（用户后加的游戏）→ 问 Bangumi
      for (const q of [g.name, (g.meta && g.meta.title) || ''].filter(Boolean)) {
        try {
          const b = await meta.bgmSearch(q);
          if (b && hasCJK(b.desc)) { next = b.desc; from = 'Bangumi'; break; }
        } catch { /* 忽略 */ }
        await new Promise((r) => setTimeout(r, 900));
      }
    }

    if (!next) { failed.push(g.name); continue; }
    console.log(`✓ ${g.name}  ← ${from}  ${next.slice(0, 34)}…`);
    if (DRY) continue;
    if (g.desc && g.desc !== next) {
      g.meta = g.meta || {};
      g.meta.descRaw = g.desc;              // 保留英文原稿
      if (!g.meta.descRawSource && g.meta.source) g.meta.descRawSource = g.meta.source;
    }
    g.desc = next;
    fixed++;
  }

  if (!DRY && fixed) store.writeLib(lib);
  console.log(`\n修好 ${fixed} 条${failed.length ? '，仍无中文：' + failed.join('、') : ''}`);
})();