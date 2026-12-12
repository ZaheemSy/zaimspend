/**
 * Go Dutch "ticket" report drawn with pdf-lib: phone-sized pages ("1 / 3"…) shaped like a ticket (pink header stub,
 * tear lines with side notches, barcode on the last page). Sections running onto the next page repeat their title
 * "(continued)"; rows are never cut. The app previews the pages with the native `renderPdfPages`.
 * Standard Helvetica: only Latin text prints (other characters become "?").
 */
import { PDFDocument, PDFFont, PDFPage, rgb, RGB, StandardFonts } from 'pdf-lib';
import type { DutchGroupDetail } from '../db/dutch';
import { cleanCovers, formatPercent, resolvePercents, sharesFromCovers } from '../dutch/calc';
import { formatMoney } from '../utils/money';
import { drawRichText, isGlyph, textWidth } from './pdfText';
import { bytesToBase64 } from './base64';

const W = 380; // page width (points)
const SIDE = 16; // space around the ticket
const PAD = 22; // inside the ticket
const C = {
  page: rgb(0.992, 0.965, 0.941),
  card: rgb(1, 1, 1),
  pink: rgb(0.878, 0.271, 0.482),
  pinkDark: rgb(0.71, 0.18, 0.37),
  pinkSoft: rgb(0.988, 0.906, 0.933),
  text: rgb(0.086, 0.125, 0.169),
  sub: rgb(0.45, 0.47, 0.52),
  line: rgb(0.88, 0.85, 0.82),
  in: rgb(0.122, 0.616, 0.333),
  inSoft: rgb(0.89, 0.965, 0.92),
  out: rgb(0.843, 0.149, 0.239),
  white: rgb(1, 1, 1),
};
const MODE: Record<string, string> = { equal: 'Equal', percent: 'Percentage', shares: 'Shares' };

const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (iso: string) => {
  const d = new Date(iso);
  return `${d.getDate()} ${SHORT[d.getMonth()]} ${d.getFullYear()}`;
};

interface Ctx {
  page: PDFPage;
  font: PDFFont;
  bold: PDFFont;
  y: number; // current top, PDF points from the bottom
  clean: (s: string) => string;
}

const PAGE_H = 760; // one phone-screen-like page (points); the last page is only as tall as it needs
const HEAD = 118; // first page header stub
const STATS = 58;
const TEAR = 26;
const CONT_HEAD = 62; // header stub on the next pages
const FOOT = 92;
const MORE = 24; // "Continued on next page" line

type Section = 'settle' | 'paid' | 'people' | 'expenses';
interface Block {
  h: number;
  kind: 'title' | 'head' | 'row' | 'space' | 'foot';
  section?: Section;
  /** Draws with its top at y. */
  draw: (c: Ctx, y: number) => void;
}

