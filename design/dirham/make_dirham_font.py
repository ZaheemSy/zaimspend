"""Builds the tiny fonts that hold only the UAE Dirham sign (U+20C3), which phone fonts do not have yet.
Run: python3 design/dirham/make_dirham_font.py  (needs fonttools). Writes android/app/src/main/assets/fonts/Dirham*.ttf."""
import os
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
UPM = 1000
ADV = 800  # advance width


def shape(t, bar):
    """Contours (lists of ('M'|'L'|'Q', pts)) in font units, y up. t = stroke width of the D, bar = bar height."""
    l, r, top, bot = 190, 650, 700, 0
    cx = l + 260  # where the bowl starts curving
    outer = [('M', [(l, bot)]), ('L', [(cx, bot)]), ('Q', [(r, bot), (r, 350)]), ('Q', [(r, top), (cx, top)]),
             ('L', [(l, top)])]
    il, ir, it, ib = l + t, r - t, top - t * 0.8, bot + t * 0.8
    icx = cx - t * 0.2
    inner = [('M', [(il, ib)]), ('L', [(il, it)]), ('L', [(icx, it)]), ('Q', [(ir, it), (ir, 350)]),
             ('Q', [(ir, ib), (icx, ib)])]  # opposite direction = hole

    def bar_at(yc):
        y0, y1 = yc - bar / 2, yc + bar / 2
        return [('M', [(60, y0)]), ('L', [(740, y0)]), ('L', [(740, y1)]), ('L', [(60, y1)])]

    return [outer, inner, bar_at(265), bar_at(435)]


def glyph(contours):
    pen = TTGlyphPen(None)
    for c in contours:
        for op, pts in c:
            pts = [(round(x), round(y)) for x, y in pts]
            if op == 'M':
                pen.moveTo(pts[0])
            elif op == 'L':
                pen.lineTo(pts[0])
            else:
                pen.qCurveTo(*pts)
        pen.closePath()
    return pen.glyph()


def svg(contours):
    """SVG path, y down, 1 unit = 1/1000 em, origin at the baseline."""
    out = []
    for c in contours:
        for op, pts in c:
            out.append(op + ' ' + ' '.join(f'{round(x)} {round(-y)}' for x, y in pts))
        out.append('Z')
    return ' '.join(out)


def build(name, style, t, bar):
    fb = FontBuilder(UPM, isTTF=True)
    fb.setupGlyphOrder(['.notdef', 'space', 'dirham'])
    fb.setupCharacterMap({0x20: 'space', 0x20C3: 'dirham'})
    empty = TTGlyphPen(None).glyph()
    fb.setupGlyf({'.notdef': empty, 'space': empty, 'dirham': glyph(shape(t, bar))})
    fb.setupHorizontalMetrics({'.notdef': (500, 0), 'space': (260, 0), 'dirham': (ADV, 60)})
    # Same line metrics as Roboto, so the sign does not change the line height.
    fb.setupHorizontalHeader(ascent=928, descent=-244)
    fb.setupNameTable({'familyName': 'Dirham', 'styleName': style})
    fb.setupOS2(sTypoAscender=928, sTypoDescender=-244, usWinAscent=928, usWinDescent=244,
                usWeightClass=700 if style == 'Bold' else 400)
    fb.setupPost()
    out = os.path.join(ROOT, 'android/app/src/main/assets/fonts', name)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    fb.save(out)
    return out


if __name__ == '__main__':
    build('Dirham.ttf', 'Regular', 95, 62)
    build('Dirham_bold.ttf', 'Bold', 135, 80)
    print('ok (the PDF shape is written by design/currency/make_currency_glyphs.py)')
