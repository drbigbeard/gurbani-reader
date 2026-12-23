// The Guru Granth Sahib Project's commentary and "poetical dimension" for a Shabad, as held in
// the reading database. The words are shown exactly as stored. They arrive carrying the
// Project's web-page markup (italics, bold, links to its own site, a few small tables, and
// footnote markers that point at notes this database does not hold); this file reads that
// markup so the words can be laid out, and changes none of them.

import type { ProviderLayer } from '../types';

export const NOTE_KINDS = { commentary: 'commentary_en', poetical: 'poetical_dimension_en' } as const;
// Hold these four v18 records for review. The provider rows remain untouched.
const withheld = new Set([
  'tggsp:BAM5:1417:6796:commentary_en', // stray letter
  'tggsp:BAM5:1386:6440:commentary_en', // Panjabi under the English tag
  'tggsp:HSC:1626:7900:commentary_en',
  'tggsp:HSC:1626:7900:poetical_dimension_en',
]);
const ATTACHED = 'mapped_to_canonical_text_unit';

/** The Project's own running number for a passage, read from its stored id (tggsp:CODE:n:m:kind). */
function sequence(id: string): [number, number] {
  const parts = id.split(':');
  return [Number(parts[2]) || 0, Number(parts[3]) || 0];
}

/**
 * The passages of each kind that are attached to this Shabad, in reading order: by the first
 * line each is about (a stored link from the Project's own sections), and by the Project's
 * running number where a passage has no such link. Passages not attached to a Shabad are
 * left out; nothing is attached or ordered here by likeness of wording.
 */
export function shabadNotes(
  layers: readonly ProviderLayer[] | undefined,
  lineIds: readonly string[] = [],
): { commentary: ProviderLayer[]; poetical: ProviderLayer[] } {
  const place = new Map(lineIds.map((id, index) => [id, index]));
  const at = (layer: ProviderLayer) => (layer.anchorLineId ? place.get(layer.anchorLineId) ?? Infinity : Infinity);
  const pick = (kind: string) => (layers ?? [])
    .filter(layer => !withheld.has(layer.id) && layer.contentType === kind && layer.mappingStatus === ATTACHED && layer.content.trim())
    .sort((left, right) => {
      const byLine = at(left) - at(right);
      if (byLine && Number.isFinite(byLine)) return byLine;
      if (at(left) !== at(right)) return at(left) === Infinity ? 1 : -1;
      const [a1, a2] = sequence(left.id);
      const [b1, b2] = sequence(right.id);
      return a1 - b1 || a2 - b2 || left.id.localeCompare(right.id);
    });
  return { commentary: pick(NOTE_KINDS.commentary), poetical: pick(NOTE_KINDS.poetical) };
}

export type NoteNode =
  | { kind: 'text'; text: string }
  | { kind: 'i' | 'b' | 'gap'; children: NoteNode[] }
  | { kind: 'table'; rows: NoteNode[][][] };

const TOKEN = /<bani:[^>]*>|<\/?[a-zA-Z][^>]*>/gu;
const ENTITIES: Record<string, string> = { '&nbsp;': '\u00A0', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const entity = (text: string) => text.replace(/&(?:nbsp|amp|lt|gt|quot|#39);/gu, found => ENTITIES[found]);

/** Reads one stored passage into text, italics, bold, spaced runs and tables. */
export function parseNote(content: string): NoteNode[] {
  const root: NoteNode[] = [];
  // Each open element: the list its children go into, and what it is.
  const open: Array<{ tag: string; into: NoteNode[]; table?: Extract<NoteNode, { kind: 'table' }> }> = [{ tag: '', into: root }];
  const top = () => open[open.length - 1];
  const close = (tag: string) => {
    const at = open.map(item => item.tag).lastIndexOf(tag);
    if (at > 0) open.length = at;
  };
  const text = (value: string) => {
    if (!value) return;
    // Between the rows and cells of a table the Project leaves only spacing; it is not text.
    if (['table', 'tr'].includes(top().tag) && !value.trim()) return;
    if (top().tag === 'table' || top().tag === 'tr') cell();
    top().into.push({ kind: 'text', text: entity(value) });
  };
  const table = () => [...open].reverse().find(item => item.table)?.table;
  const row = () => {
    close('tr');
    const found = table();
    if (!found) return;
    found.rows.push([]);
    open.push({ tag: 'tr', into: [] });
  };
  const cell = () => {
    close('td');
    const found = table();
    if (!found) return;
    if (top().tag !== 'tr') row();
    const into: NoteNode[] = [];
    found.rows[found.rows.length - 1].push(into);
    open.push({ tag: 'td', into });
  };
  let last = 0;
  for (const found of content.matchAll(TOKEN)) {
    text(content.slice(last, found.index));
    last = found.index + found[0].length;
    const token = found[0];
    if (token.startsWith('<bani:')) continue; // a footnote marker; the note itself is not held
    const closing = token.startsWith('</');
    const tag = /^<\/?([a-zA-Z]+)/u.exec(token)?.[1].toLowerCase() ?? '';
    if (tag === 'br') { text('\n'); continue; }
    if (tag === 'i' || tag === 'b' || tag === 'span') {
      if (closing) { close(tag); continue; }
      // A span in the Project's pages only sets a word apart from the one before it.
      const node: NoteNode = { kind: tag === 'span' ? 'gap' : tag, children: [] };
      if (top().tag === 'table' || top().tag === 'tr') cell();
      top().into.push(node);
      open.push({ tag, into: node.children });
      continue;
    }
    if (tag === 'table') {
      if (closing) { close('table'); continue; }
      const node: Extract<NoteNode, { kind: 'table' }> = { kind: 'table', rows: [] };
      top().into.push(node);
      open.push({ tag: 'table', into: [], table: node });
      continue;
    }
    if (tag === 'tr') { if (closing) close('tr'); else row(); continue; }
    if (tag === 'td' || tag === 'th') { if (closing) close('td'); else cell(); continue; }
    // Links, divisions and table bodies carry no words of their own: what is inside them is kept.
  }
  text(content.slice(last));
  return root;
}

/** Every word of a parsed passage, in order, for checking that nothing was lost or added. */
export function noteText(nodes: NoteNode[]): string {
  return nodes.map(node => node.kind === 'text'
    ? node.text
    : node.kind === 'table'
      ? node.rows.map(cells => cells.map(noteText).join(' ')).join(' ')
      : noteText(node.children)).join('');
}

/** The stored passage with its markup taken away by the simplest possible means: the yardstick. */
export function plainWords(content: string): string {
  return entity(content.replace(/<br\s*\/?>/giu, '\n').replace(TOKEN, ' ')).replace(/\s+/gu, ' ').trim();
}
