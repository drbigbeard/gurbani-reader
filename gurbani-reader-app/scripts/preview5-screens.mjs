// Evidence for Preview 5: the same journeys pictured before (untouched Preview 4 source) and after.
//   node scripts/preview5-screens.mjs before|after [only-name-part]
// "after" needs this app's preview (dev-db-bridge on 5612, vite on 5611); "before" needs the
// Preview 4 source served the same way on 5614 and 5613. Writes to working/preview5/screens/<which>.
// A step that cannot be done is written down in facts.json, not hidden. The microphone is stood
// in for by fixed words in the address (#heard=...), so nothing here proves real listening.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser } from './lib/cdp.mjs';

const which = process.argv[2] === 'after' ? 'after' : 'before';
const only = process.argv[3] ?? '';
const out = resolve(dirname(fileURLToPath(import.meta.url)), `../../working/preview5/screens/${which}`);
mkdirSync(out, { recursive: true });
const URL = which === 'after' ? 'http://127.0.0.1:5611/' : 'http://127.0.0.1:5613/';
const facts = { which, url: URL, missed: [], states: {}, measures: {} };
const top = "([...document.querySelectorAll('.screen[aria-hidden=false]')].at(-1)??document)";
const startsWith = text => `(() => { const e=[...${top}.querySelectorAll('button,summary,[role=button]')].filter(e=>e.getClientRects().length).find(e=>e.textContent.trim().startsWith(${JSON.stringify(text)})); if(!e) return false; e.scrollIntoView({block:'center'}); e.click(); return true; })()`;
const tab = text => `(() => { const e=[...document.querySelectorAll('.nav button')].find(e=>e.textContent.trim()===${JSON.stringify(text)}); if(!e) return false; e.click(); return true; })()`;
const text = `${top}.innerText.replace(/\\n+/g,' / ').slice(0,600)`;

// Fixed words standing in for the recogniser. Each is a line held in the database, said in
// present-day spelling, chosen from the listening test bench (working/preview5/listening).
const HEARD = {
  found: 'ਹੈ ਤਿਸ ਨੋ ਤਿਲ ਨ ਤਮਾਇ',          // strong, with two other possibilities
  choices: 'ਨਾਨਕ ਨਦਰੀ ਪਾਈਐ',              // three opening words shared by several Shabads
  nothing: 'testing one two three testing', // speech that is not Gurbani
  shared: 'ਜੇ ਕੋ ਮੰਨ ਜਾਣੈ ਮਨ ਕੋਇ',            // line:banidb:90 as the bench hands it over; it closes four Pauris of Jap Ji Sahib
};

