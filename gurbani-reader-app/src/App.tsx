// Shabad Sojhi. Three places: Home, Read, Yours. Screens live in src/ui.

import { exportBackup } from './lib/backup';
import { useEffect, useState } from 'react';
import { corpusGateway } from './lib/gateway';
import { Banis, Mahala9, Sanskar } from './ui/Banis';
import { Contributor, Contributors, Raag, Raags } from './ui/Browse';
import { Heard } from './ui/Heard';
import { Home } from './ui/Home';
import { Listen } from './ui/Listen';
import { Read } from './ui/Read';
import { Reader } from './ui/Reader';
import { Search } from './ui/Search';
import { About, Help, Report, Settings } from './ui/Settings';
import { Word, Words } from './ui/Words';
import { Yours } from './ui/Yours';
import { BACK_HINT } from './ui/back';
import { useRouter, type Entry, type Tab } from './ui/router';
import { StoreProvider, useStore } from './ui/store';

// Listening screens keep their roomier layout but use the app's own colours (owner, 11 Dec 2026).
const LISTENING = new Set(['listen', 'heard']);
const NO_TABS = new Set(['listen', 'heard', 'reader']);
const TABS: Array<[Tab, string]> = [['home', 'Home'], ['read', 'Read'], ['yours', 'Saved']];

function Screen({ entry, active }: { entry: Entry; active: boolean }) {
  const route = entry.route;
  switch (route.name) {
    case 'home': return <Home />;
    case 'listen': return <Listen active={active} resume={route.resume} />;
    case 'heard': return <Heard liveMatch={route.liveMatch} alternatives={route.alternatives} rejected={route.rejected} heardText={route.heardText} unitId={route.unitId} lineId={route.lineId} active={active} />;
    case 'read': return <Read />;
    case 'yours': return <Yours />;
    case 'search': return <Search q={route.q} active={active} />;
    case 'banis': return <Banis group={route.group} />;
    case 'mahala9': return <Mahala9 />;
    case 'sanskar': return <Sanskar />;
    case 'contributors': return <Contributors />;
    case 'contributor': return <Contributor id={route.id} title={route.title} count={route.count} />;
    case 'raags': return <Raags />;
    case 'raag': return <Raag raag={route.raag} />;
    case 'reader': return <Reader kind={route.kind} id={route.id} lineId={route.lineId} active={active} />;
    case 'words': return <Words scope={route.scope} scopeLabel={route.scopeLabel} />;
    case 'word': return <Word lineId={route.lineId} word={route.word} scope={route.scope} scopeLabel={route.scopeLabel} />;
    case 'settings': return <Settings />;
    case 'report': return <Report />;
    case 'about': return <About />;
    case 'help': return <Help />;
  }
}

function Shell() {
  const { router, prefs, personal, setPrefs, message, action, say } = useStore();
  const [ready, setReady] = useState<'opening' | 'ready' | 'failed' | 'sample'>('opening');

  useEffect(() => {
    const dark = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const look = prefs.look === 'auto' ? (dark.matches ? 'night' : 'paper') : prefs.look;
      document.documentElement.dataset.look = look;
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', look === 'night' ? '#101c29' : '#faf7ef');
    };
    apply();
    dark.addEventListener('change', apply);
    return () => dark.removeEventListener('change', apply);
  }, [prefs.look]);

  useEffect(() => {
    corpusGateway.corpusInfo()
      .then(info => setReady(info.buildKind === 'sample-only' || info.buildKind === 'technical_fixture' ? 'sample' : 'ready'))
      .catch(() => setReady('failed'));
  }, []);

  const [card,nextCard]=useState(0);
  const cards=[['Listen','Find the Shabad being sung, or recite a line yourself.'],['Search','Try the first letter of each word in Gurmukhi or English.'],['Read','Tap a word for its meaning. Tap a line to bookmark it or write a note.']];
  const finish=(listen:boolean)=>{setPrefs(p=>({...p,onboardingComplete:true}));if(listen)router.push({name:'listen'})};
  if(ready==='ready'&&!prefs.onboardingComplete)return <div className="app"><div className="scroll"><div className="page center welcome">
    <img width="82" height="82" src="/icon.svg" alt=""/><div className="lab">Shabad Sojhi · {card+1} of 3</div>
    <h1 className="h1">{cards[card][0]}</h1><p>{cards[card][1]}</p>
    <button className="pbtn main" onClick={()=>card<2?nextCard(card+1):finish(true)}>{card<2?'Next':'Listen now'}</button>
    {card===2&&<button className="pbtn" onClick={()=>finish(false)}>Go to Home</button>}</div></div></div>;

  if (ready === 'opening' || ready === 'failed')
    return (
      <div className="app">
        <div className="page center" style={{ flex: 1, justifyContent: 'center' }}>
          <div className="brand"><span className="g" lang="pa-Guru">ਸ਼ਬਦ ਸੋਝੀ</span>Shabad Sojhi</div>
          {ready === 'opening'
            ? <p className="muted">Preparing the Gurbani text.<br />The first time takes a minute or two.</p>
            : <><p>The reading database could not be opened. Keep this installation to protect your notes.</p><button className="pbtn main" onClick={()=>location.reload()}>Try again</button><button className="pbtn" onClick={()=>void exportBackup(personal,prefs).catch(()=>say('Backup failed.'))}>Save a backup</button>{message}</>}
        </div>
      </div>
    );

  const top = router.stack[router.stack.length - 1];
  return (
    <div className="app">
      <div className="stack">
        {router.stack.map(entry => {
          const active = entry === top;
          return (
            <section key={entry.key} className={LISTENING.has(entry.route.name) ? 'screen listening' : 'screen'} aria-hidden={!active}>
              <Screen entry={entry} active={active} />
            </section>
          );
        })}
        {ready === 'sample' && <p className="toast" role="alert">The Gurbani text is not installed in this copy. Install the build again.</p>}
        {message && <p className="toast" role="status">{message}{action && <button onClick={() => { action.run(); say(''); }}>{action.label}</button>}</p>}
        {router.exitHint && <p className="toast" role="status">{BACK_HINT}</p>}
      </div>
      {!NO_TABS.has(top.route.name) && (
        <nav className="nav" aria-label="Places">
          {TABS.map(([tab, label]) => (
            <button key={tab} aria-current={router.tab === tab ? 'page' : undefined} onClick={() => router.goTab(tab)}>{label}</button>
          ))}
        </nav>
      )}
    </div>
  );
}

export default function App() {
  const router = useRouter();
  return <StoreProvider router={router}><Shell /></StoreProvider>;
}
