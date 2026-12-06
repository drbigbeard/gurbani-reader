
## Added on 6 December 2026

- **Listening.** Identify Keertan now cuts what it hears into short overlapping windows, drops immediate repeats and ranks Shabads by how many windows agree, so a repeated phrase or singing that runs across a line break no longer returns nothing. Each candidate is labelled strong, likely or possible. Checked by simulation only; not yet tested with real audio.
- **TGGSP content.** The reading database is now version 11, refreshed from a TGGSP capture dated 6 December 2026: 75 published collections, including the five Savaiye compositions released since July. Collections the provider has not yet published are still included, as in RC5. Passage translations are rebuilt from the provider's full text (83 were missing sentences).
- The database file name changes to `gurbani_reader_v11`, so an installed app copies the new content on first launch. Bookmarks and notes are kept in a separate database and are not affected.

## Added later on 6 December 2026 (reading database v11.2)

- **Your own work is kept apart from TGGSP.** The line-by-line division, heading translations and corrected wording from the reviewed workbook now live in `gurbani-reader-app/data/owner-layer/tggsp-owner-layer.json` and are applied to their own table after every TGGSP refresh. A refresh can no longer overwrite them. If TGGSP changes a sentence underneath one of your edits, the build reports it.
- **Line-by-line translation.** 48 of the 53 workbook passages are now shown line by line (344 lines). Five are still shown as whole passages because at least one of their lines has no English in the workbook; the build report lists them. A passage is never shown half divided.
- **Heading lines.** 3,450 heading lines across Guru Granth Sahib carry the workbook's English, labelled TGGSP.
- **No translation gaps.** Where TGGSP has no English for a line, the BaniDB English is shown and labelled as such. This applies to Jap Ji Sahib and Sukhmani Sahib in particular. Every translation block names its source.
- **Spelling.** "Naame" in three English workbook cells is corrected to "name". Transliteration is never changed.
- **Listening.** One button, "Listen to Gurbani or Keertan", sits under the search box. The details beneath it say where the audio goes.
- **Roman-letter search is faster.** A missing database index was the cause of the slow searches (slowest one in twenty: 3.0 s before, 0.3 s after, measured on a Mac).
- **Backups.** Restoring a backup now shows what will be replaced and asks first. Damaged or oversized backup files are refused with a plain message.
- **Install check.** If the Gurbani text did not copy fully on first launch, the app copies it again once and otherwise says clearly that the text is not installed. Reading databases left by older versions are deleted.
- **Smaller fixes.** Opening an empty Ang moves to the next Ang that has text; tapping a line opens its actions in Read as well as Study; "Load more" disappears when a Raag list is complete; search hits on a whole Shabad open the Shabad rather than a wrong line.

Not yet tested on a phone: the Android listener, the install check and the deletion of old databases.

## Android signing key

The key that signed RC5 was held only in a GitHub build cache and was lost. RC6 is signed with a new permanent key, held as GitHub secrets and on the owner's Mac. RC6 therefore cannot install over RC5 (export a backup, uninstall, install, restore). Every build from RC6 onwards carries the same certificate and updates in place; the build fails if it does not.
