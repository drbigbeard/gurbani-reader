// One rule for what a line is and how a Shabad is identified, used by every screen and by the
// review-queue script. Pure: nothing here reads the database or changes any text.
//
// Every role and every opening line produced here is PROVISIONAL display information, worked out
// from the reading database as supplied (v18). It is not an editorial ruling. The owner's review
// queue (scripts/identity-review.mjs) lists every place where this differs from the database's
// own provisional role, and every unit that has no ordinary line of Gurbani to be named by.

export type ProvisionalRole = 'text' | 'heading' | 'mangal' | 'editorial';
/**
 * mangal: an invocation beginning ੴ. heading: a scriptural title before the first line of a unit.
 * label: the same kind of line inside a unit (ਪਉੜੀ ॥, ਸਲੋਕੁ ਮਃ ੩ ॥, ਛੰਤੁ ॥). editorial: a modern
 * editor's Pauri title in Bhai Gurdas Ji's Vaars. gurbani: an ordinary line. rahao: a line of the
 * Rahao verse (the line carrying ਰਹਾਉ and the lines of the same verse before it).
 */
export type LineRole = 'mangal' | 'heading' | 'label' | 'editorial' | 'gurbani' | 'rahao';
export type RoleBasis = 'agreed' | 'changed' | 'provisional';

export interface IdentityRow {
  id: string;
  unitId: string;
  work: string;
  ang: number;
  gurmukhi: string;
  transliteration?: string;
  provisional: ProvisionalRole;
  /** The provider's English gloss of this line, used only as a second signal for what kind of line it is. */
  gloss?: string;
  contributorId?: string;
  contributorName?: string;
  raag?: string;
}

const SMALL = new Set(['of', 'the', 'to', 'in', 'and', 'a', 'by', 'on']);

