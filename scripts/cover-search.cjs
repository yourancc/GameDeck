/**
 * 封面检索：先试资料源（Bangumi / VNDB，命中即官方竖版图），
 * 再退到百度图片，按「竖版比例 + 尺寸 + 来源可信度」打分取最优。
 * 供 GUI 的「搜封面」按钮与脚本共用。
 */
const store = require('./store.cjs');
const meta = require('./meta.cjs');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const BAD_HOST = /taobao|alicdn|jd\.com|zhihu|tieba|zhimg|sohu|sina|toutiao|tmall/i;
const BAD_TITLE = /下载|礼包|充值|折扣|广告|排行榜|破解|激活|教程|攻略|礼包码|bt手游|安卓|苹果版|修改器/i;
const GOOD_HOST = /gamersky|3dmgame|steam|bilibili|vgtime|gcores|ali213|17173|indienova|gamer\.com|itch|bangumi/i;

function scoreItem(it) {
  const w = Number(it.width) || 0;
  const h = Number(it.height) || 0;
  if (!w || !h || w < 360) return -1;
  const ratio = h / w;
  let s = 0;
  if (ratio >= 1.15 && ratio <= 1.85) s += 40;
  else if (ratio >= 0.95 && ratio < 1.15) s += 22;
  else if (ratio > 1.85) s += 10;
  else s += 4;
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

/** 百度图片搜索，容错解析（百度偶尔会吐非法转义） */
async function baiduImages(q) {
  const url = 'https://image.baidu.com/search/acjson?tn=resultjson_com&ipn=rj&ct=201326592&is=&fp=result'
    + '&word=' + encodeURIComponent(q) + '&queryWord=' + encodeURIComponent(q)
    + '&cl=2&lm=-1&ie=utf-8&oe=utf-8&st=-1&z=&ic=&hd=&latest=&copyright=&s=&se=&tab=&width=&height='
    + '&face=&istype=2&jc=&pn=0&rn=30&gsm=1e';
  const r = await fetch(url, { headers: { 'User-Agent': UA, Referer: 'https://image.baidu.com/' } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  let text = await r.text();
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    // 把裸反斜杠转义掉再试一次
    text = text.replace(/\\(?!["\\/bfnrtu])/g, '\\\\');
    j = JSON.parse(text);
  }
  return (j.data || []).filter((x) => x && (x.middleURL || x.thumbURL));
}

function sniffExt(buf) {
  const sig = buf.slice(0, 4).toString('hex');
  if (sig === '89504e47') return 'png';
  if (sig.startsWith('ffd8')) return 'jpg';
  if (buf.slice(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return '';
}

async function download(url, referer) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Referer: referer || 'https://image.baidu.com/' }, signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length < 6000) throw new Error('图太小');
  const ext = sniffExt(buf);
  if (!ext) throw new Error('不是图片');
  return { buf, ext };
}

/**
 * 给某个游戏找封面并落盘。
 * @returns {Promise<{ok:boolean, from?:string, title?:string, error?:string}>}
 */
async function searchCover(game) {
  // 1) 官方源
  const queries = [game.name];
  try {
    const table = JSON.parse(require('fs').readFileSync(require('path').join(store.DATA_DIR, 'aliases.json'), 'utf8'));
    const hit = table[game.name];
    if (Array.isArray(hit)) queries.push(...hit);
    else if (hit) queries.push(hit);
  } catch { /* 没有别名表 */ }

  for (const q of queries) {
    for (const fn of [meta.bgmSearch, meta.vndbSearch]) {
      try {
        const m = await fn(q);
        if (m && m.coverUrl) {
          const img = await download(m.coverUrl, 'https://bangumi.tv/');
          store.saveCoverBuffer(game.id, img.buf, img.ext === 'jpg' ? 'jpg' : img.ext);
          return { ok: true, from: m.source, title: m.title };
        }
      } catch { /* 换下一个源 */ }
    }
  }

  // 2) 百度图片兜底
  const cands = [];
  for (const q of [`${game.name} 游戏 封面`, `${game.name} 游戏海报`]) {
    try {
      (await baiduImages(q)).forEach((it) => cands.push(it));
    } catch { /* 忽略 */ }
  }
  const ranked = cands.map((it) => ({ ...it, s: scoreItem(it) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 3);
  for (const c of ranked) {
    try {
      const img = await download(c.middleURL);
      store.saveCoverBuffer(game.id, img.buf, img.ext === 'jpg' ? 'jpg' : img.ext);
      return { ok: true, from: 'baidu', title: String(c.fromPageTitleEnc || '').slice(0, 40), score: c.s };
    } catch { /* 换下一张 */ }
  }
  return { ok: false, error: '没找到合适的封面' };
}

module.exports = { searchCover, baiduImages, scoreItem };