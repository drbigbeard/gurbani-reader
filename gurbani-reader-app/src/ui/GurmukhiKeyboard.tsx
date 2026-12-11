// A Gurmukhi keyboard inside the app, for phones that have none set up. Letters are in the
// order of the Painti; the signs and the vowel letters follow.
const ROWS = [
  ['ੳ', 'ਅ', 'ੲ', 'ਸ', 'ਹ', 'ਕ', 'ਖ', 'ਗ', 'ਘ', 'ਙ'],
  ['ਚ', 'ਛ', 'ਜ', 'ਝ', 'ਞ', 'ਟ', 'ਠ', 'ਡ', 'ਢ', 'ਣ'],
  ['ਤ', 'ਥ', 'ਦ', 'ਧ', 'ਨ', 'ਪ', 'ਫ', 'ਬ', 'ਭ', 'ਮ'],
  ['ਯ', 'ਰ', 'ਲ', 'ਵ', 'ੜ', 'ਸ਼', 'ਖ਼', 'ਗ਼', 'ਜ਼', 'ਫ਼'],
  ['ਾ', 'ਿ', 'ੀ', 'ੁ', 'ੂ', 'ੇ', 'ੈ', 'ੋ', 'ੌ', 'ੰ'],
  ['ਂ', 'ੱ', '੍', 'ਆ', 'ਇ', 'ਈ', 'ਉ', 'ਊ', 'ਏ', 'ਐ'],
];
const LAST = ['ਓ', 'ਔ'];

export function GurmukhiKeyboard({ value, onChange, close }: { value: string; onChange: (value: string) => void; close: () => void }) {
  const add = (letter: string) => onChange(value + letter);
  const key = (letter: string) => (
    <button type="button" key={letter} lang="pa-Guru" onClick={() => add(letter)}>{letter}</button>
  );
  return (
    <section className="gkeys" aria-label="Gurmukhi keyboard">
      {ROWS.map((row, index) => <div className="gkrow" key={index}>{row.map(key)}</div>)}
      <div className="gkrow">
        {LAST.map(key)}
        <button type="button" className="wide" onClick={() => add(' ')}>Space</button>
        <button type="button" className="mid" aria-label="Delete the last letter" onClick={() => onChange([...value].slice(0, -1).join(''))}>Delete</button>
        <button type="button" className="mid" onClick={close}>Done</button>
      </div>
    </section>
  );
}
