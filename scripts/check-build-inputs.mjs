import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const loader = fs.readFileSync(path.join(root, 'src/domain/gameData/index.ts'), 'utf8');
const required = [...loader.matchAll(/from ['"]@data\/([^'"]+)['"]/g)].map(m => `data/${m[1]}`);
required.push('account-sync/zstd_dictionary.bin');
// Showcase framing of the class pictures (src/ui/showcase.ts, 2026-10-29), made from the game art.
required.push('data/game/class-crops.json');
// 5.0.127: the game's card numbers for the kit-aware Relics compare estimate (src/domain/relics/kit.ts).
required.push('data/game/character-cards.json');
// 1.0: counts of top-player teams and relics (src/domain/relics/topUsage.ts).
required.push('data/game/top-player-usage.json');
const missing = required.filter(f => !fs.existsSync(path.join(root, f)));
if (missing.length) {
  console.error('Required game inputs are absent. The public source export intentionally excludes them and cannot build as-is.\nSupply compatible inputs separately, then retry. See docs/BUILD_INPUTS.md.\n\nMissing:\n' + missing.map(f => `  ${f}`).join('\n'));
  process.exit(1);
}
console.log(`Build inputs present (${required.length} files).`);
