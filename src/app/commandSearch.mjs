/** Word matching and ordering for the search box (Ctrl K). Plain code, so a test can run it. */

/** Letters, numbers and vowel signs of any script stay together, so Hindi words are not cut up. */
export function searchWords(query) {
  return String(query || '').toLowerCase().normalize('NFC').split(/[^\p{L}\p{N}\p{M}&]+/u).filter(Boolean);
}

/** 'word' when every typed word starts a word of the text, 'loose' when only the letters fit, '' when neither. */
export function matchKind(query, text) {
  const asked = searchWords(query);
  if (!asked.length) return '';
  const have = searchWords(text);
  if (asked.every((w) => have.some((h) => h.startsWith(w)))) return 'word';
  const q = asked.join('');
  const value = have.join('');
  if (q.length < 3) return '';
  if (value.includes(q)) return 'loose';
  let at = 0;
  for (const char of q) { at = value.indexOf(char, at); if (at < 0) return ''; at++; }
  return 'loose';
}

/** Pages that match by word, then shops, products and orders. Loose guesses only when there is nothing real. */
export function orderResults(pages, records, loose, settled = true) {
  const real = [...pages, ...records];
  return real.length || !settled ? real : loose;
}
