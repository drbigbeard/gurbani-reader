import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import {
  AudioSessionCategoryOption,
  AudioSessionMode,
  CapacitorAudioRecorder,
} from '@capgo/capacitor-audio-recorder';
import { SpeechRecognition } from '@capgo/capacitor-speech-recognition';
import { Filesystem } from '@capacitor/filesystem';
import {
  ENGLISH_INDIA_LOCALES,
  ListenStepError,
  PUNJABI_LOCALES,
  SPEECH_SILENCE,
  base64Bytes,
  createListenTrace,
  createSilenceDetector,
  describeRoute,
  formatListenTrace,
  localeSupported,
  planVoiceRoutes,
  recordingProblem,
  routeKey,
  serviceRetryWorthwhile,
  transcriptsFromSegments,
  withTimeout,
  type ListenStep,
  type VoiceCapabilities,
  type VoiceRoute,
} from './voice-routing';

interface VoiceSearchPlugin {
  available(): Promise<{ available: boolean }>;
  listen(options: { language: string }): Promise<{ matches: string[] }>;
  /** Android only: listens inside the app for the whole duration, restarting after each pause. */
  listenContinuous(options: { language: string; maxDurationMs: number; silenceBeep?: boolean }): Promise<{ segments: string[][] }>;
  stopContinuous(): Promise<void>;
  /** Android only: opens this app's page in the phone's settings. */
  openAppSettings(): Promise<void>;
  addListener(eventName: 'listenEvent', listener: (event: ListenLogEvent) => void): Promise<PluginListenerHandle>;
}

/** One timed entry from the Android recogniser: what it did and when (ms since listening began). */
export interface ListenLogEvent {
  type: string;
  ms: number;
  text?: string;
  code?: number;
  alternatives?: string[];
}

export interface VoiceListenOptions {
  maxDurationMs?: number;
  source?: 'voice-search' | 'nearby-audio' | 'same-device-speaker';
}

export interface VoiceCapabilityReport {
  platform: string;
  legacyLocales: string[];
  routes: Array<{
    locale: string;
    engine: 'apple-modern' | 'apple-legacy' | 'android-native' | 'enhanced';
    available: boolean;
  }>;
  enhancedConfigured: boolean;
  /** The recognisers a Punjabi / English search will actually use, in order. */
  plannedPunjabi?: string[];
  plannedEnglish?: string[];
  enhancedConsentGiven?: boolean;
}

const NativeVoiceSearch = registerPlugin<VoiceSearchPlugin>('VoiceSearch');
const enhancedSpeechUrl = String(import.meta.env.VITE_ENHANCED_SPEECH_URL ?? '').trim();
const enhancedSpeechToken = String(import.meta.env.VITE_ENHANCED_SPEECH_TOKEN ?? '').trim();
const ENHANCED_SPEECH_CONSENT_KEY = 'shabad-sojhi:enhanced-punjabi-speech-consent:v1';

let stopActiveSession: (() => Promise<void>) | null = null;
let lastRoute = '';
let capabilitiesPromise: Promise<VoiceCapabilities> | null = null;
// Routes that threw during this run of the app. They are skipped afterwards so a
// broken recogniser costs the user one attempt, not one attempt every time.
const failedRoutes = new Set<string>();
// What happened, step by step, in the most recent listening attempt.
let lastTrace: ListenStep[] = [];
let trace = createListenTrace();
// A recogniser check that has not answered in this time is treated as "not available".
const PROBE_TIMEOUT_MS = 3_000;
const READ_TIMEOUT_MS = 8_000;
// The speech service can take several seconds to wake when it has been idle.
const SERVICE_TIMEOUT_MS = 30_000;

/** The steps of the most recent listening attempt, as data. */
export function lastListenSteps(): ListenStep[] {
  return lastTrace.slice();
}

/** Forgets which recognisers failed earlier, so a test can try each of them again. */
export function resetVoiceRoutes(): void {
  failedRoutes.clear();
}

