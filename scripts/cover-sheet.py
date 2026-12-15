# 生成封面校对图：每张缩略图下面标游戏名，方便一眼看出抓错/难看的那几张
import json, os, sys
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(os.path.dirname(ROOT), 'data')
LIB = os.path.join(DATA, 'library.json')
COVERS = os.path.join(DATA, 'covers')

lib = json.load(open(LIB, encoding='utf-8'))
games = lib['games']

CW, CH = 170, 240      # 缩略图尺寸（3:4 左右，跟新的卡片比例一致）
PAD = 14
LABEL_H = 34
COLS = 6

def font(size):
    for p in (r'C:\Windows\Fonts\msyh.ttc', r'C:\Windows\Fonts\msyhbd.ttc', r'C:\Windows\Fonts\simhei.ttf'):
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    return ImageFont.load_default()

f = font(13)
rows = (len(games) + COLS - 1) // COLS
sheet = Image.new('RGB', (COLS * (CW + PAD) + PAD, rows * (CH + LABEL_H + PAD) + PAD), '#f2f2f5')
d = ImageDraw.Draw(sheet)

missing = []
for i, g in enumerate(games):
    r, c = divmod(i, COLS)
    x = PAD + c * (CW + PAD)
    y = PAD + r * (CH + LABEL_H + PAD)
    path = None
    for ext in ('jpg', 'jpeg', 'png', 'webp'):
        p = os.path.join(COVERS, g['id'] + '.' + ext)
        if os.path.exists(p):
            path = p
            break
    if not path:
        missing.append(g['name'])
        d.rectangle([x, y, x + CW, y + CH], fill='#dddde2')
        d.text((x + 8, y + CH // 2), 'NO COVER', font=f, fill='#888')
    else:
        try:
            im = Image.open(path).convert('RGB')
            # 按 cover 方式裁切
            w, h = im.size
            scale = max(CW / w, CH / h)
            im2 = im.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.LANCZOS)
            left = (im2.width - CW) // 2
            top = (im2.height - CH) // 2
            im2 = im2.crop((left, top, left + CW, top + CH))
            sheet.paste(im2, (x, y))
        except Exception as e:
            d.rectangle([x, y, x + CW, y + CH], fill='#e8c8c8')
            d.text((x + 8, y + CH // 2), 'ERR', font=f, fill='#a00')
    name = g['name']
    if len(name) > 12:
        name = name[:11] + '…'
    d.text((x + 2, y + CH + 8), f'{i+1}.{name}', font=f, fill='#333')

out = os.path.join(DATA, sys.argv[1] if len(sys.argv) > 1 else 'cover-sheet.png')
sheet.save(out)
print('saved', out, 'size', sheet.size, 'missing', missing)