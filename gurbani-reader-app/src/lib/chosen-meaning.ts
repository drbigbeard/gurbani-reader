// The meaning shown beside one line, by the reader's own choice in Aa: BaniDB's English, or the
// Guru Granth Sahib Project's in English, Panjabi or both. One rule for the heard Shabad, Found
// and the list of possibilities, so a line never changes its meaning between those screens.
// Nothing is translated here: each text is shown as its provider wrote it.

export interface MeaningLine {
  id: string;
  bdbTranslation?: string;
  tggspTranslation?: string;
  tggspTranslationPa?: string;
  tggspTranslationScope?: 'line' | 'passage' | 'none';
  tggspCoveredByLineId?: string;
  tggspPassageAnchorId?:string;
  tggspPassagePaElsewhere?:boolean;
}

export interface MeaningChoice { showMeaning?:boolean; translationSource: string; tggspLanguage: string }

/** The Project's English for this line, or BaniDB's where the Project has none of its own for it. */
export function projectEnglish(line: MeaningLine, all: readonly MeaningLine[]): string {
  if (line.tggspTranslation && line.tggspTranslationScope !== 'passage') return line.tggspTranslation;
  // One English sentence can cover this line and the next: it is held on the later line.
  if (line.tggspCoveredByLineId) {
    const holder = all.find(row => row.id === line.tggspCoveredByLineId);
    if (holder?.tggspTranslation) return holder.tggspTranslation;
  }
  return line.bdbTranslation ?? line.tggspTranslation ?? '';
}

export function chosenMeaning(line: MeaningLine, all: readonly MeaningLine[], choice: MeaningChoice): string {
  if (choice.showMeaning===false || choice.translationSource==='off')return '';
  if (choice.translationSource === 'banidb') return line.bdbTranslation ?? '';
  // Do not attach a neighbouring passage's Panjabi to an individual search hit.
  const pa=line.tggspTranslationPa || '';
  if (choice.tggspLanguage === 'panjabi') return pa;
  return [projectEnglish(line, all), choice.tggspLanguage === 'both' ? pa : ''].filter(Boolean).join(' ');
}

/** Identify each supplied meaning independently from the surrounding list. */
export function meaningSource(line:MeaningLine,all:readonly MeaningLine[],choice:MeaningChoice):string {
  if(choice.translationSource==='banidb')return 'BaniDB';
  if(choice.tggspLanguage==='panjabi')return 'SikhRI';
  if(line.tggspCoveredByLineId && all.some(l=>l.id===line.tggspCoveredByLineId&&l.tggspTranslation))return 'SikhRI · shared sentence';
  if(line.tggspTranslation && line.tggspTranslationScope!=='passage')return 'SikhRI';
  if(!line.bdbTranslation)return 'SikhRI · passage';
  return choice.tggspLanguage==='both'&&line.tggspTranslationPa?'BaniDB / SikhRI':'BaniDB';
}
