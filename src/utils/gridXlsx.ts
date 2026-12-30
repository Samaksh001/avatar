import { BOLD, xlsxParts } from './xlsxExport';

export interface GridColumn { key: string; header: string; width?: number; kind?: 'date' | 'money' | 'link' }
export interface GridSheet { name: string; columns: GridColumn[]; rows: any[] }

const XF = (num: number, font: number, border: number) => `<xf numFmtId="${num}" fontId="${font}" fillId="0" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>`;
const GRID_STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd\\-mm\\-yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6">${XF(0, 0, 0)}${XF(0, 0, 1)}${XF(0, 1, 1)}${XF(164, 0, 1)}${XF(2, 0, 1)}${XF(2, 1, 1)}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
const PLAIN = 1, HEAD = 2, DATE = 3, MONEY = 4, MONEY_BOLD = 5;

const excelDay = (ymd: string) => Math.round((Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8)) - Date.UTC(1899, 11, 30)) / 864e5);

function gridSheetXml(s: GridSheet): string {
  const { colLetter, escapeXml } = xlsxParts;
  const cell = (ci: number, ri: number, v: any, style: number) => {
    const at = `<c r="${colLetter(ci + 1)}${ri}" s="${style}"`;
    if (v === null || v === undefined || v === '') return `${at}/>`;
    return typeof v === 'number' && Number.isFinite(v) ? `${at}><v>${v}</v></c>` : `${at} t="inlineStr"><is><t xml:space="preserve">${escapeXml(String(v))}</t></is></c>`;
  };
  const head = `<row r="1">${s.columns.map((c, ci) => cell(ci, 1, c.header, HEAD)).join('')}</row>`;
  const body = s.rows.map((r, i) => `<row r="${i + 2}">${s.columns.map((c, ci) => {
    const bold = !!r[BOLD]; const v = r[c.key];
    if (c.kind === 'link' && v) return `<c r="${xlsxParts.colLetter(ci + 1)}${i + 2}" s="${PLAIN}" t="str"><f>HYPERLINK("${xlsxParts.escapeXml(String(v))}","Map")</f><v>Map</v></c>`;
    if (c.kind === 'date' && /^\d{8}$/.test(String(v || ''))) return cell(ci, i + 2, excelDay(String(v)), DATE);
    return cell(ci, i + 2, v, c.kind === 'money' ? (bold ? MONEY_BOLD : MONEY) : bold ? HEAD : PLAIN);
  }).join('')}</row>`).join('');
  const cols = s.columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width || 14.86}" customWidth="1"/>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:${colLetter(s.columns.length)}${s.rows.length + 1}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${head}${body}</sheetData></worksheet>`;
}

export function gridXlsxBytes(sheets: GridSheet[]): Uint8Array {
  return xlsxParts.workbook(sheets.map((s) => ({ name: s.name, xml: gridSheetXml(s) })), GRID_STYLES);
}
export function exportGridXlsx(filename: string, sheets: GridSheet[]) {
  const url = URL.createObjectURL(new Blob([gridXlsxBytes(sheets) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url; a.download = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}
