# Shabad Sojhi v0.16 RC6

RC6 applies the first fixes from the independent RC5 audit. The reading database is
unchanged from RC5.

## Voice

- The app now checks once which speech recognisers the phone has and uses a single
  route, with enhanced Punjabi recognition as the only fallback. RC5 could try up to
  six Apple routes in turn, each waiting for its full timeout.
- When the phone has no Punjabi recogniser the app goes straight to enhanced
  recognition.
- An enhanced recording ends about a second after speech stops.
- The consent prompt says where audio is sent. Settings has a switch to turn enhanced
  recognition off, and recordings are removed from the phone after upload.
- Settings → Check Punjabi recognition also lists the route a search will use.

Voice search and Identify Keertan send audio off the device on every route except
Apple on-device recognition. Identify Keertan is still a single short transcription.

## Reading and search

- Reading by number shows every line. Bhai Gurdas Vaars were cut at 120 lines.
- The Gurmukhi keyboard has the independent vowels, and words typed with a vowel
  carrier plus a vowel sign now match.
- First-letter search treats ੳ, ਅ and ੲ as vowel families.
- Searches made only of digits, punctuation or another script return no results
  instead of an error.
- English search labels a TGGSP passage translation as a passage and shows an excerpt.

## Build

- Builds install the reading database from a pinned, checksummed release asset. No
  build step fetches BaniDB.
- Source maps are no longer packaged in the mobile apps.
- `npm test` runs in every workflow.

## Required physical-device gate

These voice changes were not run on a phone before this build. On an iPhone:

1. Open Settings → Check Punjabi recognition and note the planned Punjabi route.
2. Run a Punjabi voice search and time it from the end of speech to the first result.
3. Turn enhanced recognition off in Settings and confirm no recording is sent.
4. Open Vaaran Bhai Gurdas, Vaar 1, and confirm it runs past line 120.
