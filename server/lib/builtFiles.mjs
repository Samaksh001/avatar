import fs from 'node:fs';
import path from 'node:path';
import express from 'express';

const KEEP = 'public, max-age=31536000, immutable';
const HASHED = /-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/;

export function builtFiles(dist) {
  const folder = path.join(dist, 'assets');
  let packed = new Set();
  try { packed = new Set(fs.readdirSync(folder).filter((f) => f.endsWith('.br')).map((f) => f.slice(0, -3))); } catch {  }
  const router = express.Router();
  router.use('/assets', (req, res, next) => {
    const name = req.path.slice(1);
    if ((req.method !== 'GET' && req.method !== 'HEAD') || !packed.has(name) || !HASHED.test(name)) return next();
    res.vary('Accept-Encoding');
    if (!req.acceptsEncodings('br')) return next();
    res.type(path.extname(name));
    res.set({ 'Content-Encoding': 'br', 'Cache-Control': KEEP });
    res.sendFile(`${name}.br`, { root: folder, cacheControl: false }, (err) => {
      if (!err || res.headersSent) return;
      for (const h of ['Content-Encoding', 'Content-Type', 'Cache-Control']) res.removeHeader(h);
      next();
    });
  });
  router.use('/assets', express.static(folder, { index: false, redirect: false, setHeaders: (res, file) => { if (HASHED.test(file)) res.set('Cache-Control', KEEP); } }));
  return router;
}