/** Builds the ticket PDF (one or more phone-sized pages, "1 / 3"…); returns base64. */
export async function dutchTicketPdf(g: DutchGroupDetail, currency: string): Promise<string> {
  const doc = await PDFDocument.create();
  doc.setTitle(`${g.name} - Go Dutch`);
  doc.setProducer('Spendox');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ok = new Map<string, boolean>();
  const clean = (s: string) => {
    let out = '';
    for (const ch of String(s ?? '').replace(/[\r\n\t]+/g, ' ')) {
      let good = ok.get(ch);
      if (good === undefined) {
        try {
          if (!isGlyph(ch)) font.encodeText(ch); // currency signs are drawn as shapes (pdfText.ts)
          good = true;
        } catch {
          good = false;
        }
        ok.set(ch, good);
      }
      out += good ? ch : '?';
    }
    return out;
  };
  const money = (v: number) => clean(formatMoney(v, currency));
  const name = (id: string) => g.members.find(m => m.id === id)?.name ?? '?';

  const left = SIDE;
  const right = W - SIDE;
  const cw = right - left;
  const x0 = left + PAD;
  const x1 = right - PAD;

  // ---------- content as blocks ----------
  const blocks: Block[] = [];
  const TITLES: Record<Section, string> = { settle: 'WHO PAYS WHOM', paid: 'ALREADY PAID', people: 'EACH PERSON', expenses: 'EXPENSES' };
  const title = (sec: Section, more = false): Block => ({
    h: sec === 'paid' ? 18 : 30,
    kind: 'title',
    section: sec,
    draw: (c, y) => {
      if (sec === 'paid') text(c, more ? 'ALREADY PAID (continued)' : 'ALREADY PAID', x0, y - 10, 7.5, true, C.sub, 1.2);
      else sectionTitle(c, more ? `${TITLES[sec]} (continued)` : TITLES[sec], x0, y, 30);
    },
  });
  const col = [x0, x1 - 170, x1 - 95, x1];
  const peopleHead: Block = {
    h: 18,
    kind: 'head',
    section: 'people',
    draw: (c, y) => {
      text(c, 'Name', col[0], y - 8, 7.5, true, C.sub);
      rightText(c, 'Paid', col[1] + 40, y - 8, 7.5, true, C.sub);
      rightText(c, 'Share', col[2] + 30, y - 8, 7.5, true, C.sub);
      rightText(c, 'Balance', col[3], y - 8, 7.5, true, C.sub);
    },
  };
  const space = (h: number): Block => ({ h, kind: 'space', draw: () => {} });

  // Who pays whom
  blocks.push(title('settle'));
  if (!g.transfers.length) {
    blocks.push({
      h: 34,
      kind: 'row',
      section: 'settle',
      draw: (c, y) => {
        roundRect(c.page, x0, y - 4, x1 - x0, 26, 8, C.inSoft);
        text(c, g.expenses.length ? 'Everyone is even. Nothing to pay.' : 'Nothing to settle yet.', x0 + 12, y - 21, 10, true, C.in);
      },
    });
  }
  for (const t of g.transfers) {
    blocks.push({
      h: 34,
      kind: 'row',
      section: 'settle',
      draw: (c, y) => {
        roundRect(c.page, x0, y - 3, x1 - x0, 28, 8, C.pinkSoft);
        let x = x0 + 12;
        x = text(c, name(t.from), x, y - 21, 11, true, C.text) + 5;
        x = text(c, 'pays', x, y - 21, 9, false, C.sub) + 5;
        arrow(c.page, x, y - 18, C.pink);
        text(c, name(t.to), x + 16, y - 21, 11, true, C.text);
        rightText(c, money(t.amount), x1 - 12, y - 21, 11, true, C.out);
      },
    });
  }
  if (g.payments.length) {
    blocks.push(title('paid'));
    for (const p of g.payments) {
      blocks.push({
        h: 20,
        kind: 'row',
        section: 'paid',
        draw: (c, y) => {
          check(c.page, x0 + 4, y - 12, C.in);
          text(c, `${name(p.from)} paid ${name(p.to)}  ·  ${day(p.at)}`, x0 + 18, y - 14, 9, false, C.sub);
          rightText(c, money(p.amount), x1, y - 14, 9, true, C.in);
        },
      });
    }
  }
  blocks.push(space(12));

  // Each person
  blocks.push(title('people'), peopleHead);
  const splitNote = splitNotes(g);
  for (const m of g.members) {
    const t = g.totals.find(x => x.memberId === m.id) ?? { paid: 0, share: 0, balance: 0 };
    blocks.push({
      h: 22,
      kind: 'row',
      section: 'people',
      draw: (c, y) => {
        const nm = splitNote[m.id] ? `${m.name} (${splitNote[m.id]})` : m.name;
        fitText(c, nm, col[0], y - 12, 9.5, col[1] - col[0] - 8, true, C.text);
        rightText(c, money(t.paid), col[1] + 40, y - 12, 9, false, C.text);
        rightText(c, money(t.share), col[2] + 30, y - 12, 9, false, C.text);
        const bal = t.balance;
        rightText(c, `${bal > 0 ? '+' : bal < 0 ? '-' : ''}${money(Math.abs(bal))}`, col[3], y - 12, 9.5, true, bal > 0 ? C.in : bal < 0 ? C.out : C.sub);
        c.page.drawLine({ start: { x: x0, y: y - 18 }, end: { x: x1, y: y - 18 }, thickness: 0.5, color: C.line });
      },
    });
  }
  blocks.push(space(12));

  // Expenses (oldest first)
  blocks.push(title('expenses'));
  if (!g.expenses.length) {
    blocks.push({ h: 34, kind: 'row', section: 'expenses', draw: (c, y) => text(c, 'No expenses yet.', x0, y - 14, 10, false, C.sub) });
  }
  for (const e of [...g.expenses].sort((a, b) => a.at.localeCompare(b.at))) {
    blocks.push({
      h: 34,
      kind: 'row',
      section: 'expenses',
      draw: (c, y) => {
        c.page.drawCircle({ x: x0 + 5, y: y - 13, size: 3, color: C.pink });
        fitText(c, e.title, x0 + 16, y - 14, 10.5, x1 - x0 - 130, true, C.text);
        text(c, `Paid by ${name(e.paidBy)}  ·  ${day(e.at)}${e.useGroup ? '' : '  ·  own split'}`, x0 + 16, y - 27, 8, false, C.sub);
        rightText(c, money(e.amount), x1, y - 14, 10.5, true, C.text);
      },
    });
  }

  // Tear line + barcode
  blocks.push({
    h: 8 + TEAR + FOOT,
    kind: 'foot',
    draw: (c, y) => {
      const ty = y - 8 - TEAR / 2;
      tear(c.page, left, right, ty, C.page);
      const by = y - 8 - TEAR;
      barcode(c.page, x0, by - 44, x1 - x0, 34, g.id, C.text);
      text(c, g.id.replace(/-/g, '').slice(0, 12).toUpperCase(), x0, by - 58, 7, false, C.sub, 1.5);
      rightText(c, `Made with Spendox  ·  ${day(new Date().toISOString())}`, x1, by - 58, 7.5, true, C.pink);
    },
  });

  // Compact ending (no barcode), used when the full one would need a page of its own.
  const compactFoot: Block = {
    h: 8 + TEAR + 26,
    kind: 'foot',
    draw: (c, y) => {
      tear(c.page, left, right, y - 8 - TEAR / 2, C.page);
      const by = y - 8 - TEAR;
      text(c, g.id.replace(/-/g, '').slice(0, 12).toUpperCase(), x0, by - 14, 7, false, C.sub, 1.5);
      rightText(c, `Made with Spendox  ·  ${day(new Date().toISOString())}`, x1, by - 14, 7.5, true, C.pink);
    },
  };

  // ---------- pages ----------
  const firstTop = HEAD + STATS + TEAR;
  const room = (first: boolean) => PAGE_H - SIDE * 2 - (first ? firstTop : CONT_HEAD + 12) - MORE;
  const pages: { blocks: Block[]; used: number }[] = [{ blocks: [], used: 0 }];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    let cur = pages[pages.length - 1];
    if (b.kind === 'space' && !cur.used) continue;
    // a title / table header stays with the row after it
    let need = b.h;
    if (b.kind === 'title' || b.kind === 'head') {
      let j = i + 1;
      while (blocks[j] && (blocks[j].kind === 'title' || blocks[j].kind === 'head')) need += blocks[j++].h;
      need += blocks[j]?.h ?? 0;
    }
    // The ending goes on the last page, where the "continued" line is not needed.
    if (b.kind === 'foot') {
      const space = room(pages.length === 1) + MORE - cur.used;
      if (b.h <= space || !cur.used) {
        cur.blocks.push(b);
        cur.used += b.h;
      } else if (compactFoot.h <= space) {
        cur.blocks.push(compactFoot);
        cur.used += compactFoot.h;
      } else {
        pages.push({ blocks: [b], used: b.h });
      }
      continue;
    }
    if (cur.used && cur.used + need > room(pages.length === 1)) {
      cur = { blocks: [], used: 0 };
      pages.push(cur);
      // the section goes on: repeat its title (and table header)
      if ((b.kind === 'row' || b.kind === 'head') && b.section) {
        const t = title(b.section, true);
        cur.blocks.push(t);
        cur.used += t.h;
        if (b.section === 'people' && b.kind === 'row') {
          cur.blocks.push(peopleHead);
          cur.used += peopleHead.h;
        }
      }
      if (b.kind === 'space') continue;
    }
    cur.blocks.push(b);
    cur.used += b.h;
  }

  // ---------- draw ----------
  const N = pages.length;
  pages.forEach((pg, pi) => {
    const first = pi === 0;
    const last = pi === N - 1;
    const headH = first ? firstTop : CONT_HEAD + 12;
    const cardH = last ? headH + pg.used + 10 : PAGE_H - SIDE * 2;
    const H = cardH + SIDE * 2;
    const page = doc.addPage([W, H]);
    const c: Ctx = { page, font, bold, y: H - SIDE, clean };
    const top = H - SIDE;
    page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: C.page });
    roundRect(page, left + 1.5, top - 2.5, cw, cardH, 16, rgb(0.93, 0.89, 0.86));
    roundRect(page, left, top, cw, cardH, 16, C.card);
    const pill = N > 1 ? `${pi + 1} / ${N}` : '';

    if (first) {
      roundRect(page, left, top, cw, HEAD, 16, C.pink);
      page.drawRectangle({ x: left, y: top - HEAD, width: cw, height: 20, color: C.pink });
      page.drawCircle({ x: right - 44, y: top - 42, size: 32, color: C.pinkDark, opacity: 0.25 });
      page.drawCircle({ x: right - 70, y: top - HEAD + 6, size: 26, color: C.white, opacity: 0.12 });
      text(c, 'SPENDOX  ·  GO DUTCH', x0, top - 28, 8.5, true, C.white, 2.2);
      if (pill) pagePill(c, pill, x1, top - 18);
      fitText(c, g.name, x0, top - 58, 24, x1 - x0, true, C.white);
      const dates = g.expenses.map(e => e.at).sort();
      const range = dates.length
        ? day(dates[0]) === day(dates[dates.length - 1])
          ? day(dates[0])
          : `${day(dates[0])} - ${day(dates[dates.length - 1])}`
        : 'No expenses yet';
      text(c, `${range}  ·  ${g.members.length} people`, x0, top - 80, 9.5, false, C.white);
      const status = g.settled ? 'ALL SETTLED' : g.transfers.length ? `${g.transfers.length} TO SETTLE` : 'NOTHING TO SETTLE';
      const sw = bold.widthOfTextAtSize(status, 8) + 18;
      roundRect(page, x0, top - 90, sw, 18, 9, C.white);
      text(c, status, x0 + 9, top - 102, 8, true, g.settled ? C.in : C.pink, 0.6);
      const y = top - HEAD;
      const third = (x1 - x0) / 3;
      const stat = (label: string, value: string, x: number, w: number) => {
        text(c, label, x, y - 20, 7.5, true, C.sub, 1.2);
        fitText(c, value, x, y - 40, 14, w - 8, true, C.text);
      };
      stat('TOTAL', money(g.total), x0, third * 1.3);
      stat('EXPENSES', String(g.expenses.length), x0 + third * 1.3, third * 0.8);
      stat('SPLIT', MODE[g.splitMode] ?? 'Equal', x0 + third * 2.1, third * 0.9);
      tear(page, left, right, top - HEAD - STATS - TEAR / 2, C.page);
    } else {
      roundRect(page, left, top, cw, CONT_HEAD, 16, C.pink);
      page.drawRectangle({ x: left, y: top - CONT_HEAD, width: cw, height: 16, color: C.pink });
      page.drawCircle({ x: right - 40, y: top - 30, size: 22, color: C.pinkDark, opacity: 0.22 });
      text(c, 'SPENDOX  ·  GO DUTCH', x0, top - 22, 7.5, true, C.white, 2);
      fitText(c, g.name, x0, top - 46, 16, x1 - x0 - 70, true, C.white);
      pagePill(c, pill, x1, top - 18);
    }

    let y = top - headH;
    for (const b of pg.blocks) {
      b.draw(c, y);
      y -= b.h;
    }
    if (!last) {
      page.drawLine({ start: { x: x0, y: SIDE + MORE + 2 }, end: { x: x1, y: SIDE + MORE + 2 }, thickness: 0.6, color: C.line, dashArray: [3, 3] });
      rightText(c, `Continued on page ${pi + 2} of ${N}  >`, x1, SIDE + 12, 8, true, C.pink);
      text(c, clean(g.name), x0, SIDE + 12, 8, false, C.sub);
    }
  });

  return bytesToBase64(await doc.save());
}

