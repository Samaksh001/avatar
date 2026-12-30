/** A name that can be part of a file name. Hindi and every other script stay as they are. */
export const fileSafe = (s: string, max = 60) => String(s || '').replace(/[^\p{L}\p{M}\p{N} ._&-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
