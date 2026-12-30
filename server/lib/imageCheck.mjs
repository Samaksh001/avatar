
const AI_MARKS = [
  [/trainedAlgorithmicMedia/i, 'labelled as made by AI'],
  [/compositeWithTrainedAlgorithmicMedia|compositeSynthetic/i, 'labelled as partly made by AI'],
  [/midjourney/i, 'Midjourney (AI)'],
  [/DALL[·.\-\s]?E|openai/i, 'OpenAI / DALL·E (AI)'],
  [/stable[\s-]?diffusion|ComfyUI|automatic1111|sdxl/i, 'Stable Diffusion (AI)'],
  [/adobe firefly|firefly/i, 'Adobe Firefly (AI)'],
  [/google imagen|imagen|gemini|SynthID/i, 'Google Gemini / Imagen (AI)'],
  [/meta ai|imagine with meta/i, 'Meta AI'],
  [/grok|aurora by xai/i, 'Grok (AI)'],
  [/ideogram|leonardo\.ai|playground ai|black forest labs/i, 'an AI image tool'],
];
const EDIT_MARKS = [
  [/adobe photoshop|photoshop/i, 'Photoshop'], [/lightroom/i, 'Lightroom'], [/\bgimp\b/i, 'GIMP'],
  [/snapseed/i, 'Snapseed'], [/picsart/i, 'PicsArt'], [/\bcanva\b/i, 'Canva'], [/photoroom/i, 'PhotoRoom'],
  [/meitu/i, 'Meitu'], [/remini/i, 'Remini'], [/pixlr/i, 'Pixlr'], [/photo ?editor/i, 'a photo editor'],
  [/paint\.net/i, 'Paint.NET'], [/affinity photo/i, 'Affinity Photo'], [/inshot/i, 'InShot'], [/polarr/i, 'Polarr'],
];
const AI_SQUARE = new Set([512, 768, 1024, 1536, 2048]);

