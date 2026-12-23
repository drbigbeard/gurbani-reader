// Evidence for Preview 3: pictures and measurements from the local browser preview.
// Needs the preview running (dev-db-bridge on 5612, vite on 5611). Writes to working/preview3/screens.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser } from './lib/cdp.mjs';

const out = resolve(dirname(fileURLToPath(import.meta.url)), '../../working/preview3/screens');
mkdirSync(out, { recursive: true });
const URL = 'http://127.0.0.1:5611/';
const INPUT = 'input[aria-label="Search Gurbani"]';
const facts = { keyboard: {}, queries: {}, journeys: {} };
const top = "([...document.querySelectorAll('.screen[aria-hidden=false]')].at(-1)??document)";
const byText = text => `(() => { const e=[...document.querySelectorAll('button')].filter(e=>e.getClientRects().length).find(e=>e.textContent.trim().startsWith(${JSON.stringify(text)})); if(!e) return false; e.click(); return true; })()`;

async function open({ width, height, dark = false, large = false }) {
  const b = await browser({ width, height, dark });
  await b.go(URL);
  await b.click('Next',{text:true}); await b.click('Next',{text:true});
  await b.click('Go to Home', { text: true });
  if (dark || large) {
    await b.run(`(() => { const p=JSON.parse(localStorage.getItem('gurbani:preferences:v3')); ${dark ? "p.look='night';p.theme='night';" : ''} ${large ? 'p.textScale=1.6;p.transliterationScale=1.4;p.interpretationScale=1.4;' : ''} localStorage.setItem('gurbani:preferences:v3', JSON.stringify(p)); })()`);
    await b.go(URL);
  }
  return b;
}
const results = b => b.run(`JSON.stringify({ rows:[...${top}.querySelectorAll('.hits > .result, .hits > .item.place')].slice(0,8).map(e=>({line:e.dataset.row??'', text:e.querySelector('.g')?.textContent??e.textContent, marked:[...e.querySelectorAll('mark')].map(m=>m.textContent).join(' '), place:e.querySelector('.meta')?.textContent??''})), english:[...${top}.querySelectorAll('.englishHits .result')].length, englishFirst:Boolean(${top}.querySelector('.englishHits.priority')), offer:${top}.querySelector('[data-english]')?.textContent??'', other:[...${top}.querySelectorAll('.page > .item, .page > p')].map(e=>e.textContent.trim()).slice(0,4), keyboard:Boolean(${top}.querySelector('.gkeys')), phoneKeyboard:${top}.querySelector('${INPUT}')?.inputMode!=='none', tabbar:Boolean([...document.querySelectorAll('button')].find(e=>e.textContent.trim()==='Saved'&&e.getClientRects().length)) })`).then(JSON.parse);
const keysDown = async b => { await b.run(`${top}.querySelector('.results').dispatchEvent(new WheelEvent('wheel',{bubbles:true,deltaY:40}))`); await b.wait(500); };

