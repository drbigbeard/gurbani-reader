// Finds a piece of Gurbani, as TGGSP prints it, in the canonical Guru Granth Sahib text.
//
// TGGSP's reference text differs from the canonical text in small ways: two lines printed as
// one, a different sign for a half letter, a stray space or note mark. The first import asked
// for a letter-for-letter match and silently dropped every passage that did not give one.
// This looks for the closest run of canonical lines instead, says how close it is, and leaves
// the decision to accept it to the caller. It never guesses silently.
const STRIP = /[​-‍﻿ \s।॥|੦-੯0-9.,:;'"‘’“”()\[\]\-–—*]/gu;
/** Letters and vowel signs only. The half-letter signs are left out: the two sources differ in which they use and where. */
export const letters = value => String(value ?? '').normalize('NFC').replace(/[੍ੑ]/gu, '').replace(STRIP, '');

/** Plain Gurmukhi lines of a provider record, without tags, entities or the source citation. */
export function providerGurmukhi(content) {
  return String(content ?? '').replace(/&nbsp;/giu, ' ').replace(/&amp;/giu, '&').replace(/&lt;/giu, '<').replace(/&gt;/giu, '>')
    .replace(/&#39;/giu, "'").replace(/&quot;/giu, '"')
    .replace(/<bani:[^>]*>/giu, '').replace(/<br\s*\/?\s*>/giu, '\n').replace(/<[^>]+>/gu, '')
    .split(/\r?\n/gu)
    // The citation TGGSP prints after the verse ("-ਗੁਰੂ ਗ੍ਰੰਥ ਸਾਹਿਬ ੧੩੮੧"), on its own line or at the end of the last one.
    .map(line => line.replace(/[-–—]?\s*ਗੁਰੂ\s*ਗ੍?ਰੰਥ\s*ਸਾਹਿਬ.*$/u, '').replace(/\s+/gu, ' ').trim())
    // An editor's note such as "ਧਰਮਰਾਇ ਤੇ ਧੂਮਾਧਾਮ = ..." is not Gurbani.
    .filter(line => line && /[਀-੿]/u.test(line) && !line.includes('='));
}

const GRAM = 6;
export function buildIndex(lines) {
  // lines: canonical lines in reading order ({ id, textUnitId, ang, gurmukhi }).
  let stream = '';
  const spans = [];
  for (const line of lines) {
    const key = letters(line.gurmukhi);
    if (!key) continue;
    spans.push({ line, start: stream.length, end: stream.length + key.length });
    stream += key;
  }
  const grams = new Map();
  for (let at = 0; at + GRAM <= stream.length; at += 1) {
    const gram = stream.slice(at, at + GRAM);
    const list = grams.get(gram);
    if (list) list.push(at); else grams.set(gram, [at]);
  }
  const starts = spans.map(span => span.start);
  const spanAt = position => {
    let low = 0, high = starts.length - 1;
    while (low < high) { const mid = (low + high + 1) >> 1; if (starts[mid] <= position) low = mid; else high = mid - 1; }
    return low;
  };
  return { stream, spans, grams, spanAt };
}

/** Best place for `wanted` inside `text` (wanted whole, text in part). Returns { start, end, distance }. */
function fit(wanted, text) {
  const m = wanted.length, n = text.length;
  let previous = new Int32Array(n + 1), current = new Int32Array(n + 1);
  let previousStart = new Int32Array(n + 1), currentStart = new Int32Array(n + 1);
  for (let j = 0; j <= n; j += 1) previousStart[j] = j;
  for (let i = 1; i <= m; i += 1) {
    current[0] = i; currentStart[0] = 0;
    const letter = wanted.charCodeAt(i - 1);
    for (let j = 1; j <= n; j += 1) {
      let best = previous[j - 1] + (letter === text.charCodeAt(j - 1) ? 0 : 1), from = previousStart[j - 1];
      if (previous[j] + 1 < best) { best = previous[j] + 1; from = previousStart[j]; }
      if (current[j - 1] + 1 < best) { best = current[j - 1] + 1; from = currentStart[j - 1]; }
      current[j] = best; currentStart[j] = from;
    }
    [previous, current] = [current, previous];
    [previousStart, currentStart] = [currentStart, previousStart];
  }
  let end = 0;
  for (let j = 1; j <= n; j += 1) if (previous[j] < previous[end]) end = j;
  return { start: previousStart[end], end, distance: previous[end] };
}

/**
 * Every place the text could sit, best first. Each: { similarity (0 to 1), lines (canonical lines
 * covered, in order), startsOnLine, endsOnLine, firstAng }.
 */
export function locate(index, gurmukhiLines, { limit = 4 } = {}) {
  const wanted = letters(gurmukhiLines.join(''));
  if (wanted.length < 8) return [];
  const votes = new Map();
  const step = Math.max(1, Math.floor(wanted.length / 120));
  let sampled = 0;
  for (let offset = 0; offset + GRAM <= wanted.length; offset += step) {
    sampled += 1;
    const places = index.grams.get(wanted.slice(offset, offset + GRAM));
    if (!places || places.length > 400) continue;
    for (const place of places) {
      const bucket = Math.round((place - offset) / 48);
      votes.set(bucket, (votes.get(bucket) ?? 0) + 1);
    }
  }
  const ranked = [...votes].map(([bucket, count]) => [bucket, count + (votes.get(bucket - 1) ?? 0) + (votes.get(bucket + 1) ?? 0)])
    .sort((a, b) => b[1] - a[1]);
  const need = Math.max(2, Math.floor(sampled * 0.12));
  const found = [];
  for (const [bucket, count] of ranked) {
    if (count < need || found.length >= limit * 3) break;
    const guess = bucket * 48;
    const slack = 120 + Math.floor(wanted.length * 0.15);
    const from = Math.max(0, guess - slack), to = Math.min(index.stream.length, guess + wanted.length + slack);
    const hit = fit(wanted, index.stream.slice(from, to));
    const start = from + hit.start, end = from + hit.end;
    const first = index.spanAt(start), last = index.spanAt(Math.max(start, end - 1));
    const lines = [];
    for (let at = first; at <= last; at += 1) {
      const span = index.spans[at];
      const overlap = Math.min(end, span.end) - Math.max(start, span.start);
      if (overlap * 2 >= span.end - span.start) lines.push(span.line);
    }
    if (!lines.length) continue;
    if (found.some(hit => hit.lines[0] === lines[0] || hit.lines.at(-1) === lines.at(-1))) continue;   // the same place, reached from a neighbouring guess
    found.push({ guess, similarity: 1 - hit.distance / wanted.length, lines, firstAng: lines[0].ang,
      startsOnLine: Math.abs(index.spans[first].start - start) <= 2 || lines[0] !== index.spans[first].line,
      endsOnLine: Math.abs(index.spans[last].end - end) <= 2 || lines.at(-1) !== index.spans[last].line,
      start, end });
  }
  return found.sort((a, b) => b.similarity - a.similarity).slice(0, limit);
}

/**
 * Places a whole set of passages. `items`: [{ key, group (keeps a composition's passages together),
 * text (Gurmukhi lines), expectedAng }] in reading order within each group. A short passage can sit,
 * word for word, in two places; it takes the place nearest the passages of its group that sit in one
 * place only. Returns a Map key -> { place (or null), similarity, alternatives, note }.
 */
export function locateAll(index, items, { accept = 0.75, within = 0.03 } = {}) {
  const found = items.map(item => {
    const places = locate(index, item.text, { limit: 6 });
    const best = places[0]?.similarity ?? 0;
    return { item, places, good: places.filter(place => place.similarity >= accept && place.similarity >= best - within) };
  });
  const anchors = new Map();
  found.forEach((entry, at) => { if (entry.good.length === 1) (anchors.get(entry.item.group) ?? anchors.set(entry.item.group, []).get(entry.item.group)).push({ at, start: entry.good[0].start }); });
  const result = new Map();
  found.forEach(({ item, places, good }, at) => {
    let place = good.length === 1 ? good[0] : null, note = '';
    if (good.length > 1) {
      const near = (anchors.get(item.group) ?? []).slice().sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))[0];
      const ranked = good.slice().sort((a, b) => near
        ? Math.abs(a.start - near.start) - Math.abs(b.start - near.start)
        : Math.abs(a.firstAng - (item.expectedAng || 0)) - Math.abs(b.firstAng - (item.expectedAng || 0)));
      place = ranked[0];
      note = `also found on Ang ${ranked.slice(1).map(other => other.firstAng).join(', ')}; this one is nearest the rest of the composition`;
    } else if (!place && places.length) note = `closest match is only ${Math.round(places[0].similarity * 100)}% alike (Ang ${places[0].firstAng})`;
    else if (!place) note = letters(item.text.join('')).length < 8 ? 'no Gurbani in the reference text' : 'not found in Guru Granth Sahib';
    result.set(item.key, { place, similarity: place?.similarity ?? 0, alternatives: Math.max(0, good.length - 1), note });
  });
  return result;
}
