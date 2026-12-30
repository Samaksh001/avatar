import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';
import path from 'node:path';

// The demo starts no other program and opens no connection out, not even to Tally or Ollama on this PC.
for (const name of ['spawn', 'execFile']) {
  const real = childProcess[name];
  childProcess[name] = (...args) => real(path.resolve('not-allowed-in-the-demo'), [], ...args.filter((a) => typeof a === 'function'));
}
childProcess.exec = childProcess.fork = () => { throw new Error('Not allowed in the demo.'); };
syncBuiltinESMExports();
// Two doors stay open, both on this computer: this same server (saving shops for offline use asks its own
// pages), and the loyalty program beside it.
const realConnect = net.Socket.prototype.connect;
export function isOwnServer(args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const to = first && typeof first === 'object' ? first : { port: first, host: typeof args[1] === 'string' ? args[1] : 'localhost' };
  if (to.path || to.fd != null || to.handle) return false;
  const open = (process.env.AVATAR_DEMO_PORTS || `${process.env.PORT},${process.env.AVATAR_LOYALTY_PORT || ''}`).split(',').map(Number);
  return Number(to.port) > 0 && open.includes(Number(to.port)) && (to.host ?? 'localhost') === '127.0.0.1';
}
net.Socket.prototype.connect = function refused(...args) {
  if (isOwnServer(args)) return realConnect.apply(this, args);
  queueMicrotask(() => this.destroy(Object.assign(new Error('The demo does not connect to anything.'), { code: 'ECONNREFUSED' })));
  return this;
};
const realFetch = globalThis.fetch;
globalThis.fetch = async (where, options) => {
  const url = new URL(typeof where === 'string' || where instanceof URL ? where : where.url);
  if (url.protocol === 'http:' && isOwnServer([{ host: url.hostname, port: url.port }])) return realFetch(where, options);
  throw new TypeError('The demo does not connect to anything.');
};
