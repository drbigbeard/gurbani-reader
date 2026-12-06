#!/usr/bin/env node
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname);
const read = path => readFileSync(resolve(root, path), 'utf8');
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

const delegate = read('ios/App/App/AppDelegate.swift');
const info = read('ios/App/App/Info.plist');
const storyboard = read('ios/App/App/Base.lproj/Main.storyboard');
const project = read('ios/App/App.xcodeproj/project.pbxproj');
const swiftPackage = read('ios/App/CapApp-SPM/Package.swift');
const voice = read('src/lib/voice-search.ts');
const html = read('index.html');
const css = read('src/ui/app.css');
const appVersion = JSON.parse(read('package.json')).version;
// Apple accepts only numbers and dots here, so 0.17.0-beta.1 is 0.17.0 on the iPhone.
const marketingVersion = appVersion.split('-')[0];
const settings = name => [...project.matchAll(new RegExp(`${name} = ([^;]+);`, 'g'))].map(match => match[1]);
const buildNumbers = settings('CURRENT_PROJECT_VERSION');
const marketingVersions = settings('MARKETING_VERSION');
// The highest build number already uploaded to App Store Connect (0.17.0 build 28, 6 December 2026,
// built with Xcode 27.1). Raise this, and the project's build number, after every upload.
const LAST_UPLOADED_BUILD = 28;

assert(swiftPackage.includes('CapgoCapacitorSpeechRecognition'), 'Capgo iOS Speech Recognition package was not added by Capacitor sync.');
assert(
  swiftPackage.match(/CapgoCapacitorSpeechRecognition/g)?.length >= 2,
  'The iOS target does not link the speech-recognition product.',
);
assert(voice.includes('SpeechRecognition.requestPermissions()'), 'First-use iOS permission request is missing.');
assert(voice.includes("Capacitor.getPlatform() === 'ios'"), 'Shared voice bridge does not select the native iOS implementation.');
assert(voice.includes("language === 'pa-IN'"), 'Punjabi voice-search locale handling is missing.');
assert(voice.includes('maxResults: 5'), 'Recognition alternatives are not requested.');
assert(voice.includes('contextualStrings:'), 'Gurbani recognition context is missing.');
assert(delegate.includes('ApplicationDelegateProxy.shared'), 'Standard Capacitor application delegate is missing.');
assert(storyboard.includes('customClass="CAPBridgeViewController"'), 'Storyboard is not using the standard Capacitor bridge.');
assert(!delegate.includes('registerPluginType'), 'The obsolete custom plugin registration path is still present.');
assert(info.includes('<key>NSMicrophoneUsageDescription</key>'), 'Microphone purpose string is missing.');
assert(info.includes('<key>NSSpeechRecognitionUsageDescription</key>'), 'Speech-recognition purpose string is missing.');
assert(info.includes('<key>ITSAppUsesNonExemptEncryption</key>'), 'Export-compliance declaration is missing.');
assert(
  /<key>ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/u.test(info),
  'The app must declare that it does not use non-exempt encryption.'
);
assert(!info.includes('<string>armv7</string>'), 'Legacy armv7 capability must not be required.');
assert(project.includes('IPHONEOS_DEPLOYMENT_TARGET = 15.0;'), 'iOS 15 deployment target changed unexpectedly.');
assert(
  marketingVersions.length === 2 && marketingVersions.every(value => value === marketingVersion),
  `The iPhone version must be ${marketingVersion} (from package.json ${appVersion}) for both build types; found ${marketingVersions.join(', ')}.`
);
assert(
  buildNumbers.length === 2 && buildNumbers[0] === buildNumbers[1] && /^\d+$/u.test(buildNumbers[0]),
  `Debug and Release must share one whole-number build number; found ${buildNumbers.join(', ')}.`
);
assert(
  Number(buildNumbers[0]) > LAST_UPLOADED_BUILD,
  `Build number ${buildNumbers[0]} is not higher than the last one uploaded (${LAST_UPLOADED_BUILD}).`
);
// Apple, from April 2027: built with the iOS 27 SDK and targeting iOS 15 or later.
assert(
  settings('IPHONEOS_DEPLOYMENT_TARGET').every(value => Number.parseFloat(value) >= 15),
  'Apple requires a deployment target of iOS 15 or later from April 2027.'
);
assert(project.includes('TARGETED_DEVICE_FAMILY = "1,2";'), 'Universal iPhone/iPad device family setting is missing.');
assert(
  project.match(/PRODUCT_BUNDLE_IDENTIFIER = com\.drbigbeard\.shabadsojhi;/g)?.length === 2,
  'The permanent Shabad Sojhi iOS bundle identifier is not configured for both build types.'
);
assert(html.includes('viewport-fit=cover'), 'Edge-to-edge iPhone safe-area viewport support is missing.');
assert(css.includes('env(safe-area-inset-top)'), 'Top safe-area handling is missing.');
assert(css.includes('env(safe-area-inset-bottom)'), 'Bottom safe-area handling is missing.');

const sourceDatabase = resolve(root, 'public/assets/databases/gurbani_reader_v15SQLite.db');
const bundledDatabase = resolve(root, 'ios/App/App/public/assets/databases/gurbani_reader_v15SQLite.db');
assert(existsSync(sourceDatabase), 'Prepared v14 SQLite database is missing.');
assert(existsSync(bundledDatabase), 'The v14 SQLite database was not copied into the iOS bundle. Run npm run ios:prepare.');
assert(statSync(sourceDatabase).size === statSync(bundledDatabase).size, 'Bundled iOS database does not match the prepared source database.');
assert(readFileSync(bundledDatabase).subarray(0, 16).toString() === 'SQLite format 3\u0000', 'Bundled iOS database is not a valid SQLite file.');

console.log(JSON.stringify({
  status: 'pass',
  platform: 'ios',
  version: marketingVersion,
  appVersion,
  build: buildNumbers[0],
  bundleIdentifier: 'com.drbigbeard.shabadsojhi',
  deploymentTarget: '15.0',
  packagedDatabaseBytes: statSync(bundledDatabase).size,
  nativeVoiceBridge: 'CapgoCapacitorSpeechRecognition',
  firstUsePermissionRequest: true,
  recognitionAlternatives: 5,
  safeAreas: true,
  physicalDeviceGate: 'Required before external TestFlight release'
}, null, 2));
