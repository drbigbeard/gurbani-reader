// How some stored rows are shown. Every rule here is a display mapping agreed with the owner on
// 21 December 2026 (working/DECISIONS.md). The reading database is never altered: every row, id
// and word stays as stored, and each rule checks the stored data before it acts. Pure: no
// database access here, so each rule can be tested.

// ---------- Banis: added Mangal rows and the Rehras name line (A5) ----------

export interface BaniRowLink {
  order: number;
  /** The main-text line this row is, or null when the row has no line of its own. */
  canonicalLineId: string | null;
  /** bani_line_crosswalk.mapping_status. */
  status: string;
  /** For a "heading words" row: the main-text line whose words it repeats. */
  wordsOf: string | null;
}

/** Rows that are a Bani's own name set as a line. Named one by one; never worked out from the words. */
export const NAME_LINES: Record<string, number> = { 'bani:banidb:21': 0 };

export const baniRowId = (baniId: string, order: number) => `bani-line:${baniId}:${order}`;

/**
 * The rows of a Bani that are not shown, each with the row a bookmark on it moves to.
 * An added Mangal is left out only when the Mangal it repeats follows it in the same Bani,
 * linked to the main text: otherwise it stays, because leaving it out would lose the Mangal.
 * The name line is left out only when it is an unlinked first row and the Bani has a linked row
 * to land on.
 */
export function hiddenBaniRows(baniId: string, rows: BaniRowLink[]): Map<number, number> {
  const hidden = new Map<number, number>();
  const sorted = [...rows].sort((left, right) => left.order - right.order);
  sorted.forEach((row, index) => {
    if (row.status !== 'heading_words' || row.canonicalLineId || !row.wordsOf) return;
    const twin = sorted.slice(index + 1).find(later => later.canonicalLineId === row.wordsOf);
    if (twin) hidden.set(row.order, twin.order);
  });
  const nameRow = NAME_LINES[baniId];
  if (nameRow !== undefined) {
    const row = sorted.find(candidate => candidate.order === nameRow);
    const top = sorted.find(candidate => candidate.canonicalLineId && !hidden.has(candidate.order));
    if (row && top && row.order === sorted[0].order && !row.canonicalLineId && row.status === 'unmapped') hidden.set(row.order, top.order);
  }
  return hidden;
}

/**
 * Bookmarks and notes on rows that are no longer shown move to the row that is: the real Mangal,
 * or the top of the Bani for the name line. A note is never overwritten: if the landing row
 * already has one, the older note stays where it is (it still opens at the landing row).
 */
export function moveSaved<T extends { bookmarks: string[]; notes: Record<string, string>; origins?: Record<string, unknown> }>(personal: T, moved: Record<string, string>): T {
  const touched = personal.bookmarks.some(id => moved[id]) || Object.keys(personal.notes).some(id => moved[id] && !personal.notes[moved[id]]);
  if (!touched) return personal;
  const bookmarks: string[] = [];
  for (const id of personal.bookmarks) {
    const to = moved[id] ?? id;
    if (!bookmarks.includes(to)) bookmarks.push(to);
  }
  const notes = { ...personal.notes };
  const origins = { ...(personal.origins ?? {}) } as Record<string, unknown>;
  for (const [from, to] of Object.entries(moved)) {
    if (notes[from] && !notes[to]) { notes[to] = notes[from]; delete notes[from]; }
    if (origins[from] && !origins[to]) origins[to] = origins[from];
  }
  return { ...personal, bookmarks, notes, origins };
}

// ---------- Chaupai Sahib read by itself (A6) ----------

/** Chaupai Sahib on its own ends with the Svaiya and Dohra, the very rows Rehras Sahib holds after its Chaupai. */
export const CHAUPAI_ENDING = { bani: 'bani:banidb:9', from: 'bani:banidb:21', chaupaiStartsAt: 151, first: 255, last: 262 } as const;

/**
 * True only when the Chaupai inside Rehras Sahib is, row for row, the Chaupai being read, so the
 * rows that follow it there are known to follow it here. Otherwise nothing is added.
 */
export function chaupaiEndingHolds(chaupai: string[], rehras: Map<number, string>): boolean {
  if (!chaupai.length) return false;
  for (let index = 0; index < chaupai.length; index += 1)
    if (rehras.get(CHAUPAI_ENDING.chaupaiStartsAt + index) !== chaupai[index]) return false;
  if (CHAUPAI_ENDING.chaupaiStartsAt + chaupai.length !== CHAUPAI_ENDING.first) return false;
  for (let order = CHAUPAI_ENDING.first; order <= CHAUPAI_ENDING.last; order += 1) if (!rehras.get(order)) return false;
  return true;
}

// ---------- Savaiye (A7) ----------

export const SAVAIYE_STORED = 'Svaiyay Mehl 5';
export const SAVAIYE_MUKHBAK = 'Savaiye Sri Mukhbak Mahala 5';
export const SAVAIYE_BHATTS = 'Savaiye of the Bhatts';
/** The section the Ang 1410 Mangal opens, by its stored label. */
export const AFTER_SAVAIYE_STORED = 'Salok Vaaraan Thay Vadheek';
const SAVAIYE = { first: 58833, lastMukhbak: 58957, lastBhatt: 59612, nextSection: 59613 } as const;
export const SAVAIYE_RANGES: Record<string, [number, number]> = {
  [SAVAIYE_MUKHBAK]: [SAVAIYE.first, SAVAIYE.lastMukhbak],
  [SAVAIYE_BHATTS]: [SAVAIYE.lastMukhbak + 1, SAVAIYE.lastBhatt],
};
const mainLineNumber = (lineId: string) => { const found = /^line:banidb:(\d+)$/u.exec(lineId); return found ? Number(found[1]) : 0; };

/**
 * The section label for a line stored under "Svaiyay Mehl 5": by the line's own place, never by
 * whose name is on it. Returns the stored label unchanged for any other line.
 */
export function sectionLabel(storedRaag: string, lineId: string | null | undefined): string {
  if (storedRaag !== SAVAIYE_STORED) return storedRaag;
  const at = mainLineNumber(lineId ?? '');
  if (at >= SAVAIYE.first && at <= SAVAIYE.lastMukhbak) return SAVAIYE_MUKHBAK;
  if (at > SAVAIYE.lastMukhbak && at <= SAVAIYE.lastBhatt) return SAVAIYE_BHATTS;
  if (at === SAVAIYE.nextSection) return AFTER_SAVAIYE_STORED;
  return storedRaag;
}

// ---------- The Bhatts: four stored records shown as one row (H5) ----------

/** Kept as four records in the database; grouped only for display. */
export const KAL_CONTRIBUTORS = ['contributor:banidb:39', 'contributor:banidb:40', 'contributor:banidb:46', 'contributor:banidb:41'];
export const COMBINED_KAL_ID = 'contributor:combined:bhatt-kal';
/** The owner's wording for the row (ruling H5, 20 December 2026). */
export const COMBINED_KAL_NAME = 'Bhatt Kalsahar Ji (also Kal, Tal)';
