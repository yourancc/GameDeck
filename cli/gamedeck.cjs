#!/usr/bin/env node
/**
 * GameDeck CLI —— 供人/agent 直接操作游戏库
 * 用法：gamedeck <command> [options]
 */
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const store = require('../scripts/store.cjs');
const lnkInfo = require('../scripts/lnk.cjs');
const steam = require('../scripts/steam.cjs');

/* -------------------------------- 参数解析 -------------------------------- */
function parseArgs(argv) {
  const out = { _: [], flags: {}, opts: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      if (key.includes('=')) {
        const [k, v] = key.split('=');
        out.opts[k] = v;
      } else if (argv[i + 1] && !argv[i + 1].startsWith('--')) {
        out.opts[key] = argv[++i];
      } else {
        out.flags[key] = true;
      }
    } else {
      out._.push(a);
    }
  }
  return out;
}

const jsonOut = (obj) => process.stdout.write(JSON.stringify(obj, null, 2) + '\n');

function table(rows, headers) {
  const widths = headers.map((h, i) => Math.max(strw(h), ...rows.map((r) => strw(r[i] || ''))));
  const line = (cells) => cells.map((c, i) => pad(c || '', widths[i])).join('  ');
  console.log(line(headers));
  console.log(widths.map((w) => '─'.repeat(w)).join('  '));
  for (const r of rows) console.log(line(r));
}
function strw(s) {
  s = String(s);
  let n = 0;
  for (const ch of s) n += ch.charCodeAt(0) > 255 ? 2 : 1;
  return n;
}
function pad(s, w) {
  s = String(s);
  let n = strw(s);
  let out = s;
  while (n < w) { out += ' '; n++; }
  return out;
}

function needGame(lib, key) {
  const g = store.findBy(lib, key);
  if (!g) {
    console.error(`找不到游戏: ${key}`);
    process.exit(2);
  }
  return g;
}

