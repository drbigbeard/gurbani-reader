// Evidence for Preview 4: the same journeys pictured before (Preview 3 source) and after.
// Needs the preview running (dev-db-bridge on 5612, vite on 5611).
//   node scripts/preview4-screens.mjs before|after
// Writes to working/preview4/screens/<before|after>. A step that cannot be done is recorded, not hidden.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser } from './lib/cdp.mjs';

const which = process.argv[2] === 'after' ? 'after' : 'before';
const out = resolve(dirname(fileURLToPath(import.meta.url)), `../../working/preview4/screens/${which}`);
mkdirSync(out, { recursive: true });
const URL = 'http://127.0.0.1:5611/';
const facts = { which, missed: [], measures: {}, states: {} };
const top = "([...document.querySelectorAll('.screen[aria-hidden=false]')].at(-1)??document)";
const startsWith = text => `(() => { const e=[...${top}.querySelectorAll('button,summary,[role=button]')].filter(e=>e.getClientRects().length).find(e=>e.textContent.trim().startsWith(${JSON.stringify(text)})); if(!e) return false; e.scrollIntoView({block:'center'}); e.click(); return true; })()`;
const tab = text => `(() => { const e=[...document.querySelectorAll('.nav button')].find(e=>e.textContent.trim()===${JSON.stringify(text)}); if(!e) return false; e.click(); return true; })()`;

const SEED = {
  bookmarks: ['line:banidb:1', 'line:banidb:5140'],
  notes: { 'line:banidb:5140': 'A note written for the pictures. It is long enough to run on to a second line on a narrow phone.' },
};

async function open({ width, height, dark = false, large = false, fresh = false }) {
  const b = await browser({ width, height, dark });
  await b.go(URL);
  if (fresh) return b;
  // Preview 4 keeps "Go to Home" for the last welcome card only (F14); Preview 3 had it on every card.
  if (!(await b.run(startsWith('Go to Home')))) { await b.run(startsWith('Next')); await b.wait(300); await b.run(startsWith('Next')); await b.wait(300); await b.run(startsWith('Go to Home')); }
  await b.wait(400);
  await b.run(`(() => { const p=JSON.parse(localStorage.getItem('gurbani:preferences:v3')); ${dark ? "p.look='night';p.theme='night';" : ''} ${large ? 'p.textScale=1.6;p.transliterationScale=1.4;p.interpretationScale=1.4;' : ''} localStorage.setItem('gurbani:preferences:v3', JSON.stringify(p));
    const d=JSON.parse(localStorage.getItem('gurbani:personal:v1')||'null'); if(d){ d.bookmarks=${JSON.stringify(SEED.bookmarks)}; d.notes=${JSON.stringify(SEED.notes)}; localStorage.setItem('gurbani:personal:v1', JSON.stringify(d)); } })()`);
  await b.go(URL);
  return b;
}

/** Runs one step; a failure is written down and the run carries on. */
async function step(name, fn) {
  try { await fn(); } catch (error) { facts.missed.push(`${name}: ${String(error.message ?? error).slice(0, 160)}`); }
}
const must = async (b, expression, what) => { if (!(await b.run(expression))) throw new Error('not found: ' + what); await b.wait(700); };
/** Back out of any reader or panel to one of the three places, then go Home. */
const home = async b => { for (let i = 0; i < 8 && !(await b.run(`Boolean(document.querySelector('.nav'))`)); i += 1) { await b.run(`document.querySelector('.sheet [aria-label="Close"]')?.click()`); await b.wait(250); await b.run('history.back()'); await b.wait(500); } await b.run(tab('Home')); await b.wait(500); };
const read = async b => { await home(b); await b.run(tab('Read')); await b.wait(700); };
const openAng = async (b, ang) => {
  await read(b);
  await b.type('input[aria-label^="Ang number"]', String(ang));
  await must(b, `(() => { const e=${top}.querySelector('button[aria-label^="Open Ang"]'); if(!e) return false; e.click(); return true; })()`, 'Open Ang');
  await b.wait(1400);
};
const openBani = async (b, name) => {
  await read(b);
  await must(b, startsWith('Banis'), 'Banis row');
  await b.wait(900);
  await b.type('input[aria-label="Find a Bani by name"]', name);
  await must(b, `(() => { const e=${top}.querySelector('.itemrow .item, .list .item'); if(!e) return false; e.click(); return true; })()`, 'Bani ' + name);
  await b.wait(1800);
};
const readerFacts = b => b.run(`JSON.stringify((() => { const s=${top}; const lines=[...s.querySelectorAll('.rline')]; const t=s.querySelector('.top');
  return { top:t?.innerText.replace(/\\n/g,' / ')??'', lines:lines.length, first:lines.slice(0,5).map(e=>(e.querySelector('.g')?.textContent??'').slice(0,40)), last:lines.slice(-3).map(e=>(e.querySelector('.g')?.textContent??'').slice(0,40)),
    barHidden:Boolean(s.querySelector('.reader.barhidden')), sideOverflow:document.documentElement.scrollWidth>innerWidth,
    wideLines:lines.filter(e=>e.scrollWidth>e.clientWidth+1).length }; })())`).then(JSON.parse);
