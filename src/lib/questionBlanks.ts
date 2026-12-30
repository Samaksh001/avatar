/** Ready-made questions that still need a name typed in, like "How are we doing in <city>?". */
const TYPE_A_NAME: Record<string, string> = {
  salesman_summary: "Type the salesman's name, then press Ask.",
  retailer_lookup: 'Type the shop name, then press Ask.',
  retailer_disambiguate: 'Type the shop name, then press Ask.',
  product_lookup: 'Type the product name or code, then press Ask.',
};
const BLANK = /<\s*([a-z ]+?)\s*>/i;
const hintFor = (word: string) => `Type the ${word.toLowerCase()} name in place of <${word}>, then press Ask.`;

/** The hint to show when a question still has its <blank> in it, or ''. */
export const blankIn = (text: string) => { const m = text.match(BLANK); return m ? hintFor(m[1]) : ''; };

/** What to put in the box, and what to tell the person, for a question that needs a name first. Null = ask it as it is. */
export function needsAName(q: { id: string; label: string }): { text: string; hint: string } | null {
  if (q.id === 'compare_entities') return { text: 'Compare <first> vs <second>', hint: 'Type two cities, salesmen or shops to compare, then press Ask.' };
  if (TYPE_A_NAME[q.id]) return { text: '', hint: TYPE_A_NAME[q.id] };
  const hint = blankIn(q.label);
  return hint ? { text: q.label, hint } : null;
}

/** Puts the cursor in the box with the <blank> selected, so typing replaces it. */
export function selectBlank(input: HTMLInputElement | null) {
  if (!input) return;
  input.focus();
  const m = input.value.match(BLANK);
  if (m && m.index != null) input.setSelectionRange(m.index, m.index + m[0].length);
}
