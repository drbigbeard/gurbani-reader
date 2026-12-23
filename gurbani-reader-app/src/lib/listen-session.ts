// One listen, from the tap to the answer. The screens only draw what this reports.
//
// The rules (owner's rulings, 6 December 2026):
//  - one short listen of about 15 seconds;
//  - it carries on only while the match is not strong, looking again every 5 seconds;
//  - it stops at 30 seconds whatever happens (enforced on the phone side as well);
//  - a spoken line ends by itself shortly after the speaker stops;
//  - only recognised words reach this file. Detailed reports require a device-local opt-in.

import { Capacitor } from '@capacitor/core';
import { corpusGateway } from './gateway';
import { defaultSearchFilters } from './filters';
import { locateLine, wordsHeardIn, type HeardVerdict } from './heard-match';
import { sharedRows, offerForHeard } from './listen-flow';
import {
  PROOF_CAP_MS,
  PROOF_FIRST_MS,
  PROOF_RECHECK_MS,
  segmentsSoFar,
  summariseAndroidEvents,
  type IosListen,
  type ProofEvent,
  type ProofReport,
} from './listen-proof';
import { APP_VERSION } from './feedback';
import { scoreSearchCandidate } from './search-core';
import { formatListenTrace, transcriptsFromSegments } from './voice-routing';
import {
  activeVoiceRoute,
  androidListenWithLog,
  lastListenSteps,
  listenForSearch,
  resetVoiceRoutes,
  stopVoiceSearch,
} from './voice-search';
import type { CorpusSearchResult } from '../types';

/** After words have been heard and then nothing new for this long, the match is looked at. */
export const QUIET_CHECK_MS = 2_500;
/** After words have been heard and then nothing new for this long, listening ends by itself. */
export const QUIET_END_MS = 8_000;
/** "Find the line again" listens for no longer than this. */
export const AGAIN_CAP_MS = 8_000;
const KEEP_REPORTS = 30;
const REPORT_KEY = 'shabad-sojhi:stage0-listening-reports:v1';

export interface ListenCandidate {
  textUnitId: string;
  lineId: string | null;
  gurmukhi: string;
  transliteration: string;
  english: string;
  where: string;
  /** 0 to 1: the share of searches that found this Shabad, for the strength bar. */
  strength: number;
  verdict: HeardVerdict;
}

export type ListenPhase = 'listening' | 'closer' | 'found' | 'choices' | 'nothing' | 'problem';

export interface ListenView {
  phase: ListenPhase;
  candidates: ListenCandidate[];
  /** The recogniser's best version of what it heard, shown small and correctable. */
  heard: string;
  problem: string;
  /** Why it failed, as the phone side named it (see listen-flow.ts). */
  problemCode?: string;
}

export interface ListenHandle {
  stop: () => void;
  done: Promise<ListenView>;
}

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

export function listenPlatform(): 'android' | 'ios' | 'web' {
  const platform = Capacitor.getPlatform();
  return platform === 'android' || platform === 'ios' ? platform : 'web';
}

/** The plain statement of where the sound goes, shown on the listening screen itself. */
export function whereTheSoundGoes(platform = listenPlatform()): string {
  // Which speech service runs is the phone's choice (it is named in the listening report), and
  // it may use the internet: nothing here promises that the sound stays on the phone.
  if (platform === 'android')
    return 'The sound is turned into words by this phone’s own speech service, which may use the internet. Shabad Sojhi keeps no recording.';
  if (platform === 'ios')
    return 'The sound is sent to the Shabad Sojhi speech service, which uses Google Cloud to turn it into words. No recording is kept.';
  return 'This preview has no microphone. On a phone the sound is turned into words and no recording is kept.';
}

export interface Matched {
  verdict: HeardVerdict;
  candidates: ListenCandidate[];
}

