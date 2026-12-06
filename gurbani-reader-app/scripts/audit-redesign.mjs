#!/usr/bin/env node
// Checks that belong to the December 2026 redesign: three places only, the agreed looks,
// listening limits, the plain statement of where the sound goes, the private Dasam layer,
// and that the version is the same everywhere a build reads it.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const has = path => existsSync(new URL(path, root));
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
  console.log(`PASS  ${message}`);
};

// ---- shell ----
const app = read('src/App.tsx');
assert(app.includes("[['home', 'Home'], ['read', 'Read'], ['yours', 'Yours']]"), 'three places only: Home, Read, Yours');
assert(!has('src/components') && !has('src/styles.css') && !has('src/lib/navigation.ts'), 'the old four-tab shell, launcher grid and old screens are removed');
const uiFiles = readdirSync(new URL('src/ui/', root)).filter(name => /\.(tsx?|css)$/.test(name));
const ui = uiFiles.map(name => read(`src/ui/${name}`)).join('\n');
assert(!/material-symbols/.test(ui + read('src/main.tsx')), 'no icon font is loaded');
assert(app.includes("router.push({ name: 'listen' })") && app.includes('onboardingComplete'), 'the first run goes straight to Listen');

// ---- typefaces ----
const main = read('src/main.tsx');
for (const face of ['noto-serif-gurmukhi', 'anek-gurmukhi', 'source-serif-4', 'figtree'])
  assert(main.includes(`@fontsource-variable/${face}`), `typeface bundled in the app: ${face}`);

