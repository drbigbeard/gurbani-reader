// What a line of a named Bani shows when it is not simply one line of the main text.
// Pure, so the Bani screen (mobile-gateway.ts) and the release check
// (scripts/audit-bani-coverage.mjs) use the very same rule.
//
// Most Bani lines are one line of Guru Granth Sahib and need nothing from here. The others are
// recorded in the table bani_line_member, one row for each line of the main text involved:
//   joined  the Bani line is two or more lines of the main text written as one. It shows the
//           English of each, in order.
//   part    the Bani line is the earlier part of one line of the main text. TGGSP's sentence is
//           for the whole line and is not cut: it is shown once, on the last part, and the
//           earlier parts show nothing of their own.
//   words   a heading BaniDB adds where the main text has none (the invocation before a title).
//           It shows the English of the same heading words.

export type BaniMemberRole = "joined" | "part" | "words";

export interface BaniMember {
  lineOrder: number;
  memberOrder: number;
  canonicalLineId: string;
  role: BaniMemberRole;
}

/** The fields of a reading line this rule reads or sets. */
export interface BaniEnglishLine {
  id: string;
  order: number;
  tggspTranslation?: string;
  tggspTranslationPa?: string;
  tggspTranslationScope?: "line" | "passage" | "none";
  tggspCoveredByLineId?: string;
  tggspLabel?: string;
  tggspTerms?: unknown[];
}

/**
 * `lines`: the Bani's lines as the screen will show them, already carrying the English of the
 * line of the main text each is tied to. `memberLines`: the same for every line named in
 * `members`, by its id.
 */
export function composeBaniLines<T extends BaniEnglishLine>(
  lines: T[],
  members: BaniMember[],
  memberLines: ReadonlyMap<string, BaniEnglishLine>,
): T[] {
  if (!members.length) return lines;
  const byOrder = new Map<number, BaniMember[]>();
  for (const member of members) {
    const list = byOrder.get(member.lineOrder) ?? [];
    list.push(member);
    byOrder.set(member.lineOrder, list);
  }
  for (const list of byOrder.values()) list.sort((a, b) => a.memberOrder - b.memberOrder);
  // A line of the main text that sits inside a joined Bani line is on screen as that Bani line.
  const shownAs = new Map<string, string>();
  for (const line of lines)
    for (const member of byOrder.get(line.order) ?? [])
      if (member.role === "joined") shownAs.set(member.canonicalLineId, line.id);
  const lineEnglish = (line: BaniEnglishLine | undefined) =>
    line?.tggspTranslation && line.tggspTranslationScope !== "passage" ? line.tggspTranslation : "";

  return lines.map((line) => {
    const own = byOrder.get(line.order);
    if (!own?.length) {
      const holder = line.tggspCoveredByLineId ? shownAs.get(line.tggspCoveredByLineId) : undefined;
      return holder && holder !== line.tggspCoveredByLineId ? { ...line, tggspCoveredByLineId: holder } : line;
    }
    const role = own[0].role;
    const first = memberLines.get(own[0].canonicalLineId);
    if (role === "words") {
      const english = lineEnglish(first);
      if (!english) return line;
      return { ...line, tggspTranslation: english, tggspTranslationScope: "line" as const, tggspLabel: first?.tggspLabel ?? line.tggspLabel };
    }
    if (role === "part") {
      // Shown on the last part, which carries the id of the line of the main text itself.
      const holder = lineEnglish(first) ? own[0].canonicalLineId : first?.tggspCoveredByLineId;
      if (!holder) return line;
      return { ...line, tggspTranslation: undefined, tggspCoveredByLineId: shownAs.get(holder) ?? holder };
    }
    const joined = own.map((member) => memberLines.get(member.canonicalLineId));
    const english = joined.map(lineEnglish).filter(Boolean);
    const panjabi = joined.map((member) => member?.tggspTranslationPa ?? "").filter(Boolean);
    const terms = joined.flatMap((member) => member?.tggspTerms ?? []);
    if (!english.length) {
      // None of the joined lines has English of its own; the sentence may sit on a later line.
      const holder = joined.at(-1)?.tggspCoveredByLineId;
      const onScreen = holder ? (shownAs.get(holder) ?? holder) : undefined;
      return onScreen && onScreen !== line.id ? { ...line, tggspCoveredByLineId: onScreen } : line;
    }
    return {
      ...line,
      tggspTranslation: english.join(" "),
      tggspTranslationPa: panjabi.length ? panjabi.join(" ") : line.tggspTranslationPa,
      tggspTranslationScope: "line" as const,
      tggspCoveredByLineId: undefined,
      tggspLabel: joined.find((member) => member?.tggspLabel)?.tggspLabel ?? line.tggspLabel,
      tggspTerms: terms,
    };
  });
}

/**
 * Whether a Bani from the Banis list and one of The Guru Granth Sahib Project's compositions are
 * the same text, so that the Project's introduction to the composition belongs on the Bani.
 * `shared` is the number of lines they have in common. True when the Bani holds nearly all of the
 * composition (Asa Di Var, which adds the Chhants), or lies nearly wholly inside it (one of two
 * Karhale). False for a Bani that only borrows a few lines of a large composition.
 */
export function sameComposition(shared: number, baniLines: number, collectionLines: number): boolean {
  if (shared <= 0 || baniLines <= 0 || collectionLines <= 0) return false;
  const ofBani = shared / baniLines;
  const ofCollection = shared / collectionLines;
  return (ofCollection >= 0.9 && ofBani >= 0.5) || (ofBani >= 0.9 && ofCollection >= 0.4);
}
