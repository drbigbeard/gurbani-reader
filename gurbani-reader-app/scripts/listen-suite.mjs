// Listening test bench (Preview 5). It measures the steps AFTER recognition only: given the
// words a recogniser might hand over, which Shabad and line does the app offer, and would it
// open one by itself? No sound is involved, so this proves nothing about the recogniser.
//
//   node scripts/listen-suite.mjs <out-folder> [--app <app-folder>] [--per 30] [--shared-opens]
//
// Every case is made from a line held in the reading database (by its id) and a mechanical
// change of the kind a recogniser makes; nothing here is composed. The expected Shabad and
// line are read from the database, not from the search being tested. Lines are split into a
// "tuning" half and a "final" half by their id, so a later change can be tuned on one half
// and judged on the other.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const flag = name => { const at = args.indexOf(name); return at >= 0 ? args[at + 1] : undefined; };
const here = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const app = resolve(flag('--app') ?? here);
const out = resolve(args[0] && !args[0].startsWith('--') ? args[0] : resolve(here, '../working/preview5/listening'));
const per = Number(flag('--per') ?? 30);
// --shared-opens: run as it was before the owner's ruling of 23 December 2026 (a line standing in several Shabads opened one of them by itself).
const sharedChooses = args.includes('--shared-opens') ? false : undefined;
mkdirSync(out, { recursive: true });

const { openGateway } = await import(pathToFileURL(resolve(here, 'scripts/lib/node-gateway.mjs')).href);
// The gateway and the matching rules are loaded from the app folder under test.
process.chdir(app);
const { gateway, db, close } = await openGateway(process.env.GURBANI_DB ?? resolve(here, 'public/assets/databases/gurbani_reader_v18SQLite.db'));
const load = path => import(pathToFileURL(resolve(app, path)).href);
const filters = (await load('src/lib/filters.ts')).defaultSearchFilters;
const search = async query => (await gateway.searchCorpus(query, filters, 20, 'auto', { heard: true })).results;
let offerForHeard, sharedRows;
try { ({ offerForHeard, sharedRows } = await load('src/lib/listen-flow.ts')); } catch { /* an earlier preview: the same steps, as its listening screen ran them */ }
if (!offerForHeard) {
  const { heardVerdict, identifyHeard, wordsHeardIn } = await load('src/lib/heard-match.ts');
  offerForHeard = async transcripts => {
    const heard = transcripts.filter(Boolean);
    if (!heard.length) return { verdict: 'nothing', rows: [] };
    const ranked = await identifyHeard(heard, search, 5);
    const verdict = heardVerdict(ranked, wordsHeardIn(heard));
    const seen = new Set(); const rows = [];
    for (const [index, found] of ranked.entries()) {
      const key = found.best.gurmukhi.replace(/[\s॥੦-੯]+/gu, '');
      if (seen.has(key)) continue; seen.add(key);
      rows.push({ found, verdict: index === 0 ? verdict : 'possible' });
    }
    return { verdict, rows: rows.slice(0, 3) };
  };
}

// ---- The lines the cases are made from -----------------------------------------------------
const words = text => text.replace(/[॥।੦-੯\d]+/gu, ' ').replace(/\s+/gu, ' ').trim().split(' ').filter(Boolean);
const lines = db.prepare(`
  SELECT l.id, l.text_unit_id AS unit, l.gurmukhi, l.ang, l.line_order AS pos
  FROM canonical_line l JOIN display_line d ON d.id = l.id
  WHERE l.source_work_id = 'source:G' AND d.role = 'text'
  ORDER BY l.ang, l.line_order, l.id`).all().filter(row => words(row.gurmukhi).length >= 5);
const number = id => Number(id.split(':').pop());
// How often the same words stand in the text, and in how many Shabads.
const sameWords = new Map();
for (const row of lines) { const key = words(row.gurmukhi).join(' '); const held = sameWords.get(key) ?? []; held.push(row); sameWords.set(key, held); }
const unique = lines.filter(row => sameWords.get(words(row.gurmukhi).join(' ')).length === 1);
const pickSpread = (rows, count, offset) => { const step = Math.floor(rows.length / count); return Array.from({ length: count }, (_, i) => rows[(i * step + offset) % rows.length]); };
const half = row => (number(row.id) % 2 ? 'final' : 'tuning');
const byId = new Map(lines.map(row => [row.id, row]));
const nextLine = row => { const at = lines.indexOf(row); const next = lines[at + 1]; return next && next.unit === row.unit ? next : null; };