/* -------------------------------- 命令 -------------------------------- */
const commands = {
  list(args) {
    const lib = store.readLib();
    let list = lib.games.slice();
    if (args.opts.tag) list = list.filter((g) => (g.tags || []).includes(args.opts.tag));
    if (args.opts.q) {
      const q = args.opts.q.toLowerCase();
      list = list.filter((g) => g.name.toLowerCase().includes(q));
    }
    const sortBy = args.opts.sort || 'name';
    list.sort((a, b) => {
      if (sortBy === 'size') return (b.sizeBytes || 0) - (a.sizeBytes || 0);
      if (sortBy === 'recent') return new Date(b.lastPlayedAt || 0) - new Date(a.lastPlayedAt || 0);
      if (sortBy === 'time') return (b.playSeconds || 0) - (a.playSeconds || 0);
      return a.name.localeCompare(b.name, 'zh-CN');
    });
    if (args.opts.limit) list = list.slice(0, Number(args.opts.limit));

    if (args.flags.json) {
      return jsonOut(list.map((g) => ({
        id: g.id, name: g.name, tags: g.tags, sizeText: store.fmtSize(g.sizeBytes),
        exe: g.exe, dir: g.dir, exists: store.pathExists(g.exe || g.dir),
        playSeconds: g.playSeconds || 0, playCount: g.playCount || 0, lastPlayedAt: g.lastPlayedAt,
        desc: g.desc,
      })));
    }
    table(
      list.map((g) => [
        g.name,
        (g.tags || []).join('/'),
        store.fmtSize(g.sizeBytes),
        store.pathExists(g.exe || g.dir) ? '✓' : '失效',
        g.playSeconds ? store.fmtDuration(g.playSeconds) : '—',
      ]),
      ['名称', '分类', '占用', '状态', '累计']
    );
    const total = list.reduce((s, g) => s + (g.sizeBytes || 0), 0);
    console.log(`\n${list.length} 项 · 合计 ${store.fmtSize(total)}`);
  },

  add(args) {
    /* Steam 入口：--steam 2949580 / --steam "steam://rungameid/2949580" / --steam <商店链接> */
    const steamArg = args.opts.steam || args.opts.url || '';
    if (steamArg) return cmdAddSteam(args, steamArg);

    let name = args.opts.name || args._[0];
    const lnkArg = args.opts.lnk || (/\.lnk$/i.test(args.opts.exe || '') ? args.opts.exe : '');
    if (!name && lnkArg) name = lnkInfo.nameFromLnk(lnkArg);
    if (!name) {
      console.error('缺少 --name');
      process.exit(2);
    }
    const lib = store.readLib();
    let exe = args.opts.exe || '';
    let dir = args.opts.dir || '';
    let lnk = args.opts.lnk || '';

    // 支持直接给桌面快捷方式：--lnk "xx.lnk"，或把 .lnk 传给 --exe
    if (!lnk && /\.lnk$/i.test(exe)) { lnk = exe; exe = ''; }
    if (lnk) {
      try {
        const s = lnkInfo.readShortcut(lnk);
        if (!s.target || !/\.exe$/i.test(s.target)) throw new Error('快捷方式指向的不是 exe：' + (s.target || '（空）'));
        if (!exe) exe = s.target;
        if (!dir) dir = s.cwd && store.pathExists(s.cwd) ? s.cwd : store.guessRoot(s.target);
        if (!args.opts.name && args._[0]) { /* 名字由用户给了 */ }
      } catch (e) {
        console.error('读取快捷方式失败: ' + e.message);
        process.exit(3);
      }
    }
    if (exe && !dir) dir = store.guessRoot(exe);
    if (exe && !store.pathExists(exe)) {
      console.error(`警告: 启动文件不存在 ${exe}（仍会记录）`);
    }
    const { game, created } = store.upsertGame(lib, {
      name,
      exe,
      dir,
      lnk,
      tags: args.opts.tags || '',
      desc: args.opts.desc || '',
      favorite: !!args.flags.favorite,
      source: 'cli',
    });
    if (args.opts.cover) {
      if (store.pathExists(args.opts.cover)) {
        store.saveCover(game.id, args.opts.cover);
      } else {
        console.error(`警告: 封面不存在 ${args.opts.cover}`);
      }
    }
    store.writeLib(lib);
    const payload = {
      ok: true, created, id: game.id, name: game.name, exe: game.exe, dir: game.dir, tags: game.tags,
    };
    if (args.flags.json) return jsonOut(payload);
    console.log(`${created ? '已新增' : '已更新'}: ${game.name} [${game.id}]`);
    if (game.exe) console.log(`  启动: ${game.exe}`);
    if (game.tags.length) console.log(`  分类: ${game.tags.join(' / ')}`);
  },

  update(args) {
    const lib = store.readLib();
    const g = needGame(lib, args.opts.id || args._[0]);
    if (args.opts.name) g.name = args.opts.name;
    if (args.opts.exe) { g.exe = args.opts.exe; g.dir = store.guessRoot(args.opts.exe); }
    if (args.opts.dir) g.dir = args.opts.dir;
    if (args.opts.desc !== undefined) g.desc = args.opts.desc;
    if (args.opts.tags !== undefined) g.tags = store.normalizeTags(args.opts.tags);
    if (args.opts.cover) store.saveCover(g.id, args.opts.cover);
    store.writeLib(lib);
    if (args.flags.json) return jsonOut({ ok: true, id: g.id, name: g.name, tags: g.tags });
    console.log(`已更新: ${g.name}`);
  },

  tag(args) {
    const lib = store.readLib();
    const g = needGame(lib, args.opts.id || args._[0]);
    const add = store.normalizeTags(args.opts.add || '');
    const del = store.normalizeTags(args.opts.remove || '');
    const set = new Set(g.tags || []);
    add.forEach((t) => set.add(t));
    del.forEach((t) => set.delete(t));
    g.tags = [...set];
    store.writeLib(lib);
    if (args.flags.json) return jsonOut({ ok: true, id: g.id, tags: g.tags });
    console.log(`${g.name} 分类: ${g.tags.join(' / ') || '（空）'}`);
  },

  remove(args) {
    const lib = store.readLib();
    const g = needGame(lib, args.opts.id || args._[0]);
    const target = g.dir || (g.exe ? path.dirname(g.exe) : '');
    let files = null;
    if (args.flags.uninstall) {
      if (!target || !store.pathExists(target)) {
        console.error('安装目录不存在: ' + (target || '（未设置）'));
        process.exit(2);
      }
      const un = store.findUninstaller(target);
      if (!un) {
        console.error('这个目录里没有卸载程序，请手动删除: ' + target);
        spawn('explorer', [target], { detached: true, stdio: 'ignore' }).unref();
        process.exit(5);
      }
      const child = spawn(un, [], { cwd: target, detached: true, stdio: 'ignore' });
      child.unref();
      if (args.flags.json) return jsonOut({ ok: true, id: g.id, name: g.name, uninstaller: un });
      console.log(`已启动卸载程序: ${un}`);
      console.log('卸载完成后回界面按 F5 刷新，或执行 gamedeck list 确认。');
      return;
    }
    if (args.flags.files) {
      if (!target) { console.error('没有可删除的目录'); process.exit(2); }
      const norm = target.replace(/[\\/]+$/, '');
      if (/^[A-Za-z]:$/i.test(norm) || norm.length < 8) {
        console.error(`目录过浅，拒绝删除: ${norm}`);
        process.exit(3);
      }
      const others = lib.games.filter((x) => x.id !== g.id && x.dir &&
        (x.dir.toLowerCase().startsWith(norm.toLowerCase() + '\\') ||
          norm.toLowerCase().startsWith(x.dir.toLowerCase() + '\\')));
      if (others.length) {
        console.error(`目录与其他游戏重叠: ${others.map((o) => o.name).join('、')}，已中止`);
        process.exit(3);
      }
      const r = store.toRecycleBin([norm], true);
      if (!r.ok) { console.error('移入回收站失败: ' + r.error); process.exit(4); }
      files = norm;
    }
    lib.games = lib.games.filter((x) => x.id !== g.id);
    store.writeLib(lib);
    if (args.flags.json) return jsonOut({ ok: true, id: g.id, name: g.name, removedFiles: files });
    console.log(`已移除: ${g.name}${files ? `（目录已移入回收站: ${files}）` : '（文件保留）'}`);
  },

  launch(args) {
    const lib = store.readLib();
    const g = needGame(lib, args.opts.id || args._[0]);
    if (g.steam) {
      spawn('cmd.exe', ['/c', 'start', '', 'steam://rungameid/' + g.steam], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      if (args.flags.json) return jsonOut({ ok: true, name: g.name, launched: 'steam://rungameid/' + g.steam });
      console.log(`已交给 Steam 启动: ${g.name}`);
      return;
    }
    const lnk = g.lnk && store.pathExists(g.lnk) ? g.lnk : null;
    const exe = g.exe && store.pathExists(g.exe) ? g.exe : null;
    if (!lnk && !exe) {
      console.error(`启动文件不存在: ${g.exe || g.lnk || '（未设置）'}`);
      process.exit(4);
    }
    if (lnk) {
      spawn('cmd.exe', ['/c', 'start', '', lnk], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    } else {
      spawn(exe, [], { cwd: path.dirname(exe), detached: true, stdio: 'ignore' }).unref();
    }
    if (args.flags.json) return jsonOut({ ok: true, name: g.name, launched: lnk || exe });
    console.log(`已启动: ${g.name}`);
  },

  stats(args) {
    const lib = store.readLib();
    const total = lib.games.reduce((s, g) => s + (g.sizeBytes || 0), 0);
    const tags = {};
    for (const g of lib.games) for (const t of g.tags || []) tags[t] = (tags[t] || 0) + 1;
    const payload = {
      count: lib.games.length,
      totalBytes: total,
      totalText: store.fmtSize(total),
      totalPlaySeconds: lib.games.reduce((s, g) => s + (g.playSeconds || 0), 0),
      missing: lib.games.filter((g) => !store.pathExists(g.exe || g.dir)).length,
      tags: Object.entries(tags).sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n })),
      libraryPath: store.LIB_FILE,
    };
    if (args.flags.json) return jsonOut(payload);
    console.log(`游戏数: ${payload.count}`);
    console.log(`总占用: ${payload.totalText}`);
    console.log(`路径失效: ${payload.missing}`);
    console.log(`库文件: ${payload.libraryPath}`);
    console.log('分类: ' + payload.tags.slice(0, 12).map((t) => `${t.name}(${t.n})`).join('  '));
  },

  /** 查看 / 修改扫描目录：gamedeck roots [目录…] [--add <目录>] [--remove <目录>] [--depth 3] */
  roots(args) {
    const cfg = store.readConfig();
    let changed = false;
    const adds = [].concat(args.opts.add || [], args._).filter(Boolean);
    for (const p of adds) {
      if (!cfg.scanRoots.some((r) => r.path.toLowerCase() === String(p).toLowerCase())) {
        cfg.scanRoots.push({ path: String(p), enabled: true });
        changed = true;
      }
    }
    if (args.opts.remove) {
      const rm = String(args.opts.remove).toLowerCase();
      const before = cfg.scanRoots.length;
      cfg.scanRoots = cfg.scanRoots.filter((r) => r.path.toLowerCase() !== rm);
      if (cfg.scanRoots.length !== before) changed = true;
    }
    if (args.opts.depth) { cfg.depth = Number(args.opts.depth) || 3; changed = true; }
    if (args.opts.enable) {
      const p = String(args.opts.enable).toLowerCase();
      cfg.scanRoots.forEach((r) => { if (r.path.toLowerCase() === p) { r.enabled = true; changed = true; } });
    }
    if (args.opts.disable) {
      const p = String(args.opts.disable).toLowerCase();
      cfg.scanRoots.forEach((r) => { if (r.path.toLowerCase() === p) { r.enabled = false; changed = true; } });
    }
    if (changed) store.writeConfig(cfg);
    if (args.flags.json) return jsonOut({ ok: true, depth: cfg.depth, roots: cfg.scanRoots });
    console.log(`扫描深度 ${cfg.depth} 层`);
    table(cfg.scanRoots.map((r) => [r.path, r.enabled === false ? 'off' : 'on', store.pathExists(r.path) ? '存在' : '不存在']),
      ['目录', '启用', '状态']);
  },

  scan(args) {
    const cfg = store.readConfig();
    const cfgRoots = (cfg.scanRoots || []).filter((r) => r.enabled !== false).map((r) => r.path);
    const roots = args._.length ? args._ : (cfgRoots.length ? cfgRoots : store.DEFAULT_SCAN_ROOTS.map((r) => r.path));
    const depth = Math.min(5, Math.max(1, Number(cfg.depth) || 3));
    const lib = store.readLib();
    const known = new Set(lib.games.map((g) => (g.dir || '').toLowerCase()));
    const found = [];
    const findExe = (dir) => {
      let best = null, bestSize = 0, launcher = null, launcherSize = 0;
      let ents = [];
      try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
      for (const e of ents) {
        if (!e.isFile() || !/\.exe$/i.test(e.name)) continue;
        if (/unins|setup|install|crash|report|dxsetup|vcredist|_helper|卸载|修复/i.test(e.name)) continue;
        let size = 0;
        try { size = fs.statSync(path.join(dir, e.name)).size; } catch { }
        // 有启动器就优先用启动器，否则取体积最大的正常 exe
        if (/^(launcher|launch|start|startup|play|run|开始游戏|启动器|启动游戏|运行游戏)$/i.test(e.name.replace(/\.exe$/i, '')) && size > launcherSize) {
          launcherSize = size; launcher = path.join(dir, e.name);
        }
        if (size > bestSize) { bestSize = size; best = path.join(dir, e.name); }
      }
      return launcher || best;
    };
    const walk = (dir, depth) => {
      if (depth < 0) return;
      const exe = findExe(dir);
      if (exe) { found.push({ name: store.prettyName(dir), dir, exe }); return; }
      let ents = [];
      try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of ents) {
        if (!e.isDirectory()) continue;
        if (/^(bin|binaries|engine|content|redist|_commonredist)$/i.test(e.name)) continue;
        walk(path.join(dir, e.name), depth - 1);
      }
    };
    for (const r of roots) if (store.pathExists(r)) walk(r, depth);
    const fresh = found.filter((f) => !known.has(f.dir.toLowerCase()) &&
      !lib.games.some((g) => g.dir && f.dir.toLowerCase().startsWith(g.dir.toLowerCase() + '\\')));

    if (args.flags.import) {
      let n = 0;
      for (const f of fresh) { store.upsertGame(lib, { ...f, source: 'scan' }); n++; }
      store.writeLib(lib);
      if (args.flags.json) return jsonOut({ ok: true, imported: n, items: fresh });
      return console.log(`已导入 ${n} 项`);
    }
    if (args.flags.json) return jsonOut({ count: fresh.length, items: fresh });
    if (!fresh.length) return console.log('没有发现新游戏');
    table(fresh.map((f) => [f.name, f.dir]), ['候选', '目录']);
    console.log(`\n共 ${fresh.length} 项，加 --import 可直接入库`);
  },

  doctor(args) {
    const lib = store.readLib();
    const dead = lib.games.filter((g) => !g.steam && !store.pathExists(g.exe || g.dir));
    const map = new Map();
    for (const g of lib.games) {
      const k = g.name.replace(/[（(].*?[)）]/g, '').replace(/\s+/g, '').toLowerCase();
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(g);
    }
    const dups = [...map.values()].filter((a) => a.length > 1);
    const payload = {
      dead: dead.map((g) => ({ id: g.id, name: g.name, exe: g.exe })),
      duplicates: dups.map((a) => a.map((g) => ({ id: g.id, name: g.name, sizeText: store.fmtSize(g.sizeBytes), dir: g.dir }))),
      broken: lib.broken || [],
    };
    if (args.flags.json) return jsonOut(payload);
    console.log(`启动文件失效: ${dead.length}`);
    dead.forEach((g) => console.log(`  - ${g.name}  ${g.exe}`));
    console.log(`疑似重复: ${dups.length} 组`);
    dups.forEach((a) => console.log('  - ' + a.map((g) => `${g.name}(${store.fmtSize(g.sizeBytes)})`).join('  vs  ')));
    console.log(`残骸记录: ${(lib.broken || []).length}`);
  },

  async meta(args) {
    const meta = require('../scripts/meta.cjs');
    const lib = store.readLib();
    const cfg = store.readConfig();
    const rawgKey = process.env.RAWG_API_KEY || cfg.rawgKey || '';
    const all = args.flags.all;
    const q = (args._ || [])[0];
    const list = all ? lib.games : lib.games.filter((g) => q && g.name.includes(q));
    if (!list.length) return console.log('没找到匹配的游戏（用 --all 处理整库）');
    let ok = 0;
    for (const g of list) {
      const r = await meta.enrichGame(lib, g, {
        rawgKey, force: !!args.flags.force, overwriteDesc: !args.flags['covers-only'],
      });
      if (r.ok) { ok++; store.writeLib(lib); console.log(`✓ ${g.name}  [${r.source}]  ${String(r.desc || '').slice(0, 40)}…`); }
      else console.log(`✗ ${g.name}  ${r.error}`);
      if (args.flags.json) continue;
      await new Promise((res) => setTimeout(res, 900));
    }
    console.log(`\n完成：${ok}/${list.length}`);
  },

  path() {
    console.log(store.LIB_FILE);
  },
  steam(args) {
    return cmdAddSteam(args, args.opts.steam || args.opts.url || args._[0] || '');
  },
};

