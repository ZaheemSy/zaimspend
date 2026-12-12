"""Writes src/reports/currencyGlyphs.ts: currency signs that the PDF font (Helvetica) does not have, as SVG paths, so
reports can draw them as shapes (reports/pdfText.ts). Outlines come from Android's own fonts (DroidSans: Apache 2.0,
Noto: OFL) plus the Dirham sign from design/dirham/make_dirham_font.py.

Run (needs fonttools):
  adb pull /system/fonts <dir>
  python3 design/currency/make_currency_glyphs.py <dir>
Add a character to SOURCES when a new sign in utils/currencies.ts is not in Helvetica (WinAnsi)."""
import os, sys
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, 'design', 'dirham'))
import make_dirham_font as dirham  # noqa: E402

FONTS = sys.argv[1]
# characters → (regular font file, bold font file); variable fonts are set to weight 400 / 700.
DROID = ('DroidSans.ttf', 'DroidSans-Bold.ttf')
SOURCES = {
    **{c: DROID for c in '₹₽₺₩₦₱₫₪₴₸₼₾₭₮₲₵₡čłʻ'},
    '৳': ('NotoSansBengali-VF.ttf', 'NotoSansBengali-VF.ttf'),
    '֏': ('NotoSansArmenian-VF.ttf', 'NotoSansArmenian-VF.ttf'),
    '؋': ('NotoNaskhArabic-Regular.ttf', 'NotoNaskhArabic-Bold.ttf'),
    '៛': ('NotoSansKhmerUI-Regular.ttf', 'NotoSansKhmerUI-Bold.ttf'),
    '฿': ('NotoSansThai-Regular.ttf', 'NotoSansThai-Bold.ttf'),
}

_cache = {}


def font(name, weight):
    key = (name, weight)
    if key not in _cache:
        f = TTFont(os.path.join(FONTS, name))
        if 'fvar' in f:
            f = instantiateVariableFont(f, {'wght': weight})
        _cache[key] = f
    return _cache[key]


def outline(ch, name, weight):
    f = font(name, weight)
    gname = f.getBestCmap()[ord(ch)]
    gs = f.getGlyphSet()
    k = 1000 / f['head'].unitsPerEm
    pen = SVGPathPen(gs, ntos=lambda v: str(round(v, 1)))
    gs[gname].draw(TransformPen(pen, (k, 0, 0, -k, 0, 0)))  # y down, 1000 = 1 em, baseline at 0
    return round(gs[gname].width * k), pen.getCommands()


def dirham_path(t, bar):
    return dirham.svg(dirham.shape(t, bar))


rows = [(dirham.ADV, dirham_path(95, 62), dirham_path(135, 80), '\\u20C3')]
for ch, (reg, bold) in SOURCES.items():
    adv, p = outline(ch, reg, 400)
    _, pb = outline(ch, bold, 700)
    rows.append((adv, p, pb, ch))

out = os.path.join(ROOT, 'src/reports/currencyGlyphs.ts')
with open(out, 'w') as f:
    f.write('// Made by design/currency/make_currency_glyphs.py: currency signs missing from the PDF font, as SVG paths\n')
    f.write('// (1000 = 1 em, baseline at y 0, y down). adv = advance width in 1/1000 em.\n')
    f.write('export const GLYPHS: Record<string, { adv: number; path: string; bold: string }> = {\n')
    for adv, p, pb, ch in rows:
        f.write(f"  '{ch}': {{ adv: {adv}, path: '{p}', bold: '{pb}' }},\n")
    f.write('};\n')
print('wrote', len(rows), 'signs')