/** White "2 / 3" pill, right edge at xRight, top at yTop. */
function pagePill(c: Ctx, label: string, xRight: number, yTop: number) {
  const w = c.bold.widthOfTextAtSize(label, 8.5) + 18;
  roundRect(c.page, xRight - w, yTop, w, 18, 9, C.white);
  c.page.drawText(label, { x: xRight - w + 9, y: yTop - 12.5, size: 8.5, font: c.bold, color: C.pink });
}

/** "2 shares" / "paid by Me" / "50%" next to names, for the group split. */
function splitNotes(g: DutchGroupDetail): Record<string, string> {
  const out: Record<string, string> = {};
  const ids = g.members.map(m => m.id);
  if (g.splitMode === 'shares') {
    const cov = cleanCovers(ids, Object.fromEntries(g.members.map(m => [m.id, m.coveredBy])));
    const sh = sharesFromCovers(ids, cov);
    for (const m of g.members) {
      if (cov[m.id]) out[m.id] = `paid by ${g.members.find(x => x.id === cov[m.id])?.name ?? '?'}`;
      else if ((sh.get(m.id) ?? 1) > 1) out[m.id] = `${sh.get(m.id)} shares`;
    }
  } else if (g.splitMode === 'percent' && g.members.some(m => m.pct != null)) {
    const p = resolvePercents(g.members.map(m => ({ memberId: m.id, fixed: m.pct, seq: m.pctSeq })));
    for (const m of g.members) out[m.id] = `${formatPercent(p.get(m.id) ?? 0)}%`;
  }
  return out;
}

