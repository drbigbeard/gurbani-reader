import { restorePair } from '../lib/personal-store';
import { withListeningCleared } from '../lib/personal-changes';
// Settings, the written listening report, About and Help.

import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { useEffect, useRef, useState } from 'react';
import { MAX_BACKUP_CHARACTERS, exportBackup, parseBackup, prepareRestore } from '../lib/backup';
import { APP_VERSION } from '../lib/feedback';
import { corpusGateway } from '../lib/gateway';
import { BEEP_LABELS, formatProofReport, RIGHT_LABELS, type ProofReport } from '../lib/listen-proof';
import { listeningOption, setListeningOption, listenPlatform, loadListenReports, saveListenReports, whereTheSoundGoes } from '../lib/listen-session';
import { defaultPersonalData, defaultPreferences, type PersonalData } from '../lib/persistence';
import { enhancedSpeechConfigured, enhancedSpeechConsentGiven, setEnhancedSpeechConsent, voiceCapabilityReport } from '../lib/voice-search';
import type { CorpusInfo } from '../types';
import { Appearance, SwitchRow } from './Appearance';
import { Icon } from './icons';
import { copyText, Top } from './common';
import { useStore } from './store';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export function holds(personal: Partial<PersonalData>): string {
  return [
    plural(personal.heard?.length ?? 0, 'Shabad heard', 'Shabads heard'),
    plural(personal.bookmarks?.length ?? 0, 'bookmark', 'bookmarks'),
    plural(Object.keys(personal.notes ?? {}).length, 'note', 'notes'),
    plural(personal.collections?.length??0,'collection','collections'),
    plural(personal.collections?.reduce((n,r)=>n+r.lineIds.length,0)??0,'collection line','collection lines'),
    plural(Object.keys(personal.places??{}).length,'reading place','reading places'),
    plural(personal.history?.length??0,'read entry','read entries'),
    plural(personal.searchHistory?.length??0,'search','searches'),
    plural(personal.myBaniIds?.length??0,'pinned Bani','pinned Banis'),
    plural(personal.savedTerms?.length??0,'saved word','saved words'),
    plural(personal.savedSearches?.length??0,'saved search','saved searches'),
  ].join(', ');
}