/** Finds the Shabads for what was heard. Results are always lines from the reading database. */
export async function matchHeard(transcripts: string[]): Promise<Matched> {
  const offer = await offerForHeard<CorpusSearchResult>(
    transcripts,
    async query =>
      (await corpusGateway.searchCorpus(query, defaultSearchFilters, 20, 'auto', { heard: true })).results,
    undefined, async ids=>sharedRows(await corpusGateway.linesByIds(ids)),
  );
  const verdict = offer.verdict;
  const shown: ListenCandidate[] = offer.rows.map(({ found: row, verdict: rowVerdict, strength }) => ({
    textUnitId: row.textUnitId,
    lineId: row.best.lineId,
    gurmukhi: row.best.gurmukhi,
    transliteration: row.best.transliteration,
    english: row.best.english,
    where: row.best.subtitle,
    strength,
    verdict: rowVerdict,
  }));
  // The meaning and the place of each line, read from the database like the line itself.
  const details = await corpusGateway.lineSummaries?.(shown.map(row => row.lineId ?? '')).catch(() => undefined);
  for (const row of shown) {
    const detail = row.lineId ? details?.get(row.lineId) : undefined;
    if (!detail) continue;
    row.english = row.english || detail.english;
    row.where = placeOf(detail);
  }
  return { verdict, candidates: shown };
}

/** "Ang 44 · Siree Raag · Guru Arjan Dev Ji", naming the source when it is not Guru Granth Sahib. */
export function placeOf(line: { sourceWorkId: string; ang: number; raag: string; contributorName: string }): string {
  const source = line.sourceWorkId === 'source:B' ? 'Vaaran Bhai Gurdas' : line.sourceWorkId === 'source:D' ? 'Dasam Bani' : '';
  const place = line.sourceWorkId === 'source:B' ? `Vaar ${line.ang}` : line.ang ? `Ang ${line.ang}` : '';
  const raag = line.raag && !/^(unclassified|no raag|vaaran|dasam granth)$/iu.test(line.raag) ? line.raag : '';
  return [source, place, raag, line.contributorName].filter(Boolean).join(' · ');
}

function blankReport(platform: string, kind: string): ProofReport {
  return {
    id: crypto.randomUUID(),
    startedAt: new Date().toISOString(),
    build: `${APP_VERSION}, ${kind}`,
    platform: platform === 'android' ? 'Android' : platform === 'ios' ? 'iPhone' : 'Preview (no microphone)',
    device: navigator.userAgent.replace(/^Mozilla\/5\.0 \(([^)]*)\).*$/u, '$1'),
    checks: [],
    heard: [],
    candidates: [],
    failure: '',
  };
}

export function loadListenReports(): ProofReport[] {
  try {
    const stored = JSON.parse(localStorage.getItem(REPORT_KEY) ?? '[]') as ProofReport[];
    return Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }
}

// Device-local consent is deliberately excluded from portable backups.
let reportGeneration = 0;
export function listeningOption(key: 'mute' | 'reports'): boolean {
  // Owner's ruling, 23 December 2026: the phone is always quietened while it listens. Not a choice.
  if (key === 'mute') return true;
  try { return localStorage.getItem('sojhi:listen:' + key) === 'yes'; } catch { return false; }
}
export function setListeningOption(key: 'mute' | 'reports', enabled: boolean): boolean {
  if (key === 'reports') reportGeneration++;
  try {
    const name = 'sojhi:listen:' + key;
    if (enabled) localStorage.setItem(name, 'yes'); else localStorage.removeItem(name);
    return listeningOption(key) === enabled;
  } catch { return false; }
}
export function saveListenReports(reports: ProofReport[]): boolean {
  if (!reports.length) reportGeneration++;
  try {
    const value = reports.length ? JSON.stringify(reports.slice(0, KEEP_REPORTS)) : null;
    if (value === null) localStorage.removeItem(REPORT_KEY);
    else localStorage.setItem(REPORT_KEY, value);
    return localStorage.getItem(REPORT_KEY) === value;
  } catch { return false; }
}

function keepReport(report: ProofReport, matched: Matched): void {
  report.candidates = matched.candidates.map(row => ({
    textUnitId: row.textUnitId,
    lineId: row.lineId,
    gurmukhi: row.gurmukhi,
    subtitle: row.where,
    verdict: row.verdict,
    windows: Math.round(row.strength * 100),
    windowsSearched: 100,
  }));
  saveListenReports([report, ...loadListenReports().filter(row => row.id !== report.id)]);
}

function finalView(matched: Matched, heard: string[], problem: string, problemCode = ''): ListenView {
  const phase: ListenPhase = problem && !matched.candidates.length
    ? 'problem'
    : matched.verdict === 'strong'
      ? 'found'
      : matched.candidates.length
        ? 'choices'
        : 'nothing';
  return { phase, candidates: matched.candidates, heard: heard[0] ?? '', problem, problemCode: phase === 'problem' ? problemCode || 'FAILED' : '' };
}