async function open({ width, height, dark = false, large = false, hash = '' }) {
  const b = await browser({ width, height, dark });
  await b.go(URL);
  if (!(await b.run(startsWith('Go to Home')))) { await b.run(startsWith('Next')); await b.wait(300); await b.run(startsWith('Next')); await b.wait(300); await b.run(startsWith('Go to Home')); }
  await b.wait(400);
  await b.run(`(() => { const p=JSON.parse(localStorage.getItem('gurbani:preferences:v3')); ${dark ? "p.look='night';p.theme='night';" : ''} ${large ? 'p.textScale=1.6;p.transliterationScale=1.4;p.interpretationScale=1.4;' : ''} localStorage.setItem('gurbani:preferences:v3', JSON.stringify(p)); })()`);
  await b.go(URL + hash);
  return b;
}
async function step(name, fn) {
  if (only && !name.includes(only)) return;
  try { await fn(); } catch (error) { facts.missed.push(`${name}: ${String(error.message ?? error).slice(0, 200)}`); }
}
const must = async (b, expression, what) => { if (!(await b.run(expression))) throw new Error('not found: ' + what); await b.wait(700); };
const shot = (b, name) => b.shot(resolve(out, name + '.png'));
const until = async (b, expression, ms = 9000) => { for (let waited = 0; waited < ms; waited += 250) { if (await b.run(expression)) return true; await b.wait(250); } return false; };
const home = async b => { for (let i = 0; i < 8 && !(await b.run(`Boolean(document.querySelector('.nav'))`)); i += 1) { await b.run(`document.querySelector('.sheet [aria-label="Close"]')?.click()`); await b.wait(250); await b.run('history.back()'); await b.wait(500); } await b.run(tab('Home')); await b.wait(500); };
const read = async b => { await home(b); await b.run(tab('Read')); await b.wait(700); };
const setHash = (b, hash) => b.run(`location.hash=${JSON.stringify(hash)}`);
const listen = async (b, heard) => { await home(b); await setHash(b, heard ? 'heard=' + encodeURIComponent(heard) : 'none'); await must(b, `(() => { const e=document.querySelector('.ring'); if(!e) return false; e.click(); return true; })()`, 'Listen'); };
const openAng = async (b, ang) => {
  await read(b);
  await b.type('input[aria-label^="Ang number"]', String(ang));
  await must(b, `(() => { const e=${top}.querySelector('button[aria-label^="Open Ang"]'); if(!e) return false; e.click(); return true; })()`, 'Open Ang');
  await b.wait(1400);
};
const openShabad = async (b, ang, lineId) => {
  await openAng(b, ang);
  await must(b, `(() => { const e=${top}.querySelector('[data-line="${lineId}"]'); if(!e) return false; e.scrollIntoView({block:'center'}); e.click(); return true; })()`, 'line ' + lineId);
  await must(b, startsWith('Open'), 'Open Shabad'); await b.wait(1500);
};
const openBani = async (b, name) => {
  await read(b);
  await must(b, startsWith('Banis'), 'Banis row'); await b.wait(900);
  await b.type('input[aria-label="Find a Bani by name"]', name);
  await must(b, `(() => { const e=${top}.querySelector('.itemrow .item, .list .item'); if(!e) return false; e.click(); return true; })()`, 'Bani ' + name);
  await b.wait(1800);
};
const toEnd = async b => { await b.run(`(() => { const s=${top}.querySelector('.scroll'); s.scrollTop=s.scrollHeight; })()`); await b.wait(700); };
const smallTargets = b => b.run(`JSON.stringify([...${top}.querySelectorAll('button,a,input,summary,[role=button],[role=switch]')].filter(e=>e.getClientRects().length).map(e=>{const r=e.getBoundingClientRect();return {what:(e.getAttribute('aria-label')||e.textContent.trim()).slice(0,28),w:Math.round(r.width),h:Math.round(r.height)}}).filter(r=>r.h<48||r.w<48))`).then(JSON.parse);
const overflow = b => b.run('document.documentElement.scrollWidth>innerWidth');
const startMoving = `(() => { const e=${top}.querySelector('[aria-label="Move the page by itself"], [aria-label="Start auto-scroll"]'); if(!e) return false; e.click(); return true; })()`;

const VIEWS = [
  { width: 375, height: 812, name: '375x812', main: true },
  { width: 320, height: 568, name: '320x568' }, { width: 360, height: 640, name: '360x640' }, { width: 412, height: 915, name: '412x915' },
  { width: 812, height: 375, name: 'landscape-812x375' }, { width: 375, height: 812, name: 'night-375x812', dark: true }, { width: 360, height: 640, name: 'large-type-360x640', large: true },
];

