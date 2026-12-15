/**
 * GameDeck 主进程
 * 职责：窗口、库读写、启动游戏、游玩时长跟踪、回收站删除、封面抓取、增量扫描、托盘与全局热键
 */
const {
  app, BrowserWindow, ipcMain, shell, dialog, Tray, Menu, globalShortcut, nativeImage, Notification,
} = require('electron');
const fs = require('fs');
const path = require('path');
const https = require('https');
const { spawn, execFile } = require('child_process');
const store = require('./scripts/store.cjs');
const { createTracker } = require('./scripts/playtime.cjs');
const meta = require('./scripts/meta.cjs');
const steam = require('./scripts/steam.cjs');
const coverSearch = require('./scripts/cover-search.cjs');
const { appIcon } = require('./scripts/png.cjs');

const IS_DEV = !app.isPackaged;
let mainWin = null;
let tray = null;
/* 游玩会话状态由 scripts/playtime.cjs 管理，见下方 playtime 实例 */

/* ---------------------------------- 图标 ---------------------------------- */
function iconPath() {
  const p = path.join(store.DATA_DIR, 'icon.png');
  try {
    if (!fs.existsSync(p)) fs.writeFileSync(p, appIcon(256));
  } catch { /* ignore */ }
  return p;
}

/* --------------------------------- 窗口 ---------------------------------- */
function createWindow() {
  mainWin = new BrowserWindow({
    width: 1340, height: 870, minWidth: 1060, minHeight: 660,
    frame: false, show: false, backgroundColor: '#f6f6f7',
    icon: iconPath(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, spellcheck: false,
    },
  });
  mainWin.loadFile(path.join(__dirname, 'src', 'index.html'));
  mainWin.once('ready-to-show', () => mainWin.show());

  if (process.env.GAMEDECK_SHOT) {
    mainWin.webContents.on('console-message', (_e, level, msg) => console.log('[console]', level, msg));
    mainWin.webContents.on('render-process-gone', (_e, d) => console.log('[renderer-gone]', JSON.stringify(d)));
    setTimeout(async () => {
      const outDir = store.DATA_DIR;
      const grab = async (name) => {
        const img = await mainWin.webContents.capturePage();
        fs.writeFileSync(path.join(outDir, `render-${name}.png`), img.toPNG());
        console.log('[shot] ' + name);
      };
      try {
        if (process.env.GAMEDECK_SHOT_MODE === 'e2e') {
          const lib = store.readLib();
          const t = lib.games.find((g) => g.name === '__TEST__');
          await mainWin.webContents.executeJavaScript(`__gd.select(__gd.games.find(g => g.name === '__TEST__')); void 0;`);
          const r = await launchGame(t.id);
          console.log('[e2e] launch ->', JSON.stringify(r));
          await new Promise((res) => setTimeout(res, 7000));
          await grab('running');
          const mid = store.readLib().games.find((g) => g.id === t.id);
          console.log('[e2e] session alive, playing=', sessions.has(t.id));
          require('child_process').execSync('taskkill /IM notepad.exe /F', { stdio: 'ignore' });
          await new Promise((res) => setTimeout(res, 14000));
          const after = store.readLib().games.find((g) => g.id === t.id);
          console.log('[e2e] record ->', JSON.stringify({
            playCount: after.playCount, playSeconds: after.playSeconds, lastPlayedAt: after.lastPlayedAt,
          }));
          await grab('after');
          process.exit(0);
          return;
        }
        if (process.env.GAMEDECK_SHOT_JS) {
          console.log('[shot] js ->', await mainWin.webContents.executeJavaScript(process.env.GAMEDECK_SHOT_JS));
          await new Promise((r) => setTimeout(r, 7000));
        }
        if (process.env.GAMEDECK_SHOT_MODE === 'rmtest') {
          const out = await mainWin.webContents.executeJavaScript(`(async () => {
            const a = await window.gamedeck.lib.add({ name: '__TMPDEL__', exe: 'D:/_gd_nope/x.exe' });
            const r1 = await window.gamedeck.lib.remove(a.id, 'uninstall');
            const r2 = await window.gamedeck.game.uninstaller(a.id);
            await window.gamedeck.lib.remove(a.id, 'lib');
            const left = (await window.gamedeck.lib.get()).games.some((g) => g.name === '__TMPDEL__');
            return JSON.stringify({ add: a.ok, remove: r1, probe: r2, cleaned: !left });
          })();`);
          console.log('[rmtest] ' + out);
          app.exit(0);
          return;
        }
        if (process.env.GAMEDECK_SHOT_MODE === 'new') {
          await mainWin.webContents.executeJavaScript(`__gd.setView('settings'); void 0;`);
          await new Promise((r) => setTimeout(r, 1200));
          await grab('settings');
          await mainWin.webContents.executeJavaScript(`
            (async () => { const g = __gd.games.find(x => x.name === '燕云十六声') || __gd.games[0]; await __gd.askRemove(g); })(); void 0;`);
          await new Promise((r) => setTimeout(r, 1500));
          await grab('remove');
          console.log('[shot] uninstaller =', await mainWin.webContents.executeJavaScript(`__gd.uninstallerName`));
          app.exit(0);
          return;
        }
        if (process.env.GAMEDECK_SHOT_MODE === 'lang') {
          await mainWin.webContents.executeJavaScript(`__gd.setView('settings'); void 0;`);
          await new Promise((r) => setTimeout(r, 1200));
          await grab('settings-zh');
          console.log('[shot] zh nav =', await mainWin.webContents.executeJavaScript(
            `[...document.querySelectorAll('.nav-item')].map(e=>e.textContent.trim()).slice(0,6).join(' | ')`));
          await mainWin.webContents.executeJavaScript(`__gd.changeLang('en-US'); void 0;`);
          await new Promise((r) => setTimeout(r, 1500));
          await grab('settings-en');
          console.log('[shot] en nav =', await mainWin.webContents.executeJavaScript(
            `[...document.querySelectorAll('.nav-item')].map(e=>e.textContent.trim()).slice(0,6).join(' | ')`));
          await mainWin.webContents.executeJavaScript(`__gd.setView('wall'); void 0;`);
          await new Promise((r) => setTimeout(r, 1200));
          await grab('wall-en');
          await mainWin.webContents.executeJavaScript(`__gd.changeLang('zh-CN'); void 0;`);
          await new Promise((r) => setTimeout(r, 800));
          app.exit(0);
          return;
        }
        if (process.env.GAMEDECK_SHOT_MODE === 'demo') {
          /* 录 README 用的操作演示：真实鼠标事件驱动界面，按 110ms 抽帧存 JPG，
             再由 scripts/make-demo-gif.cjs 合成 GIF。 */
          mainWin.setContentSize(1280, 800);
          await new Promise((r) => setTimeout(r, 500));
          const outDir = path.join(store.DATA_DIR, 'demo-src');
          fs.rmSync(outDir, { recursive: true, force: true });
          fs.mkdirSync(outDir, { recursive: true });

          const wc = mainWin.webContents;
          const wait = (ms) => new Promise((r) => setTimeout(r, ms));
          const rect = (sel, i = 0) => wc.executeJavaScript(
            `(()=>{const e=document.querySelectorAll(${JSON.stringify(sel)})[${i}];if(!e)return null;`
            + `const r=e.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};})()`);
          const move = async (sel, i = 0) => {
            const p = await rect(sel, i);
            if (p) wc.sendInputEvent({ type: 'mouseMove', x: p.x, y: p.y });
          };
          const click = async (sel, i = 0, count = 1) => {
            const p = await rect(sel, i);
            if (!p) return;
            wc.sendInputEvent({ type: 'mouseMove', x: p.x, y: p.y });
            for (let cc = 1; cc <= count; cc++) {
              wc.sendInputEvent({ type: 'mouseDown', x: p.x, y: p.y, button: 'left', clickCount: cc });
              wc.sendInputEvent({ type: 'mouseUp', x: p.x, y: p.y, button: 'left', clickCount: cc });
              await wait(60);
            }
          };
          const wheel = (dy, times = 1) => {
            for (let k = 0; k < times; k++) {
              wc.sendInputEvent({ type: 'mouseWheel', x: 820, y: 430, deltaX: 0, deltaY: dy, canScroll: true });
            }
          };

          let frame = 0;
          let recording = true;
          let busy = false;
          const loop = setInterval(async () => {
            frame += 1;
            if (!recording || busy) return;
            busy = true;
            try {
              const img = await wc.capturePage();
              fs.writeFileSync(path.join(outDir, `f${String(frame).padStart(4, '0')}.jpg`), img.toJPEG(85));
            } catch { /* 抓帧失败就跳过这一帧 */ }
            busy = false;
          }, 110);

          try {
            await wait(1000);                                  // 首屏缩略图就位
            // ① 批量拖拽入库（放在演示最前面）：先摆遮罩，再真走一遍 dropPaths
            const demoDrop = (process.env.GAMEDECK_DEMO_DROP || '').split(';').map((s) => s.trim()).filter(Boolean);
            if (demoDrop.length) {
              await wc.executeJavaScript(`__gd.dragDepth = 1; __gd.dragging = true; __gd.dropCount = ${demoDrop.length}; void 0;`);
              await wait(2200);                                  // 遮罩停住：松手加入 N 个
              const info = await wc.executeJavaScript(`(async () => {
                const r = await window.gamedeck.game.dropPaths(${JSON.stringify(demoDrop)}, []);
                __gd.dragDepth = 0; __gd.dragging = false; __gd.dropCount = 0;
                return JSON.stringify(r).slice(0, 300);
              })();`);
              console.log('[demo] drop ->', info);
              await wait(1900);                                  // 新卡片 + 数量变成 64
              await move('.card', 0); await wait(900);
            }
            await move('.card', 0); await wait(600);           // hover 出红键

            for (let i = 0; i < 5; i++) { wheel(320, 2); await wait(140); }   // 往下滚
            await wait(350);
            for (let i = 0; i < 6; i++) { wheel(-320, 2); await wait(120); }  // 滚回顶部
            await wait(300);

            await move('.card', 1);
            await click('.card', 1); await wait(650);          // 选中第 2 张
            await click('.tag-item', 1); await wait(900);      // 点分类「动作」
            await click('.nav-item', 0); await wait(700);      // 回封面墙

            await move('.card', 2);
            await click('.card', 2, 2); await wait(1100);      // 双击进详情
            await wc.executeJavaScript(`(()=>{const m=document.querySelector('.main');if(m)m.scrollTop=260;})();`);
            await wait(1200);                                  // 看资料卡
            await wc.executeJavaScript(`(()=>{__gd.goBack();})();`); await wait(800);

            await click('.nav-item', 3); await wait(1000);     // 列表视图
            await wc.executeJavaScript(`__gd.setView('settings'); void 0;`); await wait(1100);
            await click('.lang-btn', 1); await wait(1400);     // 切英文
            await wc.executeJavaScript(`__gd.layout='grid'; void 0;`); await wait(1500);  // 英文封面墙
            await move('.card', 1); await wait(700);
            await wc.executeJavaScript(`__gd.setView('settings'); void 0;`); await wait(700);
            await click('.lang-btn', 0); await wait(600);      // 切回中文
            await wc.executeJavaScript(`__gd.layout='grid'; void 0;`); await wait(700);
            await move('.card', 0); await wait(1400);          // 中文封面墙收尾
          } catch (e) {
            console.log('[demo] 脚本异常 ' + e.message);
          }

          recording = false;
          await wait(200);
          clearInterval(loop);
          const n = fs.readdirSync(outDir).filter((f) => f.endsWith('.jpg')).length;
          console.log('[demo] frames =', n, '->', outDir);
          app.exit(0);
          return;
        }
        if (process.env.GAMEDECK_SHOT_MODE === 'steam') {
          const n = await mainWin.webContents.executeJavaScript(
            `(()=>{const g=__gd.games.find(x=>x.steam);if(g)__gd.select(g);return g?g.name:''})()`);
          await new Promise((r) => setTimeout(r, 1200));
          await grab('steam');
          console.log('[shot] steam detail =', n);
          app.exit(0);
          return;
        }
        await grab('wall');
        await mainWin.webContents.executeJavaScript(`__gd.select(__gd.games.find(g => g.name === '燕云十六声') || __gd.games[0]); void 0;`);
        await new Promise((r) => setTimeout(r, 600));
        await grab('detail');
        await mainWin.webContents.executeJavaScript(`__gd.setView('doctor'); void 0;`);
        await new Promise((r) => setTimeout(r, 600));
        await grab('doctor');
        await mainWin.webContents.executeJavaScript(`__gd.setView('list'); void 0;`);
        await new Promise((r) => setTimeout(r, 500));
        await grab('list');
      } catch (e) {
        console.log('[shot] failed ' + e.message);
      }
      app.exit(0);
    }, 3000);
  }
  mainWin.on('maximize', () => send('win:state', { maximized: true }));
  mainWin.on('unmaximize', () => send('win:state', { maximized: false }));
  mainWin.on('close', (e) => {
    if (app.isQuitting) return;
    e.preventDefault();
    mainWin.hide();          // 关窗进托盘
  });
  if (IS_DEV) mainWin.webContents.on('before-input-event', (e, input) => {
    if (input.key === 'F12') mainWin.webContents.toggleDevTools();
  });
}