/**
 * Listens once and finds the Shabad. `previewHeard` stands in for the microphone in the
 * browser preview, which has none.
 */
export function startListen(
  onView: (view: ListenView) => void,
  previewHeard: string[] = [],
): ListenHandle {
  const platform = listenPlatform();
  let stopAsked = false;
  const stop = () => {
    stopAsked = true;
    void stopVoiceSearch();
  };
  const generation = listeningOption('reports') ? reportGeneration : -1;
  const report = blankReport(platform, 'one listen');
  let failureCode = '';
  let latest: Matched = { verdict: 'nothing', candidates: [] };
  const show = (phase: ListenPhase, heard: string[]) =>
    onView({ phase, candidates: latest.candidates, heard: heard[0] ?? '', problem: '' });

  const android = async (): Promise<string[]> => {
    const events: ProofEvent[] = [];
    const startedAt = Date.now();
    let finished = false;
    // A second lock on the 30-second limit, in case the phone side does not stop by itself.
    const safety = setTimeout(() => void stopVoiceSearch(), PROOF_CAP_MS + 500);
    const session = androidListenWithLog(PROOF_CAP_MS, event => {
      if (event.type !== 'level') events.push(event);
    }, listeningOption('mute'),()=>stopAsked).finally(() => { finished = true; clearTimeout(safety); });
    const watcher = (async () => {
      let lastText = '';
      let lastChangeAt = startedAt;
      let checkedText = '';
      let nextScheduled = PROOF_FIRST_MS;
      while (!finished && !stopAsked) {
        await wait(200);
        const now = Date.now();
        const elapsed = now - startedAt;
        const heard = transcriptsFromSegments(segmentsSoFar(events));
        const text = heard.join('|');
        if (text !== lastText) { lastText = text; lastChangeAt = now; }
        const quiet = text ? now - lastChangeAt : 0;
        const scheduled = elapsed >= nextScheduled;
        const settled = Boolean(text) && text !== checkedText && quiet >= QUIET_CHECK_MS;
        if (scheduled || settled) {
          if (scheduled) nextScheduled += PROOF_RECHECK_MS;
          checkedText = text;
          latest = await matchHeard(heard);
          if (finished || stopAsked) return;
          report.checks.push({ atMs: Date.now() - startedAt, verdict: latest.verdict, top: latest.candidates[0]?.gurmukhi ?? '' });
          if (latest.verdict === 'strong') { await stopVoiceSearch(); return; }
          if (latest.candidates.length) show('closer', heard);
        }
        // The speaker has stopped: a spoken line ends by itself.
        if (text && text === checkedText && quiet >= QUIET_END_MS) { await stopVoiceSearch(); return; }
      }
    })();
    const result = await session;
    clearTimeout(safety);
    await watcher;
    report.android = summariseAndroidEvents(events);
    report.failure = result.failure;
    failureCode = result.code;
    const fromEvents = transcriptsFromSegments(segmentsSoFar(events));
    const fromResult = transcriptsFromSegments(result.segments);
    return fromResult.length ? fromResult : fromEvents;
  };

  const ios = async (): Promise<string[]> => {
    report.ios = [];
    let used = 0;
    const parts: string[][] = [];
    let heard: string[] = [];
    while (used < PROOF_CAP_MS && !stopAsked) {
      const length = Math.min(PROOF_FIRST_MS, PROOF_CAP_MS - used);
      const listen: IosListen = { steps: [], stepsText: '', heard: [], error: '', route: '' };
      resetVoiceRoutes();
      try {
        listen.heard = await listenForSearch('pa-IN', { maxDurationMs: length, source: 'nearby-audio' });
        listen.route = activeVoiceRoute();
      } catch (reason) {
        listen.error = reason instanceof Error ? reason.message : String(reason);
      }
      listen.steps = lastListenSteps();
      listen.stepsText = formatListenTrace(lastListenSteps());
      report.ios.push(listen);
      used += length;
      if (listen.heard.length) parts.push(listen.heard);
      // A step that failed outright is the finding: listening again would only repeat it.
      const brokenStep = listen.steps.some(step => !step.ok && step.step !== 'reply');
      if (brokenStep || (listen.error && !listen.steps.length)) { report.failure = listen.error; break; }
      heard = transcriptsFromSegments(parts);
      latest = await matchHeard(heard);
      report.checks.push({ atMs: used, verdict: latest.verdict, top: latest.candidates[0]?.gurmukhi ?? '' });
      if (latest.verdict === 'strong' || stopAsked) break;
      if (used < PROOF_CAP_MS) show('closer', heard);
    }
    return heard;
  };

  const preview = async (): Promise<string[]> => {
    for (let waited = 0; waited < 2_400 && !stopAsked; waited += 200) await wait(200);
    // The browser preview can stand in for each kind of failure: #problem=OFFLINE and so on.
    const staged = /problem=([A-Z_]+)/u.exec(globalThis.location?.hash ?? '');
    if (staged) { report.failure = 'Staged in the preview.'; failureCode = staged[1]; return []; }
    if (!previewHeard.length) { report.failure = 'This preview has no microphone.'; failureCode = 'PREVIEW'; return []; }
    latest = await matchHeard(previewHeard);
    if (latest.verdict !== 'strong' && !stopAsked) {
      show('closer', previewHeard);
      for (let waited = 0; waited < 2_400 && !stopAsked; waited += 200) await wait(200);
    }
    return previewHeard;
  };

  const done = (async (): Promise<ListenView> => {
    let heard: string[] = [];
    try {
      heard = platform === 'android' ? await android() : platform === 'ios' ? await ios() : await preview();
      report.heard = heard;
      latest = await matchHeard(heard);
    } catch (reason) {
      report.failure = reason instanceof Error ? reason.message : String(reason);
    } finally {
      await stopVoiceSearch().catch(() => undefined);
      if (generation === reportGeneration && listeningOption('reports')) keepReport(report, latest);
    }
    // Stopped by the reader before anything was heard: that is not a fault of the phone.
    if (stopAsked && !heard.length && failureCode === 'INTERRUPTED') { report.failure = ''; failureCode = ''; }
    return finalView(latest, heard, report.failure, failureCode);
  })();
  return { stop, done };
}

