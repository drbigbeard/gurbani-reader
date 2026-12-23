// A word in Gurbani is written with different closing vowels for its different cases:
// ਨਾਮੁ, ਨਾਮਿ and ਨਾਮ are one word. When the dictionary has no entry for the exact spelling,
// an entry for one of these related forms is the closest there is, and is shown labelled.

const CASE_ENDING = /[ੁਿ]$/u; // a closing aunkar or sihari

/** The key that related forms share: the word without its closing aunkar or sihari. */
export function relatedFormKey(word: string): string {
  const form = word.normalize('NFC');
  // Short words are left whole: ਤੁ and ਤਿ are not forms of ਤ.
  return [...form].length > 2 ? form.replace(CASE_ENDING, '') : form;
}

/** The other spellings of the same word by that rule: ਨਾਮੁ has ਨਾਮ and ਨਾਮਿ. Never the word itself. */
export function sisterSpellings(word: string): string[] {
  const form = word.normalize('NFC');
  const key = relatedFormKey(form);
  if ([...form].length <= 2 || [...key].length < 2) return [];
  return [key, key + 'ੁ', key + 'ਿ'].filter(other => other !== form);
}

/**
 * Builds the look-up from the dictionary's headwords (most used first within a key).
 * Returns, for a word, the headword to show when its exact spelling has no entry.
 */
export function relatedHeadwords(headwords: Array<{ headword: string; uses: number }>): (word: string) => string | null {
  const exact = new Set<string>();
  const byKey = new Map<string, { headword: string; uses: number }>();
  for (const row of headwords) {
    exact.add(row.headword);
    const key = relatedFormKey(row.headword);
    const held = byKey.get(key);
    if (!held || row.uses > held.uses) byKey.set(key, row);
  }
  return word => {
    const form = word.normalize('NFC');
    if (exact.has(form)) return form;
    return byKey.get(relatedFormKey(form))?.headword ?? null;
  };
}
