// What a person sees when something fails: one plain sentence. The raw program error goes to the server log under the same number.
import crypto from 'node:crypto';

const PROGRAM_TEXT = /SQLITE|Cannot (read|set) propert|Cannot destructure|Cannot access '|is not (a function|defined|iterable|a constructor)|\bundefined\b|\[object |Too (few|many) parameter|no such (table|column)|constraint failed|can only bind|Unexpected (token|end)|\bat [\w.<>]+ \(/i;
const PLACE = /ENOENT|EACCES|EPERM|EBUSY|ECONN|ETIMEDOUT|\b[A-Za-z]:[\\/][^\s]|\/(home|usr|var|opt|tmp)\//;
const PROGRAM = new Set(['TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'SqliteError']);
export const isRaw = (e, places = true) => {
  const text = String((e && typeof e === 'object' ? e.message : e) || '');
  return (e && typeof e === 'object' && PROGRAM.has(e.name)) || PROGRAM_TEXT.test(text) || (places && PLACE.test(text));
};

export function plainFailure(log = console.error, what = '') {
  const number = crypto.randomBytes(3).toString('hex').toUpperCase();
  log(`Error ${number}`, what);
  return `Something went wrong and nothing more was done. Try again. If it happens again, tell the office this number: ${number}.`;
}

/** Put on /api: a raw error text never leaves the server. */
export function plainAnswers(req, res, next) {
  const json = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 400 && body && typeof body === 'object') {
      const key = typeof body.error === 'string' ? 'error' : typeof body.message === 'string' ? 'message' : '';
      if (key && isRaw(body[key], res.statusCode >= 500)) return json({ ...body, [key]: plainFailure(console.error, `${req.method} ${req.path}: ${body[key]}`) });
    }
    return json(body);
  };
  return next();
}

/** A sentence the code threw on purpose is a refusal (400), a program error is ours (500). */
export function statusOf(e) {
  const st = Number(e?.status || e?.statusCode);
  if (st === 503 || (st >= 400 && st < 500)) return st;
  if (st >= 500) return 500;
  if (/^[^.]{0,60}\bnot found\b/i.test(String(e?.message || ''))) return isRaw(e) ? 500 : 404;
  return e instanceof Error && e.name === 'Error' && !e.code && !isRaw(e) ? 400 : 500;
}