function send(channel, payload) {
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send(channel, payload);
}

/** 后台补齐/更新封面缩略图（分片执行，不阻塞首屏）；补完通知界面刷新 */
let warming = false;
function warmThumbs() {
  if (warming) return;
  let lib;
  try { lib = store.readLib(); } catch { return; }
  const todo = lib.games.filter((g) => store.thumbStale(g.id)).map((g) => g.id);
  if (!todo.length) return;
  warming = true;
  let i = 0;
  let made = 0;
  const step = () => {
    const t0 = Date.now();
    while (i < todo.length && Date.now() - t0 < 60) {
      if (store.makeThumb(todo[i], nativeImage)) made += 1;
      i += 1;
    }
    if (i < todo.length) { setTimeout(step, 50); return; }
    warming = false;
    if (made) send('lib:changed');
  };
  step();
}

function showWindow(focusSearch = false) {
  if (!mainWin) return createWindow();
  if (mainWin.isMinimized()) mainWin.restore();
  mainWin.show();
  mainWin.focus();
  if (focusSearch) send('app:focus-search', true);
}

/* --------------------------------- 数据 ---------------------------------- */
function hydrate(lib) {
  const games = lib.games.map((g) => {
    const exeExists = g.exe ? store.pathExists(g.exe) : false;
    const dirExists = g.dir ? store.pathExists(g.dir) : false;
    // Steam 游戏没有 exe：交给 Steam 客户端，路径状态不算失效
    const steamOk = !!g.steam;
    return {
      ...g,
      coverUrl: store.coverUrl(g.id),
      thumbUrl: store.thumbUrl(g.id),
      sizeText: g.sizeBytes ? store.fmtSize(g.sizeBytes) : (g.sizeText || '—'),
      exists: exeExists || dirExists || steamOk,
      exeExists: exeExists || steamOk,
      playing: sessions.has(g.id),
    };
  });
  const tagCount = {};
  for (const g of games) for (const t of g.tags || []) tagCount[t] = (tagCount[t] || 0) + 1;
  const totalBytes = games.reduce((s, g) => s + (g.sizeBytes || 0), 0);
  return {
    games,
    broken: lib.broken || [],
    updatedAt: lib.updatedAt,
    stats: {
      count: games.length,
      totalBytes,
      totalText: store.fmtSize(totalBytes),
      tags: Object.entries(tagCount).sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n })),
      missing: games.filter((g) => !g.exists).length,
      totalSeconds: games.reduce((s, g) => s + (g.playSeconds || 0), 0),
    },
  };
}

