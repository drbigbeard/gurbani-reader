// Decides which translation a reading line shows. Pure, so the rules can be unit-tested.
//
// Rules:
//  1. BaniDB chosen: BaniDB only.
//  2. TGGSP chosen: TGGSP where it has text in the reader's chosen language(s).
//  3. A TGGSP passage translation is shown once, on the passage's last line.
//  4. One English sentence can cover two or more Gurbani lines: it is shown once, on the last
//     of them, and the lines above it show nothing of their own.
//  5. Never leave a gap: if English is wanted and TGGSP has none for this line, or the
//     passage translation sits on a line that is not on screen, BaniDB English is shown.

export interface PlanLine {
  id: string;
  tggspTranslation?: string;
  tggspTranslationPa?: string;
  tggspTranslationScope?: "line" | "passage" | "none";
  tggspPassageAnchorId?: string;
  tggspPassagePaElsewhere?: boolean;
  tggspCoveredByLineId?: string;
  bdbTranslation?: string;
}

export interface PlanPreferences {
  translationSource: string;
  tggspLanguage: string;
}

export interface TranslationPlan {
  /** TGGSP is the chosen source and has something for this line or its passage. */
  tggspChosen: boolean;
  /** The TGGSP block is drawn on this line. */
  tggspHere: boolean;
  /** The BaniDB block is drawn on this line. */
  baniDb: boolean;
}

export function translationPlan(
  line: PlanLine,
  preferences: PlanPreferences,
  visibleLineIds: ReadonlySet<string>,
): TranslationPlan {
  if (preferences.translationSource === "off") return { tggspChosen: false, tggspHere: false, baniDb: false };
  if (preferences.translationSource !== "tggsp") return { tggspChosen: false, tggspHere: false, baniDb: true };

  const wantsEnglish = preferences.tggspLanguage !== "panjabi";
  const wantsPanjabi = preferences.tggspLanguage !== "english";
  const english = Boolean(line.tggspTranslation);
  const panjabi = Boolean(line.tggspTranslationPa);
  const hasWanted = (wantsEnglish && english) || (wantsPanjabi && panjabi);
  const passageMember = line.tggspTranslationScope === "passage";
  const isAnchor = !passageMember || line.id === line.tggspPassageAnchorId;
  const anchorOnScreen = Boolean(line.tggspPassageAnchorId && visibleLineIds.has(line.tggspPassageAnchorId));

  const tggspHere = hasWanted && isAnchor;
  // Covered by a passage translation drawn on another line that the reader can see.
  const coveredElsewhere =
    (passageMember && !isAnchor && hasWanted && anchorOnScreen) ||
    (Boolean(line.tggspPassagePaElsewhere) && wantsPanjabi && anchorOnScreen);
  // Its English is the sentence shown on a later line that the reader can see.
  const sharesSentenceBelow = Boolean(
    line.tggspCoveredByLineId && line.tggspCoveredByLineId !== line.id && visibleLineIds.has(line.tggspCoveredByLineId),
  );
  if (sharesSentenceBelow && wantsEnglish)
    return { tggspChosen: true, tggspHere: wantsPanjabi && panjabi && isAnchor, baniDb: false };
  const englishGap = wantsEnglish && !english;
  const nothingShown = !tggspHere && !coveredElsewhere;
  return {
    tggspChosen: english || panjabi,
    tggspHere,
    baniDb: Boolean(line.bdbTranslation) && (englishGap || nothingShown),
  };
}
