# Shabad Sojhi 0.17 beta 3

Android test build, version 0.17.0-beta.3 (version code 30). It installs over beta 2; bookmarks, notes and history are kept.

This is the beta 2 app with one fix and the new reading database. Nothing else in the app has changed.

## What changed since beta 2

- **Bani screens show The Guru Granth Sahib Project's English wherever the line has it.** In beta 2 a Bani screen (Sohila, Rehras and others) could show BaniDB's English on a line that has English from The Guru Granth Sahib Project. Every line of every Guru Granth Sahib Bani is now tied to its own line of the main text by position. Sohila: all 55 lines. Rehras: 43 lines corrected.
- **Reading database v16.** The same text and English as v15; only the ties between Bani lines and the main text are new.
- A check now walks every Bani as the app shows it before any database is released. Database v15 had 133 failing lines; v16 has none.

## Still showing BaniDB's English, and why

- Lines for which The Guru Granth Sahib Project's English is not in our capture (most of Jap Ji Sahib and Sukhmani Sahib, for example).
- Dasam Banis and the Dasam part of Rehras.
- 85 heading lines in Vars The Guru Granth Sahib Project has not yet done.
- Search results, Listen results and the Words list always show BaniDB's English. Not changed in this build.

## Not proven until tried on a phone

- As beta 2. The Bani fix has been checked in the app on the Mac, not yet on a phone.
