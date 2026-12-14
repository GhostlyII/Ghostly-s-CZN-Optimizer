# Third-party notices

## Optional account sync

The capture protocol/state adapter references hub-czn commit `3675716a51ebbb451aaa4ac32edae79ef2142463` and Ikkoru Vribbels commit `8b3f1ffe99ac29707601b57fe8575d712a4628ba`, under MIT. Attribution: Copyright (c) 2025 Vorbroker; Copyright (c) 2026 Ikkoru. The full applicable MIT text is embedded in `account-sync/THIRD_PARTY_LICENSES.txt` and written beside the optional helper. Existing hub-czn license text below also applies. The optional component downloads Python from python.org and checksum-pinned mitmproxy dependencies from PyPI, preserving the extracted Python and wheel licenses. It excludes WinDivert. Source: <https://github.com/mitmproxy/mitmproxy>. Account snapshots and CA private keys are never bundled in releases.

## hub-czn (MIT licence)

Ghostly’s CZN Optimizer uses data and images taken from [hub-czn](https://github.com/sostenesfreitas/hub-czn), a community Chaos Zero Nightmare optimizer, retrieved on 2026-10-12 (repository last updated 2026-06-19):

- **Partner data:** `data/game/partners.json`, converted from `api/game_data/partners.py` by `scripts/data-extraction/convert_hubczn_partners.py`.
- **Game resource ids:** used in `data/game/assets.json`, from `api/data/game_db.json` and `api/game_data/*.py`.
- **Images:** `public/game/`, from `api/assets/`: attribute icons and Memory Fragment piece images, which hub-czn's author extracted from the game client. (Its 72 px portraits and set icons were used until 1.2.0; the owner's larger portraits replaced them, and each set's icon is now its first piece.)
- **Import format:** the reader for hub-czn export files (`src/domain/io/hubczn.ts`) follows hub-czn's documented field meanings.

The hub-czn repository is distributed under this licence:

```
MIT License

Copyright (c) 2025 Vorbroker

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Vribbels CZN Optimizer, Ikkoru fork (MIT licence)

Ghostly’s CZN Optimizer uses data from the [Vribbels CZN Optimizer (Ikkoru fork)](https://github.com/Ikkoru/Vribbels-CZN-Optimizer), version v2.5.1, from a copy downloaded by the project owner on 2026-10-14:

- **Character damage and set shares:** `data/game/character-focus.json`, the Extra Attack, Agony, Fracture/Scorched and per-set shares from `Vribbels/default_settings/optimizer_settings.json`, extracted by `scripts/data-extraction/extract_vribbels_focus.py`. No code is copied.

The Vribbels CZN Optimizer is distributed under this licence:

```
MIT License

Copyright (c) 2025 Vorbroker
Copyright (c) 2026 Ikkoru

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Text recognition for the screen scan (since 1.2.0)

The screen scan reads text with these packages, shipped inside the app. Nothing is downloaded at run time.

| Component | Version | Licence | Notes |
| --- | --- | --- | --- |
| [tesseract.js](https://github.com/naptha/tesseract.js) | 7.0.0 | Apache-2.0 | JavaScript wrapper; licence text in the package folder and shipped with the app's OCR files |
| [tesseract.js-core](https://github.com/naptha/tesseract.js-core) | 7.0.0 | Apache-2.0 | WebAssembly build of the [Tesseract OCR engine](https://github.com/tesseract-ocr/tesseract) (Apache-2.0) and the Leptonica image library (BSD 2-Clause); licence text in the shipped license bundle |
| English model `eng.traineddata` (`4.0.0_best_int`) | from [@tesseract.js-data/eng](https://www.npmjs.com/package/@tesseract.js-data/eng) 1.0.0 | Apache-2.0 (model, from [tesseract-ocr/tessdata_best](https://github.com/tesseract-ocr/tessdata_best)); package MIT | Shipped inside the exe as `ocr/eng.traineddata.gz` |
| node-fetch 2.7.0, whatwg-url 5.0.0, tr46 0.0.3, bmp-js 0.1.0, is-url 1.2.4, regenerator-runtime 0.13.11, zlibjs 0.3.1, opencollective-postinstall 2.0.3 | | MIT | Dependencies of tesseract.js |
| webidl-conversions 3.0.1 | | BSD-2-Clause | Dependency of whatwg-url |
| idb-keyval 6.3.0, wasm-feature-detect 1.9.0 | | Apache-2.0 | Dependencies of tesseract.js |

Full distributed dependency license/NOTICE texts and a versioned inventory are included in [licenses/](licenses/README.md). The generator checks for missing texts during packaging.

## Artwork from the project owner (since 1.2.0)

Character and partner portraits (104 px) and Memory Fragment piece images were supplied by the project owner in `assets/` (game-client art, 2026-10-13) and copied into `public/game/` by `scripts/data-extraction/import_owner_assets.py`. See [ARTWORK.md](ARTWORK.md).

## Game artwork and data

Chaos Zero Nightmare, its characters, partners, artwork and game data belong to their respective owners (Smilegate / Super Creative). Ghostly’s CZN Optimizer is an unofficial, non-commercial fan tool and is not affiliated with or endorsed by them. The bundled artwork is used to identify characters, partners and equipment for personal use. If you share showcase images, keep them non-commercial.

## Community sources

Build and partner recommendations are based on these community guides, credited and linked in the app next to each recommendation:

- [Sproot's Nightmare Spreadsheet](https://docs.google.com/spreadsheets/d/1-KkQUFrjD_2Un3zMDmypCwZFVF5VmowswqYdLt9MOw8/)
- [Prydwen.gg](https://www.prydwen.gg/chaos-zero-nightmare/)

The app keeps only the facts from them (recommended sets, main stats, sub-stat priorities, stat goals, partner rankings and team members); their write-ups, explanations and team names are not copied. Read their pages for the reasoning. Game text in the app (Potentials, Ego Manifestations, set and partner effects) comes from the game's own data. The recommendations are the opinions of the guides' authors.

Character base stats (level 1 and level 60) come from [czn.gg](https://czn.gg/characters/) by DotGG, read from the public data feed its pages use (since 1.2.0). Only the numbers are used; czn.gg's guides, descriptions and images are not copied. The app credits czn.gg on each character's base stats.

## App framework and libraries

The app is built with [Tauri](https://github.com/tauri-apps/tauri) (MIT or Apache-2.0), the Rust [windows](https://github.com/microsoft/windows-rs) bindings (MIT or Apache-2.0), [rfd](https://github.com/PolyMeilex/rfd) native dialogs (MIT), [React](https://react.dev/) (MIT), [Zustand](https://github.com/pmndrs/zustand) (MIT), [Zod](https://zod.dev/) (MIT) and [Lucide](https://lucide.dev/) icons (ISC). The exe carries the Tesseract worker and core licence texts with its OCR files. Full required notices accompany the portable app in `licenses/DEPENDENCY-LICENSES.txt`; see `licenses/inventory.json` for versions and exact source locations, including MPL-2.0 dependencies.

## Credits

Thanks to Prydwen.gg and Sproot's Nightmare Spreadsheet for their character guides and team recommendations, to czn.gg for published base stats, to the hub-czn and Vribbels CZN Optimizer authors for their open-source work, and to the Chaos Zero Nightmare community. Recommendations shown in the app are credited to their source next to each one.