/** The provider wrote this gloss as a title: every word capitalised (small joining words aside). */
export function glossIsTitle(gloss: string): boolean {
  const words = gloss.replace(/\|\|.*$/u, '').match(/[A-Za-z][A-Za-z']*/gu) ?? [];
  return words.length > 0 && words.every(word => /^[A-Z]/u.test(word) || SMALL.has(word));
}
const glossEndsColon = (gloss: string) => /:\s*$/u.test(gloss.trim());
const glossAllCapitals = (gloss: string) => /[A-Z]/u.test(gloss) && !/[a-z]/u.test(gloss);
/** A numbered verse ending such as ॥੧॥ or ॥੪॥੨॥੭੧॥. */
export const endsVerse = (gurmukhi: string) => /॥\s*[੦-੯]+\s*॥/u.test(gurmukhi);
export const hasRahao = (gurmukhi: string) => /ਰਹਾਉ/u.test(gurmukhi);

/**
 * Whether one line is a title, a Mangal, an editor's title or ordinary Gurbani, from two
 * independent signals: the database's provisional role (which goes by the Gurmukhi's shape)
 * and the provider's own gloss (written as a title, or ending in a colon). A line is treated
 * as a title only when the gloss is written as a title AND one of the other two signals agrees.
 * Length alone never makes a heading.
 */
export function lineKind(row: Pick<IdentityRow, 'work' | 'provisional' | 'gloss' | 'gurmukhi'>): { kind: 'mangal' | 'editorial' | 'title' | 'gurbani'; basis: RoleBasis } {
  if (row.provisional === 'mangal') return { kind: 'mangal', basis: 'agreed' };
  if (row.provisional === 'editorial') return { kind: 'editorial', basis: 'provisional' };
  const gloss = row.gloss ?? '';
  const marked = row.provisional === 'heading';
  if (row.work === 'source:G') {
    const title = glossIsTitle(gloss) && (marked || glossEndsColon(gloss)) && !endsVerse(row.gurmukhi);
    if (title) return { kind: 'title', basis: marked && glossEndsColon(gloss) ? 'agreed' : 'changed' };
    return { kind: 'gurbani', basis: marked ? 'changed' : 'agreed' };
  }
  if (row.work === 'source:D') {
    // Dasam glosses write stanza names in capitals ("BHUJANG PRAYAAT STANZA").
    const title = (marked || glossAllCapitals(gloss)) && !endsVerse(row.gurmukhi);
    if (title) return { kind: 'title', basis: marked ? 'agreed' : 'changed' };
    return { kind: 'gurbani', basis: 'agreed' };
  }
  // Bhai Gurdas Ji's Vaars and Bhai Gurdas Singh Ji's Vaar: no scriptural headings are recorded;
  // the database's "heading" guesses there are ordinary lines beginning ਰਾਗ.
  return { kind: 'gurbani', basis: marked ? 'changed' : 'agreed' };
}

export interface RahaoSpan {
  lineIds: string[];
  /** False when the start of the verse could not be fixed from the verse numbering; the span is then the marked line alone. */
  verified: boolean;
}

export interface UnitIdentity {
  unitId: string;
  work: string;
  /** Role of every line of the unit, in reading order. */
  roles: Map<string, { role: LineRole; basis: RoleBasis }>;
  /** The first ordinary line of Gurbani, by which the unit is named. Null when the unit holds none. */
  openingLineId: string | null;
  /** What a list shows when there is no opening line: the unit's first line, never presented as a title of record. */
  fallbackLineId: string | null;
  rahao: RahaoSpan[];
  /** Contributors in the order they first appear in the unit (never alphabetical). */
  contributors: Array<{ id: string; name: string }>;
  firstAng: number;
  lastAng: number;
  lineCount: number;
}

const MAX_RAHAO_LINES = 4;

/** Identity of one unit from its lines in reading order. */
export function identifyUnit(rows: IdentityRow[]): UnitIdentity {
  if (!rows.length) throw new Error('A unit needs at least one line');
  const roles = new Map<string, { role: LineRole; basis: RoleBasis }>();
  const kinds = rows.map(lineKind);
  let openingAt = -1;
  kinds.forEach((found, index) => {
    if (found.kind === 'gurbani' && openingAt < 0) openingAt = index;
    const role: LineRole = found.kind === 'title' ? (openingAt < 0 ? 'heading' : 'label') : found.kind;
    roles.set(rows[index].id, { role, basis: found.basis });
  });
  const rahao: RahaoSpan[] = [];
  rows.forEach((row, index) => {
    if (kinds[index].kind !== 'gurbani' || !hasRahao(row.gurmukhi)) return;
    let start = index;
    let verified = true;
    while (start > 0) {
      const before = rows[start - 1];
      if (kinds[start - 1].kind !== 'gurbani' || endsVerse(before.gurmukhi) || hasRahao(before.gurmukhi)) break;
      if (index - start + 1 >= MAX_RAHAO_LINES) { verified = false; break; }
      start -= 1;
    }
    const span = verified ? rows.slice(start, index + 1) : [row];
    for (const member of span) roles.set(member.id, { role: 'rahao', basis: roles.get(member.id)?.basis ?? 'agreed' });
    rahao.push({ lineIds: span.map(member => member.id), verified });
  });
  const contributors: Array<{ id: string; name: string }> = [];
  for (const row of rows)
    if (row.contributorId && !contributors.some(found => found.id === row.contributorId))
      contributors.push({ id: row.contributorId, name: row.contributorName ?? '' });
  const angs = rows.map(row => row.ang);
  return {
    unitId: rows[0].unitId,
    work: rows[0].work,
    roles,
    openingLineId: openingAt >= 0 ? rows[openingAt].id : null,
    fallbackLineId: openingAt >= 0 ? null : (rows[kinds.findIndex(found => found.kind === 'title')] ?? rows[0]).id,
    rahao,
    contributors,
    firstAng: Math.min(...angs),
    lastAng: Math.max(...angs),
    lineCount: rows.length,
  };
}

/** Groups rows (already in reading order) by unit, keeping the order in which units first appear. */
export function identifyUnits(rows: IdentityRow[]): Map<string, UnitIdentity> {
  const grouped = new Map<string, IdentityRow[]>();
  for (const row of rows) {
    const list = grouped.get(row.unitId);
    if (list) list.push(row); else grouped.set(row.unitId, [row]);
  }
  return new Map([...grouped].map(([unitId, list]) => [unitId, identifyUnit(list)]));
}

/** The names of a unit's contributors as one label, in order of appearance. */
export const contributorLabel = (identity: Pick<UnitIdentity, 'contributors'>) =>
  identity.contributors.map(row => row.name).filter(Boolean).join(', ');
