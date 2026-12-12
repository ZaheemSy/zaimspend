/**
 * Draws a ReportDoc as an A4 portrait PDF with pdf-lib (pure JS).
 * Tables wrap long text, repeat their header row on every page, and pages get "Page x of y".
 * Standard Helvetica only covers Latin text; other characters are replaced by "?".
 */
import { PDFDocument, PDFFont, PDFPage, rgb, StandardFonts } from 'pdf-lib';
import { DocCell, DocTable, ReportDoc, Tone, ddmmyyyy } from './doc';
import { bytesToBase64 } from './base64';
import { drawRichText, isGlyph, textWidth } from './pdfText';

const A4 = { w: 595.28, h: 841.89 };
const M = 36; // margin
const C = {
  brand: rgb(0.988, 0.298, 0.008),
  text: rgb(0.086, 0.125, 0.169),
  sub: rgb(0.42, 0.447, 0.502),
  line: rgb(0.9, 0.87, 0.84),
  headBg: rgb(0.996, 0.929, 0.89),
  stripe: rgb(0.995, 0.98, 0.965),
  in: rgb(0.122, 0.616, 0.333),
  out: rgb(0.843, 0.149, 0.239),
  warn: rgb(0.898, 0.541, 0),
  white: rgb(1, 1, 1),
};
const toneColor = (t?: Tone) =>
  t === 'in' ? C.in : t === 'out' ? C.out : t === 'muted' ? C.sub : t === 'warn' ? C.warn : C.text;

const FS = 8.6; // body font size
const SUB = 7.2; // second line size
const PAD = 4;

class Writer {
  doc!: PDFDocument;
  font!: PDFFont;
  bold!: PDFFont;
  page!: PDFPage;
  y = 0;
  private ok = new Map<string, boolean>();

  async init() {
    this.doc = await PDFDocument.create();
    this.font = await this.doc.embedFont(StandardFonts.Helvetica);
    this.bold = await this.doc.embedFont(StandardFonts.HelveticaBold);
    this.newPage();
  }

  newPage() {
    this.page = this.doc.addPage([A4.w, A4.h]);
    this.y = A4.h - M;
  }

  /** Keeps only characters the standard font can draw. */
  clean(s: string): string {
    let out = '';
    for (const ch of s.replace(/[\r\n\t]+/g, ' ')) {
      let good = this.ok.get(ch);
      if (good === undefined) {
        try {
          if (!isGlyph(ch)) this.font.encodeText(ch); // currency signs are drawn as shapes (pdfText.ts)
          good = true;
        } catch {
          good = false;
        }
        this.ok.set(ch, good);
      }
      out += good ? ch : '?';
    }
    return out;
  }

  width(s: string, size: number, bold = false) {
    return textWidth(bold ? this.bold : this.font, s, size);
  }

  /** Splits text into lines that fit `max` points. Line breaks in the text (multi-line notes) are kept. */
  wrap(text: string, size: number, max: number, bold = false): string[] {
    const parts = String(text ?? '').split(/\r?\n/);
    if (parts.length > 1) return parts.flatMap(p => this.wrapLine(p, size, max, bold));
    return this.wrapLine(text, size, max, bold);
  }

  private wrapLine(text: string, size: number, max: number, bold: boolean): string[] {
    const s = this.clean(text);
    if (!s) return [''];
    if (this.width(s, size, bold) <= max) return [s];
    const words = s.split(' ');
    const lines: string[] = [];
    let cur = '';
    for (const w of words) {
      const next = cur ? `${cur} ${w}` : w;
      if (this.width(next, size, bold) <= max) {
        cur = next;
        continue;
      }
      if (cur) lines.push(cur);
      // a single word longer than the line: cut it
      let word = w;
      while (this.width(word, size, bold) > max && word.length > 1) {
        let k = word.length - 1;
        while (k > 1 && this.width(word.slice(0, k), size, bold) > max) k--;
        lines.push(word.slice(0, k));
        word = word.slice(k);
      }
      cur = word;
    }
    if (cur) lines.push(cur);
    return lines;
  }

  text(s: string, x: number, y: number, size: number, opts: { bold?: boolean; color?: ReturnType<typeof rgb> } = {}) {
    drawRichText(this.page, this.clean(s), {
      x,
      y,
      size,
      font: opts.bold ? this.bold : this.font,
      color: opts.color ?? C.text,
    });
  }

  ensure(h: number): boolean {
    if (this.y - h < M + 18) {
      this.newPage();
      return true;
    }
    return false;
  }
}

function drawHeader(w: Writer, d: ReportDoc) {
  w.text('Spendox', M, w.y - 10, 9, { bold: true, color: C.brand });
  const gen = `Generated ${ddmmyyyy(d.generatedAt)}`;
  w.text(gen, A4.w - M - w.width(gen, 8), w.y - 10, 8, { color: C.sub });
  w.y -= 30;
  for (const line of w.wrap(d.title, 16, A4.w - 2 * M, true)) {
    w.text(line, M, w.y, 16, { bold: true });
    w.y -= 19;
  }
  for (const info of d.info) {
    for (const line of w.wrap(info, 9, A4.w - 2 * M)) {
      w.text(line, M, w.y, 9, { color: C.sub });
      w.y -= 12;
    }
  }
  w.y -= 6;
  w.page.drawLine({ start: { x: M, y: w.y }, end: { x: A4.w - M, y: w.y }, thickness: 1, color: C.brand });
  w.y -= 14;
}

