import type { PDFFont, PDFPage, RGB } from 'pdf-lib';
import { GLYPHS } from './currencyGlyphs';

/**
 * Text for the PDFs with currency signs the standard Helvetica font does not have (₹, ₽, the Dirham sign…): those are
 * drawn as shapes (`currencyGlyphs.ts`) between the text pieces. Use these in place of `widthOfTextAtSize` / `drawText`.
 */

/** True if the sign is drawn as a shape (so `clean` must keep it). */
export function isGlyph(ch: string): boolean {
  return ch in GLYPHS;
}

/** Splits text into plain runs and single shape signs. */
function runs(s: string): { text: string; glyph: boolean }[] {
  const out: { text: string; glyph: boolean }[] = [];
  let cur = '';
  for (const ch of s) {
    if (ch in GLYPHS) {
      if (cur) out.push({ text: cur, glyph: false });
      cur = '';
      out.push({ text: ch, glyph: true });
    } else cur += ch;
  }
  if (cur) out.push({ text: cur, glyph: false });
  return out;
}

const hasGlyph = (s: string) => [...s].some(ch => ch in GLYPHS);

/** Width in points, counting each shape sign by its own width. */
export function textWidth(font: PDFFont, s: string, size: number): number {
  if (!hasGlyph(s)) return font.widthOfTextAtSize(s, size);
  return runs(s).reduce((w, r) => w + (r.glyph ? (GLYPHS[r.text].adv / 1000) * size : font.widthOfTextAtSize(r.text, size)), 0);
}

/** Draws text with its baseline at y; signs from GLYPHS as shapes (bold when the font is bold). Returns the end x. */
export function drawRichText(
  page: PDFPage,
  s: string,
  o: { x: number; y: number; size: number; font: PDFFont; color: RGB },
): number {
  if (!hasGlyph(s)) {
    page.drawText(s, o);
    return o.x + o.font.widthOfTextAtSize(s, o.size);
  }
  const heavy = /bold/i.test(o.font.name);
  let x = o.x;
  for (const r of runs(s)) {
    if (r.glyph) {
      const g = GLYPHS[r.text];
      page.drawSvgPath(heavy ? g.bold : g.path, { x, y: o.y, scale: o.size / 1000, color: o.color, borderWidth: 0 });
      x += (g.adv / 1000) * o.size;
    } else {
      page.drawText(r.text, { ...o, x });
      x += o.font.widthOfTextAtSize(r.text, o.size);
    }
  }
  return x;
}
