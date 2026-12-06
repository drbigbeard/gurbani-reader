// Settings, the written listening report, About and Help.

import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { useEffect, useRef, useState } from 'react';
import { exportBackup, parseBackup } from '../lib/backup';
import { APP_VERSION } from '../lib/feedback';
import { corpusGateway } from '../lib/gateway';
import { BEEP_LABELS, formatProofReport, RIGHT_LABELS, type ProofReport } from '../lib/listen-proof';
import { listenPlatform, loadListenReports, saveListenReports, whereTheSoundGoes } from '../lib/listen-session';
import { defaultPersonalData, defaultPreferences, type PersonalData } from '../lib/persistence';
import { enhancedSpeechConfigured, enhancedSpeechConsentGiven, setEnhancedSpeechConsent, voiceCapabilityReport } from '../lib/voice-search';
import type { CorpusInfo } from '../types';
import { Appearance, Switch } from './Appearance';
import { copyText, Top } from './common';
import { useStore } from './store';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export function holds(personal: Partial<PersonalData>): string {
  return [
    plural(personal.heard?.length ?? 0, 'Shabad heard', 'Shabads heard'),
    plural(personal.bookmarks?.length ?? 0, 'bookmark', 'bookmarks'),
    plural(Object.keys(personal.notes ?? {}).length, 'note', 'notes'),
  ].join(', ');
}

export function Settings() {
  const { router, prefs, setPrefs, personal, setPersonal, say } = useStore();
  const [sheet, setSheet] = useState(false);
  const [consent, setConsent] = useState(enhancedSpeechConsentGiven());
  const file = useRef<HTMLInputElement>(null);
  const platform = listenPlatform();

  const restore = async (chosen: File | undefined) => {
    if (!chosen) return;
    try {
      const backup = parseBackup(await chosen.text());
      const ok = window.confirm(`Replace what is on this phone (${holds(personal)}) with this backup (${holds(backup.personal)})? This cannot be undone.`);
      if (!ok) return;
      setPersonal({ ...defaultPersonalData, ...backup.personal });
      setPrefs({ ...defaultPreferences, ...backup.preferences, onboardingComplete: true });
      say('Backup restored.');
    } catch (error) {
      say(error instanceof Error ? error.message : 'This file is not a Shabad Sojhi backup.');
    } finally {
      if (file.current) file.current.value = '';
    }
  };

  return (
    <>
      <Top title="Settings" />
      <div className="scroll">
        <div className="page" style={{ gap: 0, paddingTop: 4 }}>
          <section className="panel" style={{ borderTop: 0 }}>
            <h2>Reading</h2>
            <div className="setrow">
              <span>Look</span>
              <span className="seg">
                <button aria-pressed={prefs.look === 'paper'} onClick={() => setPrefs(current => ({ ...current, look: 'paper' }))}>Paper</button>
                <button aria-pressed={prefs.look === 'night'} onClick={() => setPrefs(current => ({ ...current, look: 'night' }))}>Night</button>
                <button aria-pressed={prefs.look === 'auto'} onClick={() => setPrefs(current => ({ ...current, look: 'auto' }))}>As phone</button>
              </span>
            </div>
            <button className="pbtn" onClick={() => setSheet(true)}>Text size, layers and scrolling</button>
          </section>
          <section className="panel">
            <h2>Listening</h2>
            <p>{whereTheSoundGoes()}</p>
            <p className="muted small">One listen lasts about fifteen seconds, a little longer only while the app is unsure, and never more than thirty.</p>
            {platform === 'ios' && enhancedSpeechConfigured() && (
              <div className="setrow">
                <span>Allow the sound to be sent for listening</span>
                <Switch label="Allow the sound to be sent for listening" on={consent} set={value => { setEnhancedSpeechConsent(value); setConsent(value); }} />
              </div>
            )}
            <button className="pbtn" onClick={() => router.push({ name: 'report' })}>Listening report</button>
          </section>
          <section className="panel">
            <h2>Your history, bookmarks and notes</h2>
            <p>On this phone now: {holds(personal)}. They stay on this phone unless you save a backup yourself.</p>
            <div className="linkrow">
              <button className="pbtn" onClick={() => void exportBackup(personal, prefs).catch(() => say('The backup could not be saved.'))}>Save a backup</button>
              <button className="pbtn" onClick={() => file.current?.click()}>Restore a backup</button>
            </div>
            <input ref={file} type="file" accept="application/json,.json" hidden onChange={event => void restore(event.target.files?.[0])} />
          </section>
          <section className="panel">
            <h2>About</h2>
            <div className="linkrow">
              <button className="pbtn" onClick={() => router.push({ name: 'help' })}>How to use</button>
              <button className="pbtn" onClick={() => router.push({ name: 'about' })}>Sources and thanks</button>
            </div>
            <p className="muted small">Shabad Sojhi {APP_VERSION}</p>
          </section>
        </div>
      </div>
      {sheet && <Appearance close={() => setSheet(false)} reading />}
    </>
  );
}

