#!/usr/bin/env python3
"""Reads the owner's returned passage-approval workbook into the owner layer.

The approval workbook (11_PASSAGES_TO_APPROVE.xlsx) proposes a line-by-line division of TGGSP
passages, every line pre-filled "Approve". The owner changes only what they disagree with. This
script adds the result to data/owner-layer/tggsp-owner-layer.json.

What it guarantees:
  * Nothing already in the owner layer is changed or removed. Lines from the owner's own
    workbook stay byte for byte as they are and always win. Only lines this script added on
    an earlier run (they carry "review") are replaced, so a corrected workbook can be re-imported.
  * A passage is taken only when every one of its lines is settled. One "Not sure", a blank
    Decision, or "Change" with no English leaves the whole passage out and lists it in the report.
  * It writes nothing but the layer file. It does not touch a database or the app.

How a row is read:
  * "Your English" filled in       the owner's wording for that line (status Amend).
  * otherwise Decision "Approve"   the proposed English (status Approve).
  * a line that shares a sentence  stored with no English and "sharedWith" = the line below that shows it.
  * heading rows                   left to the layer's heading English, unless the owner typed their own; a heading
                                   with no English at all is stored as having none (the app shows BaniDB there).
  * a line the owner already has   never written; if the owner typed a change there it is reported, not applied.

Usage (needs openpyxl):
  python -I scripts/owner-layer-from-review.py <returned.xlsx> data/owner-layer/tggsp-owner-layer.json [--out other.json] [--dry-run] [--review name]
"""
import hashlib, json, re, sys
import openpyxl

args = [a for i, a in enumerate(sys.argv[1:], 1) if not a.startswith("--") and sys.argv[i - 1] not in ("--out", "--review")]
workbook_path, layer_path = args[0], args[1]
out_path = sys.argv[sys.argv.index("--out") + 1] if "--out" in sys.argv else layer_path
dry_run = "--dry-run" in sys.argv
# Each review workbook has its own name, so importing one never removes the lines another added.
REVIEW = sys.argv[sys.argv.index("--review") + 1] if "--review" in sys.argv else "passages-to-approve-2026-12-06"
clean = lambda value: re.sub(r"[ \t ]+", " ", str(value if value is not None else "")).strip()

layer = json.load(open(layer_path, encoding="utf-8"))
kept = [row for row in layer["lines"] if row.get("review") != REVIEW]              # everything that is not ours stays, in place
owner_text = {row["canonicalLineId"]: row for row in kept if clean(row.get("english"))}

book = openpyxl.load_workbook(workbook_path, data_only=True)
passages, order = {}, []
for sheet in book.worksheets:
    head = [clean(c.value) for c in next(sheet.iter_rows(min_row=1, max_row=1))]
    if "Line id" not in head or "Passage" not in head: continue
    col = {name: head.index(name) for name in ("Gurbani", "Decision", "Look", "Line id", "Passage", "Kind", "Proposal as sent")}
    col["english"] = next(i for i, name in enumerate(head) if name.startswith("Proposed English"))
    col["yours"] = next(i for i, name in enumerate(head) if name.startswith("Your English"))
    for number, cells in enumerate(sheet.iter_rows(min_row=2, values_only=True), 2):
        line_id, passage = clean(cells[col["Line id"]]), clean(cells[col["Passage"]])
        if not line_id or not passage: continue                               # title bars, TGGSP boxes, spacers
        if passage not in passages: passages[passage] = []; order.append(passage)
        passages[passage].append({"sheet": sheet.title, "row": number, "id": line_id, "gurmukhi": clean(cells[col["Gurbani"]]),
            "english": clean(cells[col["english"]]), "yours": clean(cells[col["yours"]]), "decision": clean(cells[col["Decision"]]).lower(),
            "kind": clean(cells[col["Kind"]]), "sent": clean(cells[col["Proposal as sent"]])})

report = {"workbook": workbook_path.split("/")[-1], "passagesInWorkbook": len(order), "passagesImported": 0, "linesAdded": 0,
          "linesInOwnerWording": 0, "linesSharingASentence": 0, "linesLinkedToPassage": 0, "ownerLinesKept": 0,
          "passagesLeftOut": [], "changesToOwnerLinesNotApplied": [], "existingLinesUntouched": len(kept)}
added = []
for passage in order:
    rows, problems = passages[passage], []
    seen = set()
    for row in rows:
        if row["id"] in seen: problems.append(f'row {row["row"]}: the same Gurbani line appears twice (was the sheet sorted or a row copied?)')
        seen.add(row["id"])
        if row["decision"] == "not sure": problems.append(f'row {row["row"]}: marked Not sure')
        elif row["decision"] not in ("approve", "change"): problems.append(f'row {row["row"]}: Decision is blank or not recognised ({row["decision"] or "blank"})')
        elif row["decision"] == "change" and not row["yours"] and row["english"] == row["sent"]: problems.append(f'row {row["row"]}: marked Change but no English given')
    if problems:
        report["passagesLeftOut"].append({"passage": passage, "sheet": rows[0]["sheet"], "why": problems})
        continue
    new = []
    for index, row in enumerate(rows):
        existing = owner_text.get(row["id"])
        if existing:                                                           # the owner's own line: never written over
            report["ownerLinesKept"] += 1
            if row["yours"] and clean(row["yours"]) != clean(existing["english"]):
                report["changesToOwnerLinesNotApplied"].append({"passage": passage, "sheet": row["sheet"], "row": row["row"],
                    "ownerLayerHas": existing["english"], "typedInReview": row["yours"]})
            continue
        english = row["yours"] or row["english"]
        in_owner_words = bool(row["yours"]) or row["english"] != row["sent"]
        kind = row["kind"]
        if kind == "heading" and not in_owner_words and english: continue      # the layer's heading English applies
        entry = {"passage": passage, "canonicalLineId": row["id"], "gurmukhi": row["gurmukhi"], "english": english, "transliteration": "",
                 "status": "Amend" if in_owner_words else "Approve", "note": "", "fromProviderText": not in_owner_words, "review": REVIEW}
        if kind == "link": entry["linkToPassage"] = True; report["linesLinkedToPassage"] += 1
        if not english:
            anchor = next((later["id"] for later in rows[index + 1:] if later["yours"] or later["english"]), None) if kind == "share" else None
            if anchor: entry["sharedWith"] = anchor; report["linesSharingASentence"] += 1
            else: entry["noEnglish"] = True                                    # the app shows BaniDB on this line
        if in_owner_words: report["linesInOwnerWording"] += 1
        new.append(entry)
    added += new
    report["passagesImported"] += 1
    report["linesAdded"] += len(new)

layer["lines"] = kept + added
reviews = [r for r in layer.get("reviews", []) if r.get("review") != REVIEW]
reviews.append({"review": REVIEW, "workbook": report["workbook"], "workbookSha256": hashlib.sha256(open(workbook_path, "rb").read()).hexdigest(),
                "passagesImported": report["passagesImported"], "linesAdded": report["linesAdded"]})
layer["reviews"] = reviews
if not dry_run:
    json.dump(layer, open(out_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(json.dumps(report, ensure_ascii=False, indent=1))
