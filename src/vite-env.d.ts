/// <reference types="vite/client" />

/** True in test builds (npm run build), false in releases (npm run build:release). */
declare const __DEV_BUILD__: boolean;
declare const __APP_VERSION__: string;
/** True only in the browser build (npm run build:web): no desktop shell. */
declare const __WEB_BUILD__: boolean;
declare const __RELEASE_NAME__: string;

/** Start-up progress bar (public/boot.js). */
interface Window {
  __boot?: { to(percent: number, label?: string): void; done(message?: string): void };
}
