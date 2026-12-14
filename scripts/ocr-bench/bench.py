"""Run from the app worktree with Python 3.14 + Pillow, NumPy and ONNX Runtime."""
import hashlib
import json
import re
import statistics
import subprocess
import tempfile
import time
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image

BENCH = Path("../my-data/ocr-bench")
SCRIPTS = Path("scripts/ocr-bench")
MODELS = BENCH / "models/rapidocr-v3.10.0"
MODEL = "en_PP-OCRv4_rec_mobile.onnx"
HASHES = {
    MODEL: "e8770c967605983d1570cdf5352041dfb68fa0c21664f49f47b155abd3e0e318",
    "en_dict.txt": "5662df9d2d03f0e8ca0d3b0649d6acbab904b6a14b3d3521463c71c37c668ce3",
}


def run_json(*args):
    process = subprocess.run(args, check=True, stdout=subprocess.PIPE, encoding="utf-8",
                             creationflags=subprocess.CREATE_NO_WINDOW)
    return json.loads(process.stdout.splitlines()[-1])


def fixtures():
    tests = Path("tests/domain")
    storage = (tests / "ocr-screenshots.test.ts").read_text(encoding="utf-8")
    upgrade = (tests / "ocr-character-screens.test.ts").read_text(encoding="utf-8")
    for shot, block in re.findall(r"\[shot\((\d+)\)\]: \{(.*?)\n  \},", storage, re.S):
        set_id = re.search(r"setId: '([^']+)'", block)[1]
        level = int(re.search(r"level: (\d+)", block)[1])
        rows = re.findall(r"stat: '([^']+)', value: ([\d.]+)", block)
        yield int(shot), "storage", set_id, level, rows
    for line in upgrade.splitlines():
        match = re.match(r"\s*\[(17[124-9]|18[0145]), '([^']+)', (\d+|'\w+'), S\(", line)
        if match:
            shot, set_id, level = match.groups()
            rows = re.findall(r"S\('([^']+)', ([\d.]+)\)", line)
            yield int(shot), "upgrade", set_id, int(level) if level.isdigit() else 1, rows


def make_fields(work):
    layouts = run_json("node", str(SCRIPTS / "app-data.mjs"), "layouts")
    fields = []
    for shot, layout, set_id, level, rows in fixtures():
        source, = (BENCH.parent / "screenshots").glob(f"{shot:03}_*.png")
        with Image.open(source) as source_image:
            image = source_image.convert("RGB")
        # Near-identical upgrade screenshots of the same item stay in one fold.
        group = 171 if shot == 172 else 174 if 174 <= shot <= 180 else shot
        entries = {"title": ("set", set_id), "level": ("level", level)}
        for i, (stat, value) in enumerate(rows):
            entries[f"label{i}"] = ("name", stat.removesuffix("Pct") + "Flat" if stat.endswith("Pct") else stat)
            entries[f"value{i}"] = ("number", float(value))
        for region in layouts[layout]["regions"]:
            key = region["key"]
            if key not in entries:
                continue
            field_type, expected = entries[key]
            rect = region["rect"]
            width, height = rect["width"], rect["height"]
            sx, sy = image.width / 2560, image.height / 1440
            x, y = round(rect["left"] * sx), round(rect["top"] * sy)
            crop = image.crop((x, y, x + round(width * sx), y + round(height * sy)))
            zoom = region.get("zoom", 2 if field_type == "level" else 1)
            path = work / f"{shot}-{key}.png"
            crop.resize((width * zoom, height * zoom), Image.Resampling.BILINEAR).save(path)
            fields.append(dict(shot=shot, group=group, key=key, type=field_type,
                               expected=expected, upgrade=layout == "upgrade", path=str(path)))
    assert len({f["shot"] for f in fields}) == 17
    return fields


def paddle(fields):
    for name, expected in HASHES.items():
        if hashlib.sha256((MODELS / name).read_bytes()).hexdigest() != expected:
            raise ValueError(f"Unexpected file digest for {name}")
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    session = ort.InferenceSession(str(MODELS / MODEL), options, providers=["CPUExecutionProvider"])
    input_name = session.get_inputs()[0].name
    alphabet = [""] + (MODELS / "en_dict.txt").read_text(encoding="utf-8").splitlines() + [" "]
    results = []
    for i, field in enumerate([fields[0], *fields]):
        with Image.open(field["path"]) as image:
            start = time.perf_counter()
            width = min(960, round(image.width * 48 / image.height))
            pixels = np.asarray(image.resize((width, 48), Image.Resampling.BILINEAR))
            tensor = np.zeros((1, 3, 48, max(320, width)), dtype=np.float32)
            tensor[0, :, :, :width] = (pixels[:, :, ::-1].transpose(2, 0, 1) / 127.5) - 1
            logits, = session.run(None, {input_name: tensor})
            assert logits.shape[-1] == len(alphabet), (logits.shape, len(alphabet))
            indices = logits.argmax(axis=-1)[0]
            text = "".join(alphabet[index] for j, index in enumerate(indices)
                           if index and (not j or indices[j - 1] != index))
            if i:
                results.append(dict(text=text.strip(), ms=(time.perf_counter() - start) * 1000))
    return results


