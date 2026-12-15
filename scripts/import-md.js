/**
 * 从 D:\游戏快捷方式\游戏清单.md 导入初始库
 * 用法: node scripts/import-md.js [md路径] [--merge]
 *   --merge 保留已存在的游戏（按 id 合并，不覆盖游玩记录）
 */
const fs = require('fs');
const path = require('path');
const store = require('./store.cjs');

const DEFAULT_MD = 'D:\\游戏快捷方式\\游戏清单.md';
const LNK_DIR = 'D:\\游戏快捷方式';

function clean(cell) {
  return String(cell || '')
    .trim()
    .replace(/^`(.+)`$/, '$1')
    .replace(/\\`/g, '`')
    .trim();
}

function cells(line) {
  return line.replace(/^\|/, '').replace(/\|$/, '').split('|');
}

function parse(mdText) {
  const lines = mdText.split(/\r?\n/);
  let section = '';
  const rows = { main: [], broken: [], launchers: [] };
  const HEAD = {
    main: ['游戏名称', '类型标签', '大小', '存放路径', '简介'],
    broken: ['名称', '路径', '大小', '原因'],
    launchers: ['快捷方式', '实际启动文件'],
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const h = line.match(/^##\s+(.+)$/);
    if (h) {
      const t = h[1].trim();
      section = t.includes('未能创建') ? 'broken'
        : t.includes('启动文件') ? 'launchers'
        : (t === 'D 盘' || t === 'H 目录' || t === 'E 盘') ? t
        : '';
      continue;
    }
    if (!line.startsWith('|')) continue;
    const cs = cells(line).map(clean);
    if (cs.every((c) => /^[-:\s]*$/.test(c))) continue; // 分隔行
    if (section === 'broken') {
      if (cs[0] === '名称') continue;
      if (cs.length >= 4) rows.broken.push({ name: cs[0], path: cs[1], sizeText: cs[2], reason: cs[3] });
    } else if (section === 'launchers') {
      if (cs[0] === '快捷方式') continue;
      if (cs.length >= 2) rows.launchers.push({ lnk: cs[0], exe: cs[1] });
    } else if (section) {
      if (cs[0] === '游戏名称') continue;
      if (cs.length >= 5) {
        rows.main.push({
          name: cs[0], tags: cs[1], sizeText: cs[2], dir: cs[3], desc: cs[4], group: section,
        });
      }
    }
  }
  return rows;
}

function main() {
  const args = process.argv.slice(2);
  const merge = args.includes('--merge');
  const mdPath = args.find((a) => !a.startsWith('--')) || DEFAULT_MD;
  if (!fs.existsSync(mdPath)) {
    console.error('找不到清单文件: ' + mdPath);
    process.exit(1);
  }
  const rows = parse(fs.readFileSync(mdPath, 'utf8'));
  const exeMap = new Map();
  for (const l of rows.launchers) {
    exeMap.set(l.lnk.replace(/\.lnk$/i, '').trim(), l.exe);
  }

  const lib = merge ? store.readLib() : { version: 1, updatedAt: null, games: [], broken: [] };
  if (!merge) lib.games = [];

  let created = 0, updated = 0;
  for (const r of rows.main) {
    const exe = exeMap.get(r.name) || '';
    let dir = r.dir;
    if (!dir && exe) dir = path.dirname(exe);
    const lnkPath = path.join(LNK_DIR, r.name + '.lnk');
    const { game, created: isNew } = store.upsertGame(lib, {
      name: r.name,
      tags: r.tags.split(/\s*·\s*/),
      dir,
      exe,
      lnk: fs.existsSync(lnkPath) ? lnkPath : '',
      sizeBytes: store.parseSize(r.sizeText),
      desc: r.desc,
      group: r.group,
      source: 'md',
    });
    if (!game.sizeText) game.sizeText = r.sizeText;
    isNew ? created++ : updated++;
  }
  lib.broken = rows.broken;
  store.writeLib(lib);

  const total = lib.games.reduce((s, g) => s + (g.sizeBytes || 0), 0);
  console.log(`导入完成: 新增 ${created}, 更新 ${updated}, 共 ${lib.games.length} 项, 合计 ${store.fmtSize(total)}`);
  console.log(`残骸记录 ${lib.broken.length} 项`);
  console.log('库文件: ' + store.LIB_FILE);
}

main();