const toEnd = async b => { await b.run(`(() => { const s=${top}.querySelector('.scroll'); s.scrollTop=s.scrollHeight; })()`); await b.wait(700); };
const smallTargets = b => b.run(`JSON.stringify([...${top}.querySelectorAll('button,a,input,summary,[role=button],[role=switch]')].filter(e=>e.getClientRects().length).map(e=>{const r=e.getBoundingClientRect();return {what:(e.getAttribute('aria-label')||e.textContent.trim()).slice(0,28),w:Math.round(r.width),h:Math.round(r.height)}}).filter(r=>r.h<48||r.w<48))`).then(JSON.parse);
const shot = (b, name) => b.shot(resolve(out, name + '.png'));

// ---- First open -------------------------------------------------------------------------------
{
  const b = await open({ width: 375, height: 812, fresh: true });
  await step('welcome', async () => {
    await shot(b, '01-welcome-1');
    await b.run(startsWith('Next')); await b.wait(400); await b.run(startsWith('Next')); await b.wait(400);
    await shot(b, '01-welcome-3');
    facts.states.welcomeLast = await b.buttons();
  });
  await b.close();
}

// ---- Main set at 375 x 812 --------------------------------------------------------------------
{
  const b = await open({ width: 375, height: 812 });
  await step('home', async () => { await shot(b, '02-home'); facts.measures.home = await smallTargets(b); });
  await step('read', async () => { await read(b); await shot(b, '03-read'); facts.measures.read = await smallTargets(b); facts.states.read = await b.buttons(); });
  await step('nitnem', async () => { await must(b, startsWith('Nitnem'), 'Nitnem'); await shot(b, '04-nitnem'); facts.states.nitnem = await b.run(`[...${top}.querySelectorAll('.item')].map(e=>e.innerText.replace(/\\n/g,' / ')).join(' | ')`); });
  await step('banis', async () => { await read(b); await must(b, startsWith('Banis'), 'Banis'); await b.wait(900); await shot(b, '05-banis'); facts.measures.banis = await smallTargets(b);
    for (const name of ['Jaitsree', 'Vaar Sat', 'Karhal', 'Ghor']) { await b.type('input[aria-label="Find a Bani by name"]', name); facts.states['banis ' + name] = await b.run(`[...${top}.querySelectorAll('.list .item')].map(e=>e.innerText.replace(/\\n/g,' / ')).join(' | ')`); if (name === 'Jaitsree') await shot(b, '05-banis-jaitsree'); } });
  await step('contributors', async () => { await read(b); await must(b, startsWith('Contributors'), 'Contributors'); await b.wait(900); await must(b, startsWith('Bhatts'), 'Bhatts chip'); await shot(b, '06-contributors-bhatts');
    facts.states.bhatts = await b.run(`[...${top}.querySelectorAll('.list .item .name')].map(e=>e.textContent).join(' | ')`);
    await must(b, startsWith('Gursikhs'), 'Gursikhs chip'); facts.states.gursikhs = await b.run(`[...${top}.querySelectorAll('.list .item .name')].map(e=>e.textContent).join(' | ')`); await shot(b, '06-contributors-gursikhs'); });
  await step('raags', async () => { await read(b); await must(b, startsWith('Raags'), 'Raags'); await b.wait(900); await shot(b, '07-raags'); await toEnd(b); await shot(b, '07-raags-foot'); });

  // Reading a Bani: top, word panel, line panel, note, Aa, end.
  await step('japji', async () => {
    await openBani(b, 'Jap Ji'); await shot(b, '10-japji-top'); facts.states.japji = await readerFacts(b); facts.measures.reader = await smallTargets(b);
    await must(b, `(() => { const e=${top}.querySelectorAll('.rline:not(.head) .w')[3]; if(!e) return false; e.click(); return true; })()`, 'a word'); await b.wait(900);
    await shot(b, '11-word-panel'); facts.measures.wordPanel = await smallTargets(b);
    facts.states.wordPanel = await b.run(`JSON.stringify((() => { const s=document.querySelector('.sheet'); const r=s.getBoundingClientRect(); return { share:Math.round(r.height/innerHeight*100)+'%', buttons:[...s.querySelectorAll('button')].filter(e=>e.getClientRects().length).map(e=>(e.getAttribute('aria-label')||e.textContent.trim()).slice(0,24)), cut:[...s.querySelectorAll('button')].filter(e=>e.getClientRects().length&&e.getBoundingClientRect().bottom>innerHeight+1).length, text:s.innerText.slice(0,260) }; })())`).then(JSON.parse);
    await must(b, `(() => { const e=${top}.querySelectorAll('.rline:not(.head) .w')[1]; if(!e) return false; e.click(); return true; })()`, 'another word'); await b.wait(700);
    facts.states.swapKeepsPanel = await b.run(`Boolean(document.querySelector('.sheet'))`);
    await shot(b, '11-word-panel-swapped');
    await b.run(startsWith('Add note')) || await b.run(startsWith('Edit note')) || await b.run(startsWith('Note')); await b.wait(600);
    await shot(b, '12-note'); facts.states.note = await b.run(`JSON.stringify({ area:Boolean(document.querySelector('.sheet textarea')), buttons:[...document.querySelectorAll('.sheet button')].filter(e=>e.getClientRects().length).map(e=>(e.getAttribute('aria-label')||e.textContent.trim()).slice(0,24)) })`).then(JSON.parse);
    await b.run(`(() => { const e=document.querySelector('.sheet [aria-label="Close"]'); e?.click(); })()`); await b.wait(400);
    await b.run(`(() => { const e=document.querySelector('.sheet [aria-label="Close"]'); e?.click(); })()`); await b.wait(400);
    await must(b, `(() => { const e=${top}.querySelector('[aria-label="Appearance"]'); if(!e) return false; e.click(); return true; })()`, 'Aa'); await b.wait(600);
    await shot(b, '13-aa-panel'); facts.measures.aa = await smallTargets(b);
    facts.states.aa = await b.run(`JSON.stringify((() => { const s=document.querySelector('.sheet'); const r=s.getBoundingClientRect(); return { share:Math.round(r.height/innerHeight*100)+'%', dim:getComputedStyle(document.querySelector('.backdrop')).backgroundColor, heads:[...s.querySelectorAll('h2')].map(e=>e.textContent) }; })())`).then(JSON.parse);
    await b.run(`document.querySelector('.sheet [aria-label="Close"]')?.click()`); await b.wait(400);
    await toEnd(b); await shot(b, '14-japji-end');
  });
  await step('rehras top', async () => { await home(b); await openBani(b, 'Rehras'); await shot(b, '15-rehras-top'); facts.states.rehras = await readerFacts(b); });
  await step('sohila top', async () => { await home(b); await openBani(b, 'Sohila'); await shot(b, '16-sohila-top'); facts.states.sohila = await readerFacts(b); });
  await step('chaupai end', async () => { await home(b); await openBani(b, 'Chaupai'); facts.states.chaupai = await readerFacts(b); await toEnd(b); await shot(b, '17-chaupai-end'); });
  await step('sukhmani intro', async () => { await home(b); await openBani(b, 'Sukhmani'); await b.run(`${top}.querySelector('details summary')?.click()`); await b.wait(500); await shot(b, '18-introduction'); });

  // Reading by Ang and by Shabad.
  await step('ang 1389', async () => { await home(b); await openAng(b, 1389); await shot(b, '20-ang-1389'); facts.states.ang1389 = await readerFacts(b);
    await b.run(`(() => { const e=${top}.querySelector('[data-line="line:banidb:58958"]'); e?.scrollIntoView({block:'center'}); })()`); await b.wait(600); await shot(b, '20-ang-1389-boundary'); });
  await step('ang 1410', async () => { await home(b); await openAng(b, 1410); await shot(b, '21-ang-1410'); });
  await step('ang 176 and a Shabad', async () => { await home(b); await openAng(b, 176); await shot(b, '22-ang-176');
    await must(b, `(() => { const e=${top}.querySelectorAll('.rline:not(.head)')[4]; if(!e) return false; e.click(); return true; })()`, 'a line'); await b.wait(800);
    await shot(b, '23-line-panel'); facts.states.linePanel = await b.run(`[...document.querySelectorAll('.sheet button')].filter(e=>e.getClientRects().length).map(e=>(e.getAttribute('aria-label')||e.textContent.trim()).slice(0,24)).join(' | ')`);
    await must(b, startsWith('Open'), 'Open the Shabad') ; await b.wait(1500);
    await shot(b, '24-shabad'); facts.states.shabad = await readerFacts(b);
    await toEnd(b); await shot(b, '24-shabad-end'); });

  // Words, Saved, Settings, Search.
  await step('words', async () => { await home(b); await read(b); await must(b, startsWith('Words'), 'Words'); await b.wait(1500); await shot(b, '30-words'); facts.measures.words = await smallTargets(b);
    await must(b, `(() => { const e=${top}.querySelector('.list .item'); if(!e) return false; e.click(); return true; })()`, 'a word row'); await b.wait(1500); await shot(b, '31-word'); });
  await step('saved', async () => { await home(b); await b.run(tab('Saved')); await b.wait(700); await shot(b, '32-saved-history'); facts.measures.saved = await smallTargets(b);
    await must(b, startsWith('Bookmarks'), 'Bookmarks tab'); await b.wait(900); await shot(b, '33-saved-bookmarks');
    await must(b, startsWith('Notes'), 'Notes tab'); await b.wait(900); await shot(b, '34-saved-notes'); });
  await step('settings', async () => { await read(b); await must(b, startsWith('Help and settings'), 'Help and settings'); await b.wait(700); await shot(b, '35-settings'); facts.measures.settings = await smallTargets(b); await toEnd(b); await shot(b, '35-settings-foot'); });
  await step('search', async () => { await home(b); await b.click('.field'); await b.type('input[aria-label="Search Gurbani"]', 'ਗਪ'); await b.wait(900);
    await b.run(`${top}.querySelector('.results').dispatchEvent(new WheelEvent('wheel',{bubbles:true,deltaY:40}))`); await b.wait(600); await shot(b, '36-search-ਗਪ');
    facts.states.searchGP = await b.run(`[...${top}.querySelectorAll('.hits > .result')].slice(0,8).map(e=>(e.dataset.row??'')+' '+(e.querySelector('.meta')?.textContent??'')).join(' | ')`); });
  await b.close();
}

