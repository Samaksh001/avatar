type Company = { key: string; name?: string; oldBooks?: boolean };
/** The companies to ask for when neither the top bar nor the person decides one. Empty = nothing to ask. */
export function taskCompanyChoices(topFirm: string, person: { firms?: string[] } | null | undefined, companies: Company[]): { key: string; name: string }[] {
  const firms = person?.firms || [];
  if (firms.length === 1) return [];
  if (topFirm && topFirm !== '__combined__' && (!firms.length || firms.includes(topFirm))) return [];
  return companies.filter((c) => c.key !== '__combined__' && !c.oldBooks && !/\btesting\b/i.test(c.name || c.key) && (!firms.length || firms.includes(c.key)))
    .map((c) => ({ key: c.key, name: c.name || c.key }));
}
/** The company a new task goes to: '' while it still has to be picked. */
export function taskCompany(topFirm: string, person: { firms?: string[] } | null | undefined, choices: { key: string }[], picked: string): string {
  if (!choices.length) return taskFirmFor(topFirm, person);
  if (choices.length === 1) return choices[0].key;
  return choices.some((c) => c.key === picked) ? picked : '';
}

export function taskFirmFor(topFirm: string, person?: { firms?: string[] } | null): string {
  const firms = person?.firms || [];
  if (!firms.length || firms.includes(topFirm)) return topFirm;
  return firms.length === 1 ? firms[0] : topFirm;
}
