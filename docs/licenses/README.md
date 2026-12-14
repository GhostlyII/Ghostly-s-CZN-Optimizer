# License bundle

`APP-LICENSE.txt` contains the app's own MIT license. `DEPENDENCY-LICENSES.txt` preserves full dependency license and NOTICE texts, including Lucide's Feather-derived MIT notices and OCR component notices. Identical texts are stored once with references from each package. `inventory.json` records versions, declared licenses and source locations.

Regenerate with `node scripts/stage-licenses.mjs` after `npm ci` and restoring locked Cargo dependencies. Packaging runs this automatically. Missing license text fails the generator. Audited upstream copies in `upstream/` fill gaps in published archives; preserve their source URLs. The tr46 0.0.3 archive declares MIT but omits its text; the upstream project's MIT notice is retained, with that distinction recorded.

The Cargo inventory conservatively includes resolved build dependencies as well as runtime crates. An entry does not mean that the entire package is linked into the EXE. Build/test-only npm packages are excluded from the shipped frontend inventory.

## MPL-2.0 source availability

Some unmodified Rust dependencies use MPL-2.0. Their exact released source is obtainable at the version-specific `source` links in `inventory.json` (the crates.io crate downloads include source). The MPL applies to those files; it does not replace the app's MIT license. If these dependencies are modified, provide the corresponding modified source and notices before distributing that build.

## Optional sync engine

The main EXE does not include Python or the downloaded wheel contents. Installing the checksum-pinned component extracts Python's license and each wheel's `.dist-info` metadata/licenses alongside the engine in `account-sync/engine-py/`. Extraction preserves these files. publicsuffix2 carries its MPL text inside the package directory. The mitmproxy_rs wheel omits a license file; its version-specific upstream MIT notice is also carried in the adapter notice file below. Keep them with the component; a top-level list of package names is not a replacement. The adapter's hub-czn/Vribbels MIT texts are separately embedded and extracted as `account-sync/THIRD_PARTY_LICENSES.txt`.
