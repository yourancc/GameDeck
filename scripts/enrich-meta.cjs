#!/usr/bin/env node
/**
 * 批量补全游戏资料（简介 + 封面），源：RAWG → VNDB，结果缓存到 data/meta/。
 * 用法：
 *   node scripts/enrich-meta.cjs                 # 所有缺简介/缺封面的
 *   node scripts/enrich-meta.cjs --all           # 全部重跑（会覆盖简介）
 *   node scripts/enrich-meta.cjs --only 卡琳|娜迪亚
 *   node scripts/enrich-meta.cjs --force        # 忽略缓存重新请求
 *   node scripts/enrich-meta.cjs --covers-only  # 只补封面，不动简介
 */
const store = require('./store.cjs');
const meta = require('./meta.cjs');

const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };

const ONLY = opt('--only') ? opt('--only').split('|').map((s) => s.trim()).filter(Boolean) : null;
const ALL = has('--all');
const FORCE = has('--force');
const COVERS_ONLY = has('--covers-only');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const cfg = store.readConfig();
  const rawgKey = process.env.RAWG_API_KEY || cfg.rawgKey || '';
  if (!rawgKey) console.log('提示：没配 RAWG key，本次走 Bangumi（中文条目）→ VNDB 兜底\n');

  const lib = store.readLib();
  const list = lib.games.filter((g) => (!ONLY || ONLY.some((k) => g.name.includes(k))));
  const todo = ALL ? list : list.filter((g) => !store.coverFile(g.id) || (!g.desc && !COVERS_ONLY));
  console.log(`库内 ${lib.games.length} 款，本次处理 ${todo.length} 款\n`);

  let ok = 0, saved = 0;
  for (let i = 0; i < todo.length; i++) {
    const g = todo[i];
    const tag = `[${i + 1}/${todo.length}] ${g.name}`;
    try {
      const r = await meta.enrichGame(lib, g, {
        rawgKey, force: FORCE, overwriteDesc: !COVERS_ONLY,
      });
      if (r.ok) {
        ok++;
        store.writeLib(lib);
        saved++;
        const d = (r.desc || '').slice(0, 30).replace(/\s+/g, ' ');
        console.log(`${tag}  ✓ ${r.source}${r.cached ? '(缓存)' : ''}  ${d}…`);
      } else {
        console.log(`${tag}  ✗ ${r.error}`);
      }
    } catch (e) {
      console.log(`${tag}  ✗ ${e.message}`);
    }
    await sleep(950);
  }
  if (saved) store.writeLib(lib);
  console.log(`\n完成：有数据 ${ok} / ${todo.length}`);
})();