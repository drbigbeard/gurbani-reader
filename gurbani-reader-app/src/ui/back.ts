// What the phone's Back button does, decided in one place so it can be tested without a phone.
// The owner's ruling B5 asks for two presses at Home; the independent audit (X8) disputes it.
// Until the owner settles that, BACK_TWICE stays off and one press leaves, as in Preview 3.

export const BACK_TWICE = false;
export const BACK_WINDOW_MS = 2000;
export const BACK_HINT = 'Press Back again to leave';

export type BackStep = 'keys' | 'overlay' | 'pop' | 'home' | 'hint' | 'leave';

export function backStep(state: { keysOpen: boolean; overlayOpen: boolean; depth: number; atHome: boolean; lastHintAt: number; now: number }, twice = BACK_TWICE): BackStep {
  if (state.keysOpen) return 'keys';
  if (state.overlayOpen) return 'overlay';
  if (state.depth > 1) return 'pop';
  if (!state.atHome) return 'home';
  if (!twice) return 'leave';
  return state.now - state.lastHintAt <= BACK_WINDOW_MS ? 'leave' : 'hint';
}
