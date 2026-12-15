/**
 * 把 main.js demo 模式录下的 JPG 序列合成 README 用的动图。
 *
 *   GAMEDECK_SHOT=1 GAMEDECK_SHOT_MODE=demo electron.exe .     # 先录帧
 *   node scripts/make-demo-gif.cjs [--w 1000] [--fps 8]
 *
 * 产出 docs/demo.gif（全局调色板 256 色，控制体积）。
 */
const fs = require('fs');
const path = require('path');
const { GIFEncoder, quantize, applyPalette } = require('gifenc');
const jpeg = require('jpeg-js');

const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
const pick = (name, def) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? Number(args[i + 1]) : def;
};
const argOf = (name, def) => {
  const hit = args.find((a) => a.startsWith('--' + name + '='));
  return hit ? hit.split('=').slice(1).join('=') : def;
};
// 录制时若用 GAMEDECK_HOME 指向了数据副本，帧也在副本里
const SRC = argOf('src', path.join(ROOT, 'data', 'demo-src'));
const OUT_DIR = path.join(ROOT, 'docs');
const OUT = path.join(OUT_DIR, 'demo.gif');
const OUT_W = pick('w', 1000);
const FPS = pick('fps', 8);

/** 面积平均缩放（RGBA in → RGBA out） */
function resize(src, sw, sh, dw, dh) {
  const dst = Buffer.alloc(dw * dh * 4);
  const xr = sw / dw;
  const yr = sh / dh;
  for (let y = 0; y < dh; y++) {
    const y0 = Math.floor(y * yr);
    const y1 = Math.min(sh, Math.max(y0 + 1, Math.floor((y + 1) * yr)));
    for (let x = 0; x < dw; x++) {
      const x0 = Math.floor(x * xr);
      const x1 = Math.min(sw, Math.max(x0 + 1, Math.floor((x + 1) * xr)));
      let r = 0; let g = 0; let b = 0; let a = 0; let n = 0;
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const o = (sy * sw + sx) * 4;
          r += src[o]; g += src[o + 1]; b += src[o + 2]; a += src[o + 3];
          n += 1;
        }
      }
      const o2 = (y * dw + x) * 4;
      dst[o2] = r / n; dst[o2 + 1] = g / n; dst[o2 + 2] = b / n; dst[o2 + 3] = a / n;
    }
  }
  return dst;
}

function main() {
  if (!fs.existsSync(SRC)) {
    console.error('没有找到帧目录，先跑 demo 录制:', SRC);
    process.exit(1);
  }
  const files = fs.readdirSync(SRC).filter((f) => /^f\d+\.jpg$/.test(f)).sort();
  if (!files.length) { console.error('帧目录是空的'); process.exit(1); }

  // 录制是 110ms/帧，按目标 fps 抽帧；delay 必须跟着抽帧间隔走，否则动图会快进
  const step = Math.max(1, Math.round((1000 / FPS) / 110));
  const picked = files.filter((_, i) => i % step === 0);
  const delay = step * 110;

  const first = jpeg.decode(fs.readFileSync(path.join(SRC, picked[0])), { useTArray: true });
  const SW = first.width;
  const SH = first.height;
  const DH = Math.round(OUT_W * (SH / SW) / 2) * 2;
  const DW = OUT_W;
  console.log(`源 ${SW}x${SH} → 输出 ${DW}x${DH}, ${picked.length} 帧 @ ${FPS}fps`);

  // 全局调色板：用 1/4 抽样像素统计，避免 UI 白底出现色带
  const rgbaFrames = [];
  picked.forEach((f, i) => {
    const img = i === 0 ? first : jpeg.decode(fs.readFileSync(path.join(SRC, f)), { useTArray: true });
    rgbaFrames.push(resize(img.data, img.width, img.height, DW, DH));
  });
  const sample = Buffer.alloc(Math.floor(rgbaFrames.length * DW * DH * 4 / 4 / 4) * 4);
  let si = 0;
  rgbaFrames.forEach((fr, fi) => {
    if (fi % 4) return;
    for (let p = 0; p < DW * DH; p += 4) {
      const o = p * 4;
      if ((p & 15) === 0 && si + 4 <= sample.length) {
        sample[si++] = fr[o]; sample[si++] = fr[o + 1]; sample[si++] = fr[o + 2]; sample[si++] = fr[o + 3];
      }
    }
  });
  const palette = quantize(sample.subarray(0, si), 256, { format: 'rgb565' });
  console.log('调色板:', palette.length, '色');

  // 全帧编码：界面里有大量整页切换和细文字，块差分容易留残影，代价不值得
  const gif = GIFEncoder();
  rgbaFrames.forEach((fr, i) => {
    const idx = applyPalette(fr, palette, 'rgb565');
    gif.writeFrame(idx, DW, DH, i === 0 ? { palette, delay, first: true } : { delay });
  });
  gif.finish();

  if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });
  const buf = Buffer.from(gif.bytes());
  fs.writeFileSync(OUT, buf);
  console.log(`已写出 ${OUT} ${(buf.length / 1024 / 1024).toFixed(2)} MB`);
}

main();
