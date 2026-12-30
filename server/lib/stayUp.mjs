// One bad request must never stop the server for everybody.
// 1. An error in an async route goes to the normal error answer. Express 4 does not do this by itself, and Node stops on it.
// 2. An error in a later turn (a timer, a stream) has no request to answer: it is written down and the server goes on.
import Layer from 'express/lib/router/layer.js';

Layer.prototype.handle_request = function handle(req, res, next) {
  const fn = this.handle;
  if (fn.length > 3) return next();
  try {
    const out = fn(req, res, next);
    if (out && typeof out.then === 'function') out.then(undefined, (e) => next(e || new Error('The request failed.')));
  } catch (e) { next(e); }
  return undefined;
};

/** Call this only once the server is listening: a fault while starting must still stop it, so it is seen. */
export function stayUp({ log = console.error, on = process } = {}) {
  const note = (what) => (e) => log(`  ${what}, the server goes on:`, e?.code === 'BOOKS_LOADING' ? e.message : e);
  on.on('uncaughtException', note('An error nobody caught'));
  on.on('unhandledRejection', note('A failed job nobody waited for'));
}
