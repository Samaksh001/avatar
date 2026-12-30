/** The Content-Disposition of a file: a plain name for old programs, and the real one (Hindi and all) for the rest. */
export function fileHeader(name, how = 'attachment') {
  const real = String(name || 'file').replace(/[\u0000-\u001f\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  const plain = real.replace(/[^\x20-\x7e]+/g, ' ').replace(/\s+/g, ' ').trim() || 'file';
  if (plain === real) return `${how}; filename="${real}"`;
  return `${how}; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(real).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}
