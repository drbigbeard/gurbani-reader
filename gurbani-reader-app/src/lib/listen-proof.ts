// Stage 0 listening test: pure report logic. No platform calls live here, so the
// rules can be unit-tested without a phone.

/** The first decision point: one short listen. */
export const PROOF_FIRST_MS = 15_000;
/** While unsure, it looks again this often. */
export const PROOF_RECHECK_MS = 5_000;
/** Listening never runs past this, whatever happens. */
export const PROOF_CAP_MS = 30_000;

export interface ProofEvent {
  type: string;
  ms: number;
  text?: string;
  code?: number;
  alternatives?: string[];
}

/** One unbroken stretch in which the recogniser was really listening. */
export interface ProofStretch {
  startMs: number;
  endMs: number;
  text: string;
  /** When the first words of this stretch appeared, or null if none did. */
  firstWordsMs: number | null;
  endedBy: 'result' | 'error' | 'stopped';
  error: string;
}

export interface AndroidSummary {
  recogniser: string;
  /** From the tap to the microphone being released. */
  totalMs: number;
  /** Time the recogniser was really listening, added up over every stretch. */
  listeningMs: number;
  stretches: ProofStretch[];
  /** Times the recogniser ended a stretch by itself and had to be started again. */
  selfStops: number;
  /** Times it was started (each start is a moment the phone may beep). */
  starts: number;
  /** Silent gaps between stretches. */
  gapsMs: number[];
  firstReadyMs: number | null;
  firstWordsMs: number | null;
  /** How it ended: the time ran out, the app asked it to stop, or it gave up. */
  ending: 'time-up' | 'stop-asked' | 'gave-up';
  /** Which of the phone's own sounds were silenced for the listen ('' when not attempted). */
  silenced: string;
}

/** Turns the recogniser's timed events into the facts the report needs. */
export function summariseAndroidEvents(events: ProofEvent[]): AndroidSummary {
  const stretches: ProofStretch[] = [];
  let open: ProofStretch | null = null;
  let pendingStart: number | null = null;
  let starts = 0;
  let recogniser = '';
  let ending: AndroidSummary['ending'] = 'gave-up';
  let closingAt: number | null = null;
  let totalMs = 0;
  let firstReadyMs: number | null = null;
  let silenced = '';

  const begin = (ms: number) => {
    open = { startMs: ms, endMs: ms, text: '', firstWordsMs: null, endedBy: 'stopped', error: '' };
    pendingStart = null;
  };
  const ensureOpen = (ms: number) => {
    if (!open) begin(pendingStart ?? ms);
    return open as unknown as ProofStretch;
  };
  const close = (ms: number, endedBy: ProofStretch['endedBy'], error = '') => {
    if (!open) return;
    const stretch = open as ProofStretch;
    // After the app has asked it to stop, the microphone is off: do not count the wait for the last words.
    stretch.endMs = Math.max(stretch.startMs, closingAt !== null ? Math.min(ms, closingAt) : ms);
    stretch.endedBy = closingAt !== null ? 'stopped' : endedBy;
    stretch.error = closingAt !== null ? '' : error;
    stretches.push(stretch);
    open = null;
  };

  for (const event of events) {
    totalMs = Math.max(totalMs, event.ms);
    switch (event.type) {
      case 'start':
        recogniser = event.text ?? '';
        break;
      case 'sounds-silenced':
        silenced = event.text ?? '';
        break;
      case 'listen-start':
        starts += 1;
        pendingStart = event.ms;
        break;
      case 'ready':
        if (open) close(event.ms, 'result');
        begin(event.ms);
        firstReadyMs ??= event.ms;
        break;
      case 'sound-began':
        ensureOpen(event.ms);
        break;
      case 'partial': {
        const stretch = ensureOpen(event.ms);
        if (event.text) {
          stretch.text = event.text;
          stretch.firstWordsMs ??= event.ms;
        }
        break;
      }
      case 'results': {
        const stretch = ensureOpen(event.ms);
        if (event.text) {
          stretch.text = event.text;
          stretch.firstWordsMs ??= event.ms;
        }
        close(event.ms, 'result');
        break;
      }
      case 'error': {
        const stretch = ensureOpen(event.ms);
        if (!stretch.text && event.alternatives?.[0]) stretch.text = event.alternatives[0];
        close(event.ms, 'error', event.text ?? '');
        break;
      }
      case 'time-up':
      case 'stop-asked':
        ending = event.type;
        closingAt = event.ms;
        break;
      case 'finished':
        close(event.ms, 'stopped');
        break;
      default:
        break;
    }
  }
  if (open) close(totalMs, 'stopped');

  const gapsMs: number[] = [];
  for (let index = 1; index < stretches.length; index += 1)
    gapsMs.push(Math.max(0, stretches[index].startMs - stretches[index - 1].endMs));
  const firstWords = stretches.map(stretch => stretch.firstWordsMs).filter((ms): ms is number => ms !== null);
  return {
    recogniser,
    totalMs: closingAt ?? totalMs,
    listeningMs: stretches.reduce((sum, stretch) => sum + (stretch.endMs - stretch.startMs), 0),
    stretches,
    selfStops: stretches.filter(stretch => stretch.endedBy !== 'stopped').length,
    starts,
    gapsMs,
    firstReadyMs,
    firstWordsMs: firstWords.length ? Math.min(...firstWords) : null,
    ending,
    silenced,
  };
}

