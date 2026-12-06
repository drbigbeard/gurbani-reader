import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PROOF_CAP_MS,
  formatProofReport,
  keepListening,
  segmentsSoFar,
  summariseAndroidEvents,
  type ProofEvent,
  type ProofReport,
} from '../src/lib/listen-proof.ts';

// A recogniser that cuts off twice during keertan and is started again each time.
const choppy: ProofEvent[] = [
  { type: 'start', ms: 0, text: 'com.example/.Recogniser', code: 30000 },
  { type: 'listen-start', ms: 5 },
  { type: 'ready', ms: 300 },
  { type: 'sound-began', ms: 900 },
  { type: 'partial', ms: 2500, text: 'ਸਤਿਗੁਰ', alternatives: ['ਸਤਿਗੁਰ'] },
  { type: 'results', ms: 6300, text: 'ਸਤਿਗੁਰ ਕੀ ਸੇਵਾ', alternatives: ['ਸਤਿਗੁਰ ਕੀ ਸੇਵਾ', 'ਸਤਗੁਰ ਕੀ ਸੇਵਾ'] },
  { type: 'listen-start', ms: 6420 },
  { type: 'ready', ms: 6700 },
  { type: 'error', ms: 11700, text: 'no speech heard in time', code: 6 },
  { type: 'listen-start', ms: 11820 },
  { type: 'ready', ms: 12100 },
  { type: 'partial', ms: 14000, text: 'ਸਫਲ ਹੈ', alternatives: ['ਸਫਲ ਹੈ'] },
  { type: 'stop-asked', ms: 15200 },
  { type: 'results', ms: 15900, text: 'ਸਫਲ ਹੈ ਜੇ', alternatives: ['ਸਫਲ ਹੈ ਜੇ'] },
  { type: 'finished', ms: 15950, code: 8 },
];

test('the report says how long the recogniser really listened and how often it cut off', () => {
  const summary = summariseAndroidEvents(choppy);
  assert.equal(summary.stretches.length, 3);
  assert.equal(summary.selfStops, 2);
  assert.equal(summary.starts, 3);
  assert.equal(summary.ending, 'stop-asked');
  assert.equal(summary.totalMs, 15200);
  // 300→6300, 6700→11700, 12100→15200 (the wait after the stop is not counted as listening)
  assert.equal(summary.listeningMs, 6000 + 5000 + 3100);
  assert.deepEqual(summary.gapsMs, [400, 400]);
  assert.equal(summary.firstReadyMs, 300);
  assert.equal(summary.firstWordsMs, 2500);
  assert.equal(summary.stretches[1].endedBy, 'error');
  assert.equal(summary.stretches[2].endedBy, 'stopped');
  assert.equal(summary.silenced, '');
  assert.equal(summariseAndroidEvents([{ type: 'sounds-silenced', ms: 2, text: 'media, system' }, ...choppy]).silenced, 'media, system');
});

test('a recogniser that listens without a break is reported as one unbroken listen', () => {
  const summary = summariseAndroidEvents([
    { type: 'start', ms: 0 },
    { type: 'listen-start', ms: 4 },
    { type: 'ready', ms: 250 },
    { type: 'partial', ms: 3000, text: 'ਵਾਹਿਗੁਰੂ', alternatives: ['ਵਾਹਿਗੁਰੂ'] },
    { type: 'time-up', ms: 30000 },
    { type: 'results', ms: 30600, text: 'ਵਾਹਿਗੁਰੂ ਵਾਹਿਗੁਰੂ', alternatives: ['ਵਾਹਿਗੁਰੂ ਵਾਹਿਗੁਰੂ'] },
    { type: 'finished', ms: 30700 },
  ]);
  assert.equal(summary.selfStops, 0);
  assert.equal(summary.ending, 'time-up');
  assert.equal(summary.totalMs, 30000);
  assert.equal(summary.listeningMs, 29750);
  assert.ok(summary.totalMs <= PROOF_CAP_MS);
});

test('a recogniser that never starts is reported as giving up', () => {
  const summary = summariseAndroidEvents([
    { type: 'start', ms: 0 },
    { type: 'listen-start', ms: 4 },
    { type: 'error', ms: 400, text: 'language not available', code: 13 },
    { type: 'finished', ms: 410 },
  ]);
  assert.equal(summary.ending, 'gave-up');
  assert.equal(summary.firstReadyMs, null);
  assert.equal(summary.firstWordsMs, null);
});

test('what has been heard so far includes words not yet confirmed', () => {
  assert.deepEqual(segmentsSoFar(choppy.slice(0, 13)), [
    ['ਸਤਿਗੁਰ ਕੀ ਸੇਵਾ', 'ਸਤਗੁਰ ਕੀ ਸੇਵਾ'],
    ['ਸਫਲ ਹੈ'],
  ]);
});

test('listening goes on only while unsure, and never past 30 seconds', () => {
  assert.equal(keepListening('strong', 15_000), false);
  assert.equal(keepListening('likely', 15_000), true);
  assert.equal(keepListening('nothing', 25_000), true);
  assert.equal(keepListening('possible', 30_000), false);
});

test('the written report names each fact in plain words', () => {
  const report: ProofReport = {
    id: '1', startedAt: '2026-12-06T14:00:00.000Z', build: 'test', platform: 'Android', device: 'Phone',
    tried: 'keertan', android: summariseAndroidEvents(choppy),
    checks: [{ atMs: 15100, verdict: 'strong', top: 'ਸਤਿਗੁਰ ਕੀ ਸੇਵਾ ਸਫਲੁ ਹੈ' }],
    heard: ['ਸਤਿਗੁਰ ਕੀ ਸੇਵਾ ਸਫਲ ਹੈ ਜੇ'],
    candidates: [{ textUnitId: 'u', lineId: 'l', gurmukhi: 'ਸਤਿਗੁਰ ਕੀ ਸੇਵਾ ਸਫਲੁ ਹੈ', subtitle: 'Ang 552', verdict: 'strong', windows: 4, windowsSearched: 6 }],
    failure: '', beep: 'several',
  };
  const text = formatProofReport(report);
  assert.match(text, /Microphone in use for 15\.2 s \(the app stopped it\)/);
  assert.match(text, /really listening for 14\.1 s/);
  assert.match(text, /cut off by itself 2 times and was started 3 times/);
  assert.match(text, /cut off: no speech heard in time/);
  assert.match(text, /At 15\.1 s: strong match, so it stopped/);
  assert.match(text, /found by 4 of 6 searches/);
  assert.match(text, /Did the phone beep\? Several beeps/);
  assert.match(text, /Was the right Shabad shown\? not answered/);
});
