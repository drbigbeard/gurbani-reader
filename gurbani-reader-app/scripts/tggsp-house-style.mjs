// House spelling and spacing for the English text taken from The Guru Granth Sahib Project.
//
// The owner's reviewed workbook corrects the provider's English in a few consistent ways
// (Raag for Rag, Naam for Nam, no stray spaces around brackets and punctuation). Those
// corrections are applied here to every piece of TGGSP English, so the app reads the same
// everywhere. Add a spelling to WORDS to apply it across the whole provider layer.
//
// Only visible text is changed. HTML tags and link addresses are left exactly as supplied,
// because the provider's own identifiers (for example /significant-term-detail/Nam) must
// keep working.

export const WORDS = [
  ['Rag', 'Raag'],
  ['Rags', 'Raags'],
  ['rag', 'raag'],
  ['rags', 'raags'],
  ['Nam', 'Naam'],
];

// Words the provider's text has broken in two. Fixed before the spelling rules run.
export const BROKEN_WORDS = [
  ['rag s', 'rags'],
  ['Rigv ed', 'Rigved'],
];

// Places where the English word is not the musical term and must keep its own spelling:
// "rags" meaning torn cloth (Asa Ki Var, Ang 473). Put back after the spelling rules run.
export const KEEP = [
  ['raags outwardly', 'rags outwardly'],
];

const wordRules = WORDS.map(([from, to]) => [new RegExp(`(?<![\\p{L}\\p{M}\\p{N}_])${from}(?![\\p{L}\\p{M}\\p{N}_])`, 'gu'), to]);

function styleText(text) {
  let out = text;
  for (const [from, to] of BROKEN_WORDS) out = out.split(from).join(to);
  for (const [pattern, to] of wordRules) out = out.replace(pattern, to);
  for (const [styled, kept] of KEEP) out = out.split(styled).join(kept);
  return out
    .replace(/[ \t ]{2,}/gu, ' ')
    .replace(/([(\[])[ \t ]+/gu, '$1')
    .replace(/[ \t ]+([)\]])/gu, '$1')
    // "word ," "word ." "word !" and so on; a number after the mark (" .5") is left alone.
    .replace(/(?<=[^\s(\[])[ \t ]+([,.;:!?])(?=[\s)\]"'’”<]|$)/gu, '$1');
}

/** Applies the house style to visible text, leaving HTML tags untouched. */
export function houseStyle(value) {
  if (!value) return value;
  const parts = String(value).split(/(<[^>]*>)/u);
  for (let index = 0; index < parts.length; index += 2) {
    let text = styleText(parts[index]);
    // Spaces between a bracket or punctuation mark and a neighbouring tag: "( <a>Rag</a> )".
    if (index > 0) text = text.replace(/^[ \t ]+([)\],.;:!?])(?=[\s)\]"'’”]|$)/u, '$1');
    if (index < parts.length - 1) text = text.replace(/([(\[])[ \t ]+$/u, '$1');
    parts[index] = text;
  }
  return parts.join('');
}

const SKIP_KEYS = new Set(['language', 'baniCode', 'id', 'code']);

/** Applies the house style to the English text held inside a dictionary entry's JSON. */
export function houseStyleJson(json) {
  let parsed;
  try { parsed = JSON.parse(json); } catch { return json; }
  if (!parsed || typeof parsed !== 'object' || parsed.language !== 'english') return json;
  let changed = false;
  const walk = node => {
    for (const key of Object.keys(node)) {
      const value = node[key];
      if (typeof value === 'string' && !SKIP_KEYS.has(key)) {
        const styled = houseStyle(value);
        if (styled !== value) { node[key] = styled; changed = true; }
      } else if (value && typeof value === 'object') walk(value);
    }
  };
  walk(parsed);
  return changed ? JSON.stringify(parsed) : json;
}