// ---------- drawing helpers (y = baseline / top in PDF points from the bottom) ----------

function text(c: Ctx, s: string, x: number, y: number, size: number, isBold: boolean, color: RGB, spacing = 0): number {
  const f = isBold ? c.bold : c.font;
  const t = c.clean(s);
  if (!spacing) {
    drawRichText(c.page, t, { x, y, size, font: f, color });
    return x + textWidth(f, t, size);
  }
  let cx = x;
  for (const ch of t) {
    drawRichText(c.page, ch, { x: cx, y, size, font: f, color });
    cx += textWidth(f, ch, size) + spacing;
  }
  return cx;
}

function rightText(c: Ctx, s: string, xRight: number, y: number, size: number, isBold: boolean, color: RGB) {
  const f = isBold ? c.bold : c.font;
  const t = c.clean(s);
  drawRichText(c.page, t, { x: xRight - textWidth(f, t, size), y, size, font: f, color });
}

/** Shrinks the font (down to 60%), then cuts with "...", so the text fits `max`. */
function fitText(c: Ctx, s: string, x: number, y: number, size: number, max: number, isBold: boolean, color: RGB) {
  const f = isBold ? c.bold : c.font;
  let t = c.clean(s);
  let sz = size;
  while (sz > size * 0.6 && textWidth(f, t, sz) > max) sz -= 0.5;
  if (textWidth(f, t, sz) > max) {
    while (t.length > 1 && textWidth(f, t + '...', sz) > max) t = t.slice(0, -1);
    t += '...';
  }
  drawRichText(c.page, t, { x, y, size: sz, font: f, color });
}

