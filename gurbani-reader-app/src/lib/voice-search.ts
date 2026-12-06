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
  PUNJABI_LOCALES,
  SPEECH_SILENCE,
  createSilenceDetector,
  describeRoute,
  localeSupported,
  planVoiceRoutes,
  routeKey,
  transcriptsFromSegments,
  type VoiceCapabilities,
  type VoiceRoute,
} from './voice-routing';

interface VoiceSearchPlugin {
  available(): Promise<{ available: boolean }>;
  listen(options: { language: string }): Promise<{ matches: string[] }>;
  /** Android only: listens inside the app for the whole duration, restarting after each pause. */
  listenContinuous(options: { language: string; maxDurationMs: number }): Promise<{ segments: string[][] }>;
  stopContinuous(): Promise<void>;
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
      capabilities.appleNetworkLocales = (await SpeechRecognition.getSupportedLanguages()).languages;
    } catch {
      capabilities.appleNetworkLocales = [];
    }
    const probes = await Promise.all(
      [...PUNJABI_LOCALES, ...ENGLISH_INDIA_LOCALES].map(async (locale) => {
        try {
          return (await SpeechRecognition.isOnDeviceRecognitionAvailable({ language: locale })).available ? locale : '';
        } catch {
          return '';
        }
      }),
    );
    capabilities.appleOnDeviceLocales = probes.filter(Boolean);
  } else if (capabilities.platform === 'android') {
    try {
      capabilities.androidNativeAvailable = (await NativeVoiceSearch.available()).available;
    } catch {
      capabilities.androidNativeAvailable = false;
    }
  } else {
    capabilities.browserAvailable = Boolean(webRecognizer());
  }
  return capabilities;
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
  const routes = planVoiceRoutes(await prepareVoiceSearch(), language, failedRoutes);

  for (const route of routes) {
    try {
      const matches = await listenOnRoute(route, options);
      if (matches.length) {
        lastRoute = describeRoute(route);
        return matches;
      }
    } catch (error) {
      // Permission refusals are the user's answer, not a broken recogniser.
      if (!(error instanceof VoicePermissionError) && !(error instanceof VoiceNoResultError)) failedRoutes.add(routeKey(route));
      errors.push(errorMessage(error));
    }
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
      ? `Punjabi recognition could not produce a transcript.${detail ? ` ${detail}` : ''}`
      : `Voice recognition could not produce a transcript.${detail ? ` ${detail}` : ''}`,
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
      });
      const transcripts = uniqueMatches(transcriptsFromSegments(segments ?? []));
      if (transcripts.length) return transcripts;
    } catch (error) {
      if (errorCode(error) === 'PERMISSION') throw new VoicePermissionError(errorMessage(error));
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
  if (!enhancedSpeechConsent())
    throw new VoicePermissionError('Enhanced Punjabi recognition was not enabled.');

  let permission = await CapacitorAudioRecorder.checkPermissions();
  if (permission.recordAudio === 'prompt' || permission.recordAudio === 'prompt-with-rationale')
    permission = await CapacitorAudioRecorder.requestPermissions();
  if (permission.recordAudio !== 'granted')
    throw new VoicePermissionError('Microphone access is required for enhanced Punjabi recognition.');

  const status = await CapacitorAudioRecorder.getRecordingStatus();
  if (status.status !== 'INACTIVE')
    await CapacitorAudioRecorder.cancelRecording().catch(() => undefined);

  await CapacitorAudioRecorder.startRecording({
    sampleRate: 16_000,
    bitRate: 32_000,
    audioSessionMode: AudioSessionMode.Measurement,
    audioSessionCategoryOptions:
      options.source === 'same-device-speaker'
        ? [AudioSessionCategoryOption.MixWithOthers, AudioSessionCategoryOption.DefaultToSpeaker]
        : [AudioSessionCategoryOption.DefaultToSpeaker],
  });

  let stopped = false;
  let stopResultUri = '';
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    const result = await CapacitorAudioRecorder.stopRecording();
    stopResultUri = result.uri ?? '';
  };
  stopActiveSession = stop;
  // Stop when the speaker stops, rather than after a fixed time. Music has no
  // pauses, so for Keertan only the ceiling applies.
  const maxDurationMs = options.maxDurationMs ?? SPEECH_SILENCE.maxDurationMs;
  const speech = (options.source ?? 'voice-search') === 'voice-search';
  const detector = createSilenceDetector({
    ...SPEECH_SILENCE,
    maxDurationMs,
    noSpeechMs: speech ? SPEECH_SILENCE.noSpeechMs : maxDurationMs,
    trailingSilenceMs: speech ? SPEECH_SILENCE.trailingSilenceMs : maxDurationMs,
  });
  const startedAt = Date.now();
  await new Promise<void>((resolve) => {
    const poll = setInterval(() => {
      void CapacitorAudioRecorder.getCurrentAmplitude()
        .then(({ value }) => value)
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

  if (!stopResultUri) throw new Error('The enhanced recogniser did not receive an audio recording.');
  const response = await fetch(Capacitor.convertFileSrc(stopResultUri));
  if (!response.ok) throw new Error('The recorded audio could not be prepared for recognition.');
  const blob = await response.blob();
  const audioBase64 = await blobToBase64(blob);
  // The recording has been read into memory; do not leave it in the cache.
  await discardRecording(stopResultUri);

  const recognition = await fetch(enhancedSpeechUrl, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(enhancedSpeechToken ? { 'x-shabad-beta-key': enhancedSpeechToken } : {}),
    },
    body: JSON.stringify({
      audioBase64,
      mimeType: blob.type || 'audio/mp4',
      languageCode: 'pa-Guru-IN',
      source: options.source ?? 'voice-search',
    }),
  });
  if (!recognition.ok)
    throw new Error(`Enhanced Punjabi recognition is unavailable (${recognition.status}).`);
  const payload = (await recognition.json()) as { matches?: string[] };
  return uniqueMatches(payload.matches ?? []);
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