// ---- the two looks, and that their text can be read ----
const css = read('src/ui/app.css');
const block = selector => {
  const at = css.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`no ${selector} block in app.css`);
  const text = css.slice(at, css.indexOf('}', at));
  return Object.fromEntries([...text.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6})/g)].map(match => [match[1], match[2]]));
};
const luminance = hex => {
  const [r, g, b] = [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const looks = { Paper: block(':root'), Night: { ...block(':root'), ...block(":root[data-look='night']") }, Darbar: { ...block(':root'), ...block('.darbar') } };
assert(looks.Paper.bg === '#f5efe0' && looks.Paper.ink === '#1c2233' && looks.Paper.accent === '#1f3a7a', 'Pothi (paper and ink) uses the agreed colours');
assert(looks.Darbar.bg === '#0a1024' && looks.Darbar.accent === '#e9b949', 'Darbar (midnight blue and gold) uses the agreed colours');
for (const [name, look] of Object.entries(looks)) {
  for (const [what, fore, back, least] of [
    ['text', look.ink, look.bg, 7], ['text on a sheet', look.ink, look.surface, 7], ['quiet text', look.muted, look.bg, 4.5],
    ['quiet text on a sheet', look.muted, look.surface, 4.5], ['accent', look.accent, look.bg, 4.5], ['button text', look.onaccent, look.accent, 4.5],
    ['the line marker', look.livec, look.bg, 4.5],
  ]) {
    const ratio = contrast(fore, back);
    assert(ratio >= least, `${name}: ${what} contrast ${ratio.toFixed(1)} is at least ${least}`);
  }
}
assert(/\.darbar \{[^}]*Anek Gurmukhi/.test(css) && /:root \{[^}]*Noto Serif Gurmukhi/.test(css), 'reading uses Noto Serif Gurmukhi; listening uses Anek Gurmukhi');
assert(app.includes("new Set(['listen', 'heard'])"), 'only the listening screens use the Darbar look');

// ---- listening ----
const proof = read('src/lib/listen-proof.ts');
const session = read('src/lib/listen-session.ts');
assert(/PROOF_FIRST_MS = 15_000/.test(proof) && /PROOF_CAP_MS = 30_000/.test(proof), 'one listen is about 15 seconds and never more than 30');
assert(/QUIET_END_MS = 8_000/.test(session) && /AGAIN_CAP_MS = 8_000/.test(session), 'a spoken line ends by itself; "find the line again" lasts a few seconds');
assert(session.includes('PROOF_CAP_MS + 500'), 'a safety timer stops the microphone even if the recogniser does not');
assert(session.includes('keeps no recording') && session.includes('No recording is kept'), 'the listening screen says plainly where the sound goes and that nothing is kept');
const listen = read('src/ui/Listen.tsx');
assert(listen.includes('whereTheSoundGoes'), 'that statement is on the listening screen itself');
assert(session.includes('.slice(0, 3)'), 'at most three choices are offered');
assert(!has('src/components/ListenProof.tsx'), 'the stage 0 test screen is retired');
assert(read('src/ui/Settings.tsx').includes('formatProofReport') && read('src/ui/Settings.tsx').includes("name: 'report'"), 'the written listening report is reachable from Settings');
assert(read('src/ui/store.tsx').includes('rememberHeard') && read('src/ui/Yours.tsx').includes('personal.heard'), 'heard Shabads are kept automatically under Yours');
assert(!/fetch\(|XMLHttpRequest/.test(ui), 'no screen talks to the internet itself');

// ---- reading and words ----
const reader = read('src/ui/Reader.tsx');
assert(reader.includes('wakeLock') && reader.includes('autoScrollSpeed') && reader.includes('rememberPlace'), 'reading has stay-awake, auto-scroll and remembers the place');
assert(reader.includes('showGurmukhi') && reader.includes('showTransliteration') && reader.includes('showMeaning'), 'three layers can each be switched');
const words = read('src/ui/Words.tsx') + read('src/ui/WordSheet.tsx');
assert(words.includes('baniId') && words.includes('sourceWorkId') && words.includes('wordCount') && words.includes('wordMeaning'), 'word count and meaning can be limited to one source or one Bani');

// ---- the owner's private Dasam layer ----
const vite = read('vite.config.ts');
assert(vite.includes("process.env.VITE_OWNER_BUILD === 'true'") && vite.includes('dasam-owner-translations.private.json'), 'the owner\'s Dasam translations are built in only for an owner build');
const tracked = execFileSync('git', ['ls-files', 'data/owner-layer'], { cwd: root, encoding: 'utf8' });
assert(!/\.private\.json/.test(tracked), 'the private translations file is not in the repository');
assert(read('../.gitignore').includes('data/owner-layer/*.private.json'), 'git ignores the private translations file');
const example = JSON.parse(read('data/owner-layer/dasam-owner-translations.example.json'));
assert(Object.keys(example.banis).length === 0, 'the example file carries no translations');
const workflow = read('../.github/workflows/android-debug.yml');
assert(!workflow.includes('VITE_OWNER_BUILD'), 'the public Android build never sets the owner flag');

// ---- beta 2: the owner's notes on Home, Read and word meanings ----
const readPlace = read('src/ui/Read.tsx');
assert(readPlace.includes('Ang 1 to 1,430') && readPlace.includes('Vaar 1 to 40'), 'Read says how many Angs and Vaars there are');
assert(read('src/ui/Home.tsx').includes('Continue reading'), 'Home has the Continue reading block');
const wordForms = read('src/lib/word-forms.ts');
assert(wordForms.includes('exact.has(form)'), 'an exact dictionary entry is used before a related form');
assert(read('src/ui/WordSheet.tsx').includes('related form'), 'a meaning taken from a related form is labelled');

// ---- one version everywhere ----
const version = JSON.parse(read('package.json')).version;
const gradle = read('android/app/build.gradle');
const versionName = gradle.match(/versionName "([^"]+)"/)?.[1];
const versionCode = Number(gradle.match(/versionCode (\d+)/)?.[1]);
assert(versionName === version, `Android version name (${versionName}) matches package.json (${version})`);
assert(versionCode >= 29, `Android version code ${versionCode} installs over 28`);
assert(workflow.includes(`Shabad-Sojhi-v${version}-Android.apk`), 'the build workflow names the APK after this version');
assert(read('scripts/fetch-release-db.mjs').includes('gurbani_reader_v16SQLite.db'), 'the build installs reading database v16');
assert(read('src/lib/mobile-schema.ts').includes("'gurbani_reader_v16'"), 'the app opens reading database v16');

console.log('\nRedesign audit passed.');
