import fs from 'node:fs';
import * as fontkit from 'fontkit';
import { latin } from './hindiLatin.mjs';

/* The built-in PDF letters have no Hindi. Names in Hindi are written with a font already on this
 * computer (Windows has Nirmala UI; Linux: install fonts-noto or fonts-lohit-deva, or point
 * AVATAR_HINDI_FONT to a .ttf file). With no such font the name is spelled in English letters. */
const HINDI = /[\u0900-\u097f]/;
const PLACES = () => [
  [process.env.AVATAR_HINDI_FONT, process.env.AVATAR_HINDI_FONT_BOLD],
  ...[`${process.env.WINDIR || 'C:/Windows'}/Fonts`].flatMap((d) => [[`${d}/Nirmala.ttf`, `${d}/NirmalaB.ttf`], [`${d}/mangal.ttf`, `${d}/mangalb.ttf`]]),
  ['/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf', '/usr/share/fonts/truetype/noto/NotoSansDevanagari-Bold.ttf'],
  ['/usr/share/fonts/noto/NotoSansDevanagari-Regular.ttf', '/usr/share/fonts/noto/NotoSansDevanagari-Bold.ttf'],
  ['/usr/share/fonts/truetype/lohit-devanagari/Lohit-Devanagari.ttf'],
];
const works = (file) => {
  try { const f = fontkit.openSync(file); return ['म', 'A', '5'].every((c) => f.characterSet.includes(c.codePointAt(0))); } catch { return false; }
};
let found;
export function hindiFont() {
  if (found === undefined) {
    const hit = PLACES().find(([plain]) => plain && fs.existsSync(plain) && works(plain));
    found = hit ? { plain: hit[0], bold: hit[1] && fs.existsSync(hit[1]) && works(hit[1]) ? hit[1] : hit[0] } : null;
  }
  return found;
}

/** Makes one PDF able to print Hindi. Call it once, right after new PDFDocument(). */
export function withHindi(doc, font = hindiFont()) {
  let name = 'Helvetica', inside = false; // pdfkit calls these on itself while it writes, so only the outer call changes the font
  const { font: setFont, text, heightOfString, widthOfString } = doc;
  doc.font = function (src, ...rest) { if (typeof src === 'string') name = src; return setFont.call(this, src, ...rest); };
  const inHindi = (run) => function (s, ...rest) {
    if (inside || typeof s !== 'string' || !HINDI.test(s)) return run.call(this, s, ...rest);
    if (!font) return run.call(this, latin(s), ...rest);
    setFont.call(this, /bold/i.test(name) ? font.bold : font.plain);
    inside = true;
    try { return run.call(this, s, ...rest); } finally { inside = false; setFont.call(this, name); }
  };
  doc.text = inHindi(text);
  doc.heightOfString = inHindi(heightOfString);
  doc.widthOfString = inHindi(widthOfString);
  return doc;
}
