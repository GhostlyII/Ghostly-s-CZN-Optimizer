r"""Shared helpers of the four rip importers (import_relics, import_bosses, import_character_play, import_relic_icons).

Two options, the same in every importer (added 2026-11-27, Phase 6):
  --dry-run     compute everything and print what would change (added / changed / removed), write nothing into the app
  --out <dir>   write the files into <dir> instead of the app, with the app's own layout (<dir>/data/game/..., <dir>/public/game/...);
                the diff is still printed against the app's current files, and the app itself is never touched
With neither option the importer writes into the app, as before. Both together: files go to <dir> only.

Importers load this file by path (they run with `python -I`, which does not put the script folder on sys.path).
"""
import json
import os
import sys

for _stream in (sys.stdout, sys.stderr):  # names of relics / bosses may hold characters the Windows console code page lacks
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass

MAX_LIST = 12 # names shown per added / changed / removed list; the counts are always complete


def parse_args(argv, bool_flags=()):
    """Split argv into positional arguments and options. bool_flags: extra on/off flags such as '--pictures'."""
    pos, opts = [], {"dry_run": False, "out": None}
    for flag in bool_flags:
        opts[flag.lstrip("-").replace("-", "_")] = False
    it = iter(argv)
    for a in it:
        if a == "--dry-run":
            opts["dry_run"] = True
        elif a == "--out":
            value = next(it, None)
            if not value or value.startswith("--"):
                sys.exit("--out needs a folder.")
            opts["out"] = value
        elif a.startswith("--out="):
            opts["out"] = a[len("--out="):]
        elif a in bool_flags:
            opts[a.lstrip("-").replace("-", "_")] = True
        elif a.startswith("--"):
            sys.exit(f"Unknown option {a}")
        else:
            pos.append(a)
    return pos, opts


def destination(app, opts):
    """Folder the files are written into, or None when nothing is written (dry run without --out)."""
    if opts["out"]:
        return os.path.abspath(opts["out"])
    return None if opts["dry_run"] else os.path.abspath(app)


def load_json(path):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return None


def _entries(doc, top_key, key_field):
    """doc[top_key] as {key: item}. A list is keyed by item[key_field]; a dict keeps its own keys."""
    part = (doc or {}).get(top_key)
    out = {}
    if isinstance(part, dict):
        return {str(k): v for k, v in part.items()}
    for i, item in enumerate(part or []):
        key = str(item.get(key_field)) if isinstance(item, dict) and key_field in item else f"#{i}"
        while key in out:  # a repeated id must not hide a row
            key += "'"
        out[key] = item
    return out


def _name(item):
    if isinstance(item, dict):
        for f in ("name", "title", "text"):
            if isinstance(item.get(f), str) and item[f]:
                return item[f][:48]
    return ""


def _short(v):
    s = json.dumps(v, ensure_ascii=False)
    return s if len(s) <= 36 else s[:33] + "..."


def _field_changes(old, new):
    if not (isinstance(old, dict) and isinstance(new, dict)):
        return "value: " + _short(old) + " -> " + _short(new) if not isinstance(old, (dict, list)) and not isinstance(new, (dict, list)) else "value changed"
    parts = []
    for k in sorted(set(old) | set(new)):
        if old.get(k) == new.get(k):
            continue
        if k not in old or k not in new:
            parts.append(f"{k} {'added' if k not in old else 'removed'}")
        elif all(not isinstance(x, (dict, list)) for x in (old[k], new[k])):
            parts.append(f"{k}: {_short(old[k])} -> {_short(new[k])}")
        else:
            parts.append(k)
    return ", ".join(parts[:6]) + (f", +{len(parts) - 6} more" if len(parts) > 6 else "")


def diff_docs(label, old, new, spec):
    """Print an added / changed / removed list per collection of the document; return (added, changed, removed) totals.
    spec: [(top_key, key_field)], key_field None for a dict. Everything else at the top level is compared as a whole."""
    totals = [0, 0, 0]
    covered = {k for k, _ in spec}
    if old is None:
        print(f"{label}: no file in the app yet, everything below is new")
    for top_key, key_field in spec:
        a, b = _entries(old, top_key, key_field), _entries(new, top_key, key_field)
        added = [k for k in b if k not in a]
        removed = [k for k in a if k not in b]
        changed = [k for k in b if k in a and a[k] != b[k]]
        for i, lst in enumerate((added, changed, removed)):
            totals[i] += len(lst)
        print(f"{label} {top_key}: {len(b)} now, +{len(added)} added, ~{len(changed)} changed, -{len(removed)} removed")
        for sign, keys, src in (("+", added, b), ("~", changed, b), ("-", removed, a)):
            for k in keys[:MAX_LIST]:
                extra = f"  [{_field_changes(a.get(k), b.get(k))}]" if sign == "~" else ""
                print(f"    {sign} {k}  {_name(src[k])}{extra}".rstrip())
            if len(keys) > MAX_LIST:
                print(f"    {sign} ... and {len(keys) - MAX_LIST} more")
    other = [k for k in sorted(set(old or {}) | set(new or {})) if k not in covered and (old or {}).get(k) != (new or {}).get(k)]
    if other and old is not None:
        print(f"{label} other fields changed: {', '.join(other)}")
        totals[1] += len(other)
    return tuple(totals)


def summary(label, added, changed, removed):
    """One machine-readable line patch-update.mjs reads."""
    print(f"SUMMARY {label}: added={added} changed={changed} removed={removed}")


def publish_json(label, doc, app, rel, spec, opts, indent=1):
    """Diff `doc` against <app>/<rel>, then write it per the options. Returns the (added, changed, removed) totals."""
    target = os.path.join(app, rel)
    totals = diff_docs(label, load_json(target), doc, spec)
    dest = destination(app, opts)
    if dest is None:
        print(f"{label}: dry run, nothing written.")
    else:
        path = os.path.join(dest, rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        # 5.0.132: keep the line endings the app's file already has (relics.json is CRLF in the repository), so an update shows only the
        # real changes instead of every line.
        newline = "\n"
        if os.path.exists(target):
            with open(target, "rb") as fh:
                head = fh.read(4096)
            if b"\r\n" in head:
                newline = "\r\n"
        with open(path, "w", encoding="utf-8", newline=newline) as fh:
            json.dump(doc, fh, ensure_ascii=False, indent=indent)
            fh.write("\n")
        print(f"{label}: written to {path}" + (" (the app is untouched)" if opts["out"] else ""))
    summary(label, *totals)
    return totals
