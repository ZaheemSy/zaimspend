"""Launcher icons from design/app-icon-source.png: a full square picture (golden crown on a purple glow).
Usage: python3 design/make_icons.py design/app-icon-source.png android/app/src/main/res preview.png

Adaptive icons (Android 8+) show only the middle 72dp of the 108dp layer, so the picture is put in that middle
part and the purple is carried out to the edges by mirroring the picture (no seams in colour).
The whole picture is the background layer; the foreground layer is empty."""
import sys, os
from PIL import Image, ImageDraw, ImageOps

src, res, preview = sys.argv[1], sys.argv[2], sys.argv[3]
im = Image.open(src).convert("RGB")
W = im.size[0]

# 3 x 3 mirrored tiles, then the middle 1.5 x W square: picture in the middle 2/3 (= 72 of 108dp).
fx, fy, fxy = ImageOps.mirror(im), ImageOps.flip(im), ImageOps.flip(ImageOps.mirror(im))
tiles = Image.new("RGB", (W * 3, W * 3))
for ty, row in enumerate([[fxy, fy, fxy], [fx, im, fx], [fxy, fy, fxy]]):
    for tx, t in enumerate(row):
        tiles.paste(t, (tx * W, ty * W))
P = W // 4  # extra on each side: W/4 + W + W/4 = 1.5 W, picture = 2/3 of the layer
layer = tiles.crop((W - P, W - P, 2 * W + P, 2 * W + P))

def background(size):
    return layer.resize((size, size), Image.LANCZOS).convert("RGBA")
def foreground(size):
    return Image.new("RGBA", (size, size), (0, 0, 0, 0))

def masked(img, mask_fn):
    s = img.size[0] * 4
    m = Image.new("L", (s, s), 0); mask_fn(ImageDraw.Draw(m), s)
    out = img.copy(); out.putalpha(m.resize(img.size, Image.LANCZOS)); return out

for d, m in {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}.items():
    folder = os.path.join(res, f"mipmap-{d}")
    fg = round(108 * m); legacy = round(48 * m)
    foreground(fg).save(os.path.join(folder, "ic_launcher_foreground.png"))
    background(fg).save(os.path.join(folder, "ic_launcher_background.png"))
    inner = im.resize((legacy, legacy), Image.LANCZOS).convert("RGBA")  # older phones: the picture itself
    masked(inner, lambda d_, s: d_.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.2), fill=255)).save(os.path.join(folder, "ic_launcher.png"))
    masked(inner, lambda d_, s: d_.ellipse([0, 0, s - 1, s - 1], fill=255)).save(os.path.join(folder, "ic_launcher_round.png"))

# Preview: what launchers show (middle 72 of 108dp) as circle, squircle, rounded square
big = background(432).crop((72, 72, 360, 360)); S = 288
sheet = Image.new("RGBA", (S * 3 + 80, S + 40), (255, 249, 244, 255))
shapes = [lambda d_, s: d_.ellipse([0, 0, s - 1, s - 1], fill=255),
          lambda d_, s: d_.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.36), fill=255),
          lambda d_, s: d_.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.12), fill=255)]
for i, f in enumerate(shapes):
    sheet.alpha_composite(masked(big, f), (20 + i * (S + 20), 20))
sheet.save(preview)
print("ok")
