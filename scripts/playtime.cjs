/**
 * 游玩时长跟踪（纯 Node，可单独测试）
 *
 * 旧实现只比对 game.exe 一个进程名，于是：
 *   - 启动器型游戏（开始游戏.exe / Launcher.exe 拉起真正的游戏）永远匹配不到；
 *   - Unity 改名 exe、代理启动、从桌面二次启动的游戏也匹配不到；
 *   - 会话只在内存里，关掉程序就直接丢了。
 * 结果就是「游玩时长一直是 0」。
 *
 * 现在：
 *   1) 收集游戏安装目录里所有正常 exe 名（含启动器，Steam 游戏按 appid 找安装目录）；
 *   2) 每 tick 拉一次全量进程名（tasklist，一次调用覆盖全部游戏）；
 *   3) 命中即开会话、连续两 tick 未命中即结算秒数 —— 谁启动的都算；
 *   4) flush() 在退出时强制结算，避免丢记录。
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const PROC_SKIP = /unins|setup|install|crash|report|update|dxsetup|vcredist|helper|_helper|卸载|修复/i;
/* 游戏目录里常自带这些「通用运行时」，它们本身系统里各处都在跑，
   当成游戏进程会让时长一直虚增（例如 WebView2 壳游戏带的 msedgewebview2.exe）。*/
const GENERIC_RUNTIME = /^(msedgewebview2|msedge|chrome|chromium|firefox|python|pythonw|python3|node|java|javaw|dotnet|werfault|crashpad_handler|unrealcefsubprocess|cefsharp|steamwebhelper|epicwebhelper|webviewhost|uc_connector|mscopilot|elevated_tracing_service|gamebar|xboxgamebarwidgets)(\.exe)?$/i;
const SHALLOW_DIR = /^[a-z]:\\?$/i;
const SHALLOW_NAMES = /^[a-z]:\\(windows|windows\\system32|program files|program files \(x86\)|programdata|game|games|steam|steamapps)$/i;

/** 全量进程名，一次 tasklist；失败返回 null */
function allProcessNames() {
  return new Promise((resolve) => {
    execFile('tasklist', ['/FO', 'CSV', '/NH'],
      { windowsHide: true, timeout: 8000, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout) => {
        if (err) return resolve(null);
        const set = new Set();
        for (const line of String(stdout).split(/\r?\n/)) {
          const m = line.match(/^"([^"]+)"/);
          if (m) set.add(m[1].toLowerCase());
        }
        resolve(set);
      });
  });
}

/** 目录里所有像样的 exe 名（最多 16 个，深度 2） */
function exeNamesInDir(dir, limit = 16) {
  const out = new Set();
  const walk = (d, depth) => {
    let ents = [];
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (out.size >= limit) return;
      if (e.isFile()) {
        if (/\.exe$/i.test(e.name) && !PROC_SKIP.test(e.name) && !GENERIC_RUNTIME.test(e.name)) out.add(e.name.toLowerCase());
      } else if (e.isDirectory() && depth > 1) {
        walk(path.join(d, e.name), depth - 1);
      }
    }
  };
  walk(dir, 2);
  return out;
}

/** 某些 exe 名（Unity 的 Project.exe 之类）被多个游戏共用，光看进程名会串库。
 *  这里按需问一次系统「这些进程的真实路径」，用于判定归属。 */