export function Report() {
  const { say } = useStore();
  const [reports, setReports] = useState<ProofReport[]>(() => loadListenReports());
  const [check, setCheck] = useState('');
  const send = async (text: string) => {
    if (Capacitor.isNativePlatform()) {
      try { await Share.share({ title: 'Shabad Sojhi listening report', text, dialogTitle: 'Send the listening report' }); return; } catch { /* fall through to copying */ }
    }
    say((await copyText(text)) ? 'Report copied. Paste it into a message.' : 'Copying is not allowed here.');
  };
  const answer = (change: Partial<ProofReport>) => {
    const next = reports.map((report, index) => (index ? report : { ...report, ...change }));
    saveListenReports(next);
    setReports(next);
  };
  const all = reports.map(formatProofReport).join('\n\n────────\n\n');
  return (
    <>
      <Top title="Listening report" />
      <div className="scroll">
        <div className="page" style={{ gap: 12, paddingTop: 4 }}>
          <p>
            Each time you listen, the app writes down what happened: how long the microphone was on, the words it heard, and the Shabads it offered.
            No sound is kept. If listening goes wrong, send the report so it can be put right.
          </p>
          {!reports.length && <p className="empty">Nothing yet. Listen once from Home and the report appears here.</p>}
          {reports.length > 0 && (
            <div className="linkrow">
              <button className="pbtn main" onClick={() => void send(formatProofReport(reports[0]))}>Send the latest</button>
              {reports.length > 1 && <button className="pbtn" onClick={() => void send(all)}>Send all {reports.length}</button>}
              <button className="pbtn" onClick={() => { if (window.confirm('Remove every listening report from this phone?')) { saveListenReports([]); setReports([]); } }}>Clear</button>
            </div>
          )}
          {reports.length > 0 && (
            <section className="panel">
              <h2>About the latest listen</h2>
              <p className="small muted">Did the phone make its own beep?</p>
              <div className="chips">
                {(Object.keys(BEEP_LABELS) as Array<keyof typeof BEEP_LABELS>).map(key => (
                  <button key={key} className="chip" aria-pressed={reports[0].beep === key} onClick={() => answer({ beep: key })}>{BEEP_LABELS[key]}</button>
                ))}
              </div>
              <p className="small muted">Was the right Shabad shown?</p>
              <div className="chips">
                {(Object.keys(RIGHT_LABELS) as Array<keyof typeof RIGHT_LABELS>).map(key => (
                  <button key={key} className="chip" aria-pressed={reports[0].right === key} onClick={() => answer({ right: key })}>{RIGHT_LABELS[key]}</button>
                ))}
              </div>
            </section>
          )}
          {reports.map(report => <pre key={report.id} className="report">{formatProofReport(report)}</pre>)}
          <section className="panel">
            <h2>For testing</h2>
            <p className="muted small">What this phone's speech recognition says it can do.</p>
            <button className="pbtn" onClick={() => void voiceCapabilityReport().then(found => setCheck(JSON.stringify(found, null, 2))).catch(() => setCheck('The check could not be run on this device.'))}>Check this phone</button>
            {check && <pre className="report">{check}</pre>}
          </section>
        </div>
      </div>
    </>
  );
}