/**
 * Android only, for the listening test: listens with the phone's own recogniser for up to
 * maxDurationMs (the phone side never allows more than 30 seconds) and reports every
 * recogniser event as it happens. Never throws: a failure is returned in words.
 */
export async function androidListenWithLog(
  maxDurationMs: number,
  onEvent: (event: ListenLogEvent) => void,
  silenceBeep = true,
  cancelled: () => boolean = () => false,
): Promise<{ segments: string[][]; failure: string; code: string }> {
  await stopVoiceSearch();
  const handle = await NativeVoiceSearch.addListener('listenEvent', onEvent);
  const stop = async () => { await NativeVoiceSearch.stopContinuous().catch(() => undefined); };
  if (cancelled() || document.hidden) {
    await handle.remove().catch(()=>undefined);
    return {segments:[],failure:'Listening was interrupted.',code:'INTERRUPTED'};
  }
  stopActiveSession = stop;
  try {
    // Only an explicit choice on this phone permits a temporary mute.
    const { segments } = await NativeVoiceSearch.listenContinuous({ language: 'pa-IN', maxDurationMs, silenceBeep });
    return { segments: segments ?? [], failure: '', code: '' };
  } catch (error) {
    const code = errorCode(error);
    return { segments: [], failure: code === 'NO_MATCH' ? '' : errorMessage(error), code: code === 'NO_MATCH' ? '' : code || 'FAILED' };
  } finally {
    if (stopActiveSession === stop) stopActiveSession = null;
    await handle.remove().catch(() => undefined);
  }
}

/** The steps of the most recent listening attempt, one per line, for the screen. */
export function lastListenReport(): string {
  return formatListenTrace(lastTrace);
}

/**
 * Finds out once which recognisers this device really has. Call it early (for
 * example when the search screen opens) so the first tap on the microphone does
 * not wait for the probe.
 */
export function prepareVoiceSearch(): Promise<VoiceCapabilities> {
  capabilitiesPromise ??= gatherCapabilities();
  return capabilitiesPromise;
}

async function gatherCapabilities(): Promise<VoiceCapabilities> {
  const platform = Capacitor.getPlatform();
  const capabilities: VoiceCapabilities = {
    platform: platform === 'ios' ? 'ios' : platform === 'android' ? 'android' : 'web',
    appleNetworkLocales: [],
    appleOnDeviceLocales: [],
    androidNativeAvailable: false,
    browserAvailable: false,
    enhancedConfigured: Boolean(enhancedSpeechUrl),
  };
  if (capabilities.platform === 'ios') {
    try {
      capabilities.appleNetworkLocales = (
        await withTimeout(SpeechRecognition.getSupportedLanguages(), PROBE_TIMEOUT_MS, 'no answer')
      ).languages;
    } catch {
      capabilities.appleNetworkLocales = [];
    }
    const probes = await Promise.all(
      [...PUNJABI_LOCALES, ...ENGLISH_INDIA_LOCALES].map(async (locale) => {
        try {
          return (
            await withTimeout(
              SpeechRecognition.isOnDeviceRecognitionAvailable({ language: locale }),
              PROBE_TIMEOUT_MS,
              'no answer',
            )
          ).available ? locale : '';
        } catch {
          return '';
        }
      }),
    );
    capabilities.appleOnDeviceLocales = probes.filter(Boolean);
  } else if (capabilities.platform === 'android') {
    try {
      capabilities.androidNativeAvailable = (
        await withTimeout(NativeVoiceSearch.available(), PROBE_TIMEOUT_MS, 'no answer')
      ).available;
    } catch {
      capabilities.androidNativeAvailable = false;
    }
  } else {
    capabilities.browserAvailable = Boolean(webRecognizer());
  }
  return capabilities;
}

/** Android: opens the phone's settings page for this app, where the microphone can be allowed. */
export async function openAppSettings(): Promise<boolean> {
  if (Capacitor.getPlatform() !== 'android') return false;
  try { await NativeVoiceSearch.openAppSettings(); return true; } catch { return false; }
}

export function activeVoiceRoute(): string {
  return lastRoute;
}

export async function stopVoiceSearch(): Promise<void> {
  await stopActiveSession?.();
}

