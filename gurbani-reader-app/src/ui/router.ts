// Three places (Home, Read, Yours) and a stack of screens on top of each. Screens lower in
// the stack stay mounted, so going back returns to the same list at the same place.

import { App as NativeApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { WordScope } from '../types';
import { backStep, BACK_WINDOW_MS } from './back';

export type Tab = 'home' | 'read' | 'yours';

export type Route =
  | { name: Tab }
  | { name: 'search'; q?: string }
  | { name: 'listen'; preview?: string; resume?: import('./Listen').ListenResume }
  | { name: 'heard'; unitId: string; lineId: string | null; heardText: string; liveMatch?:boolean; alternatives?:import('../lib/listen-session').ListenCandidate[]; rejected?: string[] }
  | { name: 'banis'; group?: string }
  | { name: 'mahala9' }
  | { name: 'sanskar' }
  | { name: 'contributors' }
  | { name: 'contributor'; id: string; title: string; count: number }
  | { name: 'raags' }
  | { name: 'raag'; raag: string }
  | { name: 'reader'; kind: 'bani' | 'shabad' | 'ang' | 'vaar'; id: string; lineId?: string | null }
  | { name: 'words'; scope?: WordScope; scopeLabel?: string }
  | { name: 'word'; word: string; lineId?: string; scope?: WordScope; scopeLabel?: string }
  | { name: 'settings' }
  | { name: 'report' }
  | { name: 'about' }
  | { name: 'help' };

export interface Entry {
  key: number;
  route: Route;
}

export const OVERLAY_CLOSE_EVENT = 'sojhi:close-overlay';
const isTab = (name: string): name is Tab => name === 'home' || name === 'read' || name === 'yours';
let nextKey = 1;

export function useRouter() {
  const [stack, setStack] = useState<Entry[]>([{ key: 0, route: { name: 'home' } }]);
  const [exitHint, setExitHint] = useState(false);
  const lastHint = useRef(0);
  const stackRef = useRef(stack);
  stackRef.current = stack;
  // Pops caused by our own history.go() when switching place: the stack is already set.
  const ignorePops = useRef(0);

  useEffect(() => {
    history.replaceState({ depth: 0 }, '');
    const onPop = () => {
      if (ignorePops.current > 0) { ignorePops.current -= 1; return; }
      setStack(current => (current.length > 1 ? current.slice(0, -1) : current));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const push = useCallback((route: Route) => {
    history.pushState({ depth: stackRef.current.length }, '');
    setStack(current => [...current, { key: nextKey++, route }]);
  }, []);

  /** Replaces the screen on top (used when one listening screen hands over to the next). */
  const replace = useCallback((route: Route) => {
    setStack(current => [...current.slice(0, -1), { key: nextKey++, route }]);
  }, []);

  const back = useCallback(() => {
    if (stackRef.current.length > 1) history.back();
  }, []);

  /** Goes to one of the three places, leaving nothing stacked above it. */
  const goTab = useCallback((tab: Tab) => {
    const depth = stackRef.current.length - 1;
    if (depth > 0) { ignorePops.current += 1; history.go(-depth); }
    setStack([{ key: nextKey++, route: { name: tab } }]);
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let remove: (() => Promise<void>) | undefined;
    void NativeApp.addListener('backButton', () => {
      const keys=document.querySelector<HTMLButtonElement>(".screen[aria-hidden=false] .gkeys [data-close]");
      const current = stackRef.current;
      const step = backStep({ keysOpen: Boolean(keys), overlayOpen: Boolean(document.querySelector('.screen[aria-hidden=false] [data-overlay]')), depth: current.length, atHome: current[0].route.name === 'home', lastHintAt: lastHint.current, now: Date.now() });
      if (step === 'keys') keys?.click();
      else if (step === 'overlay') window.dispatchEvent(new CustomEvent(OVERLAY_CLOSE_EVENT));
      else if (step === 'pop') history.back();
      else if (step === 'home') goTab('home');
      else if (step === 'hint') { lastHint.current = Date.now(); setExitHint(true); window.setTimeout(() => setExitHint(false), BACK_WINDOW_MS); }
      else void NativeApp.minimizeApp();
    }).then(handle => { remove = () => handle.remove(); });
    return () => { void remove?.(); };
  }, [goTab]);

  const top = stack[stack.length - 1].route;
  const root = stack[0].route.name;
  return { stack, top, tab: (isTab(root) ? root : 'home') as Tab, push, replace, back, goTab, exitHint };
}

export type Router = ReturnType<typeof useRouter>;