for (const view of VIEWS) {
  const b = await open(view);
  const n = name => `${view.name}-${name}`;
  const f = (facts.states[view.name] = {});
  const m = (facts.measures[view.name] = {});

  // ---- Search: where the cursor is on opening ---------------------------------------------------
  await step(n('search-open'), async () => {
    await home(b); await b.click('.field'); await b.wait(500);
    f.searchOpen = await b.run(`JSON.stringify({ cursorInBox: document.activeElement===${top}.querySelector('input[aria-label="Search Gurbani"]'), gurmukhiKeys: Boolean(${top}.querySelector('.gkeys')) })`).then(JSON.parse);
    await shot(b, n('01-search-open'));
  });

  // ---- Listening ------------------------------------------------------------------------------
  await step(n('listening'), async () => { await listen(b, HEARD.found); await b.wait(500); await shot(b, n('10-listening')); m.listening = await smallTargets(b);
    f.listening = await b.run(text);
    if (!(await until(b, `/Opening the Shabad|Open the Shabad/.test(${top}.innerText)`))) throw new Error('Found did not show');
    await b.wait(350); await shot(b, n('11-found')); f.found = await b.run(text); m.found = await smallTargets(b); m.foundOverflow = await overflow(b);
    // Left alone, it opens by itself.
    if (!(await until(b, `Boolean(${top}.querySelector('.dfoot'))`, 6000))) throw new Error('the Shabad did not open by itself');
    await b.wait(900); await shot(b, n('12-heard')); f.heard = await b.run(`${top}.querySelector('.top').innerText.replace(/\\n+/g,' / ')`); m.heard = await smallTargets(b); m.heardOverflow = await overflow(b);
    f.heardKeptBeforeChoice = await b.run(`(JSON.parse(localStorage.getItem('gurbani:personal:v1')||'{}').heard||[]).length`);
    await must(b, startsWith('Not this'), 'Not this Shabad on the opened Shabad'); await b.wait(900);
    await shot(b, n('13-after-not-this')); f.afterNotThis = await b.run(text);
    f.heardKeptAfterRefusal = await b.run(`(JSON.parse(localStorage.getItem('gurbani:personal:v1')||'{}').heard||[]).length`);
  });
  await step(n('found-held'), async () => { await listen(b, HEARD.found);
    if (!(await until(b, `/Opening the Shabad|Open the Shabad/.test(${top}.innerText)`))) throw new Error('Found did not show');
    // A touch on the page: it must stay where it is.
    await b.run(`${top}.querySelector('.page').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))`); await b.wait(4200);
    f.foundStaysWhenTouched = await b.run(`!${top}.querySelector('.dfoot')`);
    await shot(b, n('14-found-touched')); f.foundTouched = await b.run(text);
    await must(b, startsWith('Not this'), 'Not this Shabad on Found'); await b.wait(700);
    await shot(b, n('15-found-refused')); f.foundRefused = await b.run(text);
  });
  if (view.main || view.name === '320x568') {
    await step(n('choices'), async () => { await listen(b, HEARD.choices); if (!(await until(b, `/Listen again/.test(${top}.innerText)`))) throw new Error('choices did not show'); await b.wait(300); await shot(b, n('16-choices')); f.choices = await b.run(text); });
    await step(n('shared-line'), async () => { await listen(b, HEARD.shared); if (!(await until(b, `/Listen again/.test(${top}.innerText)`))) throw new Error('choices did not show'); await b.wait(900); await shot(b, n('16b-same-line-in-several-shabads')); f.sharedLine = await b.run(text); f.sharedLineOpenedByItself = await b.run(`Boolean(${top}.querySelector('.dfoot'))`); });
    await step(n('nothing'), async () => { await listen(b, HEARD.nothing); if (!(await until(b, `/Listen again/.test(${top}.innerText)`))) throw new Error('nothing-found did not show'); await b.wait(300); await shot(b, n('17-not-found')); f.notFound = await b.run(text);
      await must(b, startsWith('Type the words'), 'Type the words'); await b.wait(800);
      f.typeTheWords = await b.run(`JSON.stringify({ box: ${top}.querySelector('input[aria-label="Search Gurbani"]')?.value ?? null, cursorInBox: document.activeElement===${top}.querySelector('input[aria-label="Search Gurbani"]'), gurmukhiKeys: Boolean(${top}.querySelector('.gkeys')) })`).then(JSON.parse);
      await shot(b, n('18-type-the-words')); });
    await step(n('no-microphone'), async () => { await listen(b, ''); if (!(await until(b, `/Listen again/.test(${top}.innerText)`))) throw new Error('problem did not show'); await b.wait(300); await shot(b, n('19-could-not-start')); f.couldNotStart = await b.run(text); });
  }
  if (view.main && which === 'after') {
    for (const code of ['PERMISSION', 'PERMISSION_BLOCKED', 'UNAVAILABLE', 'LANGUAGE', 'OFFLINE', 'INTERRUPTED', 'SERVICE'])
      await step(n('problem-' + code), async () => { await home(b); await setHash(b, 'problem=' + code); await must(b, `(() => { const e=document.querySelector('.ring'); if(!e) return false; e.click(); return true; })()`, 'Listen');
        if (!(await until(b, `/Type the words/.test(${top}.innerText)`))) throw new Error('problem did not show'); await b.wait(300); await shot(b, n('20-problem-' + code)); f['problem ' + code] = await b.run(text); });
  }

  // ---- A page that moves by itself --------------------------------------------------------------
  await step(n('moving'), async () => { await home(b); await openBani(b, 'Jap Ji'); await shot(b, n('30-reader-bar')); m.reader = await smallTargets(b);
    await must(b, startMoving, 'the auto-scroll button'); await b.wait(1500); await shot(b, n('31-page-moving')); m.moving = await smallTargets(b);
    f.moving = await b.run(`JSON.stringify({ controls:[...${top}.querySelectorAll('.mover button, .fpause')].map(e=>(e.getAttribute('aria-label')||e.textContent.trim())), speed: JSON.parse(localStorage.getItem('gurbani:preferences:v3')).autoScrollSpeed })`).then(JSON.parse);
    if (await b.run(startsWith('Faster'))) { await b.wait(400); await b.run(startsWith('Faster')); await b.wait(600); f.afterFasterTwice = await b.run(`JSON.parse(localStorage.getItem('gurbani:preferences:v3')).autoScrollSpeed`); }
    await b.run(`(() => { const e=${top}.querySelector('.mover [aria-label="Stop the page moving"], .fpause'); e?.click(); })()`); await b.wait(400);
    await must(b, `(() => { const e=${top}.querySelector('[aria-label="Appearance"]'); if(!e) return false; e.click(); return true; })()`, 'Aa'); await b.wait(600);
    await shot(b, n('32-aa-panel')); f.aaShare = await b.run(`Math.round(document.querySelector('.sheet').getBoundingClientRect().height/innerHeight*100)+'%'`);
    await b.run(`document.querySelector('.sheet [aria-label="Close"]')?.click()`); await b.wait(400); });

  // ---- Commentary and poetical dimension at the foot of a Shabad --------------------------------
  await step(n('shabad-one-passage'), async () => { await home(b); await openShabad(b, 297, 'line:banidb:13541'); await toEnd(b); await shot(b, n('40-shabad-foot')); m.shabadFoot = await smallTargets(b);
    f.shabadFoot = await b.run(`[...${top}.querySelectorAll('.lines details summary, .lines > .rowbtns button')].map(e=>e.textContent.trim()).join(' | ')`);
    if (await b.run(startsWith('Commentary'))) { await b.wait(700); await shot(b, n('41-commentary-open')); m.commentaryOverflow = await overflow(b);
      f.commentary = await b.run(`JSON.stringify((() => { const d=[...${top}.querySelectorAll('.lines details')].find(e=>e.open); return { passages:d.querySelectorAll('.intro').length, letters:d.querySelector('.note').innerText.length, begins:d.querySelector('.note').innerText.slice(0,120) }; })())`).then(JSON.parse);
      await b.run(startsWith('Close commentary')); await b.wait(400); }
    if (await b.run(startsWith('Poetical dimension'))) { await b.wait(700); await toEnd(b); await shot(b, n('42-poetical-open')); } });
  if (view.main || view.name === '320x568') {
    await step(n('shabad-sixteen-passages'), async () => { await home(b); await openShabad(b, 343, 'line:banidb:15609'); await toEnd(b);
      if (!(await b.run(startsWith('Commentary')))) throw new Error('no Commentary row'); await b.wait(900);
      await b.run(`(() => { const d=[...${top}.querySelectorAll('.lines details')].find(e=>e.open); const s=d.closest('.scroll'); s.scrollTop += d.getBoundingClientRect().top - s.getBoundingClientRect().top - 12; })()`); await b.wait(500); await shot(b, n('43-commentary-sixteen-top'));
      f.sixteen = await b.run(`JSON.stringify((() => { const d=[...${top}.querySelectorAll('.lines details')].find(e=>e.open); return { passages:d.querySelectorAll('.intro').length, headedBy:[...d.querySelectorAll('.about')].map(e=>e.textContent.slice(0,28)), letters:d.querySelector('.note').innerText.length, screens: Math.round(d.getBoundingClientRect().height/innerHeight) }; })())`).then(JSON.parse);
      await b.run(`(() => { const d=[...${top}.querySelectorAll('.lines details')].find(e=>e.open); const a=d.querySelectorAll('.about')[1]; const s=d.closest('.scroll'); s.scrollTop += a.getBoundingClientRect().top - s.getBoundingClientRect().top - 220; })()`); await b.wait(500); await shot(b, n('44-commentary-sixteen-second')); });
    await step(n('shabad-with-table'), async () => { await home(b); await openShabad(b, 496, 'line:banidb:22185'); await toEnd(b);
      if (!(await b.run(startsWith('Poetical dimension')))) throw new Error('no Poetical dimension row'); await b.wait(900);
      await b.run(`(() => { const t=${top}.querySelector('.note table'); (t??${top}.querySelector('.note')).scrollIntoView({block:'center'}); })()`); await b.wait(500); await shot(b, n('45-poetical-table'));
      f.table = await b.run(`JSON.stringify({ tables: ${top}.querySelectorAll('.note table').length, sideOverflow: document.documentElement.scrollWidth>innerWidth })`).then(JSON.parse); });
    await step(n('bani-has-no-commentary-rows'), async () => { await home(b); await openBani(b, 'Sukhmani'); await toEnd(b); f.baniFoot = await b.run(`[...${top}.querySelectorAll('.lines details summary')].map(e=>e.textContent.trim()).join(' | ')`); await shot(b, n('46-bani-foot')); });
  }
  if (view.main) await step(n('help'), async () => { await read(b); await must(b, startsWith('Help and settings'), 'Help and settings'); await b.wait(600); await must(b, startsWith('How to use'), 'How to use'); await b.wait(600); await shot(b, n('50-help')); f.help = await b.run(text); await toEnd(b); await shot(b, n('51-help-foot')); });
  await b.close();
}
writeFileSync(resolve(out, only ? `facts-${only}.json` : 'facts.json'), JSON.stringify(facts, null, 1) + '\n');
console.log('missed:', JSON.stringify(facts.missed, null, 1));
console.log(JSON.stringify(facts.states['375x812'], null, 1).slice(0, 7000));