export async function voiceSearchAvailable(): Promise<boolean> {
  if (enhancedSpeechUrl) return true;
  if (Capacitor.isNativePlatform()) {
    if (Capacitor.getPlatform() === 'ios') return true;
    try {
      return (await NativeVoiceSearch.available()).available;
    } catch {
      return false;
    }
  }
  return Boolean(webRecognizer());
}

export async function voiceCapabilityReport(): Promise<VoiceCapabilityReport> {
  const platform = Capacitor.getPlatform();
  const report: VoiceCapabilityReport = {
    platform,
    legacyLocales: [],
    routes: [],
    enhancedConfigured: Boolean(enhancedSpeechUrl),
  };
  if (platform === 'ios') {
    try {
      report.legacyLocales = (await SpeechRecognition.getSupportedLanguages()).languages;
    } catch {
      report.legacyLocales = [];
    }
    for (const locale of [...PUNJABI_LOCALES, ...ENGLISH_INDIA_LOCALES]) {
      let modern = false;
      try {
        modern = (await SpeechRecognition.isOnDeviceRecognitionAvailable({ language: locale })).available;
      } catch {
        modern = false;
      }
      report.routes.push({ locale, engine: 'apple-modern', available: modern });
      report.routes.push({
        locale,
        engine: 'apple-legacy',
        available: localeSupported(report.legacyLocales, locale),
      });
    }
  } else if (platform === 'android') {
    let available = false;
    try {
      available = (await NativeVoiceSearch.available()).available;
    } catch {
      available = false;
    }
    report.routes.push({ locale: 'pa-IN', engine: 'android-native', available });
  }
  report.routes.push({
    locale: 'pa-Guru-IN',
    engine: 'enhanced',
    available: Boolean(enhancedSpeechUrl),
  });
  const capabilities = await prepareVoiceSearch();
  report.plannedPunjabi = planVoiceRoutes(capabilities, 'pa-IN', failedRoutes).map(describeRoute);
  report.plannedEnglish = planVoiceRoutes(capabilities, 'en-GB', failedRoutes).map(describeRoute);
  report.enhancedConsentGiven = enhancedSpeechConsentGiven();
  return report;
}

export async function listenForSearch(
  language: 'pa-IN' | 'en-GB',
  options: VoiceListenOptions = {},
): Promise<string[]> {
  await stopVoiceSearch();
  const errors: string[] = [];
  trace = createListenTrace();
  lastTrace = [];
  const routes = planVoiceRoutes(await prepareVoiceSearch(), language, failedRoutes);
  if (routes.length) trace.pass('recognisers', routes.map(describeRoute).join(', then '));
  else trace.fail('recognisers', 'none available');

  try {
    for (const route of routes) {
      try {
        const matches = await listenOnRoute(route, options);
        if (matches.length) {
          lastRoute = describeRoute(route);
          return matches;
        }
        errors.push(`${describeRoute(route)} heard no words.`);
      } catch (error) {
        // Permission refusals are the user's answer, not a broken recogniser.
        if (!(error instanceof VoicePermissionError) && !(error instanceof VoiceNoResultError)) failedRoutes.add(routeKey(route));
        errors.push(errorMessage(error));
      }
    }
  } finally {
    lastTrace = trace.steps();
  }

  const detail = [...new Set(errors.filter(Boolean))].slice(0, 2).join(' ');
  if (!routes.length)
    throw new Error(
      language === 'pa-IN'
        ? 'This device has no Punjabi speech recognition, and enhanced Punjabi recognition is not set up in this build.'
        : 'Voice recognition is not available on this device.',
    );
  throw new Error(
    language === 'pa-IN'
      ? detail || 'Punjabi recognition could not produce a transcript.'
      : detail || 'Voice recognition could not produce a transcript.',
  );
}

class VoicePermissionError extends Error {}
/** The recogniser worked but heard nothing usable, or the user cancelled. Not a broken route. */
class VoiceNoResultError extends Error {}
const errorCode = (error: unknown) => String((error as { code?: unknown })?.code ?? '');

