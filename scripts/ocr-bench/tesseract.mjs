import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { createWorker, OEM, PSM } from 'tesseract.js';

const require = createRequire(import.meta.url);
const langPath = join(dirname(require.resolve('@tesseract.js-data/eng')), '4.0.0_best_int');
const fields = JSON.parse(await readFile(process.argv[2], 'utf8'));
const worker = await createWorker('eng', OEM.LSTM_ONLY, { langPath, cacheMethod: 'none' });
const results = [];
try {
  await worker.recognize(Buffer.from(await readFile(fields[0].path)));
  let mode;
  for (const field of fields) {
    const image = await readFile(field.path);
    const started = performance.now();
    if (mode !== field.type) {
      mode = field.type;
      await worker.setParameters({
        tessedit_pageseg_mode: mode === 'level' ? PSM.SINGLE_WORD : PSM.SINGLE_LINE,
        tessedit_char_whitelist: mode === 'number' ? '0123456789.+%' : mode === 'level' ? '+0123456789' : '',
      });
    }
    const { data } = await worker.recognize(image);
    results.push({ text: data.text.trim(), ms: performance.now() - started });
  }
} finally {
  await worker.terminate();
}
console.log(JSON.stringify(results));
