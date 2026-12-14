import type { RelicItem } from '../../domain/relics/relics';
import { gameImageUrl } from './common';

/** The game's picture of a relic (public/game/relics, from the rip). Falls back to nothing when the file is missing. */
export function RelicPicture({ item, size = 64, className }: { item: Pick<RelicItem, 'icon' | 'name'>; size?: number; className?: string }) {
  const src = item.icon ? gameImageUrl(`relics/${item.icon}.webp`) : null;
  if (!src) return <div style={{ width: size, height: size, flex: 'none' }} aria-hidden />;
  return <img className={className} src={src} alt={item.name} title={item.name} width={size} height={size} style={{ flex: 'none', borderRadius: 8, background: 'var(--surface-2, rgba(128,128,128,.12))' }} data-testid="relic-picture" loading="lazy" draggable={false} />;
}