/**
 * Android. An ordinary voice search uses the system dictation pop-up. Identify Keertan
 * needs longer than that pop-up allows (it closes at the first pause), so it listens
 * inside the app for the full duration and falls back to the pop-up only if that fails.
 */
async function listenOnAndroid(locale: string, options: VoiceListenOptions): Promise<string[]> {
  const continuous = options.source === 'nearby-audio' || options.source === 'same-device-speaker';
  if (continuous) {
    stopActiveSession = async () => { await NativeVoiceSearch.stopContinuous().catch(() => undefined); };
    try {
      const { segments } = await NativeVoiceSearch.listenContinuous({
        language: locale,
        maxDurationMs: options.maxDurationMs ?? 12_000,
        // Listening to what is playing on this same phone must not silence it.
        silenceBeep: options.source !== 'same-device-speaker',
      });
      const transcripts = uniqueMatches(transcriptsFromSegments(segments ?? []));
      if (transcripts.length) return transcripts;
    } catch (error) {
      if (errorCode(error).startsWith('PERMISSION')) throw new VoicePermissionError(errorMessage(error));
      // It listened for the whole time and recognised nothing: the pop-up would not do better.
      if (errorCode(error) === 'NO_MATCH') throw new VoiceNoResultError(errorMessage(error));
      // Otherwise the in-app recogniser itself failed: use the pop-up, as earlier builds did.
    } finally {
      stopActiveSession = null;
    }
  }
  try {
    return uniqueMatches((await NativeVoiceSearch.listen({ language: locale })).matches);
  } catch (error) {
    // Closing the pop-up is the user's choice; it must not switch Android speech off for the session.
    if (errorCode(error) === 'CANCELLED') throw new VoiceNoResultError(errorMessage(error));
    throw error;
  }
}

async function listenOnRoute(route: VoiceRoute, options: VoiceListenOptions): Promise<string[]> {
  switch (route.engine) {
    case 'apple-on-device':
    case 'apple-network':
      return listenOnIos(route.locale, route.engine === 'apple-on-device', options);
    case 'android-native':
      return listenOnAndroid(route.locale, options);
    case 'browser': {
      const Recognition = webRecognizer();
      if (!Recognition) throw new Error('Speech recognition is not available in this browser.');
      return listenOnWeb(Recognition, route.locale);
    }
    case 'enhanced':
      return listenWithEnhancedPunjabi(options);
  }
}

async function listenOnIos(
  locale: string,
  useOnDeviceRecognition: boolean,
  options: VoiceListenOptions,
): Promise<string[]> {
  let permission = await SpeechRecognition.checkPermissions();
  if (permission.speechRecognition === 'prompt' || permission.speechRecognition === 'prompt-with-rationale')
    permission = await SpeechRecognition.requestPermissions();
  if (permission.speechRecognition !== 'granted')
    throw new VoicePermissionError('Microphone and Speech Recognition access are required in iPhone Settings.');

  if ((await SpeechRecognition.isListening()).listening)
    await SpeechRecognition.forceStop();

  const listeners: PluginListenerHandle[] = [];
  let matches: string[] = [];
  let settled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let settlePromise: Promise<string[]> | null = null;
  let settleResolve: ((value: string[]) => void) | null = null;
  let settleReject: ((reason: Error) => void) | null = null;

  const cleanup = async () => {
    if (timer) clearTimeout(timer);
    await Promise.all(listeners.map((listener) => listener.remove().catch(() => undefined)));
    if (stopActiveSession === stop) stopActiveSession = null;
  };
  const finish = async () => {
    if (settled) return;
    settled = true;
    try {
      const partial = await SpeechRecognition.getLastPartialResult();
      matches = uniqueMatches([...(partial.matches ?? []), partial.text, ...matches]);
      await SpeechRecognition.forceStop();
      await cleanup();
      settleResolve?.(matches);
    } catch (error) {
      await cleanup();
      settleReject?.(new Error(errorMessage(error)));
    }
  };
  const fail = async (error: Error) => {
    if (settled) return;
    settled = true;
    await SpeechRecognition.forceStop().catch(() => undefined);
    await cleanup();
    settleReject?.(error);
  };
  const stop = async () => {
    await finish();
  };

  settlePromise = new Promise<string[]>((resolve, reject) => {
    settleResolve = resolve;
    settleReject = reject;
  });
  stopActiveSession = stop;
  listeners.push(
    await SpeechRecognition.addListener('partialResults', (event) => {
      matches = uniqueMatches([
        ...(event.matches ?? []),
        event.accumulatedText ?? '',
        event.accumulated ?? '',
        ...matches,
      ]);
    }),
  );
  listeners.push(
    await SpeechRecognition.addListener('listeningState', (event) => {
      if (event.state === 'stopped' || event.status === 'stopped') void finish();
    }),
  );
  listeners.push(
    await SpeechRecognition.addListener('error', (event) => {
      void fail(new Error(event.message || event.code));
    }),
  );

  try {
    await SpeechRecognition.start({
      language: locale,
      maxResults: 5,
      partialResults: true,
      addPunctuation: false,
      useOnDeviceRecognition,
      contextualStrings: [
        'ਗੁਰਬਾਣੀ',
        'ਵਾਹਿਗੁਰੂ',
        'ਸਤਿਗੁਰੁ',
        'ਆਨੰਦੁ',
        'ਆਸਾ ਕੀ ਵਾਰ',
        'Gurbani',
        'Waheguru',
        'Satigur',
        'Anand Sahib',
        'Asa Di Vaar',
      ],
    });
    timer = setTimeout(() => void finish(), options.maxDurationMs ?? 8_000);
  } catch (error) {
    await fail(new Error(errorMessage(error)));
  }
  return settlePromise;
}

