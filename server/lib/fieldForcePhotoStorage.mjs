import fs from 'node:fs';
import path from 'node:path';
export function createLocalVisitPhotoStorage(dataRoot) {
  const root = path.join(dataRoot, 'visit-photos'); const maxBytes = 2_000_000;
  return {
    save(firm, visitId, dataUrl) {
      const match = /^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/.exec(dataUrl || '');
      if (!match) return { ok: false, error: 'Unrecognized photo format' };
      const buffer = Buffer.from(match[2], 'base64'); if (buffer.length > maxBytes) return { ok: false, error: 'Photo exceeds the server size limit' };
      const safeFirm = String(firm).replace(/[^a-zA-Z0-9_-]/g, '_'); const dir = path.join(root, safeFirm); fs.mkdirSync(dir, { recursive: true });
      const filename = `visit-${visitId}-${Date.now()}.jpg`; fs.writeFileSync(path.join(dir, filename), buffer);
      return { ok: true, relativePath: path.join(safeFirm, filename).replace(/\\/g, '/') };
    },
    resolve(relativePath) { const resolved=path.resolve(root,relativePath||''); return resolved.startsWith(path.resolve(root)+path.sep)&&fs.existsSync(resolved)?resolved:null; },
  };
}