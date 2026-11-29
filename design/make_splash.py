"""Splash image from design/splash-source.png (its checkerboard 'transparency' is painted in, so it is removed here).
Usage: python3 design/make_splash.py design/splash-source.png android/app/src/main/res src/assets/splash.png [preview.png]"""
import sys, os
from collections import deque
from PIL import Image, ImageFilter

src, res, rn_out = sys.argv[1], sys.argv[2], sys.argv[3]
preview = sys.argv[4] if len(sys.argv) > 4 else None
im = Image.open(src).convert("RGB")
W, H = im.size
px = im.load()

def checker(p):
    r, g, b = p
    # Painted checker squares are grey or white, never bluish; the receipt is always a little blue.
    return min(r, g, b) >= 190 and max(r, g, b) - min(r, g, b) <= 10 and b <= r + 1

# Flood fill the painted checkerboard from the border.
bg = bytearray(W * H)
q = deque()
for x in range(W):
    for y in (0, H - 1):
        q.append((x, y))
for y in range(H):
    for x in (0, W - 1):
        q.append((x, y))
while q:
    x, y = q.popleft()
    i = y * W + x
    if bg[i] or not checker(px[x, y]):
        continue
    bg[i] = 1
    if x > 0: q.append((x - 1, y))
    if x < W - 1: q.append((x + 1, y))
    if y > 0: q.append((x, y - 1))
    if y < H - 1: q.append((x, y + 1))

alpha = Image.new("L", (W, H))
alpha.putdata([0 if b else 255 for b in bg])
# Soften the cut edge by one pixel so it does not look jagged.
alpha = alpha.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))
art = im.convert("RGBA")
art.putalpha(alpha)
art = art.crop(art.getbbox())

def place(canvas_px, art_px):
    c = Image.new("RGBA", (canvas_px, canvas_px), (0, 0, 0, 0))
    a = art.copy()
    a.thumbnail((art_px, art_px), Image.LANCZOS)
    c.alpha_composite(a, ((canvas_px - a.width) // 2, (canvas_px - a.height) // 2))
    return c

# Android: 288dp canvas, art 145dp so the coin stays inside the 192dp circle Android 12+ keeps.
for d, m in {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}.items():
    folder = os.path.join(res, f"drawable-{d}")
    os.makedirs(folder, exist_ok=True)
    place(round(288 * m), round(145 * m)).save(os.path.join(folder, "splash_icon.png"))
# React Native loading screen: same art, shown at 145 points (App.tsx SplashView).
a = art.copy(); a.thumbnail((510, 510), Image.LANCZOS); a.save(rn_out)

if preview:
    sheet = Image.new("RGBA", (900, 460), (255, 249, 244, 255))
    sheet.alpha_composite(place(420, 400), (10, 20))
    dark = Image.new("RGBA", (440, 460), (20, 20, 30, 255))
    dark.alpha_composite(place(420, 400), (10, 20))
    sheet.alpha_composite(dark, (460, 0))
    sheet.save(preview)
print("ok", art.size)