async function listenWithEnhancedPunjabi(options: VoiceListenOptions): Promise<string[]> {
  if (!enhancedSpeechConsent()) {
    trace.fail('consent', 'not agreed');
    throw new VoicePermissionError('Enhanced Punjabi recognition was not enabled. It can be turned on in Settings.');
  }
  trace.pass('consent');

  let permission = await CapacitorAudioRecorder.checkPermissions();
  if (permission.recordAudio === 'prompt' || permission.recordAudio === 'prompt-with-rationale')
    permission = await CapacitorAudioRecorder.requestPermissions();
  if (permission.recordAudio !== 'granted') {
    trace.fail('microphone', String(permission.recordAudio));
    throw new VoicePermissionError('Microphone access is required. Allow it for Shabad Sojhi in the phone\'s Settings.');
  }
  trace.pass('microphone');

  const speech = (options.source ?? 'voice-search') === 'voice-search';
  try {
    const status = await CapacitorAudioRecorder.getRecordingStatus();
    if (status.status !== 'INACTIVE')
      await CapacitorAudioRecorder.cancelRecording().catch(() => undefined);

    await CapacitorAudioRecorder.startRecording({
      sampleRate: 16_000,
      bitRate: 32_000,
      // A spoken search uses the phone's ordinary voice levelling, so the end of speech
      // can be detected. Keertan is recorded untouched.
      audioSessionMode: speech ? AudioSessionMode.Default : AudioSessionMode.Measurement,
      audioSessionCategoryOptions:
        options.source === 'same-device-speaker'
          ? [AudioSessionCategoryOption.MixWithOthers, AudioSessionCategoryOption.DefaultToSpeaker]
          : [AudioSessionCategoryOption.DefaultToSpeaker],
    });
  } catch (error) {
    trace.fail('record', errorMessage(error));
    throw new ListenStepError('record', 'the microphone recording could not start.');
  }

  let stopped = false;
  let stopResultUri = '';
  let stopError = '';
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    try {
      const result = await CapacitorAudioRecorder.stopRecording();
      stopResultUri = result.uri ?? '';
    } catch (error) {
      stopError = errorMessage(error);
    }
  };
  stopActiveSession = stop;
  // Stop when the speaker stops, rather than after a fixed time. Music has no
  // pauses, so for Keertan only the ceiling applies.
  const maxDurationMs = options.maxDurationMs ?? SPEECH_SILENCE.maxDurationMs;
  const detector = createSilenceDetector({
    ...SPEECH_SILENCE,
    maxDurationMs,
    noSpeechMs: speech ? SPEECH_SILENCE.noSpeechMs : maxDurationMs,
    trailingSilenceMs: speech ? SPEECH_SILENCE.trailingSilenceMs : maxDurationMs,
  });
  const startedAt = Date.now();
  let peakLevel = 0;
  let levelsRead = false;
  await new Promise<void>((resolve) => {
    const poll = setInterval(() => {
      void CapacitorAudioRecorder.getCurrentAmplitude()
        .then(({ value }) => {
          levelsRead = true;
          peakLevel = Math.max(peakLevel, value);
          return value;
        })
        .catch(() => 1) // if levels cannot be read, fall back to the ceiling only
        .then((level) => {
          // End early only once speech has been heard and has stopped. A quiet
          // start is not treated as "nothing said": microphone levels differ
          // between phones, so the recording still runs to its ceiling and is sent.
          const verdict = detector.sample(level, Date.now() - startedAt);
          if (verdict === 'stop-after-speech' || verdict === 'stop-max') finishWaiting();
        });
    }, 150);
    const finishWaiting = () => {
      clearInterval(poll);
      resolve();
    };
    const originalStop = stopActiveSession;
    stopActiveSession = async () => {
      await originalStop?.();
      finishWaiting();
    };
  });
  await stop();
  stopActiveSession = null;
  const recordedSeconds = ((Date.now() - startedAt) / 1000).toFixed(1);
  const levelNote = levelsRead ? `loudest level ${Math.round(peakLevel * 100)}%` : 'level not readable';

  if (!stopResultUri) {
    trace.fail('record', stopError || 'no file was produced');
    throw new ListenStepError('record', 'the phone produced no recording.');
  }
  trace.pass('record', `${recordedSeconds} s, ${levelNote}`);

  let audioBase64 = '';
  let mimeType = 'audio/mp4';
  try {
    ({ audioBase64, mimeType } = await withTimeout(readRecording(stopResultUri), READ_TIMEOUT_MS, 'no answer from the phone'));
  } catch (error) {
    trace.fail('read-recording', errorMessage(error));
    throw new ListenStepError('read-recording', 'the recording could not be read back from the phone.');
  } finally {
    // The recording has been read into memory (or cannot be used); do not leave it in the cache.
    await discardRecording(stopResultUri);
  }
  const bytes = base64Bytes(audioBase64);
  const problem = recordingProblem(bytes);
  if (problem) {
    trace.fail('read-recording', problem);
    throw new ListenStepError('read-recording', `${problem}.`);
  }
  trace.pass('read-recording', `${Math.round(bytes / 1024)} KB`);

  const body = JSON.stringify({
    audioBase64,
    mimeType,
    languageCode: 'pa-Guru-IN',
    source: options.source ?? 'voice-search',
  });
  let status = 0;
  let payload: { matches?: string[] } = {};
  let failure = '';
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), SERVICE_TIMEOUT_MS);
    try {
      const recognition = await fetch(enhancedSpeechUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(enhancedSpeechToken ? { 'x-shabad-beta-key': enhancedSpeechToken } : {}),
        },
        body,
        signal: abort.signal,
      });
      status = recognition.status;
      failure = recognition.ok ? '' : `the service answered ${status}`;
      if (recognition.ok) payload = (await recognition.json()) as { matches?: string[] };
    } catch (error) {
      status = 0;
      failure = abort.signal.aborted ? `no answer in ${SERVICE_TIMEOUT_MS / 1000} s` : `not reached (${errorMessage(error)})`;
    } finally {
      clearTimeout(timer);
    }
    if (!failure || !serviceRetryWorthwhile(status) || attempt === 2) break;
    trace.fail('send', `${failure}; trying once more`);
  }
  if (failure) {
    trace.fail('send', failure);
    throw new ListenStepError(
      'send',
      status === 0
        ? 'the speech service could not be reached. Check the internet connection.'
        : `the speech service is unavailable (${status}).`,
    );
  }
  trace.pass('send', `${status}`);

  const matches = uniqueMatches(payload.matches ?? []);
  if (!matches.length) {
    trace.fail('reply', 'no words recognised');
    throw new VoiceNoResultError('No words were recognised in the recording. Try again nearer the sound.');
  }
  trace.pass('reply', `${matches.length} ${matches.length === 1 ? 'transcript' : 'transcripts'}`);
  return matches;
}

