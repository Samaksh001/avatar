
async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

interface ZipEntry { name: string; bytes: Uint8Array }

async function readZip(buffer: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  const data = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let eocd = -1;
  for (let i = data.length - 22; i >= 0; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('That file is not a valid .xlsx (no ZIP directory found).');
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const out = new Map<string, Uint8Array>();
  const decoder = new TextDecoder();
  for (let i = 0; i < count; i += 1) {
    if (view.getUint32(p, true) !== 0x02014b50) break;
    const method = view.getUint16(p + 10, true);
    const compSize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOffset = view.getUint32(p + 42, true);
    const name = decoder.decode(data.subarray(p + 46, p + 46 + nameLen));
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const start = localOffset + 30 + localNameLen + localExtraLen;
    const raw = data.subarray(start, start + compSize);
    const entry: ZipEntry = { name, bytes: method === 0 ? raw : await inflateRaw(raw) };
    out.set(entry.name, entry.bytes);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

function textOf(xml: string): string[] {
  const items: string[] = [];
  for (const si of xml.split('<si>').slice(1)) {
    const chunk = si.split('</si>')[0];
    let value = '';
    for (const t of chunk.split('<t')) {
      const gt = t.indexOf('>');
      if (gt < 0) continue;
      const end = t.indexOf('</t>');
      if (end < 0) continue;
      value += t.slice(gt + 1, end);
    }
    items.push(decodeEntities(value));
  }
  return items;
}

function decodeEntities(value: string): string {
  return value.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

function columnIndex(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    const code = ch.charCodeAt(0);
    if (code < 65 || code > 90) break;
    n = n * 26 + (code - 64);
  }
  return n - 1;
}

export async function readXlsxGrid(file: File): Promise<string[][]> {
  const zip = await readZip(await file.arrayBuffer());
  const decoder = new TextDecoder();
  const sharedRaw = zip.get('xl/sharedStrings.xml');
  const shared = sharedRaw ? textOf(decoder.decode(sharedRaw)) : [];
  const sheetName = [...zip.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort()[0];
  if (!sheetName) throw new Error('That .xlsx has no readable worksheet.');
  const sheet = decoder.decode(zip.get(sheetName)!);
  const grid: string[][] = [];
  for (const rowXml of sheet.split('<row').slice(1)) {
    const cells: string[] = [];
    for (const cellXml of rowXml.split('<c ').slice(1)) {
      const refMatch = cellXml.match(/r="([A-Z]+\d+)"/);
      const index = refMatch ? columnIndex(refMatch[1]) : cells.length;
      const isShared = /t="s"/.test(cellXml);
      const isInline = /t="inlineStr"/.test(cellXml);
      let value = '';
      if (isInline) {
        const t = cellXml.match(/<t[^>]*>([\s\S]*?)<\/t>/);
        value = t ? decodeEntities(t[1]) : '';
      } else {
        const v = cellXml.match(/<v>([\s\S]*?)<\/v>/);
        const raw = v ? decodeEntities(v[1]) : '';
        value = isShared ? (shared[Number(raw)] ?? '') : raw;
      }
      while (cells.length < index) cells.push('');
      cells[index] = value;
    }
    grid.push(cells);
  }
  return grid;
}
