// One picture for the owner: three candidate symbols for "move the page by itself", each shown in
// the real top bar of the reading page, with the Slower / pause / Faster control beneath.
//   node scripts/preview5-symbol-options.mjs      (needs the preview on 5611 and its bridge on 5612)
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser } from './lib/cdp.mjs';
const out = resolve(dirname(fileURLToPath(import.meta.url)), '../../working/preview5/screens/options/auto-scroll-symbols.png');
const URL = 'http://127.0.0.1:5611/';
const b = await browser({ width: 375, height: 640 });
await b.go(URL);
const press = text => b.run(`(() => { const e=[...document.querySelectorAll('button,summary')].filter(e=>e.getClientRects().length).find(e=>e.textContent.trim().startsWith(${JSON.stringify(text)})); if(!e) return false; e.click(); return true; })()`);
if (!(await press('Go to Home'))) { await press('Next'); await b.wait(300); await press('Next'); await b.wait(300); await press('Go to Home'); }
await b.wait(400);
await b.run(`[...document.querySelectorAll('.nav button')].find(e=>e.textContent.trim()==='Read').click()`); await b.wait(600);
await press('Banis'); await b.wait(900);
await b.type('input[aria-label="Find a Bani by name"]', 'Jap Ji');
await b.run(`[...document.querySelectorAll('.screen[aria-hidden=false]')].at(-1).querySelector('.itemrow .item, .list .item').click()`); await b.wait(1800);
await b.run(`[...document.querySelectorAll('.screen[aria-hidden=false]')].at(-1).querySelector('[aria-label="Move the page by itself"]').click()`); await b.wait(700);
await b.run(`(() => {
  const top = [...document.querySelectorAll('.screen[aria-hidden=false]')].at(-1);
  const bar = top.querySelector('.top');
  const svg = d => '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  const options = [
    ['A', 'Two arrowheads pointing down (as built now)', svg('<path d="M7 5.5l5 5 5-5M7 13l5 5 5-5"/>')],
    ['B', 'An arrow running down the page', svg('<path d="M12 4v15M6.5 13.5L12 19l5.5-5.5"/><path d="M5 4h14" opacity=".55"/>')],
    ['C', 'The word, in the same shape as Aa', '<span style="font:inherit">Scroll</span>'],
  ];
  const sheet = document.createElement('div');
  sheet.style.cssText = 'position:fixed;inset:0;z-index:99;background:var(--paper, #f9f6ec);padding:14px 0 0;display:flex;flex-direction:column;gap:6px';
  for (const [letter, words, mark] of options) {
    const label = document.createElement('p');
    label.style.cssText = 'margin:8px 20px 0;font-size:17px;font-weight:600';
    label.textContent = letter + '.  ' + words;
    const copy = bar.cloneNode(true);
    copy.style.position = 'static';
    const button = copy.querySelector('[aria-label="Stop the page moving"], [aria-label="Move the page by itself"]');
    button.innerHTML = mark;
    if (letter === 'C') { const aa = copy.querySelector('[aria-label="Appearance"]'); button.className = aa.className; button.removeAttribute('aria-pressed'); button.classList.remove('on'); button.style.cssText = 'width:auto;padding:0 14px;margin-right:6px'; }
    sheet.append(label, copy);
  }
  const note = document.createElement('p');
  note.style.cssText = 'margin:18px 20px 0;font-size:17px;font-weight:600';
  note.textContent = 'While the page moves, at the foot of the page:';
  const pill = top.querySelector('.mover').cloneNode(true);
  pill.style.cssText = 'position:static;transform:none;margin:8px auto 0';
  sheet.append(note, pill);
  document.body.append(sheet);
})()`);
await b.wait(500);
await b.shot(out);
await b.close();
console.log(out);
