import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ListenStepError,
  SPEECH_SILENCE,
  base64Bytes,
  createListenTrace,
  createSilenceDetector,
  formatListenTrace,
  recordingProblem,
  serviceRetryWorthwhile,
  withTimeout,
  planVoiceRoutes,
  routeKey,
  type VoiceCapabilities,
  transcriptsFromSegments,
} from '../src/lib/voice-routing.ts';

const ios = (over: Partial<VoiceCapabilities> = {}): VoiceCapabilities => ({
  platform: 'ios', appleNetworkLocales: [], appleOnDeviceLocales: [],
  androidNativeAvailable: false, browserAvailable: false, enhancedConfigured: true, ...over,
});
const engines = (routes: ReturnType<typeof planVoiceRoutes>) => routes.map(route => `${route.engine}:${route.locale}`);

test('iPhone without Apple Punjabi goes straight to enhanced recognition', () => {
  const caps = ios({ appleNetworkLocales: ['en-GB', 'en-IN', 'hi-IN'] });
  assert.deepEqual(engines(planVoiceRoutes(caps, 'pa-IN')), ['enhanced:pa-Guru-IN']);
});

test('an unreadable Apple language list is not treated as Punjabi support', () => {
  assert.deepEqual(engines(planVoiceRoutes(ios(), 'pa-IN')), ['enhanced:pa-Guru-IN']);
});

test('never more than one platform route plus one fallback', () => {
  const caps = ios({ appleNetworkLocales: ['pa-IN', 'pa_Guru_IN', 'pa'], appleOnDeviceLocales: ['pa-IN', 'pa'] });
  assert.deepEqual(engines(planVoiceRoutes(caps, 'pa-IN')), ['apple-on-device:pa-IN', 'enhanced:pa-Guru-IN']);
});

test('on-device is preferred, then network, and failed routes are skipped', () => {
  const caps = ios({ appleNetworkLocales: ['pa-IN'], appleOnDeviceLocales: ['pa-IN'] });
  const first = planVoiceRoutes(caps, 'pa-IN');
  const afterFailure = planVoiceRoutes(caps, 'pa-IN', new Set([routeKey(first[0])]));
  assert.deepEqual(engines(afterFailure), ['apple-network:pa-IN', 'enhanced:pa-Guru-IN']);
  const afterBoth = planVoiceRoutes(caps, 'pa-IN', new Set([routeKey(first[0]), routeKey(afterFailure[0])]));
  assert.deepEqual(engines(afterBoth), ['enhanced:pa-Guru-IN']);
});

test('no route at all when nothing is available, so the app can say so at once', () => {
  assert.deepEqual(planVoiceRoutes(ios({ enhancedConfigured: false }), 'pa-IN'), []);
});

test('English never uses the Punjabi service and works when the list is unreadable', () => {
  assert.deepEqual(engines(planVoiceRoutes(ios(), 'en-GB')), ['apple-network:en-GB']);
  assert.deepEqual(engines(planVoiceRoutes(ios({ appleNetworkLocales: ['en_IN'] }), 'en-GB')), ['apple-network:en-IN']);
});

test('Android and web keep their single platform route', () => {
  const android: VoiceCapabilities = { ...ios(), platform: 'android', androidNativeAvailable: true };
  assert.deepEqual(engines(planVoiceRoutes(android, 'pa-IN')), ['android-native:pa-IN', 'enhanced:pa-Guru-IN']);
  const web: VoiceCapabilities = { ...ios(), platform: 'web', browserAvailable: true, enhancedConfigured: false };
  assert.deepEqual(engines(planVoiceRoutes(web, 'en-GB')), ['browser:en-IN']);
});

test('recording stops shortly after speech ends', () => {
  const detector = createSilenceDetector(SPEECH_SILENCE);
  let verdict = 'continue';
  let stoppedAt = 0;
  for (let t = 0; t <= 10_000 && verdict === 'continue'; t += 150) {
    verdict = detector.sample(t >= 600 && t <= 2_400 ? 0.4 : 0.01, t);
    stoppedAt = t;
  }
  assert.equal(verdict, 'stop-after-speech');
  assert.ok(stoppedAt >= 3_400 && stoppedAt <= 3_700, `stopped at ${stoppedAt} ms`);
});

