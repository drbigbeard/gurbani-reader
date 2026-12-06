# Shabad Sojhi v0.16 RC7

RC7 answers the owner's test of RC6 on an Android phone: translations repeated and
out of step with the Gurbani, source words on every block, and too little Gurbani on
the screen. It ships a new reading database, v12.

## Translations line by line

- TGGSP passage translations are divided line by line. 635 passages (3,329 lines) are
  divided where TGGSP's own English has one line per Gurbani line and the verse numbers
  and rahau marks agree on both sides. 124 more (1,019 lines) are divided by proposal;
  where one English sentence covers two or more Gurbani lines it is shown once, after
  the last of them. 14 passages could not be divided and stay whole.
- The 48 passages divided by hand in the owner's workbook are used as written.
- 67 Gurbani lines that were never linked to their passage are linked. These caused the
  repeated translations in Asa Di Vaar.
- TGGSP's draft placeholder text ("Type Text Here") is removed; BaniDB English shows on
  those lines.
- The Mool Mantar at the start of Jap Ji Sahib has its translation.
- `09_PASSAGES_TO_CHECK.xlsx` lists every proposed and undivided passage for review.

## Reading screen

- No source words on translations. A solid rail is TGGSP, a dashed rail is BaniDB; the
  key is in Layers.
- One slim bar: back, title, Aa, Layers. On an Ang the title is the Ang number; tap it
  to jump. Read/Study is inside Layers.
- Gurbani is the largest text (22 px at 100%); transliteration and English are smaller
  and lighter; spacing is tighter. Sizes remain adjustable under Aa.
- Transliteration is BaniDB's on every line. TGGSP's style is an option in Layers and
  applies only to a Shabad that has it on every line (376 Shabads).
- Ang 463 at phone size: 9,708 px tall in RC6, 6,781 px in RC7. Jap Ji Sahib: 73,641 px
  to about 45,700 px.

## Other screens

- Every screen has one small title row.
- Home: Continue reading and Listen side by side, the search box, and a two-column grid
  of shortcuts. Customise Home and the tips are removed.
- Search: Listen is a button in the search row beside the microphone. Results are
  compact.
- Banis: compact rows; Nitnem in daily order from Japji Sahib, then saved Banis, then
  all Banis A to Z. The TGGSP pill is removed.
- Settings opens with Help.

## Search

- Ordinary Roman spellings find lines that carried TGGSP's academic transliteration
  ("sache tere khand" now finds Ang 463).
- Roman first-letter search was missing lines whose transliteration has brackets, such
  as "ana(n)dh". First-letter entries are rebuilt for 22,631 lines.

## Not yet tested on a phone

All of the above was checked in a browser at phone size against the v12 database, not
on a device. The Android build goes to the owner first. iPhone (TestFlight build 26)
follows only after the owner approves.