/* ------------------------------ 游玩时长跟踪 ------------------------------ */
/* 具体判定逻辑在 scripts/playtime.cjs（纯 Node，可用 scripts/test-playtime.cjs 单独验证）：
   收集游戏目录里的全部正常 exe 名（含启动器）→ 每次 tasklist 全量比对 → 命中开会话、
   连续两 tick 未命中结算。谁启动的都算，退出时 flush 强制落盘。 */
const PLAY_DEBUG = process.env.GAMEDECK_DEBUG_PLAY === '1';
function playDebug(...args) {
  try {
    fs.appendFileSync(path.join(store.DATA_DIR, 'debug-play.log'),
      new Date().toISOString() + ' ' + args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ') + '\n');
  } catch { /* 日志失败不影响主流程 */ }
}

const playtime = createTracker({
  readLib: store.readLib,
  writeLib: store.writeLib,
  send,
  pathExists: store.pathExists,
  findSteamDir: (g) => { try { return steam.findInstallDir(g.appid || g.steam); } catch { return ''; } },
  debug: (...a) => { if (PLAY_DEBUG) playDebug(...a); },
});

/** 兼容老调用点：sessions.has(id) 判断是否在玩 */
const sessions = { has: (id) => playtime.has(id), size: 0 };
function startSession(game) { return playtime.markStart(game); }
function flushSessions() { return playtime.flush(); }

/* --------------------------------- 启动 ---------------------------------- */
async function launchGame(id) {
  const lib = store.readLib();
  const g = store.findBy(lib, id);
  if (!g) return { ok: false, error: '库里找不到这个游戏' };

  /* Steam 游戏：交给 Steam 客户端启动（会自动更新、同步云存档） */
  if (g.steam) {
    try {
      await shell.openExternal(steam.launchUrl(g.steam));
      startSession(g);   // Steam 游戏看不到进程名，只记启动次数
      return { ok: true, name: g.name, via: 'steam' };
    } catch (e) {
      return { ok: false, error: '调用 Steam 失败：' + String(e.message || e) };
    }
  }

  const lnk = g.lnk && store.pathExists(g.lnk) ? g.lnk : null;
  const exe = g.exe && store.pathExists(g.exe) ? g.exe : null;
  if (!lnk && !exe) return { ok: false, error: '启动文件不存在：' + (g.exe || g.lnk || '（未设置）') };

  try {
    if (lnk) {
      const err = await shell.openPath(lnk);
      if (err) throw new Error(err);
    } else {
      const child = spawn(exe, [], {
        cwd: path.dirname(exe), detached: true, stdio: 'ignore', windowsHide: false,
      });
      child.unref();
    }
    startSession(g);
    return { ok: true, name: g.name };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
}

/* -------------------------------- 封面抓取 -------------------------------- */
function httpGet(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      timeout: 12000,
      headers: { 'User-Agent': 'Mozilla/5.0 GameDeck/1.0' },
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 3) {
        res.resume();
        return resolve(httpGet(res.headers.location, redirects + 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

async function fetchSteamCover(game) {
  let appid = game.appid || null;
  if (!appid) {
    const q = encodeURIComponent(game.name);
    const buf = await httpGet(`https://store.steampowered.com/api/storesearch/?term=${q}&l=schinese&cc=CN`);
    const json = JSON.parse(buf.toString('utf8'));
    const hit = (json.items || [])[0];
    if (!hit) return { ok: false, error: 'Steam 上没搜到同名游戏' };
    appid = hit.id;
  }
  const urls = [
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900.jpg`,
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900_2x.jpg`,
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`,
  ];
  for (const u of urls) {
    try {
      const buf = await httpGet(u);
      if (buf.length > 5000) {
        store.saveCoverBuffer(game.id, buf, 'jpg');
        return { ok: true, coverUrl: store.coverUrl(game.id), appid };
      }
    } catch { /* 试下一个 */ }
  }
  return { ok: false, error: 'Steam CDN 上没有可用封面' };
}

/* --------------------------------- 扫描 ---------------------------------- */
function getScanRoots() {
  const cfg = store.readConfig();
  const roots = (cfg.scanRoots || []).filter((r) => r.enabled !== false).map((r) => r.path);
  return roots.length ? roots : store.DEFAULT_SCAN_ROOTS.map((r) => r.path);
}

function getScanDepth() {
  const cfg = store.readConfig();
  return Math.min(5, Math.max(1, Number(cfg.depth) || 3));
}

/* 挑启动文件：先认「启动器」，再按体积取最大的正常 exe */
const LAUNCHER_NAME = /^(launcher|launch|start|startup|play|run|game[_-]?start|开始游戏|启动器|启动游戏|运行游戏|游戏启动)$/i;
const EXE_BAD = /unins|setup|install|crash|report|update|dxsetup|vcredist|launcher_?helper|卸载|修复|_helper|helper\.exe/i;

function findExeIn(dir) {
  let best = null, bestSize = 0, launcher = null, launcherSize = 0;
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  for (const e of ents) {
    if (!e.isFile() || !/\.exe$/i.test(e.name)) continue;
    let size = 0;
    try { size = fs.statSync(path.join(dir, e.name)).size; } catch { }
    if (EXE_BAD.test(e.name)) continue;
    const stem = e.name.replace(/\.exe$/i, '');
    if (LAUNCHER_NAME.test(stem) && size > launcherSize) {
      launcherSize = size;
      launcher = path.join(dir, e.name);
    }
    if (size > bestSize) { bestSize = size; best = path.join(dir, e.name); }
  }
  return launcher || best;
}

function scanTree(root, depth, out, visited) {
  if (depth < 0 || !store.pathExists(root)) return;
  const exe = findExeIn(root);
  const base = path.basename(root);
  if (exe) {
    out.push({ name: store.prettyName(root), dir: root, exe, sizeBytes: 0, group: store.guessGroup(root), source: 'scan' });
    return; // 找到了就当作游戏根目录，不再下钻
  }
  let ents;
  try { ents = fs.readdirSync(root, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    if (!e.isDirectory()) continue;
    if (/^(bin|binaries|engine|content|redist|_commonredist|node_modules|dx|support)$/i.test(e.name)) continue;
    const p = path.join(root, e.name);
    if (visited.has(p)) continue;
    visited.add(p);
    scanTree(p, depth - 1, out, visited);
  }
}

async function scanDirs(roots, depth = 3) {
  const lib = store.readLib();
  const known = new Set(lib.games.map((g) => (g.dir || '').toLowerCase()));
  const knownExe = new Set(lib.games.map((g) => (g.exe || '').toLowerCase()).filter(Boolean));
  const found = [];
  const visited = new Set();
  for (const r of roots) {
    if (!store.pathExists(r)) continue;
    const out = [];
    scanTree(r, depth, out, visited);
    for (const c of out) {
      const dl = c.dir.toLowerCase();
      if (known.has(dl) || knownExe.has((c.exe || '').toLowerCase())) continue;
      // 落在已收录游戏目录里的子目录，算同一款游戏，不重复报
      if (lib.games.some((g) => g.dir && dl.startsWith(g.dir.toLowerCase() + '\\'))) continue;
      if (found.some((f) => f.dir.toLowerCase() === dl)) continue;
      found.push(c);
    }
  }
  return found;
}

/* ------------------------------ 卸载与移除 -------------------------------- */
const uninstallWatch = new Map();

function watchUninstall(id, dir) {
  if (uninstallWatch.has(id)) return;
  let ticks = 0, emptyTicks = 0;
  const finish = (removed) => {
    clearInterval(t);
    uninstallWatch.delete(id);
    if (!removed) return;
    const lib = store.readLib();
    const g = lib.games.find((x) => x.id === id);
    if (!g) return;
    lib.games = lib.games.filter((x) => x.id !== id);
    store.writeLib(lib);
    send('lib:changed', { reason: 'uninstalled', id });
    try {
      new Notification({ title: 'GameDeck', body: `${g.name} 已卸载，已从库中移除`, icon: iconPath() }).show();
    } catch { }
  };
  const t = setInterval(() => {
    ticks++;
    if (!store.pathExists(dir)) return finish(true);
    if (!store.hasAnyExe(dir)) emptyTicks++; else emptyTicks = 0;
    if (emptyTicks >= 3) return finish(true);   // 目录残留但 exe 全没了，按卸载完成处理
    if (ticks > 240) finish(false);             // 20 分钟还没动静就放弃监听
  }, 5000);
}

function gameTargetDir(g) {
  return (g.dir || (g.exe ? path.dirname(g.exe) : '') || '').replace(/[\\/]+$/, '');
}

/* --------------------------------- IPC ---------------------------------- */
/* ------------------------------- 拖拽入库 -------------------------------- */
/** 从文件名推名字：去掉 .lnk/.exe 和「- 快捷方式」这类尾巴 */
function nameFromFile(p) {
  let base = path.basename(p).replace(/\.(lnk|exe|url|bat|cmd)$/i, '');
  base = base.replace(/\s*[-—_]\s*快捷方式$/i, '').replace(/\s*快捷方式$/i, '');
  return base.trim() || path.basename(p);
}

/**
 * 把拖进来的一个路径解析成游戏条目。
 * 支持：快捷方式(.lnk)、启动程序(.exe)、游戏目录。
 */
function resolveDrop(p) {
  let stat = null;
  try { stat = fs.statSync(p); } catch { return { error: '路径不存在：' + p }; }
  const ext = path.extname(p).toLowerCase();

  /* Steam 链接：.url 快捷方式（URL=steam://rungameid/xxx） */
  if (ext === '.url') {
    const hit = steam.fromInput(p);
    if (!hit) return { error: '这个 .url 不是 Steam 链接：' + path.basename(p) };
    return { name: hit.name || 'Steam 游戏 ' + hit.appid, steam: hit.appid, url: hit.url, source: 'steam' };
  }

  /* 快捷方式：读真实目标，lnk 本身留着（启动时优先走 lnk 能保留工作目录） */
  if (ext === '.lnk') {
    let s = null;
    try { s = shell.readShortcutLink(p); } catch (e) { return { error: '快捷方式读不出来：' + e.message }; }
    const target = s && s.target ? s.target : '';
    if (!target) return { error: '快捷方式没有目标：' + path.basename(p) };
    /* 有些 Steam 快捷方式也是 .lnk，目标里带 steam:// 或 appid */
    const byUrl = steam.parseAppid(target) || steam.parseAppid(s && s.args ? s.args : '');
    if (path.extname(target).toLowerCase() !== '.exe') {
      if (/steam:\/\//i.test(target + ' ' + (s.args || '')) || byUrl) {
        return { name: nameFromFile(p), steam: byUrl, url: 'steam://rungameid/' + byUrl, source: 'steam' };
      }
      return { error: '快捷方式指向的不是 exe（' + path.basename(target) + '），不能直接当游戏启动' };
    }
    const dir = s.cwd && store.pathExists(s.cwd) ? s.cwd : store.guessRoot(target);
    return { name: nameFromFile(p), exe: target, dir, lnk: p, args: s.args || '', source: 'drop' };
  }

  /* 直接拖 exe：名字优先取游戏根目录名，其次文件名 */
  if (ext === '.exe') {
    const dir = store.guessRoot(p);
    const dn = dir ? path.basename(dir) : '';
    const generic = /^(bin|bin64|win32|win64|x64|binaries|game|games|common|steamapps|program files.*)$/i.test(dn);
    return { name: dn && !generic ? store.prettyName(dir) : nameFromFile(p), exe: p, dir, source: 'drop' };
  }

  /* 拖目录：优先找「启动器」，没有再取最大的正常 exe */
  if (stat.isDirectory()) {
    let exe = findExeIn(p);
    if (!exe) {
      const out = [];
      scanTree(p, 2, out, new Set());
      const pick = out.find((c) => LAUNCHER_NAME.test(path.basename(c.exe).replace(/\.exe$/i, ''))) || out[0];
      exe = pick ? pick.exe : null;
    }
    if (!exe) return { error: '这个目录里没找到可执行文件：' + path.basename(p) };
    return { name: store.prettyName(p), exe, dir: store.guessRoot(exe) || p, source: 'drop' };
  }

  return { error: '暂不支持这种文件：' + path.basename(p) + '（只认 exe / 快捷方式 / 目录）' };
}

/** 新入库后后台补简介和封面，好了再刷新界面 */
async function enrichAfterAdd(id) {
  try {
    const lib = store.readLib();
    const g = lib.games.find((x) => x.id === id);
    if (!g) return;
    if (g.steam) {
      await steam.enrichGame(lib, g, { force: false });
      store.writeLib(lib);
      send('lib:changed', hydrate(store.readLib()));
      return;
    }
    const cfg = store.readConfig();
    await meta.enrichGame(lib, g, {
      rawgKey: process.env.RAWG_API_KEY || cfg.rawgKey || '',
      force: false,
      overwriteDesc: false,
    });
    store.writeLib(lib);
  } catch { /* 抓不到就算了，不影响入库 */ }
  send('lib:changed', hydrate(store.readLib()));
}

function registerIpc() {
  ipcMain.handle('lib:get', () => hydrate(store.readLib()));

  ipcMain.handle('game:add', (e, input) => {
    const lib = store.readLib();
    if (!input || !input.name) return { ok: false, error: '缺少游戏名称' };
    const { game, created } = store.upsertGame(lib, { ...input, source: input.source || 'manual' });
    store.writeLib(lib);
    playtime.clearCache(game.id);
    return { ok: true, created, id: game.id, data: hydrate(store.readLib()) };
  });

  /** 拖拽入库：一次可以拖多个文件/快捷方式/目录/Steam 链接 */
  ipcMain.handle('game:drop', async (e, payload) => {
    const paths = ((payload && payload.paths) || []).filter(Boolean);
    const urls = ((payload && payload.urls) || []).filter(Boolean);
    if (!paths.length && !urls.length) return { ok: false, error: '没收到文件' };
    const lib = store.readLib();
    const added = [], skipped = [], failed = [], linked = [];

    const items = paths.map((p) => resolveDrop(p));
    /* Steam 链接：先查一下商店接口拿到真实名字，查不到就用占位名，入库后再补 */
    for (const u of urls) {
      const hit = steam.fromInput(u);
      if (!hit) { failed.push({ file: String(u).slice(0, 40), error: '不是 Steam 链接' }); continue; }
      let name = hit.name || 'Steam 游戏 ' + hit.appid;
      try {
        const r = await steam.fetchApp(hit.appid, { maxAge: 7 * 864e5 });
        if (r.ok && r.name) name = r.name;
      } catch { /* 联网失败就先用占位名 */ }
      items.push({ name, steam: hit.appid, url: 'steam://rungameid/' + hit.appid, source: 'steam' });
    }

    for (let i = 0; i < items.length; i++) {
      const r = items[i];
      const file = r.error ? path.basename(paths[i] || '') : '';
      if (r.error) { failed.push({ file: file || '未识别', error: r.error }); continue; }

      const key = (r.exe || '').toLowerCase();
      const dirKey = (r.dir || '').toLowerCase();
      // 判重：同一个 exe、同一个快捷方式、同一个 steam appid；没有 exe 时才按目录比。
      // 不能只按目录比——同一文件夹里放多个快捷方式（比如桌面）会互相误判成重复。
      const dup = lib.games.find((g) =>
        (key && (g.exe || '').toLowerCase() === key) ||
        (g.lnk && g.lnk.toLowerCase() === r.lnk && r.lnk) ||
        (r.steam && String(g.steam || '') === String(r.steam)) ||
        (!key && !r.steam && dirKey && (g.dir || '').toLowerCase() === dirKey));
      if (dup) { skipped.push({ name: dup.name, id: dup.id, reason: '已经在库里了' }); continue; }

      /* Steam 链接：如果库里已经有同一款（原来手动加的非 Steam 条目），补上 appid 即可 */
      if (r.steam) {
        const ex = steam.findExisting(lib, r.steam, r.name);
        if (ex.game) {
          ex.game.steam = String(r.steam);
          ex.game.url = 'steam://rungameid/' + r.steam;
          if (ex.dir && !ex.game.dir) ex.game.dir = ex.dir;
          linked.push({ id: ex.game.id, name: ex.game.name, steam: r.steam, how: ex.how });
          continue;
        }
      }

      // id 相同说明是同一款（比如游戏目录和目录里的 exe 一起拖进来），不要覆盖已有记录
      const id = store.makeId(r.name, r.dir);
      const same = lib.games.find((g) => g.id === id);
      if (same) { skipped.push({ name: same.name, id: same.id, reason: '已经在库里了' }); continue; }

      const { game, created } = store.upsertGame(lib, r);
      if (created) added.push({ id: game.id, name: game.name, steam: game.steam || '' });
      else skipped.push({ name: game.name, id: game.id, reason: '已经在库里了' });
    }

    if (added.length || linked.length) store.writeLib(lib);
    playtime.clearCache();
    const data = hydrate(store.readLib());
    const pending = added.map((a) => a.id).concat(linked.map((l) => l.id));
    if (pending.length) {
      send('lib:changed', data);
      // 一个个补资料，别把界面卡住
      (async () => { for (const id of pending) await enrichAfterAdd(id); })();
    }
    return { ok: true, added, skipped, failed, linked, data };
  });

  ipcMain.handle('game:update', (e, { id, patch }) => {
    const lib = store.readLib();
    const g = lib.games.find((x) => x.id === id);
    if (!g) return { ok: false, error: '未找到' };
    const p = { ...patch };
    if (p.tags) p.tags = store.normalizeTags(p.tags);
    if (p.sizeBytes !== undefined) p.sizeText = store.fmtSize(p.sizeBytes);
    Object.assign(g, p);
    store.writeLib(lib);
    playtime.clearCache(id);
    return { ok: true, data: hydrate(store.readLib()) };
  });

  /** 查询这个游戏有没有卸载程序，供移除弹窗决定默认选项 */
  ipcMain.handle('game:uninstaller', (e, { id }) => {
    const lib = store.readLib();
    const g = lib.games.find((x) => x.id === id);
    if (!g) return { ok: false, error: '未找到' };
    if (g.steam) {
      const dir = gameTargetDir(g) || steam.findInstallDir(g.steam);
      return {
        ok: true, dir, hasDir: !!dir && store.pathExists(dir), uninstaller: null,
        steam: g.steam, uninstallerName: 'Steam 内置卸载',
      };
    }
    const dir = gameTargetDir(g);
    const hasDir = !!dir && store.pathExists(dir);
    const uninstaller = hasDir ? store.findUninstaller(dir) : null;
    return {
      ok: true, dir, hasDir, uninstaller,
      uninstallerName: uninstaller ? path.basename(uninstaller) : null,
    };
  });

  /**
   * 移除游戏。mode:
   *   uninstall —— 优先跑目录里的卸载程序（找不到就打开目录让用户手动删）
   *   bin       —— 整个目录移入回收站
   *   lib       —— 只移出库，磁盘不动
   */
  ipcMain.handle('game:remove', async (e, { id, deleteFiles, mode }) => {
    const lib = store.readLib();
    const g = lib.games.find((x) => x.id === id);
    if (!g) return { ok: false, error: '未找到' };

    const target = gameTargetDir(g) || (g.steam ? steam.findInstallDir(g.steam) : '');
    const act = mode || (deleteFiles ? 'bin' : 'lib');

    /* ---- Steam 游戏：文件归 Steam 管，卸载走 Steam 客户端 ---- */
    if (g.steam) {
      if (act === 'bin') {
        return { ok: false, reason: 'steam', error: 'Steam 游戏的文件由 Steam 管理，不能直接扔回收站；请用「运行卸载程序（Steam）」' };
      }
      if (act === 'uninstall') {
        try {
          await shell.openExternal(steam.uninstallUrl(g.steam));
        } catch (err) {
          return { ok: false, error: '调用 Steam 失败：' + String(err.message || err) };
        }
        lib.games = lib.games.filter((x) => x.id !== id);
        store.writeLib(lib);
        return {
          ok: true, mode: 'steam', dir: target,
          note: '已在 Steam 里打开卸载窗口，接着确认即可；库里的条目已移除',
          data: hydrate(store.readLib()),
        };
      }
      lib.games = lib.games.filter((x) => x.id !== id);
      store.writeLib(lib);
      return { ok: true, mode: 'lib', data: hydrate(store.readLib()) };
    }

    /* ---- 卸载程序优先 ---- */
    if (act === 'uninstall') {
      if (!target || !store.pathExists(target)) {
        return { ok: false, reason: 'nodir', dir: target, error: '安装目录不存在：' + (target || '未设置') };
      }
      const un = store.findUninstaller(target);
      if (!un) {
        shell.openPath(target);
        return {
          ok: false, reason: 'no-uninstaller', dir: target,
          error: '这个目录里没有卸载程序，已为你打开安装目录，请手动删除',
        };
      }
      try {
        const child = spawn(un, [], { cwd: target, detached: true, stdio: 'ignore' });
        child.unref();
        watchUninstall(g.id, target);
        return { ok: true, mode: 'uninstall', uninstaller: un, uninstallerName: path.basename(un), dir: target };
      } catch (err) {
        return { ok: false, error: '卸载程序启动失败：' + err.message };
      }
    }

    /* ---- 整个目录进回收站 ---- */
    let removedFiles = null;
    if (act === 'bin') {
      if (!target) return { ok: false, error: '没有可删除的目录' };
      const norm = target;
      if (/^[A-Za-z]:$/i.test(norm) || norm.length < 8) {
        return { ok: false, error: '目录过浅，拒绝删除：' + norm };
      }
      const others = lib.games.filter((x) => x.id !== id && x.dir &&
        (x.dir.toLowerCase().startsWith(norm.toLowerCase() + '\\') ||
          norm.toLowerCase().startsWith(x.dir.toLowerCase() + '\\')));
      if (others.length) {
        return { ok: false, error: '该目录与其他游戏重叠（' + others.map((o) => o.name).join('、') + '），已中止删除' };
      }
      const r = store.toRecycleBin([norm], true);
      if (!r.ok) return { ok: false, error: '移入回收站失败：' + r.error };
      removedFiles = norm;
    }

    lib.games = lib.games.filter((x) => x.id !== id);
    store.writeLib(lib);
    return { ok: true, mode: act, removedFiles, data: hydrate(store.readLib()) };
  });

  ipcMain.handle('game:launch', async (e, { id }) => launchGame(id));

  ipcMain.handle('game:openFolder', async (e, { id }) => {
    const lib = store.readLib();
    const g = store.findBy(lib, id);
    if (!g) return { ok: false, error: '未找到' };
    const target = g.dir && store.pathExists(g.dir) ? g.dir
      : (g.exe ? path.dirname(g.exe) : (g.steam ? steam.findInstallDir(g.steam) : ''));
    if (!target || !store.pathExists(target)) {
      if (g.steam) {
        await shell.openExternal(steam.storeUrl(g.steam));
        return { ok: false, error: '本机没找到安装目录（可能没装或装在别的 Steam 库），已打开商店页' };
      }
      return { ok: false, error: '目录不存在' };
    }
    shell.openPath(target);
    return { ok: true };
  });

  ipcMain.handle('game:measure', (e, { id }) => {
    const lib = store.readLib();
    const g = lib.games.find((x) => x.id === id);
    if (!g) return { ok: false, error: '未找到' };
    const dir = g.dir || (g.exe ? path.dirname(g.exe) : '');
    if (!dir || !store.pathExists(dir)) return { ok: false, error: '目录不存在' };
    const bytes = store.dirSize(dir, 20000);
    g.sizeBytes = bytes;
    g.sizeText = store.fmtSize(bytes);
    store.writeLib(lib);
    return { ok: true, sizeBytes: bytes, sizeText: g.sizeText };
  });

  ipcMain.handle('cover:pick', async (e, { id }) => {
    const r = await dialog.showOpenDialog(mainWin, {
      title: '选择封面图片',
      filters: [{ name: '图片', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] }],
      properties: ['openFile'],
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    store.saveCover(id, r.filePaths[0]);
    store.makeThumb(id, nativeImage);
    return { ok: true, coverUrl: store.coverUrl(id), thumbUrl: store.thumbUrl(id) };
  });

  ipcMain.handle('cover:setPath', (e, { id, src }) => {
    try {
      if (!src || !store.pathExists(src)) return { ok: false, error: '图片不存在' };
      store.saveCover(id, src);
      store.makeThumb(id, nativeImage);
      return { ok: true, coverUrl: store.coverUrl(id), thumbUrl: store.thumbUrl(id) };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });

  ipcMain.handle('file:pickExe', async () => {
    const r = await dialog.showOpenDialog(mainWin, {
      title: '选择游戏启动文件',
      filters: [{ name: '可执行文件', extensions: ['exe', 'lnk', 'bat'] }],
      properties: ['openFile'],
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    const p = r.filePaths[0];
    return { ok: true, path: p, dir: store.guessRoot(p) };
  });

  ipcMain.handle('file:pickImage', async () => {
    const r = await dialog.showOpenDialog(mainWin, {
      title: '选择封面图片',
      filters: [{ name: '图片', extensions: ['jpg', 'jpeg', 'png', 'webp'] }],
      properties: ['openFile'],
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    return { ok: true, path: r.filePaths[0] };
  });

  ipcMain.handle('cover:fetch', async (e, { id }) => {
    const lib = store.readLib();
    const g = lib.games.find((x) => x.id === id);
    if (!g) return { ok: false, error: '未找到' };
    try {
      // Steam 游戏直接取官方竖版封面（library_600x900），比搜索引擎靠谱
      if (g.steam) {
        const r = await steam.enrichGame(lib, g, { force: true });
        if (!r.ok) return r;
        store.writeLib(lib);
        store.makeThumb(g.id, nativeImage);
        return { ok: true, coverUrl: store.coverUrl(g.id), thumbUrl: store.thumbUrl(g.id), from: 'steam', title: g.name };
      }
      // 官方资料源（Bangumi/VNDB）优先，再退百度图片
      const r = await coverSearch.searchCover(g);
      if (r.ok) {
        store.makeThumb(g.id, nativeImage);
        return { ok: true, coverUrl: store.coverUrl(g.id), thumbUrl: store.thumbUrl(g.id), from: r.from, title: r.title };
      }
      return r;
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });

  /* ---- 资料补全（RAWG / VNDB，带缓存） ---- */
  ipcMain.handle('meta:fetch', async (e, { id, force }) => {
    const lib = store.readLib();
    const g = lib.games.find((x) => x.id === id);
    if (!g) return { ok: false, error: '未找到' };
    const cfg = store.readConfig();
    try {
      const r = g.steam
        ? await steam.enrichGame(lib, g, { force: !!force })
        : await meta.enrichGame(lib, g, {
          rawgKey: process.env.RAWG_API_KEY || cfg.rawgKey || '',
          force: !!force,
          overwriteDesc: !!force,
        });
      if (!r.ok) return r;
      store.writeLib(lib);
      return {
        ok: true, source: r.source, cached: r.cached, title: r.title,
        desc: r.desc, released: r.released, rating: r.rating,
        coverUrl: store.coverUrl(g.id), data: hydrate(store.readLib()),
      };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });

  /* ---- 把资料里的类型导入标签 ---- */
  ipcMain.handle('meta:apply', async (e, { id, kind }) => {
    const lib = store.readLib();
    const g = lib.games.find((x) => x.id === id);
    if (!g) return { ok: false, error: '未找到' };
    let added = 0;
    if (kind === 'genres') {
      const cached = meta.readCache(g.id, 0) || {};
      const src = {
        genres: (g.meta && g.meta.genres) || cached.genres || [],
        fields: (g.meta && g.meta.fields) || cached.fields || null,
      };
      added = meta.mergeGenres(g, src);
      store.writeLib(lib);
    }
    return { ok: true, added, data: hydrate(store.readLib()) };
  });

  /* ---- 扫描目录配置 ---- */
  ipcMain.handle('config:get', () => {
    const cfg = store.readConfig();
    const roots = cfg.scanRoots.map((r) => ({ ...r, exists: store.pathExists(r.path) }));
    return { ok: true, config: cfg, roots };
  });

  ipcMain.handle('config:save', (e, incoming) => {
    const cfg = store.writeConfig(incoming || {});
    return { ok: true, config: cfg };
  });

  ipcMain.handle('config:pickRoot', async () => {
    const r = await dialog.showOpenDialog(mainWin, {
      title: '添加要扫描的游戏目录',
      properties: ['openDirectory'],
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    return { ok: true, path: r.filePaths[0] };
  });

  /* ---- 数据目录（库、封面、缓存放哪） ---- */
  ipcMain.handle('data:info', () => {
    const custom = !!store.readPointer();
    return {
      ok: true,
      dir: store.DATA_DIR,
      defaultDir: path.join(store.baseDir(), 'data'),
      custom,
      coverDir: store.COVER_DIR,
    };
  });

  ipcMain.handle('data:pick', async () => {
    const r = await dialog.showOpenDialog(mainWin, {
      title: '选择新的数据目录（库、封面会搬过去）',
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: path.dirname(store.DATA_DIR),
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    return { ok: true, path: r.filePaths[0] };
  });

  ipcMain.handle('data:move', (e, target) => {
    if (!target) return { ok: false, error: '没选目录' };
    const r = store.migrateDataDir(target);
    return r;
  });

  ipcMain.handle('data:reset', () => {
    const dir = store.resetDataDir();
    return { ok: true, dir };
  });

  ipcMain.handle('data:restart', () => {
    app.relaunch();
    setTimeout(() => app.exit(0), 120);
    return { ok: true };
  });

  ipcMain.handle('data:open', () => {
    shell.openPath(store.DATA_DIR);
    return { ok: true };
  });

  ipcMain.handle('scan:roots', async () => {
    const roots = getScanRoots();
    const depth = getScanDepth();
    const found = await scanDirs(roots, depth);
    return { ok: true, found, roots, depth };
  });

  ipcMain.handle('scan:auto', async () => {
    const found = await scanDirs(getScanRoots(), getScanDepth());
    return { ok: true, found };
  });

  ipcMain.handle('scan:pick', async () => {
    const r = await dialog.showOpenDialog(mainWin, {
      title: '选择要扫描的游戏目录',
      properties: ['openDirectory'],
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    const found = await scanDirs([r.filePaths[0]], 3);
    return { ok: true, found };
  });

  ipcMain.handle('scan:import', (e, { items }) => {
    const lib = store.readLib();
    let n = 0;
    for (const it of items || []) {
      store.upsertGame(lib, { ...it, source: 'scan', tags: it.tags || [] });
      n++;
    }
    store.writeLib(lib);
    return { ok: true, imported: n, data: hydrate(store.readLib()) };
  });

  ipcMain.handle('app:openPath', (e, { target }) => {
    if (!target) return { ok: false };
    if (/^https?:/i.test(target)) shell.openExternal(target);
    else shell.openPath(target);
    return { ok: true };
  });

  ipcMain.handle('app:notify', (e, { title, body }) => {
    try { new Notification({ title, body, icon: iconPath() }).show(); } catch { }
    return { ok: true };
  });

  ipcMain.handle('win:minimize', () => mainWin && mainWin.minimize());
  ipcMain.handle('win:maximize', () => {
    if (!mainWin) return false;
    if (mainWin.isMaximized()) mainWin.unmaximize(); else mainWin.maximize();
    return mainWin.isMaximized();
  });
  ipcMain.handle('win:close', () => mainWin && mainWin.close());
  ipcMain.handle('win:hide', () => mainWin && mainWin.hide());
  ipcMain.handle('app:quit', () => { app.isQuitting = true; app.quit(); });
}

/* --------------------------------- 托盘 ---------------------------------- */
function buildTray() {
  const img = nativeImage.createFromPath(iconPath()).resize({ width: 20, height: 20 });
  tray = new Tray(img);
  tray.setToolTip('GameDeck · 本机游戏库');
  const menu = Menu.buildFromTemplate([
    { label: '显示主界面', click: () => showWindow(false) },
    { label: '快速搜索游戏', click: () => showWindow(true) },
    { type: 'separator' },
    { label: '退出 GameDeck', click: () => { app.isQuitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu);
  tray.on('click', () => showWindow(false));
  tray.on('double-click', () => showWindow(true));
}

/* --------------------------------- 启动 ---------------------------------- */
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow(false));
  app.whenReady().then(() => {
    store.ensureDirs();
    registerIpc();
    createWindow();
    buildTray();
    setTimeout(() => warmThumbs(), 1500);
    const ok = globalShortcut.register('Alt+Space', () => {
      if (!mainWin) return createWindow();
      if (mainWin.isVisible() && mainWin.isFocused()) mainWin.hide();
      else showWindow(true);
    });
    if (!ok) globalShortcut.register('Control+Alt+G', () => showWindow(true));
    app.on('activate', () => showWindow(false));
    // 游玩时长巡检：每 5 秒扫一次进程（一次 tasklist 覆盖全部游戏），启动 3 秒后开始
    setTimeout(() => {
      playtime.tick();
      setInterval(() => playtime.tick(), 5000);
    }, 3000);
  });
  app.on('before-quit', () => { flushSessions(); app.isQuitting = true; });
  app.on('will-quit', () => { flushSessions(); globalShortcut.unregisterAll(); });
  app.on('window-all-closed', (e) => { e.preventDefault && e.preventDefault(); });
}