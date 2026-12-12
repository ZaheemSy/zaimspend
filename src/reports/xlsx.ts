/**
 * Minimal .xlsx writer (Office Open XML): several sheets, a bold header row with filter buttons,
 * frozen header, real dates shown as dd/mm/yyyy and money as #,##0.00.
 * Output is base64, ready to be written by the native module.
 */
import { strToU8, zipSync } from 'fflate';
import { bytesToBase64 } from './base64';
import { plainCurrency } from '../utils/money';

/** 'wrap' = text that keeps its line breaks (multi-line notes), top aligned. */
export type XStyle = 'text' | 'head' | 'date' | 'money' | 'int' | 'bold' | 'boldMoney' | 'wrap';
export type XValue = string | number | Date | null | undefined;
export interface XCell {
  v: XValue;
  s?: XStyle;
}
export interface XSheet {
  name: string;
  /** First row is the header (styled, frozen, with filter buttons) unless noHeader. */
  rows: (XCell | XValue)[][];
  /** Column widths in characters. */
  widths?: number[];
  noHeader?: boolean;
}

// Style ids in styles.xml below.
const STYLE_ID: Record<XStyle, number> = { text: 0, head: 1, date: 2, money: 3, int: 4, bold: 5, boldMoney: 6, wrap: 7 };

// Excel has no Dirham sign in its fonts: write "AED" instead.
const esc = (s: string) =>
  plainCurrency(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // characters XML 1.0 does not allow
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

function colName(i: number): string {
  let s = '';
  let n = i + 1;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Excel serial date of the local calendar day (time of day dropped). */
export function excelDate(d: Date): number {
  const utc = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return utc / 86400000 + 25569;
}

function cellXml(ref: string, c: XCell): string {
  const { v } = c;
  if (v == null || v === '') return '';
  let s = c.s ?? 'text';
  if (v instanceof Date) {
    if (s === 'text') s = 'date';
    return `<c r="${ref}" s="${STYLE_ID[s]}"><v>${excelDate(v)}</v></c>`;
  }
  if (typeof v === 'number') {
    return `<c r="${ref}" s="${STYLE_ID[s]}"><v>${v}</v></c>`;
  }
  return `<c r="${ref}" s="${STYLE_ID[s]}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
}

function sheetXml(sh: XSheet): string {
  const rows = sh.rows.map((r, ri) => {
    const cells = r
      .map((raw, ci) => {
        const c: XCell = raw !== null && typeof raw === 'object' && !(raw instanceof Date) ? raw : { v: raw as XValue };
        if (ri === 0 && !sh.noHeader && !c.s) c.s = 'head';
        return cellXml(`${colName(ci)}${ri + 1}`, c);
      })
      .join('');
    return `<row r="${ri + 1}">${cells}</row>`;
  });
  const ncols = Math.max(1, ...sh.rows.map(r => r.length));
  const cols = sh.widths?.length
    ? `<cols>${sh.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
    : '';
  const header = !sh.noHeader && sh.rows.length > 0;
  const views = header
    ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>';
  const filter = header && sh.rows.length > 1 ? `<autoFilter ref="A1:${colName(ncols - 1)}${sh.rows.length}"/>` : '';
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    views +
    cols +
    `<sheetData>${rows.join('')}</sheetData>` +
    filter +
    '</worksheet>'
  );
}

const STYLES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="#,##0.00"/></numFmts>' +
  '<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FFFC4C02"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="8">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' + // text
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' + // head
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' + // date
  '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' + // money
  '<xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' + // int
  '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>' + // bold
  '<xf numFmtId="165" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/>' + // boldMoney
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>' + // wrap
  '</cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '</styleSheet>';

/** Sheet names: max 31 chars, no []:*?/\ and unique. */
function sheetNames(sheets: XSheet[]): string[] {
  const used = new Set<string>();
  return sheets.map((s, i) => {
    let n = s.name.replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 31) || `Sheet${i + 1}`;
    let k = 2;
    while (used.has(n.toLowerCase())) n = `${n.slice(0, 28)} ${k++}`;
    used.add(n.toLowerCase());
    return n;
  });
}

export function buildXlsx(sheets: XSheet[]): Uint8Array {
  const names = sheetNames(sheets);
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        sheets
          .map(
            (_, i) =>
              `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
          )
          .join('') +
        '</Types>',
    ),
    '_rels/.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>',
    ),
    'xl/workbook.xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        `<sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>` +
        (sheets.some(s => !s.noHeader && s.rows.length > 1)
          ? `<definedNames>${sheets
              .map((s, i) =>
                !s.noHeader && s.rows.length > 1
                  ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${esc(names[i]).replace(/'/g, "''")}'!$A$1:$${colName(
                      Math.max(1, ...s.rows.map(r => r.length)) - 1,
                    )}$${s.rows.length}</definedName>`
                  : '',
              )
              .join('')}</definedNames>`
          : '') +
        '</workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        sheets
          .map(
            (_, i) =>
              `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
          )
          .join('') +
        `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
        '</Relationships>',
    ),
    'xl/styles.xml': strToU8(STYLES),
  };
  sheets.forEach((s, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(s));
  });
  return zipSync(files, { level: 6 });
}

export const xlsxBase64 = (sheets: XSheet[]) => bytesToBase64(buildXlsx(sheets));

/** Money in minor units → a number cell shown as #,##0.00 (blank when zero unless keepZero). */
export const xMoney = (minor: number, keepZero = false): XCell => ({ v: minor || keepZero ? minor / 100 : null, s: 'money' });