// ---- Mechanical changes of the kind a recogniser makes ---------------------------------------
// Present-day Punjabi does not write the closing sihari and aunkar of Gurbani spelling.
const modern = text => words(text).map(word => word.replace(/[ਿੁ]$/u, '')).join(' ');
const plain = text => words(text).join(' ');
const UNRELATED = ['ਅੱਜ ਮੌਸਮ ਬਹੁਤ ਵਧੀਆ ਹੈ ਅਤੇ ਅਸੀਂ ਬਾਜ਼ਾਰ ਜਾ ਰਹੇ ਹਾਂ', 'ਕਿਰਪਾ ਕਰਕੇ ਆਪਣੇ ਫ਼ੋਨ ਬੰਦ ਕਰ ਲਵੋ ਜੀ', 'ਲੰਗਰ ਹਾਲ ਖੱਬੇ ਪਾਸੇ ਹੈ ਅਤੇ ਜੋੜੇ ਘਰ ਸੱਜੇ ਪਾਸੇ', 'please switch off your mobile phones before entering the hall',
  'the next programme will begin at six in the evening', 'ਬੱਚਿਆਂ ਦੀ ਕਲਾਸ ਐਤਵਾਰ ਸਵੇਰੇ ਦਸ ਵਜੇ ਹੋਵੇਗੀ', 'ਗੱਡੀ ਪਾਰਕਿੰਗ ਵਿੱਚ ਗਲਤ ਖੜ੍ਹੀ ਹੈ ਉਸ ਨੂੰ ਹਟਾ ਲਵੋ', 'testing one two three testing', 'ਚਾਹ ਪੀ ਲਓ ਫਿਰ ਚੱਲਦੇ ਹਾਂ', 'what time does the bus leave tomorrow morning'];

const cases = [];
const add = (kind, row, transcripts, expect) => cases.push({ kind, half: row ? half(row) : 'both', lineId: row?.id ?? '', unit: row?.unit ?? '', transcripts, expect });
for (const row of pickSpread(unique, per, 11)) add('spoken clean, one line', row, [plain(row.gurmukhi)], 'open');
for (const row of pickSpread(unique, per, 37)) add('recogniser spelling, one line', row, [modern(row.gurmukhi)], 'open');
for (const row of pickSpread(unique, per, 53).filter(nextLine)) add('two lines running', row, [`${modern(row.gurmukhi)} ${modern(nextLine(row).gurmukhi)}`], 'open');
for (const row of pickSpread(unique, per, 71)) { const said = modern(row.gurmukhi); add('a line sung three times', row, [`${said} ${said} ${said}`], 'open'); }
for (const row of pickSpread(unique.filter(line => words(line.gurmukhi).length >= 7), per, 89)) add('joined part-way through a line', row, [words(modern(row.gurmukhi)).slice(2).join(' ')], 'offer');
for (const [index, row] of pickSpread(unique.filter(line => words(line.gurmukhi).length >= 7), per, 97).entries()) {
  const kept = words(modern(row.gurmukhi)).filter((_, at) => at % 4 !== 2);
  kept.splice(2, 0, words(UNRELATED[index % 3])[1]);
  add('noisy: a word in four lost, a stray word added', row, [kept.join(' ')], 'offer');
}
// The same words in more than one Shabad: no single Shabad can be right, so none may open by itself.
const shared = [...sameWords.values()].filter(rows => new Set(rows.map(row => row.unit)).size > 1);
for (const rows of pickSpread(shared, Math.min(per, shared.length), 3)) add('the same line stands in several Shabads', rows[0], [modern(rows[0].gurmukhi)], 'choose:' + [...new Set(rows.map(row => row.unit))].join(','));
// Only the opening words, where other Shabads open the same way.
const openings = new Map();
for (const row of lines) { const key = words(row.gurmukhi).slice(0, 3).join(' '); const held = openings.get(key) ?? new Set(); held.add(row.unit); openings.set(key, held); }
const similar = unique.filter(row => (openings.get(words(row.gurmukhi).slice(0, 3).join(' '))?.size ?? 0) >= 4);
for (const row of pickSpread(similar, Math.min(per, similar.length), 5)) add('only three opening words, shared by other Shabads', row, [words(modern(row.gurmukhi)).slice(0, 3).join(' ')], 'no-open');
add('silence', null, [], 'nothing');
add('silence', null, [''], 'nothing');
for (const said of UNRELATED) add('speech that is not Gurbani', null, [said], 'no-open');

