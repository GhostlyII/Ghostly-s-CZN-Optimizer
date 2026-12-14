// Compares the Electron and WebView readers' replies saved by the screenshot tests (CZNO_OCR_DUMP):
// every OCR text, colour probe and grey bitmap, job by job. Tauri feasibility spike (REVIEW-012).
//   node scripts/scan-spike/compare-replies.mjs <dump folder>
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
const files = readdirSync(dir);
let texts = 0, textDiff = 0, colors = 0, colorMax = 0, bitmaps = 0, bitmapMean = 0, bitmapMaxMean = 0;
const lines = [];
for (const f of files.filter((x) => x.startsWith('electron-'))) {
  const key = f.slice('electron-'.length);
  const wf = `webview-${key}`;
  if (!files.includes(wf)) continue;
  const e = JSON.parse(readFileSync(path.join(dir, f), 'utf8'));
  const w = JSON.parse(readFileSync(path.join(dir, wf), 'utf8'));
  for (const [img, er] of Object.entries(e.replies)) {
    const wr = w.replies[img];
    for (const [k, t] of Object.entries(er.texts)) {
      texts++;
      if (wr.texts[k] !== t) {
        textDiff++;
        lines.push(`${e.resizeWidth ?? 2560} ${img} text ${k}: electron ${JSON.stringify(t)} webview ${JSON.stringify(wr.texts[k])}`);
      }
    }
    for (const [k, c] of Object.entries(er.colors)) {
      colors++;
      const d = Math.max(...c.map((v, i) => Math.abs(v - wr.colors[k][i])));
      colorMax = Math.max(colorMax, d);
      if (d > 8) lines.push(`${e.resizeWidth ?? 2560} ${img} colour ${k}: electron ${c} webview ${wr.colors[k]}`);
    }
    for (const [k, b] of Object.entries(er.bitmaps)) {
      bitmaps++;
      const wb = wr.bitmaps[k];
      if (!wb || wb.width !== b.width || wb.height !== b.height) {
        lines.push(`${img} bitmap ${k}: size ${b.width}x${b.height} vs ${wb?.width}x${wb?.height}`);
        continue;
      }
      const x = Buffer.from(b.data, 'base64');
      const y = Buffer.from(wb.data, 'base64');
      let s = 0;
      for (let i = 0; i < x.length; i++) s += Math.abs(x[i] - y[i]);
      const m = s / x.length;
      bitmapMean += m;
      bitmapMaxMean = Math.max(bitmapMaxMean, m);
    }
  }
}
console.log(lines.join('\n'));
console.log(`\nOCR texts: ${texts - textDiff}/${texts} identical (${textDiff} differ)`);
console.log(`Colour probes: ${colors}, largest channel difference ${colorMax}`);
console.log(`Grey bitmaps: ${bitmaps}, mean abs pixel difference avg ${(bitmapMean / Math.max(1, bitmaps)).toFixed(2)}, worst ${bitmapMaxMean.toFixed(2)}`);