export function sniffType(bytes) {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (bytes.length > 12 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (bytes.length > 12 && bytes.toString('latin1', 4, 8) === 'ftyp') {
    const brand = bytes.toString('latin1', 8, 12);
    if (/hei|mif1|msf1|avif/.test(brand)) return 'image/heic';
    return 'video/mp4';
  }
  if (bytes.length > 4 && bytes.readUInt32BE(0) === 0x1a45dfa3) return 'video/webm';
  return '';
}

const TAGS = { 0x010f: 'make', 0x0110: 'model', 0x0131: 'software', 0x0132: 'modified', 0x9003: 'taken', 0x8769: 'exifIfd' };
function readExif(tiff) {
  const out = {};
  if (tiff.length < 8) return out;
  const le = tiff.toString('latin1', 0, 2) === 'II';
  const u16 = (o) => (le ? tiff.readUInt16LE(o) : tiff.readUInt16BE(o));
  const u32 = (o) => (le ? tiff.readUInt32LE(o) : tiff.readUInt32BE(o));
  const walk = (offset, depth) => {
    if (depth > 2 || offset + 2 > tiff.length) return;
    const n = u16(offset);
    for (let i = 0; i < n; i++) {
      const e = offset + 2 + i * 12;
      if (e + 12 > tiff.length) return;
      const name = TAGS[u16(e)];
      if (!name) continue;
      const type = u16(e + 2), count = u32(e + 4);
      if (name === 'exifIfd') { walk(u32(e + 8), depth + 1); continue; }
      if (type !== 2) continue; 
      const at = count > 4 ? u32(e + 8) : e + 8;
      if (at + count > tiff.length) continue;
      out[name] = tiff.toString('latin1', at, at + count).replace(/\0+$/, '').trim();
    }
  };
  try { walk(u32(4), 0); } catch {  }
  return out;
}

function readJpeg(bytes) {
  const info = { exif: {}, text: '' };
  let o = 2;
  while (o + 4 <= bytes.length && bytes[o] === 0xff) {
    const marker = bytes[o + 1];
    if (marker === 0xd9 || marker === 0xda) break; 
    const len = bytes.readUInt16BE(o + 2);
    const body = bytes.subarray(o + 4, o + 2 + len);
    if (marker === 0xe1 && body.toString('latin1', 0, 6) === 'Exif\0\0') info.exif = readExif(body.subarray(6));
    else if (marker >= 0xe0 && marker <= 0xef) info.text += body.toString('latin1') + '\n'; 
    else if (marker === 0xfe) info.text += body.toString('latin1') + '\n'; 
    if ([0xc0, 0xc1, 0xc2].includes(marker) && body.length >= 5) { info.height = body.readUInt16BE(1); info.width = body.readUInt16BE(3); }
    o += 2 + len;
  }
  return info;
}

function readWebp(bytes) {
  const info = { exif: {}, text: '' };
  let o = 12;
  while (o + 8 <= bytes.length) {
    const type = bytes.toString('latin1', o, o + 4), len = bytes.readUInt32LE(o + 4);
    const body = bytes.subarray(o + 8, o + 8 + len);
    if (type === 'EXIF') info.exif = readExif(body.toString('latin1', 0, 6) === 'Exif\0\0' ? body.subarray(6) : body);
    if (type === 'XMP ') info.text += body.toString('latin1') + '\n';
    if (type === 'VP8X' && body.length >= 10) { info.width = 1 + body.readUIntLE(4, 3); info.height = 1 + body.readUIntLE(7, 3); }
    o += 8 + len + (len % 2);
  }
  return info;
}

function readPng(bytes) {
  const info = { exif: {}, text: '' };
  let o = 8;
  while (o + 8 <= bytes.length) {
    const len = bytes.readUInt32BE(o), type = bytes.toString('latin1', o + 4, o + 8);
    const body = bytes.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR' && body.length >= 8) { info.width = body.readUInt32BE(0); info.height = body.readUInt32BE(4); }
    if (['tEXt', 'iTXt', 'zTXt'].includes(type)) info.text += body.toString('latin1') + '\n';
    if (type === 'eXIf') info.exif = readExif(body);
    if (type === 'caBX') info.text += 'c2pa\n';
    if (type === 'IEND') break;
    o += 12 + len;
  }
  if (/(^|\0)(parameters|prompt|workflow)\0/.test(info.text)) info.text += '\nstable diffusion\n';
  return info;
}

const exifTime = (s) => { const m = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(String(s || '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null; };

export function checkImage(bytes, { now = Date.now(), sameAs = null } = {}) {
  const type = sniffType(bytes);
  const flags = [];
  const add = (level, text) => flags.push({ level, text });
  let info = { exif: {}, text: '' };
  if (type === 'image/jpeg') info = readJpeg(bytes);
  else if (type === 'image/png') info = readPng(bytes);
  else if (type === 'image/webp') info = readWebp(bytes);
  if (type === 'image/heic') add('note', 'iPhone (HEIC) picture: its details are not read here.');
  const words = `${info.text}\n${info.exif.software || ''}`;

  if (sameAs) add('check', `The very same picture was sent before (report ${sameAs}).`);
  const ai = AI_MARKS.filter(([re]) => re.test(words)).map(([, name]) => name);
  if (ai.length) add('check', `The picture carries an AI mark: ${[...new Set(ai)].join(', ')}.`);
  if (/c2pa|jumb/i.test(words) && !ai.length) add('note', 'The picture has Content Credentials (a record of the apps that made or changed it); open it in a C2PA viewer for details.');
  const edit = EDIT_MARKS.filter(([re]) => re.test(words)).map(([, name]) => name);
  if (edit.length) add('check', `Saved by an editing app: ${[...new Set(edit)].join(', ')}.`);

  const { make, model, taken, modified } = info.exif;
  const takenAt = exifTime(taken), modifiedAt = exifTime(modified);
  if (make || model) add('note', `Taken on a ${[make, model].filter(Boolean).join(' ')}${taken ? ` on ${taken.slice(0, 10).replace(/:/g, '-')}` : ''}.`);
  else add('note', 'No camera details (normal for screenshots and photos forwarded on WhatsApp).');
  if (takenAt && modifiedAt && modifiedAt - takenAt > 2 * 60_000) add('check', `Changed after it was taken (taken ${taken}, last saved ${modified}).`);
  if (takenAt && takenAt > now + 2 * 86_400_000) add('check', 'The photo says it was taken in the future.');
  if (takenAt && now - takenAt > 400 * 86_400_000) add('note', `The photo was taken more than a year ago (${taken.slice(0, 10).replace(/:/g, '-')}).`);
  if (info.width && info.width === info.height && AI_SQUARE.has(info.width)) add('note', `Exactly ${info.width}×${info.height}, a size AI image tools often make.`);
  if (type === 'image/png' && !make && info.width && info.height > info.width * 1.6) add('note', 'Looks like a phone screenshot.');
  if (!type) add('check', 'Not a picture format we can read.');

  return {
    type, width: info.width || null, height: info.height || null,
    camera: [make, model].filter(Boolean).join(' ') || null, taken: taken || null, modified: modified || null, software: info.exif.software || null,
    flags, verdict: flags.some((f) => f.level === 'check') ? 'check' : 'no-flags',
  };
}