// ---- Run -----------------------------------------------------------------------------------------
const results = [];
for (const item of cases) {
  const started = performance.now();
  const offer = await offerForHeard(item.transcripts, search, sharedChooses, async ids=>sharedRows(await gateway.linesByIds(ids)));
  const ms = Math.round(performance.now() - started);
  const offered = offer.rows.map(row => ({ unit: row.found.textUnitId, line: row.found.best.lineId }));
  const units = item.expect.startsWith('choose:') ? item.expect.slice(7).split(',') : item.unit ? [item.unit] : [];
  const opened = offer.verdict === 'strong' && offered[0] ? offered[0].unit : '';
  results.push({
    ...item, ms, verdict: offer.verdict, offered,
    firstRight: Boolean(offered[0] && units.includes(offered[0].unit)),
    inThree: offered.slice(0,3).some(row => units.includes(row.unit)),
    lineRight: Boolean(item.lineId && offered.some(row => row.line === item.lineId)),
    opened,
    falseOpen: Boolean(opened) && (item.expect === 'no-open' || item.expect === 'nothing' || item.expect.startsWith('choose:') || !units.includes(opened)),
    abstained: !offered.length,
  });
}
close();

// ---- Report --------------------------------------------------------------------------------------
const median = values => { const sorted = [...values].sort((a, b) => a - b); return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0; };
const slow = values => { const sorted = [...values].sort((a, b) => a - b); return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0; };
const table = rows => {
  const kinds = [...new Set(rows.map(row => row.kind))];
  return kinds.map(kind => {
    const set = rows.filter(row => row.kind === kind);
    const positive = set[0].expect === 'open' || set[0].expect === 'offer' || set[0].expect.startsWith('choose:');
    return { kind, cases: set.length, firstRight: positive ? set.filter(row => row.firstRight).length : '', inThree: positive ? set.filter(row => row.inThree).length : '',
      lineRight: positive ? set.filter(row => row.lineRight).length : '', openedByItself: set.filter(row => row.opened).length, falseOpenings: set.filter(row => row.falseOpen).length,
      nothingOffered: set.filter(row => row.abstained).length, medianMs: median(set.map(row => row.ms)), slowMs: slow(set.map(row => row.ms)) };
  });
};
const tsv = rows => ['kind\tcases\tright Shabad first\tright Shabad in first three\tright line offered\topened by itself\tfalse openings\tnothing offered\tmedian ms\tslow (95th) ms',
  ...table(rows).map(row => Object.values(row).join('\t'))].join('\n') + '\n';
writeFileSync(resolve(out, 'summary-all.tsv'), tsv(results));
writeFileSync(resolve(out, 'summary-tuning-half.tsv'), tsv(results.filter(row => row.half !== 'final')));
writeFileSync(resolve(out, 'summary-final-half.tsv'), tsv(results.filter(row => row.half !== 'tuning')));
writeFileSync(resolve(out, 'cases.tsv'), ['kind\thalf\tline id\texpected Shabad\texpect\twords handed over\tverdict\toffered (Shabad@line)\tright first\tin three\tright line\topened by itself\tfalse opening\tms',
  ...results.map(row => [row.kind, row.half, row.lineId, row.unit, row.expect, row.transcripts.join(' | '), row.verdict, row.offered.map(o => `${o.unit}@${o.line}`).join(' ; '), row.firstRight, row.inThree, row.lineRight, row.opened, row.falseOpen, row.ms].join('\t'))].join('\n') + '\n');
console.log(tsv(results));
console.log(`cases: ${results.length}; false openings: ${results.filter(row => row.falseOpen).length}; written to ${out}`);
void byId;