export function Settings() {
  const { router, prefs, setPrefs, personal, setPersonal, say } = useStore();
  const [sheet, setSheet] = useState(false);
  const [consent, setConsent] = useState(enhancedSpeechConsentGiven());
  const file = useRef<HTMLInputElement>(null);
  const platform = listenPlatform();
  const [reportsEnabled, enableReports] = useState(listeningOption('reports'));

  const restore = async (chosen: File | undefined) => {
    if (!chosen) return;
    try {
      if (chosen.size>MAX_BACKUP_CHARACTERS*3) throw new Error('Backup file too large.');
      const backup = parseBackup(await chosen.text());
      const { personal: data, preferences: settings } = prepareRestore(backup, { personal: defaultPersonalData, preferences: defaultPreferences });
      const summary = holds(data);
      const original = holds(backup.personal);
      const warning = summary===original?'':'\nBefore removing duplicates and applying history limits: '+original;
      if (!window.confirm('Replace saved data and reading preferences?\nOn phone: '+holds(personal)+'\nWill restore: '+summary+warning+'\nOnly entries in the backup will remain. Save a backup first if needed.')) return;
      await restorePair(data,settings);
      setPersonal(data);
      setPrefs(settings);
      say('Backup restored.');
    } catch (error) {
      say(error instanceof Error ? error.message : 'This file is not a Shabad Sojhi backup.');
    } finally {
      if (file.current) file.current.value = '';
    }
  };

  const go = (label: string, open: () => void) => <button className="readrow" style={{ minHeight: 48 }} onClick={open}><span className="words">{label}</span><Icon name="forward" /></button>;
  return (
    <>
      <Top title="Settings" />
      <div className="scroll">
        <div className="page" style={{ gap: 0, paddingTop: 4 }}>
          <section className="panel">
            <h2>Reading</h2>
            <div className="setrow">
              <span>Look</span>
              <span className="seg">
                <button aria-pressed={prefs.look === 'paper'} onClick={() => setPrefs(current => ({ ...current, look: 'paper' }))}>Paper</button>
                <button aria-pressed={prefs.look === 'night'} onClick={() => setPrefs(current => ({ ...current, look: 'night' }))}>Night</button>
                <button aria-pressed={prefs.look === 'auto'} onClick={() => setPrefs(current => ({ ...current, look: 'auto' }))}>As phone</button>
              </span>
            </div>
            {go('Text size and what is shown', () => setSheet(true))}
          </section>
          <section className="panel">
            <h2>Listening</h2>
            <p>{whereTheSoundGoes()}</p>
            <SwitchRow label="Keep detailed listening reports" on={reportsEnabled} set={on=>{
              if (setListeningOption('reports',on)) enableReports(on); else say('Could not save the change.');
            }}/>
            <p className="small">Reports store recognised words, alternatives and device details on this phone for up to 30 listens. Turning this off keeps existing reports until you clear them.</p>
            {platform === 'ios' && enhancedSpeechConfigured() && (
              <SwitchRow label="Allow the sound to be sent for listening" on={consent} set={value => { setEnhancedSpeechConsent(value); setConsent(value); }} />
            )}
            {go('Listening report', () => router.push({ name: 'report' }))}
          </section>
          <section className="panel">
            <h2>Your history, bookmarks and notes</h2>
            <p>On this phone now: {holds(personal)}. Backups are plain text. They include notes, places, history, searches and settings. Choose a private destination. Detailed listening reports are excluded.</p>
            <div className="pair">
              <button className="pbtn" onClick={() => void exportBackup(personal, prefs).catch(() => say('The backup could not be saved.'))}>Save backup</button>
              <button className="pbtn" onClick={() => file.current?.click()}>Restore backup</button>
            </div>
            <input ref={file} type="file" accept="application/json,.json" hidden onChange={event => void restore(event.target.files?.[0])} />
          </section>
          <section className="panel">
            <h2>About</h2>
            {go('How to use', () => router.push({ name: 'help' }))}
            {go('Sources and thanks', () => router.push({ name: 'about' }))}
            <p className="muted small">Shabad Sojhi {APP_VERSION}</p>
          </section>
          <section className="panel">
            <button className="pbtn" onClick={()=>{if(window.confirm('Clear listening reports, heard history and searches?')){if(!saveListenReports([])){say('Could not clear reports. Try again.');return}setPersonal(withListeningCleared);say('Reports cleared. Saving history changes…')}}}>Clear listening and searches</button>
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
    if (!window.confirm('This report includes recognised speech and device details. Share it?')) return;
    if (Capacitor.isNativePlatform()) {
      try { await Share.share({ title: 'Shabad Sojhi listening report', text, dialogTitle: 'Send the listening report' }); return; } catch { return; }
    }
    say((await copyText(text)) ? 'Report copied. Paste it into a message.' : 'Copying is not allowed here.');
  };
  const answer = (change: Partial<ProofReport>) => {
    const next = reports.map((report, index) => (index ? report : { ...report, ...change }));
    if (saveListenReports(next)) setReports(next); else say('Could not save the report.');
  };
  const all = reports.map(formatProofReport).join('\n\n────────\n\n');
  return (
    <>
      <Top title="Listening report" />
      <div className="scroll">
        <div className="page" style={{ gap: 12, paddingTop: 4 }}>
          <p>
            When detailed reports are enabled, the app writes down what happened: how long the microphone was on, the words it heard, and the Shabads it offered.
            No sound is kept. Check the words and device details before sharing.
          </p>
          {!reports.length && <p className="empty">No reports yet. You can turn on detailed reports in Settings.</p>}
          {reports.length > 0 && (
            <div className="rowbtns">
              <button className="pbtn main" onClick={() => void send(formatProofReport(reports[0]))}>Send the latest</button>
              {reports.length > 1 && <button className="pbtn" onClick={() => void send(all)}>Send all {reports.length}</button>}
              <button className="pbtn" onClick={() => { if (window.confirm('Remove every listening report from this phone?')) { if(saveListenReports([])) setReports([]); else say('Could not clear reports.'); } }}>Clear</button>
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
          <section className="panel">
            <h2>The text</h2>
            <p>Sri Guru Granth Sahib Ji is shown here in full, with Banis from the Dasam Granth and the Vaars of Bhai Gurdas.</p>
            <p>The Gurbani text, its transliteration and the baseline English come from <a href="https://www.banidb.com/" target="_blank" rel="noreferrer">BaniDB</a>, used under its terms.</p>
            <p>The meanings, word meanings and commentary of The Guru Granth Sahib Project are © Sikh Research Institute and are used with permission. <a href="https://gurugranthsahib.io/info/english/project" target="_blank" rel="noreferrer">About the Project</a>.</p>
            <p>Dasam Bani here means the Banis listed under Dasam Banis; it does not mean the complete Dasam Granth.</p>
          </section>
          <section className="panel">
            <h2>Meanings</h2>
            <div className="key">
              <span>The Guru Granth Sahib Project (SikhRI)</span>
              <span className="banidb">BaniDB, where the Project has no meaning for a line</span>
            </div>
            <p className="muted small">No meaning in this app is written by a computer. Search and listening only ever show lines of Gurbani from the reading database.</p>
          </section>
          <section className="panel">
            <h2>Typefaces</h2>
            <p>Noto Serif Gurmukhi and Source Serif 4, each under the SIL Open Font Licence.</p>
          </section>
          <section className="panel">
            <h2>This copy</h2>
            <p className="muted small">Shabad Sojhi {APP_VERSION}{info ? ` · reading database v18 · ${info.lineCount.toLocaleString('en-GB')} lines` : ''}</p>
          </section>
        </div>
      </div>
    </>
  );
}

export function Help() {
  const {setPrefs,router}=useStore();
  const steps: Array<[string, string]> = [
    ['Listen', 'On Home, press Listen and hold the phone towards the keertan, or recite a line yourself. When the match is clear, the Shabad opens by itself; “Not this Shabad” brings the other possibilities back.'],
    ['Find the line again', 'While a heard Shabad is open, press “Find the line again” and the app listens and moves to the line now being sung.'],
    ['Search', 'Press the search line on Home and type what you remember, in English letters or Gurmukhi, or start with initials. The first letter of each word also works.'],
    ['Read', 'Under Read are the Banis, Guru Granth Sahib by Ang, Vaars, Raags, contributors, words and Sanskar readings. While reading, “Aa” changes the size, the layers shown, and Paper or Night.'],
    ['A word’s meaning', 'Tap any word while reading to see its meaning and how many times it occurs, in that Bani, in its source, or in all three.'],
    ['Keep', 'Tap a line while reading to bookmark it or write a note. What you hear and read is kept under Saved.'],
    ['A page that moves by itself', 'In a long Bani, the two arrowheads at the top start the page moving slowly. Slower and Faster show at the foot while it moves. Touch the page to stop it.'],
  ];
  return (
    <>
      <Top title="How to use" />
      <div className="scroll">
        <div className="page" style={{ gap: 0, paddingTop: 4 }}>
          <button className="pbtn" onClick={()=>{router.goTab('home');setPrefs(p=>({...p,onboardingComplete:false}))}}>See the welcome again</button>
          {steps.map(([title, text], index) => (
            <section className="panel" key={title} >
              <h2>{title}</h2>
              <p>{text}</p>
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
