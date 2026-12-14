r"""Regenerates account-sync/engine-files/engine-manifest.json: the sync engine's download list (2026-10-24).

Usage (from the app folder, with ..\tools\python-env):
  ..\tools\python-env\Scripts\python.exe -I scripts/sync-engine-manifest.py <mitmproxy version> <python 3.x.y version>
  e.g. ... sync-engine-manifest.py 12.3.1 3.14.8

pip resolves mitmproxy's packages for Windows x64 / the CPython minor of the given Python (nothing is installed: --dry-run --report).
mitmproxy-windows and pydivert are left out: they carry the WinDivert driver that Windows Defender flags,
and this app's reverse-proxy sync never uses it (stand-ins in engine-files refuse those modes).
The Python checksum is taken from python.org's own SPDX file for the release.
After regenerating: run scripts/check-account-sync.mjs (installs and tests the engine) and a real sync.
"""
import json
import os
import re
import subprocess
import sys
import tempfile
import urllib.request

APP = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
mitm, py = sys.argv[1], sys.argv[2]
# Wheels must match the embeddable runtime (2026-10-29: 3.13 gets no more Windows builds, so 3.14).
py_minor = ".".join(py.split(".")[:2])
LEFT_OUT = {"mitmproxy-windows", "pydivert"}

with tempfile.TemporaryDirectory() as tmp:
    report = os.path.join(tmp, "report.json")
    subprocess.run([sys.executable, "-m", "pip", "install", f"mitmproxy=={mitm}", "--dry-run", "--ignore-installed", "--only-binary=:all:",
                    "--platform", "win_amd64", "--python-version", py_minor, "--implementation", "cp", "--target", os.path.join(tmp, "t"),
                    "-q", "--report", report], check=True)
    items = json.load(open(report))["install"]
wheels = [{"name": i["metadata"]["name"], "version": i["metadata"]["version"], "url": i["download_info"]["url"],
           "sha256": i["download_info"]["archive_info"]["hashes"]["sha256"]}
          for i in items if i["metadata"]["name"].lower().replace("_", "-") not in LEFT_OUT]
zip_name = f"python-{py}-embed-amd64.zip"
spdx = urllib.request.urlopen(f"https://www.python.org/ftp/python/{py}/{zip_name}.spdx.json").read().decode()
sums = re.findall(r'"checksumValue":\s*"([0-9a-f]{64})"', spdx)
if not sums:
    sys.exit("No SHA-256 in python.org's SPDX file.")
# The SPDX file lists the archive's own checksum; confirm it against a download.
data = urllib.request.urlopen(f"https://www.python.org/ftp/python/{py}/{zip_name}").read()
import hashlib  # noqa: E402
actual = hashlib.sha256(data).hexdigest()
if actual not in sums:
    sys.exit(f"Downloaded {zip_name} ({actual}) does not match python.org's SPDX checksums.")
path = os.path.join(APP, "account-sync", "engine-files", "engine-manifest.json")
old = json.load(open(path, encoding="utf-8"))
manifest = {"description": old["description"], "version": f"mitmproxy {mitm}, Python {py}",
            "python": {"url": f"https://www.python.org/ftp/python/{py}/{zip_name}", "sha256": actual}, "wheels": wheels}
with open(path, "w", encoding="utf-8", newline="\n") as fh:
    json.dump(manifest, fh, indent=1)
print(f"{len(wheels)} packages + Python {py}; left out: {sorted(LEFT_OUT)}. Update control.ps1's version check if mitmproxy changed.")