/**
 * Reads the finished recording into memory as base64.
 *
 * The file is read through the Filesystem plug-in. Reading it with fetch() looked like a
 * failure on iPhone even when it worked: the iPhone web view serves audio files without an
 * HTTP status, so the reply is marked as not OK for a perfectly good recording. fetch() is kept
 * only as a second way in, and is judged by the bytes it returns, never by its status.
 */
async function readRecording(uri: string): Promise<{ audioBase64: string; mimeType: string }> {
  try {
    const { data } = await Filesystem.readFile({ path: uri });
    const audioBase64 = typeof data === 'string' ? data : await blobToBase64(data);
    if (base64Bytes(audioBase64) > 0) return { audioBase64, mimeType: 'audio/mp4' };
  } catch {
    // fall through to the second way in
  }
  const response = await fetch(Capacitor.convertFileSrc(uri));
  const blob = await response.blob();
  return { audioBase64: await blobToBase64(blob), mimeType: blob.type || 'audio/mp4' };
}

/** Whether the user has agreed to send recordings for enhanced Punjabi recognition. */
export function enhancedSpeechConsentGiven(): boolean {
  try {
    return localStorage.getItem(ENHANCED_SPEECH_CONSENT_KEY) === 'accepted';
  } catch {
    return false;
  }
}