/** What the recogniser has heard so far, as stretches of alternatives, best first. */
export function segmentsSoFar(events: ProofEvent[]): string[][] {
  const segments: string[][] = [];
  let partial: string[] = [];
  for (const event of events) {
    if (event.type === 'partial' && event.alternatives?.length) partial = event.alternatives;
    else if (event.type === 'results') {
      const heard = event.alternatives?.length ? event.alternatives : partial;
      if (heard.length) segments.push(heard);
      partial = [];
    } else if (event.type === 'error') {
      if (partial.length) segments.push(partial);
      partial = [];
    }
  }
  if (partial.length) segments.push(partial);
  return segments;
}

export type ProofVerdict = 'strong' | 'likely' | 'possible' | 'nothing';

export interface ProofCheck {
  atMs: number;
  verdict: ProofVerdict;
  top: string;
}

/** Listening goes on past the first 15 seconds only while the match is not strong. */
export function keepListening(verdict: ProofVerdict, elapsedMs: number): boolean {
  return verdict !== 'strong' && elapsedMs < PROOF_CAP_MS;
}

export interface ProofCandidate {
  textUnitId: string;
  lineId: string | null;
  gurmukhi: string;
  subtitle: string;
  verdict: ProofVerdict;
  windows: number;
  windowsSearched: number;
}

export interface IosListen {
  steps: Array<{ step: string; ok: boolean }>;
  /** The steps written out one per line (record, read, send, reply), each with its outcome. */
  stepsText: string;
  heard: string[];
  error: string;
  route: string;
}

export const TRIED_LABELS = {
  keertan: 'Live keertan',
  speaker: 'A recording through a speaker',
  voice: 'My own voice',
} as const;
export const BEEP_LABELS = {
  none: 'No beep',
  once: 'One beep',
  several: 'Several beeps',
  unsure: 'Not sure',
} as const;
export const RIGHT_LABELS = {
  first: 'Yes, first in the list',
  listed: 'Yes, but lower in the list',
  no: 'No',
  unsure: 'Not sure',
} as const;

