# 给找不到官方封面的游戏画一张「设计感占位封面」：
# 深色渐变 + 竖排标题 + 角标，替代截图/错图，视觉上不脏。
import json, os, sys, hashlib
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(os.path.dirname(ROOT), 'data')
lib = json.load(open(os.path.join(DATA, 'library.json'), encoding='utf-8'))

W, H = 480, 720
PALETTE = [  # (起始色, 结束色) 都是低饱和深色，跟网易云那种灰底红点缀更配
    ((28, 30, 38), (72, 52, 60)),
    ((24, 32, 36), (40, 66, 72)),
    ((32, 26, 34), (70, 44, 78)),
    ((30, 32, 26), (62, 68, 44)),
    ((26, 30, 44), (46, 58, 88)),
    ((34, 26, 26), (84, 46, 46)),
]

def font(size, bold=False):
    for p in ((r'C:\Windows\Fonts\msyhbd.ttc' if bold else r'C:\Windows\Fonts\msyh.ttc'),
              r'C:\Windows\Fonts\msyh.ttc', r'C:\Windows\Fonts\simhei.ttf'):
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    return ImageFont.load_default()

def grad(c1, c2):
    im = Image.new('RGB', (W, H))
    d = ImageDraw.Draw(im)
    for y in range(H):
        t = y / (H - 1)
        # 中心稍亮，上下压暗，做出一点灯光感
        k = 1 - abs(t - 0.38) * 0.55
        col = tuple(int((c1[i] + (c2[i] - c1[i]) * t) * k) for i in range(3))
        d.line([(0, y), (W, y)], fill=col)
    return im

def draw_cover(name, tags):
    h = int(hashlib.md5(name.encode('utf-8')).hexdigest()[:6], 16)
    c1, c2 = PALETTE[h % len(PALETTE)]
    im = grad(c1, c2)
    d = ImageDraw.Draw(im, 'RGBA')

    # 斜向细纹
    for x in range(-H, W, 26):
        d.line([(x, 0), (x + H, H)], fill=(255, 255, 255, 8), width=1)
    # 底部压暗
    for y in range(H - 260, H):
        a = int(110 * (y - (H - 260)) / 260)
        d.line([(0, y), (W, y)], fill=(0, 0, 0, a))

    # 标题：竖排，最多 3 列，从右往左
    title = name.strip()
    if len(title) > 12:
        title = title[:12]

    # 背景大号水印字（取标题首字），半透明叠一层
    ov = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    wm = font(260, bold=True)
    od.text((W * 0.26, H * 0.44), title[:1], font=wm, fill=(255, 255, 255, 9), anchor='mm')
    im = Image.alpha_composite(im.convert('RGBA'), ov).convert('RGB')
    d = ImageDraw.Draw(im, 'RGBA')

    per_col = 3
    size = 62 if len(title) <= 6 else 50
    f = font(size, bold=True)
    cjk = sum(1 for ch in title if '\u4e00' <= ch <= '\u9fff')
    if cjk >= 2:
        # 中文：竖排，最多 3 列（每列 3 字），从右往左，整体靠右下
        per_col = 3 if len(title) <= 9 else 4
        size = 62 if len(title) <= 6 else 54
        f = font(size, bold=True)
        cols = [title[i:i + per_col] for i in range(0, len(title), per_col)][:3]
        x = W - 52 - size / 2
        step = size + 16
        for col in cols:
            y = H - 150 - len(col) * (size + 6)
            for ch in col:
                d.text((x, y), ch, font=f, fill=(245, 245, 248), anchor='ma')
                y += size + 6
            x -= step
    else:
        # 英文：横排自动换行，压在左下
        f2 = font(46, bold=True)
        words, lines, cur = title.split(), [], ''
        for w in words:
            t = (cur + ' ' + w).strip()
            if d.textlength(t, font=f2) > W - 90 and cur:
                lines.append(cur); cur = w
            else:
                cur = t
        if cur: lines.append(cur)
        lines = lines[:4]
        y = H - 96 - len(lines) * 56
        for ln in lines:
            d.text((36, y), ln, font=f2, fill=(245, 245, 248))
            y += 56

    # 顶部小字
    fs = font(17)
    d.text((36, 34), 'GAMEDECK', font=fs, fill=(255, 255, 255, 90))
    # 底部标签
    tag = (tags or ['未分类'])[0]
    d.text((36, H - 58), tag, font=font(22), fill=(255, 255, 255, 170))
    d.line([(36, H - 74), (36 + 46, H - 74)], fill=(236, 65, 65, 220), width=3)

    # 内描边
    d.rectangle([0, 0, W - 1, H - 1], outline=(255, 255, 255, 9), width=2)
    return im

targets = json.load(open(sys.argv[1], encoding='utf-8')) if len(sys.argv) > 1 else []
by_name = {g['name']: g for g in lib['games']}
for name in targets:
    g = by_name.get(name)
    if not g:
        print('缺', name); continue
    im = draw_cover(g['name'], g.get('tags'))
    out = os.path.join(DATA, 'covers', g['id'] + '.jpg')
    im.save(out, quality=88)
    print('ok', g['name'])