/** Lets Settings grant or withdraw that agreement at any time. */
export function setEnhancedSpeechConsent(accepted: boolean): void {
  try {
    if (accepted) localStorage.setItem(ENHANCED_SPEECH_CONSENT_KEY, 'accepted');
    else localStorage.removeItem(ENHANCED_SPEECH_CONSENT_KEY);
  } catch {
    // Storage unavailable: the question is simply asked again next time.
  }
}

export function enhancedSpeechConfigured(): boolean {
  return Boolean(enhancedSpeechUrl);
}

function enhancedSpeechConsent(): boolean {
  if (enhancedSpeechConsentGiven()) return true;
  const accepted = window.confirm(
    'This device cannot recognise Punjabi speech by itself. Use enhanced Punjabi recognition? A short recording from the microphone is sent over the internet to the Shabad Sojhi speech service, which uses Google Cloud to turn it into text. The recording is not kept. You can turn this off in Settings at any time.',
  );
  if (accepted) setEnhancedSpeechConsent(true);
  return accepted;
}

async function discardRecording(uri: string): Promise<void> {
  if (!uri) return;
  await Filesystem.deleteFile({ path: uri }).catch(() => undefined);
}

async function listenOnWeb(Recognition: WebRecognition, language: string): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const recognizer = new Recognition();
    recognizer.lang = language;
    recognizer.interimResults = false;
    recognizer.maxAlternatives = 5;
    recognizer.onerror = () => reject(new Error('Speech could not be recognised.'));
    recognizer.onresult = (event) =>
      resolve(uniqueMatches(Array.from(event.results[0] ?? [], (item) => item.transcript)));
    recognizer.start();
  });
}

function uniqueMatches(values: Array<string | undefined | null>): string[] {
  return [...new Set(values.map((value) => String(value ?? '').trim()).filter(Boolean))].slice(0, 5);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('Audio encoding failed.'));
    reader.onload = () => resolve(String(reader.result ?? '').replace(/^data:[^,]+,/u, ''));
    reader.readAsDataURL(blob);
  });
}

type WebRecognition = new () => {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  onerror: (() => void) | null;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
};

function webRecognizer(): WebRecognition | null {
  const scope = window as typeof window & {
    SpeechRecognition?: WebRecognition;
    webkitSpeechRecognition?: WebRecognition;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}