function processPaths(names) {
  return new Promise((resolve) => {
    const list = [...names];
    if (!list.length) return resolve(new Map());
    const cond = list.map((n) => `Name='${n.replace(/'/g, "''")}'`).join(' or ');
    const cmd = `Get-CimInstance Win32_Process -Filter "${cond}" | Select-Object Name,ExecutablePath | ConvertTo-Json -Compress`;
    execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', cmd],
      { windowsHide: true, timeout: 12000, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => {
        const out = new Map();
        if (err || !stdout) return resolve(out);
        let arr = [];
        try { arr = JSON.parse(String(stdout)); } catch { return resolve(out); }
        if (!Array.isArray(arr)) arr = [arr];
        for (const it of arr) {
          if (!it || !it.Name || !it.ExecutablePath) continue;
          const k = String(it.Name).toLowerCase();
          if (!out.has(k)) out.set(k, []);
          out.get(k).push(String(it.ExecutablePath).toLowerCase().replace(/\//g, '\\'));
        }
        resolve(out);
      });
  });
}

function createTracker(opts = {}) {
  const {
    readLib,
    writeLib,
    send = () => {},
    pathExists = (p) => { try { return fs.existsSync(p); } catch { return false; } },
    findSteamDir = () => '',
    now = () => Date.now(),
    debug = () => {},
    tickMs = 5000,
    autoDetect = true,
  } = opts;

  const sessions = new Map();   // id -> { startedAt, lastSeen, seen, miss }
  const procCache = new Map();  // id -> { names, dir }
  const pathCache = { at: 0, key: '', map: new Map() };

  function procNames(g) {
    if (procCache.has(g.id)) return procCache.get(g.id);
    const names = new Set();
    const add = (p) => {
      if (!p) return;
      const b = path.basename(p);
      if (/\.exe$/i.test(b) && !PROC_SKIP.test(b) && !GENERIC_RUNTIME.test(b)) names.add(b.toLowerCase());
    };
    add(g.exe);
    let dir = '';
    if (g.dir && pathExists(g.dir)) dir = g.dir;
    else if (g.exe && pathExists(g.exe)) dir = path.dirname(g.exe);
    else if (g.steam) { try { dir = findSteamDir(g) || ''; } catch { dir = ''; } }
    const shallow = !dir || SHALLOW_DIR.test(dir) || SHALLOW_NAMES.test(dir.replace(/\\+$/, ''));
    if (dir && !shallow) for (const n of exeNamesInDir(dir)) names.add(n);
    const rec = { names: [...names], dir };
    procCache.set(g.id, rec);
    return rec;
  }

  function markStart(g) {
    if (sessions.has(g.id)) return sessions.get(g.id);
    const t = now();
    const s = { startedAt: t, lastSeen: t, seen: false, miss: 0 };
    sessions.set(g.id, s);
    send('play:start', { id: g.id, name: g.name });
    return s;
  }

  function end(id) {
    const s = sessions.get(id);
    if (!s) return 0;
    sessions.delete(id);
    const seconds = Math.max(0, Math.round((now() - s.startedAt) / 1000));
    let saved = 0;
    let after = null;
    try {
      const lib = readLib();
      const g = lib.games.find((x) => x.id === id);
      if (g) {
        if (s.seen) { g.playSeconds = (g.playSeconds || 0) + seconds; saved = seconds; }
        g.playCount = (g.playCount || 0) + 1;
        g.lastPlayedAt = new Date(now()).toISOString();
        writeLib(lib);
        after = g;
      }
    } catch (e) {
      debug('落盘失败', String(e && e.message));
    }
    send('play:end', {
      id,
      seconds: saved,
      playSeconds: after ? after.playSeconds || 0 : 0,
      playCount: after ? after.playCount || 0 : 0,
      detected: !!s.seen,
    });
    return saved;
  }

  let busy = false;
  async function tick() {
    if (busy) return { started: [], ended: [] };
    busy = true;
    const started = [];
    const ended = [];
    try {
      const lib = readLib();
      if (!lib.games || !lib.games.length) return { started, ended };
      const running = await allProcessNames();
      if (!running) { debug('tasklist 失败'); return { started, ended }; }
      const t = now();
      const live = new Set();

      // 先按「进程名 → 可能属于哪些游戏」归类
      const gdirs = new Map();
      const owners = new Map();   // exe 名 -> [gameId]
      for (const g of lib.games) {
        const { names, dir } = procNames(g);
        gdirs.set(g.id, (dir || '').toLowerCase().replace(/\//g, '\\'));
        for (const n of names) {
          if (!running.has(n)) continue;
          if (!owners.has(n)) owners.set(n, []);
          owners.get(n).push(g.id);
        }
      }

      // 同名 exe 被多个游戏共用 → 取进程真实路径按安装目录归属，避免一次开游戏记两个
      const ambiguous = [...owners].filter(([, ids]) => ids.length > 1).map(([n]) => n).sort();
      let paths = new Map();
      if (ambiguous.length) {
        const key = ambiguous.join('|');
        if (pathCache.key === key && t - pathCache.at < 8000) paths = pathCache.map;
        else {
          paths = await processPaths(ambiguous);
          pathCache.key = key;
          pathCache.at = t;
          pathCache.map = paths;
        }
      }

      for (const [name, ids] of owners) {
        if (ids.length === 1) { live.add(ids[0]); continue; }
        const list = paths.get(name) || [];
        if (!list.length) { debug('同名多库且取不到路径，跳过', name); continue; }
        for (const id of ids) {
          const dir = gdirs.get(id);
          if (!dir) continue;
          const pre = dir.endsWith('\\') ? dir : dir + '\\';
          if (list.some((p) => p.startsWith(pre))) live.add(id);
        }
      }

      for (const g of lib.games) {
        if (!live.has(g.id)) continue;
        const s = sessions.get(g.id);
        if (s) { s.seen = true; s.miss = 0; s.lastSeen = t; }
        else if (autoDetect) {
          const ns = markStart(g);
          ns.seen = true;
          started.push(g.id);
        }
      }
      if (started.length) debug('新会话', started.join(','));
      for (const [id, s] of [...sessions]) {
        if (live.has(id)) continue;
        s.miss += 1;
        // 连续两 tick（约 10 秒）没看到进程 → 认为已退出；从没见到的（启动器立刻拉起后自己退出）90 秒后收尾，只计启动次数
        if (s.seen && s.miss >= 2) { ended.push({ id, seconds: end(id) }); }
        else if (!s.seen && t - s.startedAt > 90000) { ended.push({ id, seconds: end(id) }); }
      }
      if (sessions.size) {
        send('play:tick', {
          items: [...sessions].map(([id, s]) => ({ id, seconds: Math.round((t - s.startedAt) / 1000), seen: s.seen })),
        });
      }
    } catch (e) {
      debug('tick 异常', String(e && e.message));
    } finally {
      busy = false;
    }
    return { started, ended };
  }

  function flush() {
    const out = [];
    for (const id of [...sessions.keys()]) out.push({ id, seconds: end(id) });
    return out;
  }

  return {
    tick,
    markStart,
    end,
    flush,
    has: (id) => sessions.has(id),
    ids: () => [...sessions.keys()],
    clearCache: (id) => { if (id) procCache.delete(id); else procCache.clear(); },
    procNames,
    tickMs,
  };
}

module.exports = { createTracker, allProcessNames, exeNamesInDir, processPaths, PROC_SKIP };