import assert from 'node:assert/strict';
import {browser} from './lib/cdp.mjs';
const b=await browser({width:320,height:568}),url='http://127.0.0.1:5621/',run=b.run;
const click=async t=>{await b.click(t,{text:true});await b.wait(250)};
const back=async()=>{await run('history.back()');await b.wait(550)};
const waitFor=async expr=>{for(let i=0;i<60;i++){if(await run(expr))return;await b.wait(250)}throw Error(expr+' '+(await b.buttons()).slice(0,100))};
const change=t=>run(`(()=>{const el=document.querySelector('textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,${JSON.stringify(t)});el.dispatchEvent(new Event('input',{bubbles:true}))})()`);
try{
 await b.go(url); await click('Next');await click('Next');await click('Go to Home');
 await b.click('.homeblock button');await waitFor("document.querySelectorAll('.rline').length===385");
 await b.click('.rline .w',{nth:2});await b.wait(600);await click('Add note');await change('private test');await b.wait(200);await click('Save');await b.click('[aria-label="Close"]');await back();
 await run("[...document.querySelectorAll('.nav button')].at(-1).click()");await b.wait(350);await click('Notes');await waitFor("!!document.querySelector('.itemrow .item')");
 await b.click('[aria-label="Edit this note"]');await change('unsaved draft');await b.wait(200);await run("window.confirm=()=>{window.confirmAsked=true;return false};document.querySelector('.sheet [aria-label=Close]').click()");await b.wait(300);
 assert.deepEqual(await run("[window.confirmAsked,document.querySelector('textarea')?.value]"),[true,'unsaved draft']);
 await click('Save');await b.click('.itemrow .item');await waitFor("!!document.querySelector('.rline.here')");await back();assert.ok(await run("document.body.innerText.includes('unsaved draft')"));console.log('PASS saved draft retained, updated and returned to Notes');
 await run("[...document.querySelectorAll('.nav button')][0].click()");await b.wait(350);await run("let k='gurbani:preferences:v3';localStorage.setItem(k,JSON.stringify({...JSON.parse(localStorage.getItem(k)),translationSource:'tggsp',tggspLanguage:'panjabi',showMeaning:true}))");
 await b.go(url);await b.click('.field');await b.wait(450);
 assert.equal(await run("document.activeElement.getAttribute('aria-label')"),'Search Gurbani');
 await click('Larger keys');assert.ok(await run("document.querySelector('.gkrow button').getBoundingClientRect().width>=48"));await click('Standard keys');
 await b.type('input[aria-label="Search Gurbani"]','ਗਪ');await waitFor("!!document.querySelector('.hits .result')");await click('Hide keys');await b.wait(1400);
 assert.ok(await run("!document.querySelector('.gkeys') && !/[a-z]/i.test(document.querySelector('.hits .result .en')?.innerText.replace('SikhRI','')||'')"));
 await b.click('.hits .result');await waitFor("!!document.querySelector('.rline.here')");await back();
 assert.equal(await run("document.querySelector('input[aria-label=\"Search Gurbani\"]').value"),'ਗਪ');console.log('PASS Search focus, larger keys, collapse, Panjabi, return');
 await back();await b.go(url+'#heard='+encodeURIComponent('ਜੇ ਕੋ ਮੰਨ ਜਾਣੈ ਮਨ ਕੋਇ'));await b.click('.ring');await waitFor("document.querySelectorAll('.cand').length===4");await b.wait(3400);
 assert.equal(await run("document.querySelectorAll('.cand').length"),4);console.log('PASS all four shared places remain selectable');
}finally{await b.close()}
