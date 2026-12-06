// Pure decision logic for voice recognition. No platform calls live here, so every
// rule can be unit-tested without a phone.

export type VoiceLanguage = 'pa-IN' | 'en-GB';

export type VoiceRoute =
  | { engine: 'apple-on-device' | 'apple-network'; locale: string }
  | { engine: 'android-native'; locale: string }
  | { engine: 'browser'; locale: string }
  | { engine: 'enhanced'; locale: 'pa-Guru-IN' };

export interface VoiceCapabilities {
  platform: 'ios' | 'android' | 'web';
  /** Locales Apple reports for network recognition. Empty when the list could not be read. */
  appleNetworkLocales: string[];
  /** Locales for which Apple on-device recognition reported itself available. */
  appleOnDeviceLocales: string[];
  androidNativeAvailable: boolean;
  browserAvailable: boolean;
  enhancedConfigured: boolean;
}

export const PUNJABI_LOCALES = ['pa-Guru-IN', 'pa-IN', 'pa'];
export const ENGLISH_INDIA_LOCALES = ['en-IN', 'en-GB'];

export function foldLocale(value: string): string {
  return value.replaceAll('_', '-').toLowerCase();
}

export function localeSupported(supported: string[], candidate: string): boolean {
  const folded = foldLocale(candidate);
  return supported.some(locale => foldLocale(locale) === folded);
}

export function routeKey(route: VoiceRoute): string {
  return `${route.engine}:${foldLocale(route.locale)}`;
}

/**
 * Chooses the recognisers to use, best first, for one listening attempt.
 *
 * At most two routes are returned: one platform recogniser and, for Punjabi, the
 * enhanced service as the single fallback. Earlier builds tried up to six Apple
 * routes one after another, each waiting for its full timeout.
 *
 * A platform locale is used only when the platform positively reports it. An
 * unreadable Apple locale list is treated as "not available" for Punjabi, because
 * guessing costs the user a full listening timeout per wrong guess.
 */
export function planVoiceRoutes(
  capabilities: VoiceCapabilities,
  language: VoiceLanguage,
  failedRouteKeys: ReadonlySet<string> = new Set(),
): VoiceRoute[] {
  const candidates = language === 'pa-IN' ? PUNJABI_LOCALES : ENGLISH_INDIA_LOCALES;
  const routes: VoiceRoute[] = [];
  const usable = (route: VoiceRoute) => !failedRouteKeys.has(routeKey(route));

  if (capabilities.platform === 'ios') {
    const onDevice = candidates.find(locale => localeSupported(capabilities.appleOnDeviceLocales, locale));
    const network = candidates.find(locale => localeSupported(capabilities.appleNetworkLocales, locale));
    const apple: VoiceRoute | null = onDevice && usable({ engine: 'apple-on-device', locale: onDevice })
      ? { engine: 'apple-on-device', locale: onDevice }
      : network && usable({ engine: 'apple-network', locale: network })
        ? { engine: 'apple-network', locale: network }
        : language === 'en-GB' && !capabilities.appleNetworkLocales.length
          ? { engine: 'apple-network', locale: 'en-GB' } // English is safe to assume
          : null;
    if (apple && usable(apple)) routes.push(apple);
  } else if (capabilities.platform === 'android') {
    const route: VoiceRoute = { engine: 'android-native', locale: language === 'pa-IN' ? 'pa-IN' : 'en-IN' };
    if (capabilities.androidNativeAvailable && usable(route)) routes.push(route);
  } else if (capabilities.browserAvailable) {
    const route: VoiceRoute = { engine: 'browser', locale: language === 'pa-IN' ? 'pa-IN' : 'en-IN' };
    if (usable(route)) routes.push(route);
  }

  if (language === 'pa-IN' && capabilities.enhancedConfigured)
    routes.push({ engine: 'enhanced', locale: 'pa-Guru-IN' });
  return routes;
}

export function describeRoute(route: VoiceRoute): string {
  switch (route.engine) {
    case 'apple-on-device': return `Apple on-device · ${route.locale}`;
    case 'apple-network': return `Apple Speech · ${route.locale}`;
    case 'android-native': return `Android speech · ${route.locale}`;
    case 'browser': return `Browser speech · ${route.locale}`;
    case 'enhanced': return 'Enhanced Punjabi · pa-Guru-IN';
  }
}

/** True when audio for this route is processed away from the device. */
export function routeSendsAudioOffDevice(route: VoiceRoute): boolean {
  return route.engine !== 'apple-on-device';
}

export interface SilenceOptions {
  /** Level (0..1) above which a sample counts as sound. */
  threshold: number;
  /** Stop after this much continuous quiet, once sound has been heard. */
  trailingSilenceMs: number;
  /** Give up if nothing at all is heard for this long. */
  noSpeechMs: number;
  /** Hard ceiling on the recording. */
  maxDurationMs: number;
}

export const SPEECH_SILENCE: SilenceOptions = {
  threshold: 0.06,
  trailingSilenceMs: 1_100,
  noSpeechMs: 4_000,
  maxDurationMs: 10_000,
};

export type SilenceVerdict = 'continue' | 'stop-after-speech' | 'stop-no-speech' | 'stop-max';

/**
 * Tracks microphone level samples and says when a recording should end, so the
 * user is not kept waiting for a fixed timer after they have finished speaking.
 */
export function createSilenceDetector(options: SilenceOptions) {
  let heardAt: number | null = null;
  let lastSoundAt: number | null = null;
  return {
    sample(level: number, elapsedMs: number): SilenceVerdict {
      if (level >= options.threshold) {
        heardAt ??= elapsedMs;
        lastSoundAt = elapsedMs;
      }
      if (elapsedMs >= options.maxDurationMs) return 'stop-max';
      if (heardAt === null) return elapsedMs >= options.noSpeechMs ? 'stop-no-speech' : 'continue';
      return elapsedMs - (lastSoundAt ?? elapsedMs) >= options.trailingSilenceMs ? 'stop-after-speech' : 'continue';
    },
    heardSound: () => heardAt !== null,
  };
}

/**
 * Turns what a recogniser heard in several consecutive stretches into whole transcripts.
 * Each stretch arrives as a list of alternatives, best first. The first transcript joins
 * the best of every stretch; later ones use each stretch's next alternative where it has one.
 */
export function transcriptsFromSegments(segments: string[][], maxTranscripts = 5): string[] {
  const heard = segments.map(segment => segment.map(text => text.trim()).filter(Boolean)).filter(segment => segment.length);
  if (!heard.length) return [];
  const transcripts: string[] = [];
  const deepest = Math.min(maxTranscripts, Math.max(...heard.map(segment => segment.length)));
  for (let rank = 0; rank < deepest; rank += 1) {
    const transcript = heard.map(segment => segment[Math.min(rank, segment.length - 1)]).join(' ');
    if (!transcripts.includes(transcript)) transcripts.push(transcript);
  }
  return transcripts;
}
