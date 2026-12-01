"""Splash images: the "Zaimspend" wordmark (src/assets/logo.png, same as the Home header) in the middle
and the website line at the bottom. No icon.
Usage: python3 design/make_splash.py src/assets/logo.png android/app/src/main/res [preview.png]"""
import sys, os
from PIL import Image, ImageDraw, ImageFont

logo_src, res = sys.argv[1], sys.argv[2]
preview = sys.argv[3] if len(sys.argv) > 3 else None
URL = "www.zaheem.is-a.dev"
URL_COLOR = (0x6B, 0x72, 0x80, 255)  # theme colors.sub
FONT = "/System/Library/Fonts/Supplemental/Arial.ttf"

logo = Image.open(logo_src).convert("RGBA")
logo = logo.crop(logo.getchannel("A").getbbox())
LOGO_DP = 170  # wordmark width; fits inside the 192dp circle Android 12+ keeps of the 288dp icon canvas

def wordmark(m):
    c = Image.new("RGBA", (round(288 * m), round(288 * m)), (0, 0, 0, 0))
    w = round(LOGO_DP * m); a = logo.resize((w, round(w * logo.height / logo.width)), Image.LANCZOS)
    c.alpha_composite(a, ((c.width - a.width) // 2, (c.height - a.height) // 2))
    return c

def url_image(m):
    # 200 x 80 dp: the size Android 12+ uses for windowSplashScreenBrandingImage. Text 14sp.
    c = Image.new("RGBA", (round(200 * m), round(80 * m)), (0, 0, 0, 0))
    f = ImageFont.truetype(FONT, round(14 * m))
    d = ImageDraw.Draw(c)
    l, t, r, b = d.textbbox((0, 0), URL, font=f)
    d.text(((c.width - (r - l)) // 2 - l, (c.height - (b - t)) // 2 - t), URL, font=f, fill=URL_COLOR)
    return c

for d, m in {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}.items():
    folder = os.path.join(res, f"drawable-{d}")
    os.makedirs(folder, exist_ok=True)
    wordmark(m).save(os.path.join(folder, "splash_icon.png"))
    url_image(m).save(os.path.join(folder, "splash_url.png"))

if preview:
    m = 2; H = round(640 * m); W = round(360 * m)
    sheet = Image.new("RGBA", (W, H), (255, 249, 244, 255))
    wm = wordmark(m); sheet.alpha_composite(wm, ((W - wm.width) // 2, (H - wm.height) // 2))
    u = url_image(m); sheet.alpha_composite(u, ((W - u.width) // 2, H - u.height - round(24 * m)))
    sheet.save(preview)
print("ok")
