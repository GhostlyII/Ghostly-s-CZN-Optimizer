// Page side of the WebView fixture runner (scripts/scan-spike/ocr-read-images-webview.mjs): reads saved
// screenshots with the WebView reader (src/scanner/web/readImage.ts). Bundled with rolldown.
import { BrowserOcr, defaultOcrWorkers, imageFromCapture, readFromImage, resampling, resizeRgba, type Kernel, type ReadImageRequest } from '../../src/scanner/web/readImage';

// ?workers=N picks the pool size (CZNO_OCR_WORKERS in the runner); otherwise the product default.
const ocr = new BrowserOcr({ workerPath: '/tesseract/worker.min.js', corePath: '/core/', langPath: '/ocr' }, Number(new URLSearchParams(location.search).get('workers')) || defaultOcrWorkers());

const w = window as unknown as Record<string, unknown>;
w.cznoWarm = async () => {
  const t = performance.now();
  await ocr.warm();
  return Math.round(performance.now() - t);
};
w.cznoKernel = (k: Kernel) => (resampling.kernel = k);
function resizedImage(img: ImageBitmap, resizeWidth?: number): ImageBitmap | OffscreenCanvas {
  if (!resizeWidth || resizeWidth === img.width) return img;
  const h = Math.round((img.height * resizeWidth) / img.width);
  const full = new OffscreenCanvas(img.width, img.height);
  const fg = full.getContext('2d')!;
  fg.drawImage(img, 0, 0);
  const scaled = resizeRgba(fg.getImageData(0, 0, img.width, img.height).data, img.width, img.height, resizeWidth, h);
  const canvas = new OffscreenCanvas(resizeWidth, h);
  canvas.getContext('2d')!.putImageData(new ImageData(scaled, resizeWidth, h), 0, 0);
  return canvas;
}
w.cznoRead = async (url: string, request: ReadImageRequest, resizeWidth?: number) => {
  const blob = await (await fetch(url)).blob();
  const img = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  return readFromImage(resizedImage(img, resizeWidth), request, ocr);
};
// A capture in the Rust wire format (src-scan/capture), read through imageFromCapture like a live capture.
w.cznoReadWire = async (url: string, request: ReadImageRequest) => readFromImage(await imageFromCapture(await (await fetch(url)).arrayBuffer()), request, ocr);
// The picture as base64 PNG (for the Tauri-origin runner, whose CSP allows no fetch to a test server).
w.cznoReadB64 = async (b64: string, request: ReadImageRequest, resizeWidth?: number) => {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const img = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  return readFromImage(resizedImage(img, resizeWidth), request, ocr);
};
w.cznoReady = true;
