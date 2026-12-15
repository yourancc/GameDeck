/**
 * 游玩时长跟踪自测：node scripts/test-playtime.cjs
 *
 * 模拟「启动器型游戏」：库里记的是 actualgame.exe，实际跑起来的是 launcher.exe，
 * 老实现（只比对 game.exe 一个进程名）会记 0 秒。新实现应能识别并按秒累加。
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { createTracker } = require('./playtime.cjs');

const TMP = 'D:\\_gd_pt_test';
const GAME_DIR = path.join(TMP, 'FakeGame');

function setup() {
  if (fs.existsSync(TMP)) fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(GAME_DIR, { recursive: true });
  const ping = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'ping.exe');
  fs.copyFileSync(ping, path.join(GAME_DIR, 'actualgame.exe'));
  fs.copyFileSync(ping, path.join(GAME_DIR, 'launcher.exe'));   // 启动器：真正被拉起来的进程
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  setup();
  const lib = {
    games: [{
      id: 'g_test', name: '启动器游戏', dir: GAME_DIR,
      exe: path.join(GAME_DIR, 'actualgame.exe'), playSeconds: 0, playCount: 0,
    }],
    broken: [],
  };
  let written = 0;
  const events = [];
  let fakeNow = Date.now();

  const tracker = createTracker({
    readLib: () => JSON.parse(JSON.stringify(lib)),
    writeLib: (l) => { written += 1; lib.games = l.games; },
    send: (ch, p) => events.push(ch + ':' + JSON.stringify(p)),
    pathExists: (p) => fs.existsSync(p),
    now: () => fakeNow,
  });

  // 只跑启动器，不跑库里记的 exe —— 模拟「开始游戏.exe → 真正游戏」
  const child = spawn(path.join(GAME_DIR, 'launcher.exe'), ['-t', '127.0.0.1'], { detached: true, stdio: 'ignore' });
  child.unref();
  await sleep(2500);

  const t1 = await tracker.tick();                       // 应当开会话
  const playingAfterFirst = tracker.has('g_test');

  fakeNow += 12000;                                      // 假装玩了 12 秒
  await tracker.tick();

  try { process.kill(child.pid); } catch { /* 已退出 */ }
  child.kill && child.kill();

  await tracker.tick();                                  // 第 1 次未命中（宽限期）
  const stillPlaying = tracker.has('g_test');
  fakeNow += 5000;
  const t2 = await tracker.tick();                       // 第 2 次未命中 → 结算

  const g = lib.games[0];
  const result = {
    startedOnFirstTick: t1.started.includes('g_test'),
    playingAfterFirst,
    stillPlayingDuringGrace: stillPlaying,
    endedOnSecondMiss: t2.ended.map((e) => e.id).includes('g_test'),
    playSeconds: g.playSeconds,
    playCount: g.playCount,
    lastPlayedAt: g.lastPlayedAt,
    writes: written,
    events,
    pass: t1.started.includes('g_test') && stillPlaying && t2.ended.length === 1 && g.playSeconds >= 15 && g.playCount === 1,
  };
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.pass ? 0 : 1);
})().catch((e) => { console.error('测试异常', e); process.exit(2); });