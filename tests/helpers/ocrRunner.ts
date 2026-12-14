import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import type { ScreenReadReply, ScreenReadRequest } from '@/domain/ocr/fragmentScreen';

/**
 * Which reader the screenshot tests run: the app itself (default; CZNO_TAURI_EXE = the built exe) or, with
 * CZNO_OCR_RUNNER=webview, the same WebView reader run in Microsoft Edge (WebView2's engine).
 * CZNO_PRERESIZED_DIR optionally supplies cached fixtures; missing sizes are generated in the harness.
 */
export const ocrRunner: 'webview' | 'tauri' = process.env.CZNO_OCR_RUNNER === 'webview' ? 'webview' : 'tauri';

export function runReader(request: ScreenReadRequest, images: string[], resizeWidth?: number): Record<string, ScreenReadReply & { ms: number }> {
  // Use a complete cache when available; otherwise resize all originals with the shared test harness.
  // Never mix original pixels and cached pixels within one resize job.
  if (resizeWidth && process.env.CZNO_PRERESIZED_DIR) {
    const cached = images.map((f) => join(process.env.CZNO_PRERESIZED_DIR!, String(resizeWidth), basename(f)));
    if (cached.every(existsSync)) {
      images = cached;
      resizeWidth = undefined;
    }
  }
  const work = mkdtempSync(join(tmpdir(), 'czno-ocr-'));
  try {
    const job = join(work, 'job.json');
    const out = join(work, 'out.json');
    writeFileSync(job, JSON.stringify({ request, images, resizeWidth }), 'utf8');
    const env = { ...process.env };
    // Editors such as VS Code set ELECTRON_RUN_AS_NODE, which would start Electron as plain Node.
    delete env.ELECTRON_RUN_AS_NODE;
    const run = spawnSync(process.execPath, [join(process.cwd(), 'scripts', 'scan-spike', `ocr-read-images-${ocrRunner}.mjs`), job, out], { encoding: 'utf8', timeout: 300000, env });
    if (run.status !== 0) throw new Error(`${ocrRunner} run failed (${run.status}): ${run.stderr}`);
    // CZNO_OCR_DUMP=<folder>: keep every reply, named by the job, so the two runners can be compared.
    if (process.env.CZNO_OCR_DUMP) {
      const key = createHash('sha1').update(JSON.stringify({ request, images, resizeWidth })).digest('hex').slice(0, 12);
      writeFileSync(join(process.env.CZNO_OCR_DUMP, `${ocrRunner}-${key}.json`), JSON.stringify({ resizeWidth, replies: JSON.parse(readFileSync(out, 'utf8')) }), 'utf8');
    }
    return JSON.parse(readFileSync(out, 'utf8'));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

