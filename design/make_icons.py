import sys, os
from PIL import Image, ImageDraw, ImageChops, ImageFilter
src, res, preview = sys.argv[1], sys.argv[2], sys.argv[3]
BG = (0x01, 0x2A, 0x58)
im = Image.open(src).convert("RGB")
W = im.size[0]

# 1. Clean square art: the pure-black corners outside the rounded square become navy.
px = im.load()
clean = im.copy(); cp = clean.load()
for y in range(W):
    for x in range(W):
        r, g, b = px[x, y]
        cx = min(x, W - 1 - x); cy = min(y, W - 1 - y)
        if r + g + b <= 12 and cx < 260 and cy < 260:
            cp[x, y] = BG

# 2. Rounded-square art with transparent corners (for old-style icons).
mask = Image.new("L", (W, W), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, W - 1, W - 1], radius=int(W * 0.2), fill=255)
rounded = im.convert("RGBA"); rounded.putalpha(ImageChops.multiply(mask, Image.new("L", (W, W), 255)))

SCALE = 0.64  # artwork size inside the 108dp adaptive canvas; 72dp in the middle is what shows
TOP, BOTTOM = (0x01, 0x35, 0x66), (0x00, 0x20, 0x4C)
def gradient(size):
    g = Image.new("RGBA", (size, size))
    d = ImageDraw.Draw(g)
    for y in range(size):
        t = y / (size - 1)
        d.line([(0, y), (size, y)], fill=tuple(round(a + (b - a) * t) for a, b in zip(TOP, BOTTOM)) + (255,))
    return g
# The art's own frame (rounded square + light rim) fades out, so it sits on the background seamlessly.
INSET = 80
fade = Image.new("L", (W, W), 0)
ImageDraw.Draw(fade).rounded_rectangle([INSET, INSET, W - 1 - INSET, W - 1 - INSET], radius=int(W * 0.17), fill=255)
fade = fade.filter(ImageFilter.GaussianBlur(28))
art = clean.convert("RGBA"); art.putalpha(fade)
def foreground(size):
    c = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    s = round(size * SCALE)
    c.alpha_composite(art.resize((s, s), Image.LANCZOS), ((size - s) // 2, (size - s) // 2))
    return c
def composed(size):
    c = gradient(size)
    f = foreground(size)
    c.alpha_composite(f)
    return c

dens = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}
for d, m in dens.items():
    folder = os.path.join(res, f"mipmap-{d}")
    fg = round(108 * m); legacy = round(48 * m)
    foreground(fg).save(os.path.join(folder, "ic_launcher_foreground.png"))
    gradient(fg).save(os.path.join(folder, "ic_launcher_background.png"))
    rounded.resize((legacy, legacy), Image.LANCZOS).save(os.path.join(folder, "ic_launcher.png"))
    # round legacy icon: the visible middle of the adaptive icon, cut to a circle
    big = composed(432); inner = big.crop((72, 72, 360, 360)).resize((legacy, legacy), Image.LANCZOS)
    cm = Image.new("L", (legacy * 4, legacy * 4), 0)
    ImageDraw.Draw(cm).ellipse([0, 0, legacy * 4 - 1, legacy * 4 - 1], fill=255)
    inner.putalpha(cm.resize((legacy, legacy), Image.LANCZOS))
    inner.save(os.path.join(folder, "ic_launcher_round.png"))

# Preview: how launchers mask the adaptive icon (circle, squircle, rounded square)
big = composed(432).crop((72, 72, 360, 360))  # 72dp visible area
S = 288; sheet = Image.new("RGBA", (S * 3 + 80, S + 40), (255, 249, 244, 255))
shapes = []
m1 = Image.new("L", (S, S), 0); ImageDraw.Draw(m1).ellipse([0, 0, S - 1, S - 1], fill=255); shapes.append(m1)
m2 = Image.new("L", (S, S), 0); ImageDraw.Draw(m2).rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.36), fill=255); shapes.append(m2)
m3 = Image.new("L", (S, S), 0); ImageDraw.Draw(m3).rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.12), fill=255); shapes.append(m3)
for i, m in enumerate(shapes):
    t = big.copy(); t.putalpha(m); sheet.alpha_composite(t, (20 + i * (S + 20), 20))
sheet.save(preview)
print("ok")
