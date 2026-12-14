// Explicit local assets for the feasibility package. No CDN/network fallback.
import { copyFileSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const assets=[
  ['tesseract.js/dist/worker.min.js','tesseract/worker.min.js'],
  ['tesseract.js/dist/worker.min.js.LICENSE.txt','tesseract/worker.min.js.LICENSE.txt'],
  // Only the relaxed-SIMD LSTM build: WebView2 always supports relaxed SIMD, so the others were never loaded.
  ['tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js','core/tesseract-core-relaxedsimd-lstm.wasm.js'],
  ['tesseract.js/LICENSE.md','licenses/tesseract.js-LICENSE.md'],
  ['tesseract.js-core/LICENSE','core/LICENSE'],
  ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz','ocr/eng.traineddata.gz'],
];
const manifest=[];
for(const [source,target] of assets){const dest=path.join(root,'public',target);mkdirSync(path.dirname(dest),{recursive:true});copyFileSync(path.join(root,'node_modules',source),dest);manifest.push({target,bytes:statSync(dest).size});}
writeFileSync(path.join(root,'public','ocr','asset-manifest.json'),JSON.stringify(manifest,null,2));
console.log(`Staged ${manifest.length} OCR assets (${manifest.reduce((s,x)=>s+x.bytes,0)} bytes); the relaxed-SIMD LSTM build and English model.`);
