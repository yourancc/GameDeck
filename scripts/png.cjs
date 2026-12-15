/** 极简 PNG 编码器：用来运行时生成托盘图标，避免依赖外部图片资源 */
const zlib = require('zlib');

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePNG(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 6;   // RGBA
  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** 画一个红色圆角方块 + 白色播放三角 */
function appIcon(size = 64) {
  const w = size, h = size;
  const buf = Buffer.alloc(w * h * 4);
  const r = size * 0.26;
  const cx1 = r, cy1 = r, cx2 = w - r, cy2 = h - r;
  const inRound = (x, y) => {
    if (x >= cx1 && x <= cx2) return y >= 0 && y <= h;
    if (y >= cy1 && y <= cy2) return x >= 0 && x <= w;
    const ccx = x < cx1 ? cx1 : cx2;
    const ccy = y < cy1 ? cy1 : cy2;
    return (x - ccx) ** 2 + (y - ccy) ** 2 <= r * r;
  };
  // 三角形（播放符号）
  const tx = size * 0.38, ty = size * 0.30, tsz = size * 0.40;
  const inTri = (x, y) => {
    if (x < tx || x > tx + tsz * 0.86) return false;
    const p = (x - tx) / (tsz * 0.86);       // 0..1 从左到右
    const half = (tsz / 2) * (1 - p);        // 收窄
    return Math.abs(y - (ty + tsz / 2)) <= half;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const px = x + 0.5, py = y + 0.5;
      const inside = inRound(px, py);
      const aa = inside ? 255 : 0;
      // 渐变 #FF5E5E -> #E33838
      const t = (px / w + py / h) / 2;
      let R = Math.round(255 - 28 * t), G = Math.round(94 - 38 * t), B = Math.round(94 - 38 * t);
      if (inTri(px, py)) { R = 255; G = 255; B = 255; }
      buf[i] = R; buf[i + 1] = G; buf[i + 2] = B; buf[i + 3] = aa;
    }
  }
  return encodePNG(w, h, buf);
}

module.exports = { encodePNG, appIcon };