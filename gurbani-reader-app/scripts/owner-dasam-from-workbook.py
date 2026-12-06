#!/usr/bin/env python3
"""Turns the owner's Dasam workbook into the private translations file the owner build reads.

    python3 scripts/owner-dasam-from-workbook.py "<workbook.xlsx>"

Each sheet is one Bani. Only the "Your English" column is read; the Gurmukhi in the workbook
is there for the owner to read and is never written back to the reading database. The output,
data/owner-layer/dasam-owner-translations.private.json, is ignored by git and is built into
the app only when VITE_OWNER_BUILD=true.
"""
import json
import sys
from pathlib import Path

from openpyxl import load_workbook

SHEETS = {
    'Jaap Sahib': 'jaap',
    'Shabad Hazare Patshahi 10': 'shabad-hazare-patshahi-10',
    'Tav Prasad Savaiye': 'tav-prasad-savaiye',
    'Chaupai Sahib': 'benti-chaupai',
}


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    book = load_workbook(sys.argv[1], read_only=True, data_only=True)
    banis: dict[str, dict[str, str]] = {}
    for title, token in SHEETS.items():
        if title not in book.sheetnames:
            print(f'No sheet named "{title}"; skipped.')
            continue
        rows = book[title].iter_rows(min_row=2, values_only=True)
        lines = {str(int(row[0])): str(row[3]).strip() for row in rows if row and row[0] is not None and len(row) > 3 and row[3] and str(row[3]).strip()}
        if lines:
            banis[token] = lines
        print(f'{title}: {len(lines)} lines with English')
    out = Path(__file__).resolve().parent.parent / 'data' / 'owner-layer' / 'dasam-owner-translations.private.json'
    out.write_text(json.dumps({'version': 1, 'banis': banis}, ensure_ascii=False, indent=1), encoding='utf-8')
    print(f'Wrote {out}')


if __name__ == '__main__':
    main()
