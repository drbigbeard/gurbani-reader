#!/usr/bin/env python3
"""Turns the owner's reviewed workbook into the owner layer the build applies.

The owner layer is the owner's manual work: the line-by-line division of TGGSP passage
translations, the English for repeated heading lines, and corrected wording. It is kept
in the repository, apart from any TGGSP capture, so that refreshing TGGSP content can
never overwrite it. Run this only when the workbook itself changes.

Usage (needs openpyxl):
  python -I scripts/owner-layer-from-workbook.py <workbook.xlsx> <row-map.csv> data/owner-layer/tggsp-owner-layer.json

row-map.csv gives, for each row of sheet 2, the canonical line and TGGSP passage it belongs
to (columns wb_row, canonical_line_id, tggsp_collection_code, tggsp_section_id,
tggsp_subsection_id, english_check). It was produced by exact text match against the
reading database.
"""
import csv, hashlib, json, re, sys
import openpyxl

workbook_path, map_path, out_path = sys.argv[1:4]
clean = lambda value: re.sub(r'[ \t ]+', ' ', str(value or '')).strip()

# Corrections the owner confirmed on 2026-12-06. English translation only; never transliteration.
def correct_english(text, row, corrections):
    fixed = re.sub(r'\bNaame\b', 'name', text)
    if fixed != text:
        corrections.append({'workbookRow': row, 'was': text, 'now': fixed, 'reason': "replace-all slip: 'Naame' for 'name' (owner ruling 2026-12-06)"})
    return fixed

book = openpyxl.load_workbook(workbook_path, read_only=True, data_only=True)
corrections = []

headings = []
for index, row in enumerate(book['1 · Repeated forms'].iter_rows(values_only=True), start=1):
    if index <= 5 or not row or not clean(row[1]) or not clean(row[3]): continue
    headings.append({'gurmukhi': clean(row[1]), 'english': clean(row[3]), 'source': clean(row[4]), 'workbookRow': index})

sheet2 = {index: row for index, row in enumerate(book['2 · Line translations'].iter_rows(values_only=True), start=1)}
lines = []
for mapped in csv.DictReader(open(map_path, encoding='utf-8-sig')):
    if not mapped['sheet'].startswith('2') or not mapped['canonical_line_id']: continue
    row_number = int(mapped['wb_row']); row = sheet2[row_number]
    english = correct_english(clean(row[4]), row_number, corrections)
    lines.append({
        'passage': f"{mapped['tggsp_collection_code']}:{mapped['tggsp_section_id']}:{mapped['tggsp_subsection_id']}",
        'canonicalLineId': mapped['canonical_line_id'],
        'gurmukhi': clean(row[2]),
        'english': english,
        'transliteration': clean(row[3]),
        'status': clean(row[5]),
        'note': clean(row[6]),
        # False when the wording was written by the owner and was never in the TGGSP passage.
        'fromProviderText': mapped['english_check'] not in ('not_found_in_tggsp_passage', 'blank', ''),
        'workbookRow': row_number,
    })

# Lines the owner approved in the passage review are not in this workbook. Carry them over, so
# that regenerating the layer from the workbook can never drop them.
import os
previous = json.load(open(out_path, encoding='utf-8')) if os.path.exists(out_path) else {}
have = {row['canonicalLineId'] for row in lines if row['english']}
carried = [row for row in previous.get('lines', []) if 'review' in row and row['canonicalLineId'] not in have]
lines += carried
# Heading wording the owner ruled on outside the workbook is kept the same way.
named = {row['gurmukhi'] for row in headings}
headings += [row for row in previous.get('headings', []) if 'ruling' in row and row['gurmukhi'] not in named]

layer = {
    'about': 'Owner layer for TGGSP text in Shabad Sojhi. Applied after every TGGSP refresh; owner text wins.',
    'source': {'workbook': workbook_path.split('/')[-1], 'workbookSha256': hashlib.sha256(open(workbook_path, 'rb').read()).hexdigest()},
    'label': 'TGGSP',
    'corrections': corrections,
    'headings': headings,
    'lines': lines,
}
if previous.get('reviews'): layer['reviews'] = previous['reviews']
json.dump(layer, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(json.dumps({'headings': len(headings), 'lines': len(lines), 'corrections': len(corrections), 'carriedFromPassageReview': len(carried)}))
