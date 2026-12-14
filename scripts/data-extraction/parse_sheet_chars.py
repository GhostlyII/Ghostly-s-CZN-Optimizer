"""Extract per-character memory-fragment recommendations from Sproot's Nightmare Spreadsheet CSV tabs.

Usage: py -I parse_sheet_chars.py <tabs_dir> <out_json> <out_review_txt>

Each character tab has a row of set-group names, then a cell starting with
"Important Substats:" (substat priority + "Main Stat Rec"), then a row of comments.
"""
import csv
import json
import os
import re
import sys

NON_CHAR_TABS = {
    "Form Responses 1", "Memory Sets", "Glossary", "Partner Info", "Char Synergies", "Relics",
    "Zero mods", "Whale Nutrition Guide", "Chaos Specs", "Whale Food Math", "Cycles", "S4 Desires",
    "Colossus P1", "Great Rift (Haku)", "Checklist", "Change Log",
}


def read_rows(path):
    with open(path, encoding="utf-8", newline="") as fh:
        return list(csv.reader(fh))


def groups_from_row(row):
    """Split a row into contiguous non-empty cell groups, separated by 1+ empty cells, remembering column spans."""
    groups = []
    cur = None
    for ci, cell in enumerate(row):
        val = cell.strip()
        if val:
            if cur is None:
                cur = {"start": ci, "cells": []}
                groups.append(cur)
            cur["cells"].append(val)
            cur["end"] = ci
        else:
            # two consecutive empty cells close a group (single empties occur inside groups e.g. "Executioner,,Cursed")
            if cur is not None and ci - cur["end"] >= 2:
                cur = None
    return groups


def main():
    tabs_dir, out_json, out_review = sys.argv[1:4]
    result = []
    review = []
    for name in sorted(os.listdir(tabs_dir)):
        tab = name.rsplit("__", 1)[0]
        if tab in NON_CHAR_TABS:
            continue
        rows = read_rows(os.path.join(tabs_dir, name))
        entry = {"tab": tab, "gid": name.rsplit("__", 1)[1][:-4], "builds": [], "dates": []}
        for row in rows:
            for cell in row:
                m = re.match(r"^(Added|Released|Last Edit)\s*(\d+/\d+)?$", cell.strip())
                if m:
                    entry["dates"].append(cell.strip())
            joined = ",".join(row)
            m = re.search(r"(Added|Released) (\d+/\d+)", joined)
            if m and not any(d.startswith(m.group(1)) for d in entry["dates"]):
                entry["dates"].append(m.group(0))
        for ri, row in enumerate(rows):
            for ci, cell in enumerate(row):
                if cell.strip().startswith("Important Substats"):
                    sets_row = rows[ri - 1] if ri > 0 else []
                    comments_row = rows[ri + 1] if ri + 1 < len(rows) else []
                    groups = groups_from_row(sets_row)
                    for g in groups:
                        comment = " ".join(c.strip() for c in comments_row[g["start"]:g["end"] + 5] if c.strip())
                        entry["builds"].append({"sets": g["cells"], "comment": comment})
                    entry["statsCell"] = cell.strip()
        result.append(entry)
        review.append(f"===== {tab} dates={entry['dates']}")
        for b in entry["builds"]:
            review.append(f"    SETS: {b['sets']}  ::  {b['comment'][:200]}")
        review.append("    STATS: " + entry.get("statsCell", "<none>").replace("\n", " | "))
    with open(out_json, "w", encoding="utf-8") as fh:
        json.dump(result, fh, indent=1, ensure_ascii=False)
    with open(out_review, "w", encoding="utf-8") as fh:
        fh.write("\n".join(review))
    print(f"parsed {len(result)} tabs")


if __name__ == "__main__":
    main()