export interface AgainLine {
  id: string;
  gurmukhi: string;
  transliteration: string;
}

/** "Find the line again": a few seconds of listening, matched only against the open Shabad. */
export function startFindLineAgain(lines: AgainLine[], previewHeard: string[] = []): { stop: () => void; done: Promise<string | null> } {
  const platform = listenPlatform();
  let stopAsked = false;
  const stop = () => { stopAsked = true; void stopVoiceSearch(); };
  const locate = (heard: string[]) =>
    locateLine(heard, lines, (query, line) => scoreSearchCandidate(query, line.gurmukhi, line.transliteration, true).score)?.id ?? null;
  const done = (async (): Promise<string | null> => {
    try {
      if (platform === 'android') {
        const events: ProofEvent[] = [];
        let finished = false;
        let found: string | null = null;
        const safety = setTimeout(() => void stopVoiceSearch(), AGAIN_CAP_MS + 500);
        const session = androidListenWithLog(AGAIN_CAP_MS, event => {
          if (event.type !== 'level') events.push(event);
        }, listeningOption('mute'),()=>stopAsked).finally(() => { finished = true; clearTimeout(safety); });
        const watcher = (async () => {
          let checked = '';
          while (!finished && !stopAsked) {
            await wait(400);
            const heard = transcriptsFromSegments(segmentsSoFar(events));
            const text = heard.join('|');
            if (!text || text === checked) continue;
            checked = text;
            // Four words are enough to tell one line of a Shabad from another.
            if (wordsHeardIn(heard) < 4) continue;
            found = locate(heard);
            if (found) { await stopVoiceSearch(); return; }
          }
        })();
        const result = await session;
        clearTimeout(safety);
        await watcher;
        const heard = transcriptsFromSegments(result.segments.length ? result.segments : segmentsSoFar(events));
        return locate(heard) ?? found;
      }
      if (platform === 'ios') {
        const heard = await listenForSearch('pa-IN', { maxDurationMs: 6_000, source: 'nearby-audio' });
        return locate(heard);
      }
      await wait(1_800);
      return previewHeard.length ? locate(previewHeard) : null;
    } catch {
      return null;
    } finally {
      await stopVoiceSearch().catch(() => undefined);
    }
  })();
  return { stop, done };
}