/** --steam：按 appid / steam:// 链接 / 商店链接入库，资料和封面从 Steam 商店接口取 */
async function cmdAddSteam(args, raw) {
  const appid = steam.parseAppid(raw);
  if (!appid) { console.error('没认出 appid：' + raw); process.exit(2); }
  let app = null;
  try { app = await steam.fetchApp(appid, { force: !!args.flags.refresh }); } catch (e) {
    console.error('查 Steam 失败: ' + e.message);
  }
  const name = args.opts.name || (app && app.ok && app.name) || 'Steam 游戏 ' + appid;
  const lib = store.readLib();
  const dup = lib.games.find((g) => String(g.steam || '') === appid);
  if (dup) {
    const r0 = await steam.enrichGame(lib, dup, { force: true });
    store.writeLib(lib);
    if (args.flags.json) return jsonOut({ ok: true, created: false, id: dup.id, name: dup.name, steam: appid });
    console.log(`已在库里: ${dup.name} [${dup.id}]${r0 && r0.ok ? '（资料已刷新）' : ''}`);
    return;
  }
  /* 库里已有同一款（按安装目录/名字认出来）：挂上 appid 就行，别加重复条目 */
  const ex = steam.findExisting(lib, appid, name);
  if (ex.game && ex.how !== 'appid' && !args.flags.force) {
    ex.game.steam = appid;
    ex.game.url = 'steam://rungameid/' + appid;
    if (ex.dir && !ex.game.dir) ex.game.dir = ex.dir;
    store.writeLib(lib);
    const r2 = await steam.enrichGame(lib, ex.game, { force: false });
    store.writeLib(lib);
    const out = { ok: true, created: false, linked: true, id: ex.game.id, name: ex.game.name, steam: appid, how: ex.how };
    if (args.flags.json) return jsonOut(out);
    console.log(`已关联: ${ex.game.name} [${ex.game.id}] ← steam://rungameid/${appid}（按${ex.how === 'dir' ? '安装目录' : '名字'}认出来是同一款）`);
    if (!r2 || !r2.ok) console.log('  （商店资料没取到，之后可在界面点「补全资料」）');
    return;
  }
  const { game, created } = store.upsertGame(lib, {
    name,
    steam: appid,
    url: 'steam://rungameid/' + appid,
    tags: args.opts.tags || '',
    desc: args.opts.desc || (app && app.ok ? app.desc : ''),
    favorite: !!args.flags.favorite,
    source: 'steam',
  });
  store.writeLib(lib);
  const r = await steam.enrichGame(lib, game, { force: false });
  store.writeLib(lib);
  const payload = {
    ok: true, created, id: game.id, name: game.name, steam: appid,
    dir: game.dir || '', tags: game.tags, meta: game.meta ? game.meta.source : '',
  };
  if (args.flags.json) return jsonOut(payload);
  console.log(`${created ? '已新增' : '已更新'}: ${game.name} [${game.id}]`);
  console.log(`  Steam: steam://rungameid/${appid}`);
  if (game.dir) console.log(`  安装: ${game.dir}`);
  if (game.tags.length) console.log(`  分类: ${game.tags.join(' / ')}`);
  if (game.meta) console.log(`  资料: ${game.meta.source} · ${game.meta.title || ''} ${game.meta.released || ''}`);
  if (!r || !r.ok) console.log('  （商店资料没取到，之后可在界面点「补全资料」）');
}