export function About() {
  const [info, setInfo] = useState<CorpusInfo | null>(null);
  useEffect(() => { void corpusGateway.corpusInfo().then(setInfo).catch(() => undefined); }, []);
  return (
    <>
      <Top title="Sources and thanks" />
      <div className="scroll">
        <div className="page" style={{ gap: 0, paddingTop: 4 }}>
          <section className="panel" style={{ borderTop: 0 }}>
            <h2>The text</h2>
            <p>The Gurbani text, its transliteration and the baseline English come from <a href="https://www.banidb.com/" target="_blank" rel="noreferrer">BaniDB</a>, used under its terms.</p>
            <p>The meanings, word meanings and commentary of The Guru Granth Sahib Project are © Sikh Research Institute and are used with permission. <a href="https://gurugranthsahib.io/info/english/project" target="_blank" rel="noreferrer">About the Project</a>.</p>
            <p>Dasam Bani here means the Banis listed under Dasam Banis; it does not mean the complete Dasam Granth.</p>
          </section>
          <section className="panel">
            <h2>Meanings</h2>
            <div className="key">
              <span>The Guru Granth Sahib Project (SikhRI): a solid rail</span>
              <span className="banidb">BaniDB: a dashed rail, shown where the Project has no meaning for a line</span>
            </div>
            <p className="muted small">No meaning in this app is written by a computer. Search and listening only ever show lines of Gurbani from the reading database.</p>
          </section>
          <section className="panel">
            <h2>Typefaces</h2>
            <p>Noto Serif Gurmukhi, Anek Gurmukhi, Source Serif 4 and Figtree, each under the SIL Open Font Licence.</p>
          </section>
          <section className="panel">
            <h2>This copy</h2>
            <p className="muted small">Shabad Sojhi {APP_VERSION}{info ? ` · reading database ${info.corpusReleaseId} · ${info.lineCount.toLocaleString('en-GB')} lines` : ''}</p>
          </section>
        </div>
      </div>
    </>
  );
}

export function Help() {
  const steps: Array<[string, string]> = [
    ['Listen', 'On Home, press Listen and hold the phone towards the keertan, or recite a line yourself. In about fifteen seconds the app shows the Shabad, opened at the line it heard. If it is unsure it shows up to three to choose from.'],
    ['Find the line again', 'While a heard Shabad is open, press “Find the line again” and the app listens for a few seconds and moves to the line now being sung.'],
    ['Search', 'Press the search line on Home and type what you remember, in English letters or Gurmukhi, in any spelling. The first letter of each word also works.'],
    ['Read', 'Under Read are the Banis, Guru Granth Sahib by Ang, the Raags and the contributors. While reading, “Aa” changes the size, the layers shown, and Paper or Night.'],
    ['A word’s meaning', 'Tap any word while reading to see its meaning and how many times it occurs, in that Bani, in that Granth, or in everything.'],
    ['Keep', 'Tap a line while reading to bookmark it or write a note. What you hear and read is kept by itself under Yours.'],
    ['Auto-scroll', 'In a long Bani, the round button at the foot starts the page moving slowly. Touch the page to hold it; set the speed under “Aa”.'],
  ];
  return (
    <>
      <Top title="How to use" />
      <div className="scroll">
        <div className="page" style={{ gap: 0, paddingTop: 4 }}>
          {steps.map(([title, text], index) => (
            <section className="panel" key={title} style={index ? undefined : { borderTop: 0 }}>
              <h2>{title}</h2>
              <p>{text}</p>
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
