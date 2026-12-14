import { createServer } from 'vite';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';

const server = await createServer({
  configFile: false, appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null },
  resolve: { alias: { '@': resolve('src'), '@data': resolve('data') } },
});
try {
  const [popup, game] = await Promise.all([
    server.ssrLoadModule('/src/domain/ocr/fragmentScreen.ts'),
    server.ssrLoadModule('/src/domain/gameData/index.ts'),
  ]);
  if (process.argv[2] === 'layouts') {
    console.log(JSON.stringify({ storage: popup.fragmentReadRequest(popup.STORAGE_LAYOUT), upgrade: popup.upgradeReadRequest() }));
  } else {
    const gd = game.bundledGameData();
    const batches = JSON.parse(await readFile(process.argv[2], 'utf8'));
    const parsed = batches.map((fields) => fields.map(({ type, text, upgrade }) => {
      if (type === 'name') return popup.matchStatLabel(popup.splitLabel(text).name);
      if (type === 'set') return popup.matchSetTitle(gd, text)?.setId ?? (upgrade ? popup.matchSetScrolling(gd, text) : null);
      if (type === 'level') return /^\+?\d$/.test(text.trim()) ? Number(text.trim().slice(-1)) : null;
      return popup.parseValue(text)?.value ?? null;
    }));
    console.log(JSON.stringify(parsed));
  }
} finally {
  await server.close();
}