/* -------------------------------- 入口 -------------------------------- */
const HELP = `GameDeck CLI

  gamedeck list   [--json] [--tag 动作] [--q 关键词] [--sort name|size|recent|time] [--limit 10]
  gamedeck add    --name "游戏名" --exe "D:\\path\\game.exe" [--dir 目录] [--tags "动作,Roguelike"]
                  [--desc "简介"] [--cover "封面图片路径"] [--favorite] [--json]
                  # 也可以直接给快捷方式：--lnk "%USERPROFILE%\\Desktop\\游戏.lnk"（名字可省略，取快捷方式名）
  gamedeck add    --steam 2949580 [--tags "动作"] [--json]
                  # Steam 游戏：--steam 后面可以给 appid、steam://rungameid/2949580 或商店链接
                  # 名字/简介/类型/竖版封面自动从 Steam 商店接口取，启动和卸载都交给 Steam
  gamedeck steam  2949580              # 同上，短命令
  gamedeck update <名称|id> [--name ...] [--tags ...] [--desc ...] [--exe ...] [--cover ...]
  gamedeck tag    <名称|id> [--add "a,b"] [--remove "c"]
  gamedeck remove <名称|id> [--uninstall]  # 优先跑目录里的卸载程序（推荐）
  gamedeck remove <名称|id> [--files]      # 整个目录移入回收站
  gamedeck remove <名称|id>                # 只移出库
  gamedeck launch <名称|id>
  gamedeck stats  [--json]
  gamedeck scan   [目录...] [--import] [--json]
  gamedeck roots  [目录...] [--add 目录] [--remove 目录] [--enable 目录] [--disable 目录] [--depth 1-5] [--json]
  gamedeck doctor [--json]
  gamedeck meta   <名称>|--all [--force] [--covers-only]   # 抓简介/封面：RAWG → Bangumi → VNDB
  gamedeck path

库文件默认在 <项目>/data/library.json，扫描目录配置在 data/config.json，可用环境变量 GAMEDECK_HOME 覆盖。`;

const argv = process.argv.slice(2);
const cmd = argv[0];
const args = parseArgs(argv.slice(1));

if (!cmd || cmd === 'help' || args.flags.help) {
  console.log(HELP);
} else if (commands[cmd]) {
  Promise.resolve()
    .then(() => commands[cmd](args))
    .catch((e) => {
      console.error('执行失败: ' + ((e && e.message) || e));
      process.exit(1);
    });
} else {
  console.error(`未知命令: ${cmd}\n`);
  console.log(HELP);
  process.exit(1);
}