// ---- Other sizes, colours and type ------------------------------------------------------------
for (const view of [{ width: 320, height: 568, name: '320x568' }, { width: 360, height: 640, name: '360x640' }, { width: 375, height: 812, name: '375x812' }, { width: 412, height: 915, name: '412x915' }, { width: 812, height: 375, name: 'landscape-812x375' },
  { width: 375, height: 812, name: 'night-375x812', dark: true }, { width: 360, height: 640, name: 'large-type-360x640', large: true }]) {
  const b = await open(view);
  const m = (facts.measures[view.name] = {});
  await step(view.name + ' home', async () => { await shot(b, `50-${view.name}-home`); m.homeOverflow = await b.run('document.documentElement.scrollWidth>innerWidth'); });
  await step(view.name + ' read', async () => { await read(b); await shot(b, `50-${view.name}-read`); });
  await step(view.name + ' reader', async () => { await openBani(b, 'Jap Ji'); await shot(b, `50-${view.name}-reader`); m.reader = await readerFacts(b);
    await must(b, `(() => { const e=${top}.querySelectorAll('.rline:not(.head) .w')[3]; if(!e) return false; e.click(); return true; })()`, 'a word'); await b.wait(900);
    await shot(b, `50-${view.name}-word-panel`);
    m.wordPanel = await b.run(`JSON.stringify((() => { const s=document.querySelector('.sheet'); const r=s.getBoundingClientRect(); const w=document.querySelector('.w.on')?.getBoundingClientRect(); return { share:Math.round(r.height/innerHeight*100)+'%', cut:[...s.querySelectorAll('button')].filter(e=>e.getClientRects().length&&(e.getBoundingClientRect().bottom>innerHeight+1||e.getBoundingClientRect().top<r.top-1)).length, wordVisible:Boolean(w&&w.bottom<=r.top+1&&w.top>=0) }; })())`).then(JSON.parse);
    await b.run(`document.querySelector('.sheet [aria-label="Close"]')?.click()`); await b.wait(400);
    await must(b, `(() => { const e=${top}.querySelector('[aria-label="Appearance"]'); if(!e) return false; e.click(); return true; })()`, 'Aa'); await b.wait(600);
    await shot(b, `50-${view.name}-aa-panel`);
    m.aaShare = await b.run(`Math.round(document.querySelector('.sheet').getBoundingClientRect().height/innerHeight*100)+'%'`); });
  await step(view.name + ' saved', async () => { await home(b); await b.run(tab('Saved')); await b.wait(600); await b.run(startsWith('Notes')); await b.wait(900); await shot(b, `50-${view.name}-saved-notes`); });
  await b.close();
}
writeFileSync(resolve(out, 'facts.json'), JSON.stringify(facts, null, 1) + '\n');
console.log('missed:', JSON.stringify(facts.missed, null, 1));
console.log(JSON.stringify(facts.states, null, 1).slice(0, 6000));
