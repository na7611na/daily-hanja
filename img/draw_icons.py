# 앱 아이콘(img/icons/*.png)을 그려요: 주황 바탕에 흰 '漢'. python3 img/draw_icons.py
from PIL import Image, ImageDraw, ImageFont
import os

FONT = '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc'
ACCENT, DARK = (255, 122, 89), (228, 88, 58)
OUT = os.path.join(os.path.dirname(__file__), 'icons')


def draw(size, maskable=False, name=None):
    s = size * 4  # 크게 그린 뒤 줄여서 가장자리를 매끄럽게
    im = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if maskable:  # 안드로이드가 원·둥근 사각형으로 잘라도 글자가 남도록 꽉 채우고 글자는 가운데 작게
        d.rectangle([0, 0, s, s], fill=ACCENT)
        fs = int(s * 0.46)
    else:
        r = int(s * 0.22)
        d.rounded_rectangle([0, int(s * 0.04), s - 1, s - 1], r, fill=DARK)
        d.rounded_rectangle([0, 0, s - 1, int(s * 0.96)], r, fill=ACCENT)
        fs = int(s * 0.62)
    f = ImageFont.truetype(FONT, fs)
    box = d.textbbox((0, 0), '漢', font=f)
    w, h = box[2] - box[0], box[3] - box[1]
    cy = s * (0.5 if maskable else 0.48)
    d.text((s / 2 - w / 2 - box[0], cy - h / 2 - box[1]), '漢', font=f, fill='white', stroke_width=max(1, int(fs * 0.035)), stroke_fill='white')
    im = im.resize((size, size), Image.LANCZOS)
    im.save(os.path.join(OUT, name or f'icon-{size}.png'))


os.makedirs(OUT, exist_ok=True)
for n in (192, 512):
    draw(n)
    draw(n, maskable=True, name=f'maskable-{n}.png')
draw(180, name='apple-touch-icon.png')
draw(32, name='favicon-32.png')
