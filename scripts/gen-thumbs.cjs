/**
 * 批量生成封面缩略图：electron scripts/gen-thumbs.cjs [--force]
 * 缩略图落在 <数据目录>/thumbs/<id>.jpg（360px 宽 JPEG），首屏只加载它。
 */
const { app, nativeImage } = require('electron');
const store = require('./store.cjs');

const force = process.argv.includes('--force');

app.disableHardwareAcceleration();

app.whenReady().then(() => {
  const lib = store.readLib();
  let made = 0, skipped = 0, failed = 0;
  const total = lib.games.length;
  for (const g of lib.games) {
    if (!force && !store.thumbStale(g.id)) { skipped += 1; continue; }
    if (store.makeThumb(g.id, nativeImage)) made += 1;
    else failed += 1;
  }
  console.log(`封面 ${total} 款：生成 ${made}，跳过 ${skipped}，失败 ${failed}`);
  console.log('缩略图目录：' + store.THUMB_DIR);
  app.exit(0);
});