// ---- Main set at 375 x 812 --------------------------------------------------------------------
{
  const b = await open({ width: 375, height: 812 });
  await b.shot(resolve(out, '01-home.png'));
  await b.click('.field');
  await b.shot(resolve(out, '02-search-empty.png'));
  for (const query of ['ਗਪ', 'ੴ', 'ਤਸਸਨ', 'hjkh', 'tum maat pita', 'mother father', 'god', 'japji', 'Kirtan Sohila', '੯੧੭', '1431', 'ਗ', 'zzqx']) {
    await b.type(INPUT, query);
    await b.wait(700);
    facts.queries[query] = { keyboardUp: await results(b) };
    await b.shot(resolve(out, `03-${query}-keyboard-up.png`));
    await keysDown(b);
    facts.queries[query].keyboardDown = await results(b);
    await b.shot(resolve(out, `03-${query}.png`));
    if (query === 'god') { await b.click('[data-english]'); await b.wait(900); facts.queries['god (asked for)'] = { keyboardDown: await results(b) }; await b.shot(resolve(out, '03-god-in-English.png')); }
    if (query === 'ਤਸਸਨ') { await b.click('[data-places]'); facts.queries[query].expanded = await results(b); await b.shot(resolve(out, '03-ਤਸਸਨ-places-open.png')); }
    await b.click(INPUT); await b.wait(300);
  }
  // Journey: the opening line and the Rahao of Ang 176 each open the one Shabad at their own line; Back returns to the results as left.
  for (const [query, name] of [['ਕਜਭਕਪ', 'opening'], ['ਮਜਮਕਬ', 'rahao']]) {
    await b.type(INPUT, query); await b.wait(700); await keysDown(b);
    const before = await results(b);
    await b.click('.hits > .result');
    await b.wait(1500);
    const here = await b.run(`JSON.stringify({ here:${top}.querySelector('.rline.here .g')?.textContent??'', title:${top}.querySelector('h1,.title,.toptitle')?.textContent??'', heads:[...${top}.querySelectorAll('.rline.head .g')].map(e=>e.textContent).slice(0,3) })`).then(JSON.parse);
    await b.shot(resolve(out, `04-reader-from-${name}.png`));
    await b.run('history.back()'); await b.wait(900);
    const after = await results(b);
    const typed = await b.run(`${top}.querySelector('${INPUT}').value`);
    facts.journeys[`Ang 176 ${name}`] = { typed: query, opened: here, backQuery: typed, backFirstResultSame: before.rows[0]?.line === after.rows[0]?.line, backKeyboardDown: !after.keyboard };
    await b.shot(resolve(out, `04-back-from-${name}.png`));
    await b.click(INPUT); await b.wait(300);
  }
  // Keyboard: signs board and return, never two keyboards.
  await b.type(INPUT, ''); await b.click('[aria-label="Signs and numbers"]'); await b.shot(resolve(out, '05-keyboard-signs.png'));
  await b.click('ੳ ਅ', { text: true });
  await b.click('[aria-label="English keyboard"]'); await b.wait(400);
  facts.journeys['abc key'] = await results(b);
  await b.shot(resolve(out, '05-keyboard-abc.png'));
  await b.close();
}
// ---- Lists named by the opening line ----------------------------------------------------------
{
  const b = await open({ width: 375, height: 812 });
  await b.run(byText('Read')); await b.wait(600); await b.run(byText('Raags')); await b.wait(900);
  await b.run(byText('Gauree')) || await b.run(byText('Raag Gauree')); await b.wait(1500);
  await b.shot(resolve(out, '06-raag-list.png'));
  facts.journeys['Raag list first rows'] = await b.run(`[...${top}.querySelectorAll('.item')].slice(0,6).map(e=>e.innerText.replace(/\\n/g,' / '))`);
  await b.close();
}
// ---- Other sizes, colours and type: keyboard geometry and the same two screens ----------------
for (const view of [{ width: 320, height: 568, name: '320x568' }, { width: 360, height: 640, name: '360x640' }, { width: 375, height: 812, name: '375x812' }, { width: 412, height: 915, name: '412x915' }, { width: 812, height: 375, name: 'landscape-812x375' },
  { width: 375, height: 812, name: 'night-375x812', dark: true }, { width: 360, height: 640, name: 'large-type-360x640', large: true }]) {
  const b = await open(view);
  await b.click('.field');
  await b.type(INPUT, 'ਗਪ'); await b.wait(700);
  facts.keyboard[view.name] = await b.run(`(() => { const keys=[...document.querySelectorAll('.gkrow button')].map(e=>e.getBoundingClientRect()); const board=document.querySelector('.gkeys').getBoundingClientRect(); const letters=keys.slice(0,10); const gaps=letters.slice(1).map((r,i)=>r.left-letters[i].right);
    return { screen:[innerWidth,innerHeight], letterKeyWidth:Math.round(letters[0].width*10)/10, letterKeyHeight:Math.round(letters[0].height*10)/10, gap:Math.round(gaps[0]*10)/10, boardHeight:Math.round(board.height), boardShareOfScreen:Math.round(board.height/innerHeight*100)+'%', resultsVisibleAboveKeyboard:[...document.querySelectorAll('.hits > .result')].filter(e=>e.getBoundingClientRect().bottom<=board.top).length, sideOverflow:document.documentElement.scrollWidth>innerWidth }; })()`);
  await b.shot(resolve(out, `10-${view.name}-search-keyboard-up.png`));
  await keysDown(b);
  await b.shot(resolve(out, `10-${view.name}-search-results.png`));
  await b.click('.hits > .result', { nth: 1 }); await b.wait(1500);
  await b.shot(resolve(out, `10-${view.name}-reader.png`));
  await b.close();
}
writeFileSync(resolve(out, 'facts.json'), JSON.stringify(facts, null, 1) + '\n');
console.log(JSON.stringify(facts.keyboard, null, 1));
console.log(JSON.stringify(facts.journeys, null, 1));
