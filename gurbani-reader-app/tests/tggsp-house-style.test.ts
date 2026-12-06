import assert from 'node:assert/strict';
import { test } from 'node:test';
import { houseStyle, houseStyleJson } from '../scripts/tggsp-house-style.mjs';

test('owner spellings replace the provider spellings as whole words only', () => {
  assert.equal(houseStyle('In Rag Gujari the Nam is sung; many rags, one rag.'), 'In Raag Gujari the Naam is sung; many raags, one raag.');
  assert.equal(houseStyle('Srirag, Ramkali, name, Nanak, Namdev'), 'Srirag, Ramkali, name, Nanak, Namdev');
  assert.equal(houseStyle('Nam-simran'), 'Naam-simran');
});

test('stray spaces around brackets and punctuation are removed', () => {
  assert.equal(houseStyle('( Rag ) Ramkali , Third Embodiment ; Anand ( Bani ) .'), '(Raag) Ramkali, Third Embodiment; Anand (Bani).');
  assert.equal(houseStyle('O my mother !  I have found the true Guru .'), 'O my mother! I have found the true Guru.');
  assert.equal(houseStyle('line one .\nline two'), 'line one.\nline two');
});

test('link addresses and tags are left exactly as supplied', () => {
  const html = '( <a href ="/significant-term-detail/Nam" target ="_blank">Nam</a> ) of IkOankar';
  assert.equal(houseStyle(html), '(<a href ="/significant-term-detail/Nam" target ="_blank">Naam</a>) of IkOankar');
});

test('broken words are joined before spelling is applied', () => {
  assert.equal(houseStyle('Gem-like rag s, raginis'), 'Gem-like raags, raginis');
  assert.equal(houseStyle('Rigv ed (associated with Treta)'), 'Rigved (associated with Treta)');
});

test('dictionary entries: English text is styled, identifiers and Panjabi entries are not', () => {
  const english = JSON.stringify({ language: 'english', meaning: 'the Nam ( Identification )', baniCode: 'Nam' });
  assert.deepEqual(JSON.parse(houseStyleJson(english)), { language: 'english', meaning: 'the Naam (Identification)', baniCode: 'Nam' });
  const panjabi = JSON.stringify({ language: 'panjabi', meaning: 'Nam' });
  assert.equal(houseStyleJson(panjabi), panjabi);
});

test('"rags" meaning torn cloth is not respelt as the musical Raag', async () => {
  const { houseStyle } = await import('../scripts/tggsp-house-style.mjs');
  assert.equal(houseStyle('(even though they wear) rags outwardly, and sing rags.'), '(even though they wear) rags outwardly, and sing raags.');
});