function sectionTitle(c: Ctx, title: string, x: number, y: number, h: number): number {
  c.page.drawRectangle({ x, y: y - 20, width: 3, height: 12, color: C.pink });
  text(c, title, x + 9, y - 18, 8.5, true, C.text, 1.4);
  return y - h;
}

/** Rounded rectangle with its top-left corner at (x, yTop). */
function roundRect(page: PDFPage, x: number, yTop: number, w: number, h: number, r: number, color: RGB) {
  const rr = Math.min(r, w / 2, h / 2);
  const path =
    `M ${rr} 0 H ${w - rr} Q ${w} 0 ${w} ${rr} V ${h - rr} Q ${w} ${h} ${w - rr} ${h} ` +
    `H ${rr} Q 0 ${h} 0 ${h - rr} V ${rr} Q 0 0 ${rr} 0 Z`;
  page.drawSvgPath(path, { x, y: yTop, color });
}

/** Dashed tear line with half-circle notches cut into both sides of the ticket. */
function tear(page: PDFPage, left: number, right: number, y: number, bg: RGB) {
  page.drawCircle({ x: left, y, size: 11, color: bg });
  page.drawCircle({ x: right, y, size: 11, color: bg });
  page.drawLine({ start: { x: left + 18, y }, end: { x: right - 18, y }, thickness: 1.2, color: C.line, dashArray: [5, 4] });
}

function arrow(page: PDFPage, x: number, y: number, color: RGB) {
  page.drawLine({ start: { x, y }, end: { x: x + 10, y }, thickness: 1.6, color });
  page.drawLine({ start: { x: x + 6, y: y + 3.5 }, end: { x: x + 10.4, y }, thickness: 1.6, color });
  page.drawLine({ start: { x: x + 6, y: y - 3.5 }, end: { x: x + 10.4, y }, thickness: 1.6, color });
}

function check(page: PDFPage, x: number, y: number, color: RGB) {
  page.drawLine({ start: { x, y: y + 3 }, end: { x: x + 3, y }, thickness: 1.6, color });
  page.drawLine({ start: { x: x + 3, y }, end: { x: x + 9, y: y + 7 }, thickness: 1.6, color });
}

/** Barcode-looking stripes, the same for the same group. */
function barcode(page: PDFPage, x: number, y: number, w: number, h: number, seed: string, color: RGB) {
  let s = 0;
  for (const ch of seed) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  const rnd = () => {
    s = (s * 1103515245 + 12345) >>> 0;
    return (s >>> 16) / 65536;
  };
  let cx = x;
  while (cx < x + w - 3) {
    const bw = 1 + Math.floor(rnd() * 3);
    page.drawRectangle({ x: cx, y, width: bw, height: h, color });
    cx += bw + 1 + Math.floor(rnd() * 3);
  }
}