test('continuous sound runs to the ceiling; silence is reported separately', () => {
  const music = createSilenceDetector({ ...SPEECH_SILENCE, maxDurationMs: 12_000 });
  let verdict = 'continue';
  for (let t = 0; t <= 12_000 && verdict === 'continue'; t += 150) verdict = music.sample(0.5, t);
  assert.equal(verdict, 'stop-max');
  const quiet = createSilenceDetector(SPEECH_SILENCE);
  assert.equal(quiet.sample(0.01, 3_900), 'continue');
  assert.equal(quiet.sample(0.01, 4_050), 'stop-no-speech');
  assert.equal(quiet.heardSound(), false);
});

test('stretches heard one after another are joined into whole transcripts', () => {
  assert.deepEqual(transcriptsFromSegments([]), []);
  assert.deepEqual(transcriptsFromSegments([['a b', 'a p'], [' c d '], [], ['e', 'f', 'g']]), ['a b c d e', 'a p c d f', 'a p c d g']);
  assert.deepEqual(transcriptsFromSegments([['only']]), ['only']);
  assert.equal(transcriptsFromSegments([['1', '2', '3', '4', '5', '6', '7']], 5).length, 5);
});

test('a listening attempt is reported step by step, naming the step that failed', () => {
  let clock = 0;
  const trace = createListenTrace(() => clock);
  clock = 200; trace.pass('consent');
  clock = 5_300; trace.pass('record', '5.1 s, loudest level 22%');
  clock = 5_400; trace.fail('read-recording', 'the recording is empty');
  const report = formatListenTrace(trace.steps());
  assert.match(report, /1\. Permission to use the speech service: done, 0\.2 s/);
  assert.match(report, /2\. Recording: done \(5\.1 s, loudest level 22%\), 5\.1 s/);
  assert.match(report, /3\. Reading the recording: FAILED \(the recording is empty\)/);
  assert.equal(formatListenTrace([]), 'No listening attempt has been made yet.');
});

test('a step error says which step failed in plain words', () => {
  const error = new ListenStepError('send', 'the speech service is unavailable (502).');
  assert.equal(error.step, 'send');
  assert.equal(error.message, 'Sending to the speech service failed: the speech service is unavailable (502).');
});

test('an empty or tiny recording is caught before it is sent', () => {
  assert.equal(base64Bytes(''), 0);
  assert.equal(base64Bytes(Buffer.alloc(51_000).toString('base64')), 51_000);
  assert.match(recordingProblem(0), /empty/);
  assert.match(recordingProblem(400), /too short/);
  assert.equal(recordingProblem(51_000), '');
});

test('the service is tried again only when a second attempt could help', () => {
  assert.equal(serviceRetryWorthwhile(0), true);   // not reached
  assert.equal(serviceRetryWorthwhile(502), true);
  assert.equal(serviceRetryWorthwhile(429), true);
  assert.equal(serviceRetryWorthwhile(401), false); // wrong key: retrying cannot help
  assert.equal(serviceRetryWorthwhile(400), false);
});

test('a step that never answers is given up on, so the screen cannot stay on Listening', async () => {
  await assert.rejects(withTimeout(new Promise(() => undefined), 20, 'no answer'), /no answer/);
  assert.equal(await withTimeout(Promise.resolve('ok'), 20, 'no answer'), 'ok');
});

test('the recording is not judged by an HTTP status when it is read back', async () => {
  // iPhone serves audio files to the web view without an HTTP status, so response.ok is
  // false for a good recording. That check hid every iPhone recording in RC6 (V-11).
  const source = (await import('node:fs')).readFileSync(new URL('../src/lib/voice-search.ts', import.meta.url), 'utf8');
  assert.ok(!/response\.ok/.test(source), 'reading the recording must not depend on response.ok');
  assert.ok(source.includes('Filesystem.readFile({ path: uri })'));
});
