/**
 * 用真实库副本验证「游玩时长」：挑一款本机真实存在的游戏，
 * 把它目录里的某个候选 exe 名字复刻成一个长驻进程（ping.exe 复制改名），
 * 看 tracker 能不能认出来并记时长。
 *
 *   node scripts/test-playtime-real.cjs
 *
 * 不碰 data/library.json 原件 —— 只读写临时副本。
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const pt = require('./playtime.cjs');

const ROOT = path.join(__dirname, '..');
const TMP = 'D:\\_gd_pt_real';
const exeSrc = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'ping.exe');
const dirOf = (g) => g.dir || g.path || '';

function rmrf(p) {
  try { fs.rmSync(p, { recursive: true, force: true }); } catch { /* 忽略 */ }
}

function main() {
  rmrf(TMP);
  fs.mkdirSync(TMP, { recursive: true });

  const realLib = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'library.json'), 'utf8'));
  const games = realLib.games || realLib;
  const exists = (p) => { try { return !!p && fs.statSync(p).isDirectory(); } catch { return false; } };

  let target = null;
  let names = [];
  for (const g of games) {
    if (!exists(dirOf(g))) continue;
    const n = Array.from(pt.exeNamesInDir(dirOf(g)));
    if (!n.length) continue;
    target = g;
    names = n;
    break;
  }
  if (!target) {
    console.error('没有找到可用于验证的游戏目录');
    process.exit(1);
  }
  console.log('目标游戏:', target.name);
  console.log('目录:', dirOf(target));
  console.log('候选 exe:', names.slice(0, 5).join(', '), '| 共', names.length, '个');

  const fakeExe = path.join(TMP, names[0]);
  fs.copyFileSync(exeSrc, fakeExe);

  const libCopy = path.join(TMP, 'library.json');
  const copy = JSON.parse(JSON.stringify(realLib));
  (copy.games || copy).forEach((g) => { g.playSeconds = 0; g.playCount = 0; g.lastPlayedAt = null; });
  fs.writeFileSync(libCopy, JSON.stringify(copy, null, 2), 'utf8');

  const events = [];
  const tracker = pt.createTracker({
    readLib: () => JSON.parse(fs.readFileSync(libCopy, 'utf8')),
    writeLib: (d) => fs.writeFileSync(libCopy, JSON.stringify(d, null, 2), 'utf8'),
    send: (ch, payload) => events.push(ch + ':' + (payload && payload.id)),
    pathExists: (p) => exists(p),
    findSteamDir: () => null,
    autoDetect: true,
    debug: (m) => console.log('[pt]', m),
  });

  const child = spawn(fakeExe, ['-n', '30', '127.0.0.1'], { stdio: 'ignore', windowsHide: true });

  let tickCount = 0;
  const iv = setInterval(() => {
    tracker.tick();
    tickCount += 1;
    const cur = JSON.parse(fs.readFileSync(libCopy, 'utf8'));
    const g = (cur.games || cur).find((x) => x.id === target.id);
    console.log(`tick#${tickCount} -> playSeconds=${g.playSeconds} playCount=${g.playCount}`);
    if (tickCount < 4) return;

    clearInterval(iv);
    try { child.kill(); } catch { /* 已退出 */ }
    setTimeout(() => {
      tracker.tick();
      tracker.tick();
      tracker.flush();
      const fin = JSON.parse(fs.readFileSync(libCopy, 'utf8'));
      const g2 = (fin.games || fin).find((x) => x.id === target.id);
      const ok = g2.playSeconds >= 8 && g2.playCount === 1;
      console.log('最终:', JSON.stringify({ playSeconds: g2.playSeconds, playCount: g2.playCount, lastPlayedAt: g2.lastPlayedAt }));
      console.log('事件:', events.join(' '));
      console.log(ok ? 'PASS' : 'FAIL');
      process.exit(ok ? 0 : 2);
    }, 900);
  }, 2500);
}

main();