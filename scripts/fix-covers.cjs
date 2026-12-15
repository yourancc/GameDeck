#!/usr/bin/env node
/**
 * 定点修封面：对指定游戏用百度图片重新找竖版封面。
 * 用法：
 *   node scripts/fix-covers.cjs "怪物碎碎机" "湖边小屋"     # 指定名字
 *   node scripts/fix-covers.cjs --dry "怪物碎碎机"           # 只打印候选，不落盘
 * 说明：百度的图自带宽高，按「竖版 + 尺寸 + 来源可信」打分，取最高分那张。
 */
const fs = require('fs');
const path = require('path');
const store = require('./store.cjs');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const argv = process.argv.slice(2);
const DRY = argv.includes('--dry');
const names = argv.filter((a) => !a.startsWith('--'));

const BAD_HOST = /taobao|alicdn|jd\.com|zhihu|doubanio.*icon|tieba|zhimg|sohu|sina|toutiao|360buy|tmall/i;
const BAD_TITLE = /下载|礼包|充值|折扣|广告|排行榜|破解|激活|教程|攻略|礼包码|bt手游|安卓|苹果版|ios/i;
const GOOD_HOST = /gamersky|3dmgame|steam|bilibili|vgtime|gcores|ali213|17173|gamersky|indienova|gamer\.com|itch|bangumi/i;

function scoreUrl(it) {
  const w = Number(it.width) || 0;
  const h = Number(it.height) || 0;
  if (!w || !h) return -1;
  const ratio = h / w; // 竖版 > 1
  if (w < 360) return -1;
  let s = 0;
  if (ratio >= 1.15 && ratio <= 1.85) s += 40;
  else if (ratio >= 0.95 && ratio < 1.15) s += 22; // 方图也凑合
  else if (ratio > 1.85) s += 10;                    // 手机长截图
  else s += 4;                                       // 横图，最差
  if (w >= 600) s += 12;
  if (h >= 800) s += 12;
  const host = String(it.middleURL || it.thumbURL || '');
  const title = String(it.fromPageTitleEnc || it.fromPageTitle || '');
  if (BAD_HOST.test(host)) s -= 60;
  if (GOOD_HOST.test(host)) s += 14;
  if (BAD_TITLE.test(title)) s -= 40;
  if (/封面|key ?art|主视觉|海报/i.test(title)) s += 8;
  return s;
}

async function baidu(q) {
  const url = 'https://image.baidu.com/search/acjson?tn=resultjson_com&ipn=rj&ct=201326592&is=&fp=result'
    + '&word=' + encodeURIComponent(q) + '&queryWord=' + encodeURIComponent(q)
    + '&cl=2&lm=-1&ie=utf-8&oe=utf-8&st=-1&z=&ic=&hd=&latest=&copyright=&s=&se=&tab=&width=&height='
    + '&face=&istype=2&jc=&pn=0&rn=30&gsm=1e';
  const r = await fetch(url, { headers: { 'User-Agent': UA, Referer: 'https://image.baidu.com/' } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = JSON.parse(await r.text());
  return (j.data || []).filter((x) => x && (x.middleURL || x.thumbURL));
}

async function download(url, referer) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Referer: referer || 'https://image.baidu.com/' } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length < 6000) throw new Error('图太小');
  const sig = buf.slice(0, 4).toString('hex');
  const isJpg = sig.startsWith('ffd8');
  const isPng = sig === '89504e47';
  const isWebp = buf.slice(8, 12).toString('ascii') === 'WEBP';
  if (!isJpg && !isPng && !isWebp) throw new Error('不是图片');
  return { buf, ext: isPng ? 'png' : isJpg ? 'jpg' : 'webp' };
}

(async () => {
  const lib = store.readLib();
  for (const name of names) {
    const g = lib.games.find((x) => x.name === name) || lib.games.find((x) => x.name.includes(name));
    if (!g) { console.log(`✗ 库里没有「${name}」`); continue; }
    const queries = [`${g.name} 游戏 封面`, `${g.name} key art`, `${g.name} 游戏海报`];
    const cands = [];
    for (const q of queries) {
      try {
        const list = await baidu(q);
        list.forEach((it) => cands.push({ ...it, q }));
      } catch (e) { console.log(`  ${g.name} 查询失败 ${q}: ${e.message}`); }
      await new Promise((r) => setTimeout(r, 700));
    }
    const ranked = cands
      .map((it) => ({ ...it, s: scoreUrl(it) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 4);

    if (!ranked.length) { console.log(`✗ ${g.name} 没有合格候选`); continue; }
    console.log(`\n${g.name}  候选 ${ranked.length} 条：`);
    ranked.forEach((c, i) => console.log(`  ${i + 1}. [${c.s}] ${c.width}x${c.height} ${String(c.fromPageTitleEnc || '').slice(0, 40)}  ${String(c.middleURL).slice(0, 90)}`));
    if (DRY) continue;

    let saved = '';
    for (const c of ranked) {
      try {
        const img = await download(c.middleURL, 'https://image.baidu.com/');
        const file = store.saveCoverBuffer(g.id, img.buf, img.ext);
        saved = `${path.basename(file)} ← [${c.s}] ${c.width}x${c.height}`;
        break;
      } catch (e) { console.log(`  ↳ 下载失败：${e.message}`); }
    }
    console.log(saved ? `✓ ${g.name}  ${saved}` : `✗ ${g.name} 全部下载失败`);
    await new Promise((r) => setTimeout(r, 600));
  }
})();