export interface ProofReport {
  id: string;
  startedAt: string;
  build: string;
  platform: string;
  device: string;
  tried?: keyof typeof TRIED_LABELS;
  android?: AndroidSummary;
  ios?: IosListen[];
  checks: ProofCheck[];
  heard: string[];
  candidates: ProofCandidate[];
  failure: string;
  beep?: keyof typeof BEEP_LABELS;
  right?: keyof typeof RIGHT_LABELS;
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const VERDICT_WORDS: Record<ProofVerdict, string> = {
  strong: 'strong match',
  likely: 'likely match',
  possible: 'possible match',
  nothing: 'nothing matched yet',
};

function androidLines(summary: AndroidSummary): string[] {
  const lines: string[] = [];
  const how = summary.ending === 'time-up'
    ? 'the time limit was reached'
    : summary.ending === 'stop-asked'
      ? 'the app stopped it'
      : 'the recogniser gave up by itself';
  lines.push(`Microphone in use for ${seconds(summary.totalMs)} (${how}).`);
  lines.push(`Recogniser really listening for ${seconds(summary.listeningMs)} of that.`);
  if (summary.firstReadyMs !== null) lines.push(`Ready to listen after ${seconds(summary.firstReadyMs)}.`);
  lines.push(summary.firstWordsMs !== null
    ? `First words appeared at ${seconds(summary.firstWordsMs)}.`
    : 'No words appeared at any point.');
  lines.push(summary.selfStops
    ? `It cut off by itself ${summary.selfStops} ${summary.selfStops === 1 ? 'time' : 'times'} and was started ${summary.starts} ${summary.starts === 1 ? 'time' : 'times'} in all.`
    : `It did not cut off: one unbroken listen (started ${summary.starts} ${summary.starts === 1 ? 'time' : 'times'}).`);
  if (summary.gapsMs.length)
    lines.push(`Gaps while it restarted: ${summary.gapsMs.map(seconds).join(', ')}.`);
  if (summary.silenced) lines.push(summary.silenced === 'none'
    ? 'The phone would not let its own sounds be silenced for this listen.'
    : `Muted during listening (check restoration on the phone): ${summary.silenced}.`);
  if (summary.recogniser) lines.push(`Recogniser on this phone: ${summary.recogniser}`);
  lines.push('', 'What was heard, and when:');
  if (!summary.stretches.length) lines.push('  The recogniser never started listening.');
  summary.stretches.forEach((stretch, index) => {
    const end = stretch.endedBy === 'error'
      ? `cut off: ${stretch.error}`
      : stretch.endedBy === 'result' ? 'ended by itself' : 'stopped by the app';
    lines.push(`  ${index + 1}. ${seconds(stretch.startMs)} to ${seconds(stretch.endMs)} (${end})`);
    lines.push(`     ${stretch.text || 'no words'}`);
  });
  return lines;
}

function iosLines(listens: IosListen[]): string[] {
  const lines: string[] = [];
  listens.forEach((listen, index) => {
    lines.push(`Listen ${index + 1} of ${listens.length}${listen.route ? ` (${listen.route})` : ''}:`);
    lines.push(...listen.stepsText.split('\n').map(line => `  ${line}`));
    lines.push(listen.error ? `  Result: ${listen.error}` : `  Heard: ${listen.heard[0] ?? 'no words'}`);
  });
  return lines;
}

/** The whole report in plain words, ready to read on the phone or send. */
export function formatProofReport(report: ProofReport): string {
  const when = new Date(report.startedAt);
  const lines: string[] = [
    `Shabad Sojhi listening report (${report.build})`,
    `${when.toLocaleDateString('en-GB')} at ${when.toLocaleTimeString('en-GB')}`,
    `Phone: ${report.platform}. ${report.device}`,
    ...(report.tried ? [`Tried: ${TRIED_LABELS[report.tried]}`] : []),
    '',
  ];
  if (report.android) lines.push(...androidLines(report.android));
  if (report.ios) lines.push(...iosLines(report.ios));
  if (report.failure) lines.push('', `Problem: ${report.failure}`);
  lines.push('', `Heard in full: ${report.heard[0] ?? 'no words'}`);

  lines.push('', 'Decisions while listening:');
  if (!report.checks.length) lines.push('  None were reached.');
  for (const check of report.checks)
    lines.push(`  At ${seconds(check.atMs)}: ${VERDICT_WORDS[check.verdict]}${check.verdict === 'strong' ? ', so it stopped' : keepListening(check.verdict, check.atMs) ? ', so it kept listening' : ', and the limit was reached'}${check.top ? ` (${check.top})` : ''}`);

  lines.push('', 'Top Shabads from the matcher:');
  if (!report.candidates.length) lines.push('  None.');
  report.candidates.forEach((candidate, index) => {
    lines.push(`  ${index + 1}. ${candidate.gurmukhi}`);
    lines.push(`     ${candidate.subtitle} · ${VERDICT_WORDS[candidate.verdict]} · found by ${candidate.windows} of ${candidate.windowsSearched} searches`);
  });
  if (report.heard.length > 1) {
    lines.push('', 'Other ways it was heard:');
    report.heard.slice(1).forEach(text => lines.push(`  ${text}`));
  }
  lines.push('', `Did the phone beep? ${report.beep ? BEEP_LABELS[report.beep] : 'not answered'}`);
  lines.push(`Was the right Shabad shown? ${report.right ? RIGHT_LABELS[report.right] : 'not answered'}`);
  return lines.join('\n');
}
