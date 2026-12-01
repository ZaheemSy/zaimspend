"""Launcher icons from design/app-icon-source.png (white logo on a flat coloured square).
Usage: python3 design/make_icons.py design/app-icon-source.png android/app/src/main/res preview.png"""
import sys, os
from PIL import Image, ImageDraw, ImageChops

src, res, preview = sys.argv[1], sys.argv[2], sys.argv[3]
im = Image.open(src).convert("RGB")
W = im.size[0]
RED = im.getpixel((5, 5))

# The white logo as an alpha mask: how far each pixel is from the background toward white,
# read from the colour channel that is darkest in the background (green for red, blue for yellow).
ch = min(range(3), key=lambda i: RED[i])
alpha = im.getchannel(ch).point(lambda v: max(0, min(255, round((v - RED[ch]) * 255 / (255 - RED[ch])))))
z = Image.new("RGBA", (W, W), (255, 255, 255, 255)); z.putalpha(alpha)
z = z.crop(alpha.getbbox())

ZW = 0.58  # logo's longest side as a share of the 108dp adaptive canvas (keeps it inside the 66dp safe circle)
def foreground(size):
    c = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    k = size * ZW / max(z.size); a = z.resize((round(z.width * k), round(z.height * k)), Image.LANCZOS)
    c.alpha_composite(a, ((size - a.width) // 2, (size - a.height) // 2))
    return c
def background(size):
    return Image.new("RGBA", (size, size), RED + (255,))
def composed(size):
    c = background(size); c.alpha_composite(foreground(size)); return c

def masked(img, mask_fn):
    s = img.size[0] * 4
    m = Image.new("L", (s, s), 0); mask_fn(ImageDraw.Draw(m), s)
    out = img.copy(); out.putalpha(m.resize(img.size, Image.LANCZOS)); return out

for d, m in {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}.items():
    folder = os.path.join(res, f"mipmap-{d}")
    fg = round(108 * m); legacy = round(48 * m)
    foreground(fg).save(os.path.join(folder, "ic_launcher_foreground.png"))
    background(fg).save(os.path.join(folder, "ic_launcher_background.png"))
    inner = composed(432).crop((72, 72, 360, 360)).resize((legacy, legacy), Image.LANCZOS)
    masked(inner, lambda d_, s: d_.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.2), fill=255)).save(os.path.join(folder, "ic_launcher.png"))
    masked(inner, lambda d_, s: d_.ellipse([0, 0, s - 1, s - 1], fill=255)).save(os.path.join(folder, "ic_launcher_round.png"))

# Preview: circle, squircle, rounded square
big = composed(432).crop((72, 72, 360, 360)); S = 288
sheet = Image.new("RGBA", (S * 3 + 80, S + 40), (255, 249, 244, 255))
shapes = [lambda d_, s: d_.ellipse([0, 0, s - 1, s - 1], fill=255),
          lambda d_, s: d_.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.36), fill=255),
          lambda d_, s: d_.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.12), fill=255)]
for i, f in enumerate(shapes):
    sheet.alpha_composite(masked(big, f), (20 + i * (S + 20), 20))
sheet.save(preview)
print("ok", RED)