def appearance(path):
    with Image.open(path) as image:
        gray = np.asarray(image.convert("L"))
    mask = gray > max(105, np.quantile(gray, 0.98) * 0.64)
    y, x = np.where(mask)
    if not x.size:
        return np.zeros((24, 192), dtype=bool)
    # Preserve glyph proportions and left-align so a roll suffix affects only the end.
    glyphs = mask[y.min():y.max() + 1, x.min():x.max() + 1]
    width = min(192, round(glyphs.shape[1] * 24 / glyphs.shape[0]))
    result = np.zeros((24, 192), dtype=bool)
    result[:, :width] = np.asarray(Image.fromarray(glyphs).resize((width, 24)))
    return result


def hybrid(fields, tess):
    templates = [(f, appearance(f["path"])) for f in fields if f["type"] in {"name", "set"}]
    result = []
    for field, fallback in zip(fields, tess, strict=True):
        if field["type"] not in {"name", "set"}:
            result.append(dict(fallback))
            continue
        start = time.perf_counter()
        query = appearance(field["path"])
        candidates = [(np.count_nonzero(query ^ mask) / max(1, np.count_nonzero(query | mask)), ref["expected"])
                      for ref, mask in templates
                      if ref["group"] != field["group"] and ref["type"] == field["type"]]
        distance, label = min(candidates, default=(1, None))
        result.append(dict(text="", label=label if distance <= 0.64 else None,
                           ms=(time.perf_counter() - start) * 1000))
    return result


def summarize(fields, methods, parsed):
    field_index = {(f["shot"], f["key"]): i for i, f in enumerate(fields)}
    counts = {}
    for name, results, predictions in zip(methods, methods.values(), parsed, strict=True):
        scores, reads = {}, {}
        hits = []
        for field, result, prediction in zip(fields, results, predictions, strict=True):
            hit = result.get("label", prediction) == field["expected"]
            hits.append(hit)
            scores.setdefault(field["type"], []).append(hit)
            reads[field["shot"]] = reads.get(field["shot"], 0) + result["ms"]
        pairs = [hits[i] and hits[field_index[f["shot"], f["key"].replace("label", "value")]]
                 for i, f in enumerate(fields) if f["upgrade"] and f["type"] == "name"]
        counts[name] = dict(accuracy={key: [sum(values), len(values)] for key, values in scores.items()},
                            upgrade_lines=[sum(pairs), len(pairs)],
                            median_screen_ms=round(statistics.median(reads.values()), 2),
                            median_crop_ms=round(statistics.median(r["ms"] for r in results), 2))
    return counts


def main():
    with tempfile.TemporaryDirectory(prefix="ocr-crops-", dir=BENCH) as folder:
        work = Path(folder).resolve()
        fields = make_fields(work)
        job = work / "fields.json"
        job.write_text(json.dumps(fields), encoding="utf-8")
        tess = run_json("node", str(SCRIPTS / "tesseract.mjs"), str(job))
        # Duplicate one field for a warmup and discard that result.
        job.write_text(json.dumps([fields[0], *fields]), encoding="utf-8")
        windows = run_json("powershell.exe", "-NoProfile", "-NonInteractive", "-File",
                           str(SCRIPTS / "windows.ps1"), str(job))[1:]
        methods = {"Tesseract": tess, "Windows OCR": windows, "PP-OCRv4": paddle(fields),
                   "Image matching + Tesseract": hybrid(fields, tess)}
        job.write_text(json.dumps([[dict(field, text=result["text"]) for field, result in
                                    zip(fields, results, strict=True)] for results in methods.values()]),
                       encoding="utf-8")
        parsed = run_json("node", str(SCRIPTS / "app-data.mjs"), str(job))
        scores = summarize(fields, methods, parsed)
        print(json.dumps(scores, indent=2))


if __name__ == "__main__":
    main()