function drawStats(w: Writer, d: ReportDoc) {
  if (!d.stats?.length) return;
  const n = d.stats.length;
  const gap = 8;
  const bw = (A4.w - 2 * M - gap * (n - 1)) / n;
  const bh = 40;
  w.ensure(bh + 10);
  d.stats.forEach((s, i) => {
    const x = M + i * (bw + gap);
    w.page.drawRectangle({ x, y: w.y - bh, width: bw, height: bh, color: C.stripe, borderColor: C.line, borderWidth: 0.8 });
    w.text(s.label, x + 8, w.y - 14, 7.5, { color: C.sub });
    const size = Math.min(12, (bw - 16) / Math.max(1, w.width(s.value, 1, true)));
    w.text(s.value, x + 8, w.y - 31, size, { bold: true, color: toneColor(s.tone) });
  });
  w.y -= bh + 16;
}

function cellLines(w: Writer, c: DocCell, width: number) {
  const main = w.wrap(c.text, FS, width - 2 * PAD, c.bold);
  const sub = c.sub ? w.wrap(c.sub, SUB, width - 2 * PAD) : [];
  return { main, sub, h: main.length * (FS + 2.4) + sub.length * (SUB + 2.2) + 2 * PAD };
}

function drawTable(w: Writer, t: DocTable) {
  const total = t.columns.reduce((a, c) => a + c.width, 0);
  const widths = t.columns.map(c => (c.width / total) * (A4.w - 2 * M));
  const xs: number[] = [];
  widths.reduce((x, cw, i) => ((xs[i] = x), x + cw), M);

  const headH = 18;
  const drawHead = () => {
    w.page.drawRectangle({ x: M, y: w.y - headH, width: A4.w - 2 * M, height: headH, color: C.headBg });
    t.columns.forEach((col, i) => {
      const lines = w.wrap(col.title, 7.8, widths[i] - 2 * PAD, true);
      const s = lines[0] ?? '';
      const tx = col.align === 'right' ? xs[i] + widths[i] - PAD - w.width(s, 7.8, true) : xs[i] + PAD;
      w.text(s, tx, w.y - 12, 7.8, { bold: true });
    });
    w.y -= headH;
  };

  const drawRow = (cells: DocCell[], stripe: boolean, isTotal = false) => {
    const laid = cells.map((c, i) => cellLines(w, isTotal ? { ...c, bold: true } : c, widths[i]));
    const h = Math.max(16, ...laid.map(l => l.h));
    if (w.ensure(h)) drawHead();
    if (stripe) w.page.drawRectangle({ x: M, y: w.y - h, width: A4.w - 2 * M, height: h, color: C.stripe });
    if (isTotal) {
      w.page.drawLine({ start: { x: M, y: w.y }, end: { x: A4.w - M, y: w.y }, thickness: 0.9, color: C.text });
    }
    laid.forEach((l, i) => {
      const c = cells[i];
      const right = t.columns[i]?.align === 'right';
      let ly = w.y - PAD - FS + 1;
      for (const line of l.main) {
        const tx = right ? xs[i] + widths[i] - PAD - w.width(line, FS, c.bold || isTotal) : xs[i] + PAD;
        w.text(line, tx, ly, FS, { bold: c.bold || isTotal, color: toneColor(c.tone) });
        ly -= FS + 2.4;
      }
      for (const line of l.sub) {
        const tx = right ? xs[i] + widths[i] - PAD - w.width(line, SUB) : xs[i] + PAD;
        w.text(line, tx, ly + 1, SUB, { color: C.sub });
        ly -= SUB + 2.2;
      }
    });
    w.y -= h;
    w.page.drawLine({ start: { x: M, y: w.y }, end: { x: A4.w - M, y: w.y }, thickness: 0.4, color: C.line });
  };

  // heading + header + at least one row stay together
  w.ensure((t.heading ? 22 : 0) + headH + 20);
  if (t.heading) {
    w.text(t.heading, M, w.y - 11, 11, { bold: true });
    w.y -= 18;
  }
  drawHead();
  t.rows.forEach((r, i) => drawRow(r, i % 2 === 1));
  if (t.total) drawRow(t.total, false, true);
  w.y -= 16;
}

export async function buildPdf(d: ReportDoc): Promise<Uint8Array> {
  const w = new Writer();
  await w.init();
  drawHeader(w, d);
  drawStats(w, d);
  if (!d.tables.length && d.emptyText) {
    w.text(d.emptyText, M, w.y - 10, 10, { color: C.sub });
  }
  for (const t of d.tables) drawTable(w, t);

  const pages = w.doc.getPages();
  pages.forEach((p, i) => {
    const label = `Page ${i + 1} of ${pages.length}`;
    p.drawText(label, { x: A4.w - M - w.width(label, 7.5), y: M - 14, size: 7.5, font: w.font, color: C.sub });
    p.drawText(w.clean(d.title), { x: M, y: M - 14, size: 7.5, font: w.font, color: C.sub });
  });
  w.doc.setTitle(d.title);
  w.doc.setCreator('Spendox');
  w.doc.setProducer('Spendox');
  return w.doc.save();
}

export async function pdfBase64(d: ReportDoc): Promise<string> {
  return bytesToBase64(await buildPdf(d));
}
